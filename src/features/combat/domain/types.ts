import type { CharacterAppearance } from "@/features/characters/domain/appearance";
import type { CharacterRace } from "@/features/characters/domain/races";

export type CombatStatus = "VICTORY" | "DEFEAT" | "DRAW";

export type CombatAbilityEffect =
  | { type: "POWER_STRIKE"; damageMultiplier: number }
  | { type: "POISON"; damagePercentOfTargetMaxHp: number };

export type CombatAbility = {
  id: string;
  name: string;
  description: string;
  activationChance: number;
  cooldownTurns: number;
  maxUses: number;
  conditions: {
    selfHpAtMost?: number;
    targetHpAtMost?: number;
    phaseIds?: string[];
  };
  effect: CombatAbilityEffect;
};

export type BossPhase = {
  id: string;
  name: string;
  hpAtMost: number;
  damageMultiplier?: number;
  armorMultiplier?: number;
  magicalDefenseMultiplier?: number;
  abilityIds?: string[];
};

export type CombatantVisuals =
  | { kind: "PLAYER"; race: CharacterRace; appearance: CharacterAppearance }
  | { kind: "ENEMY"; imagePath: string | null; weaponImagePath: string | null; archetype: string };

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
    imagePath?: string | null;
  } | null;
  visuals?: CombatantVisuals;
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
  abilities?: CombatAbility[];
  bossPhases?: BossPhase[];
  activePhaseId?: string;
  armor: number;
  magicalDefense: number;
  evadeChance: number;
  criticalChance: number;
  criticalDamageMultiplier: number;
  damageMitigation: number;
  physicalArmorPenetration: number;
  magicalDefensePenetration: number;
};

export type CombatAttackLogEntry = {
  eventType: "ATTACK";
  turnNumber: number;
  roundNumber: number;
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
  abilityIds: string[];
  damageMultiplier: number;
};

export type CombatAbilityLogEntry = {
  eventType: "ABILITY";
  turnNumber: number;
  roundNumber: number;
  actorId: string;
  targetId: string;
  abilityId: string;
  abilityName: string;
  description: string;
  effect: CombatAbilityEffect;
};

export type CombatStatusTickLogEntry = {
  eventType: "STATUS_TICK";
  turnNumber: number;
  roundNumber: number;
  actorId: string;
  targetId: string;
  abilityId: string;
  abilityName: string;
  damage: number;
  targetRemainingHp: number;
};

export type CombatPhaseChangeLogEntry = {
  eventType: "PHASE_CHANGE";
  turnNumber: number;
  roundNumber: number;
  combatantId: string;
  phaseId: string;
  phaseName: string;
  hpPercent: number;
};

export type CombatLogEntry =
  | CombatAttackLogEntry
  | CombatAbilityLogEntry
  | CombatStatusTickLogEntry
  | CombatPhaseChangeLogEntry;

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
