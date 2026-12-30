import { describe, expect, it } from "vitest";
import { POST } from "./route";

describe("legacy shop POST", () => {
  it("rejects generic purchases without accessing the database", async () => {
    const response = await POST();
    expect(response.status).toBe(410);
    await expect(response.json()).resolves.toMatchObject({
      code: "LEGACY_SHOP_DISABLED",
    });
  });
});
