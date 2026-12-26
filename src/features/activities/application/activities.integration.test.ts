import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/database/client";
import { assertSafeIntegrationDatabaseEnvironment } from "@/features/items/infrastructure/test-database-safety";
import { equipPersistedItem, purchasePersistedItem } from "@/features/items/infrastructure/prisma-item-repository";
import { generateEnemyForEncounter } from "@/features/enemies/application/enemy-service";
import { GET as resolveActivities } from "@/app/api/internal/activities/resolve/route";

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
  getQueue,
  retryExpeditionActivity,
  resolveDueActivities,
  resolveScheduledActivities,
  scheduleActivity,
} from "./activity-service";
import { getCombatReport, getCombatResult } from "@/features/combat/application/combat-service";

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
    await prisma.questTemplate.upsert({
      where: { slug: "travel-mirewatch" },
      update: {},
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
  });

  beforeEach(async () => {
    await prisma.$transaction([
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
        },
      }),
      prisma.inventory.updateMany({ where: { characterId }, data: { capacity: 20 } }),
    ]);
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

  afterAll(async () => {
    await prisma.expeditionTemplate.deleteMany({ where: { id: failedEncounterExpeditionId } });
    await prisma.expeditionTemplate.deleteMany({ where: { id: multiEncounterExpeditionId } });
    await prisma.expeditionTemplate.deleteMany({ where: { id: lootProfileExpeditionId } });
    await prisma.expeditionTemplate.deleteMany({ where: { id: partialFailureExpeditionId } });
    await prisma.expeditionTemplate.deleteMany({ where: { id: { in: mirewatchExpeditionIds } } });
    await prisma.enemyTemplate.deleteMany({ where: { id: failedEncounterEnemyId } });
    await prisma.enemyTemplate.deleteMany({ where: { id: failedEncounterAlternateEnemyId } });
    await prisma.enemyTemplate.deleteMany({ where: { id: forbiddenBossEnemyId } });
    await prisma.$transaction([
      prisma.user.deleteMany({ where: { id: userId } }),
      ...(createdItemTemplateIds.length
        ? [prisma.itemTemplate.deleteMany({ where: { id: { in: createdItemTemplateIds } } })]
        : []),
    ]);
  });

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
    await prisma.character.update({
      where: { id: characterId },
      data: { level: 8, currentLocationSlug: "mirewatch" },
    });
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
      await prisma.character.update({
        where: { id: characterId },
        data: { level: 8, currentLocationSlug: "vesperfall" },
      });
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
    expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).xp).toBe(20);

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
    expect(completed.currentHp).toBe((instance.playerSnapshot as { maximumHp: number }).maximumHp);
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

  it("keeps encounter items in central storage when inventory is full", async () => {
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
    await expect(claimStoredActivityRewards(instanceId)).rejects.toMatchObject({ code: "INVENTORY_FULL" });

    const inventoryEntry = await prisma.inventoryEntry.findFirstOrThrow({
      where: { inventory: { characterId } },
    });
    await prisma.inventoryEntry.delete({ where: { id: inventoryEntry.id } });
    const claim = await claimStoredActivityRewards(instanceId);
    expect(claim.items).toHaveLength(1);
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
      xp: 20,
      goldMinor: 508,
    });

    await resolveScheduledActivities(afterVictory.nextEncounterAt!);
    const failed = await prisma.expeditionInstance.findUniqueOrThrow({
      where: { id: instance.id },
    });
    expect(failed.status).toBe("FAILED");
    expect(failed.currentHp).toBe((instance.playerSnapshot as { maximumHp: number }).maximumHp);
    expect(await prisma.activityReward.count({
      where: { activityId: instance.id, rewardType: "ITEM" },
    })).toBe(1);
    const report = await getActivityReport(instance.id);
    expect(report.xpEarned).toBe(120);
    expect(report.goldEarned).toBe(8);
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
    const activeEntry = queueBefore.find((e) => e.status === "ACTIVE");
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
    expect(completedEntry?.rewardClaimed).toBe(true);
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

    // Encounter and completion rewards are credited before the report is claimed.
    const immediateCharacter = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    expect(immediateCharacter.xp).toBe(45);
    expect(immediateCharacter.goldMinor).toBe(400);
    expect(await prisma.activityRewardStorage.findUnique({
      where: { characterId_activityId: { characterId, activityId: instance.id } },
    })).toMatchObject({ claimed: true });

    // Quest objective updated automatically & quest is COMPLETED
    const availableAfterExp = await getAvailableActivities();
    const completedQuest = availableAfterExp.quests.find((q) => q.slug === "first-foray");
    expect(completedQuest?.state).toBe("COMPLETED");
    expect(completedQuest?.objectives[0]?.progress).toBe(1);

    // Prerequisite quest wolf-hunter is now unlocked!
    expect(availableAfterExp.quests.find((q) => q.slug === "wolf-hunter")?.state).toBe("AVAILABLE");

    // Concurrent quest reward claims: only 1 succeeds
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
    expect(character.level).toBe(2);
    expect(character.xp).toBe(0);
    expect(character.goldMinor).toBe(500);
    const offerAfterFailure = await prisma.expeditionOffer.findUniqueOrThrow({
      where: { characterId_locationId: { characterId, locationId: "vesperfall" } },
    });
    expect(offerAfterFailure.createdAt).toEqual(offerBeforeFailure.createdAt);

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
});
