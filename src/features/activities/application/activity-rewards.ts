import { Prisma } from "@prisma/client";
import { z } from "zod";
import { grantXp } from "@/features/characters/domain/progression";
import { AppError } from "@/shared/errors/app-error";
import { addPendingActivityItemsToInventory, createPendingActivityItem } from "@/features/items/infrastructure/activity-item-rewards";
import type { QuestRewards } from "../domain/types";

const rewardItemSchema = z.object({
  templateId: z.string().min(1),
  rarity: z.enum(["COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY"]).default("COMMON"),
  quantity: z.number().int().min(1).max(20).default(1),
});

const rewardsSchema = z.object({
  xp: z.number().int().nonnegative().default(0),
  gold: z.number().int().nonnegative().default(0),
  items: z.array(rewardItemSchema).default([]),
});

export function parseActivityRewards(value: unknown): QuestRewards {
  const parsed = rewardsSchema.safeParse(value);
  if (!parsed.success) {
    throw new AppError("Activity reward configuration is invalid.", "INVALID_REWARD_CONFIGURATION", 500);
  }
  return parsed.data;
}

export async function createActivityRewardStorage(
  tx: Prisma.TransactionClient,
  characterId: string,
  activityId: string,
  rewardInput: unknown,
  itemLevel: number,
) {
  const rewards = parseActivityRewards(rewardInput);
  const storage = await tx.activityRewardStorage.create({
    data: { characterId, activityId },
  });
  const rewardRows: Prisma.ActivityRewardCreateManyInput[] = [];

  if (rewards.xp > 0) {
    rewardRows.push({
      characterId,
      activityId,
      storageId: storage.id,
      rewardType: "XP",
      xp: rewards.xp,
    });
  }
  if (rewards.gold > 0) {
    rewardRows.push({
      characterId,
      activityId,
      storageId: storage.id,
      rewardType: "GOLD",
      gold: rewards.gold,
    });
  }
  for (const rewardItem of rewards.items) {
    for (let count = 0; count < rewardItem.quantity; count += 1) {
      const item = await createPendingActivityItem(tx, {
        characterId,
        templateId: rewardItem.templateId,
        rarity: rewardItem.rarity,
        itemLevel,
      });
      rewardRows.push({
        characterId,
        activityId,
        storageId: storage.id,
        rewardType: "ITEM",
        itemInstanceId: item.id,
      });
    }
  }
  if (rewardRows.length > 0) await tx.activityReward.createMany({ data: rewardRows });
  return { storage, rewards };
}

export async function grantActivityXpAndGold(
  tx: Prisma.TransactionClient,
  characterId: string,
  activityId: string,
  xp: number,
  gold: number,
) {
  if (xp === 0 && gold === 0) return;
  await tx.$queryRaw(Prisma.sql`
    SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE
  `);
  const character = await tx.character.findUnique({ where: { id: characterId } });
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  if (character.goldMinor > 2_147_483_647 - gold) {
    throw new AppError("Gold balance limit exceeded.", "CURRENCY_LIMIT", 409);
  }
  const progression = grantXp(character, xp);
  await tx.character.update({
    where: { id: characterId },
    data: {
      level: progression.level,
      xp: progression.xp,
      unspentAttributePoints: character.unspentAttributePoints + progression.levelsGained * 5,
      goldMinor: character.goldMinor + gold,
    },
  });
  if (xp > 0) {
    await tx.characterEvent.create({
      data: { characterId, type: "XP_GRANTED", payload: { xpReward: xp, activityId } },
    });
  }
  if (progression.levelsGained > 0) {
    await tx.characterEvent.create({
      data: {
        characterId,
        type: "LEVEL_UP",
        payload: { from: character.level, to: progression.level, activityId },
      },
    });
  }
}

