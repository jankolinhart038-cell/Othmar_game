import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/database/client";
import { usesDemoPersistence } from "@/infrastructure/database/persistence-mode";
import { calculateDerivedStats } from "@/features/characters/domain/derived-stats";
import { getDemoInventory } from "@/features/items/infrastructure/demo-item-store";
import { getDemoTemplate } from "@/features/items/infrastructure/demo-catalog";
import { readCharacterAppearance } from "@/features/characters/domain/appearance";
import type { CharacterRace } from "@/features/characters/domain/races";
import type { CombatSnapshot } from "../domain/types";
import type { EnemySnapshot } from "@/features/enemies/domain/types";

type CombatCharacter = {
  id: string;
  name: string;
  level: number;
  strength: number;
  agility: number;
  intelligence: number;
  endurance: number;
  luck: number;
  race: CharacterRace;
  appearance: unknown;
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
    visuals: {
      kind: "PLAYER",
      race: character.race,
      appearance: readCharacterAppearance(character.appearance, character.race),
    },
    weapon: template && weaponItem ? {
      templateId: template.id,
      name: template.name,
      damageType: template.damageType ?? "PHYSICAL",
      primaryAttribute: template.primaryAttribute ?? "strength",
      minDamage: template.minDamage ?? 1,
      maxDamage: template.maxDamage ?? 1,
      imagePath: template.imagePath ?? null,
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
  return buildCombatSnapshotWithEquipment(character, equipmentRows);
}

export function buildCombatSnapshotWithEquipment(
  character: CombatCharacter,
  equipmentRows: Array<{
    slot: "HELMET" | "CHEST" | "WEAPON" | "OFF_HAND" | "PANTS" | "GLOVES" | "BOOTS" | "SPECIAL_1" | "SPECIAL_2" | "SPECIAL_3";
    item: {
      generatedBaseStats: unknown;
      generatedAffixes: unknown;
      template: {
        id: string;
        name: string;
        damageType: string | null;
        primaryAttribute: string | null;
        minDamage: number | null;
        maxDamage: number | null;
        imagePath: string | null;
      };
    };
  }>,
): CombatSnapshot {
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
    visuals: {
      kind: "PLAYER",
      race: character.race,
      appearance: readCharacterAppearance(character.appearance, character.race),
    },
    weapon: weaponRow && weaponTemplate ? {
      templateId: weaponTemplate.id,
      name: weaponTemplate.name,
      damageType: weaponTemplate.damageType === "MAGICAL" ? "MAGICAL" : "PHYSICAL",
      primaryAttribute: weaponTemplate.primaryAttribute === "agility" || weaponTemplate.primaryAttribute === "intelligence"
        ? weaponTemplate.primaryAttribute
        : "strength",
      minDamage: Math.max(1, (weaponTemplate.minDamage ?? 1) + weaponDamage),
      maxDamage: Math.max(1, (weaponTemplate.maxDamage ?? 1) + weaponDamage),
      imagePath: weaponTemplate.imagePath ?? null,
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

export function toEnemyCombatSnapshot(snapshot: EnemySnapshot, combatantId: string): CombatSnapshot {
  return {
    id: combatantId,
    name: snapshot.name,
    maximumHp: snapshot.stats.maxHp,
    remainingHp: snapshot.stats.maxHp,
    strength: 10,
    agility: 10,
    intelligence: 10,
    endurance: 10,
    luck: 10,
    weapon: null,
    visuals: {
      kind: "ENEMY",
      imagePath: snapshot.imagePath ?? null,
      weaponImagePath: snapshot.weaponImagePath ?? null,
      archetype: snapshot.archetype,
    },
    directAttack: {
      attackType: snapshot.stats.attackType,
      minDamage: snapshot.stats.minDamage,
      maxDamage: snapshot.stats.maxDamage,
    },
    enemyMetadata: {
      templateId: snapshot.templateId,
      templateVersion: snapshot.templateVersion,
      generatorVersion: snapshot.generatorVersion,
      encounterLevel: snapshot.encounterLevel,
      rank: snapshot.rank,
      archetype: snapshot.archetype,
      generationSeed: snapshot.generationSeed,
    },
    abilities: snapshot.abilities ?? [],
    bossPhases: snapshot.bossPhases ?? [],
    armor: snapshot.stats.armor,
    magicalDefense: snapshot.stats.magicalDefense,
    evadeChance: snapshot.stats.evadeChance,
    criticalChance: snapshot.stats.criticalChance,
    criticalDamageMultiplier: snapshot.stats.criticalDamageMultiplier,
    damageMitigation: snapshot.stats.damageMitigation,
    physicalArmorPenetration: 0,
    magicalDefensePenetration: 0,
  };
}
