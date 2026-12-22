import { describe, expect, it } from "vitest";
import { validateAllocation } from "./allocation";
import { initialAttributes } from "./attributes";

describe("attribute allocation", () => {
  it("allocates points atomically", () => {
    const result = validateAllocation(
      { ...initialAttributes(), level: 2, unspentAttributePoints: 5 },
      "strength",
      3,
    );
    expect(result.strength).toBe(13);
    expect(result.unspentAttributePoints).toBe(2);
  });

  it("rejects insufficient and negative points", () => {
    expect(() =>
      validateAllocation({ ...initialAttributes(), level: 2, unspentAttributePoints: 1 }, "luck", 2),
    ).toThrow("Insufficient");
    expect(() =>
      validateAllocation({ ...initialAttributes(), level: 2, unspentAttributePoints: 5 }, "luck", -1),
    ).toThrow("positive");
  });
});
