import { COMBAT_CONFIG } from "./config";
import { calculateAttackDamage } from "./damage";
import { createCombatRandom, randomInteger } from "./rng";
import type { CombatLogEntry, CombatResult, CombatSnapshot } from "./types";

export type CombatInput = {
  combatId?: string;
  combatType: "PVE" | "PVP";
  seed: string;
  attacker: CombatSnapshot;
  defender: CombatSnapshot;
  preserveRemainingHp?: boolean;
};

export function runCombat(input: CombatInput): CombatResult {
  const random = createCombatRandom(input.seed);
  const attacker = structuredClone(input.attacker);
  const defender = structuredClone(input.defender);
  attacker.remainingHp = input.preserveRemainingHp
    ? Math.max(0, Math.min(attacker.maximumHp, attacker.remainingHp))
    : attacker.maximumHp;
  defender.remainingHp = input.preserveRemainingHp
    ? Math.max(0, Math.min(defender.maximumHp, defender.remainingHp))
    : defender.maximumHp;
  const snapshots: [CombatSnapshot, CombatSnapshot] = [structuredClone(attacker), structuredClone(defender)];

  let currentAttacker = random() < 0.5 ? attacker : defender;
  let currentDefender = currentAttacker === attacker ? defender : attacker;
  const combatLog: CombatLogEntry[] = [];
  let attacks = 0;

  while (attacks < COMBAT_CONFIG.maxAttacks && attacker.remainingHp > 0 && defender.remainingHp > 0) {
    attacks += 1;
    const direct = currentAttacker.directAttack;
    const weapon = currentAttacker.weapon;
    const baseDamage = direct
      ? randomInteger(random, direct.minDamage, direct.maxDamage)
      : weapon
        ? randomInteger(random, weapon.minDamage, weapon.maxDamage)
        : 1;
    const resolved = calculateAttackDamage(
      { attacker: currentAttacker, defender: currentDefender },
      baseDamage,
      random(),
      random(),
    );
    currentDefender.remainingHp = Math.max(0, currentDefender.remainingHp - resolved.finalDamage);
    combatLog.push({
      turnNumber: attacks,
      attackerId: currentAttacker.id,
      defenderId: currentDefender.id,
      actionType: resolved.wasEvaded ? "EVADE" : resolved.wasCritical ? "CRITICAL" : "HIT",
      baseDamage: resolved.baseDamage,
      offensiveDamage: resolved.offensiveDamage,
      wasEvaded: resolved.wasEvaded,
      wasCritical: resolved.wasCritical,
      criticalMultiplier: resolved.criticalMultiplier,
      defenseReduction: resolved.defenseReduction,
      mitigationReduction: resolved.mitigationReduction,
      finalDamage: resolved.finalDamage,
      defenderRemainingHp: currentDefender.remainingHp,
    });
    [currentAttacker, currentDefender] = [currentDefender, currentAttacker];
  }

  let status: "VICTORY" | "DEFEAT" | "DRAW";
  let winnerId: string | null = null;
  let loserId: string | null = null;
  if (attacker.remainingHp <= 0 && defender.remainingHp <= 0) {
    status = "DRAW";
  } else if (attacker.remainingHp <= 0) {
    status = input.combatType === "PVE" ? "DEFEAT" : "VICTORY";
    winnerId = defender.id;
    loserId = attacker.id;
  } else if (defender.remainingHp <= 0) {
    status = "VICTORY";
    winnerId = attacker.id;
    loserId = defender.id;
  } else {
    status = "DRAW";
  }

  return {
    combatId: input.combatId ?? `combat-${input.seed}`,
    combatType: input.combatType,
    seed: input.seed,
    status,
    winnerId,
    loserId,
    totalTurns: attacks,
    initialCombatantSnapshots: snapshots,
    finalCombatantStates: [structuredClone(attacker), structuredClone(defender)],
    combatLog,
    createdAt: new Date().toISOString(),
  };
}
