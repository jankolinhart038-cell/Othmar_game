import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCharacter } from "@/features/characters/application/character-service";
import { buildCombatSnapshot } from "@/features/combat/application/combat-snapshot";
import type { CombatResult, CombatSnapshot } from "@/features/combat/domain/types";
import { runCombat } from "@/features/combat/domain/engine";
import { generateEnemyForEncounter } from "@/features/enemies/application/enemy-service";
import type { EnemySnapshot } from "@/features/enemies/domain/types";
import { createSeededRandom, secureSeed } from "@/features/items/domain/rng";
import { prisma } from "@/infrastructure/database/client";
import { usesDemoPersistence } from "@/infrastructure/database/persistence-mode";
import { getSession } from "@/infrastructure/auth/session";
import { AppError } from "@/shared/errors/app-error";
import { reorderQueue, QueueLimitError, validateQueueLimit } from "../domain/queue";
import type { ActivityReport, ActivityType, ExpeditionItemDrop } from "../domain/types";
import {
  claimActivityRewardStorage,
  createActivityRewardStorage,
  parseActivityRewards,
} from "./activity-rewards";
import {
  acceptQuest,
  claimQuestReward,
  getQuestJournal,
  hasCompletedQuest,
  recordQuestEvent,
} from "./quest-service";

const scheduleSchema = z.object({
  activityType: z.enum(["QUEST", "EXPEDITION"]),
  activityId: z.string().min(1).max(100),
});
const reorderSchema = z.object({ entryId: z.string().min(1), position: z.number().int().nonnegative() });
const healingSchema = z.object({ thresholdPercent: z.number().min(0).max(1) });
const cancelSchema = z.object({ entryId: z.string().min(1) });
const questIdSchema = z.object({ questId: z.string().min(1).max(100) });

const itemRewardSchema = z.object({
  templateId: z.string().min(1),
  rarity: z.enum(["COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY"]).default("COMMON"),
  quantity: z.number().int().min(1).max(20).default(1),
});
const expeditionRewardsSchema = z.object({
  xpPerEnemy: z.number().int().nonnegative().default(0),
  goldPerEnemy: z.number().int().nonnegative().default(0),
  itemDrops: z.array(itemRewardSchema.extend({
    chance: z.number().min(0).max(1),
  })).default([]),
});
const rankSchema = z.enum(["NORMAL", "ELITE", "BOSS"]);
const archetypeSchema = z.enum(["BEAST", "WARRIOR", "TANK", "ASSASSIN", "MAGE", "GUARDIAN", "BALANCED"]);
const enemySnapshotSchema = z.object({
  templateId: z.string(),
  templateVersion: z.number().int(),
  generatorVersion: z.string(),
  name: z.string(),
  rank: rankSchema,
  archetype: archetypeSchema,
  encounterLevel: z.number().int(),
  stats: z.object({
    maxHp: z.number(),
    minDamage: z.number(),
    maxDamage: z.number(),
    attackType: z.enum(["PHYSICAL", "MAGICAL"]),
    armor: z.number(),
    magicalDefense: z.number(),
    evadeChance: z.number(),
    criticalChance: z.number(),
    criticalDamageMultiplier: z.number(),
    damageMitigation: z.number(),
  }),
  xpReward: z.number().int().nonnegative(),
  goldReward: z.number().int().nonnegative(),
  generationSeed: z.string(),
});
const combatSnapshotSchema = z.object({
  id: z.string(),
  name: z.string(),
  maximumHp: z.number(),
  remainingHp: z.number(),
  strength: z.number(),
  agility: z.number(),
  intelligence: z.number(),
  endurance: z.number(),
  luck: z.number(),
  weapon: z.object({
    templateId: z.string(),
    name: z.string(),
    damageType: z.enum(["PHYSICAL", "MAGICAL"]),
    primaryAttribute: z.enum(["strength", "agility", "intelligence"]),
    minDamage: z.number(),
    maxDamage: z.number(),
  }).nullable(),
  directAttack: z.object({
    attackType: z.enum(["PHYSICAL", "MAGICAL"]),
    minDamage: z.number(),
    maxDamage: z.number(),
  }).nullable().optional(),
  enemyMetadata: z.object({
    templateId: z.string(),
    templateVersion: z.number().int(),
    generatorVersion: z.string(),
    encounterLevel: z.number().int(),
    rank: rankSchema,
    archetype: archetypeSchema,
    generationSeed: z.string(),
  }).optional(),
  armor: z.number(),
  magicalDefense: z.number(),
  evadeChance: z.number(),
  criticalChance: z.number(),
  criticalDamageMultiplier: z.number(),
  damageMitigation: z.number(),
  physicalArmorPenetration: z.number(),
  magicalDefensePenetration: z.number(),
});
const combatResultSchema = z.object({
  combatId: z.string(),
  combatType: z.enum(["PVE", "PVP"]),
  seed: z.string(),
  status: z.enum(["VICTORY", "DEFEAT", "DRAW"]),
  winnerId: z.string().nullable(),
  loserId: z.string().nullable(),
  totalTurns: z.number().int(),
  initialCombatantSnapshots: z.tuple([combatSnapshotSchema, combatSnapshotSchema]),
  finalCombatantStates: z.tuple([combatSnapshotSchema, combatSnapshotSchema]),
  combatLog: z.array(z.object({
    turnNumber: z.number().int(),
    attackerId: z.string(),
    defenderId: z.string(),
    actionType: z.enum(["HIT", "CRITICAL", "EVADE"]),
    baseDamage: z.number(),
    offensiveDamage: z.number(),
    wasEvaded: z.boolean(),
    wasCritical: z.boolean(),
    criticalMultiplier: z.number(),
    defenseReduction: z.number(),
    mitigationReduction: z.number(),
    finalDamage: z.number(),
    defenderRemainingHp: z.number(),
  })),
  createdAt: z.string(),
});
const rewardSummarySchema = z.object({
  xp: z.number().int().nonnegative(),
  gold: z.number().int().nonnegative(),
  items: z.array(itemRewardSchema),
});
const locationUnlockSchema = z.object({
  all: z.array(z.discriminatedUnion("type", [
    z.object({ type: z.literal("MIN_LEVEL"), value: z.number().int().positive() }),
    z.object({ type: z.literal("QUEST_COMPLETED"), questId: z.string() }),
  ])).default([]),
});

