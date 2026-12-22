import { describe, expect, it } from "vitest";
import { validateOperationKey } from "./prisma-item-repository";

describe("operation key validation", () => {
  it("rejects empty and oversized repository operation keys", () => {
    expect(() => validateOperationKey("")).toThrow();
    expect(() => validateOperationKey("   ")).toThrow();
    expect(() => validateOperationKey("x".repeat(129))).toThrow();
  });

  it("accepts a bounded non-empty operation key", () => {
    expect(validateOperationKey("purchase-123")).toBe("purchase-123");
  });
});
