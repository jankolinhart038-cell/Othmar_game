import { describe, expect, it } from "vitest";
import { ITEM_RARITY_PRESENTATION, getItemRarityPresentation } from "./item-rarity";

describe("item rarity presentation", () => {
  it("maps every supported rarity to a distinct framed visual style", () => {
    const rarities = ["COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY"] as const;
    const frames = rarities.map((rarity) => ITEM_RARITY_PRESENTATION[rarity].frameSrc);
    const accents = rarities.map((rarity) => ITEM_RARITY_PRESENTATION[rarity].accent);

    expect(Object.keys(ITEM_RARITY_PRESENTATION)).toEqual(rarities);
    expect(new Set(frames).size).toBe(rarities.length);
    expect(new Set(accents).size).toBe(rarities.length);
  });

  it("uses a neutral frame and readable label for missing or unknown rarity values", () => {
    const missing = getItemRarityPresentation(undefined);
    const unknown = getItemRarityPresentation("MYTHIC");

    expect(missing.key).toBe("UNKNOWN");
    expect(missing.label).toBeNull();
    expect(unknown.key).toBe("UNKNOWN");
    expect(unknown.label).toBe("MYTHIC");
    expect(unknown.frameSrc).toBe("/assets/UI/basic_item.png");
    expect(unknown.accent).toBe(missing.accent);
  });

  it("normalizes supported rarity values without losing their canonical label", () => {
    expect(getItemRarityPresentation("rare")).toEqual(ITEM_RARITY_PRESENTATION.RARE);
  });
});
