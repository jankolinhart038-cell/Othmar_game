import { beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({
  userId: "",
}));

vi.mock("@/infrastructure/auth/session", () => ({
  getSession: async () => (authState.userId
    ? { sub: authState.userId, email: "combat-test@invalid", name: "Combat Tester", role: "PLAYER" }
    : null),
}));

import { startCombat } from "./combat-service";

describe("standalone combat entry point", () => {
  beforeEach(() => {
    authState.userId = "";
  });

  it("requires authentication", async () => {
    await expect(startCombat()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
      status: 401,
    });
  });

  it("rejects authenticated combat that was not started through an authorized activity", async () => {
    authState.userId = "combat-test-user";

    await expect(startCombat()).rejects.toMatchObject({
      code: "ENCOUNTER_NOT_AUTHORIZED",
      status: 403,
      message: "Combat must be started through an authorized expedition.",
    });
  });
});
