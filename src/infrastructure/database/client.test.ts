import { describe, expect, it } from "vitest";
import { getPrismaDatasourceUrl } from "./client";

describe("Prisma production datasource", () => {
  it("uses DATABASE_URL and ignores TEST_DATABASE_URL", () => {
    expect(getPrismaDatasourceUrl({
      DATABASE_URL: "postgresql://prod.example/othmar",
      TEST_DATABASE_URL: "postgresql://localhost/othmar_test",
    })).toBe("postgresql://prod.example/othmar");
  });

  it("does not derive a production datasource from TEST_DATABASE_URL", () => {
    expect(getPrismaDatasourceUrl({
      TEST_DATABASE_URL: "postgresql://localhost/othmar_test",
    })).toBeUndefined();
  });
});
