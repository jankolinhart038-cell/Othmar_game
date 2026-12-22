import { describe, expect, it } from "vitest";
import { runCombat } from "./engine";
import type { CombatSnapshot } from "./types";

function enemy(): CombatSnapshot {
  return {
    id: "enemy", name: "Wolf", maximumHp: 100, remainingHp: 100,
    strength: 0, agility: 0, intelligence: 0, endurance: 0, luck: 0,
    weapon: null,
    directAttack: { attackType: "PHYSICAL", minDamage: 10, maxDamage: 10 },
    armor: 20, magicalDefense: 10, evadeChance: 0.05,
    criticalChance: 0.1, criticalDamageMultiplier: 1.5,
    damageMitigation: 0.1, physicalArmorPenetration: 0, magicalDefensePenetration: 0,
  };
}

describe("enemy combat integration", () => {
  it("uses direct enemy damage instead of a weapon", () => {
    const result = runCombat({
      combatType: "PVE",
      seed: "enemy",
      attacker: enemy(),
      defender: { ...enemy(), id: "player", name: "Player" },
    });
    expect(result.initialCombatantSnapshots[0].directAttack?.minDamage).toBe(10);
  });
});
