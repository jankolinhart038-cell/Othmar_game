import type { EnemyArchetype, EnemyAttackType, EnemyRank } from "./types";

export const ENEMY_CONFIG = {
  powerBudgetPerLevel: 20,
  rankPowerMultiplier: { NORMAL: 1, ELITE: 1.35, BOSS: 1.8 } satisfies Record<EnemyRank, number>,
  rankXpMultiplier: { NORMAL: 1, ELITE: 1.65, BOSS: 3 } satisfies Record<EnemyRank, number>,
  rankGoldMultiplier: { NORMAL: 1, ELITE: 1.5, BOSS: 2.5 } satisfies Record<EnemyRank, number>,
  xpBaseRewardRate: 0.08,
  goldBase: 4,
  goldScaling: 1.15,
  levelPenaltyThreshold: 5,
  levelPenaltyPerLevel: 0.10,
  levelPenaltyEnabled: true,
  levelPenaltyMaximum: 0.90,
  generatorVersion: "enemy-stat-v1",
} as const;

export const ARCHETYPES: Record<EnemyArchetype, {
  defaultAttackType: EnemyAttackType;
  hpShare: number;
  damageShare: number;
  armorShare: number;
  defenseShare: number;
  evade: number;
  critical: number;
}> = {
  BEAST: { defaultAttackType: "PHYSICAL", hpShare: 0.18, damageShare: 0.46, armorShare: 0.16, defenseShare: 0.20, evade: 0.10, critical: 0.10 },
  WARRIOR: { defaultAttackType: "PHYSICAL", hpShare: 0.28, damageShare: 0.32, armorShare: 0.24, defenseShare: 0.16, evade: 0.04, critical: 0.06 },
  TANK: { defaultAttackType: "PHYSICAL", hpShare: 0.40, damageShare: 0.20, armorShare: 0.28, defenseShare: 0.12, evade: 0.02, critical: 0.03 },
  ASSASSIN: { defaultAttackType: "PHYSICAL", hpShare: 0.16, damageShare: 0.54, armorShare: 0.10, defenseShare: 0.10, evade: 0.06, critical: 0.18 },
  MAGE: { defaultAttackType: "MAGICAL", hpShare: 0.22, damageShare: 0.48, armorShare: 0.10, defenseShare: 0.20, evade: 0.04, critical: 0.08 },
  GUARDIAN: { defaultAttackType: "PHYSICAL", hpShare: 0.42, damageShare: 0.18, armorShare: 0.30, defenseShare: 0.10, evade: 0.02, critical: 0.03 },
  BALANCED: { defaultAttackType: "PHYSICAL", hpShare: 0.25, damageShare: 0.30, armorShare: 0.22, defenseShare: 0.23, evade: 0.05, critical: 0.06 },
};
