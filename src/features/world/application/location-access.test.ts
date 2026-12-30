import { describe, expect, it } from "vitest";
import { WORLD_LOCATIONS } from "../domain/location-registry";
import { evaluateLocationRequirements } from "./location-access";

describe("location unlock evaluation", () => {
  it("supports minimum level, quest completion and combined requirements", () => {
    expect(evaluateLocationRequirements(
      [{ type: "MIN_LEVEL", value: 8 }],
      8,
      new Set(),
    )[0].satisfied).toBe(true);
    expect(evaluateLocationRequirements(
      [{ type: "QUEST_COMPLETED", questId: "travel-mirewatch" }],
      1,
      new Set(["travel-mirewatch"]),
    )[0].satisfied).toBe(true);
    expect(evaluateLocationRequirements([
      { type: "MIN_LEVEL", value: 8 },
      { type: "QUEST_COMPLETED", questId: "travel-mirewatch" },
    ], 8, new Set(["travel-mirewatch"])).every((item) => item.satisfied)).toBe(true);
    expect(evaluateLocationRequirements([
      { type: "MIN_LEVEL", value: 8 },
      { type: "QUEST_COMPLETED", questId: "travel-mirewatch" },
    ], 8, new Set()).some((item) => !item.satisfied)).toBe(true);
  });

  it("does not use recommended level as an entry gate", () => {
    const spire = WORLD_LOCATIONS.find((location) => location.id === "othmars-spire")!;
    expect(spire.recommendedMinLevel).toBe(20);
    expect(evaluateLocationRequirements(
      [{ type: "MIN_LEVEL", value: 1 }],
      1,
      new Set(),
    ).every((item) => item.satisfied)).toBe(true);
  });
});
