import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import path from "node:path";

function loadLocalDbUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envFile = readFileSync(path.join(process.cwd(), ".env.local"), "utf8");
  const match = envFile.match(/^DATABASE_URL=(.+)$/m);
  if (!match) throw new Error("DATABASE_URL not found in .env.local");
  return match[1].trim().replace(/^["']|["']$/g, "");
}

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const testEmail = `e2e-${suffix}@othmar-test.invalid`;
const testPassword = "TestPassword123!";
const testHeroName = `E2EHero${suffix.slice(0, 8)}`;

test.describe.serial("Quest and Expedition E2E cycle", () => {
  test.afterAll(async () => {
    const dbUrl = loadLocalDbUrl();
    if (!dbUrl.includes("127.0.0.1:5433/othmar_dev") && !dbUrl.includes("127.0.0.1:5433/othmar_test")) {
      throw new Error("Refusing cleanup against non-local database.");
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

    // 2. Open Quests page and accept First Foray
    await page.goto("/quests");
    const firstForayCard = page.getByTestId("quest-card-first-foray");
    await expect(firstForayCard).toBeVisible();
    await expect(firstForayCard).toContainText("Available");

    const wolfHunterCard = page.getByTestId("quest-card-wolf-hunter");
    await expect(wolfHunterCard).toContainText("Locked");

    await firstForayCard.getByRole("button", { name: "Accept Quest" }).click();
    await expect(firstForayCard.getByRole("button", { name: "In Progress" })).toBeVisible();

    // Check desktop horizontal overflow on /quests
    const questsOverflowDesktop = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(questsOverflowDesktop).toBe(false);

    // 3. Open Expeditions page and start Vesperfall Road (5s duration)
    await page.goto("/expeditions");
    const shortRouteCard = page.getByTestId("expedition-card-short-route");
    await expect(shortRouteCard).toBeVisible();
    await shortRouteCard.getByRole("button", { name: "Start Expedition" }).click();

    const queue = page.getByTestId("activity-queue");
    await expect(queue).toContainText("Vesperfall Road");
    await expect(queue).toContainText("Status: ACTIVE");
    await expect(page.getByTestId("expedition-timer")).toBeVisible();

    // 4. Refresh page and verify active expedition persists
    await page.reload();
    await expect(page.getByTestId("activity-queue")).toContainText("Vesperfall Road");

    // 5. Wait for 5s encounter to resolve into COMPLETED
    await expect(page.getByTestId("activity-queue")).toContainText("Status: COMPLETED", {
      timeout: 15_000,
    });

    // 6. View Combat Report
    await page.getByTestId("activity-queue").getByRole("button", { name: "View Report" }).click();
    const report = page.getByTestId("expedition-report");
    await expect(report).toBeVisible();
    await expect(report).toContainText("VICTORY");
    await expect(report).toContainText("45 XP");
    await expect(report).toContainText("20 gold");

    // 7. Claim Expedition Reward
    await page.getByTestId("activity-queue").getByRole("button", { name: "Claim Reward" }).click();
    await expect(page.getByTestId("activity-queue")).toContainText("Reward Claimed");

    // 8. Return to Quests page, verify objective updated, and claim Quest reward
    await page.goto("/quests");
    await expect(firstForayCard).toContainText("(1 / 1)");
    await firstForayCard.getByRole("button", { name: "Claim Reward" }).click();
    await expect(firstForayCard.getByRole("button", { name: "Reward Claimed" })).toBeVisible();

    // Wolf Hunter prerequisite is now unlocked!
    await expect(wolfHunterCard).toContainText("Available");

    // 9. Verify XP & Gold in header strip (45+45 = 90 XP, 20+20 = 40 gold)
    const characterStrip = page.getByRole("group", { name: "Character summary" });
    await expect(characterStrip).toContainText("90 /");
    await expect(characterStrip).toContainText("40");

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
