import { describe, expect, it } from "vitest";
import { runCombat } from "./engine";
import type { CombatSnapshot } from "./types";

function fighter(id: string, hp = 180): CombatSnapshot {
  return {
    id, name: id, maximumHp: hp, remainingHp: hp,
    strength: 10, agility: 10, intelligence: 10, endurance: 10, luck: 10,
    weapon: { templateId: "sword", name: "Sword", damageType: "PHYSICAL", primaryAttribute: "strength", minDamage: 20, maxDamage: 20 },
    armor: 20, magicalDefense: 10, evadeChance: 0,
    criticalChance: 0, criticalDamageMultiplier: 1.4, damageMitigation: 0,
    physicalArmorPenetration: 0, magicalDefensePenetration: 0,
  };
}

describe("combat engine", () => {
  it("is reproducible with the same seed", () => {
    const input = { combatType: "PVE" as const, seed: "fixed", attacker: fighter("player"), defender: fighter("enemy") };
    expect(runCombat(input)).toMatchObject({ seed: "fixed" });
    expect(runCombat(input).combatLog).toEqual(runCombat(input).combatLog);
  });

  it("stops on victory", () => {
    const result = runCombat({
      combatType: "PVE",
      seed: "victory",
      attacker: fighter("player", 500),
      defender: fighter("enemy", 20),
    });
    expect(result.status).toBe("VICTORY");
  });

  it("can draw at the configured maximum", () => {
    const weakDamage = (id: string): CombatSnapshot => ({
      ...fighter(id),
      weapon: { templateId: "fist", name: "Fist", damageType: "PHYSICAL", primaryAttribute: "strength", minDamage: 1, maxDamage: 1 },
    });
    const result = runCombat({
      combatType: "PVE",
      seed: "draw",
      attacker: weakDamage("player"),
      defender: weakDamage("enemy"),
    });
    expect(result.status).toBe("DRAW");
  });

  it("alternates attacks and ends immediately after death", () => {
    const result = runCombat({
      combatType: "PVE",
      seed: "alternating",
      attacker: fighter("player", 100),
      defender: fighter("enemy", 20),
    });
    expect(result.combatLog.length).toBeGreaterThan(0);
    expect(result.combatLog.at(-1)?.defenderRemainingHp).toBe(0);
  });

  it("preserves a persisted starting HP only when requested", () => {
    const attacker = { ...fighter("player", 100), remainingHp: 35 };
    const defender = fighter("enemy", 100);
    const expeditionCombat = runCombat({
      combatType: "PVE",
      seed: "persisted-hp",
      attacker,
      defender,
      preserveRemainingHp: true,
    });
    const regularCombat = runCombat({
      combatType: "PVE",
      seed: "regular-hp",
      attacker,
      defender,
    });

    expect(expeditionCombat.initialCombatantSnapshots[0].remainingHp).toBe(35);
    expect(regularCombat.initialCombatantSnapshots[0].remainingHp).toBe(100);
  });
});