export async function storeExpeditionItems(
  tx: Prisma.TransactionClient,
  characterId: string,
  expeditionId: string,
  items: QuestRewards["items"],
  itemLevel: number,
  now: Date,
) {
  if (items.length === 0) return { storageId: null, acquired: [], pendingCount: 0 };
  const storage = await tx.activityRewardStorage.upsert({
    where: { characterId_activityId: { characterId, activityId: expeditionId } },
    create: { characterId, activityId: expeditionId },
    update: { claimed: false, claimedAt: null },
  });
  const inventory = await tx.inventory.upsert({
    where: { characterId },
    create: { characterId, capacity: 20 },
    update: {},
    include: { entries: { select: { slotIndex: true } } },
  });
  const occupied = new Set(inventory.entries.map((entry) => entry.slotIndex));
  const acquired: Array<{ rewardId: string; templateId: string }> = [];
  let nextSlot = 0;
  for (const reward of items) {
    for (let index = 0; index < reward.quantity; index += 1) {
      const item = await createPendingActivityItem(tx, {
        characterId,
        templateId: reward.templateId,
        rarity: reward.rarity,
        itemLevel,
      });
      const rewardRow = await tx.activityReward.create({
        data: {
          characterId,
          activityId: expeditionId,
          storageId: storage.id,
          rewardType: "ITEM",
          itemInstanceId: item.id,
        },
      });
      while (occupied.has(nextSlot)) nextSlot += 1;
      if (inventory.entries.length + acquired.length < inventory.capacity) {
        await tx.inventoryEntry.create({
          data: { inventoryId: inventory.id, itemInstanceId: item.id, quantity: 1, slotIndex: nextSlot },
        });
        occupied.add(nextSlot);
        acquired.push({ rewardId: rewardRow.id, templateId: item.templateId });
        await tx.activityReward.update({
          where: { id: rewardRow.id },
          data: { claimed: true },
        });
      }
    }
  }
  const pendingCount = await tx.activityReward.count({
    where: { storageId: storage.id, claimed: false },
  });
  await tx.activityRewardStorage.update({
    where: { id: storage.id },
    data: {
      claimed: pendingCount === 0,
      claimedAt: pendingCount === 0 ? now : null,
    },
  });
  return { storageId: storage.id, acquired, pendingCount };
}

export async function claimActivityRewardStorage(
  tx: Prisma.TransactionClient,
  characterId: string,
  activityId: string,
  questId?: string,
) {
  await tx.$queryRaw(Prisma.sql`
    SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE
  `);

  const storage = await tx.activityRewardStorage.findFirst({
    where: { characterId, activityId },
    include: { rewards: { include: { itemInstance: { select: { templateId: true } } } } },
  });
  if (!storage) throw new AppError("Reward storage not found.", "REWARD_NOT_FOUND", 404);
  if (storage.claimed) throw new AppError("Rewards already claimed.", "REWARD_CLAIMED", 409);

  const pendingRewards = storage.rewards.filter((reward) => !reward.claimed);
  const itemRewards = pendingRewards.filter((reward) => reward.rewardType === "ITEM");
  if (itemRewards.some((reward) => !reward.itemInstanceId || !reward.itemInstance)) {
    throw new AppError("A pending reward item is unavailable.", "REWARD_ITEM_UNAVAILABLE", 409);
  }
  const itemInstanceIds = itemRewards.map((reward) => reward.itemInstanceId!);
  await addPendingActivityItemsToInventory(tx, characterId, itemInstanceIds);

  const rewardUpdate = await tx.activityReward.updateMany({
    where: { storageId: storage.id, claimed: false },
    data: { claimed: true },
  });
  if (rewardUpdate.count !== pendingRewards.length) {
    throw new AppError("Rewards already claimed.", "REWARD_CLAIMED", 409);
  }
  const storageUpdate = await tx.activityRewardStorage.updateMany({
    where: { id: storage.id, characterId, claimed: false },
    data: { claimed: true, claimedAt: new Date() },
  });
  if (storageUpdate.count !== 1) {
    throw new AppError("Rewards already claimed.", "REWARD_CLAIMED", 409);
  }

  const xp = pendingRewards.reduce((total, reward) => total + reward.xp, 0);
  const gold = pendingRewards.reduce((total, reward) => total + reward.gold, 0);
  await grantActivityXpAndGold(tx, characterId, activityId, xp, gold);
  if (questId) {
    await tx.questProgress.updateMany({
      where: { characterId, questId, status: "COMPLETED" },
      data: { status: "CLAIMED", claimedAt: new Date() },
    });
  }

  return {
    storageId: storage.id,
    xp,
    gold,
    items: itemRewards.map((reward) => ({
      itemInstanceId: reward.itemInstanceId!,
      templateId: reward.itemInstance!.templateId,
      rewardId: reward.id,
    })),
  };
}
