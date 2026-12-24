import { describe, expect, it } from "vitest";
import { usesDemoPersistence } from "./persistence-mode";

describe("persistence mode", () => {
  it("allows explicit or automatic demo persistence only outside production", () => {
    expect(usesDemoPersistence({ NODE_ENV: "development", AUTH_MODE: "memory" })).toBe(true);
    expect(usesDemoPersistence({ NODE_ENV: "test" })).toBe(true);
    expect(usesDemoPersistence({ NODE_ENV: "development", DATABASE_URL: "postgresql://local" })).toBe(false);
  });

  it("never selects demo persistence in production", () => {
    expect(usesDemoPersistence({ NODE_ENV: "production", AUTH_MODE: "memory" })).toBe(false);
    expect(usesDemoPersistence({ NODE_ENV: "production" })).toBe(false);
  });
});
