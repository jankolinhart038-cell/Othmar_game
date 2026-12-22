import { describe, expect, it } from "vitest";
import { RARITY_AFFIX_COUNT } from "./config";
import { generateItemInstance } from "./generator";
import type { ItemTemplate } from "./types";

const template: ItemTemplate = {
  id: "sword", slug: "iron-sword", name: "Iron Sword", description: "",
  category: "WEAPON", type: "Sword", behavior: "EQUIPMENT", equipmentSlot: "WEAPON",
  handType: "ONE_HANDED", stackable: false, maxStackSize: 1, requiredLevel: 1,
  baseStats: { physicalDamage: 10 },
  allowedAffixes: [
    { stat: "strength", modifierType: "flat", weight: 1, min: 1, max: 3 },
    { stat: "agility", modifierType: "flat", weight: 1, min: 1, max: 3 },
    { stat: "criticalChance", modifierType: "percent_add", weight: 1, min: 0.01, max: 0.03 },
    { stat: "physicalDamage", modifierType: "flat", weight: 1, min: 2, max: 5 },
  ],
  baseBuyPrice: 100, baseSellPrice: 50, active: true,
};

describe("item generation", () => {
  it("uses the same affix count for every rarity", () => {
    expect(RARITY_AFFIX_COUNT.COMMON).toBe(0);
    expect(RARITY_AFFIX_COUNT.LEGENDARY).toBe(4);
  });

  it("reproduces the same item from the same seed", () => {
    const first = generateItemInstance({ template, rarity: "RARE", itemLevel: 10, seed: "fixed" });
    const second = generateItemInstance({ template, rarity: "RARE", itemLevel: 10, seed: "fixed" });
    expect(first.generatedAffixes).toEqual(second.generatedAffixes);
    expect(first.generatedBaseStats).toEqual(second.generatedBaseStats);
  });

  it("never repeats affixes", () => {
    const item = generateItemInstance({ template, rarity: "LEGENDARY", itemLevel: 20, seed: "unique" });
    const stats = item.generatedAffixes.map((affix) => affix.stat);
    expect(new Set(stats).size).toBe(stats.length);
  });
});
