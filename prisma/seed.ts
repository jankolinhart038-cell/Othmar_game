import { Prisma, PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

const templates = [
  {
    id: "iron-sword", slug: "iron-sword", name: "Iron Sword", description: "A plain tempered sword.",
    category: "WEAPON" as const, type: "Sword", behavior: "EQUIPMENT" as const,
    equipmentSlot: "WEAPON" as const, handType: "ONE_HANDED" as const,
    stackable: false, maxStackSize: 1, requiredLevel: 1,
    baseStats: { physicalDamage: 12 },
    allowedAffixes: [
      { stat: "strength", modifierType: "flat", weight: 3, min: 1, max: 4 },
      { stat: "physicalDamage", modifierType: "flat", weight: 2, min: 2, max: 6 },
      { stat: "criticalChance", modifierType: "percent_add", weight: 2, min: 0.01, max: 0.04 },
      { stat: "agility", modifierType: "flat", weight: 1, min: 1, max: 3 },
    ],
    damageType: "PHYSICAL", primaryAttribute: "strength", minDamage: 24, maxDamage: 34,
    healingEffect: null, baseBuyPrice: 120, baseSellPrice: 60, active: true,
  },
  {
    id: "iron-helm", slug: "iron-helm", name: "Iron Helm", description: "A dented iron helm.",
    category: "ARMOR" as const, type: "Helmet", behavior: "EQUIPMENT" as const,
    equipmentSlot: "HELMET" as const, handType: null,
    stackable: false, maxStackSize: 1, requiredLevel: 1,
    baseStats: { armor: 8 },
    allowedAffixes: [
      { stat: "endurance", modifierType: "flat", weight: 3, min: 1, max: 4 },
      { stat: "armor", modifierType: "flat", weight: 3, min: 1, max: 5 },
      { stat: "damageMitigation", modifierType: "percent_add", weight: 1, min: 0.01, max: 0.03 },
      { stat: "luck", modifierType: "flat", weight: 1, min: 1, max: 3 },
    ],
    damageType: null, primaryAttribute: null, minDamage: null, maxDamage: null,
    healingEffect: null, baseBuyPrice: 90, baseSellPrice: 45, active: true,
  },
  {
    id: "health-potion", slug: "health-potion", name: "Crimson Tonic", description: "A stackable restorative tonic.",
    category: "CONSUMABLE" as const, type: "Potion", behavior: "CONSUMABLE" as const,
    equipmentSlot: null, handType: null,
    stackable: true, maxStackSize: 10, requiredLevel: 1,
    baseStats: {}, allowedAffixes: [],
    damageType: null, primaryAttribute: null, minDamage: null, maxDamage: null,
    healingEffect: 25, baseBuyPrice: 20, baseSellPrice: 8, active: true,
  },
];

const enemies: Prisma.EnemyTemplateCreateManyInput[] = [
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
];

const expeditions: Prisma.ExpeditionTemplateCreateManyInput[] = [
  {
    id: "short-route",
    locationId: "vesperfall",
    name: "Vesperfall Road",
    slug: "short-route",
    description: "A short patrol along the road outside Vesperfall.",
    minLevel: 1,
    maxLevel: 10,
    encounterCount: 1,
    encounterIntervalSeconds: 5,
    allowedEnemyIds: ["ashen-rat"],
    allowedRanks: ["NORMAL"],
    rankWeights: { NORMAL: 1, ELITE: 0 },
    enemyLevelOffset: 0,
    rewards: {
      xpPerEnemy: 20,
      goldPerEnemy: 8,
      itemDrops: [{ templateId: "iron-sword", rarity: "COMMON", quantity: 1, chance: 1 }],
    },
    completionBonus: { xp: 25, gold: 12, items: [] },
    isActive: true,
  },
  {
    id: "ashen-patrol",
    locationId: "vesperfall",
    name: "Ashen Patrol",
    slug: "ashen-patrol",
    description: "A longer patrol through ground held by an ashbound pack.",
    minLevel: 5,
    maxLevel: 25,
    encounterCount: 3,
    encounterIntervalSeconds: 10,
    allowedEnemyIds: ["corrupted-wolf", "alpha-wolf"],
    allowedRanks: ["NORMAL", "ELITE"],
    rankWeights: { NORMAL: 0.75, ELITE: 0.25 },
    enemyLevelOffset: 1,
    rewards: {
      xpPerEnemy: 45,
      goldPerEnemy: 20,
      itemDrops: [{ templateId: "iron-helm", rarity: "COMMON", quantity: 1, chance: 0.25 }],
    },
    completionBonus: { xp: 100, gold: 60, items: [] },
    isActive: true,
  },
];

const quests: Prisma.QuestTemplateCreateManyInput[] = [
  {
    id: "first-foray",
    locationId: "vesperfall",
    name: "First Foray",
    slug: "first-foray",
    description: "Complete a patrol beyond the settlement walls.",
    prerequisiteIds: [],
    enemyTemplateId: "ashen-rat",
    encounterLevel: 1,
    durationSeconds: 5,
    requiredLevel: 1,
    objectives: [{ type: "EXPEDITIONS_COMPLETED", targetId: "short-route", targetCount: 1, label: "Complete Vesperfall Road" }],
    rewards: { xp: 45, gold: 20, items: [{ templateId: "health-potion", rarity: "COMMON", quantity: 1 }] },
    isActive: true,
  },
  {
    id: "wolf-hunter",
    locationId: "vesperfall",
    name: "Wolf Hunter",
    slug: "wolf-hunter",
    description: "Defeat an ash-corrupted wolf.",
    prerequisiteIds: ["first-foray"],
    enemyTemplateId: "corrupted-wolf",
    encounterLevel: 1,
    durationSeconds: 5,
    requiredLevel: 1,
    objectives: [{ type: "ENEMY_DEFEATED", targetId: "corrupted-wolf", targetCount: 1, label: "Defeat a Corrupted Wolf" }],
    rewards: { xp: 60, gold: 30, items: [{ templateId: "iron-helm", rarity: "COMMON", quantity: 1 }] },
    isActive: true,
  },
  {
    id: "recover-the-blade",
    locationId: "vesperfall",
    name: "Recover the Blade",
    slug: "recover-the-blade",
    description: "Acquire an Iron Sword from a local reward source.",
    prerequisiteIds: [],
    enemyTemplateId: "ashen-rat",
    encounterLevel: 1,
    durationSeconds: 5,
    requiredLevel: 1,
    objectives: [{ type: "ITEM_ACQUIRED", targetId: "iron-sword", targetCount: 1, label: "Acquire an Iron Sword" }],
    rewards: { xp: 30, gold: 15, items: [] },
    isActive: true,
  },
];

async function main() {
  await prisma.itemTemplate.createMany({
    skipDuplicates: true,
    data: templates.map((template) => ({
        id: template.id,
        slug: template.slug,
        name: template.name,
        description: template.description,
        category: template.category,
        type: template.type,
        behavior: template.behavior,
        equipmentSlot: template.equipmentSlot,
        handType: template.handType,
        stackable: template.stackable,
        maxStackSize: template.maxStackSize,
        requiredLevel: template.requiredLevel,
        baseStats: template.baseStats,
        allowedAffixes: template.allowedAffixes,
        damageType: template.damageType,
        primaryAttribute: template.primaryAttribute,
        minDamage: template.minDamage,
        maxDamage: template.maxDamage,
        healingEffect: template.healingEffect,
        baseBuyPrice: template.baseBuyPrice,
        baseSellPrice: template.baseSellPrice,
        active: template.active,
    })),
  });
  await prisma.enemyTemplate.createMany({ skipDuplicates: true, data: enemies });
  await prisma.expeditionTemplate.createMany({ skipDuplicates: true, data: expeditions });
  await prisma.questTemplate.createMany({ skipDuplicates: true, data: quests });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
