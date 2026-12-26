import type { EnemyTemplate } from "../domain/types";

export const DEMO_ENEMY_TEMPLATES: EnemyTemplate[] = [
  {
    id: "corrupted-wolf", name: "Corrupted Wolf", slug: "corrupted-wolf",
    description: "A gaunt beast marked by the ash.",
    imagePath: "/assets/enemies/wolf.jpeg",
    rank: "NORMAL", archetype: "BEAST", attackType: "PHYSICAL",
    minLevel: 1, maxLevel: 30, statOverrides: {}, rewardOverrides: {},
    difficulty: 1, isActive: true, version: 1,
  },
  {
    id: "alpha-wolf", name: "Alpha Wolf", slug: "alpha-wolf",
    description: "A powerful leader of the ash-stricken pack.",
    imagePath: "/assets/enemies/wolf.jpeg",
    rank: "ELITE", archetype: "BEAST", attackType: "PHYSICAL",
    minLevel: 5, maxLevel: 50, statOverrides: {}, rewardOverrides: {},
    difficulty: 3, isActive: true, version: 1,
  },
  {
    id: "lord-of-haze", name: "Lord of the Haze", slug: "lord-of-haze",
    description: "A stationary boss entity awaiting encounter integration.",
    rank: "BOSS", archetype: "MAGE", attackType: "MAGICAL",
    minLevel: 20, maxLevel: 100,
    statOverrides: {
      maxHp: 800, minDamage: 25, maxDamage: 38, armor: 80, magicalDefense: 120,
      evadeChance: 0.05, criticalChance: 0.12, criticalDamageMultiplier: 1.5,
      damageMitigation: 0.08,
    },
    rewardOverrides: { xpReward: 5000, goldReward: 2500 },
    difficulty: 8, isActive: true, version: 1,
  },
];

export function findDemoEnemyTemplate(idOrSlug: string) {
  return DEMO_ENEMY_TEMPLATES.find((template) => template.id === idOrSlug || template.slug === idOrSlug) ?? null;
}
