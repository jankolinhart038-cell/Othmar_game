import { describe, expect, it } from "vitest";
import { grantXp, totalEarnedAttributePoints, xpRequiredForLevel } from "./progression";

describe("character progression", () => {
  it("returns positive XP thresholds", () => {
    expect(xpRequiredForLevel(1)).toBe(100);
    expect(xpRequiredForLevel(2)).toBe(283);
  });

  it("rejects invalid levels", () => {
    expect(() => xpRequiredForLevel(0)).toThrow(RangeError);
  });

  it("processes multiple level-ups and grants five points per level", () => {
    const result = grantXp({ level: 1, xp: 0 }, 383);
    expect(result.level).toBe(3);
    expect(result.levelsGained).toBe(2);
    expect(totalEarnedAttributePoints(result.level)).toBe(10);
  });

  it("stops progression at level 100", () => {
    expect(grantXp({ level: 100, xp: 0 }, 999999)).toEqual({
      level: 100,
      xp: 0,
      levelsGained: 0,
    });
  });
});
