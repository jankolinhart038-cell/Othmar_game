import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/infrastructure/database/client";
import { assertSafeIntegrationDatabaseEnvironment } from "@/features/items/infrastructure/test-database-safety";
import { equipPersistedItem, purchasePersistedItem } from "@/features/items/infrastructure/prisma-item-repository";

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

import {
  acceptQuestActivity,
  claimQuestActivity,
  claimStoredActivityRewards,
  getActivityReport,
  getAvailableActivities,
  getQueue,
  resolveDueActivities,
  scheduleActivity,
} from "./activity-service";

describe.sequential("PostgreSQL Quest and Expedition lifecycle", () => {
  let userId: string;
  let characterId: string;
  const createdItemTemplateIds: string[] = [];

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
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
      update: {},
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
      ],
    });
    await prisma.enemyTemplate.upsert({
      where: { id: "ashen-rat" },
      update: {},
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
    await prisma.expeditionTemplate.upsert({
      where: { id: "short-route" },
      update: {},
      create: {
        id: "short-route",
        locationId: "vesperfall",
        name: "Vesperfall Road",
        slug: "short-route",
        description: "A short patrol.",
        minLevel: 1,
        maxLevel: 10,
        encounterCount: 1,
        encounterIntervalSeconds: 5,
        allowedEnemyIds: ["ashen-rat"],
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
  });

  beforeEach(async () => {
    await prisma.$transaction([
      prisma.questEvent.deleteMany({ where: { characterId } }),
      prisma.questProgress.deleteMany({ where: { characterId } }),
      prisma.activityQueueEntry.deleteMany({ where: { characterId } }),
      prisma.expeditionInstance.deleteMany({ where: { characterId } }),
      prisma.activityReward.deleteMany({ where: { characterId } }),
      prisma.activityRewardStorage.deleteMany({ where: { characterId } }),
      prisma.characterEquipment.deleteMany({ where: { characterId } }),
      prisma.inventoryEntry.deleteMany({ where: { inventory: { characterId } } }),
      prisma.itemInstance.deleteMany({ where: { ownerCharacterId: characterId } }),
      prisma.character.update({
        where: { id: characterId },
        data: { level: 1, xp: 0, goldMinor: 500, unspentAttributePoints: 0 },
      }),
    ]);
  });

  afterAll(async () => {
    await prisma.$transaction([
      prisma.user.deleteMany({ where: { id: userId } }),
      ...(createdItemTemplateIds.length
        ? [prisma.itemTemplate.deleteMany({ where: { id: { in: createdItemTemplateIds } } })]
        : []),
    ]);
  });

  it("enforces quest prerequisites, completes full quest-expedition-combat-reward cycle, and prevents duplicate claims", async () => {
    // 1. Check initial quest availability: first-foray AVAILABLE, wolf-hunter LOCKED
    const initialAvailable = await getAvailableActivities();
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
    await scheduleActivity({ activityType: "EXPEDITION", activityId: "short-route" });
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

    const queueAfterResolve = await resolveDueActivities();
    const completedEntry = queueAfterResolve.find((e) => e.resultId === instance.id);
    expect(completedEntry?.status).toBe("COMPLETED");
    expect(completedEntry?.rewardClaimed).toBe(false);

    // Verify report is persisted
    const report = await getActivityReport(instance.id);
    expect(report.status).toBe("COMPLETED");
    expect(report.combatResults).toHaveLength(1);
    expect(report.xpEarned).toBe(45); // 20 enemy + 25 completion bonus
    expect(report.goldEarned).toBe(20); // 8 enemy + 12 completion bonus

    // 6. Concurrent expedition reward claims: only 1 succeeds
    const expClaimResults = await Promise.allSettled([
      claimStoredActivityRewards(instance.id),
      claimStoredActivityRewards(instance.id),
    ]);
    expect(expClaimResults.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(expClaimResults.filter((r) => r.status === "rejected")).toHaveLength(1);

    // 7. Quest objective updated automatically & quest is COMPLETED
    const availableAfterExp = await getAvailableActivities();
    const completedQuest = availableAfterExp.quests.find((q) => q.slug === "first-foray");
    expect(completedQuest?.state).toBe("COMPLETED");
    expect(completedQuest?.objectives[0]?.progress).toBe(1);

    // Prerequisite quest wolf-hunter is now unlocked!
    expect(availableAfterExp.quests.find((q) => q.slug === "wolf-hunter")?.state).toBe("AVAILABLE");

    // 8. Concurrent quest reward claims: only 1 succeeds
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
});
