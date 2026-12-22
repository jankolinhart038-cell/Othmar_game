import { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/database/client";
import { AppError } from "@/shared/errors/app-error";
import { generateItemInstance } from "../domain/generator";
import { secureSeed } from "../domain/rng";
import type { EquipmentSlot, ItemRarity, ItemTemplate } from "../domain/types";
import type { InventoryDto, ItemDto } from "../contracts/item";

const equipmentSlots: EquipmentSlot[] = [
  "HELMET", "CHEST", "WEAPON", "OFF_HAND", "PANTS", "GLOVES", "BOOTS",
  "SPECIAL_1", "SPECIAL_2", "SPECIAL_3",
];

export function validateOperationKey(operationKey: string) {
  if (typeof operationKey !== "string" || operationKey.trim().length === 0) {
    throw new AppError("Operation id is required.", "INVALID_OPERATION_ID", 400);
  }
  if (operationKey.length > 128) {
    throw new AppError("Operation id is too long.", "INVALID_OPERATION_ID", 400);
  }
  return operationKey;
}

function stackPropertiesMatch(
  left: { rarity: ItemRarity; itemLevel: number; generatedBaseStats: unknown; generatedAffixes: unknown },
  right: { rarity: ItemRarity; itemLevel: number; generatedBaseStats: unknown; generatedAffixes: unknown },
) {
  return left.rarity === right.rarity
    && left.itemLevel === right.itemLevel
    && JSON.stringify(left.generatedBaseStats) === JSON.stringify(right.generatedBaseStats)
    && JSON.stringify(left.generatedAffixes) === JSON.stringify(right.generatedAffixes);
}

function isOperationKeyP2002(error: Prisma.PrismaClientKnownRequestError) {
  const meta = error.meta as { target?: string | string[]; constraint?: string } | undefined;
  const target = meta?.target;
  const targetMatches = target === "operationKey"
    || (Array.isArray(target) && target.includes("operationKey"))
    || (typeof target === "string" && target.includes("operationKey"));
  const constraintMatches = typeof meta?.constraint === "string"
    && (meta.constraint === "ShopTransaction_operationKey_key"
      || meta.constraint.includes("operationKey"));
  return targetMatches || constraintMatches;
}

async function replayPurchaseOperation(characterId: string, templateId: string, operationKey: string) {
  const existing = await prisma.shopTransaction.findUnique({ where: { operationKey } });
  if (!existing) return null;
  if (existing.characterId !== characterId || existing.type !== "PURCHASE")
    throw new AppError("Operation key conflicts with an existing operation.", "OPERATION_CONFLICT", 409);
  const parameters = existing.parametersSnapshot as { templateId?: string } | null;
  if (parameters?.templateId !== templateId)
    throw new AppError("Operation key was used with different parameters.", "OPERATION_CONFLICT", 409);
  return buildPersistedInventoryFromGlobal(characterId);
}

async function replaySaleOperation(characterId: string, itemInstanceId: string, operationKey: string) {
  const existing = await prisma.shopTransaction.findUnique({ where: { operationKey } });
  if (!existing) return null;
  if (existing.characterId !== characterId || existing.type !== "SALE")
    throw new AppError("Operation key conflicts with an existing operation.", "OPERATION_CONFLICT", 409);
  const parameters = existing.parametersSnapshot as { itemInstanceId?: string } | null;
  if (parameters?.itemInstanceId !== itemInstanceId)
    throw new AppError("Operation key was used with different parameters.", "OPERATION_CONFLICT", 409);
  return buildPersistedInventoryFromGlobal(characterId);
}

async function buildPersistedInventoryFromGlobal(characterId: string) {
  return prisma.$transaction(async (tx) => {
    const inventory = await tx.inventory.findUnique({
      where: { characterId },
      include: { entries: { include: { item: { include: { template: true } } } } },
    });
    if (!inventory) return { capacity: 20, entries: [], equipment: {} } satisfies InventoryDto;
    return buildPersistedInventory(tx, inventory, characterId);
  });
}

function toTemplate(row: {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: "WEAPON" | "OFF_HAND" | "ARMOR" | "SPECIAL" | "CONSUMABLE";
  type: string;
  behavior: "EQUIPMENT" | "CONSUMABLE";
  equipmentSlot: EquipmentSlot | null;
  handType: "ONE_HANDED" | "TWO_HANDED" | null;
  stackable: boolean;
  maxStackSize: number;
  requiredLevel: number;
  baseStats: unknown;
  allowedAffixes: unknown;
  damageType: string | null;
  primaryAttribute: string | null;
  minDamage: number | null;
  maxDamage: number | null;
  healingEffect: number | null;
  baseBuyPrice: number;
  baseSellPrice: number;
  active: boolean;
}): ItemTemplate {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    category: row.category,
    type: row.type,
    behavior: row.behavior,
    equipmentSlot: row.equipmentSlot,
    handType: row.handType,
    stackable: row.stackable,
    maxStackSize: row.maxStackSize,
    requiredLevel: row.requiredLevel,
    baseStats: row.baseStats as Record<string, number>,
    allowedAffixes: row.allowedAffixes as ItemTemplate["allowedAffixes"],
    baseBuyPrice: row.baseBuyPrice,
    baseSellPrice: row.baseSellPrice,
    active: row.active,
    damageType: row.damageType as "PHYSICAL" | "MAGICAL" | undefined,
    primaryAttribute: row.primaryAttribute as "strength" | "agility" | "intelligence" | undefined,
    minDamage: row.minDamage ?? undefined,
    maxDamage: row.maxDamage ?? undefined,
    healingEffect: row.healingEffect ?? undefined,
  };
}

