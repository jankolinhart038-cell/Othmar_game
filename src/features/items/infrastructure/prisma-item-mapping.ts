import type { EquipmentSlot, ItemTemplate } from "../domain/types";

type PrismaItemTemplateRow = {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: "WEAPON" | "OFF_HAND" | "ARMOR" | "SPECIAL" | "CONSUMABLE";
  type: string;
  behavior: "EQUIPMENT" | "CONSUMABLE";
  equipmentSlot: EquipmentSlot | null;
  handType: "ONE_HANDED" | "TWO_HANDED" | null;
  stackable: boolean;
  maxStackSize: number;
  requiredLevel: number;
  baseStats: unknown;
  allowedAffixes: unknown;
  damageType: string | null;
  primaryAttribute: string | null;
  minDamage: number | null;
  maxDamage: number | null;
  healingEffect: number | null;
  baseBuyPrice: number;
  baseSellPrice: number;
  active: boolean;
};

export function toItemTemplate(row: PrismaItemTemplateRow): ItemTemplate {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    category: row.category,
    type: row.type,
    behavior: row.behavior,
    equipmentSlot: row.equipmentSlot,
    handType: row.handType,
    stackable: row.stackable,
    maxStackSize: row.maxStackSize,
    requiredLevel: row.requiredLevel,
    baseStats: row.baseStats as Record<string, number>,
    allowedAffixes: row.allowedAffixes as ItemTemplate["allowedAffixes"],
    baseBuyPrice: row.baseBuyPrice,
    baseSellPrice: row.baseSellPrice,
    active: row.active,
    damageType: row.damageType as "PHYSICAL" | "MAGICAL" | undefined,
    primaryAttribute: row.primaryAttribute as "strength" | "agility" | "intelligence" | undefined,
    minDamage: row.minDamage ?? undefined,
    maxDamage: row.maxDamage ?? undefined,
    healingEffect: row.healingEffect ?? undefined,
  };
}
