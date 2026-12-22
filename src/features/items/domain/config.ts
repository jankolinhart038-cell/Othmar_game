import type { ItemRarity } from "./types";

export const RARITY_AFFIX_COUNT: Record<ItemRarity, number> = {
  COMMON: 0,
  UNCOMMON: 1,
  RARE: 2,
  EPIC: 3,
  LEGENDARY: 4,
};

export const RARITY_MULTIPLIER: Record<ItemRarity, number> = {
  COMMON: 1,
  UNCOMMON: 1.08,
  RARE: 1.16,
  EPIC: 1.26,
  LEGENDARY: 1.40,
};

export const SUPPORTED_STATS = new Set([
  "strength", "agility", "intelligence", "endurance", "luck",
  "physicalDamage", "magicalDamage", "armor", "dodge",
  "damageMitigation", "criticalChance", "criticalDamage",
]);

export const DEFAULT_INVENTORY_CAPACITY = 20;
