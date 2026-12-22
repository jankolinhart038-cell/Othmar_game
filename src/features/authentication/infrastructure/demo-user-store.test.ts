import { beforeEach, describe, expect, it } from "vitest";

describe("demo authentication store", () => {
  beforeEach(() => {
    process.env.AUTH_MODE = "memory";
  });

  it("creates and authenticates a local demo user", async () => {
    const { createDemoUser, findDemoUser } = await import("./demo-user-store");
    const email = `asha-${Date.now()}@example.com`;
    const created = await createDemoUser("Asha", email, "correct horse battery");
    expect(created?.name).toBe("Asha");
    expect(await findDemoUser(email, "correct horse battery")).not.toBeNull();
    expect(await findDemoUser(email, "wrong password")).toBeNull();
  });
});
