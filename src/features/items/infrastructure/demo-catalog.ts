import type { ItemTemplate } from "../domain/types";

export const DEMO_TEMPLATES: ItemTemplate[] = [
  {
    id: "iron-sword", slug: "iron-sword", name: "Iron Sword", description: "A plain tempered sword.",
    imagePath: "/assets/weapons/sword0.png",
    category: "WEAPON", type: "Sword", behavior: "EQUIPMENT", equipmentSlot: "WEAPON",
    handType: "ONE_HANDED", stackable: false, maxStackSize: 1, requiredLevel: 1,
    baseStats: { physicalDamage: 12 },
    allowedAffixes: [
      { stat: "strength", modifierType: "flat", weight: 3, min: 1, max: 4 },
      { stat: "physicalDamage", modifierType: "flat", weight: 2, min: 2, max: 6 },
      { stat: "criticalChance", modifierType: "percent_add", weight: 2, min: 0.01, max: 0.04 },
      { stat: "agility", modifierType: "flat", weight: 1, min: 1, max: 3 },
    ],
    baseBuyPrice: 120, baseSellPrice: 60, active: true,
    damageType: "PHYSICAL",
    primaryAttribute: "strength",
    minDamage: 24,
    maxDamage: 34,
  },
  {
    id: "iron-helm", slug: "iron-helm", name: "Iron Helm", description: "A dented iron helm.",
    category: "ARMOR", type: "Helmet", behavior: "EQUIPMENT", equipmentSlot: "HELMET",
    handType: null, stackable: false, maxStackSize: 1, requiredLevel: 1,
    baseStats: { armor: 8 },
    allowedAffixes: [
      { stat: "endurance", modifierType: "flat", weight: 3, min: 1, max: 4 },
      { stat: "armor", modifierType: "flat", weight: 3, min: 1, max: 5 },
      { stat: "damageMitigation", modifierType: "percent_add", weight: 1, min: 0.01, max: 0.03 },
      { stat: "luck", modifierType: "flat", weight: 1, min: 1, max: 3 },
    ],
    baseBuyPrice: 90, baseSellPrice: 45, active: true,
  },
  {
    id: "health-potion", slug: "health-potion", name: "Crimson Tonic", description: "A stackable restorative tonic.",
    category: "CONSUMABLE", type: "Potion", behavior: "CONSUMABLE", equipmentSlot: null,
    handType: null, stackable: true, maxStackSize: 25, requiredLevel: 1,
    baseStats: {}, allowedAffixes: [],
    baseBuyPrice: 20, baseSellPrice: 8, active: true,
    healingEffect: 25,
  },
];

export function getDemoTemplate(id: string) {
  return DEMO_TEMPLATES.find((template) => template.id === id || template.slug === id) ?? null;
}
