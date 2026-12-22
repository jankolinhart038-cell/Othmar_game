import { describe, expect, it } from "vitest";
import { aggregateEquipmentAffixes, canEquipTemplate } from "./equipment";
import type { ItemTemplate } from "./types";

const template: ItemTemplate = {
  id: "sword", slug: "iron-sword", name: "Iron Sword", description: "",
  category: "WEAPON", type: "Sword", behavior: "EQUIPMENT", equipmentSlot: "WEAPON",
  handType: "ONE_HANDED", stackable: false, maxStackSize: 1, requiredLevel: 1,
  baseStats: { physicalDamage: 10 }, allowedAffixes: [], baseBuyPrice: 100,
  baseSellPrice: 50, active: true,
};

describe("equipment domain", () => {
  it("validates compatible slot and level", () => {
    expect(canEquipTemplate(template, "WEAPON", 1)).toBe(true);
    expect(canEquipTemplate(template, "CHEST", 1)).toBe(false);
  });

  it("rejects insufficient character level", () => {
    expect(canEquipTemplate({ ...template, requiredLevel: 5 }, "WEAPON", 4)).toBe(false);
  });

  it("aggregates equipment affixes", () => {
    const totals = aggregateEquipmentAffixes({
      WEAPON: {
        id: "i", templateId: "s", rarity: "RARE", itemLevel: 1,
        generatedBaseStats: {}, generationSeed: "seed", generationMetadata: {},
        generatedAffixes: [{ stat: "strength", modifierType: "flat", weight: 1, min: 1, max: 2, value: 3 }],
      },
    });
    expect(totals.strength).toBe(3);
  });
});
