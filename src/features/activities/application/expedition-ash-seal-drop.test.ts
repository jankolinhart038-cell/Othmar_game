import { describe, expect, it } from "vitest";
import { rollExpeditionAshSealDrop } from "./expedition-ash-seal-drop";

describe("expedition Ash Seal drops", () => {
  it("produces deterministic 0, 1 or 2 seal outcomes", () => {
    const seeds = ["seed-a", "seed-b", "seed-c", "seed-d"];
    for (const seed of seeds) {
      expect([0, 1, 2]).toContain(rollExpeditionAshSealDrop(seed));
      expect(rollExpeditionAshSealDrop(seed)).toBe(rollExpeditionAshSealDrop(seed));
    }
  });
});
