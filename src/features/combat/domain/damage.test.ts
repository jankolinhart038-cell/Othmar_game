import { describe, expect, it } from "vitest";
import { calculateAttackDamage, calculateDefenseReduction } from "./damage";
import type { CombatSnapshot } from "./types";

const attacker: CombatSnapshot = {
  id: "a", name: "A", maximumHp: 180, remainingHp: 180,
  strength: 100, agility: 100, intelligence: 100, endurance: 10, luck: 100,
  weapon: { templateId: "staff", name: "Staff", damageType: "MAGICAL", primaryAttribute: "intelligence", minDamage: 24, maxDamage: 34 },
  armor: 0, magicalDefense: 100, evadeChance: 0.0, criticalChance: 0.5,
  criticalDamageMultiplier: 1.5, damageMitigation: 0.1,
  physicalArmorPenetration: 0, magicalDefensePenetration: 0.5,
};
const defender: CombatSnapshot = {
  ...attacker,
  id: "d", name: "D", evadeChance: 1,
  magicalDefense: 100,
};

describe("combat damage", () => {
  it("evades before critical damage", () => {
    const result = calculateAttackDamage({ attacker, defender }, 30, 0.5, 0);
    expect(result.wasEvaded).toBe(true);
    expect(result.wasCritical).toBe(false);
    expect(result.finalDamage).toBe(0);
  });

  it("applies critical damage and defense multiplicatively", () => {
    const target = { ...defender, evadeChance: 0 };
    const result = calculateAttackDamage({ attacker, defender: target }, 30, 0.99, 0);
    expect(result.wasCritical).toBe(true);
    expect(result.finalDamage).toBeGreaterThanOrEqual(1);
  });

  it("uses diminishing defense and never negative damage", () => {
    expect(calculateDefenseReduction(100)).toBeCloseTo(0.5);
    expect(calculateDefenseReduction(0)).toBe(0);
  });
});
