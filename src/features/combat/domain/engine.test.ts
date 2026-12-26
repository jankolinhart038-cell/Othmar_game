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
    expect(result.combatLog.filter((entry) => entry.eventType === "ATTACK").at(-1)?.defenderRemainingHp).toBe(0);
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

  it("activates a conditional ability only when its chance succeeds", () => {
    const boss = {
      ...fighter("enemy", 100),
      abilities: [{
        id: "test-strike",
        name: "Test Strike",
        description: "Test-only ability.",
        activationChance: 1,
        cooldownTurns: 0,
        maxUses: 1,
        conditions: { selfHpAtMost: 0.4 },
        effect: { type: "POWER_STRIKE" as const, damageMultiplier: 2 },
      }],
    };
    const active = runCombat({
      combatType: "PVE",
      seed: "ability-active",
      attacker: { ...fighter("player", 500), weapon: { ...fighter("player").weapon!, minDamage: 20, maxDamage: 20 } },
      defender: boss,
    });
    expect(active.combatLog.some((entry) => entry.eventType === "ABILITY" && entry.abilityId === "test-strike")).toBe(true);

    const noChance = runCombat({
      combatType: "PVE",
      seed: "ability-no-chance",
      attacker: fighter("player", 500),
      defender: {
        ...boss,
        abilities: [{ ...boss.abilities[0], activationChance: 0, conditions: {} }],
      },
    });
    expect(noChance.combatLog.some((entry) => entry.eventType === "ABILITY")).toBe(false);
  });

  it("honors ability cooldowns and maximum uses", () => {
    const result = runCombat({
      combatType: "PVE",
      seed: "ability-cooldown",
      attacker: { ...fighter("player", 50000), weapon: { ...fighter("player").weapon!, minDamage: 1, maxDamage: 1 } },
      defender: {
        ...fighter("boss", 50000),
        directAttack: { attackType: "PHYSICAL", minDamage: 1, maxDamage: 1 },
        abilities: [{
          id: "limited-strike",
          name: "Limited Strike",
          description: "Test-only ability.",
          activationChance: 1,
          cooldownTurns: 4,
          maxUses: 3,
          conditions: {},
          effect: { type: "POWER_STRIKE", damageMultiplier: 2 },
        }],
      },
    });
    const activations = result.combatLog.filter(
      (entry) => entry.eventType === "ABILITY" && entry.abilityId === "limited-strike",
    );
    expect(activations.length).toBeLessThanOrEqual(3);
    expect(activations.length).toBeGreaterThan(1);
    for (let index = 1; index < activations.length; index += 1) {
      expect(activations[index].turnNumber - activations[index - 1].turnNumber).toBeGreaterThan(4);
    }
  });

  it("applies poison from the next round and logs its HP changes", () => {
    const result = runCombat({
      combatType: "PVE",
      seed: "poison",
      attacker: {
        ...fighter("player", 1000),
        weapon: { ...fighter("player").weapon!, minDamage: 20, maxDamage: 20 },
      },
      defender: {
        ...fighter("boss", 100),
        directAttack: { attackType: "PHYSICAL", minDamage: 1, maxDamage: 1 },
        abilities: [{
          id: "test-poison",
          name: "Test Poison",
          description: "Test-only poison.",
          activationChance: 1,
          cooldownTurns: 0,
          maxUses: 1,
          conditions: { selfHpAtMost: 0.4 },
          effect: { type: "POISON", damagePercentOfTargetMaxHp: 0.05 },
        }],
      },
    });
    const activationIndex = result.combatLog.findIndex(
      (entry) => entry.eventType === "ABILITY" && entry.abilityId === "test-poison",
    );
    const tickIndex = result.combatLog.findIndex((entry) => entry.eventType === "STATUS_TICK");
    expect(activationIndex).toBeGreaterThanOrEqual(0);
    expect(tickIndex).toBeGreaterThan(activationIndex);
    expect(result.combatLog[tickIndex]).toMatchObject({ damage: 50, targetRemainingHp: 945 });
  });

  it("changes boss behavior at phase thresholds and respects ability use limits", () => {
    const result = runCombat({
      combatType: "PVE",
      seed: "boss-phase",
      attacker: { ...fighter("player", 1000), weapon: { ...fighter("player").weapon!, minDamage: 20, maxDamage: 20 } },
      defender: {
        ...fighter("boss", 40),
        directAttack: { attackType: "PHYSICAL", minDamage: 5, maxDamage: 5 },
        abilities: [{
          id: "phase-strike",
          name: "Phase Strike",
          description: "Test-only phase ability.",
          activationChance: 1,
          cooldownTurns: 0,
          maxUses: 1,
          conditions: { phaseIds: ["enraged"] },
          effect: { type: "POWER_STRIKE", damageMultiplier: 2 },
        }],
        bossPhases: [{
          id: "enraged",
          name: "Enraged",
          hpAtMost: 0.5,
          damageMultiplier: 2,
          abilityIds: ["phase-strike"],
        }],
      },
    });
    expect(result.combatLog.some((entry) => entry.eventType === "PHASE_CHANGE" && entry.phaseId === "enraged")).toBe(true);
    expect(result.combatLog.filter((entry) => entry.eventType === "ABILITY" && entry.abilityId === "phase-strike")).toHaveLength(1);
    expect(result.combatLog.some((entry) => entry.eventType === "ATTACK" && entry.damageMultiplier === 4)).toBe(true);
  });
});
