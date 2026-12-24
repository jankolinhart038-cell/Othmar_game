import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/database/client";
import { usesDemoPersistence } from "@/infrastructure/database/persistence-mode";
import { calculateDerivedStats } from "@/features/characters/domain/derived-stats";
import { getDemoInventory } from "@/features/items/infrastructure/demo-item-store";
import { getDemoTemplate } from "@/features/items/infrastructure/demo-catalog";
import type { CombatSnapshot } from "../domain/types";

type CombatCharacter = {
  id: string;
  name: string;
  level: number;
  strength: number;
  agility: number;
  intelligence: number;
  endurance: number;
  luck: number;
};

const affixSchema = z.object({
  stat: z.string(),
  modifierType: z.enum(["flat", "percent_add", "percent_mult"]),
  value: z.number(),
});

function readStatMap(value: unknown): Record<string, number> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1])),
  );
}

function readAffixes(value: unknown) {
  const parsed = z.array(affixSchema).safeParse(value);
  return parsed.success ? parsed.data : [];
}

function equipmentValue(
  items: Array<{ generatedBaseStats: unknown; generatedAffixes: unknown }>,
  stat: string,
  baseValue = 0,
) {
  let flat = 0;
  let percentAdd = 0;
  let percentMultiplier = 1;
  for (const item of items) {
    flat += readStatMap(item.generatedBaseStats)[stat] ?? 0;
    for (const affix of readAffixes(item.generatedAffixes)) {
      if (affix.stat !== stat) continue;
      if (affix.modifierType === "flat") flat += affix.value;
      else if (affix.modifierType === "percent_add") percentAdd += affix.value;
      else percentMultiplier *= 1 + affix.value;
    }
  }
  return (baseValue + flat) * (1 + percentAdd) * percentMultiplier;
}

function baseAttributes(character: CombatCharacter, items: Array<{ generatedBaseStats: unknown; generatedAffixes: unknown }>) {
  return {
    strength: Math.max(0, Math.round(equipmentValue(items, "strength", character.strength))),
    agility: Math.max(0, Math.round(equipmentValue(items, "agility", character.agility))),
    intelligence: Math.max(0, Math.round(equipmentValue(items, "intelligence", character.intelligence))),
    endurance: Math.max(0, Math.round(equipmentValue(items, "endurance", character.endurance))),
    luck: Math.max(0, Math.round(equipmentValue(items, "luck", character.luck))),
  };
}

function demoSnapshot(character: CombatCharacter): CombatSnapshot {
  const inventory = getDemoInventory(character.id);
  const equipment = Object.values(inventory.equipment).filter((item) => item !== undefined);
  const derived = calculateDerivedStats(character);
  const weaponItem = inventory.equipment.WEAPON;
  const template = weaponItem ? getDemoTemplate(weaponItem.templateId) : null;
  const flat = (stat: string) => equipment
    .flatMap((item) => item.affixes)
    .filter((affix) => affix.stat === stat && affix.modifierType === "flat")
    .reduce((sum, affix) => sum + affix.value, 0);

  return {
    id: character.id,
    name: character.name,
    maximumHp: derived.maximumHp,
    remainingHp: derived.maximumHp,
    strength: character.strength,
    agility: character.agility,
    intelligence: character.intelligence,
    endurance: character.endurance,
    luck: character.luck,
    weapon: template && weaponItem ? {
      templateId: template.id,
      name: template.name,
      damageType: template.damageType ?? "PHYSICAL",
      primaryAttribute: template.primaryAttribute ?? "strength",
      minDamage: template.minDamage ?? 1,
      maxDamage: template.maxDamage ?? 1,
    } : null,
    armor: flat("armor"),
    magicalDefense: flat("magicalDefense"),
    evadeChance: Math.min(0.30, derived.dodgeChance + flat("dodge")),
    criticalChance: Math.min(0.50, derived.criticalChance + flat("criticalChance")),
    criticalDamageMultiplier: derived.criticalDamageMultiplier + flat("criticalDamage"),
    damageMitigation: derived.damageMitigation + flat("damageMitigation"),
    physicalArmorPenetration: derived.physicalArmorPenetration,
    magicalDefensePenetration: derived.magicalDefensePenetration,
  };
}

export async function buildCombatSnapshot(
  character: CombatCharacter,
  tx?: Prisma.TransactionClient,
): Promise<CombatSnapshot> {
  if (usesDemoPersistence()) return demoSnapshot(character);

  const database = tx ?? prisma;
  const equipmentRows = await database.characterEquipment.findMany({
    where: { characterId: character.id },
    include: { item: { include: { template: true } } },
  });
  const items = equipmentRows.map((row) => row.item);
  const attributes = baseAttributes(character, items);
  const derived = calculateDerivedStats(attributes);
  const weaponRow = equipmentRows.find((row) => row.slot === "WEAPON")?.item;
  const weaponTemplate = weaponRow?.template;
  const weaponDamage = weaponRow
    ? equipmentValue([weaponRow], "physicalDamage")
    : 0;

  return {
    id: character.id,
    name: character.name,
    maximumHp: derived.maximumHp,
    remainingHp: derived.maximumHp,
    ...attributes,
    weapon: weaponRow && weaponTemplate ? {
      templateId: weaponTemplate.id,
      name: weaponTemplate.name,
      damageType: weaponTemplate.damageType === "MAGICAL" ? "MAGICAL" : "PHYSICAL",
      primaryAttribute: weaponTemplate.primaryAttribute === "agility" || weaponTemplate.primaryAttribute === "intelligence"
        ? weaponTemplate.primaryAttribute
        : "strength",
      minDamage: Math.max(1, (weaponTemplate.minDamage ?? 1) + weaponDamage),
      maxDamage: Math.max(1, (weaponTemplate.maxDamage ?? 1) + weaponDamage),
    } : null,
    armor: equipmentValue(items, "armor"),
    magicalDefense: equipmentValue(items, "magicalDefense"),
    evadeChance: Math.min(0.30, equipmentValue(items, "dodge", derived.dodgeChance)),
    criticalChance: Math.min(0.50, equipmentValue(items, "criticalChance", derived.criticalChance)),
    criticalDamageMultiplier: equipmentValue(items, "criticalDamage", derived.criticalDamageMultiplier),
    damageMitigation: equipmentValue(items, "damageMitigation", derived.damageMitigation),
    physicalArmorPenetration: equipmentValue(items, "physicalArmorPenetration", derived.physicalArmorPenetration),
    magicalDefensePenetration: equipmentValue(items, "magicalDefensePenetration", derived.magicalDefensePenetration),
  };
}