function toItemDto(
  instance: { id: string; rarity: ItemRarity; itemLevel: number; generatedBaseStats: unknown; generatedAffixes: unknown; template: Parameters<typeof toTemplate>[0] },
  template: ItemTemplate,
  quantity: number,
  slotIndex: number | null,
  equippedSlot: EquipmentSlot | null,
): ItemDto {
  return {
    id: instance.id,
    templateId: template.id,
    name: template.name,
    description: template.description,
    category: template.category,
    type: template.type,
    rarity: instance.rarity,
    itemLevel: instance.itemLevel,
    requiredLevel: template.requiredLevel,
    equipmentSlot: template.equipmentSlot,
    handType: template.handType,
    baseStats: instance.generatedBaseStats as Record<string, number>,
    affixes: (instance.generatedAffixes as Array<{ stat: string; modifierType: string; value: number }>).map((affix) => ({
      stat: affix.stat,
      modifierType: affix.modifierType,
      value: affix.value,
    })),
    quantity,
    stackable: template.stackable,
    slotIndex,
    equippedSlot,
    baseBuyPrice: template.baseBuyPrice,
    baseSellPrice: template.baseSellPrice,
  };
}

async function findInventory(tx: Prisma.TransactionClient, characterId: string) {
  return tx.inventory.upsert({
    where: { characterId },
    create: { characterId, capacity: 20 },
    update: {},
    include: { entries: { include: { item: { include: { template: true } } } } },
  });
}

export async function getPersistedShop() {
  const templates = await prisma.itemTemplate.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  return templates.map((row) => {
    const template = toTemplate(row);
    return {
      id: template.id,
      name: template.name,
      description: template.description,
      category: template.category,
      type: template.type,
      baseBuyPrice: template.baseBuyPrice,
      baseSellPrice: template.baseSellPrice,
    };
  });
}

