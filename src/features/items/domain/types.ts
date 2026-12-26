export type ItemCategory = "WEAPON" | "OFF_HAND" | "ARMOR" | "SPECIAL" | "CONSUMABLE";
export type ItemBehavior = "EQUIPMENT" | "CONSUMABLE";
export type ItemRarity = "COMMON" | "UNCOMMON" | "RARE" | "EPIC" | "LEGENDARY";
export type EquipmentSlot =
  | "HELMET" | "CHEST" | "WEAPON" | "OFF_HAND" | "PANTS"
  | "GLOVES" | "BOOTS" | "SPECIAL_1" | "SPECIAL_2" | "SPECIAL_3";
export type HandType = "ONE_HANDED" | "TWO_HANDED";
export type ModifierType = "flat" | "percent_add" | "percent_mult";

export type AffixDefinition = {
  stat: string;
  modifierType: ModifierType;
  weight: number;
  min: number;
  max: number;
};

export type ItemTemplate = {
  id: string;
  slug: string;
  name: string;
  description: string;
  imagePath?: string | null;
  category: ItemCategory;
  type: string;
  behavior: ItemBehavior;
  equipmentSlot: EquipmentSlot | null;
  handType: HandType | null;
  stackable: boolean;
  maxStackSize: number;
  requiredLevel: number;
  baseStats: Record<string, number>;
  allowedAffixes: AffixDefinition[];
  baseBuyPrice: number;
  baseSellPrice: number;
  active: boolean;
  damageType?: "PHYSICAL" | "MAGICAL";
  primaryAttribute?: "strength" | "agility" | "intelligence";
  minDamage?: number;
  maxDamage?: number;
  healingEffect?: number;
};

export type GeneratedAffix = AffixDefinition & { value: number };
export type ItemInstance = {
  id: string;
  templateId: string;
  rarity: ItemRarity;
  itemLevel: number;
  generatedBaseStats: Record<string, number>;
  generatedAffixes: GeneratedAffix[];
  generationSeed: string;
  generationMetadata: { areaMinLevel?: number; areaMaxLevel?: number };
};
