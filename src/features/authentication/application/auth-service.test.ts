import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerSchema } from "@/shared/validation/auth";

const {
  prismaFindUnique,
  prismaCreate,
  createDemoUser,
  findDemoUser,
} = vi.hoisted(() => ({
  prismaFindUnique: vi.fn(),
  prismaCreate: vi.fn(),
  createDemoUser: vi.fn(),
  findDemoUser: vi.fn(),
}));

vi.mock("@/infrastructure/database/client", () => ({
  prisma: {
    user: {
      findUnique: prismaFindUnique,
      create: prismaCreate,
    },
  },
}));

vi.mock("@/features/authentication/infrastructure/demo-user-store", () => ({
  createDemoUser,
  findDemoUser,
}));

import { loginUser, registerUser } from "./auth-service";

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("DATABASE_URL", "postgresql://db.example/othmar");
  vi.stubEnv("AUTH_MODE", "");
  vi.stubEnv("SESSION_SECRET", "");
  vi.clearAllMocks();
  prismaFindUnique.mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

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

describe("authentication runtime configuration", () => {
  it("fails registration before creating an account when the session secret is missing", async () => {
    await expect(registerUser({
      name: "Asha",
      email: "asha@example.com",
      password: "correct horse battery",
    })).rejects.toThrow("SESSION_SECRET must contain at least 32 characters");

    expect(prismaFindUnique).not.toHaveBeenCalled();
    expect(prismaCreate).not.toHaveBeenCalled();
    expect(createDemoUser).not.toHaveBeenCalled();
  });

  it("fails login before database access when the session secret is missing", async () => {
    await expect(loginUser({
      email: "asha@example.com",
      password: "correct horse battery",
    })).rejects.toThrow("SESSION_SECRET must contain at least 32 characters");

    expect(prismaFindUnique).not.toHaveBeenCalled();
    expect(findDemoUser).not.toHaveBeenCalled();
  });

  it("never uses demo authentication in production without DATABASE_URL", async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("AUTH_MODE", "memory");
    vi.stubEnv("SESSION_SECRET", "test-session-secret-with-at-least-32-characters");

    await expect(loginUser({
      email: "asha@example.com",
      password: "correct horse battery",
    })).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });

    expect(prismaFindUnique).toHaveBeenCalledOnce();
    expect(findDemoUser).not.toHaveBeenCalled();
  });
});
