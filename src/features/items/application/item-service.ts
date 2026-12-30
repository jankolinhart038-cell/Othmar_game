import { z } from "zod";
import { Prisma } from "@prisma/client";
import { getSession } from "@/infrastructure/auth/session";
import { getCharacter as getCharacterOverview } from "@/features/characters/application/character-service";
import { AppError } from "@/shared/errors/app-error";
import { getDemoTemplate, DEMO_TEMPLATES } from "../infrastructure/demo-catalog";
import {
  addDemoItem,
  equipDemoItem,
  getDemoInventory,
  removeDemoItem,
  unequipDemoItem,
} from "../infrastructure/demo-item-store";
import { setDemoCharacter } from "@/features/characters/infrastructure/demo-character-store";
import { usesDemoPersistence } from "@/infrastructure/database/persistence-mode";
import type { EquipmentSlot } from "../domain/types";
import {
  equipPersistedItem,
  getPersistedInventory,
  getPersistedShop,
  purchasePersistedItem,
  sellPersistedItem,
  unequipPersistedItem,
  claimTemporaryStorageItem,
  getTemporaryStorage,
  getNotifications,
  markNotificationRead,
  expandPersistedInventory,
  sellPersistedItems,
} from "../infrastructure/prisma-item-repository";
import { buildCombatSnapshotWithEquipment } from "@/features/combat/application/combat-snapshot";
import { prisma } from "@/infrastructure/database/client";
import { calculateDerivedStats } from "@/features/characters/domain/derived-stats";
import { ELIXIR_COOLDOWN_SECONDS } from "../domain/merchant-config";

const shopSchema = z.object({ templateId: z.string().min(1).max(80), operationId: z.string().min(1).max(128) });
const equipSchema = z.object({ itemInstanceId: z.string().min(1), slot: z.enum(["HELMET","CHEST","WEAPON","OFF_HAND","PANTS","GLOVES","BOOTS","SPECIAL_1","SPECIAL_2","SPECIAL_3"]).optional() });
const sellSchema = z.object({ itemInstanceId: z.string().min(1), operationId: z.string().min(1).max(128) });

export function usesDemoItems() {
  return usesDemoPersistence();
}

function requirePersistentDatabase() {
  if (process.env.NODE_ENV === "production" && !process.env.DATABASE_URL) {
    throw new AppError("Database persistence is required.", "DATABASE_UNAVAILABLE", 503);
  }
}

async function requireCharacter() {
  const session = await getSession();
  if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  const character = await getCharacterOverview();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  return { session, character };
}

export async function getInventory() {
  requirePersistentDatabase();
  const { character } = await requireCharacter();
  if (!usesDemoItems()) return getPersistedInventory(character.id);
  return getDemoInventory(character.id);
}

export async function getTemporaryStorageItems() {
  const { character } = await requireCharacter();
  return getTemporaryStorage(character.id);
}

export async function claimTemporaryItem(input: unknown) {
  const { itemInstanceId } = z.object({ itemInstanceId: z.string().min(1) }).parse(input);
  const { character } = await requireCharacter();
  return claimTemporaryStorageItem(character.id, itemInstanceId);
}

export async function getItemNotifications() {
  const { character } = await requireCharacter();
  return getNotifications(character.id);
}

export async function readNotification(input: unknown) {
  const { notificationId } = z.object({ notificationId: z.string().min(1) }).parse(input);
  const { character } = await requireCharacter();
  await markNotificationRead(character.id, notificationId);
}

export async function expandInventory(input: unknown) {
  const { operationId } = z.object({ operationId: z.string().min(1).max(128) }).parse(input);
  const { character } = await requireCharacter();
  return expandPersistedInventory(character.id, operationId);
}

export async function sellItems(input: unknown) {
  const { itemInstanceIds, operationId } = z.object({
    itemInstanceIds: z.array(z.string().min(1)).min(1),
    operationId: z.string().min(1).max(128),
  }).parse(input);
  const { character } = await requireCharacter();
  return sellPersistedItems(character.id, itemInstanceIds, operationId);
}