export async function getPersistedInventory(characterId: string): Promise<InventoryDto> {
  return prisma.$transaction(async (tx) => {
    const inventory = await tx.inventory.findUnique({
      where: { characterId },
      include: { entries: { include: { item: { include: { template: true } } } } },
    });
    if (!inventory) {
      return { capacity: 20, entries: [], equipment: {} } satisfies InventoryDto;
    }
    const equipmentRows = await tx.characterEquipment.findMany({
      where: { characterId },
      include: { item: { include: { template: true } } },
    });
    const equipment: Partial<Record<EquipmentSlot, ItemDto>> = {};
    for (const row of equipmentRows) {
      const template = toTemplate(row.item.template);
      equipment[row.slot] = toItemDto(row.item, template, 1, null, row.slot);
    }
    const entries = inventory.entries.map((entry) =>
      toItemDto(
        entry.item,
        toTemplate(entry.item.template),
        entry.quantity,
        entry.slotIndex,
        null,
      ),
    );
    return { capacity: inventory.capacity, entries, equipment };
  });
}

export async function purchasePersistedItem(characterId: string, templateId: string, operationKey: string) {
  const key = validateOperationKey(operationKey);
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.shopTransaction.findUnique({ where: { operationKey: key } });
      if (existing) {
        if (existing.characterId !== characterId) throw new AppError("Operation key belongs to another character.", "OPERATION_CONFLICT", 409);
        if (existing.type !== "PURCHASE") throw new AppError("Operation key is already used for a sale.", "OPERATION_CONFLICT", 409);
        const parameters = existing.parametersSnapshot as { templateId?: string } | null;
        if (parameters?.templateId !== templateId)
          throw new AppError("Operation key was used with different parameters.", "OPERATION_CONFLICT", 409);
        const inventory = await findInventory(tx, characterId);
        return await buildPersistedInventory(tx, inventory, characterId);
      }

      const character = await tx.character.findUnique({ where: { id: characterId } });
      if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
      const templateRow = await tx.itemTemplate.findFirst({
        where: { active: true, OR: [{ id: templateId }, { slug: templateId }] },
      });
      if (!templateRow) throw new AppError("Item template is unavailable.", "ITEM_UNAVAILABLE", 404);
      const template = toTemplate(templateRow);
      const beforeGold = character.goldMinor;
      if (character.goldMinor < template.baseBuyPrice) throw new AppError("Insufficient gold.", "INSUFFICIENT_GOLD", 402);

      const inventory = await findInventory(tx, characterId);
      let instanceId: string | null = null;
      let itemSnapshot: object | null = null;
      if (template.stackable) {
        const stack = inventory.entries.find((entry) => {
          if (entry.item.templateId !== template.id || entry.quantity >= template.maxStackSize) return false;
          return stackPropertiesMatch(entry.item, {
            rarity: "COMMON",
            itemLevel: character.level,
            generatedBaseStats: template.baseStats,
            generatedAffixes: [],
          });
        });
        if (stack) {
          await tx.inventoryEntry.update({
            where: { id: stack.id },
            data: { quantity: stack.quantity + 1 },
          });
          instanceId = stack.itemInstanceId;
          itemSnapshot = {
            id: stack.itemInstanceId,
            templateId: template.id,
            rarity: stack.item.rarity,
            itemLevel: stack.item.itemLevel,
            generatedBaseStats: stack.item.generatedBaseStats,
            generatedAffixes: stack.item.generatedAffixes,
          };
        }
      }
      if (!instanceId) {
        if (inventory.entries.length >= inventory.capacity) {
          throw new AppError("Inventory capacity exceeded.", "INVENTORY_FULL", 409);
        }
        const occupied = new Set(inventory.entries.map((entry) => entry.slotIndex));
        let slotIndex = 0;
        while (occupied.has(slotIndex)) slotIndex += 1;
        const generated = generateItemInstance({
          template,
          rarity: "COMMON",
          itemLevel: character.level,
          seed: secureSeed(),
        });
        const created = await tx.itemInstance.create({
          data: {
            id: generated.id,
            templateId: template.id,
            rarity: generated.rarity,
            itemLevel: generated.itemLevel,
            generatedBaseStats: generated.generatedBaseStats,
            generatedAffixes: generated.generatedAffixes,
            generationSeed: generated.generationSeed,
            generationMetadata: generated.generationMetadata,
            ownerCharacterId: characterId,
          },
        });
        await tx.inventoryEntry.create({
          data: { inventoryId: inventory.id, itemInstanceId: created.id, quantity: 1, slotIndex },
        });
        instanceId = created.id;
        itemSnapshot = {
          id: created.id,
          templateId: created.templateId,
          rarity: created.rarity,
          itemLevel: created.itemLevel,
          generatedBaseStats: created.generatedBaseStats,
          generatedAffixes: created.generatedAffixes,
        };
      }
      await tx.character.update({
        where: { id: characterId },
        data: { goldMinor: character.goldMinor - template.baseBuyPrice },
      });
      await tx.shopTransaction.create({
        data: {
          characterId,
          type: "PURCHASE",
          operationKey: key,
          itemTemplateId: template.id,
          itemInstanceId: instanceId,
          quantity: 1,
          amount: template.baseBuyPrice,
          currencyBefore: beforeGold,
          currencyAfter: beforeGold - template.baseBuyPrice,
          templateSnapshot: {
            id: template.id,
            slug: template.slug,
            name: template.name,
            category: template.category,
            type: template.type,
            requiredLevel: template.requiredLevel,
          },
          itemSnapshot: itemSnapshot ?? undefined,
          parametersSnapshot: { templateId },
        },
      });
      const refreshed = await findInventory(tx, characterId);
      return await buildPersistedInventory(tx, refreshed, characterId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      const replay = await replayPurchaseOperation(characterId, templateId, key);
      if (replay) return replay;
      throw new AppError("The operation conflicted with another request. Retry safely.", "CONFLICT", 409);
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      if (isOperationKeyP2002(error)) {
        const replay = await replayPurchaseOperation(characterId, templateId, key);
        if (replay) return replay;
        throw new AppError("Operation key conflicts with an existing operation.", "OPERATION_CONFLICT", 409);
      }
      throw new AppError("The item operation conflicted with existing state.", "DATABASE_CONFLICT", 409);
    }
    throw error;
  }
}

