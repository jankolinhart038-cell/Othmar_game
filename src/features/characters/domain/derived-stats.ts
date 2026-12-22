import type { CharacterAttributes } from "./attributes";

export type DerivedStats = {
  maximumHp: number;
  physicalDamageBonus: number;
  physicalArmorPenetration: number;
  agilityWeaponDamageBonus: number;
  dodgeChance: number;
  magicalDamageBonus: number;
  magicalDefensePenetration: number;
  damageMitigation: number;
  criticalChance: number;
  criticalDamageMultiplier: number;
};

export function calculateDerivedStats(attributes: CharacterAttributes): DerivedStats {
  return {
    maximumHp: 100 + attributes.endurance * 8,
    physicalDamageBonus: attributes.strength * 0.005,
    physicalArmorPenetration: attributes.strength * 0.001,
    agilityWeaponDamageBonus: attributes.agility * 0.005,
    dodgeChance: Math.min(0.30, 0.03 + attributes.agility * 0.00025),
    magicalDamageBonus: attributes.intelligence * 0.005,
    magicalDefensePenetration: attributes.intelligence * 0.001,
    damageMitigation: Math.min(0.30, attributes.endurance * 0.0005),
    criticalChance: Math.min(0.50, 0.05 + attributes.luck * 0.0003),
    criticalDamageMultiplier: 1.4 + attributes.luck * 0.001,
  };
}
