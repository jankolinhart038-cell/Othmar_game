import { describe, expect, it } from "vitest";
import { expeditionCooldownSkipCost } from "./expedition-cooldown";

describe("expedition cooldown skip pricing", () => {
  it("uses one seal per started five-minute block", () => {
    expect(expeditionCooldownSkipCost(301)).toBe(2);
    expect(expeditionCooldownSkipCost(300)).toBe(1);
    expect(expeditionCooldownSkipCost(1)).toBe(1);
  });

  it("charges nothing for an expired cooldown", () => {
    expect(expeditionCooldownSkipCost(0)).toBe(0);
    expect(expeditionCooldownSkipCost(-10)).toBe(0);
  });
});
