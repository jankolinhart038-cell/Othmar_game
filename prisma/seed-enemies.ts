import type { Prisma, PrismaClient } from "@prisma/client";

export const enemies: Array<Prisma.EnemyTemplateCreateManyInput & {
  storyQuestSlug?: string | null;
}> = [
  {
    id: "ashen-rat",
    slug: "ashen-rat",
    name: "Ashen Rat",
    description: "A weak scavenger weakened by the ash.",
    rank: "NORMAL",
    archetype: "BEAST",
    attackType: "PHYSICAL",
    minLevel: 1,
    maxLevel: 10,
    statOverrides: {
      maxHp: 5, minDamage: 1, maxDamage: 1, armor: 0, magicalDefense: 0,
      evadeChance: 0, criticalChance: 0, criticalDamageMultiplier: 1.4, damageMitigation: 0,
    },
    rewardOverrides: { xpReward: 20, goldReward: 8 },
    difficulty: 1,
    version: 1,
    isActive: true,
  },
  {
    id: "corrupted-wolf",
    slug: "corrupted-wolf",
    name: "Corrupted Wolf",
    description: "A lean hunter marked by the ash.",
    imagePath: "/assets/enemies/wolf.jpeg",
    rank: "NORMAL",
    archetype: "BEAST",
    attackType: "PHYSICAL",
    minLevel: 1,
    maxLevel: 30,
    statOverrides: {
      maxHp: 40, minDamage: 2, maxDamage: 4, armor: 0, magicalDefense: 0,
      evadeChance: 0.02, criticalChance: 0.02, criticalDamageMultiplier: 1.4, damageMitigation: 0,
    },
    rewardOverrides: { xpReward: 45, goldReward: 20 },
    difficulty: 2,
    version: 1,
    isActive: true,
  },
  {
    id: "alpha-wolf",
    slug: "alpha-wolf",
    name: "Alpha Wolf",
    description: "A seasoned pack leader guarding the frontier.",
    imagePath: "/assets/enemies/wolf.jpeg",
    rank: "ELITE",
    archetype: "BEAST",
    attackType: "PHYSICAL",
    minLevel: 5,
    maxLevel: 50,
    statOverrides: {
      maxHp: 90, minDamage: 4, maxDamage: 7, armor: 4, magicalDefense: 2,
      evadeChance: 0.04, criticalChance: 0.05, criticalDamageMultiplier: 1.5, damageMitigation: 0.02,
    },
    rewardOverrides: { xpReward: 100, goldReward: 55 },
    difficulty: 5,
    version: 1,
    isActive: true,
  },
  {
    id: "lord-of-haze",
    slug: "lord-of-haze",
    name: "Lord of the Haze",
    description: "The first major demonic presence to gather at Mirewatch.",
    rank: "BOSS",
    archetype: "MAGE",
    attackType: "MAGICAL",
    minLevel: 10,
    maxLevel: 100,
    statOverrides: {
      maxHp: 800,
      minDamage: 25,
      maxDamage: 38,
      armor: 80,
      magicalDefense: 120,
      evadeChance: 0.05,
      criticalChance: 0.12,
      criticalDamageMultiplier: 1.5,
      damageMitigation: 0.08,
    },
    rewardOverrides: { xpReward: 500, goldReward: 250 },
    abilities: [
      {
        id: "haze-power-strike",
        name: "Haze Power Strike",
        description: "The Lord channels the Haze into a devastating strike.",
        activationChance: 1,
        cooldownTurns: 2,
        maxUses: 2,
        conditions: {},
        effect: { type: "POWER_STRIKE", damageMultiplier: 2 },
      },
      {
        id: "haze-poison",
        name: "Haze Poison",
        description: "The Lord infects the target with demonic Haze.",
        activationChance: 1,
        cooldownTurns: 3,
        maxUses: 2,
        conditions: { selfHpAtMost: 0.5 },
        effect: { type: "POISON", damagePercentOfTargetMaxHp: 0.05 },
      },
    ],
    bossPhases: [
      {
        id: "haze-enraged",
        name: "Haze Enraged",
        hpAtMost: 0.65,
        damageMultiplier: 1.2,
        abilityIds: ["haze-power-strike"],
      },
      {
        id: "haze-breaking",
        name: "Haze Breaking",
        hpAtMost: 0.3,
        damageMultiplier: 1.5,
        abilityIds: ["haze-poison"],
      },
    ],
    locationSlug: "mirewatch",
    storyQuestSlug: "mirewatch-q6",
    isStoryBoss: true,
    failureCooldownSeconds: 60,
    difficulty: 8,
    version: 1,
    isActive: true,
  },
];

/**
 * Idempotently applies seed-owned enemy values. Migration 20261222113000 pre-inserts
 * Corrupted Wolf and Alpha Wolf with empty overrides, so skipDuplicates alone cannot
 * reconcile their balancing data.
 */
export async function upsertSeedEnemyTemplates(client: PrismaClient) {
  for (const enemy of enemies) {
    const { id, ...values } = enemy;
    await client.enemyTemplate.upsert({
      where: { id },
      create: enemy,
      update: values,
    });
  }
}
