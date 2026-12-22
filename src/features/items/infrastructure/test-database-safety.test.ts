import { describe, expect, it } from "vitest";
import { assertSafeIntegrationDatabaseEnvironment } from "./test-database-safety";

describe("integration database safety", () => {
  it("rejects production DATABASE_URL with test TEST_DATABASE_URL", () => {
    expect(() => assertSafeIntegrationDatabaseEnvironment({
      DATABASE_URL: "postgresql://localhost/othmar",
      TEST_DATABASE_URL: "postgresql://localhost/othmar_test",
    })).toThrow("DATABASE_URL must exactly equal TEST_DATABASE_URL");
  });

  it("allows identical test URLs with an original production URL", () => {
    expect(assertSafeIntegrationDatabaseEnvironment({
      DATABASE_URL: "postgresql://localhost/othmar_item_test",
      TEST_DATABASE_URL: "postgresql://localhost/othmar_item_test",
      OTHMAR_PRODUCTION_DATABASE_URL: "postgresql://localhost/othmar",
    })).toBe("postgresql://localhost/othmar_item_test");
  });

  it("rejects missing DATABASE_URL or TEST_DATABASE_URL", () => {
    expect(() => assertSafeIntegrationDatabaseEnvironment({
      TEST_DATABASE_URL: "postgresql://localhost/othmar_test",
    })).toThrow("DATABASE_URL is required");
    expect(() => assertSafeIntegrationDatabaseEnvironment({
      DATABASE_URL: "postgresql://localhost/othmar_test",
    })).toThrow("TEST_DATABASE_URL is required");
  });

  it("rejects matching production and test URLs", () => {
    expect(() => assertSafeIntegrationDatabaseEnvironment({
      DATABASE_URL: "postgresql://localhost/othmar",
      TEST_DATABASE_URL: "postgresql://localhost/othmar",
      OTHMAR_PRODUCTION_DATABASE_URL: "postgresql://localhost/othmar",
    })).toThrow("must differ");
  });
});
