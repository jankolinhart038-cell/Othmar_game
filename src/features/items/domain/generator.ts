import { RARITY_AFFIX_COUNT, RARITY_MULTIPLIER } from "./config";
import { createSeededRandom, secureSeed } from "./rng";
import type { GeneratedAffix, ItemInstance, ItemRarity, ItemTemplate } from "./types";

export type GenerateItemInput = {
  template: ItemTemplate;
  rarity: ItemRarity;
  itemLevel: number;
  seed?: string;
  areaMinLevel?: number;
  areaMaxLevel?: number;
};

function roundValue(value: number, modifierType: "flat" | "percent_add" | "percent_mult") {
  if (modifierType === "flat") return Math.round(value);
  return Math.round(value * 1000) / 1000;
}

export function generateItemInstance(input: GenerateItemInput): ItemInstance {
  const seed = input.seed ?? secureSeed();
  const random = createSeededRandom(seed);
  const rarityMultiplier = RARITY_MULTIPLIER[input.rarity];

  const generatedBaseStats = Object.fromEntries(
    Object.entries(input.template.baseStats).map(([stat, base]) => [
      stat,
      roundValue(base * (1 + (input.itemLevel - 1) * 0.04) * rarityMultiplier, "flat"),
    ]),
  );

  const affixCount = RARITY_AFFIX_COUNT[input.rarity];
  if (input.template.allowedAffixes.length < affixCount) {
    throw new Error("Template does not support the requested rarity.");
  }

  const pool = [...input.template.allowedAffixes];
  const generatedAffixes: GeneratedAffix[] = [];
  for (let index = 0; index < affixCount; index += 1) {
    const totalWeight = pool.reduce((sum, affix) => sum + affix.weight, 0);
    let roll = random() * totalWeight;
    let selectedIndex = pool.length - 1;
    for (let poolIndex = 0; poolIndex < pool.length; poolIndex += 1) {
      roll -= pool[poolIndex].weight;
      if (roll <= 0) {
        selectedIndex = poolIndex;
        break;
      }
    }
    const selected = pool.splice(selectedIndex, 1)[0];
    const levelScale = 1 + (input.itemLevel - 1) * 0.025;
    const scaledMin = selected.min * levelScale * rarityMultiplier;
    const scaledMax = selected.max * levelScale * rarityMultiplier;
    const rawValue = scaledMin + random() * (scaledMax - scaledMin);
    generatedAffixes.push({
      ...selected,
      value: roundValue(rawValue, selected.modifierType),
    });
  }

  return {
    id: `instance-${seed}`,
    templateId: input.template.id,
    rarity: input.rarity,
    itemLevel: input.itemLevel,
    generatedBaseStats,
    generatedAffixes,
    generationSeed: seed,
    generationMetadata: {
      areaMinLevel: input.areaMinLevel,
      areaMaxLevel: input.areaMaxLevel,
    },
  };
}
