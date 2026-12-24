import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/database/client";
import { AppError } from "@/shared/errors/app-error";
import type { QuestObjective, QuestObjectiveType } from "../domain/types";
import { createActivityRewardStorage, claimActivityRewardStorage, parseActivityRewards } from "./activity-rewards";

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

export async function recordQuestEvent(
  tx: Prisma.TransactionClient,
  input: z.input<typeof eventSchema>,
) {
  const event = eventSchema.parse(input);
  await tx.$queryRaw(Prisma.sql`
    SELECT "id" FROM "Character" WHERE "id" = ${event.characterId} FOR UPDATE
  `);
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

    const reward = await createActivityRewardStorage(
      tx,
      event.characterId,
      `quest:${progressRecord.questId}`,
      progressRecord.quest.rewards,
      progressRecord.quest.encounterLevel,
    );
    await tx.questProgress.update({
      where: { id: progressRecord.id },
      data: {
        status: "COMPLETED",
        progress: counts,
        completedAt: new Date(),
        rewardStorageId: reward.storage.id,
      },
    });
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
      rewards: parseActivityRewards(template.rewards),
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
    const quest = await tx.questTemplate.findFirst({
      where: { isActive: true, OR: [{ id: questId }, { slug: questId }] },
    });
    if (!quest) throw new AppError("Quest not found.", "QUEST_NOT_FOUND", 404);
    const existing = await tx.questProgress.findUnique({
      where: { characterId_questId: { characterId, questId: quest.id } },
    });
    if (existing) return existing;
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
    const objectives = parseObjectives(quest.objectives);
    return tx.questProgress.create({
      data: {
        characterId,
        questId: quest.id,
        status: "ACTIVE",
        progress: Object.fromEntries(objectives.map((_, index) => [String(index), 0])),
      },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function claimQuestReward(characterId: string, questId: string) {
  return prisma.$transaction(async (tx) => {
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
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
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
