import { describe, expect, it } from "vitest";
import { generateDropLevel, InvalidDropLevelError } from "./drop-level";

describe("drop level", () => {
  it("applies character and area bounds", () => {
    expect(generateDropLevel(3, 1, 10, () => 0)).toBe(1);
    expect(generateDropLevel(8, 1, 10, () => 1)).toBe(10);
    expect(() => generateDropLevel(30, 1, 10, () => 0.5)).toThrow(InvalidDropLevelError);
    expect(generateDropLevel(25, 20, 30, () => 0)).toBe(23);
    expect(() => generateDropLevel(50, 20, 30, () => 0)).toThrow(InvalidDropLevelError);
  });

  it("rejects non-overlapping ranges", () => {
    expect(() => generateDropLevel(100, 1, 10)).toThrow(InvalidDropLevelError);
  });
});
