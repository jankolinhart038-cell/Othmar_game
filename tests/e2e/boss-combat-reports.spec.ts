import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import path from "node:path";

function loadTestDbUrl() {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const envFile = readFileSync(path.join(process.cwd(), ".env.test.local"), "utf8");
  const match = envFile.match(/^TEST_DATABASE_URL=(.+)$/m);
  if (!match) throw new Error("TEST_DATABASE_URL not found in .env.test.local");
  return match[1].trim().replace(/^["']|["']$/g, "");
}

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const testEmail = `boss-e2e-${suffix}@othmar-test.invalid`;
const testPassword = "TestPassword123!";
const testHeroName = `BossHero${suffix.slice(0, 8)}`;
const bossId = `e2e-test-boss-${suffix}`;
const lockedBossId = `e2e-locked-boss-${suffix}`;
let createdTemplates = false;

test.describe.serial("Authorized boss combat report E2E", () => {
  test.afterAll(async () => {
    const dbUrl = loadTestDbUrl();
    if (!dbUrl.includes("127.0.0.1:5433/othmar_test")) {
      throw new Error("Refusing E2E cleanup against a database other than isolated othmar_test.");
    }
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    try {
      if (createdTemplates) {
        await prisma.enemyTemplate.deleteMany({ where: { id: { in: [bossId, lockedBossId] } } });
      }
      await prisma.user.deleteMany({ where: { email: testEmail } });
    } finally {
      await prisma.$disconnect();
    }
  });

  test("starts an unlocked boss, replays its immutable report and claims rewards once", async ({ page }) => {
    const pageErrors: string[] = [];
    let requestKey = "";
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("request", (request) => {
      if (request.url().includes(`/api/bosses/${bossId}/start`) && request.method() === "POST") {
        requestKey = request.headers()["idempotency-key"] ?? "";
      }
    });

    await page.goto("/register");
    await page.getByLabel(/name/i).fill("Boss E2E Tester");
    await page.getByLabel(/email/i).fill(testEmail);
    await page.getByLabel(/password/i).fill(testPassword);
    await page.getByRole("button", { name: /create account|register/i }).click();
    await expect(page).toHaveURL(/\/intro|\/character\/create/);
    await page.goto("/character/create");
    await page.getByRole("textbox", { name: /character name/i }).fill(testHeroName);
    await page.getByRole("button", { name: /create character|begin|enter/i }).click();
    await expect(page).toHaveURL(/\/dashboard|\/character|\/world/);

    const dbUrl = loadTestDbUrl();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    let characterId = "";
    try {
      const character = await prisma.character.findUniqueOrThrow({ where: { name: testHeroName } });
      characterId = character.id;
      await prisma.character.update({
        where: { id: character.id },
        data: { level: 75, currentLocationSlug: "othmars-spire" },
      });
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
      const quest = await prisma.questTemplate.upsert({
        where: { slug: "main-saga-finale" },
        update: {},
        create: {
          id: "main-saga-finale",
          locationId: "othmars-spire",
          name: "Test-only Saga Finale",
          slug: "main-saga-finale",
          description: "Test-only boss access prerequisite.",
          prerequisiteIds: [],
          enemyTemplateId: bossId,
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
      await prisma.questProgress.create({
        data: {
          characterId: character.id,
          questId: quest.id,
          status: "COMPLETED",
          progress: {},
          completedAt: new Date(),
        },
      });
      const stats = {
        maxHp: 10,
        minDamage: 1,
        maxDamage: 1,
        armor: 0,
        magicalDefense: 0,
        evadeChance: 0,
        criticalChance: 0,
        criticalDamageMultiplier: 1.4,
        damageMitigation: 0,
      };
      await prisma.enemyTemplate.createMany({
        data: [
          {
            id: bossId,
            slug: bossId,
            name: "E2E Test Boss",
            description: "Test-only boss with a recorded poison and phase transition.",
            rank: "BOSS",
            archetype: "BALANCED",
            attackType: "PHYSICAL",
            minLevel: 75,
            maxLevel: 100,
            statOverrides: stats,
            rewardOverrides: { xpReward: 30, goldReward: 10 },
            abilities: [{
              id: "test-poison",
              name: "Test Poison",
              description: "Test-only: poisons the target each round.",
              activationChance: 1,
              cooldownTurns: 0,
              maxUses: 1,
              conditions: { selfHpAtMost: 0.4 },
              effect: { type: "POISON", damagePercentOfTargetMaxHp: 0.05 },
            }],
            bossPhases: [{
              id: "test-enraged",
              name: "Test Enraged Phase",
              hpAtMost: 0.4,
              damageMultiplier: 1,
              abilityIds: ["test-poison"],
            }],
            locationSlug: "othmars-spire",
            isStoryBoss: true,
            failureCooldownSeconds: 60,
            difficulty: 1,
            isActive: true,
          },
          {
            id: lockedBossId,
            slug: lockedBossId,
            name: "Locked E2E Test Boss",
            description: "Test-only level-gated boss.",
            rank: "BOSS",
            archetype: "BALANCED",
            attackType: "PHYSICAL",
            minLevel: 100,
            maxLevel: 100,
            statOverrides: stats,
            rewardOverrides: { xpReward: 1, goldReward: 1 },
            abilities: [],
            bossPhases: [],
            locationSlug: "othmars-spire",
            isStoryBoss: true,
            failureCooldownSeconds: 0,
            difficulty: 1,
            isActive: true,
          },
        ],
      });
      createdTemplates = true;
    } finally {
      await prisma.$disconnect();
    }

    await page.goto("/bosses");
    const bossCard = page.getByTestId(`boss-card-${bossId}`);
    await expect(bossCard).toBeVisible();
    await expect(bossCard.getByRole("button", { name: "Start Boss Encounter" })).toBeEnabled();
    await expect(page.getByTestId(`boss-card-${lockedBossId}`)).toContainText("Requires character level 100");

    const lockedRequest = await page.context().request.post(`/api/bosses/${lockedBossId}/start`, {
      headers: { "Idempotency-Key": crypto.randomUUID() },
      data: { encounterLevel: 75, seed: "client-controlled-seed" },
    });
    expect(lockedRequest.status()).toBe(409);
    const unknownRequest = await page.context().request.post("/api/bosses/not-a-configured-boss/start", {
      headers: { "Idempotency-Key": crypto.randomUUID() },
    });
    expect(unknownRequest.status()).toBe(404);

    await bossCard.getByRole("button", { name: "Start Boss Encounter" }).click();
    await expect(page).toHaveURL(/\/journal\/[^/]+$/);
    const report = page.getByTestId("combat-report-detail");
    await expect(report).toBeVisible();
    await report.getByRole("button", { name: "Skip to final result" }).click();
    await expect(report).toContainText("Result: VICTORY");
    await expect(report).toContainText("30 XP");
    await expect(report).toContainText("10 gold");
    expect(requestKey).toMatch(/^[0-9a-f-]{36}$/i);

    const repeatedRequest = await page.context().request.post(`/api/bosses/${bossId}/start`, {
      headers: { "Idempotency-Key": requestKey },
      data: { seed: "a-different-client-seed" },
    });
    expect(repeatedRequest.status()).toBe(200);
    const repeatedBody = await repeatedRequest.json() as { encounter: { combatId: string; replayed: boolean } };
    expect(repeatedBody.encounter).toMatchObject({ replayed: true });

    const playback = page.getByTestId("combat-playback");
    await expect(playback.locator('[data-event-type="ABILITY"]').first()).toBeVisible();
    await expect(playback.locator('[data-event-type="PHASE_CHANGE"]').first()).toBeVisible();
    await expect(playback.locator('[data-event-type="STATUS_TICK"]').first()).toBeVisible();

    await page.getByRole("button", { name: "Claim Boss Rewards" }).click();
    await expect(page.getByRole("status")).toContainText("Claimed 30 XP and 10 gold");
    await page.reload();
    await page.getByRole("button", { name: "Skip to final result" }).click();
    await expect(page.getByTestId("combat-report-detail")).toContainText("Result: VICTORY");
    await expect(page.getByRole("button", { name: "Claim Boss Rewards" })).toHaveCount(0);

    const check = new PrismaClient({ datasources: { db: { url: loadTestDbUrl() } } });
    try {
      const character = await check.character.findUniqueOrThrow({ where: { id: characterId } });
      expect(character.xp).toBe(30);
      expect(character.goldMinor).toBe(10);
      const state = await check.bossEncounterState.findUniqueOrThrow({
        where: { characterId_enemyTemplateId: { characterId, enemyTemplateId: bossId } },
      });
      expect(state.defeatedAt).not.toBeNull();
    } finally {
      await check.$disconnect();
    }

    await page.goto("/journal");
    const savedReport = page.locator(".combat-report-card").filter({ hasText: "E2E Test Boss" });
    await expect(savedReport).toBeVisible();
    await savedReport.getByRole("link", { name: "Open Combat Report" }).click();
    await page.getByRole("button", { name: "Skip to final result" }).click();
    await expect(page.getByTestId("combat-report-detail")).toContainText("Result: VICTORY");
    expect(pageErrors).toEqual([]);
  });
});
