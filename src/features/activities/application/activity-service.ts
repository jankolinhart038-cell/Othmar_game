import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCharacter } from "@/features/characters/application/character-service";
import { buildCombatSnapshot, toEnemyCombatSnapshot } from "@/features/combat/application/combat-snapshot";
import type { CombatResult, CombatSnapshot } from "@/features/combat/domain/types";
import { runCombat } from "@/features/combat/domain/engine";
import { generateEnemyForEncounter } from "@/features/enemies/application/enemy-service";
import type { EnemySnapshot } from "@/features/enemies/domain/types";
import { bossPhaseSchema, enemyAbilitySchema } from "@/features/enemies/domain/validation";
import { createSeededRandom, secureSeed } from "@/features/items/domain/rng";
import { prisma } from "@/infrastructure/database/client";
import { usesDemoPersistence } from "@/infrastructure/database/persistence-mode";
import { getSession } from "@/infrastructure/auth/session";
import { AppError } from "@/shared/errors/app-error";
import { reorderQueue } from "../domain/queue";
import {
  EXPEDITION_DIFFICULTY_ORDER,
  approximateRankProfile,
  encounterDurationSeconds,
  EXPEDITION_DIFFICULTY_PROFILES,
  isExpeditionDifficulty,
  failedEncounterXp,
  modifiedRankWeights,
  scaledCompletionBonus,
  scaledEnemyStats,
} from "../domain/expedition-rules";
import type {
  ActivityReport,
  ActivityType,
  ExpeditionDifficulty,
  ExpeditionItemDrop,
} from "../domain/types";
import {
  claimActivityRewardStorage,
  isRetryableTransactionConflict,
  retryTransientTransaction,
  stagePendingActivityRewards,
} from "./activity-rewards";
import {
  acceptQuest,
  claimQuestReward,
  getQuestJournal,
  hasCompletedQuest,
  recordQuestEvent,
  syncQuestQueueEntries,
} from "./quest-service";
import { assertActivityQueueLimit, renumberQueuedEntries, toQueueEntry } from "./activity-queue-limits";
import { applyAutomaticHealing } from "./activity-healing";
import { assertLocationUnlocked, getLocationUnlockStatuses } from "@/features/world/application/location-access";
import {
  consumeExpeditionEnergy,
  ensureExpeditionEnergy,
  refundExpeditionEnergy,
  reserveExpeditionEnergy,
  refreshExpeditionEnergy,
  EXPEDITION_MAX_DAILY_ENERGY,
} from "./expedition-energy";
import { expeditionCooldownSkipCost } from "./expedition-cooldown";
import { spendAshSeals } from "@/features/currency/application/ash-seal-service";
import { rollExpeditionAshSealDrop } from "./expedition-ash-seal-drop";

const scheduleSchema = z.object({
  activityType: z.enum(["QUEST", "EXPEDITION"]),
  activityId: z.string().min(1).max(100),
  difficulty: z.enum(["EASY", "NORMAL", "HARD", "VERY_HARD"]).optional(),
});
const reorderSchema = z.object({ entryId: z.string().min(1), position: z.number().int().nonnegative() });
const healingSchema = z.object({ thresholdPercent: z.number().min(0).max(1) });
const cancelSchema = z.object({ entryId: z.string().min(1) });
const questIdSchema = z.object({ questId: z.string().min(1).max(100) });
const retryExpeditionSchema = z.object({ expeditionId: z.string().min(1).max(100) });
const refreshEnergySchema = z.object({ operationId: z.string().min(1).max(128) });
const skipCooldownSchema = z.object({
  entryId: z.string().min(1),
  operationId: z.string().min(1).max(128),
});

