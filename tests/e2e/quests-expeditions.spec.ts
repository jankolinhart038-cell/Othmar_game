import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import path from "node:path";

function loadLocalDbUrl() {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const envFile = readFileSync(path.join(process.cwd(), ".env.test.local"), "utf8");
  const match = envFile.match(/^TEST_DATABASE_URL=(.+)$/m);
  if (!match) throw new Error("TEST_DATABASE_URL not found in .env.test.local");
  return match[1].trim().replace(/^["']|["']$/g, "");
}

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const testEmail = `e2e-${suffix}@othmar-test.invalid`;
const testPassword = "TestPassword123!";
const testHeroName = `E2EHero${suffix.slice(0, 8)}`;

async function makeActiveEncounterDue() {
  const dbUrl = loadLocalDbUrl();
  if (!dbUrl.includes("127.0.0.1:5433/othmar_test")) {
    throw new Error("Refusing Playwright clock adjustment outside isolated othmar_test.");
  }
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  try {
    const character = await prisma.character.findFirstOrThrow({
      where: { user: { email: testEmail } },
    });
    const expedition = await prisma.expeditionInstance.findFirstOrThrow({
      where: { characterId: character.id, status: "ACTIVE" },
    });
    const dueAt = new Date(Date.now() - 1_000);
    await prisma.$transaction([
      prisma.expeditionInstance.update({
        where: { id: expedition.id },
        data: { nextEncounterAt: dueAt },
      }),
      prisma.expeditionEncounter.updateMany({
        where: { expeditionId: expedition.id, index: expedition.currentEncounterIndex },
        data: { scheduledAt: dueAt },
      }),
    ]);
  } finally {
    await prisma.$disconnect();
  }
}

async function readCharacterTotals() {
  const dbUrl = loadLocalDbUrl();
  if (!dbUrl.includes("127.0.0.1:5433/othmar_test")) {
    throw new Error("Refusing E2E reward verification outside isolated othmar_test.");
  }
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  try {
    const character = await prisma.character.findFirstOrThrow({
      where: { user: { email: testEmail } },
    });
    const xpEvents = await prisma.characterEvent.findMany({
      where: { characterId: character.id, type: "XP_GRANTED" },
      select: { payload: true },
    });
    const totalXp = xpEvents.reduce((sum, event) => {
      const payload = event.payload as { xpReward?: number };
      return sum + (payload.xpReward ?? 0);
    }, 0);
    return { totalXp, goldMinor: character.goldMinor };
  } finally {
    await prisma.$disconnect();
  }
}

async function configureExpeditionFixture() {
  const dbUrl = loadLocalDbUrl();
  if (!dbUrl.includes("127.0.0.1:5433/othmar_test")) {
    throw new Error("Refusing E2E fixture setup outside isolated othmar_test.");
  }
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  try {
    const updated = await prisma.expeditionTemplate.updateMany({
      where: { slug: "short-route", location: { slug: "vesperfall" } },
      data: {
        allowedEnemyIds: ["ashen-rat"],
        allowedRanks: ["NORMAL"],
        rankWeights: { NORMAL: 1, ELITE: 0 },
        minLevel: 1,
        maxLevel: 10,
        enemyMinLevel: 1,
        enemyMaxLevel: 10,
        encounterCount: 3,
        encounterDurationByRank: { NORMAL: 60 },
        rewards: {
          xpPerEnemy: 20,
          goldPerEnemy: 8,
          itemDrops: [{ templateId: "iron-sword", rarity: "COMMON", quantity: 1, chance: 1 }],
        },
        completionBonus: { xp: 25, gold: 12, items: [] },
      },
    });
    if (updated.count !== 1) throw new Error("The deterministic Vesperfall test route is unavailable.");
    const location = await prisma.location.findUniqueOrThrow({
      where: { slug: "vesperfall" },
      select: { id: true },
    });
    await prisma.expeditionTemplate.updateMany({
      where: {
        locationId: location.id,
        slug: { notIn: ["short-route", "ashen-patrol", "rat-burrow", "road-watch"] },
      },
      data: { isActive: false },
    });
  } finally {
    await prisma.$disconnect();
  }
}

test.describe.serial("Quest and Expedition E2E cycle", () => {
  test.afterAll(async () => {
    const dbUrl = loadLocalDbUrl();
    if (!dbUrl.includes("127.0.0.1:5433/othmar_test")) {
      throw new Error("Refusing E2E cleanup against a database other than isolated othmar_test.");
    }
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    try {
      await prisma.user.deleteMany({ where: { email: testEmail } });
    } finally {
      await prisma.$disconnect();
    }
  });

  test("rejects unauthenticated access to activities API and quests page", async ({ page, request }) => {
    const apiResponse = await request.get("/api/activities");
    expect(apiResponse.status()).toBe(401);

    await page.goto("/quests");
    await expect(page).toHaveURL(/\/login/);
  });

  test("completes full Quest -> Expedition -> Combat -> Reward -> Quest progress flow on desktop and mobile", async ({ page }) => {
    const pageErrors: string[] = [];
    const failedApiResponses: string[] = [];

    page.on("pageerror", (error) => {
      pageErrors.push(error.message);
    });
    page.on("response", (response) => {
      if (response.url().includes("/api/") && response.status() >= 400) {
        failedApiResponses.push(`${response.status()} ${response.url()}`);
      }
    });

    // 1. Register and create character
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/register");
    await page.getByLabel(/name/i).fill("E2E Tester");
    await page.getByLabel(/email/i).fill(testEmail);
    await page.getByLabel(/password/i).fill(testPassword);
    await page.getByRole("button", { name: /create account|register/i }).click();
    await expect(page).toHaveURL(/\/intro|\/character\/create/);

    await page.goto("/character/create");
    await page.getByRole("textbox", { name: /character name/i }).fill(testHeroName);
    await page.getByRole("button", { name: /create character|begin|enter/i }).click();
    await expect(page).toHaveURL(/\/dashboard|\/character|\/world/);
    await configureExpeditionFixture();

    for (const payload of [
      { templateId: "ashen-rat", encounterLevel: 1, seed: "client-seed-one" },
      { templateId: "lord-of-haze", encounterLevel: 100, seed: "client-seed-two" },
    ]) {
      const response = await page.context().request.post("/api/combat", { data: payload });
      expect(response.status()).toBe(403);
      expect(await response.json()).toMatchObject({
        message: "Combat must be started through an authorized expedition.",
      });
    }

    // 2. Open Quests page and accept First Foray
    await page.goto("/quests");
    const firstForayCard = page.getByTestId("quest-card-first-foray");
    await expect(firstForayCard).toBeVisible();
    await expect(firstForayCard).toContainText("Available");

    const wolfHunterCard = page.getByTestId("quest-card-wolf-hunter");
    await expect(wolfHunterCard).toContainText("Locked");

    await firstForayCard.getByRole("button", { name: "Accept Quest" }).click();
    await expect(firstForayCard.getByRole("button", { name: "In Progress" })).toBeVisible();
    const startingTotals = await readCharacterTotals();

    // Check desktop horizontal overflow on /quests
    const questsOverflowDesktop = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(questsOverflowDesktop).toBe(false);

    // 3. Open Expeditions page and verify selectable difficulty profiles.
    await page.goto("/expeditions");
    const shortRouteCard = page.getByTestId("expedition-card-short-route");
    await expect(shortRouteCard).toBeVisible();
    const offerCards = page.locator('[data-testid^="expedition-card-"]');
    await expect(offerCards).toHaveCount(3);
    await expect(page.getByText("This location does not have enough configured expedition offers.", { exact: true })).toHaveCount(0);
    const difficultySelect = shortRouteCard.getByLabel("Difficulty for Vesperfall Road");
    await expect(difficultySelect.locator("option")).toHaveText([
      "EASY",
      "NORMAL",
      "HARD",
      "VERY HARD",
    ]);
    await difficultySelect.selectOption("NORMAL");
    const offeredExpeditions = await page.locator('[data-testid^="expedition-card-"] h3').allTextContents();
    await page.reload();
    await expect(page.getByTestId("expedition-card-short-route")).toBeVisible();
    expect(await page.locator('[data-testid^="expedition-card-"] h3').allTextContents()).toEqual(offeredExpeditions);
    await shortRouteCard.getByRole("button", { name: "Start Expedition" }).click();

    const queue = page.getByTestId("activity-queue");
    await expect(queue).toContainText("Vesperfall Road");
    await expect(queue).toContainText("Status: ACTIVE");
    await expect(page.getByTestId("expedition-timer")).toBeVisible();

    // 4. Refresh page and verify active expedition persists
    await page.reload();
    await expect(page.getByTestId("activity-queue")).toContainText("Vesperfall Road");

    // Move the isolated test DB timestamp forward; production timers remain unchanged.
    // 5. Resolve three overdue encounters using server timestamps; production timers remain unchanged.
    for (let index = 0; index < 3; index += 1) {
      await makeActiveEncounterDue();
      await page.reload();
      if (index < 2) {
        await expect(page.getByTestId("activity-queue")).toContainText(`Encounter: ${index + 2} / 3`, {
          timeout: 15_000,
        });
      } else {
        await expect(page.getByTestId("activity-queue")).toContainText("Status: COMPLETED", {
          timeout: 15_000,
        });
      }
    }

    // 6. Every offline-resolved encounter keeps a separate, ordered combat report.
    const encounterReportLinks = page.getByRole("link", { name: /View Encounter \d+ Report/ });
    await expect(encounterReportLinks).toHaveCount(3);
    for (let index = 0; index < 3; index += 1) {
      await encounterReportLinks.nth(index).click();
      await expect(page).toHaveURL(/\/journal\/[^/]+$/);
      await page.getByRole("button", { name: "Skip to final result" }).click();
      await expect(page.getByTestId("combat-report-detail")).toContainText("Result: VICTORY");
      if (index < 2) await page.goto("/expeditions");
    }
    await page.goto("/expeditions");

    // 7. View the expedition summary report
    await page.getByTestId("activity-queue").getByRole("button", { name: "View Report" }).click();
    const report = page.getByTestId("expedition-report");
    await expect(report).toBeVisible();
    await expect(report).toContainText("VICTORY");
    const playbackLinks = report.getByRole("link", { name: /Watch Encounter \d+ Playback/ });
    await expect(playbackLinks).toHaveCount(3);
    const reportText = await report.innerText();
    const earnedRewards = reportText.match(/Earned:\s*(\d+) XP\s*·\s*(\d+) gold/);
    expect(earnedRewards).not.toBeNull();
    const expeditionXp = Number(earnedRewards![1]);
    const expeditionGold = Number(earnedRewards![2]);
    expect(expeditionXp).toBeGreaterThan(0);
    expect(expeditionGold).toBeGreaterThan(0);
    const totalsAfterExpedition = await readCharacterTotals();
    expect(totalsAfterExpedition.totalXp - startingTotals.totalXp).toBe(expeditionXp);
    expect(totalsAfterExpedition.goldMinor - startingTotals.goldMinor).toBe(expeditionGold);
    await page.reload();
    await expect(page.getByTestId("activity-queue")).toContainText("Status: COMPLETED");
    expect(await readCharacterTotals()).toEqual(totalsAfterExpedition);

    // XP and gold are credited per encounter; an available item is delivered immediately.
    await expect(page.getByTestId("activity-queue")).toContainText("Items delivered or none pending");
    await expect(page.getByTestId("activity-queue").getByRole("button", { name: "Claim Reward" })).toHaveCount(0);

    // 8. Return to Quests page, verify objective updated, and claim Quest reward
    await page.goto("/quests");
    await expect(firstForayCard).toContainText("(1 / 1)");
    await firstForayCard.getByRole("button", { name: "Claim Reward" }).click();
    await expect(firstForayCard.getByRole("button", { name: "Reward Claimed" })).toBeVisible();

    // Wolf Hunter prerequisite is now unlocked!
    await expect(wolfHunterCard).toContainText("Available");

    // The expedition and quest rewards are reflected in the persisted character totals.
    const totalsAfterQuest = await readCharacterTotals();
    expect(totalsAfterQuest.totalXp - startingTotals.totalXp).toBe(expeditionXp + 45);
    expect(totalsAfterQuest.goldMinor - startingTotals.goldMinor).toBe(expeditionGold + 20);

    await page.reload();
    expect(await readCharacterTotals()).toEqual(totalsAfterQuest);

    // 10. Verify items in Inventory
    await page.goto("/inventory");
    await expect(page.locator("main")).toContainText("Iron Sword");
    await expect(page.locator("main")).toContainText("Crimson Tonic");

    // 11. Mobile viewport check (no horizontal overflow)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/expeditions");
    await expect(page.getByTestId("expedition-card-short-route")).toBeVisible();
    const expOverflowMobile = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(expOverflowMobile).toBe(false);

    await page.goto("/quests");
    await expect(page.getByTestId("quest-card-first-foray")).toBeVisible();
    const questsOverflowMobile = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(questsOverflowMobile).toBe(false);

    expect(pageErrors).toEqual([]);
    expect(failedApiResponses).toEqual([]);
  });
});