export async function useItem(input: unknown) {
  const { itemInstanceId } = z.object({ itemInstanceId: z.string().min(1) }).parse(input);
  const { character } = await requireCharacter();
  try {
    return await prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "Character" WHERE "id" = ${character.id} FOR UPDATE NOWAIT
    `);
    const entry = await tx.inventoryEntry.findFirst({
      where: { itemInstanceId, inventory: { characterId: character.id } },
      include: { item: { include: { template: true } } },
    });
    if (!entry || entry.item.template.behavior !== "CONSUMABLE"
      || !entry.item.template.healingEffect || entry.item.template.healingEffect <= 0) {
      throw new AppError("This item cannot be used.", "ITEM_NOT_USABLE", 409);
    }
    const now = new Date();
    const cooldown = await tx.characterElixirCooldown.findUnique({
      where: { characterId_elixirType: { characterId: character.id, elixirType: entry.item.template.type } },
    });
    if (cooldown && cooldown.cooldownUntil > now) {
      throw new AppError("This elixir type is on cooldown.", "ELIXIR_COOLDOWN", 409);
    }
    const current = await tx.character.findUnique({
      where: { id: character.id },
      select: { strength: true, agility: true, intelligence: true, endurance: true, luck: true },
    });
    if (!current) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
    const hpRows = await tx.$queryRaw<Array<{ currentHp: number }>>(Prisma.sql`
      SELECT "currentHp" FROM "Character" WHERE "id" = ${character.id}
    `);
    const currentHp = hpRows[0]?.currentHp ?? 180;
    const maximumHp = calculateDerivedStats(current).maximumHp;
    if (currentHp >= maximumHp) {
      throw new AppError("HP is already full.", "HP_FULL", 409);
    }
    const nextHp = Math.min(maximumHp, currentHp + entry.item.template.healingEffect);
    await tx.$executeRaw(Prisma.sql`
      UPDATE "Character" SET "currentHp" = ${nextHp} WHERE "id" = ${character.id}
    `);
    await tx.characterElixirCooldown.upsert({
      where: { characterId_elixirType: { characterId: character.id, elixirType: entry.item.template.type } },
      create: {
        characterId: character.id,
        elixirType: entry.item.template.type,
        cooldownUntil: new Date(now.getTime() + ELIXIR_COOLDOWN_SECONDS * 1000),
      },
      update: { cooldownUntil: new Date(now.getTime() + ELIXIR_COOLDOWN_SECONDS * 1000) },
    });
    if (entry.quantity > 1) {
      await tx.inventoryEntry.update({ where: { id: entry.id }, data: { quantity: entry.quantity - 1 } });
    } else {
      await tx.inventoryEntry.delete({ where: { id: entry.id } });
      await tx.itemInstance.delete({ where: { id: itemInstanceId } });
    }
    return { currentHp: nextHp, maximumHp };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError
      && error.code === "P2010"
      && error.meta?.code === "55P03") {
      throw new AppError("A combat encounter is actively resolving.", "COMBAT_ACTIVE", 409);
    }
    throw error;
  }
}

export async function getEquipmentComparison(input: unknown) {
  const { itemInstanceId } = z.object({ itemInstanceId: z.string().min(1) }).parse(input);
  const { character } = await requireCharacter();
  const candidate = await prisma.itemInstance.findFirst({
    where: { id: itemInstanceId, ownerCharacterId: character.id },
    include: { template: true },
  });
  if (!candidate || !candidate.template.equipmentSlot) {
    throw new AppError("Item is not an owned equippable item.", "ITEM_NOT_EQUIPPABLE", 409);
  }
  if (candidate.template.requiredLevel > character.level) {
    throw new AppError("Character level is insufficient.", "LEVEL_REQUIRED", 409);
  }
  const currentRows = await prisma.characterEquipment.findMany({
    where: { characterId: character.id },
    include: { item: { include: { template: true } } },
  });
  const slot = candidate.template.equipmentSlot;
  const candidateRows = [
    ...currentRows.filter((row) => row.slot !== slot),
    { slot, item: candidate },
  ];
  const current = buildCombatSnapshotWithEquipment(character, currentRows);
  const candidateSnapshot = buildCombatSnapshotWithEquipment(character, candidateRows);
  return { current, candidate: candidateSnapshot };
}

export async function getShop() {
  requirePersistentDatabase();
  await requireCharacter();
  if (!usesDemoItems()) return getPersistedShop();
  return DEMO_TEMPLATES.map((template) => ({
    id: template.id,
    name: template.name,
    description: template.description,
    category: template.category,
    type: template.type,
    baseBuyPrice: template.baseBuyPrice,
    baseSellPrice: template.baseSellPrice,
  }));
}

export async function buyItem(input: unknown) {
  const { templateId, operationId } = shopSchema.parse(input);
  requirePersistentDatabase();
  const { session, character } = await requireCharacter();
  if (!usesDemoItems()) return purchasePersistedItem(character.id, templateId, operationId);
  const template = getDemoTemplate(templateId);
  if (!template?.active) throw new AppError("Item template is unavailable.", "ITEM_UNAVAILABLE", 404);
  if (character.goldMinor < template.baseBuyPrice) throw new AppError("Insufficient gold.", "INSUFFICIENT_GOLD", 402);
  const inventory = getDemoInventory(character.id);
  const existingStack = inventory.entries.find((entry) => entry.templateId === templateId && entry.stackable);
  if (!existingStack && inventory.entries.length >= inventory.capacity) {
    throw new AppError("Inventory capacity exceeded.", "INVENTORY_FULL", 409);
  }

  addDemoItem(character.id, templateId, "COMMON", character.level);
  setDemoCharacter(session.sub, {
    ...character,
    goldMinor: character.goldMinor - template.baseBuyPrice,
  });
  return getDemoInventory(character.id);
}

export async function sellItem(input: unknown) {
  const { itemInstanceId, operationId } = sellSchema.parse(input);
  requirePersistentDatabase();
  const { session, character } = await requireCharacter();
  if (!usesDemoItems()) return sellPersistedItem(character.id, itemInstanceId, operationId);
  const inventory = getDemoInventory(character.id);
  const item = inventory.entries.find((entry) => entry.id === itemInstanceId);
  if (!item) throw new AppError("Item is not owned or is equipped.", "ITEM_NOT_FOUND", 404);
  if (item.equippedSlot) throw new AppError("Unequip the item before selling.", "ITEM_EQUIPPED", 409);

  removeDemoItem(character.id, itemInstanceId, 1);
  setDemoCharacter(session.sub, {
    ...character,
    goldMinor: character.goldMinor + item.baseSellPrice,
  });
  return getDemoInventory(character.id);
}

export async function equipItem(input: unknown) {
  const { itemInstanceId, slot } = equipSchema.parse(input);
  requirePersistentDatabase();
  const { character } = await requireCharacter();
  if (!usesDemoItems()) return equipPersistedItem(character.id, itemInstanceId, slot as EquipmentSlot | undefined);
  const inventory = getDemoInventory(character.id);
  const item = inventory.entries.find((entry) => entry.id === itemInstanceId);
  if (!item) throw new AppError("Item is not in inventory.", "ITEM_NOT_FOUND", 404);
  if (slot && item.equipmentSlot !== slot) throw new AppError("Item is incompatible with that slot.", "INVALID_SLOT", 400);
  if (item.requiredLevel > character.level) throw new AppError("Character level is insufficient.", "LEVEL_REQUIRED", 400);
  equipDemoItem(character.id, itemInstanceId);
  return getDemoInventory(character.id);
}

export async function unequipItem(input: unknown) {
  const { slot } = z.object({
    slot: z.enum(["HELMET","CHEST","WEAPON","OFF_HAND","PANTS","GLOVES","BOOTS","SPECIAL_1","SPECIAL_2","SPECIAL_3"]),
  }).parse(input);
  requirePersistentDatabase();
  const { character } = await requireCharacter();
  if (!usesDemoItems()) return unequipPersistedItem(character.id, slot as EquipmentSlot);
  unequipDemoItem(character.id, slot as EquipmentSlot);
  return getDemoInventory(character.id);
}
