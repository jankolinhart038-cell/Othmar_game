import { describe, expect, it } from "vitest";
import { ARCHETYPES } from "./config";
import { EnemyLevelError, calculateEnemyRewards, generateEnemySnapshot, generateEnemyStats } from "./generator";
import type { EnemyTemplate } from "./types";

const normal: EnemyTemplate = {
  id: "wolf", name: "Wolf", slug: "wolf", description: "",
  rank: "NORMAL", archetype: "BEAST", attackType: "PHYSICAL",
  minLevel: 5, maxLevel: 15, statOverrides: {}, rewardOverrides: {},
  difficulty: 1, isActive: true, version: 1,
};

const boss: EnemyTemplate = {
  ...normal,
  id: "boss", rank: "BOSS",
  statOverrides: {
    maxHp: 800, minDamage: 25, maxDamage: 38, armor: 80, magicalDefense: 120,
    evadeChance: 0.05, criticalChance: 0.12, criticalDamageMultiplier: 1.5, damageMitigation: 0.08,
  },
  rewardOverrides: { xpReward: 5000, goldReward: 2500 },
};

describe("enemy stat generation", () => {
  it("generates deterministic normal and elite stats", () => {
    expect(generateEnemyStats(normal, 8)).toEqual(generateEnemyStats(normal, 8));
    const elite = { ...normal, rank: "ELITE" as const };
    expect(generateEnemyStats(elite, 8).maxHp).toBeGreaterThan(generateEnemyStats(normal, 8).maxHp);
  });

  it("preserves exact encounter level and rejects outside levels", () => {
    expect(generateEnemySnapshot(normal, 8, 10).encounterLevel).toBe(8);
    expect(() => generateEnemySnapshot(normal, 4, 10)).toThrow(EnemyLevelError);
    expect(() => generateEnemySnapshot(normal, 16, 10)).toThrow(EnemyLevelError);
  });

  it("bosses use manual complete stats", () => {
    expect(generateEnemyStats(boss, 10)).toMatchObject({
      maxHp: 800, minDamage: 25, maxDamage: 38, armor: 80,
    });
  });

  it("contains every registered archetype", () => {
    expect(Object.keys(ARCHETYPES)).toEqual([
      "BEAST","WARRIOR","TANK","ASSASSIN","MAGE","GUARDIAN","BALANCED",
    ]);
  });

  it("applies overrides after automatic generation", () => {
    const overridden = { ...normal, statOverrides: { maxHp: 999 } };
    expect(generateEnemyStats(overridden, 8).maxHp).toBe(999);
  });
});

describe("enemy rewards", () => {
  it("scales XP and Gold independently", () => {
    const low = calculateEnemyRewards(normal, 5, 20);
    const high = calculateEnemyRewards(normal, 15, 20);
    expect(high.xpReward).toBeGreaterThanOrEqual(low.xpReward);
    expect(high.goldReward).toBeGreaterThan(low.goldReward);
  });

  it("uses direct boss rewards", () => {
    expect(calculateEnemyRewards(boss, 20, 20)).toEqual({ xpReward: 5000, goldReward: 2500 });
  });

  it("never produces negative XP", () => {
    expect(calculateEnemyRewards(normal, 1, 100).xpReward).toBeGreaterThanOrEqual(0);
  });
});
