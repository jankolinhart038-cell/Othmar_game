import { Prisma } from "@prisma/client";
import { AppError } from "@/shared/errors/app-error";
import { generateItemInstance } from "../domain/generator";
import { secureSeed } from "../domain/rng";
import type { ItemRarity } from "../domain/types";
import { toItemTemplate } from "./prisma-item-mapping";

export async function createPendingActivityItem(
  tx: Prisma.TransactionClient,
  input: {
    characterId: string;
    templateId: string;
    rarity: ItemRarity;
    itemLevel: number;
  },
) {
  const templateRow = await tx.itemTemplate.findFirst({
    where: { active: true, OR: [{ id: input.templateId }, { slug: input.templateId }] },
  });
  if (!templateRow) {
    throw new AppError("Activity reward item template is unavailable.", "ITEM_UNAVAILABLE", 409);
  }
  const template = toItemTemplate(templateRow);
  const generated = generateItemInstance({
    template,
    rarity: input.rarity,
    itemLevel: Math.max(1, Math.min(100, input.itemLevel)),
    seed: secureSeed(),
  });
  return tx.itemInstance.create({
    data: {
      id: generated.id,
      templateId: generated.templateId,
      rarity: generated.rarity,
      itemLevel: generated.itemLevel,
      generatedBaseStats: generated.generatedBaseStats,
      generatedAffixes: generated.generatedAffixes,
      generationSeed: generated.generationSeed,
      generationMetadata: generated.generationMetadata,
      ownerCharacterId: input.characterId,
    },
  });
}

export async function addPendingActivityItemsToInventory(
  tx: Prisma.TransactionClient,
  characterId: string,
  itemInstanceIds: string[],
) {
  if (itemInstanceIds.length === 0) return;

  const inventory = await tx.inventory.upsert({
    where: { characterId },
    create: { characterId, capacity: 10 },
    update: {},
    include: { entries: { select: { itemInstanceId: true, slotIndex: true } } },
  });
  if (inventory.entries.length + itemInstanceIds.length > inventory.capacity) {
    throw new AppError("Free inventory space before claiming these rewards.", "INVENTORY_FULL", 409);
  }

  const items = await tx.itemInstance.findMany({
    where: { id: { in: itemInstanceIds } },
    select: { id: true, ownerCharacterId: true },
  });
  if (items.length !== itemInstanceIds.length || items.some((item) => item.ownerCharacterId !== characterId)) {
    throw new AppError("Activity reward item is no longer available.", "REWARD_ITEM_UNAVAILABLE", 409);
  }

  const occupiedSlots = new Set(inventory.entries.map((entry) => entry.slotIndex));
  let slotIndex = 0;
  for (const itemInstanceId of itemInstanceIds) {
    while (occupiedSlots.has(slotIndex)) slotIndex += 1;
    await tx.inventoryEntry.create({
      data: { inventoryId: inventory.id, itemInstanceId, quantity: 1, slotIndex },
    });
    occupiedSlots.add(slotIndex);
    slotIndex += 1;
  }
}
