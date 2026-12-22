import { COMBAT_CONFIG } from "./config";
import type { CombatSnapshot } from "./types";

export type DamageInput = {
  attacker: CombatSnapshot;
  defender: CombatSnapshot;
};

export function calculateDodge(attacker: CombatSnapshot, defender: CombatSnapshot) {
  return defender.evadeChance;
}

export function roundCombat(value: number) {
  const factor = 10 ** COMBAT_CONFIG.precision;
  return Math.round(value * factor) / factor;
}

export function calculateDefenseReduction(defense: number) {
  const effective = Math.max(0, defense);
  return effective / (effective + COMBAT_CONFIG.defenseConstant);
}

export function calculateAttackDamage(input: DamageInput, baseDamage: number, randomRoll: number, criticalRoll: number) {
  const { attacker, defender } = input;
  const primaryAttribute = attacker.weapon?.primaryAttribute;
  const primaryValue = primaryAttribute ? attacker[primaryAttribute] : 0;
  const bonus = attacker.weapon?.damageType === "MAGICAL"
    ? primaryValue * 0.005
    : primaryValue * 0.005;

  let offensive = baseDamage;
  if (attacker.weapon) offensive *= 1 + bonus;
  const wasEvaded = randomRoll < defender.evadeChance;
  if (wasEvaded) {
    return {
      baseDamage,
      offensiveDamage: offensive,
      wasEvaded: true,
      wasCritical: false,
      criticalMultiplier: 1,
      defenseReduction: 0,
      mitigationReduction: 0,
      finalDamage: 0,
    };
  }

  const wasCritical = criticalRoll < attacker.criticalChance;
  const criticalMultiplier = wasCritical ? attacker.criticalDamageMultiplier : 1;
  offensive *= criticalMultiplier;

  const isMagical = attacker.directAttack?.attackType === "MAGICAL"
    || attacker.weapon?.damageType === "MAGICAL";
  const rawDefense = isMagical ? defender.magicalDefense : defender.armor;
  const penetration = isMagical
    ? attacker.magicalDefensePenetration
    : attacker.physicalArmorPenetration;
  const effectiveDefense = rawDefense * (1 - Math.min(1, Math.max(0, penetration)));
  const defenseReduction = calculateDefenseReduction(effectiveDefense);
  const mitigationReduction = defender.damageMitigation;
  let finalDamage = offensive * (1 - defenseReduction) * (1 - mitigationReduction);
  finalDamage = Math.max(1, roundCombat(finalDamage));

  return {
    baseDamage,
    offensiveDamage: roundCombat(offensive),
    wasEvaded,
    wasCritical,
    criticalMultiplier,
    defenseReduction: roundCombat(defenseReduction),
    mitigationReduction: roundCombat(mitigationReduction),
    finalDamage,
  };
}
