import { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/database/client";
import { AppError } from "@/shared/errors/app-error";
import { generateItemInstance } from "../domain/generator";
import { secureSeed } from "../domain/rng";
import type { EquipmentSlot, ItemRarity, ItemTemplate } from "../domain/types";
import type { InventoryDto, ItemDto } from "../contracts/item";
import { toItemTemplate } from "./prisma-item-mapping";
import { recordQuestEvent } from "@/features/activities/application/quest-service";
import { INVENTORY_STARTING_CAPACITY, nextInventoryExpansion } from "../domain/inventory-capacity";

const equipmentSlots: EquipmentSlot[] = [
  "HELMET", "CHEST", "WEAPON", "OFF_HAND", "PANTS", "GLOVES", "BOOTS",
  "SPECIAL_1", "SPECIAL_2", "SPECIAL_3",
];

async function assertMerchantSaleLocation(tx: Prisma.TransactionClient, characterId: string) {
  const character = await tx.character.findUnique({
    where: { id: characterId },
    select: { currentLocationSlug: true },
  });
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  const location = await tx.location.findUnique({
    where: { slug: character.currentLocationSlug },
    include: { merchants: { where: { isActive: true }, select: { id: true } } },
  });
  if (!location || !location.isActive || !["CITY", "OUTPOST"].includes(location.locationType)
    || location.merchants.length === 0) {
    throw new AppError("No configured merchant is available at the current location.", "MERCHANT_NOT_AVAILABLE", 409);
  }
}


export function validateOperationKey(operationKey: string) {
  if (typeof operationKey !== "string" || operationKey.trim().length === 0) {
    throw new AppError("Operation id is required.", "INVALID_OPERATION_ID", 400);
  }

  if (operationKey.length > 128) {
    throw new AppError("Operation id is too long.", "INVALID_OPERATION_ID", 400);
  }
  return operationKey;
}

export async function markNotificationRead(characterId: string, notificationId: string) {
  await prisma.$executeRaw(Prisma.sql`
    UPDATE "Notification" SET "readAt" = ${new Date()}
    WHERE "id" = ${notificationId} AND "characterId" = ${characterId}
  `);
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
    if (!inventory) return {
      capacity: INVENTORY_STARTING_CAPACITY,
      nextExpansion: nextInventoryExpansion(INVENTORY_STARTING_CAPACITY),
      entries: [],
      equipment: {},
    } satisfies InventoryDto;
    return buildPersistedInventory(tx, inventory, characterId);
  });
}

function toItemDto(
  instance: { id: string; rarity: ItemRarity; itemLevel: number; generatedBaseStats: unknown; generatedAffixes: unknown; template: Parameters<typeof toItemTemplate>[0] },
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
    create: { characterId, capacity: INVENTORY_STARTING_CAPACITY },
    update: {},
    include: { entries: { include: { item: { include: { template: true } } } } },
  });
}

export async function getPersistedShop() {
  const templates = await prisma.itemTemplate.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  return templates.map((row) => {
    const template = toItemTemplate(row);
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
      return {
        capacity: INVENTORY_STARTING_CAPACITY,
        nextExpansion: nextInventoryExpansion(INVENTORY_STARTING_CAPACITY),
        entries: [],
        equipment: {},
      } satisfies InventoryDto;
    }

    const equipmentRows = await tx.characterEquipment.findMany({
      where: { characterId },
      include: { item: { include: { template: true } } },
    });
    const equipment: Partial<Record<EquipmentSlot, ItemDto>> = {};
    for (const row of equipmentRows) {
      const template = toItemTemplate(row.item.template);
      equipment[row.slot] = toItemDto(row.item, template, 1, null, row.slot);
    }

    const entries = inventory.entries.map((entry) =>
      toItemDto(
        entry.item,
        toItemTemplate(entry.item.template),
        entry.quantity,
        entry.slotIndex,
        null,
      ),
    );
    return {
      capacity: inventory.capacity,
      nextExpansion: nextInventoryExpansion(inventory.capacity),
      entries,
      equipment,
    };
  });
}

