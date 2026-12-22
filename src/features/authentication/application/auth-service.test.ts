import { describe, expect, it } from "vitest";
import { registerSchema } from "@/shared/validation/auth";

describe("authentication input validation", () => {
  it("normalizes email and validates registration", () => {
    const input = registerSchema.parse({
      name: "Asha",
      email: " Asha@Example.com ",
      password: "correct horse battery",
    });
    expect(input.email).toBe("asha@example.com");
  });

  it("rejects short passwords", () => {
    expect(() =>
      registerSchema.parse({ name: "Asha", email: "asha@example.com", password: "short" }),
    ).toThrow();
  });
});
