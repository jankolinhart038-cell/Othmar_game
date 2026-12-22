import { PrismaClient } from "@prisma/client";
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
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
