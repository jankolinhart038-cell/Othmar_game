import { describe, expect, it } from "vitest";
import {
  assertSafeDevelopmentTarget,
  assertSafeTestTarget,
} from "./database-target-safety.mjs";

const developmentUrl = "postgresql://local:secret@127.0.0.1:5433/othmar_dev?schema=public";
const testUrl = "postgresql://local:secret@127.0.0.1:5433/othmar_test?schema=public";

describe("local database target validation", () => {
  it("accepts development URLs only when both target the dedicated development database", () => {
    expect(() => assertSafeDevelopmentTarget({
      DATABASE_URL: developmentUrl,
      DIRECT_URL: developmentUrl,
    })).not.toThrow();
  });

  it("rejects remote or wrong-database development targets", () => {
    expect(() => assertSafeDevelopmentTarget({
      DATABASE_URL: "postgresql://db.example/othmar_dev",
      DIRECT_URL: "postgresql://db.example/othmar_dev",
    })).toThrow("isolated local PostgreSQL cluster");
    expect(() => assertSafeDevelopmentTarget({
      DATABASE_URL: developmentUrl,
      DIRECT_URL: testUrl,
    })).toThrow("must target othmar_dev");
  });

  it("accepts only the dedicated local test database", () => {
    expect(assertSafeTestTarget({ TEST_DATABASE_URL: testUrl })).toBe(testUrl);
  });

  it("rejects mismatched, remote, and production-equivalent test targets", () => {
    expect(() => assertSafeTestTarget({
      DATABASE_URL: developmentUrl,
      TEST_DATABASE_URL: testUrl,
    })).toThrow("must be unset or exactly match TEST_DATABASE_URL");
    expect(() => assertSafeTestTarget({
      TEST_DATABASE_URL: "postgresql://db.example/othmar_test",
    })).toThrow("isolated local PostgreSQL cluster");
    expect(() => assertSafeTestTarget({
      TEST_DATABASE_URL: testUrl,
      OTHMAR_PRODUCTION_DATABASE_URL: testUrl,
    })).toThrow("must differ from the production database");
  });
});
