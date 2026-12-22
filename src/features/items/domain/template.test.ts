import { describe, expect, it } from "vitest";
import { itemTemplateSchema } from "./template";

describe("item template validation", () => {
  it("rejects unknown stat identifiers", () => {
    const result = itemTemplateSchema.safeParse({
      slug: "test-sword", name: "Test Sword", description: "",
      category: "WEAPON", type: "Sword", behavior: "EQUIPMENT", equipmentSlot: "WEAPON",
      handType: "ONE_HANDED", stackable: false, maxStackSize: 1, requiredLevel: 1,
      baseStats: { physicalDamage: 10 },
      allowedAffixes: [{ stat: "notReal", modifierType: "flat", weight: 1, min: 1, max: 2 }],
      baseBuyPrice: 10, baseSellPrice: 5, active: true,
    });
    expect(result.success).toBe(false);
  });
});
