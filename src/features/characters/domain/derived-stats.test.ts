import { describe, expect, it } from "vitest";
import { initialAttributes } from "./attributes";
import { calculateDerivedStats } from "./derived-stats";

describe("derived character statistics", () => {
  it("calculates initial values", () => {
    const stats = calculateDerivedStats(initialAttributes());
    expect(stats.maximumHp).toBe(180);
    expect(stats.physicalDamageBonus).toBe(0.05);
    expect(stats.dodgeChance).toBeCloseTo(0.0325);
    expect(stats.criticalChance).toBeCloseTo(0.053);
    expect(stats.criticalDamageMultiplier).toBeCloseTo(1.41);
  });

  it("applies centralized caps", () => {
    const stats = calculateDerivedStats({
      strength: 1000,
      agility: 5000,
      intelligence: 1000,
      endurance: 1000,
      luck: 5000,
    });
    expect(stats.dodgeChance).toBe(0.30);
    expect(stats.damageMitigation).toBe(0.30);
    expect(stats.criticalChance).toBe(0.50);
  });
});
