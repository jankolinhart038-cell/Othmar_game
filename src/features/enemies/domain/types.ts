export type EnemyRank = "NORMAL" | "ELITE" | "BOSS";
export type EnemyArchetype = "BEAST" | "WARRIOR" | "TANK" | "ASSASSIN" | "MAGE" | "GUARDIAN" | "BALANCED";
export type EnemyAttackType = "PHYSICAL" | "MAGICAL";

export type EnemyStatOverrides = {
  maxHp?: number;
  minDamage?: number;
  maxDamage?: number;
  armor?: number;
  magicalDefense?: number;
  evadeChance?: number;
  criticalChance?: number;
  criticalDamageMultiplier?: number;
  damageMitigation?: number;
};

export type EnemyRewardOverrides = {
  xpReward?: number;
  goldReward?: number;
};

export type EnemyTemplate = {
  id: string;
  name: string;
  slug: string;
  description: string;
  rank: EnemyRank;
  archetype: EnemyArchetype;
  attackType: EnemyAttackType;
  minLevel: number;
  maxLevel: number;
  statOverrides: EnemyStatOverrides;
  rewardOverrides: EnemyRewardOverrides;
  difficulty: number;
  isActive: boolean;
  version: number;
};

export type EnemyCombatStats = {
  maxHp: number;
  minDamage: number;
  maxDamage: number;
  attackType: EnemyAttackType;
  armor: number;
  magicalDefense: number;
  evadeChance: number;
  criticalChance: number;
  criticalDamageMultiplier: number;
  damageMitigation: number;
};

export type EnemySnapshot = {
  templateId: string;
  templateVersion: number;
  generatorVersion: string;
  name: string;
  rank: EnemyRank;
  archetype: EnemyArchetype;
  encounterLevel: number;
  stats: EnemyCombatStats;
  xpReward: number;
  goldReward: number;
  generationSeed: string;
};