export async function expandPersistedInventory(characterId: string, operationKey: string) {
  const key = validateOperationKey(operationKey);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE
    `);
    const existing = await tx.shopTransaction.findUnique({ where: { operationKey: key } });
    if (existing) {
      if (existing.characterId !== characterId || (existing.type as string) !== "EXPANSION") {
        throw new AppError("Operation key conflicts with an existing operation.", "OPERATION_CONFLICT", 409);
      }
      return buildPersistedInventory(tx, await findInventory(tx, characterId), characterId);
    }
    const character = await tx.character.findUnique({ where: { id: characterId }, select: { goldMinor: true } });
    if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
    const inventory = await findInventory(tx, characterId);
    const expansion = nextInventoryExpansion(inventory.capacity);
    if (!expansion) throw new AppError("Inventory capacity is already maximum.", "CAPACITY_MAXIMUM", 409);
    if (character.goldMinor < expansion.goldCost) {
      throw new AppError("Insufficient gold.", "INSUFFICIENT_GOLD", 402);
    }
    const capacityBefore = inventory.capacity;
    const capacityAfter = capacityBefore + expansion.slots;
    await tx.character.update({
      where: { id: characterId },
      data: { goldMinor: character.goldMinor - expansion.goldCost },
    });
    await tx.inventory.update({
      where: { characterId },
      data: { capacity: capacityAfter },
    });
    await tx.shopTransaction.create({
      data: {
        characterId,
        type: "EXPANSION" as never,
        operationKey: key,
        quantity: expansion.slots,
        amount: expansion.goldCost,
        currencyBefore: character.goldMinor,
        currencyAfter: character.goldMinor - expansion.goldCost,
        templateSnapshot: { type: "INVENTORY_EXPANSION", slots: expansion.slots },
        parametersSnapshot: { capacityBefore, capacityAfter },
      },
    });
    return buildPersistedInventory(tx, await findInventory(tx, characterId), characterId);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function getTemporaryStorage(characterId: string) {
  const now = new Date();
  const expired = await prisma.$queryRaw<Array<{ itemInstanceId: string }>>(Prisma.sql`
    SELECT "itemInstanceId" FROM "TemporaryStorageItem"
    WHERE "characterId" = ${characterId} AND "expiresAt" <= ${now}
  `);
  if (expired.length > 0) {
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "ActivityReward"
      SET "itemUnavailable" = true
      WHERE "itemInstanceId" IN (${Prisma.join(expired.map((row) => row.itemInstanceId))})
    `);
    await prisma.$executeRaw(Prisma.sql`
      DELETE FROM "TemporaryStorageItem"
      WHERE "characterId" = ${characterId} AND "expiresAt" <= ${now}
    `);
    await prisma.$executeRaw(Prisma.sql`
      DELETE FROM "ItemInstance"
      WHERE "id" IN (${Prisma.join(expired.map((row) => row.itemInstanceId))})
    `);
  }
  const rows = await prisma.$queryRaw<Array<{
    itemInstanceId: string;
    depositedAt: Date;
    expiresAt: Date;
    rarity: string;
    itemLevel: number;
    generatedBaseStats: unknown;
    generatedAffixes: unknown;
    templateId: string;
    name: string;
    description: string;
    category: string;
    type: string;
    equipmentSlot: string | null;
    handType: string | null;
    stackable: boolean;
    requiredLevel: number;
    baseBuyPrice: number;
    baseSellPrice: number;
  }>>(Prisma.sql`
    SELECT ts."itemInstanceId", ts."depositedAt", ts."expiresAt",
      ii."rarity", ii."itemLevel", ii."generatedBaseStats", ii."generatedAffixes",
      it."id" AS "templateId", it."name", it."description", it."category", it."type",
      it."equipmentSlot", it."handType", it."stackable", it."requiredLevel",
      it."baseBuyPrice", it."baseSellPrice"
    FROM "TemporaryStorageItem" ts
    JOIN "ItemInstance" ii ON ii."id" = ts."itemInstanceId"
    JOIN "ItemTemplate" it ON it."id" = ii."templateId"
    WHERE ts."characterId" = ${characterId} AND ts."expiresAt" > ${now}
    ORDER BY ts."depositedAt" ASC
  `);
  return rows.map((row) => ({
    id: row.itemInstanceId,
    templateId: row.templateId,
    name: row.name,
    description: row.description,
    category: row.category,
    type: row.type,
    rarity: row.rarity,
    itemLevel: row.itemLevel,
    requiredLevel: row.requiredLevel,
    equipmentSlot: row.equipmentSlot,
    handType: row.handType,
    baseStats: row.generatedBaseStats,
    affixes: row.generatedAffixes,
    quantity: 1,
    stackable: row.stackable,
    slotIndex: null,
    equippedSlot: null,
    baseBuyPrice: row.baseBuyPrice,
    baseSellPrice: row.baseSellPrice,
    depositedAt: row.depositedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  }));
}

