import { describe, expect, it } from "vitest";
import { createCombatRandom, randomInteger } from "./rng";

describe("combat RNG", () => {
  it("is reproducible", () => {
    expect([...Array(5)].map(() => createCombatRandom("seed")())).toEqual([...Array(5)].map(() => createCombatRandom("seed")()));
  });

  it("selects inclusive integer ranges", () => {
    const random = createCombatRandom("range");
    for (let index = 0; index < 20; index += 1) {
      const value = randomInteger(random, 24, 34);
      expect(value).toBeGreaterThanOrEqual(24);
      expect(value).toBeLessThanOrEqual(34);
    }
  });
});
