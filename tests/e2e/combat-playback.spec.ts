import { expect, test } from "@playwright/test";
import { Prisma, PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import path from "node:path";

function loadTestDbUrl() {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const envFile = readFileSync(path.join(process.cwd(), ".env.test.local"), "utf8");
  const match = envFile.match(/^TEST_DATABASE_URL=(.+)$/m);
  if (!match) throw new Error("TEST_DATABASE_URL not found in .env.test.local");
  return match[1].trim().replace(/^["']|["']$/g, "");
}

function assertIsolatedTestDatabase(dbUrl: string) {
  if (!dbUrl.includes("127.0.0.1:5433/othmar_test")) {
    throw new Error("Refusing playback fixture access outside isolated othmar_test.");
  }
}

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const testEmail = `playback-${suffix}@othmar-test.invalid`;
const testPassword = "TestPassword123!";
const heroName = `PlaybackHero${suffix.slice(0, 8)}`;
const reportId = `playback-report-${suffix}`;
const appearance = {
  version: 1,
  headShape: "balanced",
  eyeColor: "ice-blue",
  hairStyle: "close-cropped",
  facialHair: "none",
  skinTone: "stone-grey",
  runePattern: "sealed-band",
  runeColor: "ice-blue",
  boneGrowths: "none",
  scars: "none",
};

const player = {
  id: "playback-player",
  name: heroName,
  maximumHp: 100,
  remainingHp: 100,
  strength: 12,
  agility: 10,
  intelligence: 10,
  endurance: 12,
  luck: 10,
  weapon: {
    templateId: "iron-sword",
    name: "Iron Sword",
    damageType: "PHYSICAL",
    primaryAttribute: "strength",
    minDamage: 24,
    maxDamage: 34,
    imagePath: "/assets/weapons/sword0.png",
  },
  visuals: { kind: "PLAYER", race: "VALKOR", appearance },
  armor: 0,
  magicalDefense: 0,
  evadeChance: 0,
  criticalChance: 0,
  criticalDamageMultiplier: 1.4,
  damageMitigation: 0,
  physicalArmorPenetration: 0,
  magicalDefensePenetration: 0,
};

const wolf = {
  id: "playback-wolf",
  name: "Alpha Wolf",
  maximumHp: 60,
  remainingHp: 60,
  strength: 10,
  agility: 10,
  intelligence: 10,
  endurance: 10,
  luck: 10,
  weapon: null,
  visuals: {
    kind: "ENEMY",
    imagePath: "/assets/enemies/wolf.jpeg",
    weaponImagePath: null,
    archetype: "BEAST",
  },
  directAttack: { attackType: "PHYSICAL", minDamage: 8, maxDamage: 8 },
  enemyMetadata: {
    templateId: "alpha-wolf",
    templateVersion: 1,
    generatorVersion: "fixture",
    encounterLevel: 1,
    rank: "ELITE",
    archetype: "BEAST",
    generationSeed: "server-fixture",
  },
  armor: 0,
  magicalDefense: 0,
  evadeChance: 0,
  criticalChance: 0,
  criticalDamageMultiplier: 1.4,
  damageMitigation: 0,
  physicalArmorPenetration: 0,
  magicalDefensePenetration: 0,
};

const combatLog = [
  {
    eventType: "ATTACK",
    turnNumber: 1,
    roundNumber: 1,
    attackerId: player.id,
    defenderId: wolf.id,
    actionType: "CRITICAL",
    baseDamage: 10,
    offensiveDamage: 15,
    wasEvaded: false,
    wasCritical: true,
    criticalMultiplier: 1.5,
    defenseReduction: 0,
    mitigationReduction: 0,
    finalDamage: 15,
    defenderRemainingHp: 45,
    abilityIds: [],
    damageMultiplier: 1,
  },
  {
    eventType: "ATTACK",
    turnNumber: 2,
    roundNumber: 1,
    attackerId: wolf.id,
    defenderId: player.id,
    actionType: "EVADE",
    baseDamage: 8,
    offensiveDamage: 8,
    wasEvaded: true,
    wasCritical: false,
    criticalMultiplier: 1,
    defenseReduction: 0,
    mitigationReduction: 0,
    finalDamage: 0,
    defenderRemainingHp: 100,
    abilityIds: [],
    damageMultiplier: 1,
  },
  {
    eventType: "STATUS_TICK",
    turnNumber: 3,
    roundNumber: 2,
    actorId: wolf.id,
    targetId: player.id,
    abilityId: "test-poison",
    abilityName: "Poison",
    damage: 4,
    targetRemainingHp: 96,
  },
  {
    eventType: "ATTACK",
    turnNumber: 4,
    roundNumber: 2,
    attackerId: player.id,
    defenderId: wolf.id,
    actionType: "HIT",
    baseDamage: 5,
    offensiveDamage: 5,
    wasEvaded: false,
    wasCritical: false,
    criticalMultiplier: 1,
    defenseReduction: 0,
    mitigationReduction: 0,
    finalDamage: 5,
    defenderRemainingHp: 40,
    abilityIds: [],
    damageMultiplier: 1,
  },
  {
    eventType: "ABILITY",
    turnNumber: 5,
    roundNumber: 3,
    actorId: wolf.id,
    targetId: player.id,
    abilityId: "venom-call",
    abilityName: "Venom Call",
    description: "Releases a toxic cloud.",
    effect: { type: "POISON", damagePercentOfTargetMaxHp: 0.05 },
  },
  {
    eventType: "PHASE_CHANGE",
    turnNumber: 5,
    roundNumber: 3,
    combatantId: wolf.id,
    phaseId: "enraged",
    phaseName: "Enraged",
    hpPercent: 0.67,
  },
  {
    eventType: "ATTACK",
    turnNumber: 6,
    roundNumber: 3,
    attackerId: player.id,
    defenderId: wolf.id,
    actionType: "HIT",
    baseDamage: 40,
    offensiveDamage: 40,
    wasEvaded: false,
    wasCritical: false,
    criticalMultiplier: 1,
    defenseReduction: 0,
    mitigationReduction: 0,
    finalDamage: 40,
    defenderRemainingHp: 0,
    abilityIds: [],
    damageMultiplier: 1,
  },
] as const;

async function createReportFixture(): Promise<string> {
  const dbUrl = loadTestDbUrl();
  assertIsolatedTestDatabase(dbUrl);
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  try {
    const character = await prisma.character.findFirstOrThrow({ where: { user: { email: testEmail } } });
    const playerSnapshot = { ...player, id: character.id };
    const finalPlayer = { ...playerSnapshot, remainingHp: 96 };
    const enemySnapshot = { ...wolf, id: `enemy-${reportId}` };
    const finalEnemy = { ...enemySnapshot, remainingHp: 0 };
    const remapId = (id: string) => id === player.id ? character.id : id === wolf.id ? enemySnapshot.id : id;
    const persistedCombatLog = combatLog.map((event) => {
      if (event.eventType === "ATTACK") {
        return {
          ...event,
          attackerId: remapId(event.attackerId),
          defenderId: remapId(event.defenderId),
        };
      }
      if (event.eventType === "ABILITY" || event.eventType === "STATUS_TICK") {
        return {
          ...event,
          actorId: remapId(event.actorId),
          targetId: remapId(event.targetId),
        };
      }
      return { ...event, combatantId: remapId(event.combatantId) };
    });
    const now = new Date();
    await prisma.combatRecord.create({
      data: {
        id: reportId,
        characterId: character.id,
        encounterType: "EXPEDITION",
        encounterId: reportId,
        enemyTemplateId: "alpha-wolf",
        combatType: "PVE",
        status: "VICTORY",
        seed: "server-fixture",
        winnerId: character.id,
        loserId: enemySnapshot.id,
        totalTurns: 6,
        snapshots: JSON.parse(JSON.stringify([playerSnapshot, enemySnapshot])) as Prisma.InputJsonValue,
        finalStates: JSON.parse(JSON.stringify([finalPlayer, finalEnemy])) as Prisma.InputJsonValue,
        combatLog: JSON.parse(JSON.stringify(persistedCombatLog)) as Prisma.InputJsonValue,
        rewards: { xp: 0, gold: 0, items: [] },
        completedAt: now,
        createdAt: now,
      },
    });
    return character.id;
  } finally {
    await prisma.$disconnect();
  }
}

test.describe.serial("Unified combat playback", () => {
  test.setTimeout(120_000);

  test.afterAll(async () => {
    const dbUrl = loadTestDbUrl();
    assertIsolatedTestDatabase(dbUrl);
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    try {
      await prisma.user.deleteMany({ where: { email: testEmail } });
    } finally {
      await prisma.$disconnect();
    }
  });

  test("replays stored events and HP in order with visuals, controls, refresh, and report reopening", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/register");
    await page.getByLabel(/name/i).fill("Playback Tester");
    await page.getByLabel(/email/i).fill(testEmail);
    await page.getByLabel(/password/i).fill(testPassword);
    await page.getByRole("button", { name: /create account|register/i }).click();
    await expect(page).toHaveURL(/\/intro|\/character\/create/);
    await page.goto("/character/create");
    await page.getByRole("textbox", { name: /character name/i }).fill(heroName);
    await page.getByRole("button", { name: /create character|begin|enter/i }).click();
    await expect(page).toHaveURL(/\/dashboard|\/character|\/world/);
    const characterId = await createReportFixture();

    const reportUrl = `/journal/${encodeURIComponent(reportId)}`;
    await page.goto(reportUrl);
    const playback = page.getByTestId("combat-playback");
    const playerCard = page.getByTestId(`combatant-${characterId}`);
    const wolfCard = page.getByTestId(`combatant-enemy-${reportId}`);
    await expect(playback).toBeVisible();
    await expect(page.getByRole("img", { name: `Valkor portrait for ${heroName}` })).toBeVisible();
    await expect(page.getByRole("img", { name: "Alpha Wolf artwork" })).toBeVisible();
    await expect(page.getByRole("img", { name: `${heroName}'s Iron Sword` })).toBeVisible();
    await expect(playerCard).toHaveClass(/is-lunging-left/);
    await expect(playerCard.locator(".combat-playback-weapon")).toHaveClass(/is-swinging/);
    await expect(playback.getByTestId("floating-combat-effect")).toContainText("-15 CRITICAL!");
    await expect(page.getByTestId(`combatant-hp-enemy-${reportId}`)).toHaveText("45 / 60 HP");
    await expect(page.getByRole("progressbar", { name: "Alpha Wolf health" })).toHaveAttribute("aria-valuenow", "45");
    await expect(playback.locator('[data-event-type="ATTACK"]').first()).toContainText("critical");

    await playback.getByRole("button", { name: "2×" }).click();
    await expect(playback).toHaveAttribute("data-playback-speed", "2");
    await expect(playback.getByRole("button", { name: "2×" })).toHaveAttribute("aria-pressed", "true");
    await expect(playback.getByTestId("playback-current-event")).toContainText("DODGE", { timeout: 5_000 });
    await expect(playerCard).toHaveClass(/is-evading/);
    await expect(wolfCard).toHaveClass(/is-lunging-right/);
    await expect(wolfCard.locator(".combat-playback-attack-effect.is-claw")).toBeVisible();
    await expect(page.getByTestId(`combatant-hp-${characterId}`)).toHaveText("100 / 100 HP");
    await expect(playback.getByTestId("playback-current-event")).toContainText("STATUS TICK", { timeout: 5_000 });
    await expect(page.getByTestId("floating-combat-effect")).toContainText("-4");
    await expect(page.getByTestId(`combatant-hp-${characterId}`)).toHaveText("96 / 100 HP");

    await playback.getByRole("button", { name: "Skip to final result" }).click();
    await expect(page.getByTestId("combat-result")).toContainText("Result: VICTORY");
    const eventTypes = await playback.getByTestId("playback-event").evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-event-type")),
    );
    expect(eventTypes).toEqual(["ATTACK", "ATTACK", "STATUS_TICK", "ATTACK", "ABILITY", "PHASE_CHANGE", "ATTACK"]);
    await expect(playback).toContainText("used Venom Call");
    await expect(playback).toContainText("entered Enraged");

    await playback.getByRole("button", { name: "Replay from beginning" }).click();
    await expect(playback).toContainText("Attack 1 of 7");
    await expect(page.getByTestId(`combatant-hp-${characterId}`)).toHaveText("100 / 100 HP");
    await expect(page.getByTestId(`combatant-hp-enemy-${reportId}`)).toHaveText("60 / 60 HP");
    await expect(page.getByTestId("combat-result")).toContainText("Result: VICTORY", { timeout: 10_000 });
    await expect(page.getByTestId(`combatant-hp-enemy-${reportId}`)).toHaveText("0 / 60 HP");

    await page.reload();
    await expect(playback).toBeVisible();
    await playback.getByRole("button", { name: "Skip to final result" }).click();
    await expect(page.getByTestId("combat-result")).toContainText("Result: VICTORY");
    await page.goto("/journal");
    const savedReport = page.locator(".combat-report-card").filter({ hasText: "Alpha Wolf" });
    await expect(savedReport).toBeVisible();
    await savedReport.getByRole("link", { name: "Open Combat Report" }).click();
    await expect(playback).toBeVisible();
    await playback.getByRole("button", { name: "Skip to final result" }).click();
    expect(await playback.getByTestId("playback-event").evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-event-type")),
    )).toEqual(eventTypes);
    expect(pageErrors).toEqual([]);
  });
});