export async function sellPersistedItem(characterId: string, itemInstanceId: string, operationKey: string) {
  const key = validateOperationKey(operationKey);
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.shopTransaction.findUnique({ where: { operationKey: key } });
      if (existing) {
        if (existing.characterId !== characterId) throw new AppError("Operation key belongs to another character.", "OPERATION_CONFLICT", 409);
        if (existing.type !== "SALE") throw new AppError("Operation key is already used for a purchase.", "OPERATION_CONFLICT", 409);
        const parameters = existing.parametersSnapshot as { itemInstanceId?: string } | null;
        if (parameters?.itemInstanceId !== itemInstanceId)
          throw new AppError("Operation key was used with different parameters.", "OPERATION_CONFLICT", 409);
        return await buildPersistedInventory(tx, await findInventory(tx, characterId), characterId);
      }
      const equipped = await tx.characterEquipment.findUnique({
        where: { itemInstanceId },
      });
      if (equipped) {
        if (equipped.characterId !== characterId)
          throw new AppError("Item belongs to another character.", "FORBIDDEN", 403);
        throw new AppError("Unequip the item before selling.", "ITEM_EQUIPPED", 409);
      }
      const entry = await tx.inventoryEntry.findFirst({
        where: { itemInstanceId, inventory: { characterId } },
        include: { item: { include: { template: true } } },
      });
      if (!entry) throw new AppError("Item is not owned or is equipped.", "ITEM_NOT_FOUND", 404);
      const template = toTemplate(entry.item.template);
      const character = await tx.character.findUnique({ where: { id: characterId }, select: { goldMinor: true } });
      if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
      const beforeGold = character.goldMinor;
      if (character.goldMinor > 2147483647 - template.baseSellPrice)
        throw new AppError("Gold balance limit exceeded.", "CURRENCY_LIMIT", 409);
      const itemSnapshot = {
        id: entry.item.id,
        templateId: entry.item.templateId,
        rarity: entry.item.rarity,
        itemLevel: entry.item.itemLevel,
        generatedBaseStats: entry.item.generatedBaseStats,
        generatedAffixes: entry.item.generatedAffixes,
        quantity: 1,
      };

      if (entry.quantity > 1) {
        await tx.inventoryEntry.update({ where: { id: entry.id }, data: { quantity: entry.quantity - 1 } });
      } else {
        await tx.inventoryEntry.delete({ where: { id: entry.id } });
        await tx.itemInstance.delete({ where: { id: itemInstanceId } });
      }
      await tx.character.update({
        where: { id: characterId },
        data: { goldMinor: { increment: template.baseSellPrice } },
      });
      await tx.shopTransaction.create({
        data: {
          characterId,
          type: "SALE",
          operationKey: key,
          itemTemplateId: template.id,
          itemInstanceId,
          quantity: 1,
          amount: template.baseSellPrice,
          currencyBefore: beforeGold,
          currencyAfter: beforeGold + template.baseSellPrice,
          templateSnapshot: {
            id: template.id,
            slug: template.slug,
            name: template.name,
            category: template.category,
            type: template.type,
            requiredLevel: template.requiredLevel,
          },
          itemSnapshot,
          parametersSnapshot: { itemInstanceId },
        },
      });
      return await buildPersistedInventory(tx, await findInventory(tx, characterId), characterId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      const replay = await replaySaleOperation(characterId, itemInstanceId, key);
      if (replay) return replay;
      throw new AppError("The operation conflicted with another request. Retry safely.", "CONFLICT", 409);
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      if (isOperationKeyP2002(error)) {
        const replay = await replaySaleOperation(characterId, itemInstanceId, key);
        if (replay) return replay;
        throw new AppError("Operation key conflicts with an existing operation.", "OPERATION_CONFLICT", 409);
      }
      throw new AppError("The item operation conflicted with existing state.", "DATABASE_CONFLICT", 409);
    }
    throw error;
  }
}

