import type { EquipmentSlot, ItemInstance, ItemTemplate } from "./types";

export type EquipmentState = Partial<Record<EquipmentSlot, ItemInstance>>;

export const EQUIPMENT_SLOTS: readonly EquipmentSlot[] = [
  "HELMET","CHEST","WEAPON","OFF_HAND","PANTS","GLOVES","BOOTS",
  "SPECIAL_1","SPECIAL_2","SPECIAL_3",
];

export function canEquipTemplate(template: ItemTemplate, slot: EquipmentSlot, characterLevel: number) {
  if (template.behavior !== "EQUIPMENT" || template.equipmentSlot !== slot) return false;
  if (template.requiredLevel > characterLevel) return false;
  return true;
}

export function validateTwoHandedConflict(
  template: ItemTemplate,
  equipment: EquipmentState,
) {
  if (template.category === "WEAPON" && template.handType === "TWO_HANDED" && equipment.OFF_HAND) {
    return "OFF_HAND";
  }
  return null;
}

export function aggregateEquipmentAffixes(equipment: EquipmentState) {
  const totals: Record<string, number> = {};
  for (const instance of Object.values(equipment)) {
    if (!instance) continue;
    for (const affix of instance.generatedAffixes) {
      totals[affix.stat] = (totals[affix.stat] ?? 0) + affix.value;
    }
  }
  return totals;
}
