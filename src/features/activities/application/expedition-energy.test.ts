import { describe, expect, it } from "vitest";
import { expeditionDifficultyEnergyCost, gameDayKeyUTC } from "./expedition-energy";

describe("expedition energy configuration", () => {
  it("maps every difficulty tier to the approved energy cost", () => {
    expect(expeditionDifficultyEnergyCost("EASY")).toBe(10);
    expect(expeditionDifficultyEnergyCost("NORMAL")).toBe(20);
    expect(expeditionDifficultyEnergyCost("HARD")).toBe(30);
    expect(expeditionDifficultyEnergyCost("VERY_HARD")).toBe(40);
  });

  it("uses a UTC game-day key", () => {
    expect(gameDayKeyUTC(new Date("2026-12-30T23:59:59.000Z"))).toBe("2026-12-30");
  });
});