const itemRewardSchema = z.object({
  templateId: z.string().min(1),
  rarity: z.enum(["COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY"]).default("COMMON"),
  quantity: z.number().int().min(1).max(20).default(1),
});
const expeditionRankSchema = z.enum(["NORMAL", "ELITE"]);
const expeditionDifficultySchema = z.enum(["EASY", "NORMAL", "HARD", "VERY_HARD"]);
const expeditionDropSchema = itemRewardSchema.extend({
  chance: z.number().min(0).max(1),
  rank: expeditionRankSchema.optional(),
  enemyTemplateId: z.string().min(1).optional(),
  difficulties: z.array(expeditionDifficultySchema).optional(),
});
const expeditionRewardsSchema = z.object({
  xpPerEnemy: z.number().int().nonnegative().default(0),
  goldPerEnemy: z.number().int().nonnegative().default(0),
  itemDrops: z.array(expeditionDropSchema).default([]),
});
const enemyRewardOverridesSchema = z.object({
  xpReward: z.number().int().nonnegative().optional(),
  goldReward: z.number().int().nonnegative().optional(),
}).passthrough();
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
  abilities: z.array(enemyAbilitySchema).default([]),
  bossPhases: z.array(bossPhaseSchema).default([]),
  imagePath: z.string().nullable().optional(),
  weaponImagePath: z.string().nullable().optional(),
});
const characterAppearanceSchema = z.object({
  version: z.literal(1),
  headShape: z.enum(["balanced", "angular", "broad", "narrow"]),
  eyeColor: z.enum(["ice-blue", "steel-grey", "muted-gold", "ember", "violet", "toxic-green", "crimson"]),
  hairStyle: z.enum(["close-cropped", "braided", "long", "wild", "none"]),
  facialHair: z.enum(["none", "short-beard", "full-beard", "braided-beard"]),
  skinTone: z.enum(["pale-ash", "stone-grey", "cold-ivory", "ash-grey", "coal", "charred"]),
  runePattern: z.enum(["sealed-band", "rune-lattice", "ward-mark", "fracture-veins", "root-vein", "torn-sigil"]),
  runeColor: z.enum(["ice-blue", "steel", "muted-gold", "carmine", "violet", "ember-orange", "toxic-green"]),
  boneGrowths: z.enum(["none", "brow-spurs", "cheek-spurs", "spine-crest"]),
  scars: z.enum(["none", "single-scar", "battle-scars", "ritual-scars"]),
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
    imagePath: z.string().nullable().optional(),
  }).nullable(),
  visuals: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("PLAYER"),
      race: z.enum(["VALKOR", "MORVATH"]),
      appearance: characterAppearanceSchema,
    }),
    z.object({
      kind: z.literal("ENEMY"),
      imagePath: z.string().nullable(),
      weaponImagePath: z.string().nullable(),
      archetype: archetypeSchema,
    }),
  ]).optional(),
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
  abilities: z.array(enemyAbilitySchema).default([]),
  bossPhases: z.array(bossPhaseSchema).default([]),
  activePhaseId: z.string().optional(),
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
  combatLog: z.array(z.union([
    z.object({
      eventType: z.literal("ATTACK").optional(),
      turnNumber: z.number().int(),
      roundNumber: z.number().int().optional(),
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
      abilityIds: z.array(z.string()).optional(),
      damageMultiplier: z.number().optional(),
    }),
    z.object({
      eventType: z.literal("ABILITY"),
      turnNumber: z.number().int(),
      roundNumber: z.number().int(),
      actorId: z.string(),
      targetId: z.string(),
      abilityId: z.string(),
      abilityName: z.string(),
      description: z.string(),
      effect: z.discriminatedUnion("type", [
        z.object({ type: z.literal("POWER_STRIKE"), damageMultiplier: z.number() }),
        z.object({ type: z.literal("POISON"), damagePercentOfTargetMaxHp: z.number() }),
      ]),
    }),
    z.object({
      eventType: z.literal("STATUS_TICK"),
      turnNumber: z.number().int(),
      roundNumber: z.number().int(),
      actorId: z.string(),
      targetId: z.string(),
      abilityId: z.string(),
      abilityName: z.string(),
      damage: z.number(),
      targetRemainingHp: z.number(),
    }),
    z.object({
      eventType: z.literal("PHASE_CHANGE"),
      turnNumber: z.number().int(),
      roundNumber: z.number().int(),
      combatantId: z.string(),
      phaseId: z.string(),
      phaseName: z.string(),
      hpPercent: z.number(),
    }),
  ])),
  createdAt: z.string(),
});
const rewardSummarySchema = z.object({
  xp: z.number().int().nonnegative(),
  gold: z.number().int().nonnegative(),
  items: z.array(itemRewardSchema),
});
const offerTemplateIdsSchema = z.array(z.string().min(1)).max(4);
const rankWeightsSchema = z.object({
  NORMAL: z.number().nonnegative().default(0),
  ELITE: z.number().nonnegative().default(0),
});
const difficultyProfileSchema = z.object({
  enemyLevelOffset: z.number().int().min(-10).max(10),
  enemyStrengthMultiplier: z.number().positive().max(5),
  rankWeightMultipliers: z.object({
    NORMAL: z.number().nonnegative().max(10),
    ELITE: z.number().nonnegative().max(10),
  }),
  durationMultiplier: z.number().positive().max(10),
  rewardMultiplier: z.number().nonnegative().max(10),
  lootChanceMultiplier: z.number().nonnegative().max(10),
  completionBonusMultiplier: z.number().nonnegative().max(10),
  maxItemDropsPerEncounter: z.number().int().nonnegative().max(20),
});
const difficultyProfilesSchema = z.object({
  EASY: difficultyProfileSchema,
  NORMAL: difficultyProfileSchema,
  HARD: difficultyProfileSchema,
  VERY_HARD: difficultyProfileSchema,
});
const difficultySchema = z.enum(["EASY", "NORMAL", "HARD", "VERY_HARD"]);
const expeditionCompletionBonusSchema = z.object({
  xp: z.number().int().nonnegative(),
  gold: z.number().int().nonnegative(),
  items: z.array(itemRewardSchema).default([]),
});
const encounterDurationByRankSchema = z.object({
  NORMAL: z.number().int().positive().optional(),
  ELITE: z.number().int().positive().optional(),
});
const expeditionRunConfigurationSchema = z.object({
  version: z.literal(1),
  difficulty: difficultySchema,
  profile: difficultyProfileSchema,
  playerLevelAtStart: z.number().int().positive(),
  encounterCount: z.number().int().positive(),
  allowedEnemyIds: z.array(z.string().min(1)).min(1),
  allowedRanks: z.array(expeditionRankSchema).min(1),
  rankWeights: rankWeightsSchema,
  enemyLevelBand: z.object({
    minimum: z.number().int().positive(),
    maximum: z.number().int().positive(),
    target: z.number().int().positive(),
  }),
  rankPlan: z.array(expeditionRankSchema).optional(),
  durationByRank: encounterDurationByRankSchema,
  fallbackDurationSeconds: z.number().int().positive(),
  templateTimingMultiplier: z.number().positive().max(100),
  templateCompletionBonusMultiplier: z.number().nonnegative().max(100),
  rewards: expeditionRewardsSchema,
  completionBonus: expeditionCompletionBonusSchema,
  completionItemDrops: z.array(expeditionDropSchema),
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

function parseExpeditionRunConfiguration(value: Prisma.JsonValue | null) {
  const parsed = expeditionRunConfigurationSchema.safeParse(value);
  if (
    !parsed.success
    || (parsed.data.rankPlan !== undefined && parsed.data.rankPlan.length !== parsed.data.encounterCount)
  ) {
    throw new AppError("Stored expedition configuration is invalid.", "INVALID_EXPEDITION_SNAPSHOT", 500);
  }
  return parsed.data;
}

function buildExpeditionRunConfiguration(
  template: {
    difficultyProfiles: Prisma.JsonValue | null;
    allowedEnemyIds: Prisma.JsonValue;
    allowedRanks: Prisma.JsonValue;
    rankWeights: Prisma.JsonValue;
    encounterCount: number;
    enemyLevelOffset: number;
    enemyMinLevel: number | null;
    enemyMaxLevel: number | null;
    encounterDurationByRank: Prisma.JsonValue | null;
    encounterIntervalSeconds: number;
    difficultyTimeMultiplier: number;
    completionBonusMultiplier: number;
    rewards: Prisma.JsonValue;
    completionBonus: Prisma.JsonValue;
    completionItemDrops: Prisma.JsonValue | null;
  },
  playerLevel: number,
  difficulty: ExpeditionDifficulty,
) {
  const profiles = template.difficultyProfiles === null
    ? { success: true as const, data: difficultyProfilesSchema.parse(EXPEDITION_DIFFICULTY_PROFILES) }
    : difficultyProfilesSchema.safeParse(template.difficultyProfiles);
  const enemyIds = z.array(z.string().min(1)).min(1).safeParse(template.allowedEnemyIds);
  const ranks = z.array(expeditionRankSchema).min(1).safeParse(template.allowedRanks);
  const weights = rankWeightsSchema.safeParse(template.rankWeights);
  const rewards = expeditionRewardsSchema.safeParse(template.rewards);
  const completionBonus = expeditionCompletionBonusSchema.safeParse(template.completionBonus);
  const completionItemDrops = z.array(expeditionDropSchema).safeParse(template.completionItemDrops ?? []);
  const durationByRank = encounterDurationByRankSchema.safeParse(template.encounterDurationByRank ?? {});
  const timingMultiplier = template.difficultyTimeMultiplier;
  const bonusMultiplier = template.completionBonusMultiplier;
  const minimumLevel = template.enemyMinLevel ?? 1;
  const maximumLevel = template.enemyMaxLevel ?? 100;
  if (
    !profiles.success
    || !enemyIds.success
    || !ranks.success
    || !weights.success
    || !rewards.success
    || !completionBonus.success
    || !completionItemDrops.success
    || !durationByRank.success
    || !Number.isInteger(template.encounterCount)
    || template.encounterCount < 1
    || !Number.isInteger(template.enemyLevelOffset)
    || !Number.isInteger(minimumLevel)
    || !Number.isInteger(maximumLevel)
    || minimumLevel < 1
    || maximumLevel < minimumLevel
    || !Number.isInteger(template.encounterIntervalSeconds)
    || template.encounterIntervalSeconds < 1
    || !Number.isFinite(timingMultiplier)
    || timingMultiplier <= 0
    || timingMultiplier > 100
    || !Number.isFinite(bonusMultiplier)
    || bonusMultiplier < 0
    || bonusMultiplier > 100
  ) {
    throw new AppError("Expedition template configuration is invalid.", "INVALID_EXPEDITION_CONFIGURATION", 500);
  }
  const profile = profiles.data[difficulty];
  const allowedRanks = ranks.data;
  const baseRankWeights = weights.data;
  const rankWeights = modifiedRankWeights(baseRankWeights, profile.rankWeightMultipliers);
  for (const rank of ["NORMAL", "ELITE"] as const) {
    if (!allowedRanks.includes(rank)) rankWeights[rank] = 0;
  }
  if (rankWeights.NORMAL + rankWeights.ELITE <= 0) {
    throw new AppError("Expedition rank configuration has no available enemy.", "INVALID_EXPEDITION_CONFIGURATION", 500);
  }
  const targetLevel = Math.max(
    minimumLevel,
    Math.min(maximumLevel, playerLevel + template.enemyLevelOffset + profile.enemyLevelOffset),
  );
  return expeditionRunConfigurationSchema.parse({
    version: 1,
    difficulty,
    profile,
    playerLevelAtStart: playerLevel,
    encounterCount: template.encounterCount,
    allowedEnemyIds: enemyIds.data,
    allowedRanks,
    rankWeights,
    enemyLevelBand: { minimum: minimumLevel, maximum: maximumLevel, target: targetLevel },
    durationByRank: durationByRank.data,
    fallbackDurationSeconds: template.encounterIntervalSeconds,
    templateTimingMultiplier: timingMultiplier,
    templateCompletionBonusMultiplier: bonusMultiplier,
    rewards: rewards.data,
    completionBonus: completionBonus.data,
    completionItemDrops: completionItemDrops.data,
  });
}

async function lockCharacter(tx: Prisma.TransactionClient, characterId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE
  `);
  if (rows.length === 0) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
}

async function ensureQuestQueueEntries(characterId: string) {
  await retryTransientTransaction(() => prisma.$transaction(async (tx) => {
    await lockCharacter(tx, characterId);
    await syncQuestQueueEntries(tx, characterId);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }));
}

type ActivityEntryScope = "all" | "log" | "scheduled";

function activityWhere(characterId: string, scope: ActivityEntryScope): Prisma.ActivityQueueEntryWhereInput {
  if (scope === "scheduled") return { characterId, status: "QUEUED" };
  if (scope === "log") {
    return {
      characterId,
      OR: [
        { status: "ACTIVE" },
        { status: { in: ["COMPLETED", "FAILED"] }, rewardClaimedAt: null },
      ],
    };
  }
  return { characterId };
}

async function readActivityEntries(characterId: string, scope: ActivityEntryScope = "all") {
  await ensureQuestQueueEntries(characterId);
  const entries = await prisma.activityQueueEntry.findMany({
    where: activityWhere(characterId, scope),
    orderBy: [{ position: "asc" }, { scheduledAt: "asc" }],
  });
  const resultIds = entries.flatMap((entry) => entry.resultId ? [entry.resultId] : []);
  const instanceIds = [...new Set(resultIds)];
  const storageActivityIds = [
    ...instanceIds,
    ...entries.filter((entry) => entry.activityType === "QUEST")
      .map((entry) => `quest:${entry.activityId}`),
  ];
  const [instances, storages] = await Promise.all([
    instanceIds.length
      ? prisma.expeditionInstance.findMany({
          where: { id: { in: instanceIds }, characterId },
          include: {
            template: { select: { name: true, encounterCount: true, location: { select: { name: true } } } },
            encounters: {
              select: { index: true, scheduledAt: true, resolvedAt: true, status: true },
              orderBy: { index: "asc" },
            },
          },
        })
      : Promise.resolve([]),
    storageActivityIds.length
      ? prisma.activityRewardStorage.findMany({
          where: { characterId, activityId: { in: storageActivityIds } },
          select: {
            activityId: true,
            claimed: true,
            rewards: {
              where: { claimed: false },
              select: { rewardType: true, xp: true, gold: true },
            },
          },
        })
      : Promise.resolve([]),
  ]);
  const byInstance = new Map(instances.map((instance) => [instance.id, instance]));
  const storageByActivity = new Map(storages.map((storage) => [
    storage.activityId,
    {
      claimed: storage.claimed,
      pendingXp: storage.rewards.reduce((sum, reward) => sum + reward.xp, 0),
      pendingGold: storage.rewards.reduce((sum, reward) => sum + reward.gold, 0),
      pendingItemCount: storage.rewards.filter((reward) => reward.rewardType === "ITEM").length,
    },
  ]));
  const [templates, quests] = await Promise.all([
    prisma.expeditionTemplate.findMany({
      where: { id: { in: [...new Set(entries.filter((entry) => entry.activityType === "EXPEDITION").map((entry) => entry.activityId))] } },
      select: { id: true, name: true },
    }),
    prisma.questTemplate.findMany({
      where: { id: { in: [...new Set(entries.filter((entry) => entry.activityType === "QUEST").map((entry) => entry.activityId))] } },
      select: { id: true, name: true },
    }),
  ]);
  const nameByTemplate = new Map(templates.map((template) => [template.id, template.name]));
  const nameByQuest = new Map(quests.map((quest) => [quest.id, quest.name]));

  return entries.map((entry) => {
    const instance = entry.resultId ? byInstance.get(entry.resultId) : undefined;
    const nowForCost = new Date();
    const waitingEncounter = instance?.encounters.find((encounter) =>
      encounter.index === (instance.currentEncounterIndex ?? 0)
      && encounter.resolvedAt === null
      && encounter.status === "PENDING",
    );
    const cooldownRemainingSeconds = waitingEncounter
      ? Math.max(0, Math.ceil((waitingEncounter.scheduledAt.getTime() - nowForCost.getTime()) / 1000))
      : 0;
    const storageKey = entry.resultId
      ?? (entry.activityType === "QUEST" ? `quest:${entry.activityId}` : null);
    const storage = storageKey ? storageByActivity.get(storageKey) : undefined;
    return {
      id: entry.id,
      activityType: entry.activityType as ActivityType,
      activityId: entry.activityId,
      difficulty: entry.difficulty && isExpeditionDifficulty(entry.difficulty)
        ? entry.difficulty
        : undefined,
      name: entry.activityType === "QUEST"
        ? nameByQuest.get(entry.activityId) ?? entry.activityId
        : nameByTemplate.get(entry.activityId) ?? instance?.template.name ?? entry.activityId,
      locationName: instance?.template.location.name ?? null,
      position: entry.position,
      status: entry.status,
      scheduledAt: entry.scheduledAt.toISOString(),
      startedAt: entry.startedAt?.toISOString() ?? null,
      completedAt: entry.completedAt?.toISOString() ?? instance?.completedAt?.toISOString() ?? null,
      healingThreshold: instance?.healingThreshold ?? null,
      resultId: entry.resultId,
      nextEncounterAt: instance?.nextEncounterAt?.toISOString() ?? null,
      cooldownRemainingSeconds,
      cooldownSkipCost: expeditionCooldownSkipCost(cooldownRemainingSeconds),
      endsAt: instance
        ? instance.encounters.at(-1)?.scheduledAt.toISOString() ?? null
        : null,
      currentEncounterIndex: instance?.currentEncounterIndex ?? 0,
      encounterCount: instance
        ? instance.configurationSnapshot === null
          ? instance.template.encounterCount
          : parseExpeditionRunConfiguration(instance.configurationSnapshot).encounterCount
        : null,
      combatReportIds: instance ? parseCombatResults(instance.combatResults).map((result) => result.combatId) : [],
      rewardSummary: instance ? parseRewardSummary(instance.rewardSummary) : null,
      pendingXp: storage?.pendingXp ?? 0,
      pendingGold: storage?.pendingGold ?? 0,
      pendingItemCount: storage?.pendingItemCount ?? 0,
      rewardClaimed: entry.rewardClaimedAt !== null || (storage?.claimed ?? false),
      claimedAt: entry.rewardClaimedAt?.toISOString() ?? instance?.claimedAt?.toISOString() ?? null,
    };
  });
}

async function readActivityQueue(characterId: string) {
  return readActivityEntries(characterId, "all");
}

export async function getActivityState() {
  const { character } = await requireCharacter();
  const [log, scheduled, energy] = await Promise.all([
    readActivityEntries(character.id, "log"),
    readActivityEntries(character.id, "scheduled"),
    prisma.$transaction((tx) => ensureExpeditionEnergy(tx, character.id)),
  ]);
  return {
    log,
    scheduled,
    expeditionEnergy: {
      available: energy.available,
      maximum: EXPEDITION_MAX_DAILY_ENERGY,
      consumed: energy.consumed,
      reserved: energy.reserved,
      refreshCount: energy.refreshCount,
      refreshCost: energy.refreshCount + 1,
      dayKey: energy.dayKey,
    },
  };
}

async function parseLocationAvailability(characterId: string, level: number) {
  const accesses = await getLocationUnlockStatuses(characterId, level);
  return accesses.map(({ location, unlocked, requirementStatus }) => ({
    id: location.id,
    slug: location.slug,
    name: location.name,
    description: location.description,
    minLevel: location.recommendedMinLevel,
    unlocked,
    requirements: requirementStatus.map((item) =>
      item.type === "MIN_LEVEL"
        ? { type: "MIN_LEVEL", value: Number(item.label.replace(/\D/g, "")) }
        : { type: "QUEST_COMPLETED", questId: item.label.replace("Complete quest ", "") },
    ),
  }));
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

const OFFER_LIFETIME_MS = 6 * 60 * 60 * 1000;
const MAX_EXPEDITION_OFFERS = 4;
const MIN_EXPEDITION_OFFERS = 3;

async function createOrReuseExpeditionOffer(
  tx: Prisma.TransactionClient,
  characterId: string,
  locationId: string,
  level: number,
  now: Date,
  forceRefresh = false,
) {
  const existing = await tx.expeditionOffer.findUnique({
    where: { characterId_locationId: { characterId, locationId } },
  });
  if (!forceRefresh && existing && existing.expiresAt > now) {
    const ids = offerTemplateIdsSchema.safeParse(existing.templateIds);
    if (!ids.success) throw new AppError("Stored expedition offer is invalid.", "INVALID_EXPEDITION_OFFER", 500);
    const stillUsable = ids.data.length >= MIN_EXPEDITION_OFFERS
      ? await tx.expeditionTemplate.count({
          where: {
            id: { in: ids.data },
            locationId,
            isActive: true,
            minLevel: { lte: level },
            maxLevel: { gte: level },
          },
        })
      : 0;
    if (
      stillUsable === ids.data.length
      && ids.data.length >= MIN_EXPEDITION_OFFERS
      && ids.data.length <= MAX_EXPEDITION_OFFERS
      && new Set(ids.data).size === ids.data.length
    ) {
      return { templateIds: ids.data, createdAt: existing.createdAt, expiresAt: existing.expiresAt };
    }
  }

  const templates = await tx.expeditionTemplate.findMany({
    where: {
      locationId,
      isActive: true,
      minLevel: { lte: level },
      maxLevel: { gte: level },
    },
    select: { id: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  if (templates.length < MIN_EXPEDITION_OFFERS) {
    throw new AppError(
      "This location does not have enough configured expedition offers.",
      "EXPEDITION_OFFERS_UNAVAILABLE",
      503,
    );
  }
  const candidates = templates.map(({ id }) => id);
  const random = createSeededRandom(secureSeed());
  for (let index = candidates.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [candidates[index], candidates[swapIndex]] = [candidates[swapIndex], candidates[index]];
  }
  const templateIds = candidates.slice(0, MAX_EXPEDITION_OFFERS);
  const expiresAt = new Date(now.getTime() + OFFER_LIFETIME_MS);
  const offer = await tx.expeditionOffer.upsert({
    where: { characterId_locationId: { characterId, locationId } },
    create: {
      characterId,
      locationId,
      templateIds: asJson(templateIds),
      createdAt: now,
      expiresAt,
    },
    update: {
      templateIds: asJson(templateIds),
      createdAt: now,
      expiresAt,
    },
  });
  return { templateIds, createdAt: offer.createdAt, expiresAt: offer.expiresAt };
}

export async function getAvailableActivities() {
  const { character } = await requireCharacter();
  const [quests, locations, persistedCharacter] = await Promise.all([
    getQuestJournal(character.id, character.level),
    parseLocationAvailability(character.id, character.level),
    prisma.character.findUnique({
      where: { id: character.id },
      select: { currentLocationSlug: true },
    }),
  ]);
  if (!persistedCharacter) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  const currentLocation = locations.find((location) =>
    location.slug === persistedCharacter.currentLocationSlug && location.unlocked,
  );
  const locationRecord = currentLocation
    ? await prisma.location.findFirst({
        where: { slug: currentLocation.slug, isActive: true },
        select: { id: true, slug: true, name: true },
      })
    : null;
  if (!currentLocation) {
    throw new AppError("Enter an unlocked location before viewing expeditions.", "LOCATION_NOT_VISITED", 409);
  }

  const offer = locationRecord
    ? await prisma.$transaction(async (tx) => {
        await lockCharacter(tx, character.id);
        return createOrReuseExpeditionOffer(tx, character.id, locationRecord.id, character.level, new Date());
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    : null;
  const templates = offer && offer.templateIds.length > 0
    ? await prisma.expeditionTemplate.findMany({
        where: { id: { in: offer.templateIds }, locationId: locationRecord!.id, isActive: true },
        include: { location: { select: { id: true, name: true } } },
        orderBy: { name: "asc" },
      })
    : [];
  const expeditions = await Promise.all(templates.map(async (template) => {
    const enemyIds = z.array(z.string().min(1)).min(1).safeParse(template.allowedEnemyIds);
    const ranks = z.array(expeditionRankSchema).min(1).safeParse(template.allowedRanks);
    if (!enemyIds.success || !ranks.success) {
      throw new AppError("Expedition enemy configuration is invalid.", "INVALID_EXPEDITION_CONFIGURATION", 500);
    }
    const enemyTemplates = await prisma.enemyTemplate.findMany({
      where: {
        isActive: true,
        OR: [
          { id: { in: enemyIds.data } },
          { slug: { in: enemyIds.data } },
        ],
        rank: { in: ranks.data },
      },
      select: { id: true, slug: true, rank: true, minLevel: true, maxLevel: true, rewardOverrides: true },
      orderBy: { name: "asc" },
    });
    const difficultyOptions = EXPEDITION_DIFFICULTY_ORDER.map((selectedDifficulty) => {
      const config = buildExpeditionRunConfiguration(template, character.level, selectedDifficulty);
      const eligibleEnemies = enemyTemplates.filter((enemy) =>
        Math.max(enemy.minLevel, config.enemyLevelBand.minimum)
        <= Math.min(enemy.maxLevel, config.enemyLevelBand.maximum)
        && enemy.minLevel <= config.enemyLevelBand.target
        && enemy.maxLevel >= config.enemyLevelBand.target,
      );
      if (eligibleEnemies.length === 0) {
        throw new AppError("Expedition has no active enemies.", "INVALID_EXPEDITION_CONFIGURATION", 500);
      }
      const effectiveWeights = {
        NORMAL: eligibleEnemies.some((enemy) => enemy.rank === "NORMAL") ? config.rankWeights.NORMAL : 0,
        ELITE: eligibleEnemies.some((enemy) => enemy.rank === "ELITE") ? config.rankWeights.ELITE : 0,
      };
      if (effectiveWeights.NORMAL + effectiveWeights.ELITE <= 0) {
        throw new AppError("Expedition rank configuration has no available enemy.", "INVALID_EXPEDITION_CONFIGURATION", 500);
      }
      const rankProfile = approximateRankProfile(config.encounterCount, effectiveWeights);
      const completionBonus = scaledCompletionBonus(
        config.completionBonus,
        config.templateCompletionBonusMultiplier * config.profile.completionBonusMultiplier,
      );
      const rankAverageReward = (rank: "NORMAL" | "ELITE", field: "xpReward" | "goldReward", fallback: number) => {
        const enemies = eligibleEnemies.filter((enemy) => enemy.rank === rank);
        if (enemies.length === 0) return fallback;
        const rewards = enemies.map((enemy) => {
          const parsed = enemyRewardOverridesSchema.safeParse(enemy.rewardOverrides);
          if (!parsed.success) {
            throw new AppError("Enemy reward configuration is invalid.", "INVALID_ENEMY_CONFIGURATION", 500);
          }
          return parsed.data[field] ?? fallback;
        });
        return rewards.reduce((sum, reward) => sum + reward, 0) / rewards.length;
      };
      const totalWeight = effectiveWeights.NORMAL + effectiveWeights.ELITE;
      const expectedBaseXp = (
        effectiveWeights.NORMAL * rankAverageReward("NORMAL", "xpReward", config.rewards.xpPerEnemy)
        + effectiveWeights.ELITE * rankAverageReward("ELITE", "xpReward", config.rewards.xpPerEnemy)
      ) / totalWeight;
      const expectedBaseGold = (
        effectiveWeights.NORMAL * rankAverageReward("NORMAL", "goldReward", config.rewards.goldPerEnemy)
        + effectiveWeights.ELITE * rankAverageReward("ELITE", "goldReward", config.rewards.goldPerEnemy)
      ) / totalWeight;
      const rankDuration = (rank: "NORMAL" | "ELITE") => encounterDurationSeconds(
        rank,
        config.durationByRank,
        config.templateTimingMultiplier * config.profile.durationMultiplier,
        config.fallbackDurationSeconds,
      );
      const estimatedDurationSeconds = Math.round(
        rankProfile.NORMAL * rankDuration("NORMAL") + rankProfile.ELITE * rankDuration("ELITE"),
      );
      const availableRanks = new Set<"NORMAL" | "ELITE">();
      if (effectiveWeights.NORMAL > 0) availableRanks.add("NORMAL");
      if (effectiveWeights.ELITE > 0) availableRanks.add("ELITE");
      const availableEnemyIds = new Set(eligibleEnemies
        .filter((enemy) => enemy.rank !== "BOSS" && availableRanks.has(enemy.rank))
        .flatMap((enemy) => [enemy.id, enemy.slug]));
      const possibleDrops = [...config.rewards.itemDrops, ...config.completionItemDrops].filter((drop) =>
        (!drop.difficulties || drop.difficulties.includes(selectedDifficulty))
        && (!drop.rank || availableRanks.has(drop.rank))
        && (!drop.enemyTemplateId || availableEnemyIds.has(drop.enemyTemplateId)),
      );
      return {
        difficulty: selectedDifficulty,
        profile: config.profile,
        enemyLevel: config.enemyLevelBand.target,
        rankProfile,
        estimatedDurationSeconds,
        estimatedXp: Math.round(
          expectedBaseXp * config.encounterCount * config.profile.rewardMultiplier + completionBonus.xp,
        ),
        estimatedGold: Math.round(
          expectedBaseGold * config.encounterCount * config.profile.rewardMultiplier + completionBonus.gold,
        ),
        possibleDrops,
      };
    });
    const possibleDrops = difficultyOptions.flatMap((option) => option.possibleDrops);
    const dropTemplateIds = [...new Set(possibleDrops.map((drop) => drop.templateId))];
    const dropTemplates = dropTemplateIds.length
      ? await prisma.itemTemplate.findMany({
          where: { active: true, OR: [{ id: { in: dropTemplateIds } }, { slug: { in: dropTemplateIds } }] },
          select: { id: true, slug: true, name: true },
        })
      : [];
    const nameByDropId = new Map<string, string>();
    for (const item of dropTemplates) {
      nameByDropId.set(item.id, item.name);
      nameByDropId.set(item.slug, item.name);
    }
    const normalOption = difficultyOptions.find((option) => option.difficulty === "NORMAL");
    if (!normalOption) throw new AppError("Normal expedition profile is unavailable.", "INVALID_EXPEDITION_CONFIGURATION", 500);
    const eligibleEnemies = enemyTemplates.filter((enemy) =>
      Math.max(enemy.minLevel, template.enemyMinLevel ?? enemy.minLevel)
      <= Math.min(enemy.maxLevel, template.enemyMaxLevel ?? enemy.maxLevel),
    );
    const enemyLevelMinimum = Math.min(...eligibleEnemies.map((enemy) =>
      Math.max(enemy.minLevel, template.enemyMinLevel ?? enemy.minLevel),
    ));
    const enemyLevelMaximum = Math.max(...eligibleEnemies.map((enemy) =>
      Math.min(enemy.maxLevel, template.enemyMaxLevel ?? enemy.maxLevel),
    ));
    return {
      id: template.id,
      slug: template.slug,
      name: template.name,
      description: template.description,
      location: template.location,
      difficulty: "NORMAL",
      difficultyOptions: difficultyOptions.map((option) => ({
        difficulty: option.difficulty,
        rankProfile: option.rankProfile,
        estimatedDurationSeconds: option.estimatedDurationSeconds,
        estimatedXp: option.estimatedXp,
        estimatedGold: option.estimatedGold,
        enemyLevel: option.enemyLevel,
        enemyLevelOffset: option.profile.enemyLevelOffset,
        enemyStrengthMultiplier: option.profile.enemyStrengthMultiplier,
        durationMultiplier: option.profile.durationMultiplier,
        rewardMultiplier: option.profile.rewardMultiplier,
        lootChanceMultiplier: option.profile.lootChanceMultiplier,
        maxItemDropsPerEncounter: option.profile.maxItemDropsPerEncounter,
        possibleLoot: option.possibleDrops.map((drop) => ({
          name: nameByDropId.get(drop.templateId) ?? drop.templateId,
          rarity: drop.rarity,
          chance: Math.min(1, drop.chance * option.profile.lootChanceMultiplier),
        })),
      })),
      recommendedLevel: template.recommendedLevel ?? Math.round((template.minLevel + template.maxLevel) / 2),
      minLevel: template.minLevel,
      maxLevel: template.maxLevel,
      enemyMinLevel: enemyLevelMinimum,
      enemyMaxLevel: enemyLevelMaximum,
      encounterCount: template.encounterCount,
      rankProfile: normalOption.rankProfile,
      estimatedDurationSeconds: normalOption.estimatedDurationSeconds,
      estimatedXp: normalOption.estimatedXp,
      estimatedGold: normalOption.estimatedGold,
      possibleLoot: normalOption.possibleDrops.map((drop) => ({
        name: nameByDropId.get(drop.templateId) ?? drop.templateId,
        rarity: drop.rarity,
        chance: Math.min(1, drop.chance * normalOption.profile.lootChanceMultiplier),
      })),
    };
  }));
  return {
    quests,
    expeditions,
    currentLocation: locationRecord,
    characterLevel: character.level,
    offerExpiresAt: offer?.expiresAt.toISOString() ?? null,
  };
}

async function chooseEnemySnapshots(
  tx: Prisma.TransactionClient,
  config: z.infer<typeof expeditionRunConfigurationSchema>,
  seed: string,
  previousEnemies?: EnemySnapshot[],
) {
  const candidates = await tx.enemyTemplate.findMany({
    where: {
      isActive: true,
      OR: [
        { id: { in: config.allowedEnemyIds } },
        { slug: { in: config.allowedEnemyIds } },
      ],
      rank: { in: config.allowedRanks },
    },
    select: { id: true, slug: true, rank: true, minLevel: true, maxLevel: true },
    orderBy: { id: "asc" },
  });
  if (candidates.length === 0) {
    throw new AppError("Expedition has no active enemies.", "INVALID_EXPEDITION_CONFIGURATION", 500);
  }
  const candidatesByRank = {
    NORMAL: candidates.filter((candidate) => candidate.rank === "NORMAL"
      && Math.max(candidate.minLevel, config.enemyLevelBand.minimum)
        <= Math.min(candidate.maxLevel, config.enemyLevelBand.maximum)
      && candidate.minLevel <= config.enemyLevelBand.target
      && candidate.maxLevel >= config.enemyLevelBand.target),
    ELITE: candidates.filter((candidate) => candidate.rank === "ELITE"
      && Math.max(candidate.minLevel, config.enemyLevelBand.minimum)
        <= Math.min(candidate.maxLevel, config.enemyLevelBand.maximum)
      && candidate.minLevel <= config.enemyLevelBand.target
      && candidate.maxLevel >= config.enemyLevelBand.target),
  };
  const weighted = (["NORMAL", "ELITE"] as const)
    .map((rank) => ({ rank, weight: config.rankWeights[rank] ?? 0 }))
    .filter((entry) => entry.weight > 0 && candidatesByRank[entry.rank].length > 0);
  if (weighted.length === 0) {
    throw new AppError("Expedition enemy ranks have no positive weight.", "INVALID_EXPEDITION_CONFIGURATION", 500);
  }

  const random = createSeededRandom(seed);
  const snapshots: EnemySnapshot[] = [];
  for (let index = 0; index < config.encounterCount; index += 1) {
    let chosenRank = config.rankPlan?.[index];
    if (!chosenRank) {
      const totalWeight = weighted.reduce((sum, entry) => sum + entry.weight, 0);
      let roll = random() * totalWeight;
      chosenRank = weighted[weighted.length - 1].rank;
      for (const entry of weighted) {
        roll -= entry.weight;
        if (roll < 0) {
          chosenRank = entry.rank;
          break;
        }
      }
    }
    const candidatesForRank = candidatesByRank[chosenRank];
    if (!candidatesForRank || candidatesForRank.length === 0) {
      throw new AppError("Expedition retry rank is no longer available.", "INVALID_EXPEDITION_CONFIGURATION", 409);
    }
    const previousId = previousEnemies?.[index]?.templateId;
    const alternativeCandidates = previousId
      ? candidatesForRank.filter((candidate) => candidate.id !== previousId)
      : candidatesForRank;
    const rankCandidates = alternativeCandidates.length > 0 ? alternativeCandidates : candidatesForRank;
    const chosen = rankCandidates[Math.floor(random() * rankCandidates.length)];
    const minimumLevel = Math.max(chosen.minLevel, config.enemyLevelBand.minimum);
    const maximumLevel = Math.min(chosen.maxLevel, config.enemyLevelBand.maximum);
    const encounterLevel = Math.max(minimumLevel, Math.min(maximumLevel, config.enemyLevelBand.target));
    const enemy = await generateEnemyForEncounter(chosen.id, encounterLevel, config.playerLevelAtStart);
    snapshots.push({
      ...enemy,
      stats: scaledEnemyStats(enemy.stats, config.profile.enemyStrengthMultiplier),
    });
  }
  return snapshots;
}

async function startNextActivity(
  tx: Prisma.TransactionClient,
  characterId: string,
  now: Date,
) {
  const active = await tx.activityQueueEntry.findFirst({
    where: { characterId, status: "ACTIVE", activityType: "EXPEDITION" },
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
    await refundExpeditionEnergy(tx, characterId, next);
    await tx.activityQueueEntry.update({
      where: { id: next.id },
      data: { status: "FAILED", completedAt: now },
    });
    return startNextActivity(tx, characterId, now);
  }
  const difficultyValue = next.difficulty ?? "NORMAL";
  if (!isExpeditionDifficulty(difficultyValue)) {
    await refundExpeditionEnergy(tx, characterId, next);
    await tx.activityQueueEntry.update({
      where: { id: next.id },
      data: { status: "FAILED", completedAt: now },
    });
    throw new AppError("Expedition difficulty is invalid.", "INVALID_EXPEDITION_CONFIGURATION", 500);
  }
  const difficulty = difficultyValue;
  const config = next.configurationSnapshot === null
    ? buildExpeditionRunConfiguration(template, character.level, difficulty)
    : parseExpeditionRunConfiguration(next.configurationSnapshot);
  const seed = secureSeed();
  const previousInstance = next.retryOfExpeditionId
    ? await tx.expeditionInstance.findFirst({
        where: { id: next.retryOfExpeditionId, characterId, status: "FAILED" },
        select: { enemySnapshots: true },
      })
    : null;
  if (next.retryOfExpeditionId && !previousInstance) {
    throw new AppError("The failed expedition can no longer be retried.", "EXPEDITION_RETRY_UNAVAILABLE", 409);
  }
  const previousEnemies = previousInstance ? parseEnemySnapshots(previousInstance.enemySnapshots) : undefined;
  const enemySnapshots = await chooseEnemySnapshots(tx, config, seed, previousEnemies);
  const persistedConfig = expeditionRunConfigurationSchema.parse({
    ...config,
    rankPlan: config.rankPlan ?? enemySnapshots.map((enemy) => enemy.rank),
  });
  const playerSnapshot = await buildCombatSnapshot(character, tx);
  await consumeExpeditionEnergy(tx, characterId, next);
  const durations = enemySnapshots.map((enemy) => {
    const rank = expeditionRankSchema.safeParse(enemy.rank);
    if (!rank.success) {
      throw new AppError("Standard expeditions cannot contain Boss enemies.", "INVALID_EXPEDITION_SNAPSHOT", 500);
    }
    return encounterDurationSeconds(
      rank.data,
      config.durationByRank,
      config.templateTimingMultiplier * config.profile.durationMultiplier,
      config.fallbackDurationSeconds,
    );
  });
  const scheduledTimes: Date[] = [];
  let scheduledAt = now;
  for (const duration of durations) {
    scheduledAt = new Date(scheduledAt.getTime() + duration * 1000);
    scheduledTimes.push(scheduledAt);
  }
  const instance = await tx.expeditionInstance.create({
    data: {
      characterId,
      templateId: template.id,
      status: "ACTIVE",
      difficulty,
      configurationSnapshot: asJson(persistedConfig),
      retryOfExpeditionId: next.retryOfExpeditionId,
      startedAt: now,
      nextEncounterAt: scheduledTimes[0],
      seed,
      playerSnapshot: asJson(playerSnapshot),
      enemySnapshots: asJson(enemySnapshots),
      combatResults: [],
      currentHp: playerSnapshot.maximumHp,
      rewardSummary: asJson({ xp: 0, gold: 0, items: [] }),
      healingThreshold: character.expeditionHealingThreshold,
      encounters: {
        create: enemySnapshots.map((enemySnapshot, index) => ({
          index,
          scheduledAt: scheduledTimes[index],
          durationSeconds: durations[index],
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
}

export async function scheduleActivity(input: unknown) {
  const data = scheduleSchema.parse(input);
  const { character } = await requireCharacter();
  if (data.activityType === "QUEST") {
    await acceptQuest(character.id, character.level, data.activityId);
    return readActivityQueue(character.id);
  }

  const now = new Date();
  await retryTransientTransaction(() => prisma.$transaction(async (tx) => {
    await lockCharacter(tx, character.id);
    await syncQuestQueueEntries(tx, character.id);
    await assertActivityQueueLimit(tx, character.id, "EXPEDITION");
      const template = await tx.expeditionTemplate.findFirst({
        where: { isActive: true, OR: [{ id: data.activityId }, { slug: data.activityId }] },
        include: { location: { select: { id: true, slug: true, isActive: true } } },
      });
      if (!template) throw new AppError("Expedition not found.", "ACTIVITY_NOT_FOUND", 404);
      if (character.level < template.minLevel || character.level > template.maxLevel) {
        throw new AppError("Character level is outside this expedition's range.", "EXPEDITION_LEVEL_REQUIRED", 409);
      }
      if (!template.location.isActive) throw new AppError("Expedition location is unavailable.", "LOCATION_LOCKED", 409);
      await assertLocationUnlocked(tx, character.id, character.level, template.location.slug);
      const currentLocation = await tx.character.findUnique({
        where: { id: character.id },
        select: { currentLocationSlug: true },
      });
      if (currentLocation?.currentLocationSlug !== template.location.slug) {
        throw new AppError("Expeditions can only be used in the current location.", "LOCATION_NOT_CURRENT", 409);
      }
      const offer = await tx.expeditionOffer.findUnique({
        where: {
          characterId_locationId: { characterId: character.id, locationId: template.location.id },
        },
      });
      if (!offer) {
        throw new AppError("This expedition is not in the current offer list.", "EXPEDITION_NOT_OFFERED", 409);
      }
      const offeredIds = offerTemplateIdsSchema.safeParse(offer.templateIds);
      if (!offeredIds.success) {
        throw new AppError("Stored expedition offer is invalid.", "INVALID_EXPEDITION_OFFER", 500);
      }
      if (offer.expiresAt <= now || !offeredIds.data.includes(template.id)) {
        throw new AppError("This expedition offer is no longer available. Refresh the offer list.", "EXPEDITION_OFFER_EXPIRED", 409);
      }
      const maxPosition = await tx.activityQueueEntry.aggregate({
        where: { characterId: character.id },
        _max: { position: true },
      });
      const config = buildExpeditionRunConfiguration(
        template,
        character.level,
        data.difficulty ?? "NORMAL",
      );
      const reservation = await reserveExpeditionEnergy(
        tx,
        character.id,
        data.difficulty ?? "NORMAL",
        now,
      );
      await tx.activityQueueEntry.create({
        data: {
          characterId: character.id,
          activityType: "EXPEDITION",
          activityId: template.id,
          difficulty: data.difficulty ?? "NORMAL",
          configurationSnapshot: asJson(config),
          position: (maxPosition._max.position ?? -1) + 1,
          status: "QUEUED",
          scheduledAt: now,
          reservedEnergy: reservation.cost,
          energyDayKey: reservation.dayKey,
          energyConsumed: false,
          energyRefunded: false,
        },
      });
      await startNextActivity(tx, character.id, now);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }));
  return readActivityQueue(character.id);
}

export async function retryExpeditionActivity(input: unknown) {
  const { expeditionId } = retryExpeditionSchema.parse(input);
  const { character } = await requireCharacter();
  const now = new Date();
  try {
    await retryTransientTransaction(() => prisma.$transaction(async (tx) => {
      await lockCharacter(tx, character.id);
      await syncQuestQueueEntries(tx, character.id);
      const source = await tx.expeditionInstance.findFirst({
        where: { id: expeditionId, characterId: character.id, status: "FAILED" },
        include: { template: { include: { location: { select: { slug: true, isActive: true } } } } },
      });
      if (!source) {
        throw new AppError("Failed expedition report not found.", "REPORT_NOT_FOUND", 404);
      }
      const currentLocation = await tx.character.findUnique({
        where: { id: character.id },
        select: { currentLocationSlug: true },
      });
      if (!source.template.location.isActive
        || currentLocation?.currentLocationSlug !== source.template.location.slug) {
        throw new AppError("Retry this expedition from its unlocked current location.", "LOCATION_NOT_CURRENT", 409);
      }
      await assertLocationUnlocked(tx, character.id, character.level, source.template.location.slug);
      const existingRetry = await tx.activityQueueEntry.findUnique({
        where: { retryOfExpeditionId: source.id },
        select: { id: true },
      });
      if (existingRetry) {
        throw new AppError("This failed expedition has already been retried.", "EXPEDITION_RETRY_USED", 409);
      }
      await assertActivityQueueLimit(tx, character.id, "EXPEDITION");

      const oldEnemies = parseEnemySnapshots(source.enemySnapshots);
      if (oldEnemies.length === 0) {
        throw new AppError("The failed expedition snapshot cannot be retried.", "EXPEDITION_RETRY_UNAVAILABLE", 409);
      }
      const difficulty = isExpeditionDifficulty(source.difficulty) ? source.difficulty : "NORMAL";
      const originalConfiguration = source.configurationSnapshot === null
        ? (() => {
            const config = buildExpeditionRunConfiguration(source.template, character.level, difficulty);
            const levels = oldEnemies.map((enemy) => enemy.encounterLevel);
            return expeditionRunConfigurationSchema.parse({
              ...config,
              encounterCount: oldEnemies.length,
              enemyLevelBand: {
                minimum: Math.min(...levels),
                maximum: Math.max(...levels),
                target: levels[Math.floor(levels.length / 2)],
              },
              rankPlan: oldEnemies.map((enemy) => enemy.rank),
            });
          })()
        : parseExpeditionRunConfiguration(source.configurationSnapshot);
      if (originalConfiguration.difficulty !== difficulty
        || originalConfiguration.encounterCount !== oldEnemies.length
        || !originalConfiguration.rankPlan) {
        throw new AppError("The failed expedition snapshot cannot be retried.", "EXPEDITION_RETRY_UNAVAILABLE", 409);
      }
      const maxPosition = await tx.activityQueueEntry.aggregate({
        where: { characterId: character.id },
        _max: { position: true },
      });
      const reservation = await reserveExpeditionEnergy(tx, character.id, difficulty, now);
      await tx.activityQueueEntry.create({
        data: {
          characterId: character.id,
          activityType: "EXPEDITION",
          activityId: source.templateId,
          difficulty,
          configurationSnapshot: asJson(originalConfiguration),
          retryOfExpeditionId: source.id,
          position: (maxPosition._max.position ?? -1) + 1,
          status: "QUEUED",
          scheduledAt: now,
          reservedEnergy: reservation.cost,
          energyDayKey: reservation.dayKey,
          energyConsumed: false,
          energyRefunded: false,
        },
      });
      await startNextActivity(tx, character.id, now);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existingRetry = await prisma.activityQueueEntry.findUnique({
        where: { retryOfExpeditionId: expeditionId },
        select: { id: true },
      });
      if (existingRetry) {
        throw new AppError("This failed expedition has already been retried.", "EXPEDITION_RETRY_USED", 409);
      }
    }
    throw error;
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
  await retryTransientTransaction(() => prisma.$transaction(async (tx) => {
    await lockCharacter(tx, character.id);
    await syncQuestQueueEntries(tx, character.id);
    const entry = await tx.activityQueueEntry.findFirst({
      where: { id: entryId, characterId: character.id },
    });
    if (!entry) throw new AppError("Activity not found.", "ACTIVITY_NOT_FOUND", 404);
    if (entry.status !== "QUEUED") {
      throw new AppError("Only queued activities can be cancelled.", "ACTIVE_ACTIVITY", 409);
    }
    if (entry.activityType === "EXPEDITION") {
      await refundExpeditionEnergy(tx, character.id, entry);
    }
    await tx.activityQueueEntry.delete({ where: { id: entry.id } });
    if (entry.activityType === "QUEST") {
      await tx.questProgress.deleteMany({
        where: { characterId: character.id, questId: entry.activityId, status: "ACTIVE" },
      });
    }
    await renumberQueuedEntries(tx, character.id);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }));
  return readActivityQueue(character.id);
}

export async function reorderActivityQueue(input: unknown) {
  const data = reorderSchema.parse(input);
  const { character } = await requireCharacter();
  await retryTransientTransaction(() => prisma.$transaction(async (tx) => {
    await lockCharacter(tx, character.id);
    await syncQuestQueueEntries(tx, character.id);
    const entries = await tx.activityQueueEntry.findMany({
      where: { characterId: character.id },
      orderBy: [{ position: "asc" }, { scheduledAt: "asc" }, { id: "asc" }],
    });
    const queue = entries.map(toQueueEntry);
    let orderedQueuedIds: string[];
    try {
      const reordered = reorderQueue(queue, data.entryId, data.position);
      orderedQueuedIds = reordered
        .filter((entry) => entry.status === "QUEUED")
        .sort((left, right) => left.position - right.position || left.id.localeCompare(right.id))
        .map((entry) => entry.id);
    } catch (error) {
      if (error instanceof Error) throw new AppError(error.message, "ACTIVITY_NOT_QUEUED", 409);
      throw error;
    }
    await renumberQueuedEntries(tx, character.id, orderedQueuedIds);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }));
  return readActivityQueue(character.id);
}

export async function getHealingThreshold() {
  const { character } = await requireCharacter();
  const current = await prisma.character.findUniqueOrThrow({
    where: { id: character.id },
    select: { expeditionHealingThreshold: true },
  });
  return current.expeditionHealingThreshold;
}

export async function updateHealingThreshold(input: unknown) {
  const data = healingSchema.parse(input);
  const { character } = await requireCharacter();
  await prisma.$transaction(async (tx) => {
    await lockCharacter(tx, character.id);
    await tx.character.update({
      where: { id: character.id },
      data: { expeditionHealingThreshold: data.thresholdPercent },
    });
    await tx.expeditionInstance.updateMany({
      where: { characterId: character.id, status: "ACTIVE" },
      data: { healingThreshold: data.thresholdPercent },
    });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  return { thresholdPercent: data.thresholdPercent };
}

export async function refreshExpeditionEnergyAction(input: unknown) {
  const data = refreshEnergySchema.parse(input);
  const { character } = await requireCharacter();
  return retryTransientTransaction(() => prisma.$transaction(async (tx) => {
    await lockCharacter(tx, character.id);
    return refreshExpeditionEnergy(tx, character.id, data.operationId);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
}

export async function skipExpeditionEncounterCooldown(input: unknown) {
  const data = skipCooldownSchema.parse(input);
  const { character } = await requireCharacter();
  const now = new Date();
  return retryTransientTransaction(() => prisma.$transaction(async (tx) => {
    await lockCharacter(tx, character.id);
    const entry = await tx.activityQueueEntry.findFirst({
      where: { id: data.entryId, characterId: character.id, activityType: "EXPEDITION", status: "ACTIVE" },
    });
    if (!entry || !entry.resultId) throw new AppError("Active expedition not found.", "EXPEDITION_NOT_ACTIVE", 409);
    const instance = await tx.expeditionInstance.findUnique({
      where: { id: entry.resultId },
    });
    if (!instance || instance.status !== "ACTIVE") throw new AppError("Expedition is not active.", "EXPEDITION_NOT_ACTIVE", 409);
    const encounter = await tx.expeditionEncounter.findUnique({
      where: { expeditionId_index: { expeditionId: instance.id, index: instance.currentEncounterIndex } },
    });
    if (!encounter || encounter.resolvedAt) throw new AppError("No encounter cooldown is waiting.", "COOLDOWN_NOT_ACTIVE", 409);
    const operationKey = `expedition-cooldown-skip:${data.operationId}`;
    const existingPayment = await tx.ashSealTransaction.findUnique({
      where: { characterId_idempotencyKey: { characterId: character.id, idempotencyKey: operationKey } },
    });
    if (existingPayment) {
      if (existingPayment.direction !== "SPEND"
        || existingPayment.sourceType !== "EXPEDITION_COOLDOWN_SKIP"
        || existingPayment.sourceReference !== encounter.id) {
        throw new AppError("Ash Seal operation key was reused with different parameters.", "ASH_SEAL_OPERATION_CONFLICT", 409);
      }
      const replayRemaining = existingPayment.metadata
        && typeof existingPayment.metadata === "object"
        && "remainingSeconds" in existingPayment.metadata
        ? Number((existingPayment.metadata as { remainingSeconds?: unknown }).remainingSeconds)
        : 0;
      return {
        replayed: true,
        cost: existingPayment.amount.toString(),
        remainingSeconds: replayRemaining,
      };
    }
    const remainingSeconds = Math.max(0, Math.ceil((encounter.scheduledAt.getTime() - now.getTime()) / 1000));
    const cost = expeditionCooldownSkipCost(remainingSeconds);
    if (cost === 0) {
      await tx.expeditionEncounter.update({
        where: { id: encounter.id },
        data: { scheduledAt: now },
      });
      await tx.expeditionInstance.update({
        where: { id: instance.id },
        data: { nextEncounterAt: now },
      });
      return { replayed: false, cost: 0, remainingSeconds: 0 };
    }
    const payment = await spendAshSeals(
      tx,
      character.id,
      BigInt(cost),
      "EXPEDITION_COOLDOWN_SKIP",
      `expedition-cooldown-skip:${data.operationId}`,
      encounter.id,
      { expeditionId: instance.id, encounterIndex: instance.currentEncounterIndex, remainingSeconds },
    );
    await tx.expeditionEncounter.update({
      where: { id: encounter.id },
      data: { scheduledAt: now },
    });
    await tx.expeditionInstance.update({
      where: { id: instance.id },
      data: { nextEncounterAt: now },
    });
    return { replayed: payment.replayed, cost, remainingSeconds };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
}

function itemDropsForEncounter(
  seed: string,
  index: number,
  drops: ExpeditionItemDrop[],
  input: {
    enemyTemplateId: string;
    rank: "NORMAL" | "ELITE";
    difficulty: ExpeditionDifficulty;
    profile: z.infer<typeof difficultyProfileSchema>;
  },
) {
  const random = createSeededRandom(`${seed}:loot:${index}`);
  const eligible = drops.filter((drop) =>
    (!drop.rank || drop.rank === input.rank)
    && (!drop.enemyTemplateId || drop.enemyTemplateId === input.enemyTemplateId)
    && (!drop.difficulties || drop.difficulties.includes(input.difficulty)),
  );
  return eligible.flatMap((drop) => random() < Math.min(1, drop.chance * input.profile.lootChanceMultiplier)
    ? [{ templateId: drop.templateId, rarity: drop.rarity, quantity: drop.quantity }]
    : []).slice(0, input.profile.maxItemDropsPerEncounter);
}

async function resolveOneDueEncounter(characterId: string, expeditionId: string, now: Date) {
  return retryTransientTransaction(() => prisma.$transaction(async (tx) => {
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
    const currentCharacter = await tx.character.findUnique({ where: { id: characterId } });
    if (!currentCharacter) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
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

    const difficulty = isExpeditionDifficulty(instance.difficulty) ? instance.difficulty : "NORMAL";
    const config = instance.configurationSnapshot === null
      ? buildExpeditionRunConfiguration(instance.template, instance.template.minLevel, difficulty)
      : parseExpeditionRunConfiguration(instance.configurationSnapshot);
    if (config.difficulty !== difficulty || config.encounterCount !== enemies.length) {
      throw new AppError("Expedition snapshot does not match its stored run state.", "INVALID_EXPEDITION_SNAPSHOT", 500);
    }
    const enemyRank = expeditionRankSchema.safeParse(enemy.rank);
    if (!enemyRank.success) {
      throw new AppError("Standard expeditions cannot contain Boss enemies.", "INVALID_EXPEDITION_SNAPSHOT", 500);
    }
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
    const maximumHp = playerSnapshot.maximumHp;
    const postCombatHp = result.finalCombatantStates[0].remainingHp;
    const nextIndex = index + 1;
    const finished = !victory || nextIndex >= config.encounterCount;
    const completionBonus = scaledCompletionBonus(
      config.completionBonus,
      config.templateCompletionBonusMultiplier * config.profile.completionBonusMultiplier,
    );
    const baseEncounterXp = Math.round((enemy.xpReward ?? config.rewards.xpPerEnemy) * config.profile.rewardMultiplier);
    const baseEncounterGold = Math.round((enemy.goldReward ?? config.rewards.goldPerEnemy) * config.profile.rewardMultiplier);
    const encounterXp = victory ? baseEncounterXp : failedEncounterXp(baseEncounterXp);
    const encounterGold = victory ? baseEncounterGold : 0;
    const eligibleDrops = victory
      ? [
          ...config.rewards.itemDrops,
          ...(finished ? config.completionItemDrops : []),
        ]
      : [];
    const encounterItems = victory
      ? itemDropsForEncounter(instance.seed, index, eligibleDrops, {
          enemyTemplateId: enemy.templateId,
          rank: enemyRank.data,
          difficulty,
          profile: config.profile,
        })
      : [];
    const completionItems = finished && victory
      ? completionBonus.items
      : [];
    const createdCombat = await tx.combatRecord.createMany({
      data: [{
        id: result.combatId,
        characterId,
        encounterType: "EXPEDITION",
        encounterId: encounter.id,
        enemyTemplateId: enemy.templateId,
        combatType: result.combatType,
        status: result.status,
        seed: result.seed,
        winnerId: result.winnerId,
        loserId: result.loserId,
        totalTurns: result.totalTurns,
        snapshots: asJson(result.initialCombatantSnapshots),
        finalStates: asJson(result.finalCombatantStates),
        combatLog: asJson(result.combatLog),
        rewards: asJson({ xp: encounterXp, gold: encounterGold, items: encounterItems }),
        rewardClaimed: true,
        claimedAt: now,
        completedAt: now,
        createdAt: new Date(result.createdAt),
      }],
      skipDuplicates: true,
    });
    if (createdCombat.count === 0) return false;
    const healing = victory && !finished
      ? await applyAutomaticHealing(tx, characterId, postCombatHp, maximumHp, instance.healingThreshold, currentCharacter.level)
      : { hp: postCombatHp, sufficient: true, consumedCount: 0 };
    const healingFailed = victory && !finished && !healing.sufficient;
    const loses = !victory || healingFailed;
    const ended = finished || healingFailed;
    const itemRewards = [...encounterItems, ...completionItems];
    // Stage all rewards for manual claiming; execution only persists results here.
    await stagePendingActivityRewards(
      tx,
      characterId,
      instance.id,
      {
        xp: encounterXp + (finished && victory ? completionBonus.xp : 0),
        gold: encounterGold + (finished && victory ? completionBonus.gold : 0),
        ashSeals: finished && victory ? rollExpeditionAshSealDrop(instance.seed) : 0,
        items: itemRewards,
      },
      enemy.encounterLevel,
    );
    await tx.expeditionEncounter.update({
      where: { id: encounter.id },
      data: {
        status: victory ? "VICTORY" : "DEFEAT",
        resolvedAt: now,
        combatResult: asJson(result),
      },
    });

    const nextResults = [...oldResults, result];
    const nextStatus = loses ? "FAILED" : finished ? "COMPLETED" : "ACTIVE";
    const nextSummary = {
      xp: summary.xp + encounterXp
        + (finished && victory ? completionBonus.xp : 0),
      gold: summary.gold + encounterGold
        + (finished && victory ? completionBonus.gold : 0),
      items: [
        ...summary.items,
        ...encounterItems,
        ...completionItems,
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

    const completedAt = ended ? now : null;
    const nextEncounter = ended ? null : await tx.expeditionEncounter.findUnique({
      where: { expeditionId_index: { expeditionId: instance.id, index: nextIndex } },
      select: { id: true, durationSeconds: true },
    });
    if (!ended && !nextEncounter) {
      throw new AppError("The next expedition encounter is missing.", "INVALID_EXPEDITION_STATE", 500);
    }
    let nextEncounterAt: Date | null = null;
    if (nextEncounter) {
      nextEncounterAt = new Date(now.getTime() + nextEncounter.durationSeconds * 1000);
      await tx.expeditionEncounter.update({
        where: { id: nextEncounter.id },
        data: { scheduledAt: nextEncounterAt },
      });
      let futureAt = nextEncounterAt;
      for (let futureIndex = nextIndex + 1; futureIndex < config.encounterCount; futureIndex += 1) {
        const future = await tx.expeditionEncounter.findUnique({
          where: { expeditionId_index: { expeditionId: instance.id, index: futureIndex } },
          select: { id: true, durationSeconds: true },
        });
        if (!future) throw new AppError("A future expedition encounter is missing.", "INVALID_EXPEDITION_STATE", 500);
        futureAt = new Date(futureAt.getTime() + future.durationSeconds * 1000);
        await tx.expeditionEncounter.update({
          where: { id: future.id },
          data: { scheduledAt: futureAt },
        });
      }
    }
    await tx.expeditionInstance.update({
      where: { id: instance.id },
      data: {
        status: nextStatus,
        currentEncounterIndex: nextIndex,
        currentHp: finished ? postCombatHp : healing.hp,
        nextEncounterAt,
        completedAt,
        claimedAt: null,
        combatResults: asJson(nextResults),
        rewardSummary: asJson(nextSummary),
      },
    });

    if (ended) {
      await tx.character.update({
        where: { id: characterId },
        data: { currentHp: maximumHp },
      });
      if (finished && victory) {
        await createOrReuseExpeditionOffer(
          tx,
          characterId,
          instance.template.locationId,
          currentCharacter.level,
          now,
          true,
        );
      }
    }
    if (ended) {
      await tx.activityQueueEntry.updateMany({
        where: { characterId, resultId: instance.id, status: "ACTIVE" },
        data: {
          status: nextStatus,
          completedAt: now,
          rewardClaimedAt: null,
        },
      });
    }
    return true;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })).catch((error: unknown) => {
    if (isRetryableTransactionConflict(error)) {
      throw new AppError("Encounter resolution conflicted with another request. Retry safely.", "CONFLICT", 409);
    }
    throw error;
  });
}

export async function resolveDueActivities(now = new Date()) {
  const { character } = await requireCharacter();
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
  try {
    await retryTransientTransaction(() => prisma.$transaction(async (tx) => {
      await lockCharacter(tx, character.id);
      await syncQuestQueueEntries(tx, character.id);
      await startNextActivity(tx, character.id, now);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      throw new AppError("Activity resolution conflicted with another request. Retry safely.", "CONFLICT", 409);
    }
    throw error;
  }
  return readActivityQueue(character.id);
}

export async function resolveScheduledActivities(now = new Date()) {
  assertPersistentActivities();
  const due = await prisma.expeditionInstance.findMany({
    where: { status: "ACTIVE", nextEncounterAt: { lte: now } },
    select: { id: true, characterId: true },
    orderBy: [{ nextEncounterAt: "asc" }, { id: "asc" }],
    take: 100,
  });
  let resolvedEncounters = 0;
  for (const expedition of due) {
    while (await resolveOneDueEncounter(expedition.characterId, expedition.id, now)) {
      resolvedEncounters += 1;
    }
  }

  const queuedCharacters = await prisma.activityQueueEntry.findMany({
    where: { status: "QUEUED", activityType: "EXPEDITION" },
    select: { characterId: true },
    distinct: ["characterId"],
    orderBy: { characterId: "asc" },
    take: 100,
  });
  for (const { characterId } of queuedCharacters) {
    await retryTransientTransaction(() => prisma.$transaction(async (tx) => {
      await lockCharacter(tx, characterId);
      await syncQuestQueueEntries(tx, characterId);
      await startNextActivity(tx, characterId, now);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
  }
  return { resolvedEncounters, dueExpeditions: due.length, checkedQueues: queuedCharacters.length };
}

export async function getActivityReport(activityId: string): Promise<ActivityReport> {
  const { character } = await requireCharacter();
  const instance = await prisma.expeditionInstance.findFirst({
    where: { id: activityId, characterId: character.id },
    include: {
      template: { select: { name: true, encounterCount: true, location: { select: { name: true } } } },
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
    location: instance.template.location.name,
    difficulty: instance.difficulty,
    encounterCount: instance.configurationSnapshot === null
      ? instance.template.encounterCount
      : parseExpeditionRunConfiguration(instance.configurationSnapshot).encounterCount,
    status: instance.status === "COMPLETED" ? "COMPLETED" : "FAILED",
    startedAt: instance.startedAt.toISOString(),
    completedAt: instance.completedAt?.toISOString() ?? new Date().toISOString(),
    xpEarned: summary.xp,
    goldEarned: summary.gold,
    combatResults: results,
    storedItemRewards: summary.items,
    reason: instance.status === "FAILED"
      ? instance.encounters.filter((encounter) => encounter.status !== "PENDING").at(-1)?.status === "VICTORY"
        ? "The expedition ended because healing consumables were insufficient."
        : "An expedition encounter was lost."
      : null,
  };
}

export async function claimStoredActivityRewards(activityId: string) {
  if (typeof activityId !== "string" || activityId.length === 0 || activityId.length > 100) {
    throw new AppError("Activity id is invalid.", "INVALID_ACTIVITY_ID", 400);
  }
  const { character } = await requireCharacter();
  try {
    return await retryTransientTransaction(() => prisma.$transaction(async (tx) => {
      const bossReport = await tx.combatRecord.findFirst({
        where: { id: activityId, characterId: character.id, encounterType: "BOSS", status: "VICTORY" },
        select: { id: true },
      });
      if (bossReport) {
        const result = await claimActivityRewardStorage(tx, character.id, `boss:${bossReport.id}`);
        for (const item of result.items) {
          await recordQuestEvent(tx, {
            characterId: character.id,
            sourceKey: `activity-reward:${result.storageId}:${item.rewardId}`,
            eventType: "item.acquired",
            targetId: item.templateId,
          });
        }
        return result;
      }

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
          metadata: { expeditionId: instance.id },
        });
      }
      const now = new Date();
      await tx.expeditionInstance.update({
        where: { id: instance.id },
        data: { claimedAt: now },
      });
      await tx.activityQueueEntry.updateMany({
        where: { characterId: character.id, resultId: instance.id },
        data: { rewardClaimedAt: now },
      });
      return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
  } catch (error) {
    if (isRetryableTransactionConflict(error)) {
      throw new AppError("Reward claim conflicted with another request. Retry safely.", "CONFLICT", 409);
    }
    throw error;
  }
}

export async function claimQuestRewardForCurrentCharacter(input: unknown) {
  return claimQuestActivity(input);
}
