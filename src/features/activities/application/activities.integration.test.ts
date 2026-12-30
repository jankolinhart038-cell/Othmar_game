import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/database/client";
import { assertSafeIntegrationDatabaseEnvironment } from "@/features/items/infrastructure/test-database-safety";
import { equipPersistedItem, getPersistedInventory, purchasePersistedItem } from "@/features/items/infrastructure/prisma-item-repository";
import { generateEnemyForEncounter } from "@/features/enemies/application/enemy-service";
import { GET as resolveActivities } from "@/app/api/internal/activities/resolve/route";
import { GET as getActivities, POST as postActivities } from "@/app/api/activities/route";

assertSafeIntegrationDatabaseEnvironment({
  DATABASE_URL: process.env.DATABASE_URL,
  TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
  OTHMAR_PRODUCTION_DATABASE_URL: process.env.OTHMAR_PRODUCTION_DATABASE_URL,
});

const authState = vi.hoisted(() => ({
  userId: "",
}));

vi.mock("@/infrastructure/auth/session", () => ({
  getSession: async () => (authState.userId ? { sub: authState.userId, email: "act-test@invalid", name: "Activity Tester", role: "PLAYER" } : null),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(),
  connection: async () => undefined,
}));

import {
  acceptQuestActivity,
  cancelQueuedActivity,
  claimQuestActivity,
  claimStoredActivityRewards,
  getActivityReport,
  getAvailableActivities,
  getHealingThreshold,
  getQueue,
  reorderActivityQueue,
  retryExpeditionActivity,
  resolveDueActivities,
  resolveScheduledActivities,
  scheduleActivity,
  updateHealingThreshold,
} from "./activity-service";
import { getQuestJournal, recordQuestEvent } from "./quest-service";
import { claimActivityRewardStorage } from "./activity-rewards";
import { upsertSeedEnemyTemplates } from "../../../../prisma/seed-enemies";
import { getCombatReport, getCombatResult } from "@/features/combat/application/combat-service";
import { WORLD_LOCATIONS } from "@/features/world/domain/location-registry";
import { getWorldLocations } from "@/features/world/application/world-location-service";
import { travelToLocation } from "@/features/world/application/location-access";
import { getLocationAccess } from "@/features/world/application/location-access";
import { useItem } from "@/features/items/application/item-service";
import { getMerchants, purchaseMerchantOffer, rerollMerchantStock } from "@/features/items/application/merchant-service";
import { claimTemporaryStorageItem } from "@/features/items/infrastructure/prisma-item-repository";
import {
  ensureExpeditionEnergy,
  refundExpeditionEnergy,
  refreshExpeditionEnergy,
  reserveExpeditionEnergy,
} from "./expedition-energy";

