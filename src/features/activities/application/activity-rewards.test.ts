import { describe, expect, it } from "vitest";
import { parseActivityRewards } from "./activity-rewards";

describe("parseActivityRewards", () => {
  it("parses valid reward configuration with defaults", () => {
    expect(parseActivityRewards({ xp: 45, gold: 20 })).toEqual({
      xp: 45,
      gold: 20,
      items: [],
    });

    expect(
      parseActivityRewards({
        xp: 100,
        gold: 50,
        items: [{ templateId: "health-potion" }],
      }),
    ).toEqual({
      xp: 100,
      gold: 50,
      items: [{ templateId: "health-potion", rarity: "COMMON", quantity: 1 }],
    });
  });

  it("rejects negative rewards or invalid item quantities", () => {
    expect(() => parseActivityRewards({ xp: -1, gold: 0 })).toThrow();
    expect(() =>
      parseActivityRewards({
        xp: 10,
        gold: 10,
        items: [{ templateId: "iron-sword", quantity: 0 }],
      }),
    ).toThrow();
  });
});
