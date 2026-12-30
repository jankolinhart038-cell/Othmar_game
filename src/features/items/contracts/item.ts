import type { EquipmentSlot, ItemRarity } from "../domain/types";

export type ItemDto = {
  id: string;
  templateId: string;
  name: string;
  description: string;
  category: string;
  type: string;
  rarity: ItemRarity;
  itemLevel: number;
  requiredLevel: number;
  equipmentSlot: EquipmentSlot | null;
  handType: "ONE_HANDED" | "TWO_HANDED" | null;
  baseStats: Record<string, number>;
  affixes: { stat: string; modifierType: string; value: number }[];
  quantity: number;
  stackable: boolean;
  slotIndex: number | null;
  equippedSlot: EquipmentSlot | null;
  baseBuyPrice: number;
  baseSellPrice: number;
};

export type InventoryDto = {
  capacity: number;
  nextExpansion?: { slots: number; goldCost: number } | null;
  entries: ItemDto[];
  equipment: Partial<Record<EquipmentSlot, ItemDto>>;
};
