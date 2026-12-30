import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/database/client";
import { AppError } from "@/shared/errors/app-error";
import type { QuestObjective, QuestObjectiveType } from "../domain/types";
import {
  claimActivityRewardStorage,
  createActivityRewardStorage,
  isRetryableTransactionConflict,
  parseActivityRewards,
  retryTransientTransaction,
} from "./activity-rewards";
import { assertActivityQueueLimit } from "./activity-queue-limits";
import { assertLocationUnlocked } from "@/features/world/application/location-access";
import { buildCombatSnapshot } from "@/features/combat/application/combat-snapshot";
import { createSeededRandom, secureSeed } from "@/features/items/domain/rng";

const objectiveSchema = z.object({
  type: z.enum(["EXPEDITIONS_COMPLETED", "ENEMY_DEFEATED", "ITEM_ACQUIRED"]),
  targetId: z.string().min(1).optional(),
  targetCount: z.number().int().positive(),
  label: z.string().min(1),
});

const eventSchema = z.object({
  characterId: z.string().min(1),
  sourceKey: z.string().min(1).max(240),
  eventType: z.enum(["expedition.completed", "enemy.defeated", "item.acquired"]),
  targetId: z.string().min(1),
  quantity: z.number().int().positive().max(1000).default(1),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

function parseObjectives(value: Prisma.JsonValue): QuestObjective[] {
  const parsed = z.array(objectiveSchema).safeParse(value);
  if (!parsed.success || parsed.data.length === 0) {
    throw new AppError("Quest objective configuration is invalid.", "INVALID_QUEST_CONFIGURATION", 500);
  }
  return parsed.data;
}

function readProgress(value: Prisma.JsonValue) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const progress: Record<string, number> = {};
  for (const [key, count] of Object.entries(value)) {
    if (Number.isSafeInteger(count) && (count as number) >= 0) progress[key] = count as number;
  }
  return progress;
}

function eventMatchesObjective(
  objective: QuestObjective,
  event: { eventType: string; targetId: string },
) {
  const expectedType: Record<QuestObjectiveType, string> = {
    EXPEDITIONS_COMPLETED: "expedition.completed",
    ENEMY_DEFEATED: "enemy.defeated",
    ITEM_ACQUIRED: "item.acquired",
  };
  return expectedType[objective.type] === event.eventType
    && (!objective.targetId || objective.targetId === event.targetId);
}

export async function syncQuestQueueEntries(
  tx: Prisma.TransactionClient,
  characterId: string,
) {
  const [progressRecords, questEntries, maxPosition] = await Promise.all([
    tx.questProgress.findMany({
      where: { characterId },
      orderBy: [{ acceptedAt: "asc" }, { id: "asc" }],
    }),
    tx.activityQueueEntry.findMany({
      where: { characterId, activityType: "QUEST" },
      orderBy: [{ position: "asc" }],
    }),
    tx.activityQueueEntry.aggregate({
      where: { characterId },
      _max: { position: true },
    }),
  ]);
  let nextPosition = (maxPosition._max.position ?? -1) + 1;
  const keepIds = new Set<string>();

  for (const progress of progressRecords) {
    const status = progress.status === "ACTIVE"
      ? "ACTIVE"
      : progress.status === "FAILED"
        ? "FAILED"
        : "COMPLETED";
    const [existing, ...duplicates] = questEntries.filter((entry) =>
      entry.activityId === progress.questId,
    );
    if (duplicates.length > 0) {
      await tx.activityQueueEntry.deleteMany({
        where: { id: { in: duplicates.map((entry) => entry.id) } },
      });
    }
    if (!existing) {
      await tx.activityQueueEntry.create({
        data: {
          characterId,
          activityType: "QUEST",
          activityId: progress.questId,
          position: nextPosition,
          status,
          scheduledAt: progress.acceptedAt,
          startedAt: progress.acceptedAt,
          completedAt: progress.completedAt,
          rewardClaimedAt: progress.claimedAt,
        },
      });
      nextPosition += 1;
      continue;
    }
    keepIds.add(existing.id);
    if (
      existing.status !== status
      || existing.startedAt?.getTime() !== progress.acceptedAt.getTime()
      || existing.completedAt?.getTime() !== progress.completedAt?.getTime()
      || existing.rewardClaimedAt?.getTime() !== progress.claimedAt?.getTime()
    ) {
      await tx.activityQueueEntry.update({
        where: { id: existing.id },
        data: {
          status,
          startedAt: existing.startedAt ?? progress.acceptedAt,
          completedAt: progress.completedAt,
          rewardClaimedAt: progress.claimedAt,
        },
      });
    }
  }

  const staleIds = questEntries
    .filter((entry) => !keepIds.has(entry.id))
    .map((entry) => entry.id);
  if (staleIds.length > 0) {
    await tx.activityQueueEntry.deleteMany({ where: { id: { in: staleIds } } });
  }
}

export async function recordQuestEvent(
  tx: Prisma.TransactionClient,
  input: z.input<typeof eventSchema>,
) {
  const event = eventSchema.parse(input);
  await tx.$queryRaw(Prisma.sql`
    SELECT "id" FROM "Character" WHERE "id" = ${event.characterId} FOR UPDATE
  `);
  await syncQuestQueueEntries(tx, event.characterId);
  const inserted = await tx.questEvent.createMany({
    data: [{
      characterId: event.characterId,
      sourceKey: event.sourceKey,
      eventType: event.eventType,
      targetId: event.targetId,
      quantity: event.quantity,
      ...(event.metadata ? { metadata: event.metadata as Prisma.InputJsonValue } : {}),
    }],
    skipDuplicates: true,
  });
  if (inserted.count === 0) return false;

  const activeProgress = await tx.questProgress.findMany({
    where: { characterId: event.characterId, status: "ACTIVE", quest: { isActive: true } },
    include: { quest: true },
  });
  for (const progressRecord of activeProgress) {
    const objectives = parseObjectives(progressRecord.quest.objectives);
    const counts = readProgress(progressRecord.progress);
    let changed = false;
    for (let index = 0; index < objectives.length; index += 1) {
      const objective = objectives[index];
      const key = String(index);
      const current = Math.min(objective.targetCount, counts[key] ?? 0);
      if (!eventMatchesObjective(objective, event) || current >= objective.targetCount) continue;
      counts[key] = Math.min(objective.targetCount, current + event.quantity);
      changed = true;
    }
    if (!changed) continue;

    const completed = objectives.every((objective, index) =>
      (counts[String(index)] ?? 0) >= objective.targetCount,
    );
    if (!completed) {
      await tx.questProgress.update({
        where: { id: progressRecord.id },
        data: { progress: counts },
      });
      continue;
    }

    const minAsh = progressRecord.quest.isFinalLocationQuest
      ? progressRecord.quest.ashRewardMin
      : 1;
    const maxAsh = progressRecord.quest.isFinalLocationQuest
      ? progressRecord.quest.ashRewardMax
      : 1;
    const ashRandom = createSeededRandom(`quest-ash:${progressRecord.questId}:${secureSeed()}`);
    const ashSeals = minAsh >= maxAsh
      ? minAsh
      : minAsh + Math.floor(ashRandom() * (maxAsh - minAsh + 1));
    const baseRewards = parseActivityRewards(progressRecord.quest.rewards);
    const reward = await createActivityRewardStorage(
      tx,
      event.characterId,
      `quest:${progressRecord.questId}`,
      { ...baseRewards, ashSeals },
      progressRecord.quest.encounterLevel,
    );
    const completedAt = new Date();
    await tx.questProgress.update({
      where: { id: progressRecord.id },
      data: {
        status: "COMPLETED",
        progress: counts,
        completedAt,
        rewardStorageId: reward.storage.id,
      },
    });
    await tx.activityQueueEntry.updateMany({
      where: {
        characterId: event.characterId,
        activityType: "QUEST",
        activityId: progressRecord.questId,
        status: { in: ["ACTIVE", "QUEUED"] },
      },
      data: { status: "COMPLETED", completedAt },
    });
    const character = await tx.character.findUnique({
      where: { id: event.characterId },
    });
    if (character) {
      const combatSnapshot = await buildCombatSnapshot(character, tx);
      await tx.character.update({
        where: { id: event.characterId },
        data: { currentHp: combatSnapshot.maximumHp },
      });
    }
    if (progressRecord.quest.slug === "p1") {
      const pit = await tx.location.findUnique({
        where: { slug: "pit-of-oaths" },
        select: { id: true },
      });
      if (pit) {
        await tx.characterLocationUnlock.upsert({
          where: {
            characterId_locationId: {
              characterId: event.characterId,
              locationId: pit.id,
            },
          },
          create: { characterId: event.characterId, locationId: pit.id },
          update: {},
        });
      }
    }
  }
  return true;
}

export async function getQuestJournal(characterId: string, characterLevel: number) {
  const [templates, progressRecords] = await Promise.all([
    prisma.questTemplate.findMany({
      where: { isActive: true },
      include: { location: { select: { slug: true, name: true } } },
      orderBy: [{ requiredLevel: "asc" }, { name: "asc" }],
    }),
    prisma.questProgress.findMany({
      where: { characterId },
      include: { quest: { select: { slug: true } } },
    }),
  ]);
  const progressByQuest = new Map(progressRecords.map((record) => [record.questId, record]));
  const completedSlugs = new Set(
    progressRecords
      .filter((record) => record.status === "COMPLETED" || record.status === "CLAIMED")
      .map((record) => record.quest.slug),
  );

  return templates.map((template) => {
    const record = progressByQuest.get(template.id);
    const prerequisites = z.array(z.string()).safeParse(template.prerequisiteIds);
    if (!prerequisites.success) {
      throw new AppError("Quest prerequisite configuration is invalid.", "INVALID_QUEST_CONFIGURATION", 500);
    }
    const objectives = parseObjectives(template.objectives);
    const progress = record ? readProgress(record.progress) : {};
    const unlocked = characterLevel >= template.requiredLevel
      && prerequisites.data.every((slug) => completedSlugs.has(slug));
    const state = record?.status === "CLAIMED"
      ? "CLAIMED"
      : record?.status === "COMPLETED"
        ? "COMPLETED"
        : record?.status === "ACTIVE"
          ? "ACTIVE"
          : unlocked ? "AVAILABLE" : "LOCKED";
    return {
      id: template.id,
      slug: template.slug,
      name: template.name,
      description: template.description,
      location: template.location,
      requiredLevel: template.requiredLevel,
      prerequisiteIds: prerequisites.data,
      objectives: objectives.map((objective, index) => ({
        ...objective,
        progress: Math.min(objective.targetCount, progress[String(index)] ?? 0),
      })),
      rewards: {
        ...parseActivityRewards(template.rewards),
        ashRewardMin: template.ashRewardMin,
        ashRewardMax: template.ashRewardMax,
      },
      state,
      acceptedAt: record?.acceptedAt.toISOString() ?? null,
      completedAt: record?.completedAt?.toISOString() ?? null,
      claimedAt: record?.claimedAt?.toISOString() ?? null,
    };
  });
}

export async function acceptQuest(characterId: string, characterLevel: number, questId: string) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE
    `);
    await syncQuestQueueEntries(tx, characterId);
    const quest = await tx.questTemplate.findFirst({
      where: { isActive: true, OR: [{ id: questId }, { slug: questId }] },
      include: { location: { select: { slug: true } } },
    });
    if (!quest) throw new AppError("Quest not found.", "QUEST_NOT_FOUND", 404);
    const existing = await tx.questProgress.findUnique({
      where: { characterId_questId: { characterId, questId: quest.id } },
    });
    if (existing) return existing;
    const currentLocation = await tx.character.findUnique({
      where: { id: characterId },
      select: { currentLocationSlug: true },
    });
    if (currentLocation?.currentLocationSlug !== quest.location.slug) {
      throw new AppError("Quests can only be accepted from their current location.", "LOCATION_NOT_CURRENT", 409);
    }
    await assertLocationUnlocked(tx, characterId, characterLevel, quest.location.slug);
    if (characterLevel < quest.requiredLevel) {
      throw new AppError("Character level is insufficient for this quest.", "QUEST_LEVEL_REQUIRED", 409);
    }

    const prerequisites = z.array(z.string()).safeParse(quest.prerequisiteIds);
    if (!prerequisites.success) {
      throw new AppError("Quest prerequisite configuration is invalid.", "INVALID_QUEST_CONFIGURATION", 500);
    }
    if (prerequisites.data.length > 0) {
      const completed = await tx.questProgress.findMany({
        where: {
          characterId,
          status: { in: ["COMPLETED", "CLAIMED"] },
          quest: { slug: { in: prerequisites.data } },
        },
        include: { quest: { select: { slug: true } } },
      });
      const completedSlugs = new Set(completed.map((record) => record.quest.slug));
      if (!prerequisites.data.every((slug) => completedSlugs.has(slug))) {
        throw new AppError("Quest prerequisites are not complete.", "QUEST_LOCKED", 409);
      }
    }
    await assertActivityQueueLimit(tx, characterId, "QUEST");
    const objectives = parseObjectives(quest.objectives);
    const progress = await tx.questProgress.create({
      data: {
        characterId,
        questId: quest.id,
        status: "ACTIVE",
        progress: Object.fromEntries(objectives.map((_, index) => [String(index), 0])),
      },
    });
    const maxPosition = await tx.activityQueueEntry.aggregate({
      where: { characterId },
      _max: { position: true },
    });
    await tx.activityQueueEntry.create({
      data: {
        characterId,
        activityType: "QUEST",
        activityId: quest.id,
        position: (maxPosition._max.position ?? -1) + 1,
        status: "ACTIVE",
        scheduledAt: progress.acceptedAt,
        startedAt: progress.acceptedAt,
      },
    });
    return progress;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

export async function claimQuestReward(characterId: string, questId: string) {
  try {
    return await retryTransientTransaction(() => prisma.$transaction(async (tx) => {
      const quest = await tx.questTemplate.findFirst({
        where: { OR: [{ id: questId }, { slug: questId }] },
        select: { id: true },
      });
      if (!quest) throw new AppError("Quest not found.", "QUEST_NOT_FOUND", 404);
      const progress = await tx.questProgress.findUnique({
        where: { characterId_questId: { characterId, questId: quest.id } },
      });
      if (!progress || progress.status !== "COMPLETED" || !progress.rewardStorageId) {
        throw new AppError("Quest reward is not ready to claim.", "QUEST_REWARD_NOT_READY", 409);
      }
      const result = await claimActivityRewardStorage(
        tx,
        characterId,
        `quest:${quest.id}`,
        quest.id,
      );
      for (const item of result.items) {
        await recordQuestEvent(tx, {
          characterId,
          sourceKey: `activity-reward:${result.storageId}:${item.rewardId}`,
          eventType: "item.acquired",
          targetId: item.templateId,
        });
      }
      return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
  } catch (error) {
    if (isRetryableTransactionConflict(error)) {
      throw new AppError("Quest reward claim conflicted with another request. Retry safely.", "CONFLICT", 409);
    }
    throw error;
  }
}

export async function hasCompletedQuest(characterId: string, questId: string) {
  const progress = await prisma.questProgress.findFirst({
    where: {
      characterId,
      status: { in: ["COMPLETED", "CLAIMED"] },
      quest: { OR: [{ id: questId }, { slug: questId }] },
    },
    select: { id: true },
  });
  return progress !== null;
}
