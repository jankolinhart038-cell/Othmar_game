import { describe, expect, it } from "vitest";
import {
  EXPEDITION_DIFFICULTY_PROFILES,
  approximateRankProfile,
  encounterDurationSeconds,
  failedEncounterXp,
  isExpeditionDifficulty,
  modifiedRankWeights,
  scaledCompletionBonus,
  scaledEnemyStats,
} from "./expedition-rules";

describe("expedition rules", () => {
  it("uses rank timing and difficulty multiplier with a legacy interval fallback", () => {
    expect(encounterDurationSeconds("NORMAL", { NORMAL: 12 }, 1.5, 5)).toBe(18);
    expect(encounterDurationSeconds("ELITE", { NORMAL: 12 }, 1, 5)).toBe(5);
    expect(encounterDurationSeconds("ELITE", {}, 1.1, 5)).toBe(6);
  });

  it("estimates rank counts from configured weights without exposing a lineup", () => {
    expect(approximateRankProfile(4, { NORMAL: 0.75, ELITE: 0.25 })).toEqual({
      NORMAL: 3,
      ELITE: 1,
    });
    expect(approximateRankProfile(3, {})).toEqual({ NORMAL: 0, ELITE: 0 });
  });

  it("applies the configured loss and completion-bonus rules", () => {
    expect(failedEncounterXp(49)).toBe(9);
    expect(scaledCompletionBonus({ xp: 101, gold: 51, items: [] }, 1.5)).toEqual({
      xp: 152,
      gold: 77,
      items: [],
    });
    expect(scaledCompletionBonus({ xp: 25, gold: 12, items: [] }, 1)).toEqual({
      xp: 25,
      gold: 12,
      items: [],
    });
  });

  it("recognizes only supported expedition difficulties", () => {
    expect(isExpeditionDifficulty("VERY_HARD")).toBe(true);
    expect(isExpeditionDifficulty("BOSS")).toBe(false);
  });

  it("applies difficulty to enemy strength, rank odds, encounter time, rewards and loot caps", () => {
    const hard = EXPEDITION_DIFFICULTY_PROFILES.HARD;
    const veryHard = EXPEDITION_DIFFICULTY_PROFILES.VERY_HARD;
    expect(scaledEnemyStats({
      maxHp: 40,
      minDamage: 2,
      maxDamage: 4,
      armor: 3,
      magicalDefense: 1,
    }, hard.enemyStrengthMultiplier)).toEqual({
      maxHp: 46,
      minDamage: 2,
      maxDamage: 5,
      armor: 3,
      magicalDefense: 1,
    });
    expect(modifiedRankWeights(
      { NORMAL: 0.75, ELITE: 0.25 },
      veryHard.rankWeightMultipliers,
    )).toEqual({ NORMAL: 0.375, ELITE: 0.375 });
    expect(encounterDurationSeconds("ELITE", { ELITE: 90 }, veryHard.durationMultiplier, 60)).toBe(126);
    expect(veryHard.rewardMultiplier).toBeGreaterThan(hard.rewardMultiplier);
    expect(veryHard.lootChanceMultiplier).toBeGreaterThan(hard.lootChanceMultiplier);
    expect(veryHard.maxItemDropsPerEncounter).toBe(2);
    expect(EXPEDITION_DIFFICULTY_PROFILES.NORMAL.maxItemDropsPerEncounter).toBe(1);
  });
});
