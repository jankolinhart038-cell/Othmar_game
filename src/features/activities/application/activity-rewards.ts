import { Prisma } from "@prisma/client";
import { z } from "zod";
import { grantXp } from "@/features/characters/domain/progression";
import { AppError } from "@/shared/errors/app-error";
import { addPendingActivityItemsToInventory, createPendingActivityItem } from "@/features/items/infrastructure/activity-item-rewards";
import type { QuestRewards } from "../domain/types";
import { grantAshSeals } from "@/features/currency/application/ash-seal-service";

const rewardItemSchema = z.object({
  templateId: z.string().min(1),
  rarity: z.enum(["COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY"]).default("COMMON"),
  quantity: z.number().int().min(1).max(20).default(1),
});

const rewardsSchema = z.object({
  xp: z.number().int().nonnegative().default(0),
  gold: z.number().int().nonnegative().default(0),
  ashSeals: z.number().int().nonnegative().optional(),
  items: z.array(rewardItemSchema).default([]),
});

export function parseActivityRewards(value: unknown): QuestRewards {
  const parsed = rewardsSchema.safeParse(value);
  if (!parsed.success) {
    throw new AppError("Activity reward configuration is invalid.", "INVALID_REWARD_CONFIGURATION", 500);
  }
  return parsed.data;
}

export function isRetryableTransactionConflict(error: unknown) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === "P2034") return true;
  if (error.code !== "P2010") return false;
  const databaseCode = error.meta?.code;
  return databaseCode === "40001" || databaseCode === "40P01";
}

export async function retryTransientTransaction<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isRetryableTransactionConflict(error) || attempt >= 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 15 * (attempt + 1)));
    }
  }
}

export async function stagePendingActivityRewards(
  tx: Prisma.TransactionClient,
  characterId: string,
  activityId: string,
  rewardInput: unknown,
  itemLevel: number,
) {
  const rewards = parseActivityRewards(rewardInput);
  // One storage row per activity is always present, even when an activity has no
  // claimable rewards, so empty results use the same persistent claim/ack lifecycle.
  const storage = await tx.activityRewardStorage.upsert({
    where: { characterId_activityId: { characterId, activityId } },
    create: { characterId, activityId },
    update: {},
  });
  const items: Array<{ rewardId: string; templateId: string }> = [];

  if (rewards.xp > 0) {
    await tx.activityReward.create({
      data: {
        characterId,
        activityId,
        storageId: storage.id,
        rewardType: "XP",
        xp: rewards.xp,
      },
    });
  }
  if (rewards.gold > 0) {
    await tx.activityReward.create({
      data: {
        characterId,
        activityId,
        storageId: storage.id,
        rewardType: "GOLD",
        gold: rewards.gold,
      },
    });
  }
  if ((rewards.ashSeals ?? 0) > 0) {
    await tx.activityReward.create({
      data: {
        characterId,
        activityId,
        storageId: storage.id,
        rewardType: "ASH_SEALS",
        ashSeals: BigInt(rewards.ashSeals ?? 0),
      },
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
      const row = await tx.activityReward.create({
        data: {
          characterId,
          activityId,
          storageId: storage.id,
          rewardType: "ITEM",
          itemInstanceId: item.id,
        },
      });
      const inventory = await tx.inventory.findUnique({
        where: { characterId },
        include: { entries: { select: { id: true } } },
      });
      if (inventory && inventory.entries.length >= inventory.capacity) {
        const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "TemporaryStorageItem" ("id", "characterId", "itemInstanceId", "depositedAt", "expiresAt")
          VALUES (${`temp-${item.id}`}, ${characterId}, ${item.id}, ${new Date()}, ${expiresAt})
          ON CONFLICT ("itemInstanceId") DO NOTHING
        `);
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "Notification" ("id", "characterId", "type", "itemInstanceId", "dueAt")
          VALUES
            (${`notify-deposit-${item.id}`}, ${characterId}, 'TEMP_STORAGE_DEPOSIT', ${item.id}, ${new Date()}),
            (${`notify-warning-${item.id}`}, ${characterId}, 'TEMP_STORAGE_EXPIRY_WARNING', ${item.id}, ${new Date(expiresAt.getTime() - 12 * 60 * 60 * 1000)})
          ON CONFLICT ("characterId", "type", "itemInstanceId") DO NOTHING
        `);
      }
      items.push({ rewardId: row.id, templateId: item.templateId });
    }
  }
  return { storage, rewards, items };
}

