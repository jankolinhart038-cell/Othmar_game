import type {
  ExpeditionDifficulty,
  ExpeditionDifficultyProfile,
  ExpeditionRank,
} from "./types";

export const EXPEDITION_DIFFICULTY_ORDER: ExpeditionDifficulty[] = [
  "EASY",
  "NORMAL",
  "HARD",
  "VERY_HARD",
];

export const EXPEDITION_DIFFICULTY_PROFILES: Record<ExpeditionDifficulty, ExpeditionDifficultyProfile> = {
  EASY: {
    enemyLevelOffset: -1,
    enemyStrengthMultiplier: 0.85,
    rankWeightMultipliers: { NORMAL: 1.25, ELITE: 0.5 },
    durationMultiplier: 0.85,
    rewardMultiplier: 0.8,
    lootChanceMultiplier: 0.75,
    completionBonusMultiplier: 0.8,
    maxItemDropsPerEncounter: 1,
  },
  NORMAL: {
    enemyLevelOffset: 0,
    enemyStrengthMultiplier: 1,
    rankWeightMultipliers: { NORMAL: 1, ELITE: 1 },
    durationMultiplier: 1,
    rewardMultiplier: 1,
    lootChanceMultiplier: 1,
    completionBonusMultiplier: 1,
    maxItemDropsPerEncounter: 1,
  },
  HARD: {
    enemyLevelOffset: 1,
    enemyStrengthMultiplier: 1.15,
    rankWeightMultipliers: { NORMAL: 0.75, ELITE: 1.25 },
    durationMultiplier: 1.2,
    rewardMultiplier: 1.25,
    lootChanceMultiplier: 1.25,
    completionBonusMultiplier: 1.25,
    maxItemDropsPerEncounter: 2,
  },
  VERY_HARD: {
    enemyLevelOffset: 2,
    enemyStrengthMultiplier: 1.3,
    rankWeightMultipliers: { NORMAL: 0.5, ELITE: 1.5 },
    durationMultiplier: 1.4,
    rewardMultiplier: 1.5,
    lootChanceMultiplier: 1.5,
    completionBonusMultiplier: 1.5,
    maxItemDropsPerEncounter: 2,
  },
};

export function modifiedRankWeights(
  weights: Partial<Record<ExpeditionRank, number>>,
  multipliers: Record<ExpeditionRank, number>,
): Record<ExpeditionRank, number> {
  return {
    NORMAL: (weights.NORMAL ?? 0) * multipliers.NORMAL,
    ELITE: (weights.ELITE ?? 0) * multipliers.ELITE,
  };
}

export function scaledEnemyStats<T extends {
  maxHp: number;
  minDamage: number;
  maxDamage: number;
  armor: number;
  magicalDefense: number;
}>(stats: T, multiplier: number): T {
  const minDamage = Math.max(1, Math.round(stats.minDamage * multiplier));
  return {
    ...stats,
    maxHp: Math.max(1, Math.round(stats.maxHp * multiplier)),
    minDamage,
    maxDamage: Math.max(minDamage, Math.round(stats.maxDamage * multiplier)),
    armor: Math.max(0, Math.round(stats.armor * multiplier)),
    magicalDefense: Math.max(0, Math.round(stats.magicalDefense * multiplier)),
  };
}

export function encounterDurationSeconds(
  rank: ExpeditionRank,
  durationByRank: Partial<Record<ExpeditionRank, number>>,
  difficultyTimeMultiplier: number,
  fallbackSeconds: number,
) {
  const rankDuration = durationByRank[rank] ?? fallbackSeconds;
  return Math.max(1, Math.ceil(rankDuration * difficultyTimeMultiplier));
}

export function approximateRankProfile(
  count: number,
  weights: Partial<Record<ExpeditionRank, number>>,
) {
  const normalWeight = weights.NORMAL ?? 0;
  const eliteWeight = weights.ELITE ?? 0;
  const totalWeight = normalWeight + eliteWeight;
  if (totalWeight <= 0) return { NORMAL: 0, ELITE: 0 };
  return {
    NORMAL: count * normalWeight / totalWeight,
    ELITE: count * eliteWeight / totalWeight,
  };
}

export function failedEncounterXp(baseXp: number) {
  return Math.floor(baseXp * 0.2);
}

export function scaledCompletionBonus<T extends { xp: number; gold: number; items: unknown[] }>(
  bonus: T,
  multiplier: number,
): T {
  return {
    ...bonus,
    xp: Math.round(bonus.xp * multiplier),
    gold: Math.round(bonus.gold * multiplier),
  };
}

export function isExpeditionDifficulty(value: string): value is ExpeditionDifficulty {
  return value === "EASY" || value === "NORMAL" || value === "HARD" || value === "VERY_HARD";
}
