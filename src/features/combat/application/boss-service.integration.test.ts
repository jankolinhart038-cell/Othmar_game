import { randomUUID } from "node:crypto";
import { calculateDerivedStats } from "@/features/characters/domain/derived-stats";
import { buildCombatSnapshot } from "./combat-snapshot";
import { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/infrastructure/database/client";
import { assertSafeIntegrationDatabaseEnvironment } from "@/features/items/infrastructure/test-database-safety";

assertSafeIntegrationDatabaseEnvironment({
  DATABASE_URL: process.env.DATABASE_URL,
  TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
  OTHMAR_PRODUCTION_DATABASE_URL: process.env.OTHMAR_PRODUCTION_DATABASE_URL,
});

const authState = vi.hoisted(() => ({ userId: "" }));

vi.mock("@/infrastructure/auth/session", () => ({
  getSession: async () => authState.userId
    ? { sub: authState.userId, email: "boss-test@invalid", name: "Boss Tester", role: "PLAYER" }
    : null,
}));

import {
  getBossEncounters,
  startBossEncounter,
} from "./boss-service";
import {
  getCombatReport,
  listCombatReports,
} from "./combat-service";
import { claimStoredActivityRewards } from "@/features/activities/application/activity-service";

describe.sequential("PostgreSQL boss encounter authorization and combat reports", () => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const createdBossIds: string[] = [];
  const createdUserIds: string[] = [];
  let storyQuestId: string;

  beforeAll(async () => {
    await prisma.location.upsert({
      where: { id: "othmars-spire" },
      update: {},
      create: {
        id: "othmars-spire",
        slug: "othmars-spire",
        name: "Othmar's Spire (test)",
        description: "Test-only location.",
        minLevel: 1,
        unlockRules: { all: [{ type: "MIN_LEVEL", value: 1 }] },
        isActive: true,
      },
    });
    let quest = await prisma.questTemplate.upsert({
      where: { slug: "main-saga-finale" },
      update: {},
      create: {
        id: "main-saga-finale",
        locationId: "othmars-spire",
        name: "Test-only Saga Finale",
        slug: "main-saga-finale",
        description: "Test-only boss access prerequisite.",
        prerequisiteIds: [],
        enemyTemplateId: "test-story-boss",
        encounterLevel: 75,
        durationSeconds: 1,
        requiredLevel: 1,
        objectives: [{
          type: "EXPEDITIONS_COMPLETED",
          targetId: "test-only",
          targetCount: 1,
          label: "Test-only objective",
        }],
        rewards: { xp: 0, gold: 0, items: [] },
        isActive: true,
      },
    });
    if (!Array.isArray(quest.objectives) || quest.objectives.length === 0) {
      quest = await prisma.questTemplate.update({
        where: { id: quest.id },
        data: {
          objectives: [{
            type: "EXPEDITIONS_COMPLETED",
            targetId: "test-only",
            targetCount: 1,
            label: "Test-only objective",
          }],
        },
      });
    }
    storyQuestId = quest.id;
  });

  afterAll(async () => {
    authState.userId = "";
    await prisma.enemyTemplate.deleteMany({ where: { id: { in: createdBossIds } } });
    await prisma.characterEquipment.deleteMany({
      where: { item: { template: { slug: { startsWith: "boss-endurance-helm-" } } } },
    });
    await prisma.itemInstance.deleteMany({
      where: { template: { slug: { startsWith: "boss-endurance-helm-" } } },
    });
    await prisma.itemTemplate.deleteMany({ where: { slug: { startsWith: "boss-endurance-helm-" } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    await prisma.$disconnect();
  });

  async function createHero(label: string, level = 75) {
    const user = await prisma.user.create({
      data: {
        email: `boss-${label}-${suffix}@test.invalid`,
        passwordHash: "test",
        name: "Boss Integration Tester",
      },
    });
    const character = await prisma.character.create({
      data: {
        userId: user.id,
        name: `BossHero-${label}-${suffix}`,
        race: "VALKOR",
        level,
        xp: 0,
        goldMinor: 0,
        currentLocationSlug: "othmars-spire",
        strength: 10,
        agility: 10,
        intelligence: 10,
        endurance: 10,
        luck: 10,
      },
    });
    createdUserIds.push(user.id);
    return { user, character };
  }

  async function createBoss(label: string, options: {
    story?: boolean;
    cooldown?: number;
    powerful?: boolean;
    storyQuestSlug?: string;
  } = {}) {
    const id = `boss-test-${label}-${suffix}`;
    createdBossIds.push(id);
    await prisma.enemyTemplate.create({
      data: {
        id,
        slug: id,
        name: `Test Boss ${label}`,
        description: "Test-only boss configuration.",
        rank: "BOSS",
        archetype: "BALANCED",
        attackType: "PHYSICAL",
        minLevel: 75,
        maxLevel: 100,
        statOverrides: {
          maxHp: options.powerful ? 1000 : 10,
          minDamage: options.powerful ? 1000 : 1,
          maxDamage: options.powerful ? 1000 : 1,
          armor: 0,
          magicalDefense: 0,
          evadeChance: 0,
          criticalChance: 0,
          criticalDamageMultiplier: 1.4,
          damageMitigation: 0,
        },
        rewardOverrides: { xpReward: 30, goldReward: 10 },
        abilities: options.powerful ? [] : [{
          id: "test-poison",
          name: "Test Poison",
          description: "Test-only: poisons the target each round.",
          activationChance: 1,
          cooldownTurns: 0,
          maxUses: 1,
          conditions: { selfHpAtMost: 0.4 },
          effect: { type: "POISON", damagePercentOfTargetMaxHp: 0.05 },
        }],
        bossPhases: options.powerful ? [] : [{
          id: "test-enraged",
          name: "Test Enraged Phase",
          hpAtMost: 0.4,
          damageMultiplier: 1,
          abilityIds: ["test-poison"],
        }],
        locationSlug: "othmars-spire",
        storyQuestSlug: options.storyQuestSlug ?? null,
        isStoryBoss: options.story ?? true,
        failureCooldownSeconds: options.cooldown ?? 60,
        difficulty: 1,
        isActive: true,
      } as Prisma.EnemyTemplateCreateInput & { storyQuestSlug?: string | null },
    });
    return id;
  }

  async function completeStoryGate(characterId: string) {
    await prisma.questProgress.create({
      data: {
        characterId,
        questId: storyQuestId,
        status: "COMPLETED",
        progress: {},
        completedAt: new Date(),
      },
    });
  }

  it("rejects a locked boss directly even for an authenticated player", async () => {
    const { user, character } = await createHero("locked");
    const bossId = await createBoss("locked");
    authState.userId = user.id;

    const list = await getBossEncounters();
    expect(list.encounters.find((encounter) => encounter.id === bossId)).toMatchObject({
      available: false,
      lockedReason: "The required location or story progression is locked.",
    });

    await expect(startBossEncounter({ bossId, idempotencyKey: randomUUID() }))
      .rejects.toMatchObject({ code: "BOSS_LOCKED", status: 409 });
    expect(await prisma.combatRecord.count({ where: { characterId: character.id, encounterType: "BOSS" } })).toBe(0);
  });

  it("gates a story boss behind its active story quest", async () => {
    const { user, character } = await createHero("quest-gated");
    const bossId = await createBoss("quest-gated", {
      story: true,
      storyQuestSlug: "main-saga-finale",
    });
    authState.userId = user.id;
    const location = await prisma.location.findUniqueOrThrow({ where: { slug: "othmars-spire" } });
    const originalUnlockRules = location.unlockRules;
    await prisma.location.update({
      where: { id: location.id },
      data: { unlockRules: { all: [{ type: "MIN_LEVEL", value: 1 }] } },
    });
    const listBefore = await getBossEncounters();
    expect(listBefore.encounters.find((encounter) => encounter.id === bossId)).toMatchObject({
      available: false,
      lockedReason: "The story quest for this boss is not active.",
    });
    await prisma.questProgress.create({
      data: {
        characterId: character.id,
        questId: "main-saga-finale",
        status: "ACTIVE",
        progress: {},
      },
    });
    const listAfter = await getBossEncounters();
    expect(listAfter.encounters.find((encounter) => encounter.id === bossId)).toMatchObject({
      available: true,
    });
    await prisma.location.update({
      where: { id: location.id },
      data: { unlockRules: originalUnlockRules as Prisma.InputJsonValue },
    });
  });

  it("rejects an unlocked boss outside its configured location and allows it at the location", async () => {
    const { user, character } = await createHero("location");
    const bossId = await createBoss("location");
    await completeStoryGate(character.id);
    authState.userId = user.id;

    await prisma.location.upsert({
      where: { slug: "vesperfall" },
      update: { isActive: true },
      create: {
        id: "vesperfall",
        slug: "vesperfall",
        name: "Vesperfall",
        description: "Test-only alternate location.",
        locationType: "CITY",
        unlockRules: { all: [{ type: "MIN_LEVEL", value: 1 }] },
        isActive: true,
      },
    });
    await prisma.character.update({
      where: { id: character.id },
      data: { currentLocationSlug: "vesperfall" },
    });

    await expect(startBossEncounter({ bossId, idempotencyKey: randomUUID() }))
      .rejects.toMatchObject({ code: "BOSS_LOCKED", status: 409 });
    expect(await prisma.combatRecord.count({ where: { characterId: character.id, encounterType: "BOSS" } })).toBe(0);

    await prisma.character.update({
      where: { id: character.id },
      data: { currentLocationSlug: "othmars-spire" },
    });
    const started = await startBossEncounter({ bossId, idempotencyKey: randomUUID() });
    expect(started).toMatchObject({ replayed: false });
  });

  it("persists a deterministic report and grants one-time rewards despite concurrent replay", async () => {
    const { user, character } = await createHero("victory");
    const bossId = await createBoss("victory");
    await completeStoryGate(character.id);
    authState.userId = user.id;
    await prisma.itemTemplate.upsert({
      where: { slug: `boss-endurance-helm-${suffix}` },
      update: {},
      create: {
        id: `boss-endurance-helm-${suffix}`,
        slug: `boss-endurance-helm-${suffix}`,
        name: "Boss Endurance Helm",
        description: "Test-only endurance equipment.",
        category: "ARMOR",
        type: "Helmet",
        behavior: "EQUIPMENT",
        equipmentSlot: "HELMET",
        handType: null,
        stackable: false,
        maxStackSize: 1,
        requiredLevel: 1,
        baseStats: { endurance: 5 },
        allowedAffixes: [],
        baseBuyPrice: 1,
        baseSellPrice: 1,
        active: true,
      },
    });
    const helm = await prisma.itemInstance.create({
      data: {
        id: `boss-endurance-helm-instance-${suffix}`,
        templateId: `boss-endurance-helm-${suffix}`,
        rarity: "COMMON",
        itemLevel: 75,
        generatedBaseStats: { endurance: 5 },
        generatedAffixes: [],
        generationSeed: "boss-endurance-test",
        generationMetadata: {},
        ownerCharacterId: character.id,
      },
    });
    await prisma.characterEquipment.create({
      data: { characterId: character.id, slot: "HELMET", itemInstanceId: helm.id },
    });
    const persistentCharacter = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    const combatSnapshot = await buildCombatSnapshot(persistentCharacter);
    const idempotencyKey = randomUUID();

    const attempts = await Promise.allSettled([
      startBossEncounter({ bossId, idempotencyKey }),
      startBossEncounter({ bossId, idempotencyKey }),
    ]);
    const fulfilled = attempts.filter((attempt) => attempt.status === "fulfilled");
    expect(fulfilled.length).toBeGreaterThan(0);
    for (const attempt of attempts) {
      if (attempt.status === "rejected") {
        expect(attempt.reason).toMatchObject({ code: "CONFLICT", status: 409 });
      }
    }

    const record = await prisma.combatRecord.findFirstOrThrow({
      where: { characterId: character.id, idempotencyKey },
    });
    expect(await prisma.combatRecord.count({ where: { characterId: character.id, idempotencyKey } })).toBe(1);
    expect(record.status).toBe("VICTORY");
    expect((await prisma.character.findUniqueOrThrow({ where: { id: character.id } })).currentHp)
      .toBe(combatSnapshot.maximumHp);
    const report = await getCombatReport(record.id);
    expect(report).toMatchObject({
      encounterType: "BOSS",
      enemyTemplateId: bossId,
      status: "VICTORY",
      rewards: { xp: 30, gold: 10 },
      rewardClaimed: false,
    });
    expect(report.initialCombatantSnapshots[0].visuals?.kind).toBe("PLAYER");
    expect(report.initialCombatantSnapshots[1].visuals?.kind).toBe("ENEMY");
    expect(report.initialCombatantSnapshots).toEqual(record.snapshots);
    expect((await getCombatReport(record.id)).combatLog).toEqual(report.combatLog);
    expect(report.combatLog.some((event) => event.eventType === "ABILITY" && event.abilityId === "test-poison")).toBe(true);
    expect(report.combatLog.some((event) => event.eventType === "STATUS_TICK")).toBe(true);
    expect(report.combatLog.some((event) => event.eventType === "PHASE_CHANGE")).toBe(true);

    const replay = await startBossEncounter({ bossId, idempotencyKey });
    expect(replay).toMatchObject({ combatId: record.id, replayed: true });
    const beforeClaim = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    const reward = await claimStoredActivityRewards(record.id);
    const afterClaim = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    expect(reward).toMatchObject({ xp: 30, gold: 10 });
    expect(afterClaim.xp - beforeClaim.xp).toBe(30);
    expect(afterClaim.goldMinor - beforeClaim.goldMinor).toBe(10);
    expect((await getCombatReport(record.id)).rewardClaimed).toBe(true);
    await expect(claimStoredActivityRewards(record.id)).rejects.toMatchObject({ code: "REWARD_CLAIMED" });

    await expect(startBossEncounter({ bossId, idempotencyKey: randomUUID() }))
      .rejects.toMatchObject({ code: "BOSS_DEFEATED", status: 409 });
    expect((await prisma.bossEncounterState.findUniqueOrThrow({
      where: { characterId_enemyTemplateId: { characterId: character.id, enemyTemplateId: bossId } },
    })).defeatedAt).not.toBeNull();

    await expect(prisma.combatRecord.update({
      where: { id: record.id },
      data: { status: "DEFEAT" },
    })).rejects.toThrow();
    expect((await prisma.combatRecord.findUniqueOrThrow({ where: { id: record.id } })).status).toBe("VICTORY");

    const other = await createHero("other");
    authState.userId = other.user.id;
    await expect(getCombatReport(record.id)).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    expect((await listCombatReports()).some((entry) => entry.combatId === record.id)).toBe(false);
  });

  it("does not reward a failed encounter and enforces its server-side loss cooldown", async () => {
    const { user, character } = await createHero("defeat");
    const bossId = await createBoss("defeat", { story: false, powerful: true, cooldown: 60 });
    await completeStoryGate(character.id);
    authState.userId = user.id;

    const encounter = await startBossEncounter({ bossId, idempotencyKey: randomUUID() });
    const report = await getCombatReport(encounter.combatId);
    expect(report.status).toBe("DEFEAT");
    expect(report.rewards).toEqual({ xp: 0, gold: 0, items: [] });
    expect((await prisma.character.findUniqueOrThrow({ where: { id: character.id } })).currentHp)
      .toBe(calculateDerivedStats(character).maximumHp);
    expect(await prisma.activityRewardStorage.count({
      where: { characterId: character.id, activityId: `boss:${encounter.combatId}` },
    })).toBe(0);
    const state = await prisma.bossEncounterState.findUniqueOrThrow({
      where: { characterId_enemyTemplateId: { characterId: character.id, enemyTemplateId: bossId } },
    });
    expect(state.defeatedAt).toBeNull();
    expect(state.cooldownUntil?.getTime()).toBeGreaterThan(Date.now());
    await expect(startBossEncounter({ bossId, idempotencyKey: randomUUID() }))
      .rejects.toMatchObject({ code: "BOSS_COOLDOWN", status: 409 });
  });
});