export async function claimTemporaryStorageItem(characterId: string, itemInstanceId: string) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE
    `);
    const stored = await tx.$queryRaw<Array<{ characterId: string; expiresAt: Date }>>(Prisma.sql`
      SELECT "characterId", "expiresAt" FROM "TemporaryStorageItem"
      WHERE "itemInstanceId" = ${itemInstanceId}
    `);
    if (stored.length !== 1 || stored[0].characterId !== characterId) {
      throw new AppError("Temporary storage item not found.", "TEMP_ITEM_NOT_FOUND", 404);
    }
    if (stored[0].expiresAt <= new Date()) {
      throw new AppError("Temporary storage item has expired.", "TEMP_ITEM_EXPIRED", 409);
    }
    const inventory = await findInventory(tx, characterId);
    if (inventory.entries.length >= inventory.capacity) {
      throw new AppError("Free inventory space before claiming this item.", "INVENTORY_FULL", 409);
    }
    const occupied = new Set(inventory.entries.map((entry) => entry.slotIndex));
    let slotIndex = 0;
    while (occupied.has(slotIndex)) slotIndex += 1;
    await tx.inventoryEntry.create({
      data: { inventoryId: inventory.id, itemInstanceId, quantity: 1, slotIndex },
    });
    await tx.$executeRaw(Prisma.sql`
      DELETE FROM "TemporaryStorageItem" WHERE "itemInstanceId" = ${itemInstanceId}
    `);
    await tx.activityReward.updateMany({
      where: { itemInstanceId, claimed: false },
      data: { claimed: true },
    });
    return buildPersistedInventory(tx, await findInventory(tx, characterId), characterId);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function getNotifications(characterId: string) {
  const now = new Date();
  const rows = await prisma.$queryRaw<Array<{ id: string; type: string; itemInstanceId: string | null; dueAt: Date }>>(Prisma.sql`
    SELECT "id", "type", "itemInstanceId", "dueAt" FROM "Notification"
    WHERE "characterId" = ${characterId} AND "dueAt" <= ${now} AND "readAt" IS NULL
    ORDER BY "dueAt" ASC
  `);
  if (rows.length > 0) {
    await prisma.$executeRaw(Prisma.sql`
      UPDATE "Notification" SET "deliveredAt" = ${now}
      WHERE "id" IN (${Prisma.join(rows.map((row) => row.id))})
    `);
  }

  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    itemInstanceId: row.itemInstanceId,
    dueAt: row.dueAt.toISOString(),
  }));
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
      const template = toItemTemplate(templateRow);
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
      await recordQuestEvent(tx, {
        characterId,
        sourceKey: `shop-purchase:${key}`,
        eventType: "item.acquired",
        targetId: template.id,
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
      await assertMerchantSaleLocation(tx, characterId);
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
      const template = toItemTemplate(entry.item.template);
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
    const template = toItemTemplate(entry.item.template);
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
        const weaponTemplate = toItemTemplate(weapon.item.template);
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
    const template = toItemTemplate(row.item.template);
    equipment[row.slot] = toItemDto(row.item, template, 1, null, row.slot);
  }
  const entries = inventory.entries.map((entry) =>
    toItemDto(entry.item, toItemTemplate(entry.item.template), entry.quantity, entry.slotIndex, null),
  );
  return {
    capacity: inventory.capacity,
    nextExpansion: nextInventoryExpansion(inventory.capacity),
    entries,
    equipment,
  } satisfies InventoryDto;
}

export async function sellPersistedItems(
  characterId: string,
  itemInstanceIds: string[],
  operationKey: string,
) {
  const key = validateOperationKey(operationKey);
  const uniqueIds = [...new Set(itemInstanceIds)];
  if (uniqueIds.length === 0) throw new AppError("Select at least one item.", "INVALID_SALE", 400);
  try {
    return await prisma.$transaction(async (tx) => {
    const existing = await tx.shopTransaction.findUnique({ where: { operationKey: key } });
    if (existing) {
      if (existing.characterId !== characterId || existing.type !== "SALE") {
        throw new AppError("Operation key conflicts with an existing operation.", "OPERATION_CONFLICT", 409);
      }
      const parameters = existing.parametersSnapshot as { itemInstanceIds?: string[] } | null;
      if (JSON.stringify(parameters?.itemInstanceIds ?? []) !== JSON.stringify(uniqueIds)) {
        throw new AppError("Operation key was used with different parameters.", "OPERATION_CONFLICT", 409);
      }
      return buildPersistedInventory(tx, await findInventory(tx, characterId), characterId);
    }
    await assertMerchantSaleLocation(tx, characterId);
    const equipped = await tx.characterEquipment.findMany({
      where: { itemInstanceId: { in: uniqueIds } },
      select: { itemInstanceId: true },
    });
    if (equipped.length > 0) throw new AppError("Unequip all selected items before selling.", "ITEM_EQUIPPED", 409);
    const entries = await tx.inventoryEntry.findMany({
      where: { itemInstanceId: { in: uniqueIds }, inventory: { characterId } },
      include: { item: { include: { template: true } } },
    });
    if (entries.length !== uniqueIds.length) {
      throw new AppError("A selected item is not owned or is in temporary storage.", "ITEM_NOT_FOUND", 404);
    }
    const templates = entries.map((entry) => toItemTemplate(entry.item.template));
    const total = templates.reduce((sum, template) => sum + template.baseSellPrice, 0);
    const character = await tx.character.findUnique({ where: { id: characterId }, select: { goldMinor: true } });
    if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
    if (character.goldMinor > 2_147_483_647 - total) {
      throw new AppError("Gold balance limit exceeded.", "CURRENCY_LIMIT", 409);
    }
    for (const entry of entries) {
      if (entry.quantity > 1) {
        await tx.inventoryEntry.update({ where: { id: entry.id }, data: { quantity: entry.quantity - 1 } });
      } else {
        await tx.inventoryEntry.delete({ where: { id: entry.id } });
        await tx.itemInstance.delete({ where: { id: entry.itemInstanceId } });
      }
    }
    await tx.character.update({
      where: { id: characterId },
      data: { goldMinor: { increment: total } },
    });
    await tx.shopTransaction.create({
      data: {
        characterId,
        type: "SALE",
        operationKey: key,
        quantity: uniqueIds.length,
        amount: total,
        currencyBefore: character.goldMinor,
        currencyAfter: character.goldMinor + total,
        templateSnapshot: { type: "BULK_SALE", itemIds: uniqueIds },
        itemSnapshot: {
          items: entries.map((entry) => ({
            itemInstanceId: entry.itemInstanceId,
            templateId: entry.item.templateId,
            sellValue: toItemTemplate(entry.item.template).baseSellPrice,
          })),
        },
        parametersSnapshot: { itemInstanceIds: uniqueIds },
      },
    });
    return buildPersistedInventory(tx, await findInventory(tx, characterId), characterId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError
      && (error.code === "P2034" || error.code === "P2010" || error.code === "P2002")) {
      const replay = await prisma.$transaction(async (tx) => {
        const existing = await tx.shopTransaction.findUnique({ where: { operationKey: key } });
        if (!existing) return null;
        if (existing.characterId !== characterId || existing.type !== "SALE") {
          throw new AppError("Operation key conflicts with an existing operation.", "OPERATION_CONFLICT", 409);
        }
        const parameters = existing.parametersSnapshot as { itemInstanceIds?: string[] } | null;
        if (JSON.stringify(parameters?.itemInstanceIds ?? []) !== JSON.stringify(uniqueIds)) {
          throw new AppError("Operation key was used with different parameters.", "OPERATION_CONFLICT", 409);
        }
        return buildPersistedInventory(tx, await findInventory(tx, characterId), characterId);
      });
      if (replay) return replay;
      throw new AppError("The bulk sale conflicted with another request. Retry safely.", "CONFLICT", 409);
    }
    throw error;
  }
}
