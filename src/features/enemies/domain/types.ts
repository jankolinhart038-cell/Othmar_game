import type { BossPhase, CombatAbility } from "@/features/combat/domain/types";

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
  imagePath?: string | null;
  weaponImagePath?: string | null;
  rank: EnemyRank;
  archetype: EnemyArchetype;
  attackType: EnemyAttackType;
  minLevel: number;
  maxLevel: number;
  statOverrides: EnemyStatOverrides;
  rewardOverrides: EnemyRewardOverrides;
  abilities?: CombatAbility[];
  bossPhases?: BossPhase[];
  locationSlug?: string | null;
  storyQuestSlug?: string | null;
  isStoryBoss?: boolean;
  failureCooldownSeconds?: number;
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
  imagePath?: string | null;
  weaponImagePath?: string | null;
  encounterLevel: number;
  stats: EnemyCombatStats;
  xpReward: number;
  goldReward: number;
  generationSeed: string;
  abilities?: CombatAbility[];
  bossPhases?: BossPhase[];
};