export async function equipPersistedItem(characterId: string, itemInstanceId: string, requestedSlot?: EquipmentSlot) {
  try {
    return await prisma.$transaction(async (tx) => {
    const alreadyEquipped = await tx.characterEquipment.findUnique({
      where: { itemInstanceId },
      include: { item: { include: { template: true } } },
    });
    if (alreadyEquipped) {
      if (alreadyEquipped.characterId !== characterId)
        throw new AppError("Item belongs to another character.", "FORBIDDEN", 403);
      if (requestedSlot && requestedSlot !== alreadyEquipped.slot)
        throw new AppError("Item is incompatible with that slot.", "INVALID_SLOT", 400);
      return await buildPersistedInventory(tx, await findInventory(tx, characterId), characterId);
    }
    const entry = await tx.inventoryEntry.findFirst({
      where: { itemInstanceId, inventory: { characterId } },
      include: { item: { include: { template: true } } },
    });
    if (!entry) throw new AppError("Item is not in inventory.", "ITEM_NOT_FOUND", 404);
    const character = await tx.character.findUnique({ where: { id: characterId } });
    if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
    const template = toTemplate(entry.item.template);
    if (!template.equipmentSlot || template.behavior !== "EQUIPMENT") {
      throw new AppError("Item is not equipment.", "INVALID_ITEM", 400);
    }
    const slot = requestedSlot ?? template.equipmentSlot;
    if (slot !== template.equipmentSlot) throw new AppError("Item is incompatible with that slot.", "INVALID_SLOT", 400);
    if (template.requiredLevel > character.level) throw new AppError("Character level is insufficient.", "LEVEL_REQUIRED", 400);
    if (!equipmentSlots.includes(slot)) throw new AppError("Invalid equipment slot.", "INVALID_SLOT", 400);

    if (slot === "OFF_HAND") {
      const weapon = await tx.characterEquipment.findUnique({
        where: { characterId_slot: { characterId, slot: "WEAPON" } },
        include: { item: { include: { template: true } } },
      });
      if (weapon) {
        const weaponTemplate = toTemplate(weapon.item.template);
        if (weaponTemplate.category === "WEAPON" && weaponTemplate.handType === "TWO_HANDED") {
          throw new AppError("Unequip the two-handed weapon before using an off-hand item.", "TWO_HANDED_CONFLICT", 409);
        }
      }
    }

    await tx.inventoryEntry.delete({ where: { id: entry.id } });

    if (template.category === "WEAPON" && template.handType === "TWO_HANDED") {
      const offHand = await tx.characterEquipment.findUnique({
        where: { characterId_slot: { characterId, slot: "OFF_HAND" } },
      });
      if (offHand) {
        await moveEquipmentToInventory(tx, characterId, offHand.itemInstanceId);
      }
    }

    const existing = await tx.characterEquipment.findUnique({
      where: { characterId_slot: { characterId, slot } },
    });
    if (existing) await moveEquipmentToInventory(tx, characterId, existing.itemInstanceId);

    await tx.characterEquipment.upsert({
      where: { itemInstanceId },
      create: { characterId, slot, itemInstanceId },
      update: { characterId, slot },
    });
    return await buildPersistedInventory(tx, await findInventory(tx, characterId), characterId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      throw new AppError("The operation conflicted with another request. Retry safely.", "CONFLICT", 409);
    }
    throw error;
  }
}

async function moveEquipmentToInventory(tx: Prisma.TransactionClient, characterId: string, itemInstanceId: string) {
  const inventory = await findInventory(tx, characterId);
  const existingEntry = await tx.inventoryEntry.findFirst({ where: { itemInstanceId, inventory: { characterId } } });
  if (existingEntry) return;
  if (inventory.entries.length >= inventory.capacity) throw new AppError("Inventory capacity exceeded.", "INVENTORY_FULL", 409);
  const occupied = new Set(inventory.entries.map((entry) => entry.slotIndex));
  let slotIndex = 0;
  while (occupied.has(slotIndex)) slotIndex += 1;
  await tx.characterEquipment.deleteMany({ where: { characterId, itemInstanceId } });
  await tx.inventoryEntry.create({
    data: { inventoryId: inventory.id, itemInstanceId, quantity: 1, slotIndex },
  });
}

export async function unequipPersistedItem(characterId: string, slot: EquipmentSlot) {
  try {
    return await prisma.$transaction(async (tx) => {
    const equipped = await tx.characterEquipment.findUnique({
      where: { characterId_slot: { characterId, slot } },
    });
    if (!equipped) throw new AppError("Equipment slot is empty.", "ITEM_NOT_FOUND", 404);
    await moveEquipmentToInventory(tx, characterId, equipped.itemInstanceId);
    return await buildPersistedInventory(tx, await findInventory(tx, characterId), characterId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      throw new AppError("The operation conflicted with another request. Retry safely.", "CONFLICT", 409);
    }
    throw error;
  }
}

async function buildPersistedInventory(tx: Prisma.TransactionClient, inventory: Awaited<ReturnType<typeof findInventory>>, characterId: string) {
  const equipmentRows = await tx.characterEquipment.findMany({
    where: { characterId },
    include: { item: { include: { template: true } } },
  });
  const equipment: Partial<Record<EquipmentSlot, ItemDto>> = {};
  for (const row of equipmentRows) {
    const template = toTemplate(row.item.template);
    equipment[row.slot] = toItemDto(row.item, template, 1, null, row.slot);
  }
  const entries = inventory.entries.map((entry) =>
    toItemDto(entry.item, toTemplate(entry.item.template), entry.quantity, entry.slotIndex, null),
  );
  return { capacity: inventory.capacity, entries, equipment } satisfies InventoryDto;
}
