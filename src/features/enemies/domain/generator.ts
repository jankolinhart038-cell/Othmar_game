import { xpRequiredForLevel } from "@/features/characters/domain/progression";
import { ARCHETYPES, ENEMY_CONFIG } from "./config";
import type { EnemyCombatStats, EnemySnapshot, EnemyTemplate } from "./types";

export class EnemyLevelError extends Error {
  constructor(level: number, minLevel: number, maxLevel: number) {
    super(`Enemy level ${level} is outside template range ${minLevel}-${maxLevel}.`);
  }
}

export function validateEnemyLevel(template: EnemyTemplate, level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 100) throw new EnemyLevelError(level, 1, 100);
  if (level < template.minLevel || level > template.maxLevel) {
    throw new EnemyLevelError(level, template.minLevel, template.maxLevel);
  }
}

export function generateEnemyStats(template: EnemyTemplate, level: number): EnemyCombatStats {
  validateEnemyLevel(template, level);
  if (!template.isActive) throw new Error("Inactive enemy templates cannot generate encounters.");

  if (template.rank === "BOSS") {
    const override = template.statOverrides;
    const stats: EnemyCombatStats = {
      maxHp: override.maxHp ?? 1,
      minDamage: override.minDamage ?? 1,
      maxDamage: override.maxDamage ?? 1,
      attackType: template.attackType,
      armor: override.armor ?? 0,
      magicalDefense: override.magicalDefense ?? 0,
      evadeChance: override.evadeChance ?? 0,
      criticalChance: override.criticalChance ?? 0,
      criticalDamageMultiplier: override.criticalDamageMultiplier ?? 1.4,
      damageMitigation: override.damageMitigation ?? 0,
    };
    if (stats.minDamage > stats.maxDamage) throw new Error("Invalid enemy damage range.");
    if (stats.evadeChance < 0 || stats.evadeChance > 0.30) throw new Error("Invalid enemy evade chance.");
    if (stats.criticalChance < 0 || stats.criticalChance > 0.50) throw new Error("Invalid enemy critical chance.");
    if (stats.damageMitigation < 0 || stats.damageMitigation > 0.30) throw new Error("Invalid enemy damage mitigation.");
    return stats;
  }

  const profile = ARCHETYPES[template.archetype];
  const power = level * ENEMY_CONFIG.powerBudgetPerLevel
    * ENEMY_CONFIG.rankPowerMultiplier[template.rank];
  const maxHp = Math.max(1, Math.round(power * profile.hpShare * 2.2));
  const damage = Math.max(1, Math.round(power * profile.damageShare / 3));
  const armor = Math.max(0, Math.round(power * profile.armorShare));
  const magicalDefense = Math.max(0, Math.round(power * profile.defenseShare));

  return {
    maxHp: template.statOverrides.maxHp ?? maxHp,
    minDamage: template.statOverrides.minDamage ?? Math.max(1, Math.round(damage * 0.85)),
    maxDamage: template.statOverrides.maxDamage ?? Math.max(1, Math.round(damage * 1.15)),
    attackType: template.attackType,
    armor: template.statOverrides.armor ?? armor,
    magicalDefense: template.statOverrides.magicalDefense ?? magicalDefense,
    evadeChance: template.statOverrides.evadeChance ?? Math.min(0.30, profile.evade * 0.25),
    criticalChance: template.statOverrides.criticalChance ?? Math.min(0.50, profile.critical * 0.25),
    criticalDamageMultiplier: template.statOverrides.criticalDamageMultiplier ?? 1.4,
    damageMitigation: template.statOverrides.damageMitigation ?? Math.min(0.30, 0.01 + level * 0.0005),
  };
}

export function calculateEnemyRewards(
  template: EnemyTemplate,
  encounterLevel: number,
  playerLevel: number,
) {
  if (template.rank === "BOSS") {
    return {
      xpReward: template.rewardOverrides.xpReward ?? Math.round(ENEMY_CONFIG.goldBase * 0),
      goldReward: template.rewardOverrides.goldReward ?? 0,
    };
  }
  const xpBase = template.rewardOverrides.xpReward
    ?? Math.round(xpRequiredForLevel(Math.min(encounterLevel, 100))
      * ENEMY_CONFIG.xpBaseRewardRate
      * ENEMY_CONFIG.rankXpMultiplier[template.rank]);
  const goldBase = template.rewardOverrides.goldReward
    ?? Math.round(ENEMY_CONFIG.goldBase
      * Math.pow(encounterLevel, ENEMY_CONFIG.goldScaling)
      * ENEMY_CONFIG.rankGoldMultiplier[template.rank]);

  let xpMultiplier = 1;
  if (ENEMY_CONFIG.levelPenaltyEnabled) {
    const difference = playerLevel - encounterLevel;
    if (difference >= ENEMY_CONFIG.levelPenaltyThreshold) {
      xpMultiplier = 1 - Math.min(
        ENEMY_CONFIG.levelPenaltyMaximum,
        (difference - ENEMY_CONFIG.levelPenaltyThreshold + 1) * ENEMY_CONFIG.levelPenaltyPerLevel,
      );
    }
  }
  return {
    xpReward: template.rewardOverrides.xpReward
      ? template.rewardOverrides.xpReward
      : Math.max(0, Math.round(xpBase * xpMultiplier)),
    goldReward: template.rewardOverrides.goldReward ?? goldBase,
  };
}

export function generateEnemySnapshot(
  template: EnemyTemplate,
  encounterLevel: number,
  playerLevel: number,
  generationSeed = `${template.id}-${template.version}-${encounterLevel}`,
): EnemySnapshot {
  validateEnemyLevel(template, encounterLevel);
  const stats = generateEnemyStats(template, encounterLevel);
  const rewards = calculateEnemyRewards(template, encounterLevel, playerLevel);
  return {
    templateId: template.id,
    templateVersion: template.version,
    generatorVersion: ENEMY_CONFIG.generatorVersion,
    name: template.name,
    rank: template.rank,
    archetype: template.archetype,
    imagePath: template.imagePath ?? null,
    weaponImagePath: template.weaponImagePath ?? null,
    encounterLevel,
    stats,
    xpReward: rewards.xpReward,
    goldReward: rewards.goldReward,
    generationSeed,
    abilities: template.abilities ?? [],
    bossPhases: template.bossPhases ?? [],
  };
}