export async function createActivityRewardStorage(
  tx: Prisma.TransactionClient,
  characterId: string,
  activityId: string,
  rewardInput: unknown,
  itemLevel: number,
) {
  const { storage, rewards } = await stagePendingActivityRewards(
    tx,
    characterId,
    activityId,
    rewardInput,
    itemLevel,
  );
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
  const itemRewardIds = itemRewards.map((reward) => reward.itemInstanceId)
    .filter((id): id is string => Boolean(id));
  const expiredItemIds = itemRewardIds.length === 0 ? [] : (await tx.$queryRaw<Array<{ itemInstanceId: string }>>(Prisma.sql`
    SELECT "itemInstanceId" FROM "TemporaryStorageItem"
    WHERE "itemInstanceId" IN (${Prisma.join(itemRewardIds)})
      AND "expiresAt" <= ${new Date()}
  `)).map((row) => row.itemInstanceId);
  if (expiredItemIds.length > 0) {
    await tx.activityReward.updateMany({
      where: { id: { in: itemRewards.filter((reward) =>
        reward.itemInstanceId && expiredItemIds.includes(reward.itemInstanceId)).map((reward) => reward.id) } },
      data: { itemUnavailable: true },
    });
    await tx.$executeRaw(Prisma.sql`
      DELETE FROM "TemporaryStorageItem"
      WHERE "itemInstanceId" IN (${Prisma.join(expiredItemIds)})
    `);
    await tx.$executeRaw(Prisma.sql`
      DELETE FROM "ItemInstance"
      WHERE "id" IN (${Prisma.join(expiredItemIds)})
    `);
  }
  const unavailableItemRewards = itemRewards.filter((reward) =>
    reward.itemUnavailable || (reward.itemInstanceId && expiredItemIds.includes(reward.itemInstanceId)));
  const missingItemRewards = itemRewards.filter((reward) =>
    !reward.itemUnavailable
    && !(reward.itemInstanceId && expiredItemIds.includes(reward.itemInstanceId))
    && (!reward.itemInstanceId || !reward.itemInstance));
  if (missingItemRewards.length > 0) {
    throw new AppError("A pending reward item is unavailable.", "REWARD_ITEM_UNAVAILABLE", 409);
  }
  const temporaryIds = new Set(itemRewardIds.length === 0
    ? []
    : (await tx.$queryRaw<Array<{ itemInstanceId: string }>>(Prisma.sql`
        SELECT "itemInstanceId" FROM "TemporaryStorageItem"
        WHERE "itemInstanceId" IN (${Prisma.join(itemRewardIds)})
      `)).map((row) => row.itemInstanceId));
  const claimableItemRewards = itemRewards.filter((reward) =>
    !temporaryIds.has(reward.itemInstanceId!)
    && !reward.itemUnavailable
    && !(reward.itemInstanceId && expiredItemIds.includes(reward.itemInstanceId)));
  const itemInstanceIds = claimableItemRewards.map((reward) => reward.itemInstanceId!);
  await addPendingActivityItemsToInventory(tx, characterId, itemInstanceIds);

  const rewardUpdate = await tx.activityReward.updateMany({
    where: {
      storageId: storage.id,
      claimed: false,
      OR: [
        { rewardType: { not: "ITEM" } },
        { id: { in: claimableItemRewards.map((reward) => reward.id) } },
      ],
    },
    data: { claimed: true },
  });
  const unavailableCount = unavailableItemRewards.length;
  if (rewardUpdate.count !== pendingRewards.length - temporaryIds.size - unavailableCount) {
    throw new AppError("Rewards already claimed.", "REWARD_CLAIMED", 409);
  }
  const unavailableUpdate = await tx.activityReward.updateMany({
    where: { id: { in: unavailableItemRewards.map((reward) => reward.id) }, claimed: false },
    data: { claimed: true },
  });
  if (unavailableUpdate.count !== unavailableCount) {
    throw new AppError("Rewards already claimed.", "REWARD_CLAIMED", 409);
  }
  const claimedAt = new Date();
  const storageUpdate = await tx.activityRewardStorage.updateMany({
    where: { id: storage.id, characterId, claimed: false },
    data: { claimed: true, claimedAt },
  });
  if (storageUpdate.count !== 1) {
    throw new AppError("Rewards already claimed.", "REWARD_CLAIMED", 409);
  }

  const xp = pendingRewards.reduce((total, reward) => total + reward.xp, 0);
  const gold = pendingRewards.reduce((total, reward) => total + reward.gold, 0);
  const ashSeals = pendingRewards
    .filter((reward) => reward.rewardType === "ASH_SEALS")
    .reduce((total, reward) => total + reward.ashSeals, BigInt(0));
  if (ashSeals > BigInt(0)) {
    await grantAshSeals(
      tx,
      characterId,
      ashSeals,
      activityId.startsWith("quest:")
        ? "QUEST_REWARD"
        : "EXPEDITION_DROP",
      `activity-reward-ash:${activityId}`,
      activityId,
      { activityId },
    );
  }
  await grantActivityXpAndGold(tx, characterId, activityId, xp, gold);
  if (questId) {
    await tx.questProgress.updateMany({
      where: { characterId, questId, status: "COMPLETED" },
      data: { status: "CLAIMED", claimedAt },
    });
    await tx.activityQueueEntry.updateMany({
      where: {
        characterId,
        activityType: "QUEST",
        activityId: questId,
        status: "COMPLETED",
        rewardClaimedAt: null,
      },
      data: { rewardClaimedAt: claimedAt },
    });
  }

  return {
    storageId: storage.id,
    xp,
    gold,
    ashSeals: ashSeals.toString(),
    items: claimableItemRewards.map((reward) => ({
      itemInstanceId: reward.itemInstanceId!,
      templateId: reward.itemInstance!.templateId,
      rewardId: reward.id,
    })),
  };
}