type ActivityContext = {
  character: NonNullable<Awaited<ReturnType<typeof getCharacter>>>;
  session: NonNullable<Awaited<ReturnType<typeof getSession>>>;
};

function assertPersistentActivities() {
  if (usesDemoPersistence()) {
    throw new AppError("Activities require the isolated PostgreSQL database.", "DATABASE_REQUIRED", 503);
  }
}

async function requireCharacter(): Promise<ActivityContext> {
  assertPersistentActivities();
  const session = await getSession();
  if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  const character = await getCharacter();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  return { session, character };
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function parseEnemySnapshots(value: Prisma.JsonValue): EnemySnapshot[] {
  const parsed = z.array(enemySnapshotSchema).safeParse(value);
  if (!parsed.success) throw new AppError("Stored enemy snapshot is invalid.", "INVALID_EXPEDITION_SNAPSHOT", 500);
  return parsed.data;
}

function parseCombatResults(value: Prisma.JsonValue): CombatResult[] {
  const parsed = z.array(combatResultSchema).safeParse(value);
  if (!parsed.success) throw new AppError("Stored combat result is invalid.", "INVALID_COMBAT_RESULT", 500);
  return parsed.data as CombatResult[];
}

function parseCombatSnapshot(value: Prisma.JsonValue): CombatSnapshot {
  const parsed = combatSnapshotSchema.safeParse(value);
  if (!parsed.success) throw new AppError("Stored character snapshot is invalid.", "INVALID_EXPEDITION_SNAPSHOT", 500);
  return parsed.data;
}

function parseRewardSummary(value: Prisma.JsonValue): z.infer<typeof rewardSummarySchema> {
  const parsed = rewardSummarySchema.safeParse(value);
  if (!parsed.success) throw new AppError("Stored reward summary is invalid.", "INVALID_REWARD_SUMMARY", 500);
  return parsed.data;
}

function toEnemyCombatSnapshot(snapshot: EnemySnapshot, combatantId: string): CombatSnapshot {
  return {
    id: combatantId,
    name: snapshot.name,
    maximumHp: snapshot.stats.maxHp,
    remainingHp: snapshot.stats.maxHp,
    strength: 10,
    agility: 10,
    intelligence: 10,
    endurance: 10,
    luck: 10,
    weapon: null,
    directAttack: {
      attackType: snapshot.stats.attackType,
      minDamage: snapshot.stats.minDamage,
      maxDamage: snapshot.stats.maxDamage,
    },
    enemyMetadata: {
      templateId: snapshot.templateId,
      templateVersion: snapshot.templateVersion,
      generatorVersion: snapshot.generatorVersion,
      encounterLevel: snapshot.encounterLevel,
      rank: snapshot.rank,
      archetype: snapshot.archetype,
      generationSeed: snapshot.generationSeed,
    },
    armor: snapshot.stats.armor,
    magicalDefense: snapshot.stats.magicalDefense,
    evadeChance: snapshot.stats.evadeChance,
    criticalChance: snapshot.stats.criticalChance,
    criticalDamageMultiplier: snapshot.stats.criticalDamageMultiplier,
    damageMitigation: snapshot.stats.damageMitigation,
    physicalArmorPenetration: 0,
    magicalDefensePenetration: 0,
  };
}

async function lockCharacter(tx: Prisma.TransactionClient, characterId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE
  `);
  if (rows.length === 0) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
}

async function readActivityQueue(characterId: string) {
  const entries = await prisma.activityQueueEntry.findMany({
    where: { characterId },
    orderBy: [{ position: "asc" }, { scheduledAt: "asc" }],
  });
  const resultIds = entries.flatMap((entry) => entry.resultId ? [entry.resultId] : []);
  const instanceIds = [...new Set(resultIds)];
  const [instances, storages] = await Promise.all([
    instanceIds.length
      ? prisma.expeditionInstance.findMany({
          where: { id: { in: instanceIds }, characterId },
          include: { template: { select: { name: true, encounterCount: true, encounterIntervalSeconds: true } } },
        })
      : Promise.resolve([]),
    instanceIds.length
      ? prisma.activityRewardStorage.findMany({
          where: { characterId, activityId: { in: instanceIds } },
          select: { activityId: true, claimed: true },
        })
      : Promise.resolve([]),
  ]);
  const byInstance = new Map(instances.map((instance) => [instance.id, instance]));
  const claimedByInstance = new Map(storages.map((storage) => [storage.activityId, storage.claimed]));
  const templates = await prisma.expeditionTemplate.findMany({
    where: { id: { in: [...new Set(entries.filter((entry) => entry.activityType === "EXPEDITION").map((entry) => entry.activityId))] } },
    select: { id: true, name: true },
  });
  const nameByTemplate = new Map(templates.map((template) => [template.id, template.name]));

  return entries.map((entry) => {
    const instance = entry.resultId ? byInstance.get(entry.resultId) : undefined;
    return {
      id: entry.id,
      activityType: entry.activityType as ActivityType,
      activityId: entry.activityId,
      name: nameByTemplate.get(entry.activityId) ?? instance?.template.name ?? entry.activityId,
      position: entry.position,
      status: entry.status,
      scheduledAt: entry.scheduledAt.toISOString(),
      startedAt: entry.startedAt?.toISOString() ?? null,
      completedAt: entry.completedAt?.toISOString() ?? instance?.completedAt?.toISOString() ?? null,
      resultId: entry.resultId,
      nextEncounterAt: instance?.nextEncounterAt?.toISOString() ?? null,
      endsAt: instance
        ? new Date(instance.startedAt.getTime() + instance.template.encounterCount * instance.template.encounterIntervalSeconds * 1000).toISOString()
        : null,
      currentEncounterIndex: instance?.currentEncounterIndex ?? 0,
      encounterCount: instance?.template.encounterCount ?? null,
      rewardSummary: instance ? parseRewardSummary(instance.rewardSummary) : null,
      rewardClaimed: entry.resultId ? (claimedByInstance.get(entry.resultId) ?? true) : false,
      claimedAt: instance?.claimedAt?.toISOString() ?? null,
    };
  });
}

async function parseLocationAvailability(characterId: string, level: number) {
  const locations = await prisma.location.findMany({
    where: { isActive: true },
    orderBy: [{ minLevel: "asc" }, { name: "asc" }],
  });
  return locations.map((location) => {
    const parsed = locationUnlockSchema.safeParse(location.unlockRules);
    if (!parsed.success) {
      throw new AppError("Location unlock rules are invalid.", "INVALID_LOCATION_CONFIGURATION", 500);
    }
    return {
      id: location.id,
      slug: location.slug,
      name: location.name,
      description: location.description,
      minLevel: location.minLevel,
      unlocked: location.minLevel <= level && parsed.data.all.every((rule) =>
        rule.type === "MIN_LEVEL"
          ? level >= rule.value
          : false,
      ),
      requirements: parsed.data.all,
    };
  }).map(async (location) => {
    const rules = await Promise.all(location.requirements.map(async (rule) =>
      rule.type === "QUEST_COMPLETED"
        ? hasCompletedQuest(characterId, rule.questId)
        : level >= rule.value,
    ));
    return { ...location, unlocked: location.minLevel <= level && rules.every(Boolean) };
  }).reduce(async (previous, current) => [...await previous, await current], Promise.resolve([] as Array<{
    id: string; slug: string; name: string; description: string; minLevel: number;
    unlocked: boolean; requirements: Array<{ type: "MIN_LEVEL"; value: number } | { type: "QUEST_COMPLETED"; questId: string }>;
  }>));
}

export async function getLocations() {
  const { character } = await requireCharacter();
  const locations = await parseLocationAvailability(character.id, character.level);
  return locations.map(({ requirements, ...location }) => ({
    ...location,
    unlockRules: requirements,
  }));
}

export async function hasCompletedQuestForCharacter(characterId: string, questId: string) {
  assertPersistentActivities();
  return hasCompletedQuest(characterId, questId);
}

export async function getAvailableActivities() {
  const { character } = await requireCharacter();
  const [quests, locations] = await Promise.all([
    getQuestJournal(character.id, character.level),
    parseLocationAvailability(character.id, character.level),
  ]);
  const unlockedLocationIds = locations.filter((location) => location.unlocked).map((location) => location.id);
  const templates = await prisma.expeditionTemplate.findMany({
    where: {
      isActive: true,
      minLevel: { lte: character.level },
      maxLevel: { gte: character.level },
      locationId: { in: unlockedLocationIds },
    },
    include: { location: { select: { id: true, name: true } } },
    orderBy: [{ minLevel: "asc" }, { name: "asc" }],
  });
  const expeditions = await Promise.all(templates.map(async (template) => {
    const enemyIds = z.array(z.string().min(1)).safeParse(template.allowedEnemyIds);
    const ranks = z.array(rankSchema).safeParse(template.allowedRanks);
    const rankWeights = z.record(z.string(), z.number().nonnegative()).safeParse(template.rankWeights);
    const rewards = expeditionRewardsSchema.safeParse(template.rewards);
    const completionBonus = z.object({
      xp: z.number().int().nonnegative(),
      gold: z.number().int().nonnegative(),
      items: z.array(itemRewardSchema).default([]),
    }).safeParse(template.completionBonus);
    if (!enemyIds.success || !ranks.success || !rankWeights.success || !rewards.success || !completionBonus.success) {
      throw new AppError("Expedition template configuration is invalid.", "INVALID_EXPEDITION_CONFIGURATION", 500);
    }
    const enemyTemplates = await prisma.enemyTemplate.findMany({
      where: {
        isActive: true,
        OR: [{ id: { in: enemyIds.data } }, { slug: { in: enemyIds.data } }],
        rank: { in: ranks.data },
      },
      select: { id: true, slug: true, name: true, rank: true, minLevel: true, maxLevel: true },
      orderBy: { name: "asc" },
    });
    if (enemyTemplates.length === 0) {
      throw new AppError("Expedition has no active enemies.", "INVALID_EXPEDITION_CONFIGURATION", 500);
    }
    return {
      id: template.id,
      slug: template.slug,
      name: template.name,
      description: template.description,
      location: template.location,
      minLevel: template.minLevel,
      maxLevel: template.maxLevel,
      encounterCount: template.encounterCount,
      encounterIntervalSeconds: template.encounterIntervalSeconds,
      enemies: enemyTemplates.map((enemy) => ({ ...enemy, image: "/assets/placeholder.png" })),
      rewards: rewards.data,
      completionBonus: completionBonus.data,
    };
  }));
  return { quests, expeditions };
}

async function chooseEnemySnapshots(
  tx: Prisma.TransactionClient,
  template: {
    id: string;
    allowedEnemyIds: Prisma.JsonValue;
    allowedRanks: Prisma.JsonValue;
    rankWeights: Prisma.JsonValue;
    encounterCount: number;
    enemyLevelOffset: number;
  },
  character: { id: string; level: number },
  seed: string,
) {
  const ids = z.array(z.string().min(1)).safeParse(template.allowedEnemyIds);
  const ranks = z.array(rankSchema).safeParse(template.allowedRanks);
  const weights = z.record(z.string(), z.number().nonnegative()).safeParse(template.rankWeights);
  if (!ids.success || !ranks.success || !weights.success) {
    throw new AppError("Expedition enemy configuration is invalid.", "INVALID_EXPEDITION_CONFIGURATION", 500);
  }
  const candidates = await tx.enemyTemplate.findMany({
    where: {
      isActive: true,
      OR: [{ id: { in: ids.data } }, { slug: { in: ids.data } }],
      rank: { in: ranks.data },
    },
    select: { id: true, slug: true, rank: true, minLevel: true, maxLevel: true },
    orderBy: { id: "asc" },
  });
  if (candidates.length === 0) {
    throw new AppError("Expedition has no active enemies.", "INVALID_EXPEDITION_CONFIGURATION", 500);
  }
  const weighted = candidates
    .map((candidate) => ({ candidate, weight: weights.data[candidate.rank] ?? 0 }))
    .filter((entry) => entry.weight > 0);
  if (weighted.length === 0) {
    throw new AppError("Expedition enemy ranks have no positive weight.", "INVALID_EXPEDITION_CONFIGURATION", 500);
  }

  const random = createSeededRandom(seed);
  const snapshots: EnemySnapshot[] = [];
  for (let index = 0; index < template.encounterCount; index += 1) {
    const totalWeight = weighted.reduce((sum, entry) => sum + entry.weight, 0);
    let roll = random() * totalWeight;
    let chosen = weighted[weighted.length - 1].candidate;
    for (const entry of weighted) {
      roll -= entry.weight;
      if (roll < 0) {
        chosen = entry.candidate;
        break;
      }
    }
    const desiredLevel = character.level + template.enemyLevelOffset;
    const encounterLevel = Math.max(chosen.minLevel, Math.min(chosen.maxLevel, desiredLevel));
    snapshots.push(await generateEnemyForEncounter(chosen.id, encounterLevel, character.level));
  }
  return snapshots;
}

async function startNextActivity(
  tx: Prisma.TransactionClient,
  characterId: string,
  now: Date,
) {
  const active = await tx.activityQueueEntry.findFirst({
    where: { characterId, status: "ACTIVE" },
    select: { id: true },
  });
  if (active) return;
  const next = await tx.activityQueueEntry.findFirst({
    where: { characterId, status: "QUEUED", activityType: "EXPEDITION" },
    orderBy: [{ position: "asc" }, { scheduledAt: "asc" }],
  });
  if (!next) return;

  const character = await tx.character.findUnique({ where: { id: characterId } });
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  const template = await tx.expeditionTemplate.findFirst({
    where: { isActive: true, OR: [{ id: next.activityId }, { slug: next.activityId }] },
  });
  if (!template || character.level < template.minLevel || character.level > template.maxLevel) {
    await tx.activityQueueEntry.update({
      where: { id: next.id },
      data: { status: "FAILED", completedAt: now },
    });
    return startNextActivity(tx, characterId, now);
  }
  const seed = secureSeed();
  const enemySnapshots = await chooseEnemySnapshots(tx, template, character, seed);
  const playerSnapshot = await buildCombatSnapshot(character, tx);
  const rewards = expeditionRewardsSchema.safeParse(template.rewards);
  if (!rewards.success) {
    throw new AppError("Expedition reward configuration is invalid.", "INVALID_EXPEDITION_CONFIGURATION", 500);
  }
  const completedBonus = parseActivityRewards(template.completionBonus);
  const firstEncounterAt = new Date(now.getTime() + template.encounterIntervalSeconds * 1000);
  const instance = await tx.expeditionInstance.create({
    data: {
      characterId,
      templateId: template.id,
      status: "ACTIVE",
      startedAt: now,
      nextEncounterAt: firstEncounterAt,
      seed,
      playerSnapshot: asJson(playerSnapshot),
      enemySnapshots: asJson(enemySnapshots),
      combatResults: [],
      currentHp: playerSnapshot.maximumHp,
      rewardSummary: asJson({ xp: 0, gold: 0, items: [] }),
      healingThreshold: 0.4,
      encounters: {
        create: enemySnapshots.map((enemySnapshot, index) => ({
          index,
          scheduledAt: new Date(firstEncounterAt.getTime()
            + index * template.encounterIntervalSeconds * 1000),
          status: "PENDING",
          enemySnapshot: asJson(enemySnapshot),
        })),
      },
    },
  });
  await tx.activityQueueEntry.update({
    where: { id: next.id },
    data: { status: "ACTIVE", startedAt: now, resultId: instance.id },
  });
  void rewards;
  void completedBonus;
}

function queueLimitMessage(error: unknown): never {
  if (error instanceof QueueLimitError) {
    throw new AppError(error.message, "ACTIVITY_QUEUE_LIMIT", 409);
  }
  throw error;
}

export async function scheduleActivity(input: unknown) {
  const data = scheduleSchema.parse(input);
  const { character } = await requireCharacter();
  if (data.activityType === "QUEST") {
    await acceptQuest(character.id, character.level, data.activityId);
    return readActivityQueue(character.id);
  }

  const now = new Date();
  try {
    await prisma.$transaction(async (tx) => {
      await lockCharacter(tx, character.id);
      const entries = await tx.activityQueueEntry.findMany({
        where: { characterId: character.id, status: { in: ["QUEUED", "ACTIVE"] } },
      });
      validateQueueLimit(entries.map((entry) => ({
        ...entry,
        activityType: entry.activityType as ActivityType,
        status: entry.status as "QUEUED" | "ACTIVE" | "COMPLETED" | "FAILED",
        scheduledAt: entry.scheduledAt.toISOString(),
        startedAt: entry.startedAt?.toISOString() ?? null,
        completedAt: entry.completedAt?.toISOString() ?? null,
      })), "EXPEDITION");
      const template = await tx.expeditionTemplate.findFirst({
        where: { isActive: true, OR: [{ id: data.activityId }, { slug: data.activityId }] },
        include: { location: { select: { isActive: true } } },
      });
      if (!template) throw new AppError("Expedition not found.", "ACTIVITY_NOT_FOUND", 404);
      if (character.level < template.minLevel || character.level > template.maxLevel) {
        throw new AppError("Character level is outside this expedition's range.", "EXPEDITION_LEVEL_REQUIRED", 409);
      }
      if (!template.location.isActive) throw new AppError("Expedition location is unavailable.", "LOCATION_LOCKED", 409);
      const maxPosition = await tx.activityQueueEntry.aggregate({
        where: { characterId: character.id },
        _max: { position: true },
      });
      await tx.activityQueueEntry.create({
        data: {
          characterId: character.id,
          activityType: "EXPEDITION",
          activityId: template.id,
          position: (maxPosition._max.position ?? -1) + 1,
          status: "QUEUED",
          scheduledAt: now,
        },
      });
      await startNextActivity(tx, character.id, now);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    queueLimitMessage(error);
  }
  return readActivityQueue(character.id);
}

export async function acceptQuestActivity(input: unknown) {
  const { questId } = questIdSchema.parse(input);
  const { character } = await requireCharacter();
  await acceptQuest(character.id, character.level, questId);
  return getQuestJournal(character.id, character.level);
}

export async function claimQuestActivity(input: unknown) {
  const { questId } = questIdSchema.parse(input);
  const { character } = await requireCharacter();
  return claimQuestReward(character.id, questId);
}

export async function getQueue() {
  const { character } = await requireCharacter();
  await resolveDueActivities();
  return readActivityQueue(character.id);
}

export async function cancelQueuedActivity(input: unknown) {
  const { entryId } = cancelSchema.parse(input);
  const { character } = await requireCharacter();
  await prisma.$transaction(async (tx) => {
    await lockCharacter(tx, character.id);
    const entry = await tx.activityQueueEntry.findFirst({
      where: { id: entryId, characterId: character.id },
    });
    if (!entry) throw new AppError("Activity not found.", "ACTIVITY_NOT_FOUND", 404);
    if (entry.status !== "QUEUED") {
      throw new AppError("Only queued activities can be cancelled.", "ACTIVE_ACTIVITY", 409);
    }
    await tx.activityQueueEntry.delete({ where: { id: entry.id } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  return readActivityQueue(character.id);
}

export async function reorderActivityQueue(input: unknown) {
  const data = reorderSchema.parse(input);
  const { character } = await requireCharacter();
  await prisma.$transaction(async (tx) => {
    await lockCharacter(tx, character.id);
    const entries = await tx.activityQueueEntry.findMany({ where: { characterId: character.id } });
    const queue = entries.map((entry) => ({
      id: entry.id,
      characterId: entry.characterId,
      activityType: entry.activityType as ActivityType,
      activityId: entry.activityId,
      position: entry.position,
      status: entry.status as "QUEUED" | "ACTIVE" | "COMPLETED" | "FAILED",
      scheduledAt: entry.scheduledAt.toISOString(),
      startedAt: entry.startedAt?.toISOString() ?? null,
      completedAt: entry.completedAt?.toISOString() ?? null,
    }));
    try {
      reorderQueue(queue, data.entryId, data.position);
    } catch (error) {
      if (error instanceof Error) throw new AppError(error.message, "ACTIVITY_NOT_QUEUED", 409);
      throw error;
    }
    const queued = queue.filter((entry) => entry.status === "QUEUED");
    const maxPosition = entries.reduce((max, entry) => Math.max(max, entry.position), -1);
    await tx.activityQueueEntry.updateMany({
      where: { characterId: character.id, status: "QUEUED" },
      data: { position: { increment: maxPosition + queued.length + 2 } },
    });
    for (let index = 0; index < queued.length; index += 1) {
      await tx.activityQueueEntry.update({
        where: { id: queued[index].id },
        data: { position: maxPosition + index + 1 },
      });
    }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  return readActivityQueue(character.id);
}

export async function updateHealingThreshold(input: unknown) {
  const data = healingSchema.parse(input);
  const { character } = await requireCharacter();
  await prisma.expeditionInstance.updateMany({
    where: { characterId: character.id, status: "ACTIVE" },
    data: { healingThreshold: data.thresholdPercent },
  });
  return { thresholdPercent: data.thresholdPercent };
}

function itemDropsForEncounter(
  seed: string,
  index: number,
  drops: ExpeditionItemDrop[],
) {
  const random = createSeededRandom(`${seed}:loot:${index}`);
  return drops.flatMap((drop) => random() < drop.chance
    ? [{ templateId: drop.templateId, rarity: drop.rarity, quantity: drop.quantity }]
    : []);
}

async function resolveOneDueEncounter(characterId: string, expeditionId: string, now: Date) {
  return prisma.$transaction(async (tx) => {
    await lockCharacter(tx, characterId);
    const instance = await tx.expeditionInstance.findFirst({
      where: {
        id: expeditionId,
        characterId,
        status: "ACTIVE",
        nextEncounterAt: { lte: now },
      },
      include: { template: true },
    });
    if (!instance) return false;
    const enemies = parseEnemySnapshots(instance.enemySnapshots);
    const playerSnapshot = parseCombatSnapshot(instance.playerSnapshot);
    const oldResults = parseCombatResults(instance.combatResults);
    const summary = parseRewardSummary(instance.rewardSummary);
    const index = instance.currentEncounterIndex;
    const enemy = enemies[index];
    if (!enemy) {
      throw new AppError("Expedition encounter snapshot is missing.", "INVALID_EXPEDITION_SNAPSHOT", 500);
    }
    const encounter = await tx.expeditionEncounter.findUnique({
      where: { expeditionId_index: { expeditionId: instance.id, index } },
    });
    if (!encounter || encounter.status !== "PENDING") {
      throw new AppError("Expedition encounter state is inconsistent.", "INVALID_EXPEDITION_STATE", 500);
    }
    if (encounter.scheduledAt > now) return false;

    const savedPlayer = { ...playerSnapshot, remainingHp: instance.currentHp };
    const result = runCombat({
      combatId: `activity-combat-${instance.id}-${index}`,
      combatType: "PVE",
      seed: `${instance.seed}:${index}`,
      attacker: savedPlayer,
      defender: toEnemyCombatSnapshot(enemy, `enemy-${instance.id}-${index}`),
      preserveRemainingHp: true,
    });
    const victory = result.status === "VICTORY";
    await tx.combatRecord.create({
      data: {
        id: result.combatId,
        combatType: result.combatType,
        status: result.status,
        seed: result.seed,
        winnerId: result.winnerId,
        loserId: result.loserId,
        totalTurns: result.totalTurns,
        snapshots: asJson(result.initialCombatantSnapshots),
        finalStates: asJson(result.finalCombatantStates),
        combatLog: asJson(result.combatLog),
        rewardClaimed: true,
        claimedAt: now,
        createdAt: new Date(result.createdAt),
      },
    });
    await tx.expeditionEncounter.update({
      where: { id: encounter.id },
      data: {
        status: victory ? "VICTORY" : "DEFEAT",
        resolvedAt: now,
        combatResult: asJson(result),
      },
    });

    const nextResults = [...oldResults, result];
    const nextIndex = index + 1;
    const nextHp = result.finalCombatantStates[0].remainingHp;
    const loses = !victory;
    const finished = loses || nextIndex >= instance.template.encounterCount;
    const nextStatus = loses ? "FAILED" : finished ? "COMPLETED" : "ACTIVE";
    const rewardsConfig = expeditionRewardsSchema.safeParse(instance.template.rewards);
    const completionBonus = parseActivityRewards(instance.template.completionBonus);
    if (!rewardsConfig.success) {
      throw new AppError("Expedition reward configuration is invalid.", "INVALID_EXPEDITION_CONFIGURATION", 500);
    }
    const nextSummary = {
      xp: summary.xp + (victory ? (enemy.xpReward || rewardsConfig.data.xpPerEnemy) : 0)
        + (finished && !loses ? completionBonus.xp : 0),
      gold: summary.gold + (victory ? (enemy.goldReward || rewardsConfig.data.goldPerEnemy) : 0)
        + (finished && !loses ? completionBonus.gold : 0),
      items: [
        ...summary.items,
        ...(victory ? itemDropsForEncounter(instance.seed, index, rewardsConfig.data.itemDrops) : []),
        ...(finished && !loses ? completionBonus.items : []),
      ],
    };
    if (victory) {
      await recordQuestEvent(tx, {
        characterId,
        sourceKey: `expedition:${instance.id}:enemy:${index}`,
        eventType: "enemy.defeated",
        targetId: enemy.templateId,
        metadata: { expeditionId: instance.id },
      });
    }
    if (finished && !loses) {
      await recordQuestEvent(tx, {
        characterId,
        sourceKey: `expedition:${instance.id}:completed`,
        eventType: "expedition.completed",
        targetId: instance.template.slug,
        metadata: { expeditionId: instance.id },
      });
    }

    const completedAt = finished ? now : null;
    const nextEncounterAt = finished
      ? null
      : new Date(encounter.scheduledAt.getTime() + instance.template.encounterIntervalSeconds * 1000);
    await tx.expeditionInstance.update({
      where: { id: instance.id },
      data: {
        status: nextStatus,
        currentEncounterIndex: nextIndex,
        currentHp: finished ? instance.currentHp : nextHp,
        nextEncounterAt,
        completedAt,
        combatResults: asJson(nextResults),
        rewardSummary: asJson(nextSummary),
      },
    });

    if (finished) {
      let storageId: string | null = null;
      if (nextSummary.xp > 0 || nextSummary.gold > 0 || nextSummary.items.length > 0) {
        const reward = await createActivityRewardStorage(
          tx,
          characterId,
          instance.id,
          nextSummary,
          instance.playerSnapshot && typeof instance.playerSnapshot === "object"
            ? Number((instance.playerSnapshot as { level?: number }).level ?? enemy.encounterLevel)
            : enemy.encounterLevel,
        );
        storageId = reward.storage.id;
      }
      await tx.activityQueueEntry.updateMany({
        where: { characterId, resultId: instance.id, status: "ACTIVE" },
        data: {
          status: nextStatus,
          completedAt: now,
          rewardClaimedAt: storageId ? null : now,
        },
      });
    }
    return true;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function resolveDueActivities() {
  const { character } = await requireCharacter();
  const now = new Date();
  const active = await prisma.expeditionInstance.findMany({
    where: { characterId: character.id, status: "ACTIVE", nextEncounterAt: { lte: now } },
    select: { id: true },
    orderBy: { nextEncounterAt: "asc" },
  });
  for (const expedition of active) {
    while (await resolveOneDueEncounter(character.id, expedition.id, now)) {
      // Resolve overdue encounters from their server-scheduled timestamps.
    }
  }
  await prisma.$transaction(async (tx) => {
    await lockCharacter(tx, character.id);
    await startNextActivity(tx, character.id, new Date());
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  return readActivityQueue(character.id);
}

export async function getActivityReport(activityId: string): Promise<ActivityReport> {
  const { character } = await requireCharacter();
  const instance = await prisma.expeditionInstance.findFirst({
    where: { id: activityId, characterId: character.id },
    include: {
      template: { select: { name: true } },
      encounters: { orderBy: { index: "asc" } },
    },
  });
  if (!instance) throw new AppError("Activity report not found.", "REPORT_NOT_FOUND", 404);
  if (instance.status === "ACTIVE") {
    throw new AppError("The expedition has not completed yet.", "REPORT_NOT_READY", 409);
  }
  const results = instance.encounters.flatMap((encounter) =>
    encounter.combatResult === null ? [] : [combatResultSchema.parse(encounter.combatResult) as CombatResult],
  );
  const summary = parseRewardSummary(instance.rewardSummary);
  return {
    id: instance.id,
    activityType: "EXPEDITION",
    name: instance.template.name,
    status: instance.status === "COMPLETED" ? "COMPLETED" : "FAILED",
    startedAt: instance.startedAt.toISOString(),
    completedAt: instance.completedAt?.toISOString() ?? new Date().toISOString(),
    xpEarned: summary.xp,
    goldEarned: summary.gold,
    combatResults: results,
    storedItemRewards: summary.items,
    reason: instance.status === "FAILED" ? "An expedition encounter was lost." : null,
  };
}

export async function claimStoredActivityRewards(activityId: string) {
  if (typeof activityId !== "string" || activityId.length === 0 || activityId.length > 100) {
    throw new AppError("Activity id is invalid.", "INVALID_ACTIVITY_ID", 400);
  }
  const { character } = await requireCharacter();
  return prisma.$transaction(async (tx) => {
    const instance = await tx.expeditionInstance.findFirst({
      where: { id: activityId, characterId: character.id },
      select: { id: true, status: true },
    });
    if (!instance) throw new AppError("Reward storage not found.", "REWARD_NOT_FOUND", 404);
    if (instance.status === "ACTIVE") throw new AppError("Expedition rewards are not ready.", "REWARD_NOT_READY", 409);
    const result = await claimActivityRewardStorage(tx, character.id, instance.id);
    for (const item of result.items) {
      await recordQuestEvent(tx, {
        characterId: character.id,
        sourceKey: `activity-reward:${result.storageId}:${item.rewardId}`,
        eventType: "item.acquired",
        targetId: item.templateId,
      });
    }
    await tx.expeditionInstance.update({
      where: { id: instance.id },
      data: { claimedAt: new Date() },
    });
    await tx.activityQueueEntry.updateMany({
      where: { characterId: character.id, resultId: instance.id },
      data: { rewardClaimedAt: new Date() },
    });
    return result;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function claimQuestRewardForCurrentCharacter(input: unknown) {
  return claimQuestActivity(input);
}
