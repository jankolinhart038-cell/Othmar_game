export type CombatStatus = "VICTORY" | "DEFEAT" | "DRAW";

export type CombatSnapshot = {
  id: string;
  name: string;
  maximumHp: number;
  remainingHp: number;
  strength: number;
  agility: number;
  intelligence: number;
  endurance: number;
  luck: number;
  weapon: {
    templateId: string;
    name: string;
    damageType: "PHYSICAL" | "MAGICAL";
    primaryAttribute: "strength" | "agility" | "intelligence";
    minDamage: number;
    maxDamage: number;
  } | null;
  directAttack?: {
    attackType: "PHYSICAL" | "MAGICAL";
    minDamage: number;
    maxDamage: number;
  } | null;
  enemyMetadata?: {
    templateId: string;
    templateVersion: number;
    generatorVersion: string;
    encounterLevel: number;
    rank: "NORMAL" | "ELITE" | "BOSS";
    archetype: string;
    generationSeed: string;
  };
  armor: number;
  magicalDefense: number;
  evadeChance: number;
  criticalChance: number;
  criticalDamageMultiplier: number;
  damageMitigation: number;
  physicalArmorPenetration: number;
  magicalDefensePenetration: number;
};

export type CombatLogEntry = {
  turnNumber: number;
  attackerId: string;
  defenderId: string;
  actionType: "HIT" | "CRITICAL" | "EVADE";
  baseDamage: number;
  offensiveDamage: number;
  wasEvaded: boolean;
  wasCritical: boolean;
  criticalMultiplier: number;
  defenseReduction: number;
  mitigationReduction: number;
  finalDamage: number;
  defenderRemainingHp: number;
};

export type CombatResult = {
  combatId: string;
  combatType: "PVE" | "PVP";
  seed: string;
  status: CombatStatus;
  winnerId: string | null;
  loserId: string | null;
  totalTurns: number;
  initialCombatantSnapshots: [CombatSnapshot, CombatSnapshot];
  finalCombatantStates: [CombatSnapshot, CombatSnapshot];
  combatLog: CombatLogEntry[];
  createdAt: string;
};
