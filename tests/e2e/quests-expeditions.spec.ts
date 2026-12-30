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

  test("completes full Quest -> Expedition -> Combat -> Claim -> Quest progress flow on desktop and mobile", async ({ page }) => {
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

    // Active quests appear in the Activity Log and never in Scheduled.
    const log = page.getByTestId("activity-log");
    const scheduled = page.getByTestId("scheduled-queue");
    await expect(log.locator("li")).toHaveCount(2);
    await expect(log).toContainText("Vesperfall Road");
    await expect(log).toContainText("First Foray");
    await expect(log).toContainText("Status: ACTIVE");
    await expect(scheduled).toHaveCount(0);
    await expect(page.getByTestId("expedition-timer")).toBeVisible();

    // 4. Refresh page and verify active expedition persists
    await page.reload();
    await expect(page.getByTestId("activity-log")).toContainText("Vesperfall Road");
    await expect(page.getByTestId("activity-log")).toContainText("First Foray");
    await expect(page.getByTestId("scheduled-queue")).toHaveCount(0);

    // 5. Resolve three overdue encounters using server timestamps; production timers remain unchanged.
    for (let index = 0; index < 3; index += 1) {
      await makeActiveEncounterDue();
      await page.reload();
      if (index < 2) {
        await expect(page.getByTestId("activity-log")).toContainText(`Encounter: ${index + 2} / 3`, {
          timeout: 15_000,
        });
      } else {
        await expect(page.getByTestId("activity-log")).toContainText("Status: COMPLETED", {
          timeout: 15_000,
        });
      }
    }

    // Finished unclaimed expedition and quest are both in the log; QUEUED entries are gone.
    await expect(page.getByTestId("activity-log").locator("li")).toHaveCount(2);
    await expect(page.getByTestId("scheduled-queue")).toHaveCount(0);
    const expeditionEntry = page.getByTestId("activity-log").locator("li").filter({ hasText: "Vesperfall Road" });
    await expect(expeditionEntry).toContainText("Status: COMPLETED");
    await expect(expeditionEntry).toContainText("Rewards available:");
    const questEntry = page.getByTestId("activity-log").locator("li").filter({ hasText: "First Foray" });
    await expect(questEntry).toContainText("Status: COMPLETED");

    // 6. Every offline-resolved encounter keeps a separate, ordered combat report.
    await expeditionEntry.getByRole("button", { name: "Open Result" }).click();
    const detail = page.getByTestId("activity-detail");
    await expect(detail).toContainText("Vesperfall Road");
    const encounterReportLinks = detail.getByRole("link", { name: /View Encounter \d+ Report/ });
    await expect(encounterReportLinks).toHaveCount(3);
    for (let index = 0; index < 3; index += 1) {
      await encounterReportLinks.nth(index).click();
      await expect(page).toHaveURL(/\/journal\/[^/]+$/);
      await page.getByRole("button", { name: "Skip to final result" }).click();
      await expect(page.getByTestId("combat-report-detail")).toContainText("Result: VICTORY");
      if (index < 2) {
        await page.goto("/expeditions");
        await page.getByTestId("activity-log").locator("li")
          .filter({ hasText: "Vesperfall Road" }).getByRole("button", { name: "Open Result" }).click();
      }
    }
    await page.goto("/expeditions");

    // 7. Open the finished expedition result, verify persisted playback and staged rewards before claiming.
    await page.getByTestId("activity-log").locator("li")
      .filter({ hasText: "Vesperfall Road" }).getByRole("button", { name: "Open Result" }).click();
    const resultDetail = page.getByTestId("activity-detail");
    await expect(resultDetail).toBeVisible();
    await expect(resultDetail).toContainText("VICTORY");
    const playbackLinks = resultDetail.getByRole("link", { name: /Watch Encounter \d+ Playback/ });
    await expect(playbackLinks).toHaveCount(3);
    const detailText = await resultDetail.innerText();
    const earnedRewards = detailText.match(/Rewards available:\s*(\d+) XP\s*·\s*(\d+) gold/);
    expect(earnedRewards).not.toBeNull();
    const expeditionXp = Number(earnedRewards![1]);
    const expeditionGold = Number(earnedRewards![2]);
    expect(expeditionXp).toBe(85);
    expect(expeditionGold).toBe(36);
    // Rewards remain staged until the player claims them.
    expect(await readCharacterTotals()).toEqual(startingTotals);
    await page.reload();
    await expect(page.getByTestId("activity-log")).toContainText("Status: COMPLETED");
    expect(await readCharacterTotals()).toEqual(startingTotals);

    // Claiming the expedition removes only that log entry, credits pending rewards and delivers items.
    await page.getByTestId("activity-log").locator("li")
      .filter({ hasText: "Vesperfall Road" }).getByRole("button", { name: "Open Result" }).click();
    await page.getByTestId("claim-activity-reward").click();
    await expect(page.getByTestId("activity-log").locator("li")).toHaveCount(1);
    await expect(page.getByTestId("activity-log")).toContainText("First Foray");
    await expect(page.getByTestId("activity-log")).not.toContainText("Vesperfall Road");
    const totalsAfterExpedition = await readCharacterTotals();
    expect(totalsAfterExpedition.totalXp - startingTotals.totalXp).toBe(expeditionXp);
    expect(totalsAfterExpedition.goldMinor - startingTotals.goldMinor).toBe(expeditionGold);
    await page.reload();
    await expect(page.getByTestId("activity-log").locator("li")).toHaveCount(1);
    await expect(page.getByTestId("activity-log")).toContainText("First Foray");
    expect(await readCharacterTotals()).toEqual(totalsAfterExpedition);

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
    await page.goto("/expeditions");
    await expect(page.getByTestId("activity-log")).toHaveCount(0);
    await expect(page.getByText("No running or unclaimed activities.")).toBeVisible();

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

  test("travels to unlocked locations, rejects locked locations and returns to previously unlocked locations", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(testEmail);
    await page.getByLabel(/password/i).fill(testPassword);
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).not.toHaveURL(/\/login/);

    const dbUrl = loadLocalDbUrl();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    try {
      const character = await prisma.character.findUniqueOrThrow({ where: { name: testHeroName } });
      const travelQuest = await prisma.questTemplate.findUniqueOrThrow({ where: { slug: "travel-mirewatch" } });
      await prisma.character.update({ where: { id: character.id }, data: { level: 12 } });
      await prisma.questProgress.upsert({
        where: { characterId_questId: { characterId: character.id, questId: travelQuest.id } },
        update: { status: "COMPLETED", completedAt: new Date() },
        create: {
          characterId: character.id,
          questId: travelQuest.id,
          status: "COMPLETED",
          progress: { "0": 1 },
          completedAt: new Date(),
        },
      });
    } finally {
      await prisma.$disconnect();
    }

    await page.goto("/world");
    await expect(page.locator("button.world-location")).toHaveCount(9);
    await page.getByRole("button", { name: "Othmar's Spire, locked" }).click();
    await expect(page.getByRole("button", { name: "Location Locked" })).toBeVisible();
    const lockedResponse = await page.request.post("/api/world/locations/othmars-spire/enter", {
      timeout: 15_000,
    });
    expect(lockedResponse.status()).toBe(403);
    await page.getByRole("button", { name: "Close location preview" }).click();

    await page.getByRole("button", { name: "Mirewatch, unlocked" }).click();
    await page.getByRole("button", { name: "Enter Location" }).click();
    await expect(page).toHaveURL(/\/world\/mirewatch/);
    await page.goto("/world");
    await page.getByRole("button", { name: "Vesperfall, unlocked" }).click();
    await page.getByRole("button", { name: "Enter Location" }).click();
    await expect(page).toHaveURL(/\/world\/vesperfall/);
    await page.goto("/arena");
    await expect(page.getByRole("heading", { name: "Arena Locked" })).toBeVisible();
    await page.goto("/world");
    await page.getByRole("button", { name: "Mirewatch, unlocked" }).click();
    await page.getByRole("button", { name: "Enter Location" }).click();
    await expect(page).toHaveURL(/\/world\/mirewatch/);
    const p1DbUrl = loadLocalDbUrl();
    const p1Prisma = new PrismaClient({ datasources: { db: { url: p1DbUrl } } });
    let p1CharacterId = "";
    try {
      const character = await p1Prisma.character.findUniqueOrThrow({ where: { name: testHeroName } });
      p1CharacterId = character.id;
      const q6 = await p1Prisma.questTemplate.findUniqueOrThrow({ where: { slug: "mirewatch-q6" } });
      await p1Prisma.character.update({ where: { id: character.id }, data: { level: 12 } });
      await p1Prisma.questProgress.upsert({
        where: { characterId_questId: { characterId: character.id, questId: q6.id } },
        update: { status: "COMPLETED", completedAt: new Date() },
        create: {
          characterId: character.id,
          questId: q6.id,
          status: "COMPLETED",
          progress: { "0": 1 },
          completedAt: new Date(),
        },
      });
    } finally {
      await p1Prisma.$disconnect();
    }
    await page.goto("/quests");
    const p1Card = page.getByTestId("quest-card-p1");
    await expect(p1Card).toBeVisible();
    await expect(p1Card).toContainText("Available");
    await p1Card.getByRole("button", { name: "Accept Quest" }).click();
    await expect(p1Card.getByRole("button", { name: "In Progress" })).toBeVisible();
    const p1CompletionPrisma = new PrismaClient({ datasources: { db: { url: p1DbUrl } } });
    try {
      const p1Quest = await p1CompletionPrisma.questTemplate.findUniqueOrThrow({ where: { slug: "p1" } });
      await p1CompletionPrisma.questProgress.upsert({
        where: { characterId_questId: { characterId: p1CharacterId, questId: p1Quest.id } },
        update: { status: "COMPLETED", completedAt: new Date() },
        create: {
          characterId: p1CharacterId,
          questId: p1Quest.id,
          status: "COMPLETED",
          progress: { "0": 1 },
          completedAt: new Date(),
        },
      });
      const pit = await p1CompletionPrisma.location.findUniqueOrThrow({ where: { slug: "pit-of-oaths" } });
      await p1CompletionPrisma.characterLocationUnlock.upsert({
        where: { characterId_locationId: { characterId: p1CharacterId, locationId: pit.id } },
        create: { characterId: p1CharacterId, locationId: pit.id },
        update: {},
      });
    } finally {
      await p1CompletionPrisma.$disconnect();
    }
    await page.goto("/arena");
    await expect(page.getByRole("heading", { name: "Arena" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "PvP opponent selection is not implemented yet" })).toBeVisible();
    const worldApi = await page.request.get("/api/world/locations");
    expect(worldApi.status()).toBe(200);
    const worldBody = await worldApi.json();
    expect(worldBody.locations.find((location: { id: string }) => location.id === "mirewatch")).toMatchObject({
      unlocked: true,
    });
    const restoreDbUrl = loadLocalDbUrl();
    const restorePrisma = new PrismaClient({ datasources: { db: { url: restoreDbUrl } } });
    try {
      const character = await restorePrisma.character.findUniqueOrThrow({ where: { name: testHeroName } });
      await restorePrisma.character.update({
        where: { id: character.id },
        data: { level: 1, currentLocationSlug: "vesperfall" },
      });
      await restorePrisma.questProgress.deleteMany({
        where: {
          characterId: character.id,
          quest: { slug: "travel-mirewatch" },
          status: "COMPLETED",
        },
      });
      await restorePrisma.questProgress.deleteMany({
        where: {
          characterId: character.id,
          quest: { slug: "mirewatch-q6" },
        },
      });
      await restorePrisma.questProgress.deleteMany({
        where: {
          characterId: character.id,
          quest: { slug: "p1" },
        },
      });
    } finally {
      await restorePrisma.$disconnect();
    }
  });

  test("persists the healing threshold, reorders and cancels queued entries, and blocks active changes", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(testEmail);
    await page.getByLabel(/password/i).fill(testPassword);
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).not.toHaveURL(/\/login/);

    await page.goto("/expeditions");
    await expect(page.getByTestId("expedition-card-short-route")).toBeVisible();
    await expect(page.getByTestId("healing-threshold-value")).toContainText("40% HP or less");
    await page.getByTestId("healing-threshold-input").fill("60");
    await page.getByTestId("healing-threshold-save").click();
    await expect(page.getByTestId("healing-threshold-value")).toContainText("60% HP or less");
    await page.reload();
    await expect(page.getByTestId("healing-threshold-value")).toContainText("60% HP or less");
    const thresholdResponse = await page.request.get("/api/activities");
    expect(thresholdResponse.status()).toBe(200);
    expect(await thresholdResponse.json()).toMatchObject({ healingThreshold: 0.6 });

    // Accept a quest, start an expedition, and queue one expedition.
    await page.goto("/quests");
    await page.getByTestId("quest-card-wolf-hunter").getByRole("button", { name: "Accept Quest" }).click();
    await expect(page.getByTestId("quest-card-wolf-hunter").getByRole("button", { name: "In Progress" })).toBeVisible();

    await page.goto("/expeditions");
    await page.getByTestId("expedition-card-short-route").getByRole("button", { name: "Start Expedition" }).click();
    await expect(page.getByTestId("activity-log")).toContainText("Vesperfall Road");
    await page.getByTestId("expedition-card-rat-burrow").getByRole("button", { name: "Start Expedition" }).click();
    await expect(page.getByTestId("scheduled-queue")).toContainText("Ashen Rat Burrow");

    const logItems = page.getByTestId("activity-log").locator("li");
    const scheduledItems = page.getByTestId("scheduled-queue").locator("li");
    await expect(logItems).toHaveCount(2);
    await expect(scheduledItems).toHaveCount(1);
    const namesBefore = await scheduledItems.locator("strong").allTextContents();
    expect(namesBefore).toEqual(["Ashen Rat Burrow"]);
    const apiState = await (await page.request.get("/api/activities")).json();
    const ratBurrow = apiState.scheduled.find((entry: { name: string }) => entry.name === "Ashen Rat Burrow");
    expect(ratBurrow).toBeDefined();
    expect(apiState.scheduled.find((entry: { name: string }) => entry.name === "Wolf Hunter")).toBeUndefined();

    const activeItem = logItems.filter({ hasText: "Vesperfall Road" }).filter({ hasText: "Status: ACTIVE" });
    await expect(activeItem).toContainText("Status: ACTIVE");
    await expect(activeItem.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await expect(activeItem.getByRole("button", { name: /Move .* up|Move .* down/ })).toHaveCount(0);
    const activeEntry = apiState.log.find((entry: { status: string; activityType: string }) =>
      entry.status === "ACTIVE" && entry.activityType === "EXPEDITION",
    );
    const blockedCancel = await page.request.post("/api/activities", {
      data: { action: "cancel", entryId: activeEntry.id },
    });

    expect(blockedCancel.status()).toBe(409);
    const blockedReorder = await page.request.post("/api/activities", {
      data: { action: "reorder", entryId: activeEntry.id, position: 0 },
    });
    expect(blockedReorder.status()).toBe(409);

    const activeQuest = logItems.filter({ hasText: "Wolf Hunter" }).filter({ hasText: "Status: ACTIVE" });
    await expect(activeQuest.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await expect(activeQuest.getByRole("button", { name: /Move .* up|Move .* down/ })).toHaveCount(0);
    const activeQuestEntry = apiState.log.find((entry: { status: string; activityType: string }) =>
      entry.status === "ACTIVE" && entry.activityType === "QUEST",
    );
    expect((await page.request.post("/api/activities", {
      data: { action: "cancel", entryId: activeQuestEntry.id },
    })).status()).toBe(409);
    expect((await page.request.post("/api/activities", {
      data: { action: "reorder", entryId: activeQuestEntry.id, position: 0 },
    })).status()).toBe(409);

    await scheduledItems.filter({ hasText: "Ashen Rat Burrow" }).getByRole("button", { name: "Cancel" }).click();
    await expect(scheduledItems).toHaveCount(0);
    await expect(page.getByTestId("activity-log")).toContainText("Wolf Hunter");
    await page.reload();
    await expect(scheduledItems).toHaveCount(0);
    await expect(page.getByTestId("activity-log")).toContainText("Wolf Hunter");
    await expect(page.getByTestId("healing-threshold-value")).toContainText("60% HP or less");
  });

  test("displays and reserves expedition energy, refunds cancellation, and refreshes it", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(testEmail);
    await page.getByLabel(/password/i).fill(testPassword);
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).not.toHaveURL(/\/login/);

    const dbUrl = loadLocalDbUrl();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const character = await prisma.character.findFirstOrThrow({ where: { user: { email: testEmail } } });
    const dayKey = new Date().toISOString().slice(0, 10);
    await prisma.activityQueueEntry.deleteMany({ where: { characterId: character.id } });
    await prisma.expeditionInstance.deleteMany({ where: { characterId: character.id } });
    await prisma.characterExpeditionEnergy.deleteMany({ where: { characterId: character.id } });
    await prisma.characterExpeditionEnergy.create({
      data: { characterId: character.id, dayKey, available: 100, consumed: 0, reserved: 0, refreshCount: 0 },
    });
    await prisma.character.update({
      where: { id: character.id },
      data: { level: 1, ashSeals: BigInt(2), currentLocationSlug: "vesperfall" },
    });
    await prisma.$disconnect();

    await page.goto("/expeditions");
    await expect(page.getByTestId("expedition-energy")).toContainText("100/100");
    await expect(page.getByTestId("expedition-energy")).toContainText("VERY HARD 40");
    const easyCard = page.getByTestId(/expedition-card-/).first();
    await easyCard.getByLabel(/difficulty/i).selectOption("EASY");
    await expect(easyCard.getByTestId(/expedition-cost-/)).toContainText("10");

    await easyCard.getByRole("button", { name: "Start Expedition" }).click();
    await expect(page.getByTestId("expedition-energy")).toContainText("90/100");
    await easyCard.getByLabel(/difficulty/i).selectOption("HARD");
    await easyCard.getByRole("button", { name: "Start Expedition" }).click();
    await expect(page.getByTestId("expedition-energy")).toContainText("60/100");
    await page.getByTestId("scheduled-queue").getByRole("button", { name: "Cancel" }).first().click();
    await expect(page.getByTestId("expedition-energy")).toContainText("90/100");

    const refreshPrisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    await refreshPrisma.activityQueueEntry.deleteMany({ where: { characterId: character.id } });
    await refreshPrisma.expeditionInstance.deleteMany({ where: { characterId: character.id } });
    await refreshPrisma.characterExpeditionEnergy.update({
      where: { characterId_dayKey: { characterId: character.id, dayKey } },
      data: { available: 30, consumed: 40, reserved: 30, refreshCount: 0 },
    });
    await refreshPrisma.activityQueueEntry.create({
      data: {
        characterId: character.id,
        activityType: "EXPEDITION",
        activityId: "short-route",
        difficulty: "NORMAL",
        position: 1,
        status: "QUEUED",
        reservedEnergy: 30,
        energyDayKey: dayKey,
        energyConsumed: false,
        energyRefunded: false,
      },
    });
    await refreshPrisma.$disconnect();
    await page.reload();
    await page.getByRole("button", { name: "Refresh Energy" }).click();
    await expect(page.getByTestId("expedition-energy")).toContainText("100/100");

    const insufficientPrisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    await insufficientPrisma.activityQueueEntry.deleteMany({ where: { characterId: character.id } });
    await insufficientPrisma.characterExpeditionEnergy.update({
      where: { characterId_dayKey: { characterId: character.id, dayKey } },
      data: { available: 10, consumed: 90, reserved: 0, refreshCount: 0 },
    });
    await insufficientPrisma.$disconnect();
    await page.reload();
    await page.getByTestId(/expedition-card-/).first().getByLabel(/difficulty/i).selectOption("HARD");
    await expect(page.getByTestId(/expedition-card-/).first().getByRole("button", { name: "Start Expedition" })).toBeDisabled();
  });

  test("displays server-priced cooldown skipping and advances an active encounter", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(testEmail);
    await page.getByLabel(/password/i).fill(testPassword);
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).not.toHaveURL(/\/login/);

    const dbUrl = loadLocalDbUrl();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const character = await prisma.character.findFirstOrThrow({ where: { user: { email: testEmail } } });
    await prisma.activityQueueEntry.deleteMany({ where: { characterId: character.id } });
    await prisma.expeditionInstance.deleteMany({ where: { characterId: character.id } });
    const cooldownDayKey = new Date().toISOString().slice(0, 10);
    await prisma.characterExpeditionEnergy.deleteMany({ where: { characterId: character.id } });
    await prisma.characterExpeditionEnergy.create({
      data: { characterId: character.id, dayKey: cooldownDayKey, available: 100, consumed: 0, reserved: 0, refreshCount: 0 },
    });
    await prisma.character.update({
      where: { id: character.id },
      data: { ashSeals: BigInt(100), currentLocationSlug: "vesperfall" },
    });
    await prisma.$disconnect();

    await page.goto("/expeditions");
    const scheduleResponse = await page.request.post("/api/activities", {
      data: {
        action: "schedule",
        activityType: "EXPEDITION",
        activityId: "short-route",
        difficulty: "NORMAL",
      },
    });
    expect(scheduleResponse.status()).toBe(200);

    const setupPrisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const instance = await setupPrisma.expeditionInstance.findFirstOrThrow({
      where: { characterId: character.id, status: "ACTIVE" },
    });
    const future = new Date(Date.now() + 301_000);
    await setupPrisma.$transaction([
      setupPrisma.expeditionInstance.update({
        where: { id: instance.id },
        data: { nextEncounterAt: future },
      }),
      setupPrisma.expeditionEncounter.updateMany({
        where: { expeditionId: instance.id, index: instance.currentEncounterIndex },
        data: { scheduledAt: future },
      }),
    ]);
    await setupPrisma.$disconnect();

    await page.reload();
    await page.getByTestId("activity-log").getByRole("button", { name: /Skip Cooldown \([1-9][0-9]* Ash Seals\)/ }).click();
    await expect(page.getByTestId("activity-log").getByRole("button", { name: /Skip Cooldown/ })).toHaveCount(0);
  });

  test("browses merchant stock, purchases an offer and rerolls with Ash Seals", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(testEmail);
    await page.getByLabel(/password/i).fill(testPassword);
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).not.toHaveURL(/\/login/);
    const dbUrl = loadLocalDbUrl();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    try {
      const character = await prisma.character.findUniqueOrThrow({ where: { name: testHeroName } });
      await prisma.character.update({
        where: { id: character.id },
        data: { level: 1, goldMinor: 5000, ashSeals: 3, currentLocationSlug: "vesperfall" },
      });
    } finally {
      await prisma.$disconnect();
    }
    await page.goto("/shop");
    const merchantHeading = page.getByRole("heading", { name: "Vesperfall Blacksmith" });
    await expect(merchantHeading).toBeVisible();
    const merchantSection = merchantHeading.locator("xpath=..");
    await expect(merchantSection.locator("article.shop-item")).toHaveCount(8);
    await merchantSection.locator("article.shop-item").first().getByRole("button", { name: "Purchase" }).click();
    await expect(merchantSection.locator("article.shop-item")).toHaveCount(8);
    await merchantSection.getByRole("button", { name: "Reroll all 8 offers" }).click();
    await expect(merchantSection.getByText("Ash Seals: 2")).toBeVisible();
    await merchantSection.getByRole("button", { name: "Reroll all 8 offers" }).click();
    await expect(merchantSection.getByText("Ash Seals: 0")).toBeVisible();
  });
});
