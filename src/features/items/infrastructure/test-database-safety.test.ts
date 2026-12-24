import { describe, expect, it } from "vitest";
import { assertSafeIntegrationDatabaseEnvironment } from "./test-database-safety";

describe("integration database safety", () => {
  it("rejects production DATABASE_URL with test TEST_DATABASE_URL", () => {
    expect(() => assertSafeIntegrationDatabaseEnvironment({
      DATABASE_URL: "postgresql://127.0.0.1:5433/othmar_dev",
      TEST_DATABASE_URL: "postgresql://127.0.0.1:5433/othmar_test",
    })).toThrow("DATABASE_URL must exactly equal TEST_DATABASE_URL");
  });

  it("allows identical test URLs with an original production URL", () => {
    expect(assertSafeIntegrationDatabaseEnvironment({
      DATABASE_URL: "postgresql://test:secret@127.0.0.1:5433/othmar_test",
      TEST_DATABASE_URL: "postgresql://test:secret@127.0.0.1:5433/othmar_test",
      OTHMAR_PRODUCTION_DATABASE_URL: "postgresql://prod.example/othmar",
    })).toBe("postgresql://test:secret@127.0.0.1:5433/othmar_test");
  });

  it("rejects missing DATABASE_URL or TEST_DATABASE_URL", () => {
    expect(() => assertSafeIntegrationDatabaseEnvironment({
      TEST_DATABASE_URL: "postgresql://127.0.0.1:5433/othmar_test",
    })).toThrow("DATABASE_URL is required");
    expect(() => assertSafeIntegrationDatabaseEnvironment({
      DATABASE_URL: "postgresql://127.0.0.1:5433/othmar_test",
    })).toThrow("TEST_DATABASE_URL is required");
  });

  it("rejects matching production and test URLs", () => {
    expect(() => assertSafeIntegrationDatabaseEnvironment({
      DATABASE_URL: "postgresql://prod.example/othmar_test",
      TEST_DATABASE_URL: "postgresql://prod.example/othmar_test",
      OTHMAR_PRODUCTION_DATABASE_URL: "postgresql://prod.example/othmar_test",
    })).toThrow("must differ");
  });

  it("rejects any non-local test database target", () => {
    expect(() => assertSafeIntegrationDatabaseEnvironment({
      DATABASE_URL: "postgresql://prod.example/othmar_test",
      TEST_DATABASE_URL: "postgresql://prod.example/othmar_test",
    })).toThrow("isolated local othmar_test");
  });
});