describe.sequential("PostgreSQL Quest and Expedition lifecycle", () => {
  let userId: string;
  let characterId: string;
  let forbiddenBossEnemyId: string;
  let failedEncounterEnemyId: string;
  let failedEncounterAlternateEnemyId: string;
  let failedEncounterExpeditionId: string;
  let multiEncounterExpeditionId: string;
  let lootProfileExpeditionId: string;
  let partialFailureExpeditionId: string;
  let healingEnemyId: string;
  let healingExpeditionId: string;
  let extraQuestId: string;
  const mirewatchExpeditionIds: string[] = [];
  const createdItemTemplateIds: string[] = [];

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    forbiddenBossEnemyId = `forbidden-boss-${suffix}`;
    failedEncounterEnemyId = `failed-enemy-${suffix}`;
    failedEncounterAlternateEnemyId = `failed-alternate-enemy-${suffix}`;
    failedEncounterExpeditionId = `failed-expedition-${suffix}`;
    multiEncounterExpeditionId = `multi-expedition-${suffix}`;
    lootProfileExpeditionId = `loot-profile-expedition-${suffix}`;
    partialFailureExpeditionId = `partial-failure-expedition-${suffix}`;
    healingEnemyId = `healing-enemy-${suffix}`;
    healingExpeditionId = `healing-expedition-${suffix}`;
    extraQuestId = `extra-quest-${suffix}`;
    mirewatchExpeditionIds.push(
      `mirewatch-test-a-${suffix}`,
      `mirewatch-test-b-${suffix}`,
      `mirewatch-test-c-${suffix}`,
    );
    const fixture = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: `activity-${suffix}@test.invalid`, passwordHash: "test", name: "Activity Tester" },
      });
      const character = await tx.character.create({
        data: {
          userId: user.id,
          name: `ActHero-${suffix}`,
          race: "VALKOR",
          level: 1,
          xp: 0,
          goldMinor: 500,
          strength: 12,
          agility: 10,
          intelligence: 10,
          endurance: 12,
          luck: 10,
        },
      });
      await tx.inventory.create({ data: { characterId: character.id, capacity: 20 } });
      return { user, character };
    });
    userId = fixture.user.id;
    characterId = fixture.character.id;
    authState.userId = userId;

    // Ensure baseline templates, enemies, expeditions, and quests exist in othmar_test
    await prisma.location.upsert({
      where: { id: "vesperfall" },
      update: {
        minLevel: 1,
        unlockRules: { all: [{ type: "MIN_LEVEL", value: 1 }] },
        isActive: true,
      },
      create: {
        id: "vesperfall",
        slug: "vesperfall",
        name: "Vesperfall",
        description: "Test location",
        minLevel: 1,
        unlockRules: { all: [{ type: "MIN_LEVEL", value: 1 }] },
        isActive: true,
      },
    });
    const mirewatch = await prisma.location.upsert({
      where: { slug: "mirewatch" },
      update: {
        minLevel: 8,
        unlockRules: {
          all: [
            { type: "MIN_LEVEL", value: 8 },
            { type: "QUEST_COMPLETED", questId: "travel-mirewatch" },
          ],
        },
        isActive: true,
      },
      create: {
        id: "mirewatch",
        slug: "mirewatch",
        name: "Mirewatch",
        description: "Test wetlands.",
        minLevel: 8,
        unlockRules: {
          all: [
            { type: "MIN_LEVEL", value: 8 },
            { type: "QUEST_COMPLETED", questId: "travel-mirewatch" },
          ],
        },
        isActive: true,
      },
    });
    for (const location of WORLD_LOCATIONS) {
      await prisma.location.upsert({
        where: { id: location.id },
        update: {
          slug: location.id,
          name: location.name,
          description: location.description,
          lore: location.lore,
          locationType: location.locationType,
          navigationType: location.navigationType,
          featureDestination: location.featureDestination ?? null,
          x: location.x,
          y: location.y,
          artwork: location.artwork,
          points: location.points,
          displayOrder: location.displayOrder,
          recommendedMinLevel: location.recommendedMinLevel,
          recommendedMaxLevel: location.recommendedMaxLevel,
          initiallyUnlocked: location.initiallyUnlocked,
          minLevel: location.recommendedMinLevel,
          unlockRules: {
            all: location.requirements.map((requirement) =>
              requirement.type === "MIN_LEVEL"
                ? { type: "MIN_LEVEL", value: requirement.value }
                : { type: "QUEST_COMPLETED", questId: requirement.questId },
            ),
          },
          isActive: true,
        },
        create: {
          id: location.id,
          slug: location.id,
          name: location.name,
          description: location.description,
          lore: location.lore,
          locationType: location.locationType,
          navigationType: location.navigationType,
          featureDestination: location.featureDestination ?? null,
          x: location.x,
          y: location.y,
          artwork: location.artwork,
          points: location.points,
          displayOrder: location.displayOrder,
          recommendedMinLevel: location.recommendedMinLevel,
          recommendedMaxLevel: location.recommendedMaxLevel,
          initiallyUnlocked: location.initiallyUnlocked,
          minLevel: location.recommendedMinLevel,
          unlockRules: {
            all: location.requirements.map((requirement) =>
              requirement.type === "MIN_LEVEL"
                ? { type: "MIN_LEVEL", value: requirement.value }
                : { type: "QUEST_COMPLETED", questId: requirement.questId },
            ),
          },
          isActive: true,
        },
      });
    }
    await prisma.questTemplate.upsert({
      where: { slug: "travel-mirewatch" },
      update: {
        isFinalLocationQuest: true,
        ashRewardMin: 5,
        ashRewardMax: 10,
        prerequisiteIds: [],
      },
      create: {
        id: "travel-mirewatch",
        locationId: "vesperfall",
        name: "The Mirewatch Road",
        slug: "travel-mirewatch",
        description: "Open the road to Mirewatch.",
        prerequisiteIds: [],
        enemyTemplateId: "corrupted-wolf",
        encounterLevel: 8,
        durationSeconds: 60,
        requiredLevel: 8,
        objectives: [{ type: "ENEMY_DEFEATED", targetId: "corrupted-wolf", targetCount: 1, label: "Defeat a wolf" }],
        rewards: { xp: 0, gold: 0, items: [] },
        isFinalLocationQuest: true,
        ashRewardMin: 5,
        ashRewardMax: 10,
        isActive: true,
      },
    });
    await prisma.questTemplate.upsert({
      where: { slug: "mirewatch-q6" },
      update: {
        isFinalLocationQuest: true,
        ashRewardMin: 5,
        ashRewardMax: 10,
        prerequisiteIds: [],
      },
      create: {
        id: "mirewatch-q6",
        locationId: "mirewatch",
        name: "The Growing Haze",
        slug: "mirewatch-q6",
        description: "Defeat the Lord of the Haze.",
        prerequisiteIds: [],
        enemyTemplateId: "lord-of-haze",
        encounterLevel: 10,
        durationSeconds: 60,
        requiredLevel: 10,
        objectives: [{ type: "ENEMY_DEFEATED", targetId: "lord-of-haze", targetCount: 1, label: "Defeat the Lord" }],
        rewards: { xp: 150, gold: 75, items: [] },
        isFinalLocationQuest: true,
        ashRewardMin: 5,
        ashRewardMax: 10,
        isActive: true,
      },
    });
    await prisma.questTemplate.upsert({
      where: { slug: "p1" },
      update: {
        isFinalLocationQuest: false,
        ashRewardMin: 1,
        ashRewardMax: 1,
        prerequisiteIds: ["mirewatch-q6"],
      },
      create: {
        id: "P1",
        locationId: mirewatch.id,
        name: "Prísaha bez kráľa",
        slug: "p1",
        description: "Rhal reveals the origin of the Pit of Oaths.",
        prerequisiteIds: ["mirewatch-q6"],
        enemyTemplateId: "corrupted-wolf",
        encounterLevel: 10,
        durationSeconds: 60,
        requiredLevel: 10,
        objectives: [{ type: "ENEMY_DEFEATED", targetId: "corrupted-wolf", targetCount: 1, label: "Follow Rhal's trail" }],
        rewards: { xp: 80, gold: 40, items: [] },
        isFinalLocationQuest: false,
        ashRewardMin: 1,
        ashRewardMax: 1,
        isActive: true,
      },
    });
    for (const [index, id] of mirewatchExpeditionIds.entries()) {
      await prisma.expeditionTemplate.upsert({
        where: { id },
        update: {},
        create: {
          id,
          locationId: mirewatch.id,
          name: `Mirewatch Test Route ${index + 1}`,
          slug: id,
          description: "An integration-test expedition offer.",
          minLevel: 8,
          maxLevel: 50,
          enemyMinLevel: 8,
          enemyMaxLevel: 50,
          encounterCount: 1,
          encounterIntervalSeconds: 60,
          allowedEnemyIds: ["corrupted-wolf", "alpha-wolf"],
          allowedRanks: ["NORMAL", "ELITE"],
          rankWeights: { NORMAL: 0.75, ELITE: 0.25 },
          enemyLevelOffset: 0,
          rewards: { xpPerEnemy: 45, goldPerEnemy: 20, itemDrops: [] },
          completionBonus: { xp: 0, gold: 0, items: [] },
          isActive: true,
        },
      });
    }
    await prisma.itemTemplate.createMany({
      skipDuplicates: true,
      data: [
        {
          id: "iron-sword",
          slug: "iron-sword",
          name: "Iron Sword",
          description: "A plain tempered sword.",
          category: "WEAPON",
          type: "Sword",
          behavior: "EQUIPMENT",
          equipmentSlot: "WEAPON",
          handType: "ONE_HANDED",
          stackable: false,
          maxStackSize: 1,
          requiredLevel: 1,
          baseStats: { physicalDamage: 12 },
          allowedAffixes: [],
          damageType: "PHYSICAL",
          primaryAttribute: "strength",
          minDamage: 24,
          maxDamage: 34,
          healingEffect: null,
          baseBuyPrice: 120,
          baseSellPrice: 60,
          active: true,
        },
        {
          id: "health-potion",
          slug: "health-potion",
          name: "Crimson Tonic",
          description: "A stackable restorative tonic.",
          category: "CONSUMABLE",
          type: "Potion",
          behavior: "CONSUMABLE",
          equipmentSlot: null,
          handType: null,
          stackable: true,
          maxStackSize: 10,
          requiredLevel: 1,
          baseStats: {},
          allowedAffixes: [],
          damageType: null,
          primaryAttribute: null,
          minDamage: null,
          maxDamage: null,
          healingEffect: 25,
          baseBuyPrice: 20,
          baseSellPrice: 8,
          active: true,
        },
        {
          id: "iron-helm",
          slug: "iron-helm",
          name: "Iron Helm",
          description: "A dented iron helm.",
          category: "ARMOR",
          type: "Helmet",
          behavior: "EQUIPMENT",
          equipmentSlot: "HELMET",
          handType: null,
          stackable: false,
          maxStackSize: 1,
          requiredLevel: 1,
          baseStats: { armor: 8 },
          allowedAffixes: [],
          damageType: null,
          primaryAttribute: null,
          minDamage: null,
          maxDamage: null,
          healingEffect: null,
          baseBuyPrice: 90,
          baseSellPrice: 45,
          active: true,
        },
        {
          id: "empty-tonic",
          slug: "empty-tonic",
          name: "Empty Tonic",
          description: "A consumable without a healing effect.",
          category: "CONSUMABLE",
          type: "Potion",
          behavior: "CONSUMABLE",
          equipmentSlot: null,
          handType: null,
          stackable: true,
          maxStackSize: 10,
          requiredLevel: 1,
          baseStats: {},
          allowedAffixes: [],
          damageType: null,
          primaryAttribute: null,
          minDamage: null,
          maxDamage: null,
          healingEffect: null,
          baseBuyPrice: 10,
          baseSellPrice: 4,
          active: true,
        },
        {
          id: "level-locked-tonic",
          slug: "level-locked-tonic",
          name: "Level-Locked Tonic",
          description: "A test tonic that exceeds the character level.",
          category: "CONSUMABLE",
          type: "Potion",
          behavior: "CONSUMABLE",
          equipmentSlot: null,
          handType: null,
          stackable: true,
          maxStackSize: 10,
          requiredLevel: 99,
          baseStats: {},
          allowedAffixes: [],
          damageType: null,
          primaryAttribute: null,
          minDamage: null,
          maxDamage: null,
          healingEffect: 25,
          baseBuyPrice: 10,
          baseSellPrice: 4,
          active: true,
        },
      ],
    });
    await prisma.enemyTemplate.upsert({
      where: { id: "ashen-rat" },
      update: { isActive: true },
      create: {
        id: "ashen-rat",
        slug: "ashen-rat",
        name: "Ashen Rat",
        description: "A weak scavenger.",
        rank: "NORMAL",
        archetype: "BEAST",
        attackType: "PHYSICAL",
        minLevel: 1,
        maxLevel: 10,
        statOverrides: { maxHp: 5, minDamage: 1, maxDamage: 1, armor: 0, magicalDefense: 0, evadeChance: 0, criticalChance: 0, criticalDamageMultiplier: 1.4, damageMitigation: 0 },
        rewardOverrides: { xpReward: 20, goldReward: 8 },
        difficulty: 1,
        version: 1,
        isActive: true,
      },
    });
    await prisma.enemyTemplate.upsert({
      where: { id: "corrupted-wolf" },
      update: {},
      create: {
        id: "corrupted-wolf",
        slug: "corrupted-wolf",
        name: "Corrupted Wolf",
        description: "A lean hunter.",
        rank: "NORMAL",
        archetype: "BEAST",
        attackType: "PHYSICAL",
        minLevel: 1,
        maxLevel: 30,
        statOverrides: { maxHp: 40, minDamage: 2, maxDamage: 4, armor: 0, magicalDefense: 0, evadeChance: 0.02, criticalChance: 0.02, criticalDamageMultiplier: 1.4, damageMitigation: 0 },
        rewardOverrides: { xpReward: 45, goldReward: 20 },
        difficulty: 2,
        version: 1,
        isActive: true,
      },
    });
    await prisma.enemyTemplate.create({
      data: {
        id: forbiddenBossEnemyId,
        slug: forbiddenBossEnemyId,
        name: "Forbidden Test Boss",
        description: "A boss that must never enter a standard expedition.",
        rank: "BOSS",
        archetype: "TANK",
        attackType: "PHYSICAL",
        minLevel: 1,
        maxLevel: 10,
        statOverrides: {
          maxHp: 500,
          minDamage: 10,
          maxDamage: 20,
          armor: 10,
          magicalDefense: 10,
          evadeChance: 0,
          criticalChance: 0,
          criticalDamageMultiplier: 1.4,
          damageMitigation: 0,
        },
        rewardOverrides: { xpReward: 500, goldReward: 500 },
        difficulty: 10,
        version: 1,
        isActive: true,
      },
    });
    await prisma.expeditionTemplate.upsert({
      where: { id: "short-route" },
      update: {
        minLevel: 1,
        maxLevel: 10,
        encounterCount: 1,
        encounterIntervalSeconds: 60,
        allowedEnemyIds: ["ashen-rat", forbiddenBossEnemyId],
        allowedRanks: ["NORMAL"],
        rankWeights: { NORMAL: 1, ELITE: 0 },
        enemyLevelOffset: 0,
        rewards: { xpPerEnemy: 20, goldPerEnemy: 8, itemDrops: [{ templateId: "iron-sword", rarity: "COMMON", quantity: 1, chance: 1 }] },
        completionBonus: { xp: 25, gold: 12, items: [] },
        isActive: true,
      },
      create: {
        id: "short-route",
        locationId: "vesperfall",
        name: "Vesperfall Road",
        slug: "short-route",
        description: "A short patrol.",
        minLevel: 1,
        maxLevel: 10,
        encounterCount: 1,
        encounterIntervalSeconds: 60,
        allowedEnemyIds: ["ashen-rat", forbiddenBossEnemyId],
        allowedRanks: ["NORMAL"],
        rankWeights: { NORMAL: 1, ELITE: 0 },
        enemyLevelOffset: 0,
        rewards: { xpPerEnemy: 20, goldPerEnemy: 8, itemDrops: [{ templateId: "iron-sword", rarity: "COMMON", quantity: 1, chance: 1 }] },
        completionBonus: { xp: 25, gold: 12, items: [] },
        isActive: true,
      },
    });
    await prisma.questTemplate.upsert({
      where: { id: "first-foray" },
      update: {},
      create: {
        id: "first-foray",
        locationId: "vesperfall",
        name: "First Foray",
        slug: "first-foray",
        description: "Complete a patrol beyond the settlement walls.",
        prerequisiteIds: [],
        enemyTemplateId: "ashen-rat",
        encounterLevel: 1,
        durationSeconds: 5,
        requiredLevel: 1,
        objectives: [{ type: "EXPEDITIONS_COMPLETED", targetId: "short-route", targetCount: 1, label: "Complete Vesperfall Road" }],
        rewards: { xp: 45, gold: 20, items: [{ templateId: "health-potion", rarity: "COMMON", quantity: 1 }] },
        isActive: true,
      },
    });
    await prisma.questTemplate.upsert({
      where: { id: "wolf-hunter" },
      update: {},
      create: {
        id: "wolf-hunter",
        locationId: "vesperfall",
        name: "Wolf Hunter",
        slug: "wolf-hunter",
        description: "Defeat an ash-corrupted wolf.",
        prerequisiteIds: ["first-foray"],
        enemyTemplateId: "corrupted-wolf",
        encounterLevel: 1,
        durationSeconds: 5,
        requiredLevel: 1,
        objectives: [{ type: "ENEMY_DEFEATED", targetId: "corrupted-wolf", targetCount: 1, label: "Defeat a Corrupted Wolf" }],
        rewards: { xp: 60, gold: 30, items: [] },
        isActive: true,
      },
    });
    await prisma.enemyTemplate.create({
      data: {
        id: failedEncounterEnemyId,
        slug: failedEncounterEnemyId,
        name: "Unyielding Sentinel",
        description: "A test encounter that defeats the player.",
        rank: "ELITE",
        archetype: "TANK",
        attackType: "PHYSICAL",
        minLevel: 1,
        maxLevel: 10,
        statOverrides: {
          maxHp: 500_000,
          minDamage: 500_000,
          maxDamage: 500_000,
          armor: 0,
          magicalDefense: 0,
          evadeChance: 0,
          criticalChance: 0,
          criticalDamageMultiplier: 1.4,
          damageMitigation: 0,
        },
        rewardOverrides: { xpReward: 500, goldReward: 500 },
        difficulty: 10,
        version: 1,
        isActive: true,
      },
    });
    await prisma.enemyTemplate.create({
      data: {
        id: failedEncounterAlternateEnemyId,
        slug: failedEncounterAlternateEnemyId,
        name: "Unyielding Sentinel Alternate",
        description: "A second test encounter that defeats the player.",
        rank: "ELITE",
        archetype: "TANK",
        attackType: "PHYSICAL",
        minLevel: 1,
        maxLevel: 10,
        statOverrides: {
          maxHp: 500_000,
          minDamage: 500_000,
          maxDamage: 500_000,
          armor: 0,
          magicalDefense: 0,
          evadeChance: 0,
          criticalChance: 0,
          criticalDamageMultiplier: 1.4,
          damageMitigation: 0,
        },
        rewardOverrides: { xpReward: 500, goldReward: 500 },
        difficulty: 10,
        version: 1,
        isActive: true,
      },
    });
    await prisma.expeditionTemplate.create({
      data: {
        id: failedEncounterExpeditionId,
        locationId: "vesperfall",
        name: "Sentinel Test Route",
        slug: failedEncounterExpeditionId,
        description: "A test route used to verify defeat rewards.",
        minLevel: 1,
        maxLevel: 10,
        encounterCount: 1,
        encounterIntervalSeconds: 60,
        allowedEnemyIds: [failedEncounterEnemyId, failedEncounterAlternateEnemyId],
        allowedRanks: ["ELITE"],
        rankWeights: { NORMAL: 0, ELITE: 1 },
        enemyLevelOffset: 0,
        rewards: { xpPerEnemy: 500, goldPerEnemy: 500, itemDrops: [] },
        completionBonus: { xp: 500, gold: 500, items: [] },
        isActive: true,
      },
    });
    await prisma.expeditionTemplate.create({
      data: {
        id: multiEncounterExpeditionId,
        locationId: "vesperfall",
        name: "Offline Catch-up Test Route",
        slug: multiEncounterExpeditionId,
        description: "A test route with three independently scheduled encounters.",
        minLevel: 1,
        maxLevel: 10,
        encounterCount: 3,
        encounterIntervalSeconds: 60,
        allowedEnemyIds: ["ashen-rat", forbiddenBossEnemyId],
        allowedRanks: ["NORMAL"],
        rankWeights: { NORMAL: 1, ELITE: 0 },
        enemyLevelOffset: 0,
        rewards: { xpPerEnemy: 20, goldPerEnemy: 8, itemDrops: [] },
        completionBonus: { xp: 25, gold: 12, items: [] },
        isActive: true,
      },
    });
    await prisma.expeditionTemplate.create({
      data: {
        id: lootProfileExpeditionId,
        locationId: "vesperfall",
        name: "Difficulty Loot Test Route",
        slug: lootProfileExpeditionId,
        description: "A test route with deterministic item drop chances.",
        minLevel: 1,
        maxLevel: 10,
        encounterCount: 1,
        encounterIntervalSeconds: 60,
        allowedEnemyIds: ["ashen-rat", forbiddenBossEnemyId],
        allowedRanks: ["NORMAL"],
        rankWeights: { NORMAL: 1, ELITE: 0 },
        enemyLevelOffset: 0,
        rewards: {
          xpPerEnemy: 20,
          goldPerEnemy: 8,
          itemDrops: [
            { templateId: "iron-sword", rarity: "COMMON", quantity: 1, chance: 1 },
            { templateId: "iron-helm", rarity: "COMMON", quantity: 1, chance: 1 },
          ],
        },
        completionBonus: { xp: 0, gold: 0, items: [] },
        isActive: true,
      },
    });
    await prisma.expeditionTemplate.create({
      data: {
        id: partialFailureExpeditionId,
        locationId: "vesperfall",
        name: "Partial Victory Test Route",
        slug: partialFailureExpeditionId,
        description: "A test route that retains rewards earned before defeat.",
        minLevel: 1,
        maxLevel: 10,
        encounterCount: 2,
        encounterIntervalSeconds: 60,
        allowedEnemyIds: ["ashen-rat", failedEncounterEnemyId],
        allowedRanks: ["NORMAL", "ELITE"],
        rankWeights: { NORMAL: 1, ELITE: 1 },
        enemyLevelOffset: 0,
        rewards: {
          xpPerEnemy: 20,
          goldPerEnemy: 8,
          itemDrops: [{ templateId: "iron-sword", rarity: "COMMON", quantity: 1, chance: 1 }],
        },
        completionBonus: { xp: 500, gold: 500, items: [] },
        isActive: true,
      },
    });
    await prisma.enemyTemplate.create({
      data: {
        id: healingEnemyId,
        slug: healingEnemyId,
        name: "Relentless Striker",
        description: "A deterministic damage dealer for automatic healing tests.",
        rank: "NORMAL",
        archetype: "BEAST",
        attackType: "PHYSICAL",
        minLevel: 1,
        maxLevel: 10,
        statOverrides: {
          maxHp: 200, minDamage: 20, maxDamage: 20, armor: 0, magicalDefense: 0,
          evadeChance: 0, criticalChance: 0, criticalDamageMultiplier: 1.4, damageMitigation: 0,
        },
        rewardOverrides: { xpReward: 20, goldReward: 8 },
        difficulty: 1,
        version: 1,
        isActive: true,
      },
    });
    await prisma.expeditionTemplate.create({
      data: {
        id: healingExpeditionId,
        locationId: "vesperfall",
        name: "Automatic Healing Route",
        slug: healingExpeditionId,
        description: "A deterministic two-encounter route that requires automatic healing.",
        minLevel: 1,
        maxLevel: 10,
        encounterCount: 2,
        encounterIntervalSeconds: 60,
        allowedEnemyIds: [healingEnemyId],
        allowedRanks: ["NORMAL"],
        rankWeights: { NORMAL: 1, ELITE: 0 },
        enemyLevelOffset: 0,
        rewards: { xpPerEnemy: 20, goldPerEnemy: 8, itemDrops: [] },
        completionBonus: { xp: 100, gold: 50, items: [] },
        isActive: true,
      },
    });
    await prisma.questTemplate.create({
      data: {
        id: extraQuestId,
        locationId: "vesperfall",
        name: "Extra Queue Quest",
        slug: extraQuestId,
        description: "An additional quest for shared queue limit tests.",
        prerequisiteIds: [],
        enemyTemplateId: "ashen-rat",
        encounterLevel: 1,
        durationSeconds: 5,
        requiredLevel: 1,
        objectives: [{ type: "ENEMY_DEFEATED", targetId: "ashen-rat", targetCount: 1, label: "Defeat a rat" }],
        rewards: { xp: 0, gold: 0, items: [] },
        isActive: true,
      },
    });
  });

  beforeEach(async () => {
    await prisma.$transaction([
      prisma.merchantStock.deleteMany({ where: { characterId } }),
      prisma.merchantRerollState.deleteMany({ where: { characterId } }),
      prisma.characterLocationUnlock.deleteMany({ where: { characterId } }),
      prisma.characterLocationUnlock.create({
        data: { characterId, locationId: "vesperfall" },
      }),
      prisma.questEvent.deleteMany({ where: { characterId } }),
      prisma.questProgress.deleteMany({ where: { characterId } }),
      prisma.characterEvent.deleteMany({ where: { characterId } }),
      prisma.activityQueueEntry.deleteMany({ where: { characterId } }),
      prisma.expeditionInstance.deleteMany({ where: { characterId } }),
      prisma.activityReward.deleteMany({ where: { characterId } }),
      prisma.activityRewardStorage.deleteMany({ where: { characterId } }),
      prisma.characterEquipment.deleteMany({ where: { characterId } }),
      prisma.inventoryEntry.deleteMany({ where: { inventory: { characterId } } }),
      prisma.itemInstance.deleteMany({ where: { ownerCharacterId: characterId } }),
      prisma.character.update({
        where: { id: characterId },
        data: {
          level: 1,
          xp: 0,
          goldMinor: 500,
          unspentAttributePoints: 0,
          currentLocationSlug: "vesperfall",
          expeditionHealingThreshold: 0.4,
        },
      }),
      prisma.inventory.updateMany({ where: { characterId }, data: { capacity: 20 } }),
    ]);
    await prisma.characterExpeditionEnergy.deleteMany({ where: { characterId } });
    await prisma.characterExpeditionEnergy.create({
      data: {
        characterId,
        dayKey: new Date().toISOString().slice(0, 10),
        available: 100,
        consumed: 0,
        reserved: 0,
        refreshCount: 0,
      },
    });
    const now = new Date();
    await prisma.expeditionOffer.upsert({
      where: { characterId_locationId: { characterId, locationId: "vesperfall" } },
      create: {
        characterId,
        locationId: "vesperfall",
        templateIds: ["short-route", failedEncounterExpeditionId, multiEncounterExpeditionId, lootProfileExpeditionId],
        createdAt: now,
        expiresAt: new Date(now.getTime() + 6 * 60 * 60 * 1000),
      },
      update: {
        templateIds: ["short-route", failedEncounterExpeditionId, multiEncounterExpeditionId, lootProfileExpeditionId],
        createdAt: now,
        expiresAt: new Date(now.getTime() + 6 * 60 * 60 * 1000),
      },
    });
  });

  it("reserves the approved energy cost for every difficulty tier", async () => {
    const dayKey = new Date().toISOString().slice(0, 10);
    await prisma.characterExpeditionEnergy.update({
      where: { characterId_dayKey: { characterId, dayKey } },
      data: { available: 100, consumed: 0, reserved: 0, refreshCount: 0 },
    });

    await prisma.$transaction(async (tx) => {
      for (const [difficulty, cost, available] of [
        ["EASY", 10, 90],
        ["NORMAL", 20, 80],
        ["HARD", 30, 70],
        ["VERY_HARD", 40, 60],
      ] as const) {
        await tx.characterExpeditionEnergy.update({
          where: { characterId_dayKey: { characterId, dayKey } },
          data: { available: 100, consumed: 0, reserved: 0 },
        });
        const reservation = await reserveExpeditionEnergy(tx, characterId, difficulty);
        expect(reservation.cost).toBe(cost);
        expect(reservation.available).toBe(available);
      }
    });
  });

  it("restores energy to 100 minus outstanding reservations and never charges full refresh twice", async () => {
    const dayKey = new Date().toISOString().slice(0, 10);
    await prisma.character.update({ where: { id: characterId }, data: { ashSeals: BigInt(100) } });
    await prisma.characterExpeditionEnergy.update({
      where: { characterId_dayKey: { characterId, dayKey } },
      data: { available: 30, consumed: 40, reserved: 30, refreshCount: 0 },
    });
    await prisma.activityQueueEntry.create({
      data: {
        characterId,
        activityType: "EXPEDITION",
        activityId: failedEncounterExpeditionId,
        difficulty: "NORMAL",
        position: 1,
        status: "QUEUED",
        reservedEnergy: 30,
        energyDayKey: dayKey,
        energyConsumed: false,
        energyRefunded: false,
      },
    });
    const operationId = `energy-refresh-${Date.now()}`;
    await prisma.$transaction((tx) =>
      refreshExpeditionEnergy(tx, characterId, operationId),
    );
    await prisma.$transaction((tx) =>
      refreshExpeditionEnergy(tx, characterId, operationId),
    );
    const refreshed = await prisma.characterExpeditionEnergy.findUniqueOrThrow({
      where: { characterId_dayKey: { characterId, dayKey } },
    });
    expect(refreshed.available).toBe(70);
    expect(refreshed.refreshCount).toBe(1);
    expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).ashSeals).toBe(BigInt(99));
  });

  it("ignores previous-day reservations in the new-day pool and refunds only the old record", async () => {
    const oldDay = "2026-12-29";
    const currentDay = "2026-12-30";
    await prisma.characterExpeditionEnergy.deleteMany({ where: { characterId } });
    await prisma.characterExpeditionEnergy.create({
      data: { characterId, dayKey: oldDay, available: 70, consumed: 0, reserved: 30, refreshCount: 0 },
    });
    await prisma.activityQueueEntry.create({
      data: {
        characterId,
        activityType: "EXPEDITION",
        activityId: failedEncounterExpeditionId,
        difficulty: "NORMAL",
        position: 1,
        status: "QUEUED",
        reservedEnergy: 30,
        energyDayKey: oldDay,
        energyConsumed: false,
        energyRefunded: false,
      },
    });
    const entry = await prisma.activityQueueEntry.findFirstOrThrow({
      where: { characterId, status: "QUEUED" },
    });

    await prisma.$transaction(async (tx) => {
      const current = await ensureExpeditionEnergy(tx, characterId, new Date(`${currentDay}T12:00:00Z`));
      expect(current.available).toBe(100);
      expect(current.reserved).toBe(0);
      await refundExpeditionEnergy(tx, characterId, entry);
    });
    expect((await prisma.characterExpeditionEnergy.findUniqueOrThrow({
      where: { characterId_dayKey: { characterId, dayKey: oldDay } },
    })).available).toBe(100);
    expect((await prisma.characterExpeditionEnergy.findUniqueOrThrow({
      where: { characterId_dayKey: { characterId, dayKey: currentDay } },
    })).available).toBe(100);
  });

  afterAll(async () => {
    await prisma.expeditionTemplate.deleteMany({ where: { id: failedEncounterExpeditionId } });
    await prisma.expeditionTemplate.deleteMany({ where: { id: multiEncounterExpeditionId } });
    await prisma.expeditionTemplate.deleteMany({ where: { id: lootProfileExpeditionId } });
    await prisma.expeditionTemplate.deleteMany({ where: { id: partialFailureExpeditionId } });
    await prisma.expeditionTemplate.deleteMany({ where: { id: healingExpeditionId } });
    await prisma.expeditionTemplate.deleteMany({ where: { id: { in: mirewatchExpeditionIds } } });
    await prisma.questTemplate.deleteMany({ where: { id: extraQuestId } });
    await prisma.enemyTemplate.deleteMany({ where: { id: healingEnemyId } });
    await prisma.enemyTemplate.deleteMany({ where: { id: failedEncounterEnemyId } });
    await prisma.enemyTemplate.deleteMany({ where: { id: failedEncounterAlternateEnemyId } });
    await prisma.enemyTemplate.deleteMany({ where: { id: forbiddenBossEnemyId } });
    await prisma.$transaction([
      prisma.user.deleteMany({ where: { id: userId } }),
      prisma.inventoryEntry.deleteMany({ where: { item: { templateId: "empty-tonic" } } }),
      prisma.characterEquipment.deleteMany({ where: { item: { templateId: "empty-tonic" } } }),
      prisma.itemInstance.deleteMany({ where: { templateId: "empty-tonic" } }),
      prisma.itemTemplate.deleteMany({ where: { id: "empty-tonic" } }),
      ...(createdItemTemplateIds.length
        ? [prisma.itemTemplate.deleteMany({ where: { id: { in: createdItemTemplateIds } } })]
        : []),
    ]);
  });

  async function verifyCanonicalLocations() {
    const world = await getWorldLocations();
    expect(world.map((location) => location.id)).toEqual(WORLD_LOCATIONS.map((location) => location.id));
    expect(world).toHaveLength(9);
    expect(await prisma.location.count({ where: { slug: { in: WORLD_LOCATIONS.map((location) => location.id) } } })).toBe(9);

    await expect(travelToLocation(characterId, "mirewatch")).rejects.toMatchObject({
      code: "LOCATION_LOCKED",
    });
    await prisma.character.update({ where: { id: characterId }, data: { level: 8 } });
    const travelQuest = await prisma.questTemplate.findUniqueOrThrow({ where: { slug: "travel-mirewatch" } });
    await prisma.questProgress.create({
      data: {
        characterId,
        questId: travelQuest.id,
        status: "COMPLETED",
        progress: { "0": 1 },
        completedAt: new Date(),
      },
    });
    await travelToLocation(characterId, "mirewatch");
    expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).currentLocationSlug)
      .toBe("mirewatch");
    await travelToLocation(characterId, "vesperfall");
    await prisma.questProgress.deleteMany({ where: { characterId, questId: travelQuest.id } });
    await travelToLocation(characterId, "mirewatch");

    const highRecommended = await prisma.location.upsert({
      where: { id: "test-high-recommended" },
      update: {
        recommendedMinLevel: 20,
        unlockRules: { all: [{ type: "MIN_LEVEL", value: 1 }] },
      },
      create: {
        id: "test-high-recommended",
        slug: "test-high-recommended",
        name: "Test High Recommended",
        description: "Test-only location.",
        lore: "Test-only.",
        locationType: "WILDERNESS",
        navigationType: "scene",
        x: 50,
        y: 50,
        points: [],
        displayOrder: 99,
        recommendedMinLevel: 20,
        initiallyUnlocked: false,
        minLevel: 20,
        unlockRules: { all: [{ type: "MIN_LEVEL", value: 1 }] },
        isActive: true,
      },
    });
    await prisma.character.update({ where: { id: characterId }, data: { level: 1 } });
    await travelToLocation(characterId, highRecommended.slug);
    await prisma.location.update({
      where: { id: highRecommended.id },
      data: { unlockRules: { all: [{ type: "MIN_LEVEL", value: 100 }] } },
    });
    await travelToLocation(characterId, "vesperfall");
    await travelToLocation(characterId, highRecommended.slug);
    await expect(travelToLocation(characterId, "missing-location")).rejects.toMatchObject({
      code: "LOCATION_NOT_FOUND",
    });
    await prisma.location.delete({ where: { id: highRecommended.id } });
  }

  it("persists location-specific offers for six server hours and rejects use away from the visited location", async () => {
    const first = await getAvailableActivities();
    expect(first.currentLocation).toMatchObject({ slug: "vesperfall" });
    expect(first.expeditions.length).toBeGreaterThanOrEqual(3);
    expect(first.expeditions.length).toBeLessThanOrEqual(4);
    for (const expedition of first.expeditions) {
      expect(expedition.difficultyOptions.map((option) => option.difficulty)).toEqual([
        "EASY",
        "NORMAL",
        "HARD",
        "VERY_HARD",
      ]);
    }
    expect(first.expeditions.every((expedition) => !("enemies" in expedition))).toBe(true);

    const storedOffer = await prisma.expeditionOffer.findUniqueOrThrow({
      where: { characterId_locationId: { characterId, locationId: "vesperfall" } },
    });
    expect(storedOffer.expiresAt.getTime() - storedOffer.createdAt.getTime()).toBe(6 * 60 * 60 * 1000);
    const second = await getAvailableActivities();
    expect(second.offerExpiresAt).toBe(first.offerExpiresAt);
    expect(second.expeditions.map((expedition) => expedition.id)).toEqual(
      first.expeditions.map((expedition) => expedition.id),
    );

    const travelQuest = await prisma.questTemplate.findUniqueOrThrow({
      where: { slug: "travel-mirewatch" },
    });
    await prisma.questProgress.create({
      data: {
        characterId,
        questId: travelQuest.id,
        status: "COMPLETED",
        progress: { "0": 1 },
        completedAt: new Date(),
      },
    });
    await prisma.character.update({ where: { id: characterId }, data: { level: 8 } });
    await travelToLocation(characterId, "mirewatch");
    const mirewatchActivities = await getAvailableActivities();
    expect(mirewatchActivities.currentLocation).toMatchObject({ slug: "mirewatch" });
    expect(mirewatchActivities.expeditions.length).toBeGreaterThanOrEqual(3);
    expect(mirewatchActivities.expeditions.length).toBeLessThanOrEqual(4);
    const mirewatchOffer = await prisma.expeditionOffer.findUniqueOrThrow({
      where: {
        characterId_locationId: {
          characterId,
          locationId: (await prisma.location.findUniqueOrThrow({ where: { slug: "mirewatch" } })).id,
        },
      },
    });
    try {
      await expect(scheduleActivity({
        activityType: "EXPEDITION",
        activityId: first.expeditions[0].id,
      })).rejects.toMatchObject({ code: "LOCATION_NOT_CURRENT" });
    } finally {
      await travelToLocation(characterId, "vesperfall");
    }
    const returnedToVesperfall = await getAvailableActivities();
    expect(returnedToVesperfall.offerExpiresAt).toBe(first.offerExpiresAt);
    expect(returnedToVesperfall.expeditions.map((expedition) => expedition.id)).toEqual(
      first.expeditions.map((expedition) => expedition.id),
    );
    await expect(scheduleActivity({
      activityType: "EXPEDITION",
      activityId: mirewatchActivities.expeditions[0].id,
    })).rejects.toMatchObject({ code: "LOCATION_NOT_CURRENT" });

    await prisma.expeditionOffer.update({
      where: { id: storedOffer.id },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    await expect(scheduleActivity({
      activityType: "EXPEDITION",
      activityId: first.expeditions[0].id,
    })).rejects.toMatchObject({ code: "EXPEDITION_OFFER_EXPIRED" });
    const renewed = await getAvailableActivities();
    const renewedOffer = await prisma.expeditionOffer.findUniqueOrThrow({ where: { id: storedOffer.id } });
    expect(renewed.expeditions.length).toBeGreaterThanOrEqual(3);
    expect(renewed.expeditions.length).toBeLessThanOrEqual(4);
    expect(new Date(renewed.offerExpiresAt!).getTime()).toBeGreaterThan(Date.now());
    expect(renewedOffer.createdAt.getTime()).toBeGreaterThan(storedOffer.createdAt.getTime());
    expect(mirewatchOffer.expiresAt.getTime() - mirewatchOffer.createdAt.getTime()).toBe(6 * 60 * 60 * 1000);
  });

  it("uses canonical location data and authorizes travel, stored unlocks and recommended-level exceptions", async () => {
    await verifyCanonicalLocations();
  });

  it("persists eight-slot merchant stock, replaces purchased offers and applies per-merchant reroll costs", async () => {
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "Merchant" ("id","slug","name","description","category","locationId","itemPool","rarityWeights","rarityCaps","isActive")
      VALUES ('test-vesperfall-blacksmith','test-vesperfall-blacksmith','Test Blacksmith','Test merchant','BLACKSMITH','vesperfall',
        CAST(${JSON.stringify(["iron-sword","iron-helm"])} AS JSONB), CAST(${JSON.stringify({ COMMON: 0.70, UNCOMMON: 0.20, RARE: 0.08, EPIC: 0.019, LEGENDARY: 0.001 })} AS JSONB),
        CAST(${JSON.stringify({ EPIC: 1, LEGENDARY: 0 })} AS JSONB), true)
      ON CONFLICT ("slug") DO UPDATE SET "locationId" = EXCLUDED."locationId", "itemPool" = EXCLUDED."itemPool"
    `);
    await prisma.character.update({
      where: { id: characterId },
      data: { level: 1, goldMinor: 5000, ashSeals: BigInt(3), currentLocationSlug: "vesperfall" },
    });

    const first = await getMerchants();
    const merchant = first.find((item) => item.id === "test-vesperfall-blacksmith");
    expect(merchant?.offers).toHaveLength(8);
    expect(merchant?.category).toBe("BLACKSMITH");
    const firstOffer = merchant!.offers[0];
    const second = await getMerchants();
    expect(second.find((item) => item.id === merchant!.id)?.offers).toEqual(merchant!.offers);

    const purchaseOperationId = `merchant-purchase-${Date.now()}`;
    await purchaseMerchantOffer({
      merchantId: merchant!.id,
      offerId: firstOffer.id,
      operationId: purchaseOperationId,
    });
    const goldAfterPurchase = (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).goldMinor;
    await expect(purchaseMerchantOffer({
      merchantId: merchant!.id,
      offerId: firstOffer.id,
      operationId: purchaseOperationId,
    })).resolves.toBeDefined();
    expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).goldMinor).toBe(goldAfterPurchase);
    expect(await prisma.shopTransaction.count({ where: { operationKey: purchaseOperationId } })).toBe(1);

    const afterPurchase = await getMerchants();
    const purchasedMerchant = afterPurchase.find((item) => item.id === merchant!.id)!;
    expect(purchasedMerchant.offers).toHaveLength(8);
    expect(purchasedMerchant.offers.find((offer) => offer.slot === firstOffer.slot)?.id)
      .not.toBe(firstOffer.id);

    const rerollOneOperationId = `merchant-reroll-one-${Date.now()}`;
    await rerollMerchantStock({
      merchantId: merchant!.id,
      operationId: rerollOneOperationId,
    });
    expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).ashSeals).toBe(BigInt(2));
    await expect(rerollMerchantStock({
      merchantId: merchant!.id,
      operationId: rerollOneOperationId,
    })).resolves.toBeDefined();
    expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).ashSeals).toBe(BigInt(2));
    expect(await prisma.shopTransaction.count({ where: { operationKey: rerollOneOperationId } })).toBe(1);
    await expect(rerollMerchantStock({
      merchantId: `${merchant!.id}-different`,
      operationId: rerollOneOperationId,
    })).rejects.toMatchObject({ code: "OPERATION_CONFLICT" });
    await expect(purchaseMerchantOffer({
      merchantId: merchant!.id,
      offerId: firstOffer.id,
      operationId: rerollOneOperationId,
    })).rejects.toMatchObject({ code: "OPERATION_CONFLICT" });
    await rerollMerchantStock({
      merchantId: merchant!.id,
      operationId: `merchant-reroll-two-${Date.now()}`,
    });
    expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).ashSeals).toBe(BigInt(0));
    await expect(rerollMerchantStock({
      merchantId: merchant!.id,
      operationId: `merchant-reroll-three-${Date.now()}`,
    })).rejects.toMatchObject({ code: "INSUFFICIENT_ASH_SEALS" });
  });

  it("protects concurrent merchant purchase and manual elixir cooldown use", async () => {
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO "Merchant" ("id","slug","name","description","category","locationId","itemPool","rarityWeights","rarityCaps","isActive")
      VALUES ('test-concurrent-blacksmith','test-concurrent-blacksmith','Concurrent Blacksmith','Test merchant','BLACKSMITH','vesperfall',
        CAST(${JSON.stringify(["iron-sword"])} AS JSONB), CAST(${JSON.stringify({ COMMON: 1, UNCOMMON: 0, RARE: 0, EPIC: 0, LEGENDARY: 0 })} AS JSONB),
        CAST(${JSON.stringify({ EPIC: 0, LEGENDARY: 0 })} AS JSONB), true)
      ON CONFLICT ("slug") DO UPDATE SET "locationId" = EXCLUDED."locationId"
    `);
    await prisma.character.update({
      where: { id: characterId },
      data: { level: 1, goldMinor: 5000, currentLocationSlug: "vesperfall" },
    });
    const merchant = (await getMerchants()).find((item) => item.id === "test-concurrent-blacksmith")!;
    const offer = merchant.offers[0];
    const operationId = `concurrent-purchase-${Date.now()}`;
    const attempts = await Promise.allSettled([
      purchaseMerchantOffer({ merchantId: merchant.id, offerId: offer.id, operationId }),
      purchaseMerchantOffer({ merchantId: merchant.id, offerId: offer.id, operationId }),
    ]);
    expect(attempts.filter((result) => result.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    expect(attempts.filter((result) => result.status === "rejected").length).toBeLessThanOrEqual(1);
    expect(await prisma.shopTransaction.count({ where: { operationKey: operationId } })).toBe(1);

    await purchasePersistedItem(characterId, "health-potion", `cooldown-potion-${Date.now()}`);
    await purchasePersistedItem(characterId, "health-potion", `cooldown-potion-two-${Date.now()}`);
    await prisma.character.update({
      where: { id: characterId },
      data: { currentHp: 100 },
    });
    const potion = await prisma.inventoryEntry.findFirstOrThrow({
      where: { inventory: { characterId }, item: { templateId: "health-potion" } },
    });
    await useItem({ itemInstanceId: potion.itemInstanceId });
    expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).currentHp).toBe(125);
    await expect(useItem({ itemInstanceId: potion.itemInstanceId })).rejects.toMatchObject({
      code: "ELIXIR_COOLDOWN",
    });
    expect((await prisma.characterElixirCooldown.findUnique({
      where: { characterId_elixirType: { characterId, elixirType: "Potion" } },
    }))?.cooldownUntil.getTime()).toBeGreaterThan(Date.now());
    await prisma.characterElixirCooldown.update({
      where: { characterId_elixirType: { characterId, elixirType: "Potion" } },
      data: { cooldownUntil: new Date(Date.now() - 1_000) },
    });
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE
      `);
      await expect(useItem({ itemInstanceId: potion.itemInstanceId })).rejects.toMatchObject({
        code: "COMBAT_ACTIVE",
      });
    });
  });

  it("requires q6 and level 10 for P1, completes it through events and unlocks the Pit of Oaths", async () => {
    const p1 = await prisma.questTemplate.findUniqueOrThrow({ where: { slug: "p1" } });
    const q6 = await prisma.questTemplate.findUniqueOrThrow({ where: { slug: "mirewatch-q6" } });
    const travelQuest = await prisma.questTemplate.findUniqueOrThrow({ where: { slug: "travel-mirewatch" } });
    await prisma.character.update({
      where: { id: characterId },
      data: { level: 10, currentLocationSlug: "mirewatch" },
    });
    await prisma.questProgress.create({
      data: {
        characterId,
        questId: travelQuest.id,
        status: "COMPLETED",
        progress: { "0": 1 },
        completedAt: new Date(),
      },
    });
    await prisma.questProgress.create({
      data: {
        characterId,
        questId: q6.id,
        status: "COMPLETED",
        progress: { "0": 1 },
        completedAt: new Date(),
      },
    });

    const journal = await getQuestJournal(characterId, 10);
    expect(journal.find((quest) => quest.slug === "p1")).toMatchObject({
      state: "AVAILABLE",
      requiredLevel: 10,
      prerequisiteIds: ["mirewatch-q6"],
    });
    await acceptQuestActivity({ questId: "p1" });
    await recordQuestEvent(prisma, {
      characterId,
      sourceKey: "phase2-p1-corrupted-wolf",
      eventType: "enemy.defeated",
      targetId: "corrupted-wolf",
    });
    expect(await prisma.questProgress.findUniqueOrThrow({
      where: { characterId_questId: { characterId, questId: p1.id } },
    })).toMatchObject({ status: "COMPLETED" });
    expect((await getLocationAccess(prisma, characterId, 10, "pit-of-oaths")).unlocked).toBe(true);
    expect(await prisma.characterLocationUnlock.findUnique({
      where: {
        characterId_locationId: {
          characterId,
          locationId: (await prisma.location.findUniqueOrThrow({ where: { slug: "pit-of-oaths" } })).id,
        },
      },
    })).toBeTruthy();
  });

  it("keeps Mirewatch q6 and P1 quest Ash Seal rewards correctly classified and idempotent", async () => {
    const travelQuest = await prisma.questTemplate.findUniqueOrThrow({ where: { slug: "travel-mirewatch" } });
    const q6 = await prisma.questTemplate.findUniqueOrThrow({ where: { slug: "mirewatch-q6" } });
    const p1 = await prisma.questTemplate.findUniqueOrThrow({ where: { slug: "p1" } });
    await prisma.character.update({
      where: { id: characterId },
      data: { level: 10, currentLocationSlug: "mirewatch" },
    });
    await prisma.questProgress.create({
      data: {
        characterId,
        questId: travelQuest.id,
        status: "COMPLETED",
        progress: { "0": 1 },
        completedAt: new Date(),
      },
    });

    expect(q6.isFinalLocationQuest).toBe(true);
    expect(q6.ashRewardMin).toBe(5);
    expect(q6.ashRewardMax).toBe(10);
    expect(p1.isFinalLocationQuest).toBe(false);
    expect(p1.ashRewardMin).toBe(1);
    expect(p1.ashRewardMax).toBe(1);

    await acceptQuestActivity({ questId: "mirewatch-q6" });
    await recordQuestEvent(prisma, {
      characterId,
      sourceKey: "phase3-q6-lord-of-haze",
      eventType: "enemy.defeated",
      targetId: "lord-of-haze",
    });
    const q6Storage = await prisma.activityRewardStorage.findUniqueOrThrow({
      where: { characterId_activityId: { characterId, activityId: `quest:${q6.id}` } },
    });
    const q6AshRewards = await prisma.activityReward.findMany({
      where: { storageId: q6Storage.id, rewardType: "ASH_SEALS" },
    });
    expect(q6AshRewards).toHaveLength(1);
    expect(q6AshRewards[0].ashSeals >= BigInt(5) && q6AshRewards[0].ashSeals <= BigInt(10)).toBe(true);

    const q6Claim = await claimQuestActivity({ questId: "mirewatch-q6" });
    expect(q6AshRewards[0].ashSeals).toBe(BigInt(q6Claim.ashSeals));
    const q6Repeated = await Promise.allSettled([claimQuestActivity({ questId: "mirewatch-q6" })]);
    expect(q6Repeated[0].status).toBe("rejected");
    expect(await prisma.ashSealTransaction.count({
      where: { characterId, idempotencyKey: `activity-reward-ash:quest:${q6.id}` },
    })).toBe(1);

    await acceptQuestActivity({ questId: "p1" });
    await recordQuestEvent(prisma, {
      characterId,
      sourceKey: "phase3-p1-corrupted-wolf",
      eventType: "enemy.defeated",
      targetId: "corrupted-wolf",
    });
    const p1Storage = await prisma.activityRewardStorage.findUniqueOrThrow({
      where: { characterId_activityId: { characterId, activityId: `quest:${p1.id}` } },
    });
    const p1AshRewards = await prisma.activityReward.findMany({
      where: { storageId: p1Storage.id, rewardType: "ASH_SEALS" },
    });
    expect(p1AshRewards).toHaveLength(1);
    expect(p1AshRewards[0].ashSeals).toBe(BigInt(1));

    const p1Claim = await claimQuestActivity({ questId: "p1" });
    expect(p1Claim.ashSeals).toBe("1");
    const p1Repeated = await Promise.allSettled([claimQuestActivity({ questId: "p1" })]);
    expect(p1Repeated[0].status).toBe("rejected");
    expect(await prisma.ashSealTransaction.count({
      where: { characterId, idempotencyKey: `activity-reward-ash:quest:${p1.id}` },
    })).toBe(1);
  });

  it("applies the selected difficulty to persisted enemy stats, rewards and item-drop limits", async () => {
    const available = await getAvailableActivities();
    const lootRoute = available.expeditions.find((expedition) => expedition.id === lootProfileExpeditionId);
    expect(lootRoute?.difficultyOptions.map((option) => option.estimatedXp)).toEqual([16, 20, 25, 30]);
    expect(lootRoute?.difficultyOptions.map((option) => option.lootChanceMultiplier)).toEqual([0.75, 1, 1.25, 1.5]);

    const offerBeforeHardRun = await prisma.expeditionOffer.findUniqueOrThrow({
      where: { characterId_locationId: { characterId, locationId: "vesperfall" } },
    });
    await scheduleActivity({
      activityType: "EXPEDITION",
      activityId: lootProfileExpeditionId,
      difficulty: "HARD",
      enemyTemplateId: "lord-of-haze",
      encounterLevel: 100,
      seed: "client-controlled-seed",
    });
    const hardEntry = (await getQueue()).find((entry) => entry.status === "ACTIVE");
    const hardInstance = await prisma.expeditionInstance.findUniqueOrThrow({
      where: { id: hardEntry!.resultId! },
    });
    const hardEnemy = (hardInstance.enemySnapshots as Array<{
      templateId: string;
      encounterLevel: number;
      stats: { maxHp: number };
    }>)[0];
    expect(hardInstance.difficulty).toBe("HARD");
    expect(hardInstance.seed).not.toBe("client-controlled-seed");
    expect(hardEnemy).toMatchObject({ templateId: "ashen-rat", encounterLevel: 2, stats: { maxHp: 6 } });
    expect(hardEnemy.templateId).not.toBe(forbiddenBossEnemyId);
    await scheduleActivity({ activityType: "EXPEDITION", activityId: multiEncounterExpeditionId });
    const queuedEntry = (await getQueue()).find((entry) => entry.status === "QUEUED");
    expect(queuedEntry).toBeTruthy();
    const whileRunActive = await getAvailableActivities();
    expect(whileRunActive.offerExpiresAt).toBe(offerBeforeHardRun.expiresAt.toISOString());
    await cancelQueuedActivity({ entryId: queuedEntry!.id });
    await resolveDueActivities(hardInstance.nextEncounterAt!);
    const hardReport = await getActivityReport(hardInstance.id);
    expect(hardReport.xpEarned).toBe(25);
    expect(hardReport.goldEarned).toBe(10);
    const offerAfterHardRun = await prisma.expeditionOffer.findUniqueOrThrow({
      where: { characterId_locationId: { characterId, locationId: "vesperfall" } },
    });
    expect(offerAfterHardRun.createdAt.getTime()).toBeGreaterThan(offerBeforeHardRun.createdAt.getTime());
    expect(await prisma.activityReward.count({
      where: { activityId: hardInstance.id, rewardType: "ITEM" },
    })).toBe(2);
    const hardEncounterIds = await prisma.expeditionEncounter.findMany({
      where: { expeditionId: hardInstance.id },
      select: { id: true },
    });
    expect(await prisma.combatRecord.count({
      where: { encounterId: { in: hardEncounterIds.map((encounter) => encounter.id) } },
    })).toBe(1);

    const now = new Date();
    await prisma.expeditionOffer.update({
      where: { characterId_locationId: { characterId, locationId: "vesperfall" } },
      data: {
        templateIds: ["short-route", failedEncounterExpeditionId, multiEncounterExpeditionId, lootProfileExpeditionId],
        createdAt: now,
        expiresAt: new Date(now.getTime() + 6 * 60 * 60 * 1000),
      },
    });
    await scheduleActivity({ activityType: "EXPEDITION", activityId: lootProfileExpeditionId, difficulty: "NORMAL" });
    const normalEntry = (await getQueue()).find((entry) => entry.status === "ACTIVE");
    const normalInstance = await prisma.expeditionInstance.findUniqueOrThrow({
      where: { id: normalEntry!.resultId! },
    });
    const normalEnemy = (normalInstance.enemySnapshots as Array<{
      templateId: string;
      encounterLevel: number;
      stats: { maxHp: number };
    }>)[0];
    expect(normalEnemy).toMatchObject({ templateId: "ashen-rat", encounterLevel: 1, stats: { maxHp: 5 } });
    await resolveDueActivities(normalInstance.nextEncounterAt!);
    expect(await prisma.activityReward.count({
      where: { activityId: normalInstance.id, rewardType: "ITEM" },
    })).toBe(1);
    // Execution persists rewards as pending; character is credited only on claim.
    const beforeClaim = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    expect(beforeClaim.xp).toBe(0);
    expect(beforeClaim.goldMinor).toBe(500);
    const pending = await prisma.activityReward.findMany({
      where: { activityId: normalInstance.id, claimed: false },
    });
    expect(pending.reduce((sum, row) => sum + row.xp, 0)).toBe(20);
    expect(pending.reduce((sum, row) => sum + row.gold, 0)).toBe(8);
    const claim = await claimStoredActivityRewards(normalInstance.id);
    expect(claim).toMatchObject({ xp: 20, gold: 8 });
    const hardClaim = await claimStoredActivityRewards(hardInstance.id);
    expect(hardClaim).toMatchObject({ xp: 25, gold: 10 });
    const character = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    expect(character.xp).toBe(45);
    expect(character.goldMinor).toBe(518);
  });

  it("resolves overdue encounters in order and starts each following timer after resolution", async () => {
    await getAvailableActivities();
    await scheduleActivity({
      activityType: "EXPEDITION",
      activityId: multiEncounterExpeditionId,
    });
    const activeEntry = (await getQueue()).find((entry) => entry.status === "ACTIVE");
    expect(activeEntry?.resultId).toBeTruthy();
    const instanceId = activeEntry!.resultId!;
    const instance = await prisma.expeditionInstance.findUniqueOrThrow({
      where: { id: instanceId },
      include: { encounters: { orderBy: { index: "asc" } } },
    });
    expect(instance.encounters.map((encounter) => encounter.durationSeconds)).toEqual([60, 60, 60]);
    expect(instance.encounters[1].scheduledAt.getTime() - instance.encounters[0].scheduledAt.getTime()).toBe(60_000);

    const recoveryTime = new Date();
    const past = new Date(recoveryTime.getTime() - 60_000);
    await prisma.expeditionInstance.update({
      where: { id: instanceId },
      data: { nextEncounterAt: past },
    });
    await prisma.expeditionEncounter.update({
      where: { expeditionId_index: { expeditionId: instanceId, index: 0 } },
      data: { scheduledAt: past },
    });

    await Promise.all([
      resolveScheduledActivities(recoveryTime),
      resolveScheduledActivities(recoveryTime),
      resolveDueActivities(recoveryTime),
    ]);
    const afterFirst = await prisma.expeditionInstance.findUniqueOrThrow({
      where: { id: instanceId },
      include: { encounters: { orderBy: { index: "asc" } } },
    });
    expect(afterFirst.status).toBe("ACTIVE");
    expect(afterFirst.currentEncounterIndex).toBe(1);
    expect(afterFirst.encounters[0].status).toBe("VICTORY");
    expect(afterFirst.encounters[1].scheduledAt.getTime() - afterFirst.encounters[0].resolvedAt!.getTime()).toBe(60_000);
    expect(afterFirst.encounters[1].status).toBe("PENDING");
    expect(await prisma.combatRecord.count({ where: { encounterId: { in: instance.encounters.map((entry) => entry.id) } } })).toBe(1);
    expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).xp).toBe(0);
    const firstPending = await prisma.activityReward.findMany({
      where: { activityId: instanceId, claimed: false, rewardType: "XP" },
    });
    expect(firstPending.reduce((sum, row) => sum + row.xp, 0)).toBe(20);

    for (let index = 1; index < instance.encounters.length; index += 1) {
      const current = await prisma.expeditionInstance.findUniqueOrThrow({ where: { id: instanceId } });
      await resolveScheduledActivities(current.nextEncounterAt!);
    }
    const completed = await prisma.expeditionInstance.findUniqueOrThrow({
      where: { id: instanceId },
      include: { encounters: { orderBy: { index: "asc" } } },
    });
    expect(completed.status).toBe("COMPLETED");
    expect(completed.encounters.every((encounter) => encounter.resolvedAt !== null)).toBe(true);
    const finalEncounter = completed.encounters[completed.encounters.length - 1];
    const finalCombat = await prisma.combatRecord.findFirstOrThrow({ where: { encounterId: finalEncounter.id } });
    const finalStates = finalCombat.finalStates as Array<{ remainingHp: number }>;
    expect(completed.currentHp).toBe(Math.trunc(finalStates[0].remainingHp));
    expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).currentHp)
      .toBe((instance.playerSnapshot as { maximumHp: number }).maximumHp);
    expect(await prisma.combatRecord.count({ where: { encounterId: { in: instance.encounters.map((entry) => entry.id) } } })).toBe(3);
    const report = await getActivityReport(instanceId);
    expect(report.combatResults).toHaveLength(3);
    expect(new Set(report.combatResults.map((combat) => combat.combatId)).size).toBe(3);
    for (const combat of report.combatResults) {
      const record = await prisma.combatRecord.findUniqueOrThrow({ where: { id: combat.combatId } });
      expect(record.snapshots).toEqual(combat.initialCombatantSnapshots);
      expect(record.combatLog).toEqual(combat.combatLog);
      const reopened = await getCombatReport(combat.combatId);
      expect(reopened.initialCombatantSnapshots).toEqual(combat.initialCombatantSnapshots);
      expect(reopened.combatLog).toEqual(combat.combatLog);
    }
    expect(report.xpEarned).toBe(85);
    expect(report.goldEarned).toBe(36);
    expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).xp).toBe(0);
    const claim = await claimStoredActivityRewards(instanceId);
    expect(claim).toMatchObject({ xp: 85, gold: 36 });
    const character = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    expect(character.xp).toBe(85);
    expect(character.goldMinor).toBe(536);
  });

  it("resolves activities through the authenticated scheduler endpoint without duplicating rewards", async () => {
    vi.stubEnv("CRON_SECRET", "integration-test-secret");
    try {
      await getAvailableActivities();
      await scheduleActivity({ activityType: "EXPEDITION", activityId: "short-route" });
      const activeEntry = (await getQueue()).find((entry) => entry.status === "ACTIVE");
      const instanceId = activeEntry!.resultId!;
      const past = new Date(Date.now() - 10_000);
      await prisma.expeditionInstance.update({ where: { id: instanceId }, data: { nextEncounterAt: past } });
      await prisma.expeditionEncounter.updateMany({
        where: { expeditionId: instanceId },
        data: { scheduledAt: past },
      });

      const request = () => resolveActivities(new Request("http://localhost/api/internal/activities/resolve", {
        headers: { authorization: "Bearer integration-test-secret" },
      }));
      const firstResponse = await request();
      expect(firstResponse.status).toBe(200);
      expect(await firstResponse.json()).toMatchObject({ resolvedEncounters: 1 });
      const xpAfterResolution = (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).xp;

      const repeatedResponse = await request();
      expect(repeatedResponse.status).toBe(200);
      expect(await repeatedResponse.json()).toMatchObject({ resolvedEncounters: 0 });
      expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).xp).toBe(xpAfterResolution);
      expect(await prisma.combatRecord.count({ where: { id: `activity-combat-${instanceId}-0` } })).toBe(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("moves encounter items to temporary storage when inventory is full", async () => {
    await prisma.inventory.update({ where: { characterId }, data: { capacity: 1 } });
    await purchasePersistedItem(characterId, "iron-sword", `full-inventory-${characterId}`);
    await getAvailableActivities();
    await scheduleActivity({ activityType: "EXPEDITION", activityId: "short-route" });
    const activeEntry = (await getQueue()).find((entry) => entry.status === "ACTIVE");
    const instanceId = activeEntry!.resultId!;
    const past = new Date(Date.now() - 10_000);
    await prisma.expeditionInstance.update({ where: { id: instanceId }, data: { nextEncounterAt: past } });
    await prisma.expeditionEncounter.updateMany({ where: { expeditionId: instanceId }, data: { scheduledAt: past } });
    await resolveDueActivities();

    const storage = await prisma.activityRewardStorage.findUniqueOrThrow({
      where: { characterId_activityId: { characterId, activityId: instanceId } },
    });
    expect(storage.claimed).toBe(false);
    expect(await prisma.activityReward.count({ where: { storageId: storage.id, claimed: false, rewardType: "ITEM" } })).toBe(1);
    const claim = await claimStoredActivityRewards(instanceId);
    expect(claim.items).toHaveLength(0);
    const temporary = await prisma.temporaryStorageItem.findFirstOrThrow({
      where: { characterId },
    });
    expect(temporary.expiresAt.getTime() - temporary.depositedAt.getTime()).toBe(48 * 60 * 60 * 1000);
    expect(await prisma.notification.count({
      where: {
        characterId,
        itemInstanceId: temporary.itemInstanceId,
        type: { in: ["TEMP_STORAGE_DEPOSIT", "TEMP_STORAGE_EXPIRY_WARNING"] },
      },
    })).toBe(2);

    const inventoryEntry = await prisma.inventoryEntry.findFirstOrThrow({
      where: { inventory: { characterId } },
    });
    await prisma.inventoryEntry.delete({ where: { id: inventoryEntry.id } });
    await claimTemporaryStorageItem(characterId, temporary.itemInstanceId);
    expect(await prisma.inventoryEntry.count({ where: { inventory: { characterId } } })).toBe(1);
    expect((await prisma.activityRewardStorage.findUniqueOrThrow({ where: { id: storage.id } })).claimed).toBe(true);
  });

  it("preserves rewards from victories before a later expedition defeat", async () => {
    const now = new Date();
    await prisma.expeditionOffer.update({
      where: { characterId_locationId: { characterId, locationId: "vesperfall" } },
      data: {
        templateIds: ["short-route", failedEncounterExpeditionId, multiEncounterExpeditionId, partialFailureExpeditionId],
        createdAt: now,
        expiresAt: new Date(now.getTime() + 6 * 60 * 60 * 1000),
      },
    });
    await scheduleActivity({
      activityType: "EXPEDITION",
      activityId: partialFailureExpeditionId,
      difficulty: "NORMAL",
    });
    const activeEntry = (await getQueue()).find((entry) => entry.status === "ACTIVE");
    const instance = await prisma.expeditionInstance.findUniqueOrThrow({
      where: { id: activeEntry!.resultId! },
      include: { encounters: { orderBy: { index: "asc" } } },
    });
    const victoriousEnemy = await generateEnemyForEncounter("ashen-rat", 1, 1);
    const defeatedEnemy = await generateEnemyForEncounter(failedEncounterEnemyId, 1, 1);
    const victoriousEnemyJson = JSON.parse(JSON.stringify(victoriousEnemy)) as Prisma.InputJsonValue;
    const defeatedEnemyJson = JSON.parse(JSON.stringify(defeatedEnemy)) as Prisma.InputJsonValue;
    const configuration = instance.configurationSnapshot as Record<string, unknown>;
    await prisma.expeditionInstance.update({
      where: { id: instance.id },
      data: {
        enemySnapshots: [victoriousEnemyJson, defeatedEnemyJson],
        configurationSnapshot: {
          ...configuration,
          rankPlan: ["NORMAL", "ELITE"],
        } as Prisma.InputJsonValue,
      },
    });
    await prisma.expeditionEncounter.update({
      where: { expeditionId_index: { expeditionId: instance.id, index: 0 } },
      data: { enemySnapshot: victoriousEnemyJson },
    });
    await prisma.expeditionEncounter.update({
      where: { expeditionId_index: { expeditionId: instance.id, index: 1 } },
      data: { enemySnapshot: defeatedEnemyJson },
    });

    await resolveScheduledActivities(instance.nextEncounterAt!);
    const afterVictory = await prisma.expeditionInstance.findUniqueOrThrow({
      where: { id: instance.id },
    });
    expect(afterVictory.status).toBe("ACTIVE");
    expect(afterVictory.currentEncounterIndex).toBe(1);
    expect(await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).toMatchObject({
      xp: 0,
      goldMinor: 500,
    });
    const pendingAfterVictory = await prisma.activityReward.findMany({
      where: { activityId: instance.id, claimed: false },
    });
    expect(pendingAfterVictory.reduce((sum, row) => sum + row.xp, 0)).toBe(20);
    expect(pendingAfterVictory.reduce((sum, row) => sum + row.gold, 0)).toBe(8);

    await resolveScheduledActivities(afterVictory.nextEncounterAt!);
    const failed = await prisma.expeditionInstance.findUniqueOrThrow({
      where: { id: instance.id },
    });
    expect(failed.status).toBe("FAILED");
    const defeatCombat = await prisma.combatRecord.findFirstOrThrow({
      where: { encounterId: (await prisma.expeditionEncounter.findFirstOrThrow({
        where: { expeditionId: instance.id, index: 1 },
      })).id },
    });
    const defeatFinalStates = defeatCombat.finalStates as Array<{ remainingHp: number }>;
    expect(failed.currentHp).toBe(Math.trunc(defeatFinalStates[0].remainingHp));
    expect(failed.currentHp).not.toBe((instance.playerSnapshot as { maximumHp: number }).maximumHp);
    expect(await prisma.activityReward.count({
      where: { activityId: instance.id, rewardType: "ITEM" },
    })).toBe(1);
    const report = await getActivityReport(instance.id);
    expect(report.xpEarned).toBe(120);
    expect(report.goldEarned).toBe(8);
    // Defeat does not grant rewards until the player claims the legitimate prior victory rewards.
    expect(await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).toMatchObject({
      xp: 0,
      goldMinor: 500,
    });
    const claim = await claimStoredActivityRewards(instance.id);
    expect(claim).toMatchObject({ xp: 120, gold: 8 });
    const finalCharacter = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    expect(finalCharacter.goldMinor).toBe(508);
    const xpGrantedEvents = await prisma.characterEvent.findMany({
      where: { characterId, type: "XP_GRANTED" },
      select: { payload: true },
    });
    const creditedXp = xpGrantedEvents.reduce((sum, event) => {
      const payload = event.payload as { xpReward?: number };
      return sum + (payload.xpReward ?? 0);
    }, 0);
    expect(creditedXp).toBe(120);
  });

  it("enforces quest prerequisites, completes full quest-expedition-combat-reward cycle, and prevents duplicate claims", async () => {
    // 1. Check initial quest availability: first-foray AVAILABLE, wolf-hunter LOCKED
    const initialAvailable = await getAvailableActivities();
    const offerBeforeCompletion = await prisma.expeditionOffer.findUniqueOrThrow({
      where: { characterId_locationId: { characterId, locationId: "vesperfall" } },
    });
    const firstForay = initialAvailable.quests.find((q) => q.slug === "first-foray");
    const wolfHunter = initialAvailable.quests.find((q) => q.slug === "wolf-hunter");
    expect(firstForay?.state).toBe("AVAILABLE");
    expect(wolfHunter?.state).toBe("LOCKED");

    // Cannot accept locked prerequisite quest
    await expect(acceptQuestActivity({ questId: "wolf-hunter" })).rejects.toMatchObject({
      code: "QUEST_LOCKED",
    });

    // 2. Equip a real persisted iron-sword before starting expedition
    await purchasePersistedItem(characterId, "iron-sword", `eq-sword-${characterId}-${Date.now()}`);
    const invBefore = await prisma.inventoryEntry.findFirstOrThrow({
      where: { inventory: { characterId } },
    });
    await equipPersistedItem(characterId, invBefore.itemInstanceId, "WEAPON");

    // 3. Accept first-foray
    const questsAfterAccept = await acceptQuestActivity({ questId: "first-foray" });
    expect(questsAfterAccept.find((q) => q.slug === "first-foray")?.state).toBe("ACTIVE");

    // Idempotent accept does not duplicate
    await acceptQuestActivity({ questId: "first-foray" });
    const progressCount = await prisma.questProgress.count({ where: { characterId } });
    expect(progressCount).toBe(1);

    // 4. Start expedition short-route and enforce expedition limit (max 2)
    await scheduleActivity({
      activityType: "EXPEDITION",
      activityId: "short-route",
      enemyTemplateId: failedEncounterEnemyId,
      encounterLevel: 100,
      seed: "client-selected-seed",
    });
    await scheduleActivity({ activityType: "EXPEDITION", activityId: "short-route" });
    await expect(
      scheduleActivity({ activityType: "EXPEDITION", activityId: "short-route" }),
    ).rejects.toMatchObject({ code: "ACTIVITY_QUEUE_LIMIT" });

    // 5. Verify persistence across new request and time-based resolution
    const queueBefore = await getQueue();
    const activeEntry = queueBefore.find((e) =>
      e.status === "ACTIVE" && e.activityType === "EXPEDITION",
    );
    expect(activeEntry).toBeDefined();
    expect(activeEntry?.resultId).toBeTruthy();

    // Verify playerSnapshot in DB captured the equipped Iron Sword
    const instance = await prisma.expeditionInstance.findUniqueOrThrow({
      where: { id: activeEntry!.resultId! },
    });
    expect(instance.seed).not.toBe("client-selected-seed");
    expect((instance.enemySnapshots as Array<{ templateId: string; encounterLevel: number }>)).toEqual([
      expect.objectContaining({ templateId: "ashen-rat", encounterLevel: 1 }),
    ]);
    expect((instance.playerSnapshot as { weapon?: { templateId?: string } }).weapon?.templateId).toBe("iron-sword");

    // Fast-forward server timestamps in DB to simulate elapsed time
    const past = new Date(Date.now() - 10_000);
    await prisma.expeditionInstance.update({
      where: { id: instance.id },
      data: { nextEncounterAt: past },
    });
    await prisma.expeditionEncounter.updateMany({
      where: { expeditionId: instance.id },
      data: { scheduledAt: past },
    });

    const resolutionAttempts = await Promise.allSettled([
      resolveDueActivities(),
      resolveDueActivities(),
    ]);
    expect(resolutionAttempts.some((result) => result.status === "fulfilled")).toBe(true);
    for (const attempt of resolutionAttempts) {
      if (attempt.status === "rejected") {
        expect(attempt.reason).toMatchObject({ code: "CONFLICT", status: 409 });
      }
    }

    const queueAfterResolve = await getQueue();
    const completedEntry = queueAfterResolve.find((e) => e.resultId === instance.id);
    expect(completedEntry?.status).toBe("COMPLETED");
    expect(queueAfterResolve.some((entry) =>
      entry.activityId === "short-route" && entry.status === "ACTIVE" && entry.resultId !== instance.id,
    )).toBe(true);
    expect(completedEntry?.rewardClaimed).toBe(false);
    expect(completedEntry).toMatchObject({ pendingXp: 45, pendingGold: 20, pendingItemCount: 1 });
    const combatId = `activity-combat-${instance.id}-0`;
    expect(await prisma.combatRecord.count({ where: { id: combatId } })).toBe(1);

    // Verify report is persisted
    const report = await getActivityReport(instance.id);
    expect(report.status).toBe("COMPLETED");
    expect(report.combatResults).toHaveLength(1);
    expect(report.xpEarned).toBe(45); // 20 enemy + 25 completion bonus
    expect(report.goldEarned).toBe(20); // 8 enemy + 12 completion bonus

    expect((await getCombatResult(combatId)).combatId).toBe(combatId);
    const refreshedOffer = await prisma.expeditionOffer.findUniqueOrThrow({
      where: { characterId_locationId: { characterId, locationId: "vesperfall" } },
    });
    expect(refreshedOffer.createdAt.getTime()).toBeGreaterThan(offerBeforeCompletion.createdAt.getTime());
    const otherUser = await prisma.user.create({
      data: {
        email: `activity-other-${Date.now()}@test.invalid`,
        passwordHash: "test",
        name: "Other Activity Tester",
      },
    });
    await prisma.character.create({
      data: {
        userId: otherUser.id,
        name: `OtherActHero-${Date.now()}`,
        race: "MORVATH",
        level: 1,
        xp: 0,
        goldMinor: 0,
        strength: 10,
        agility: 10,
        intelligence: 10,
        endurance: 10,
        luck: 10,
      },
    });
    const previousUserId = authState.userId;
    try {
      authState.userId = otherUser.id;
      await expect(getCombatResult(combatId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    } finally {
      authState.userId = previousUserId;
      await prisma.user.delete({ where: { id: otherUser.id } });
    }

    // Execution does not credit XP, gold or items before the rewards are claimed.
    const immediateCharacter = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    expect(immediateCharacter.xp).toBe(0);
    expect(immediateCharacter.goldMinor).toBe(380);
    expect(await prisma.activityRewardStorage.findUnique({
      where: { characterId_activityId: { characterId, activityId: instance.id } },
    })).toMatchObject({ claimed: false });

    // Quest objective updated automatically & quest is COMPLETED
    const availableAfterExp = await getAvailableActivities();
    const completedQuest = availableAfterExp.quests.find((q) => q.slug === "first-foray");
    expect(completedQuest?.state).toBe("COMPLETED");
    expect(completedQuest?.objectives[0]?.progress).toBe(1);

    // Prerequisite quest wolf-hunter is now unlocked!
    expect(availableAfterExp.quests.find((q) => q.slug === "wolf-hunter")?.state).toBe("AVAILABLE");

    // Concurrent expedition and quest reward claims: exactly one of each succeeds.
    const expeditionClaimResults = await Promise.allSettled([
      claimStoredActivityRewards(instance.id),
      claimStoredActivityRewards(instance.id),
    ]);
    expect(expeditionClaimResults.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(expeditionClaimResults.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(expeditionClaimResults.find((r) => r.status === "fulfilled")?.status === "fulfilled"
      && (expeditionClaimResults.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ xp: number; gold: number }>).value)
      .toMatchObject({ xp: 45, gold: 20 });

    const questClaimResults = await Promise.allSettled([
      claimQuestActivity({ questId: "first-foray" }),
      claimQuestActivity({ questId: "first-foray" }),
    ]);
    expect(questClaimResults.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(questClaimResults.filter((r) => r.status === "rejected")).toHaveLength(1);

    // 9. Verify final Character XP, Gold, and Inventory items in PostgreSQL
    const finalChar = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    // Started with 500 gold, spent 120 on iron-sword = 380 + 20 (exp) + 20 (quest) = 420
    expect(finalChar.goldMinor).toBe(420);
    // 45 XP (exp) + 45 XP (quest) = 90 XP
    expect(finalChar.xp).toBe(90);

    const inventoryEntries = await prisma.inventoryEntry.findMany({
      where: { inventory: { characterId } },
      include: { item: true },
    });
    const templateIds = inventoryEntries.map((e) => e.item.templateId);
    expect(templateIds).toContain("iron-sword");
    expect(templateIds).toContain("health-potion");
  });

  it("does not grant victory rewards for a failed encounter", async () => {
    await getAvailableActivities();
    const offerBeforeFailure = await prisma.expeditionOffer.findUniqueOrThrow({
      where: { characterId_locationId: { characterId, locationId: "vesperfall" } },
    });
    await scheduleActivity({
      activityType: "EXPEDITION",
      activityId: failedEncounterExpeditionId,
    });
    const activeEntry = (await getQueue()).find((entry) => entry.status === "ACTIVE");
    expect(activeEntry?.resultId).toBeTruthy();

    const instance = await prisma.expeditionInstance.findUniqueOrThrow({
      where: { id: activeEntry!.resultId! },
    });
    const past = new Date(Date.now() - 10_000);
    await prisma.expeditionInstance.update({
      where: { id: instance.id },
      data: { nextEncounterAt: past },
    });
    await prisma.expeditionEncounter.updateMany({
      where: { expeditionId: instance.id },
      data: { scheduledAt: past },
    });

    await resolveDueActivities();

    const report = await getActivityReport(instance.id);
    expect(report.status).toBe("FAILED");
    expect(report.combatResults[0]).toMatchObject({ status: "DEFEAT" });
    expect(report.xpEarned).toBe(100);
    expect(report.goldEarned).toBe(0);
    const character = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    expect(character.level).toBe(1);
    expect(character.xp).toBe(0);
    expect(character.goldMinor).toBe(500);
    const offerAfterFailure = await prisma.expeditionOffer.findUniqueOrThrow({
      where: { characterId_locationId: { characterId, locationId: "vesperfall" } },
    });
    expect(offerAfterFailure.createdAt).toEqual(offerBeforeFailure.createdAt);

    const claim = await claimStoredActivityRewards(instance.id);
    expect(claim).toMatchObject({ xp: 100, gold: 0, items: [] });
    expect(await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).toMatchObject({
      level: 2,
      xp: 0,
      goldMinor: 500,
    });

    await retryExpeditionActivity({ expeditionId: instance.id });
    const retry = (await getQueue()).find((entry) => entry.status === "ACTIVE");
    expect(retry?.resultId).toBeTruthy();
    expect(retry?.resultId).not.toBe(instance.id);
    const retryInstance = await prisma.expeditionInstance.findUniqueOrThrow({
      where: { id: retry!.resultId! },
    });
    const previousEnemies = instance.enemySnapshots as Array<{ templateId: string; rank: string; encounterLevel: number }>;
    const retryEnemies = retryInstance.enemySnapshots as Array<{ templateId: string; rank: string; encounterLevel: number }>;
    expect(retryEnemies).toHaveLength(previousEnemies.length);
    expect(retryEnemies.map((enemy) => enemy.rank)).toEqual(previousEnemies.map((enemy) => enemy.rank));
    expect(retryEnemies.map((enemy) => enemy.encounterLevel)).toEqual(previousEnemies.map((enemy) => enemy.encounterLevel));
    expect(retryEnemies[0].templateId).not.toBe(previousEnemies[0].templateId);
    expect(retryInstance.seed).not.toBe(instance.seed);
    expect(retryInstance.configurationSnapshot).toEqual(instance.configurationSnapshot);
    expect(retryInstance.retryOfExpeditionId).toBe(instance.id);
    await expect(retryExpeditionActivity({ expeditionId: instance.id })).rejects.toMatchObject({
      code: "EXPEDITION_RETRY_USED",
    });
  });

  it("preserves actual post-combat HP after a normal combat defeat without resurrecting the player", async () => {
    await getAvailableActivities();
    await scheduleActivity({ activityType: "EXPEDITION", activityId: failedEncounterExpeditionId });
    const activeEntry = (await getQueue()).find((entry) => entry.status === "ACTIVE")!;
    const instance = await prisma.expeditionInstance.findUniqueOrThrow({
      where: { id: activeEntry.resultId! },
    });
    const maximumHp = (instance.playerSnapshot as { maximumHp: number }).maximumHp;
    const past = new Date(Date.now() - 10_000);
    await prisma.expeditionInstance.update({ where: { id: instance.id }, data: { nextEncounterAt: past } });
    await prisma.expeditionEncounter.updateMany({
      where: { expeditionId: instance.id, index: 0 },
      data: { scheduledAt: past },
    });

    await resolveDueActivities();

    const defeated = await prisma.expeditionInstance.findUniqueOrThrow({ where: { id: instance.id } });
    const encounter = await prisma.expeditionEncounter.findFirstOrThrow({
      where: { expeditionId: instance.id, index: 0 },
    });
    const combat = await prisma.combatRecord.findFirstOrThrow({ where: { encounterId: encounter.id } });
    const finalStates = combat.finalStates as Array<{ remainingHp: number }>;
    expect(encounter.status).toBe("DEFEAT");
    expect(defeated.status).toBe("FAILED");
    expect(finalStates[0].remainingHp).toBeGreaterThanOrEqual(0);
    expect(finalStates[0].remainingHp).toBeLessThan(maximumHp);
    expect(defeated.currentHp).toBe(Math.trunc(finalStates[0].remainingHp));
    expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).currentHp).toBe(maximumHp);
    const report = await getActivityReport(instance.id);
    expect(report.reason).toBe("An expedition encounter was lost.");
  });

  it("generates Vesperfall offers at every level boundary and reports insufficient pools", async () => {
    const locationId = (await prisma.location.findUniqueOrThrow({
      where: { slug: "vesperfall" },
      select: { id: true },
    })).id;
    const priorTemplateStates = await prisma.expeditionTemplate.findMany({
      where: { locationId },
      select: { id: true, isActive: true },
    });
    const ranges = [
      { minLevel: 1, maxLevel: 4, count: 3 },
      { minLevel: 5, maxLevel: 10, count: 4 },
      { minLevel: 11, maxLevel: 50, count: 3 },
    ];
    const boundaryTemplateIds = ranges.flatMap((range) =>
      Array.from({ length: range.count }, (_, index) =>
        `vesperfall-boundary-${range.minLevel}-${index + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ),
    );

    try {
      await prisma.expeditionTemplate.updateMany({
        where: { locationId },
        data: { isActive: false },
      });
      let offset = 0;
      for (const range of ranges) {
        const ids = boundaryTemplateIds.slice(offset, offset + range.count);
        offset += range.count;
        await prisma.expeditionTemplate.createMany({
          data: ids.map((id, index) => ({
            id,
            locationId,
            name: `Boundary Route ${range.minLevel}-${index + 1}`,
            slug: id,
            description: "Deterministic level-boundary test fixture.",
            minLevel: range.minLevel,
            maxLevel: range.maxLevel,
            enemyMinLevel: 1,
            enemyMaxLevel: 10,
            encounterCount: 1,
            encounterIntervalSeconds: 60,
            allowedEnemyIds: ["ashen-rat"],
            allowedRanks: ["NORMAL"],
            rankWeights: { NORMAL: 1, ELITE: 0 },
            enemyLevelOffset: 0,
            rewards: { xpPerEnemy: 0, goldPerEnemy: 0, itemDrops: [] },
            completionBonus: { xp: 0, gold: 0, items: [] },
            isActive: true,
          })),
        });
      }

      for (const range of ranges) {
        for (const level of [range.minLevel, range.maxLevel]) {
          await prisma.character.update({ where: { id: characterId }, data: { level } });
          await prisma.expeditionOffer.deleteMany({ where: { characterId, locationId } });
          const available = await getAvailableActivities();
          expect(available.characterLevel).toBe(level);
          expect(available.expeditions).toHaveLength(range.count);
          expect(available.expeditions.every((expedition) =>
            expedition.difficultyOptions.map((option) => option.difficulty).join(",")
              === "EASY,NORMAL,HARD,VERY_HARD",
          )).toBe(true);

          const savedOffer = await prisma.expeditionOffer.findUniqueOrThrow({
            where: { characterId_locationId: { characterId, locationId } },
          });
          const offeredIds = savedOffer.templateIds as string[];
          expect(offeredIds).toHaveLength(range.count);
          expect(new Set(offeredIds).size).toBe(range.count);
          const offeredTemplates = await prisma.expeditionTemplate.findMany({
            where: { id: { in: offeredIds } },
            select: { locationId: true, minLevel: true, maxLevel: true, isActive: true },
          });
          expect(offeredTemplates).toHaveLength(range.count);
          expect(offeredTemplates.every((template) =>
            template.locationId === locationId
            && template.isActive
            && template.minLevel <= level
            && template.maxLevel >= level,
          )).toBe(true);

          const reopened = await getAvailableActivities();
          expect(reopened.expeditions.map((expedition) => expedition.id).sort()).toEqual(
            available.expeditions.map((expedition) => expedition.id).sort(),
          );
          expect(reopened.offerExpiresAt).toBe(available.offerExpiresAt);
        }
      }

      await prisma.expeditionTemplate.updateMany({
        where: { id: { in: boundaryTemplateIds.slice(0, 2) } },
        data: { isActive: false },
      });
      await prisma.character.update({ where: { id: characterId }, data: { level: 1 } });
      await prisma.expeditionOffer.deleteMany({ where: { characterId, locationId } });
      await expect(getAvailableActivities()).rejects.toMatchObject({
        code: "EXPEDITION_OFFERS_UNAVAILABLE",
        message: "This location does not have enough configured expedition offers.",
      });
    } finally {
      await prisma.expeditionOffer.deleteMany({ where: { characterId, locationId } });
      await prisma.expeditionTemplate.deleteMany({ where: { id: { in: boundaryTemplateIds } } });
      const previouslyActive = priorTemplateStates.filter((template) => template.isActive).map((template) => template.id);
      const previouslyInactive = priorTemplateStates.filter((template) => !template.isActive).map((template) => template.id);
      if (previouslyActive.length) {
        await prisma.expeditionTemplate.updateMany({
          where: { id: { in: previouslyActive } },
          data: { isActive: true },
        });
      }
      if (previouslyInactive.length) {
        await prisma.expeditionTemplate.updateMany({
          where: { id: { in: previouslyInactive } },
          data: { isActive: false },
        });
      }
    }
  });

  it("cancels only own queued entries through the activities API, renumbers positions and forbids active cancel/reorder", async () => {
    await acceptQuestActivity({ questId: "first-foray" });
    await scheduleActivity({ activityType: "EXPEDITION", activityId: "short-route" });
    await scheduleActivity({ activityType: "EXPEDITION", activityId: "short-route" });

    const initial = await getQueue();
    expect(initial).toHaveLength(3);
    const activeQuest = initial.find((entry) => entry.activityType === "QUEST")!;
    const activeExpedition = initial.find((entry) =>
      entry.activityType === "EXPEDITION" && entry.status === "ACTIVE")!;
    const queued = initial.filter((entry) => entry.status === "QUEUED");
    expect(activeQuest.status).toBe("ACTIVE");
    expect(activeExpedition.status).toBe("ACTIVE");
    expect(queued).toHaveLength(1);

    for (const active of [activeQuest, activeExpedition]) {
      const cancelActive = await postActivities(new Request("http://127.0.0.1/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", entryId: active.id }),
      }));
      expect(cancelActive.status).toBe(409);
      expect(await cancelActive.json()).toMatchObject({ message: "Only queued activities can be cancelled." });
      await expect(reorderActivityQueue({ entryId: active.id, position: 0 })).rejects.toMatchObject({
        code: "ACTIVITY_NOT_QUEUED",
      });
    }

    const cancelQueued = await postActivities(new Request("http://127.0.0.1/api/activities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel", entryId: queued[0].id }),
    }));
    expect(cancelQueued.status).toBe(200);
    const afterCancel = await getQueue();
    expect(afterCancel.map((entry) => entry.id)).toEqual([activeQuest.id, activeExpedition.id]);
    expect(new Set(afterCancel.map((entry) => entry.position)).size).toBe(2);
    expect(afterCancel[0].position).toBeLessThan(afterCancel[1].position);

    const missingEntry = await postActivities(new Request("http://127.0.0.1/api/activities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel", entryId: "not-an-entry" }),
    }));
    expect(missingEntry.status).toBe(404);
  });

  it("keeps queued ordering intact and forbids reordering active quests and expeditions", async () => {
    await acceptQuestActivity({ questId: "first-foray" });
    await scheduleActivity({ activityType: "EXPEDITION", activityId: "short-route" });
    await scheduleActivity({ activityType: "EXPEDITION", activityId: "short-route" });

    const initial = await getQueue();
    const activeQuest = initial.find((entry) => entry.activityType === "QUEST")!;
    const activeExpedition = initial.find((entry) =>
      entry.activityType === "EXPEDITION" && entry.status === "ACTIVE")!;
    const queued = initial.filter((entry) => entry.status === "QUEUED");
    expect(queued).toHaveLength(1);
    const queuedExpedition = queued[0];

    for (const active of [activeQuest, activeExpedition]) {
      await expect(reorderActivityQueue({ entryId: active.id, position: 0 })).rejects.toMatchObject({
        code: "ACTIVITY_NOT_QUEUED",
      });
    }

    const reordered = await reorderActivityQueue({ entryId: queuedExpedition.id, position: 0 });
    expect(reordered.filter((entry) => entry.status === "QUEUED").map((entry) => entry.id))
      .toEqual([queuedExpedition.id]);

    const persisted = await prisma.activityQueueEntry.findMany({
      where: { characterId },
      orderBy: [{ position: "asc" }, { id: "asc" }],
    });
    expect(persisted.filter((entry) => entry.status === "QUEUED").map((entry) => entry.id))
      .toEqual([queuedExpedition.id]);
    expect(new Set(persisted.map((entry) => entry.position)).size).toBe(persisted.length);
    expect(persisted.find((entry) => entry.id === activeQuest.id)).toMatchObject({
      status: "ACTIVE",
      position: activeQuest.position,
    });
    expect(persisted.find((entry) => entry.id === activeExpedition.id)).toMatchObject({
      status: "ACTIVE",
      position: activeExpedition.position,
    });
    expect((await getQueue()).filter((entry) => entry.status === "QUEUED").map((entry) => entry.id))
      .toEqual([queuedExpedition.id]);
  });

  it("enforces active uniqueness per activity type while allowing one active quest and one active expedition", async () => {
    await prisma.activityQueueEntry.create({
      data: {
        characterId,
        activityType: "QUEST",
        activityId: "first-foray",
        position: 0,
        status: "ACTIVE",
        scheduledAt: new Date(),
        startedAt: new Date(),
      },
    });
    await prisma.activityQueueEntry.create({
      data: {
        characterId,
        activityType: "EXPEDITION",
        activityId: "short-route",
        position: 1,
        status: "ACTIVE",
        scheduledAt: new Date(),
        startedAt: new Date(),
      },
    });

    await expect(prisma.activityQueueEntry.create({
      data: {
        characterId,
        activityType: "QUEST",
        activityId: "second-quest",
        position: 2,
        status: "ACTIVE",
        scheduledAt: new Date(),
        startedAt: new Date(),
      },
    })).rejects.toMatchObject({ code: "P2002" });

    await expect(prisma.activityQueueEntry.create({
      data: {
        characterId,
        activityType: "EXPEDITION",
        activityId: "second-expedition",
        position: 3,
        status: "ACTIVE",
        scheduledAt: new Date(),
        startedAt: new Date(),
      },
    })).rejects.toMatchObject({ code: "P2002" });

    await prisma.activityQueueEntry.create({
      data: {
        characterId,
        activityType: "EXPEDITION",
        activityId: "queued-expedition",
        position: 4,
        status: "QUEUED",
        scheduledAt: new Date(),
      },
    });
    const entries = await prisma.activityQueueEntry.findMany({
      where: { characterId },
      orderBy: { position: "asc" },
    });
    expect(entries.map((entry) => [entry.activityType, entry.status])).toEqual([
      ["QUEST", "ACTIVE"],
      ["EXPEDITION", "ACTIVE"],
      ["EXPEDITION", "QUEUED"],
    ]);
  });

  it("persists healing threshold on the character across reloads and applies it to active and new expeditions", async () => {
    expect(await prisma.expeditionInstance.count({ where: { characterId } })).toBe(0);
    expect(await getHealingThreshold()).toBe(0.4);

    const apiGetBefore = await getActivities(new Request("http://127.0.0.1/api/activities"));
    expect(apiGetBefore.status).toBe(200);
    expect(await apiGetBefore.json()).toMatchObject({ healingThreshold: 0.4 });

    expect(await updateHealingThreshold({ thresholdPercent: 0.6 })).toEqual({ thresholdPercent: 0.6 });
    expect(await prisma.character.findUniqueOrThrow({ where: { id: characterId } }))
      .toMatchObject({ expeditionHealingThreshold: 0.6 });
    expect(await getHealingThreshold()).toBe(0.6);
    const apiGetAfter = await getActivities(new Request("http://127.0.0.1/api/activities"));
    expect(apiGetAfter.status).toBe(200);
    expect(await apiGetAfter.json()).toMatchObject({ healingThreshold: 0.6 });

    await scheduleActivity({ activityType: "EXPEDITION", activityId: "short-route" });
    const activeEntry = (await getQueue()).find((entry) => entry.status === "ACTIVE")!;
    const firstInstance = await prisma.expeditionInstance.findUniqueOrThrow({
      where: { id: activeEntry.resultId! },
    });
    expect(firstInstance.healingThreshold).toBe(0.6);

    const apiUpdate = await postActivities(new Request("http://127.0.0.1/api/activities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "healing", thresholdPercent: 0.75 }),
    }));
    expect(apiUpdate.status).toBe(200);
    expect(await prisma.expeditionInstance.findUniqueOrThrow({ where: { id: firstInstance.id } }))
      .toMatchObject({ healingThreshold: 0.75 });
    expect(await getHealingThreshold()).toBe(0.75);

    // A fresh character with no expeditions still defaults to 40%.
    const freshSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const fresh = await prisma.user.create({
      data: {
        email: `fresh-threshold-${freshSuffix}@othmar-test.invalid`,
        passwordHash: "not-used",
        name: `Fresh Threshold ${freshSuffix}`,
      },
      include: { characters: true },
    });
    const freshCharacter = fresh.characters[0] ?? await prisma.character.create({
      data: {
        userId: fresh.id,
        name: `FreshThreshold${freshSuffix.slice(-8)}`,
        race: "VALKOR",
      },
    });
    try {
      expect(freshCharacter.expeditionHealingThreshold).toBe(0.4);
      authState.userId = fresh.id;
      expect(await getHealingThreshold()).toBe(0.4);
      const freshApi = await getActivities(new Request("http://127.0.0.1/api/activities"));
      expect(freshApi.status).toBe(200);
      expect(await freshApi.json()).toMatchObject({ healingThreshold: 0.4 });
    } finally {
      authState.userId = userId;
      await prisma.user.delete({ where: { id: fresh.id } });
    }
  });

  it("backfills legacy quest progress as ACTIVE, enforces shared queue limits and keeps active quests from blocking expeditions", async () => {
    await prisma.questProgress.create({
      data: { characterId, questId: extraQuestId, status: "ACTIVE", progress: { "0": 1 } },
    });

    const backfilled = await getQueue();
    const questEntries = backfilled.filter((entry) => entry.activityType === "QUEST");
    expect(questEntries).toHaveLength(1);
    expect(questEntries[0]).toMatchObject({
      activityId: extraQuestId,
      status: "ACTIVE",
      startedAt: expect.any(String),
    });
    const progress = await prisma.questProgress.findUniqueOrThrow({
      where: { characterId_questId: { characterId, questId: extraQuestId } },
    });
    expect(questEntries[0].startedAt).toBe(progress.acceptedAt.toISOString());
    expect(progress.progress).toEqual({ "0": 1 });
    expect((await getQueue()).filter((entry) => entry.activityType === "QUEST")).toHaveLength(1);

    await scheduleActivity({ activityType: "EXPEDITION", activityId: "short-route" });
    await scheduleActivity({ activityType: "EXPEDITION", activityId: "short-route" });
    const full = await getQueue();
    expect(full.filter((entry) => entry.activityType === "EXPEDITION")).toHaveLength(2);
    expect(full.filter((entry) => entry.activityType === "QUEST")).toHaveLength(1);
    await expect(scheduleActivity({ activityType: "EXPEDITION", activityId: "short-route" })).rejects.toMatchObject({
      code: "ACTIVITY_QUEUE_LIMIT",
    });
    await expect(acceptQuestActivity({ questId: "first-foray" })).rejects.toMatchObject({
      code: "ACTIVITY_QUEUE_LIMIT",
    });

    // An active quest cannot be cancelled or reordered as a queued entry.
    await expect(cancelQueuedActivity({ entryId: questEntries[0].id })).rejects.toMatchObject({
      code: "ACTIVE_ACTIVITY",
      status: 409,
    });
    await expect(reorderActivityQueue({ entryId: questEntries[0].id, position: 0 })).rejects.toMatchObject({
      code: "ACTIVITY_NOT_QUEUED",
    });

    await prisma.questProgress.deleteMany({
      where: { characterId, questId: extraQuestId, status: "ACTIVE" },
    });
    const afterCleanup = await getQueue();
    expect(afterCleanup.map((entry) => entry.activityType)).toEqual(["EXPEDITION", "EXPEDITION"]);
    expect(new Set(afterCleanup.map((entry) => entry.position)).size).toBe(2);
    expect(afterCleanup[0].position).toBeLessThan(afterCleanup[1].position);
  });

  it("converts a legacy QUEUED entry for an active quest into ACTIVE without duplicating entries or losing progress", async () => {
    const progress = await prisma.questProgress.create({
      data: { characterId, questId: extraQuestId, status: "ACTIVE", progress: { "0": 2 } },
    });
    const legacy = await prisma.activityQueueEntry.create({
      data: {
        characterId,
        activityType: "QUEST",
        activityId: extraQuestId,
        position: 9,
        status: "QUEUED",
        scheduledAt: progress.acceptedAt,
        startedAt: null,
      },
    });

    const scheduler = await resolveScheduledActivities();
    expect(scheduler.checkedQueues).toBe(0);

    const synced = await getQueue();
    expect(synced.filter((entry) => entry.activityType === "QUEST")).toHaveLength(1);
    expect(synced.find((entry) => entry.id === legacy.id)).toMatchObject({
      activityId: extraQuestId,
      position: 9,
      status: "ACTIVE",
      startedAt: progress.acceptedAt.toISOString(),
    });
    expect(await prisma.questProgress.findUniqueOrThrow({
      where: { characterId_questId: { characterId, questId: extraQuestId } },
    })).toMatchObject({ progress: { "0": 2 }, status: "ACTIVE" });

    const state = await getActivities(new Request("http://127.0.0.1/api/activities"));
    const body = await state.json();
    expect(body.log.map((entry: { status: string }) => entry.status)).toEqual(["ACTIVE"]);
    expect(body.scheduled).toEqual([]);

    await prisma.questProgress.deleteMany({
      where: { characterId, questId: extraQuestId, status: "ACTIVE" },
    });
    await getQueue();
  });

  it("completes the matching quest queue entry when quest objectives finish", async () => {
    await acceptQuestActivity({ questId: "first-foray" });
    const accepted = await getQueue();
    const questEntry = accepted.find((entry) => entry.activityType === "QUEST")!;
    const progress = await prisma.questProgress.findUniqueOrThrow({
      where: { characterId_questId: { characterId, questId: "first-foray" } },
    });
    expect(questEntry).toMatchObject({
      activityId: "first-foray",
      status: "ACTIVE",
      startedAt: progress.acceptedAt.toISOString(),
    });

    await scheduleActivity({ activityType: "EXPEDITION", activityId: "short-route" });
    const instanceId = (await getQueue()).find((entry) =>
      entry.activityType === "EXPEDITION" && entry.status === "ACTIVE")!.resultId!;
    const past = new Date(Date.now() - 10_000);
    await prisma.expeditionInstance.update({ where: { id: instanceId }, data: { nextEncounterAt: past } });
    await prisma.expeditionEncounter.updateMany({ where: { expeditionId: instanceId }, data: { scheduledAt: past } });
    await resolveDueActivities();

    const completed = await getQueue();
    expect(completed.filter((entry) => entry.activityType === "QUEST")).toHaveLength(1);
    expect(completed.find((entry) => entry.id === questEntry.id)).toMatchObject({
      status: "COMPLETED",
      completedAt: expect.any(String),
    });
    const completedProgress = await prisma.questProgress.findUniqueOrThrow({
      where: { characterId_questId: { characterId, questId: "first-foray" } },
    });
    expect(completedProgress.status).toBe("COMPLETED");
    expect(completed.find((entry) => entry.id === questEntry.id)!.completedAt)
      .toBe(completedProgress.completedAt?.toISOString());
    await recordQuestEvent(prisma, {
      characterId,
      sourceKey: `test-quest-event:${characterId}`,
      eventType: "expedition.completed",
      targetId: "short-route",
    });
    expect((await getQueue()).filter((entry) => entry.activityType === "QUEST")).toHaveLength(1);
  });

  async function prepareHealingRoute(tonicQuantity: number, thresholdPercent: number) {
    const offer = await prisma.expeditionOffer.findUniqueOrThrow({
      where: { characterId_locationId: { characterId, locationId: "vesperfall" } },
    });
    const offered = offer.templateIds as string[];
    if (!offered.includes(healingExpeditionId)) {
      await prisma.expeditionOffer.update({
        where: { id: offer.id },
        data: { templateIds: [...offered.slice(0, 3), healingExpeditionId] },
      });
    }
    const operationSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await purchasePersistedItem(characterId, "iron-sword", `heal-sword-${operationSuffix}`);
    const swordEntry = await prisma.inventoryEntry.findFirstOrThrow({
      where: { inventory: { characterId }, item: { templateId: "iron-sword" } },
    });
    await equipPersistedItem(characterId, swordEntry.itemInstanceId, "WEAPON");
    for (let index = 0; index < tonicQuantity; index += 1) {
      await purchasePersistedItem(characterId, "health-potion", `heal-tonic-${operationSuffix}-${index}`);
    }
    await scheduleActivity({ activityType: "EXPEDITION", activityId: healingExpeditionId });
    expect(await updateHealingThreshold({ thresholdPercent })).toEqual({ thresholdPercent });
    const entry = (await getQueue()).find((candidate) => candidate.status === "ACTIVE")!;
    const instance = await prisma.expeditionInstance.findUniqueOrThrow({ where: { id: entry.resultId! } });
    expect(instance.healingThreshold).toBe(thresholdPercent);
    return instance.id;
  }

  async function resolveHealingEncounters(instanceId: string, maxEncounters = 3) {
    for (let index = 0; index < maxEncounters; index += 1) {
      const instance = await prisma.expeditionInstance.findUnique({ where: { id: instanceId } });
      if (!instance || instance.status !== "ACTIVE") break;
      const past = new Date(Date.now() - 10_000);
      await prisma.expeditionInstance.update({ where: { id: instanceId }, data: { nextEncounterAt: past } });
      await prisma.expeditionEncounter.updateMany({
        where: { expeditionId: instanceId, index: instance.currentEncounterIndex },
        data: { scheduledAt: past },
      });
      await resolveDueActivities();
    }
    return prisma.expeditionInstance.findUniqueOrThrow({ where: { id: instanceId } });
  }

  it("heals victorious encounters with stacked tonics, consumes multiple, caps at max HP and deletes exhausted instances", async () => {
    const instanceId = await prepareHealingRoute(5, 0.99);
    const tonicBefore = await prisma.inventoryEntry.findFirstOrThrow({
      where: { inventory: { characterId }, item: { templateId: "health-potion" } },
      include: { item: true },
    });
    expect(tonicBefore.quantity).toBe(5);
    const tonicInstanceId = tonicBefore.itemInstanceId;
    const maxHp = 100 + 12 * 8; // fixture endurance 12

    const finished = await resolveHealingEncounters(instanceId, 2);
    expect(finished.status).toBe("COMPLETED");
    // 2 encounters; enemy hits for 20 and threshold 99% forces healing after the first victory.
    // Post-combat HP after first victory is below 194, so multiple 25-HP tonics are consumed and HP is capped at 196.
    // Final encounter is completed (no post-victory heal), so no tonics are consumed after it.
    expect(finished.currentHp).toBeGreaterThan(0);
    expect(finished.currentHp).toBeLessThanOrEqual(maxHp);
    const finishedResults = finished.combatResults as Array<{ status: string }>;
    expect(finishedResults).toHaveLength(2);
    expect(finishedResults.map((result) => result.status)).toEqual(["VICTORY", "VICTORY"]);
    // 2 encounter rewards (20xp/8g each) + completion bonus (100xp/50g)
    expect(finished.rewardSummary).toMatchObject({ xp: 140, gold: 66 });

    const remaining = await prisma.inventoryEntry.findFirst({
      where: { inventory: { characterId }, item: { templateId: "health-potion" } },
      include: { item: true },
    });
    const remainingQuantity = remaining?.quantity ?? 0;
    const consumed = 5 - remainingQuantity;
    expect(consumed).toBeGreaterThanOrEqual(2);
    expect(consumed).toBeLessThanOrEqual(5);
    if (remainingQuantity === 0) {
      expect(await prisma.itemInstance.findUnique({ where: { id: tonicInstanceId } })).toBeNull();
    } else {
      expect(remaining?.itemInstanceId).toBe(tonicInstanceId);
      expect(remaining?.quantity).toBe(remainingQuantity);
    }
  });

  it("rejects manual use and automatic healing for consumables above character level", async () => {
    await purchasePersistedItem(characterId, "level-locked-tonic", `level-lock-purchase-${Date.now()}`);
    await prisma.character.update({
      where: { id: characterId },
      data: { level: 1, currentHp: 100 },
    });
    const lockedTonic = await prisma.inventoryEntry.findFirstOrThrow({
      where: { inventory: { characterId }, item: { templateId: "level-locked-tonic" } },
    });
    await expect(useItem({ itemInstanceId: lockedTonic.itemInstanceId }))
      .rejects.toMatchObject({ code: "LEVEL_REQUIRED" });
    expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).currentHp).toBe(100);
    expect(await prisma.inventoryEntry.findUnique({ where: { id: lockedTonic.id } }))
      .toMatchObject({ quantity: 1 });

    await purchasePersistedItem(characterId, "level-locked-tonic", `level-lock-auto-${Date.now()}`);
    const instanceId = await prepareHealingRoute(0, 0.9);
    const failed = await resolveHealingEncounters(instanceId);
    expect(failed.status).toBe("FAILED");
    expect(await prisma.inventoryEntry.count({
      where: { inventory: { characterId }, item: { templateId: "level-locked-tonic" } },
    })).toBe(1);
    const remaining = await prisma.inventoryEntry.findFirstOrThrow({
      where: { inventory: { characterId }, item: { templateId: "level-locked-tonic" } },
    });
    expect(remaining.quantity).toBe(2);
  });

  it("fails an expedition cleanly when healing consumables are insufficient while keeping victory rewards", async () => {
    await purchasePersistedItem(characterId, "empty-tonic", `heal-invalid-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    const instanceId = await prepareHealingRoute(0, 0.9);
    const emptyTonic = await prisma.inventoryEntry.findFirstOrThrow({
      where: { inventory: { characterId }, item: { templateId: "empty-tonic" } },
    });

    const failed = await resolveHealingEncounters(instanceId);
    expect(failed.status).toBe("FAILED");
    const failedResults = failed.combatResults as Array<{ status: string }>;
    expect(failedResults).toHaveLength(1);
    expect(failedResults[0]).toMatchObject({ status: "VICTORY" });
    expect(failed.rewardSummary).toMatchObject({ xp: 20, gold: 8 });
    expect(failed.nextEncounterAt).toBeNull();
    // Invalid/non-healing consumables are not consumed.
    expect(await prisma.inventoryEntry.findUnique({ where: { id: emptyTonic.id } })).toMatchObject({ quantity: 1 });
    expect(await prisma.inventoryEntry.count({
      where: { inventory: { characterId }, item: { templateId: "health-potion" } },
    })).toBe(0);

    const report = await getActivityReport(instanceId);
    expect(report.status).toBe("FAILED");
    expect(report.reason).toContain("healing consumables");
    expect(report.xpEarned).toBe(20);
    expect(report.goldEarned).toBe(8);
  });

  it("does not partially consume available tonics when they cannot reach the required healing threshold", async () => {
    const instanceId = await prepareHealingRoute(2, 0.99);
    const tonicBefore = await prisma.inventoryEntry.findFirstOrThrow({
      where: { inventory: { characterId }, item: { templateId: "health-potion" } },
    });
    expect(tonicBefore.quantity).toBe(2);
    // Start the first encounter wounded so two 25-HP tonics cannot reach 99% of max HP.
    await prisma.expeditionInstance.update({ where: { id: instanceId }, data: { currentHp: 120 } });

    const failed = await resolveHealingEncounters(instanceId);
    expect(failed.status).toBe("FAILED");
    const results = failed.combatResults as Array<{ status: string }>;
    expect(results).toHaveLength(1);
    expect(results[0].status).toBe("VICTORY");
    const encounter = await prisma.expeditionEncounter.findFirstOrThrow({
      where: { expeditionId: instanceId, index: 0 },
    });
    const combat = await prisma.combatRecord.findFirstOrThrow({ where: { encounterId: encounter.id } });
    expect(failed.currentHp).toBe(Math.trunc((combat.finalStates as Array<{ remainingHp: number }>)[0].remainingHp));

    const tonicAfter = await prisma.inventoryEntry.findUniqueOrThrow({ where: { id: tonicBefore.id } });
    expect(tonicAfter.quantity).toBe(2);
    expect(tonicAfter.itemInstanceId).toBe(tonicBefore.itemInstanceId);
    const report = await getActivityReport(instanceId);
    expect(report.status).toBe("FAILED");
    expect(report.reason).toContain("healing consumables");
  });

  it("upserts seed enemy templates idempotently and reconciles seed-owned wolf values", async () => {
    await upsertSeedEnemyTemplates(prisma);

    const [corrupted, alpha] = await Promise.all([
      prisma.enemyTemplate.findUniqueOrThrow({ where: { id: "corrupted-wolf" } }),
      prisma.enemyTemplate.findUniqueOrThrow({ where: { id: "alpha-wolf" } }),
    ]);
    expect(corrupted).toMatchObject({
      slug: "corrupted-wolf",
      name: "Corrupted Wolf",
      rank: "NORMAL",
      archetype: "BEAST",
      attackType: "PHYSICAL",
      minLevel: 1,
      maxLevel: 30,
      statOverrides: {
        maxHp: 40, minDamage: 2, maxDamage: 4, armor: 0, magicalDefense: 0,
        evadeChance: 0.02, criticalChance: 0.02, criticalDamageMultiplier: 1.4, damageMitigation: 0,
      },
      rewardOverrides: { xpReward: 45, goldReward: 20 },
      difficulty: 2,
      version: 1,
      isActive: true,
    });
    expect(alpha).toMatchObject({
      slug: "alpha-wolf",
      name: "Alpha Wolf",
      rank: "ELITE",
      archetype: "BEAST",
      attackType: "PHYSICAL",
      minLevel: 5,
      maxLevel: 50,
      statOverrides: {
        maxHp: 90, minDamage: 4, maxDamage: 7, armor: 4, magicalDefense: 2,
        evadeChance: 0.04, criticalChance: 0.05, criticalDamageMultiplier: 1.5, damageMitigation: 0.02,
      },
      rewardOverrides: { xpReward: 100, goldReward: 55 },
      difficulty: 5,
      version: 1,
      isActive: true,
    });

    try {
      await prisma.enemyTemplate.update({
        where: { id: "corrupted-wolf" },
        data: { statOverrides: { maxHp: 1 }, rewardOverrides: { xpReward: 1, goldReward: 1 }, name: "Drifted Wolf" },
      });
      await upsertSeedEnemyTemplates(prisma);
      await upsertSeedEnemyTemplates(prisma);

      const reconciled = await prisma.enemyTemplate.findUniqueOrThrow({ where: { id: "corrupted-wolf" } });
      expect(reconciled.name).toBe("Corrupted Wolf");
      expect(reconciled.statOverrides).toMatchObject({ maxHp: 40, minDamage: 2, maxDamage: 4 });
      expect(reconciled.rewardOverrides).toMatchObject({ xpReward: 45, goldReward: 20 });
    } finally {
      await upsertSeedEnemyTemplates(prisma);
    }
  });

  describe.sequential("Activity log visibility, staged rewards and manual claiming", () => {
    const stagedRewardsExpeditionId = `staged-rewards-expedition-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const zeroRewardEnemyId = `zero-reward-enemy-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const zeroRewardFailEnemyId = `zero-reward-fail-enemy-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const zeroRewardExpeditionId = `zero-reward-expedition-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const zeroRewardFailedExpeditionId = `zero-reward-failed-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const zeroRewardQuestId = `zero-reward-quest-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    type LogEntry = {
      id: string;
      activityType: "QUEST" | "EXPEDITION";
      activityId: string;
      resultId: string | null;
      name: string;
      status: string;
      position: number;
      pendingXp: number;
      pendingGold: number;
      pendingItemCount: number;
      rewardClaimed: boolean;
      claimedAt: string | null;
    };
    type ApiState = { log: LogEntry[]; scheduled: LogEntry[] };

    beforeAll(async () => {
      await prisma.expeditionTemplate.create({
        data: {
          id: stagedRewardsExpeditionId,
          locationId: "vesperfall",
          name: "Staged Rewards Test Route",
          slug: stagedRewardsExpeditionId,
          description: "A deterministic three-encounter test route with staged rewards.",
          minLevel: 1,
          maxLevel: 10,
          encounterCount: 3,
          encounterIntervalSeconds: 60,
          allowedEnemyIds: ["ashen-rat"],
          allowedRanks: ["NORMAL"],
          rankWeights: { NORMAL: 1, ELITE: 0 },
          enemyLevelOffset: 0,
          rewards: {
            xpPerEnemy: 20,
            goldPerEnemy: 8,
            itemDrops: [{ templateId: "iron-sword", rarity: "COMMON", quantity: 1, chance: 1 }],
          },
          completionBonus: { xp: 25, gold: 12, items: [] },
          isActive: true,
        },
      });
      await prisma.enemyTemplate.create({
        data: {
          id: zeroRewardEnemyId,
          slug: zeroRewardEnemyId,
          name: "Rewardless Rat",
          description: "A weak enemy that grants no XP or gold.",
          rank: "NORMAL",
          archetype: "BEAST",
          attackType: "PHYSICAL",
          minLevel: 1,
          maxLevel: 10,
          statOverrides: {
            maxHp: 5,
            minDamage: 1,
            maxDamage: 1,
            armor: 0,
            magicalDefense: 0,
            evadeChance: 0,
            criticalChance: 0,
            criticalDamageMultiplier: 1.4,
            damageMitigation: 0,
          },
          rewardOverrides: { xpReward: 0, goldReward: 0 },
          difficulty: 1,
          version: 1,
          isActive: true,
        },
      });
      await prisma.enemyTemplate.create({
        data: {
          id: zeroRewardFailEnemyId,
          slug: zeroRewardFailEnemyId,
          name: "Rewardless Sentinel",
          description: "An unbeatable enemy that grants no XP or gold.",
          rank: "ELITE",
          archetype: "TANK",
          attackType: "PHYSICAL",
          minLevel: 1,
          maxLevel: 10,
          statOverrides: {
            maxHp: 500_000,
            minDamage: 500_000,
            maxDamage: 500_000,
            armor: 0,
            magicalDefense: 0,
            evadeChance: 0,
            criticalChance: 0,
            criticalDamageMultiplier: 1.4,
            damageMitigation: 0,
          },
          rewardOverrides: { xpReward: 0, goldReward: 0 },
          difficulty: 10,
          version: 1,
          isActive: true,
        },
      });
      await prisma.expeditionTemplate.create({
        data: {
          id: zeroRewardExpeditionId,
          locationId: "vesperfall",
          name: "Empty Victory Test Route",
          slug: zeroRewardExpeditionId,
          description: "A test route with no rewards on victory.",
          minLevel: 1,
          maxLevel: 10,
          encounterCount: 1,
          encounterIntervalSeconds: 60,
          allowedEnemyIds: [zeroRewardEnemyId],
          allowedRanks: ["NORMAL"],
          rankWeights: { NORMAL: 1, ELITE: 0 },
          enemyLevelOffset: 0,
          rewards: { xpPerEnemy: 0, goldPerEnemy: 0, itemDrops: [] },
          completionBonus: { xp: 0, gold: 0, items: [] },
          isActive: true,
        },
      });
      await prisma.expeditionTemplate.create({
        data: {
          id: zeroRewardFailedExpeditionId,
          locationId: "vesperfall",
          name: "Empty Defeat Test Route",
          slug: zeroRewardFailedExpeditionId,
          description: "A test route with no rewards on defeat.",
          minLevel: 1,
          maxLevel: 10,
          encounterCount: 1,
          encounterIntervalSeconds: 60,
          allowedEnemyIds: [zeroRewardFailEnemyId],
          allowedRanks: ["ELITE"],
          rankWeights: { NORMAL: 0, ELITE: 1 },
          enemyLevelOffset: 0,
          rewards: { xpPerEnemy: 0, goldPerEnemy: 0, itemDrops: [] },
          completionBonus: { xp: 0, gold: 0, items: [] },
          isActive: true,
        },
      });
      await prisma.questTemplate.create({
        data: {
          id: zeroRewardQuestId,
          locationId: "vesperfall",
          name: "Empty Quest Test",
          slug: zeroRewardQuestId,
          description: "A test quest with no rewards.",
          prerequisiteIds: [],
          enemyTemplateId: "ashen-rat",
          encounterLevel: 1,
          durationSeconds: 5,
          requiredLevel: 1,
          objectives: [{ type: "EXPEDITIONS_COMPLETED", targetId: "short-route", targetCount: 1, label: "Complete Vesperfall Road" }],
          rewards: { xp: 0, gold: 0, items: [] },
          isActive: true,
        },
      });
    });

    afterAll(async () => {
      await prisma.expeditionTemplate.deleteMany({
        where: {
          id: { in: [stagedRewardsExpeditionId, zeroRewardExpeditionId, zeroRewardFailedExpeditionId] },
        },
      });
      await prisma.enemyTemplate.deleteMany({
        where: { id: { in: [zeroRewardEnemyId, zeroRewardFailEnemyId] } },
      });
      await prisma.questTemplate.deleteMany({ where: { id: zeroRewardQuestId } });
    });

    beforeEach(async () => {
      await offerExpeditions("short-route", stagedRewardsExpeditionId, multiEncounterExpeditionId, lootProfileExpeditionId);
    });

    async function apiState(): Promise<ApiState> {
      const response = await getActivities(new Request("http://127.0.0.1/api/activities"));
      expect(response.status).toBe(200);
      const body = await response.json() as ApiState;
      return { log: body.log, scheduled: body.scheduled };
    }

    async function apiPost(body: Record<string, unknown>) {
      return postActivities(new Request("http://127.0.0.1/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }));
    }

    async function offerExpeditions(...ids: string[]) {
      expect(ids.length).toBeGreaterThanOrEqual(3);
      expect(ids.length).toBeLessThanOrEqual(4);
      await prisma.expeditionOffer.update({
        where: { characterId_locationId: { characterId, locationId: "vesperfall" } },
        data: {
          templateIds: ids,
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
        },
      });
    }

    async function startAndGetInstance(activityId: string, difficulty: "NORMAL" | "HARD" = "NORMAL") {
      const response = await apiPost({
        action: "schedule",
        activityType: "EXPEDITION",
        activityId,
        difficulty,
      });
      expect(response.status).toBe(200);
      const instance = await prisma.expeditionInstance.findFirstOrThrow({
        where: { characterId, status: "ACTIVE" },
        orderBy: { startedAt: "desc" },
      });
      return instance;
    }

    async function resolveNextEncounter(instanceId: string) {
      const past = new Date(Date.now() - 1_000);
      await prisma.expeditionInstance.update({
        where: { id: instanceId },
        data: { nextEncounterAt: past },
      });
      await prisma.expeditionEncounter.updateMany({
        where: { expeditionId: instanceId, status: "PENDING" },
        data: { scheduledAt: past },
      });
      await resolveDueActivities();
    }

    async function resolveInstance(instanceId: string, encounters: number) {
      for (let index = 0; index < encounters; index += 1) {
        await resolveNextEncounter(instanceId);
      }
    }

    async function readTotals() {
      const character = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
      return { xp: character.xp, goldMinor: character.goldMinor, level: character.level };
    }

    it("excludes QUEUED and claimed results from the server log while showing ACTIVE and unclaimed finished entries", async () => {
      const active = await startAndGetInstance("short-route");
      const scheduleResponse = await apiPost({
        action: "schedule",
        activityType: "EXPEDITION",
        activityId: multiEncounterExpeditionId,
      });
      expect(scheduleResponse.status).toBe(200);
      await acceptQuestActivity({ questId: "first-foray" });

      const initial = await apiState();
      expect(initial.log.map((entry) => entry.status)).toEqual(["ACTIVE", "ACTIVE"]);
      expect(initial.log.map((entry) => entry.activityType).sort()).toEqual(["EXPEDITION", "QUEST"]);
      expect(initial.log[0].resultId).toBe(active.id);
      expect(initial.scheduled.map((entry) => entry.status)).toEqual(["QUEUED"]);
      expect(initial.scheduled.map((entry) => entry.activityType)).toEqual(["EXPEDITION"]);

      // Cancel the queued expedition so resolution does not start a new active run.
      const queuedExpedition = initial.scheduled.find((entry) => entry.activityType === "EXPEDITION")!;
      expect((await apiPost({ action: "cancel", entryId: queuedExpedition.id })).status).toBe(200);
      await resolveInstance(active.id, 3);
      const finished = await apiState();
      expect(finished.scheduled).toEqual([]);
      expect(finished.log.map((entry) => [entry.activityType, entry.status]).sort()).toEqual([
        ["EXPEDITION", "COMPLETED"],
        ["QUEST", "COMPLETED"],
      ]);

      const claim = await apiPost({ action: "claim", activityId: active.id });
      expect(claim.status).toBe(200);
      const afterClaim = await apiState();
      expect(afterClaim.log.map((entry) => entry.activityType)).toEqual(["QUEST"]);
      expect(afterClaim.scheduled).toEqual([]);

      const questClaim = await apiPost({ action: "claimQuest", questId: "first-foray" });
      expect(questClaim.status).toBe(200);
      expect(await apiState()).toEqual({ log: [], scheduled: [] });
    });

    it("stages encounter XP, gold and item rewards on completion without crediting the character or delivering items", async () => {
      const instance = await startAndGetInstance(stagedRewardsExpeditionId);
      await resolveInstance(instance.id, 3);

      const stored = await prisma.expeditionInstance.findUniqueOrThrow({ where: { id: instance.id } });
      expect(stored.status).toBe("COMPLETED");
      expect(stored.claimedAt).toBeNull();
      expect(await readTotals()).toEqual({ xp: 0, goldMinor: 500, level: 1 });
      expect(await prisma.inventoryEntry.count({
        where: { inventory: { characterId }, item: { templateId: "iron-sword" } },
      })).toBe(0);

      const storage = await prisma.activityRewardStorage.findUniqueOrThrow({
        where: { characterId_activityId: { characterId, activityId: instance.id } },
        include: { rewards: true },
      });
      expect(storage.claimed).toBe(false);
      expect(storage.rewards.filter((reward) => !reward.claimed).reduce((sum, reward) => sum + reward.xp, 0)).toBe(85);
      expect(storage.rewards.filter((reward) => !reward.claimed).reduce((sum, reward) => sum + reward.gold, 0)).toBe(36);
      expect(storage.rewards.filter((reward) => reward.rewardType === "ITEM")).toHaveLength(3);

      const state = await apiState();
      expect(state.log).toHaveLength(1);
      expect(state.log[0]).toMatchObject({
        status: "COMPLETED",
        pendingXp: 85,
        pendingGold: 36,
        pendingItemCount: 3,
        rewardClaimed: false,
        claimedAt: null,
      });
      expect((await getActivityReport(instance.id)).combatResults).toHaveLength(3);
    });

    it("claims a completed expedition once, credits staged rewards and keeps combat history after hiding the log entry", async () => {
      const instance = await startAndGetInstance(stagedRewardsExpeditionId);
      await resolveInstance(instance.id, 3);
      const report = await getActivityReport(instance.id);
      const combatIds = report.combatResults.map((result) => result.combatId);
      expect(combatIds).toHaveLength(3);

      const claim = await apiPost({ action: "claim", activityId: instance.id });
      expect(claim.status).toBe(200);
      expect(await claim.json()).toMatchObject({ reward: { xp: 85, gold: 36 } });
      expect(await readTotals()).toEqual({ xp: 85, goldMinor: 536, level: 1 });
      expect(await prisma.inventoryEntry.count({
        where: { inventory: { characterId }, item: { templateId: "iron-sword" } },
      })).toBe(3);
      expect(await prisma.expeditionInstance.findUniqueOrThrow({ where: { id: instance.id } })).toMatchObject({
        claimedAt: expect.any(Date),
      });
      expect(await apiState()).toEqual({ log: [], scheduled: [] });

      const duplicate = await apiPost({ action: "claim", activityId: instance.id });
      expect(duplicate.status).toBe(409);
      expect(await duplicate.json()).toMatchObject({ message: "Rewards already claimed." });
      expect(await readTotals()).toEqual({ xp: 85, goldMinor: 536, level: 1 });

      expect(await getActivityReport(instance.id)).toMatchObject({
        id: instance.id,
        status: "COMPLETED",
        xpEarned: 85,
        goldEarned: 36,
      });
      for (const combatId of combatIds) {
        expect((await getCombatReport(combatId)).combatId).toBe(combatId);
      }
    });

    it("claims a failed expedition with prior victory rewards and no completion bonus", async () => {
      await offerExpeditions("short-route", failedEncounterExpeditionId, multiEncounterExpeditionId, lootProfileExpeditionId);
      const instance = await startAndGetInstance(failedEncounterExpeditionId);
      await resolveInstance(instance.id, 1);

      const report = await getActivityReport(instance.id);
      expect(report).toMatchObject({ status: "FAILED", xpEarned: 100, goldEarned: 0 });
      expect(await readTotals()).toEqual({ xp: 0, goldMinor: 500, level: 1 });

      const state = await apiState();
      expect(state.log).toHaveLength(1);
      expect(state.log[0]).toMatchObject({ status: "FAILED", pendingXp: 100, pendingGold: 0, pendingItemCount: 0 });

      const claim = await apiPost({ action: "claim", activityId: instance.id });
      expect(claim.status).toBe(200);
      expect(await claim.json()).toMatchObject({ reward: { xp: 100, gold: 0, items: [] } });
      expect(await readTotals()).toEqual({ xp: 0, goldMinor: 500, level: 2 });
      expect(await apiState()).toEqual({ log: [], scheduled: [] });
    });

    it("acknowledges completed and failed empty-reward expeditions without fabricating rewards", async () => {
      await offerExpeditions("short-route", multiEncounterExpeditionId, zeroRewardExpeditionId, zeroRewardFailedExpeditionId);
      const completed = await startAndGetInstance(zeroRewardExpeditionId);
      await resolveInstance(completed.id, 1);
      expect(await getActivityReport(completed.id)).toMatchObject({ status: "COMPLETED", xpEarned: 0, goldEarned: 0 });
      expect((await apiState()).log[0]).toMatchObject({
        status: "COMPLETED",
        pendingXp: 0,
        pendingGold: 0,
        pendingItemCount: 0,
        rewardClaimed: false,
      });
      const completedClaim = await apiPost({ action: "claim", activityId: completed.id });
      expect(completedClaim.status).toBe(200);
      expect(await completedClaim.json()).toMatchObject({ reward: { xp: 0, gold: 0, items: [] } });
      expect(await readTotals()).toEqual({ xp: 0, goldMinor: 500, level: 1 });
      expect(await prisma.characterEvent.count({ where: { characterId, type: "XP_GRANTED" } })).toBe(0);
      expect((await apiState()).log.map((entry) => entry.resultId)).toEqual([]);

      // Completing a victory refreshes the offer list; ensure the defeat route is offered again.
      await offerExpeditions("short-route", multiEncounterExpeditionId, zeroRewardExpeditionId, zeroRewardFailedExpeditionId);
      const failed = await startAndGetInstance(zeroRewardFailedExpeditionId);
      await resolveInstance(failed.id, 1);
      expect(await getActivityReport(failed.id)).toMatchObject({ status: "FAILED", xpEarned: 0, goldEarned: 0 });
      const failedClaim = await apiPost({ action: "claim", activityId: failed.id });
      expect(failedClaim.status).toBe(200);
      expect(await failedClaim.json()).toMatchObject({ reward: { xp: 0, gold: 0, items: [] } });
      expect(await readTotals()).toEqual({ xp: 0, goldMinor: 500, level: 1 });
      expect(await apiState()).toEqual({ log: [], scheduled: [] });
    });

    it("acknowledges a zero-reward completed quest through the claimed lifecycle", async () => {
      await acceptQuestActivity({ questId: zeroRewardQuestId });
      await prisma.$transaction((tx) => recordQuestEvent(tx, {
        characterId,
        sourceKey: `test:zero-reward:${zeroRewardQuestId}`,
        eventType: "expedition.completed",
        targetId: "short-route",
      }));
      const state = await apiState();
      expect(state.log).toHaveLength(1);
      expect(state.log[0]).toMatchObject({
        activityType: "QUEST",
        activityId: zeroRewardQuestId,
        status: "COMPLETED",
        pendingXp: 0,
        pendingGold: 0,
        pendingItemCount: 0,
        rewardClaimed: false,
      });

      const claim = await apiPost({ action: "claimQuest", questId: zeroRewardQuestId });
      expect(claim.status).toBe(200);
      expect(await claim.json()).toMatchObject({ reward: { xp: 0, gold: 0, items: [] } });
      expect(await prisma.questProgress.findUniqueOrThrow({
        where: { characterId_questId: { characterId, questId: zeroRewardQuestId } },
      })).toMatchObject({ status: "CLAIMED" });
      expect(await readTotals()).toEqual({ xp: 0, goldMinor: 500, level: 1 });
      expect(await apiState()).toEqual({ log: [], scheduled: [] });
    });

    it("claims a completed quest from the log and updates progress exactly once", async () => {
      await acceptQuestActivity({ questId: "first-foray" });
      const instance = await startAndGetInstance("short-route");
      await resolveInstance(instance.id, 3);

      const state = await apiState();
      expect(state.log.map((entry) => [entry.activityType, entry.status]).sort()).toEqual([
        ["EXPEDITION", "COMPLETED"],
        ["QUEST", "COMPLETED"],
      ]);
      expect(state.log.find((entry) => entry.activityType === "QUEST")).toMatchObject({
        pendingXp: 45,
        pendingGold: 20,
        pendingItemCount: 1,
      });

      const claim = await apiPost({ action: "claimQuest", questId: "first-foray" });
      expect(claim.status).toBe(200);
      expect(await claim.json()).toMatchObject({ reward: { xp: 45, gold: 20 } });
      expect(await readTotals()).toEqual({ xp: 45, goldMinor: 520, level: 1 });
      expect((await apiState()).log.map((entry) => entry.activityType)).toEqual(["EXPEDITION"]);

      const duplicate = await apiPost({ action: "claimQuest", questId: "first-foray" });
      expect(duplicate.status).toBe(409);
      expect(await readTotals()).toEqual({ xp: 45, goldMinor: 520, level: 1 });
      expect(await prisma.activityReward.count({ where: { characterId, activityId: "quest:first-foray", claimed: false } })).toBe(0);
    });

    it("rejects claiming an ACTIVE expedition with REWARD_NOT_READY", async () => {
      const instance = await startAndGetInstance("short-route");
      const claim = await apiPost({ action: "claim", activityId: instance.id });
      expect(claim.status).toBe(409);
      expect(await claim.json()).toMatchObject({ message: "Expedition rewards are not ready." });
      expect(await readTotals()).toEqual({ xp: 0, goldMinor: 500, level: 1 });
      expect((await apiState()).log[0]).toMatchObject({ status: "ACTIVE", rewardClaimed: false });
    });

    it("enforces owner-only claims across characters", async () => {
      const instance = await startAndGetInstance("short-route");
      await resolveInstance(instance.id, 3);
      await acceptQuestActivity({ questId: "first-foray" });

      const otherUser = await prisma.user.create({
        data: { email: `other-claim-${Date.now()}-${Math.random().toString(36).slice(2)}@test.invalid`, passwordHash: "test", name: "Other" },
      });
      const otherCharacter = await prisma.character.create({
        data: { userId: otherUser.id, name: "OtherHero", race: "VALKOR", level: 1, xp: 0, goldMinor: 500 },
      });
      const originalUserId = authState.userId;
      try {
        authState.userId = otherUser.id;
        const expeditionClaim = await apiPost({ action: "claim", activityId: instance.id });
        expect(expeditionClaim.status).toBe(404);
        expect(await expeditionClaim.json()).toMatchObject({ message: "Reward storage not found." });
        const questClaim = await apiPost({ action: "claimQuest", questId: "first-foray" });
        expect(questClaim.status).toBe(409);
        expect(await readTotals()).toEqual({ xp: 0, goldMinor: 500, level: 1 });
        expect(await prisma.character.findUniqueOrThrow({ where: { id: otherCharacter.id } }))
          .toMatchObject({ xp: 0, goldMinor: 500 });
        // The other character sees no log; the owner's unclaimed results remain intact.
        expect(await apiState()).toEqual({ log: [], scheduled: [] });
      } finally {
        authState.userId = originalUserId;
        await prisma.user.delete({ where: { id: otherUser.id } });
      }
      const ownerState = await apiState();
      expect(ownerState.log).toHaveLength(2);
      expect(ownerState.log.find((entry) => entry.activityType === "EXPEDITION")).toMatchObject({
        activityType: "EXPEDITION",
        status: "COMPLETED",
        rewardClaimed: false,
      });
      expect(ownerState.scheduled).toEqual([]);
    });

    it("rejects duplicate sequential claims with REWARD_CLAIMED without double credit", async () => {
      const instance = await startAndGetInstance(stagedRewardsExpeditionId);
      await resolveInstance(instance.id, 3);
      await expect(claimStoredActivityRewards(instance.id)).resolves.toMatchObject({ xp: 85, gold: 36 });
      await expect(claimStoredActivityRewards(instance.id)).rejects.toMatchObject({
        code: "REWARD_CLAIMED",
        status: 409,
      });
      expect(await readTotals()).toEqual({ xp: 85, goldMinor: 536, level: 1 });
      expect(await prisma.inventoryEntry.count({
        where: { inventory: { characterId }, item: { templateId: "iron-sword" } },
      })).toBe(3);
      expect(await prisma.characterEvent.count({ where: { characterId, type: "XP_GRANTED" } })).toBe(1);
    });

    it("allows exactly one of concurrent claims to succeed", async () => {
      const instance = await startAndGetInstance(stagedRewardsExpeditionId);
      await resolveInstance(instance.id, 3);
      const attempts = await Promise.allSettled([
        claimStoredActivityRewards(instance.id),
        claimStoredActivityRewards(instance.id),
        claimStoredActivityRewards(instance.id),
      ]);
      expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
      expect(attempts.filter((attempt) => attempt.status === "rejected")).toHaveLength(2);
      expect(await readTotals()).toEqual({ xp: 85, goldMinor: 536, level: 1 });
      expect(await prisma.inventoryEntry.count({
        where: { inventory: { characterId }, item: { templateId: "iron-sword" } },
      })).toBe(3);
      expect(await prisma.characterEvent.count({ where: { characterId, type: "XP_GRANTED" } })).toBe(1);
      expect(await apiState()).toEqual({ log: [], scheduled: [] });
    });

    it("claims XP and gold when a Temporary Storage item expires while preserving valid temporary items", async () => {
      await purchasePersistedItem(characterId, "health-potion", `expired-reward-potion-${Date.now()}`);
      await purchasePersistedItem(characterId, "iron-sword", `valid-reward-sword-${Date.now()}`);
      const inventory = await getPersistedInventory(characterId);
      const expiredItem = inventory.entries.find((item) => item.templateId === "health-potion");
      const validItem = inventory.entries.find((item) => item.templateId === "iron-sword");
      expect(expiredItem).toBeTruthy();
      expect(validItem).toBeTruthy();

      const now = new Date();
      await prisma.temporaryStorageItem.createMany({
        data: [
          {
            characterId,
            itemInstanceId: expiredItem!.id,
            depositedAt: new Date(now.getTime() - 72 * 60 * 60 * 1000),
            expiresAt: new Date(now.getTime() - 60 * 1000),
          },
          {
            characterId,
            itemInstanceId: validItem!.id,
            depositedAt: now,
            expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
          },
        ],
      });
      await prisma.inventoryEntry.deleteMany({
        where: { itemInstanceId: { in: [expiredItem!.id, validItem!.id] } },
      });

      const activityId = `expired-reward-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      await prisma.activityRewardStorage.create({
        data: {
          characterId,
          activityId,
          rewards: {
            create: [
              { characterId, activityId, rewardType: "XP", xp: 25 },
              { characterId, activityId, rewardType: "GOLD", gold: 40 },
              { characterId, activityId, rewardType: "ITEM", itemInstanceId: expiredItem!.id, quantity: 1 },
              { characterId, activityId, rewardType: "ITEM", itemInstanceId: validItem!.id, quantity: 1 },
            ],
          },
        },
      });
      const goldBeforeClaim = (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).goldMinor;

      const result = await prisma.$transaction((tx) =>
        claimActivityRewardStorage(tx, characterId, activityId),
      );
      expect(result).toMatchObject({ xp: 25, gold: 40, items: [] });
      expect(await prisma.itemInstance.findUnique({ where: { id: expiredItem!.id } })).toBeNull();
      expect(await prisma.temporaryStorageItem.findFirst({
        where: { characterId, itemInstanceId: expiredItem!.id },
      })).toBeNull();
      expect(await prisma.temporaryStorageItem.findFirst({
        where: { characterId, itemInstanceId: validItem!.id },
      })).toBeTruthy();
      expect(await prisma.activityReward.findMany({
        where: { activityId, rewardType: "ITEM" },
        select: { claimed: true, itemUnavailable: true, itemInstanceId: true },
      })).toEqual(expect.arrayContaining([
        expect.objectContaining({ claimed: true, itemUnavailable: true, itemInstanceId: null }),
        expect.objectContaining({ claimed: false, itemUnavailable: false, itemInstanceId: validItem!.id }),
      ]));

      await expect(prisma.$transaction((tx) =>
        claimActivityRewardStorage(tx, characterId, activityId),
      )).rejects.toMatchObject({ code: "REWARD_CLAIMED" });
      expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).goldMinor)
        .toBe(goldBeforeClaim + 40);
    });

    it("rolls back inventory, rewards and claimed flags when inventory is full on claim", async () => {
      const instance = await startAndGetInstance(stagedRewardsExpeditionId);
      await resolveInstance(instance.id, 3);
      await prisma.inventory.update({ where: { characterId }, data: { capacity: 2 } });

      const blocked = await apiPost({ action: "claim", activityId: instance.id });
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toMatchObject({ message: "Free inventory space before claiming these rewards." });
      expect(await readTotals()).toEqual({ xp: 0, goldMinor: 500, level: 1 });
      expect(await prisma.inventoryEntry.count({ where: { inventory: { characterId } } })).toBe(0);
      expect(await prisma.activityRewardStorage.findUniqueOrThrow({
        where: { characterId_activityId: { characterId, activityId: instance.id } },
      })).toMatchObject({ claimed: false });
      expect(await prisma.activityReward.count({ where: { activityId: instance.id, claimed: true } })).toBe(0);
      expect(await prisma.expeditionInstance.findUniqueOrThrow({ where: { id: instance.id } })).toMatchObject({ claimedAt: null });
      expect((await apiState()).log[0]).toMatchObject({ status: "COMPLETED", rewardClaimed: false });
      expect(await prisma.characterEvent.count({ where: { characterId, type: "XP_GRANTED" } })).toBe(0);
      expect(await prisma.questEvent.count({ where: { characterId, eventType: "item.acquired" } })).toBe(0);

      await prisma.inventory.update({ where: { characterId }, data: { capacity: 20 } });
      const claim = await apiPost({ action: "claim", activityId: instance.id });
      expect(claim.status).toBe(200);
      expect(await readTotals()).toEqual({ xp: 85, goldMinor: 536, level: 1 });
      expect(await apiState()).toEqual({ log: [], scheduled: [] });
    });

    it("rolls back a failed claim transaction atomically on CURRENCY_LIMIT", async () => {
      const instance = await startAndGetInstance(lootProfileExpeditionId);
      await resolveInstance(instance.id, 1);
      await prisma.character.update({
        where: { id: characterId },
        data: { goldMinor: 2_147_483_647 - 1 },
      });

      const blocked = await apiPost({ action: "claim", activityId: instance.id });
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toMatchObject({ message: "Gold balance limit exceeded." });
      expect(await prisma.activityRewardStorage.findUniqueOrThrow({
        where: { characterId_activityId: { characterId, activityId: instance.id } },
      })).toMatchObject({ claimed: false });
      expect(await prisma.activityReward.count({ where: { activityId: instance.id, claimed: true } })).toBe(0);
      expect(await prisma.inventoryEntry.count({ where: { inventory: { characterId } } })).toBe(0);
      expect(await prisma.expeditionInstance.findUniqueOrThrow({ where: { id: instance.id } })).toMatchObject({ claimedAt: null });
      expect(await prisma.activityQueueEntry.findFirstOrThrow({ where: { resultId: instance.id } }))
        .toMatchObject({ rewardClaimedAt: null });
      expect(await prisma.characterEvent.count({ where: { characterId, type: "XP_GRANTED" } })).toBe(0);
      expect(await prisma.questEvent.count({ where: { characterId, eventType: "item.acquired" } })).toBe(0);
      expect((await apiState()).log[0]).toMatchObject({ status: "COMPLETED", rewardClaimed: false });

      await prisma.character.update({ where: { id: characterId }, data: { goldMinor: 500 } });
      const claim = await apiPost({ action: "claim", activityId: instance.id });
      expect(claim.status).toBe(200);
      expect(await claim.json()).toMatchObject({ reward: { xp: 20, gold: 8 } });
      expect(await readTotals()).toEqual({ xp: 20, goldMinor: 508, level: 1 });
      expect(await apiState()).toEqual({ log: [], scheduled: [] });
    });

    it("preserves log visibility and claimed hiding across repeated reloads", async () => {
      const instance = await startAndGetInstance(stagedRewardsExpeditionId);
      await apiPost({ action: "schedule", activityType: "EXPEDITION", activityId: multiEncounterExpeditionId });
      const reloadActive = await apiState();
      expect(await apiState()).toEqual(reloadActive);
      expect(reloadActive.log.map((entry) => entry.status)).toEqual(["ACTIVE"]);
      expect(reloadActive.scheduled).toHaveLength(1);

      await resolveInstance(instance.id, 3);
      const reloadFinished = await apiState();
      expect(await apiState()).toEqual(reloadFinished);
      expect(reloadFinished.log.map((entry) => entry.status)).toEqual(["COMPLETED", "ACTIVE"]);
      expect(reloadFinished.scheduled).toEqual([]);

      await apiPost({ action: "claim", activityId: instance.id });
      const reloadClaimed = await apiState();
      expect(await apiState()).toEqual(reloadClaimed);
      expect(reloadClaimed.log.map((entry) => entry.status)).toEqual(["ACTIVE"]);
    });

    it("counts only QUEUED and ACTIVE entries toward queue capacity so unclaimed results do not block scheduling", async () => {
      const completed = await startAndGetInstance(stagedRewardsExpeditionId);
      await resolveInstance(completed.id, 3);
      await offerExpeditions("short-route", stagedRewardsExpeditionId, multiEncounterExpeditionId, lootProfileExpeditionId);
      await startAndGetInstance(multiEncounterExpeditionId);
      expect((await apiPost({
        action: "schedule",
        activityType: "EXPEDITION",
        activityId: lootProfileExpeditionId,
      })).status).toBe(200);

      await offerExpeditions("short-route", stagedRewardsExpeditionId, multiEncounterExpeditionId, zeroRewardExpeditionId);
      const overExpeditionLimit = await apiPost({
        action: "schedule",
        activityType: "EXPEDITION",
        activityId: zeroRewardExpeditionId,
      });
      expect(overExpeditionLimit.status).toBe(409);
      expect(await overExpeditionLimit.json()).toMatchObject({ message: expect.stringContaining("2") });

      await acceptQuestActivity({ questId: "first-foray" });
      const totalLimit = await apiPost({
        action: "schedule",
        activityType: "EXPEDITION",
        activityId: zeroRewardExpeditionId,
      });
      expect(totalLimit.status).toBe(409);

      const stateBeforeClaim = await apiState();
      expect(stateBeforeClaim.log.map((entry) => entry.status)).toEqual(["COMPLETED", "ACTIVE", "ACTIVE"]);
      expect(stateBeforeClaim.log.map((entry) => entry.activityType).sort()).toEqual([
        "EXPEDITION",
        "EXPEDITION",
        "QUEST",
      ]);
      expect(stateBeforeClaim.scheduled).toHaveLength(1);
      const questEntry = stateBeforeClaim.log.find((entry) => entry.activityType === "QUEST")!;
      expect((await apiPost({ action: "claim", activityId: completed.id })).status).toBe(200);
      expect((await apiPost({
        action: "schedule",
        activityType: "EXPEDITION",
        activityId: zeroRewardExpeditionId,
      })).status).toBe(409);

      const scheduled = await apiState();
      const cancellable = scheduled.scheduled.find((entry) => entry.activityType === "EXPEDITION")!;
      expect((await apiPost({ action: "cancel", entryId: cancellable.id })).status).toBe(200);
      expect((await apiPost({ action: "cancel", entryId: questEntry.id })).status).toBe(409);
      // One active expedition remains; the newly scheduled run enters the separate scheduled queue.
      expect((await apiPost({
        action: "schedule",
        activityType: "EXPEDITION",
        activityId: zeroRewardExpeditionId,
      })).status).toBe(200);
      const afterFree = await apiState();
      expect(afterFree.log.map((entry) => entry.status)).toEqual(["ACTIVE", "ACTIVE"]);
      expect(afterFree.scheduled.map((entry) => entry.resultId)).toEqual([null]);
    });

    it("scheduler starts the next queued expedition while an unclaimed result remains and does not reprocess it", async () => {
      const first = await startAndGetInstance(stagedRewardsExpeditionId);
      const queueResponse = await apiPost({
        action: "schedule",
        activityType: "EXPEDITION",
        activityId: multiEncounterExpeditionId,
      });
      expect(queueResponse.status).toBe(200);
      await resolveInstance(first.id, 3);

      const afterFinish = await apiState();
      expect(afterFinish.log.map((entry) => [entry.activityType, entry.status])).toEqual([
        ["EXPEDITION", "COMPLETED"],
        ["EXPEDITION", "ACTIVE"],
      ]);
      expect(afterFinish.scheduled).toEqual([]);
      expect(afterFinish.log[0].rewardClaimed).toBe(false);

      const combatBefore = await prisma.combatRecord.count({ where: { characterId } });
      await resolveScheduledActivities();
      await resolveScheduledActivities();
      expect(await prisma.combatRecord.count({ where: { characterId } })).toBe(combatBefore);
      expect((await apiState()).log).toEqual(afterFinish.log);
      expect(await readTotals()).toEqual({ xp: 0, goldMinor: 500, level: 1 });

      await apiPost({ action: "claim", activityId: first.id });
      expect((await apiState()).log).toHaveLength(1);
      expect((await apiState()).log[0]).toMatchObject({ status: "ACTIVE", rewardClaimed: false });
    });

    it("claiming does not restart or reschedule activities and the scheduler ignores claimed and completed instances", async () => {
      const instance = await startAndGetInstance(stagedRewardsExpeditionId);
      await resolveInstance(instance.id, 3);
      await claimStoredActivityRewards(instance.id);
      const instancesBefore = await prisma.expeditionInstance.count({ where: { characterId } });
      const entriesBefore = await prisma.activityQueueEntry.count({ where: { characterId } });
      const combatsBefore = await prisma.combatRecord.count({ where: { characterId } });
      const eventsBefore = await prisma.characterEvent.count({ where: { characterId } });

      await resolveScheduledActivities(new Date(Date.now() + 5 * 60 * 1000));
      await resolveScheduledActivities(new Date(Date.now() + 10 * 60 * 1000));

      expect(await prisma.expeditionInstance.count({ where: { characterId } })).toBe(instancesBefore);
      expect(await prisma.activityQueueEntry.count({ where: { characterId } })).toBe(entriesBefore);
      expect(await prisma.combatRecord.count({ where: { characterId } })).toBe(combatsBefore);
      expect(await prisma.characterEvent.count({ where: { characterId } })).toBe(eventsBefore);
      expect(await apiState()).toEqual({ log: [], scheduled: [] });
    });

    it("records enemy.defeated and expedition.completed events at resolution and item.acquired events only at claim", async () => {
      await acceptQuestActivity({ questId: "first-foray" });
      const instance = await startAndGetInstance("short-route");
      await resolveInstance(instance.id, 3);

      expect(await prisma.questEvent.count({
        where: { characterId, eventType: "enemy.defeated", targetId: "ashen-rat" },
      })).toBe(1);
      expect(await prisma.questEvent.count({
        where: { characterId, eventType: "expedition.completed", targetId: "short-route" },
      })).toBe(1);
      expect(await prisma.questProgress.findUniqueOrThrow({
        where: { characterId_questId: { characterId, questId: "first-foray" } },
      })).toMatchObject({ status: "COMPLETED" });
      expect(await prisma.questEvent.count({ where: { characterId, eventType: "item.acquired" } })).toBe(0);

      await claimStoredActivityRewards(instance.id);
      const itemEvents = await prisma.questEvent.findMany({
        where: { characterId, eventType: "item.acquired" },
        select: { sourceKey: true, targetId: true },
      });
      expect(itemEvents).toHaveLength(1);
      expect(itemEvents.every((event) => event.targetId === "iron-sword" && event.sourceKey.startsWith("activity-reward:"))).toBe(true);
      expect(await prisma.questEvent.count({ where: { characterId, eventType: "item.acquired" } })).toBe(1);
    });

    it("returns expedition report details with location, difficulty, encounter progression, combat reports and rewards", async () => {
      const instance = await startAndGetInstance(stagedRewardsExpeditionId, "HARD");
      await resolveInstance(instance.id, 3);
      const response = await getActivities(new Request(`http://127.0.0.1/api/activities?report=${instance.id}`));
      expect(response.status).toBe(200);
      const body = await response.json() as { report: Awaited<ReturnType<typeof getActivityReport>> };
      expect(body.report).toMatchObject({
        id: instance.id,
        activityType: "EXPEDITION",
        name: "Staged Rewards Test Route",
        location: "Vesperfall",
        difficulty: "HARD",
        encounterCount: 3,
        status: "COMPLETED",
        reason: null,
      });
      expect(body.report.combatResults).toHaveLength(3);
      expect(new Set(body.report.combatResults.map((result) => result.combatId)).size).toBe(3);
      expect(body.report.xpEarned).toBeGreaterThan(0);
      expect(body.report.goldEarned).toBeGreaterThan(0);
      expect(body.report.storedItemRewards).toHaveLength(3);
      for (const result of body.report.combatResults) {
        expect((await getCombatReport(result.combatId)).combatId).toBe(result.combatId);
      }

      await claimStoredActivityRewards(instance.id);
      const reopened = await getActivities(new Request(`http://127.0.0.1/api/activities?report=${instance.id}`));
      expect(reopened.status).toBe(200);
      expect((await reopened.json() as { report: { id: string } }).report.id).toBe(instance.id);
    });
  });
});
