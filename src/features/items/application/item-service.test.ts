import { afterEach, describe, expect, it, vi } from "vitest";
import { usesDemoItems } from "./item-service";

describe("item persistence mode", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses demo items only outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("AUTH_MODE", "memory");
    vi.stubEnv("DATABASE_URL", "");
    expect(usesDemoItems()).toBe(true);
  });

  it("never selects demo persistence in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_MODE", "memory");
    vi.stubEnv("DATABASE_URL", "");
    expect(usesDemoItems()).toBe(false);
  });
});
