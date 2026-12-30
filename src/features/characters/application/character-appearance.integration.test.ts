import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SessionPayload } from "@/infrastructure/auth/session";
import { getSession } from "@/infrastructure/auth/session";
import { prisma } from "@/infrastructure/database/client";
import { calculateDerivedStats } from "../domain/derived-stats";
import { getDefaultAppearance, type CharacterAppearance } from "../domain/appearance";
import { initialAttributes } from "../domain/attributes";
import { allocateAttributePoints, createCharacter, getCharacter } from "./character-service";
import { assertSafeIntegrationDatabaseEnvironment } from "@/features/items/infrastructure/test-database-safety";

vi.mock("@/infrastructure/auth/session", () => ({
  getSession: vi.fn(),
}));

assertSafeIntegrationDatabaseEnvironment({
  DATABASE_URL: process.env.DATABASE_URL,
  DIRECT_URL: process.env.DIRECT_URL,
  TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
  OTHMAR_PRODUCTION_DATABASE_URL: process.env.OTHMAR_PRODUCTION_DATABASE_URL,
});

const getSessionMock = vi.mocked(getSession);

describe.sequential("PostgreSQL character appearance persistence", () => {
  let userIds: string[] = [];
  let firstSession: SessionPayload;
  let legacySession: SessionPayload;
  let allocSession: SessionPayload;
  let suffix = "";

  beforeAll(async () => {
    suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const users = await prisma.$transaction(async (tx) => {
      const first = await tx.user.create({
        data: {
          email: `appearance-${suffix}@character-test.invalid`,
          passwordHash: "test",
          name: "Appearance Test",
        },
      });
      const legacy = await tx.user.create({
        data: {
          email: `legacy-appearance-${suffix}@character-test.invalid`,
          passwordHash: "test",
          name: "Legacy Appearance Test",
        },
      });
      const alloc = await tx.user.create({
        data: {
          email: `alloc-${suffix}@character-test.invalid`,
          passwordHash: "test",
          name: "Alloc Test",
        },
      });
      return [first, legacy, alloc] as const;
    });

    userIds = users.map((user) => user.id);
    firstSession = {
      sub: users[0].id,
      role: "PLAYER",
      email: users[0].email,
      name: users[0].name,
    };
    legacySession = {
      sub: users[1].id,
      role: "PLAYER",
      email: users[1].email,
      name: users[1].name,
    };
    allocSession = {
      sub: users[2].id,
      role: "PLAYER",
      email: users[2].email,
      name: users[2].name,
    };
  });

  afterAll(async () => {
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
  });

  it("persists submitted appearance and returns it on a fresh character read without changing stats", async () => {
    getSessionMock.mockResolvedValue(firstSession);
    const appearance: CharacterAppearance = {
      ...getDefaultAppearance("VALKOR"),
      headShape: "narrow",
      eyeColor: "steel-grey",
      hairStyle: "braided",
      facialHair: "short-beard",
      skinTone: "cold-ivory",
      runePattern: "ward-mark",
      runeColor: "muted-gold",
      boneGrowths: "cheek-spurs",
      scars: "battle-scars",
    };

    const created = await createCharacter({
      name: `App${suffix.slice(-10).replace(/[^A-Za-z0-9]/g, "")}`,
      race: "VALKOR",
      appearance,
    });
    const persisted = await prisma.character.findUniqueOrThrow({
      where: { userId: firstSession.sub },
    });
    const reloaded = await getCharacter();

    expect(created.appearance).toEqual(appearance);
    expect(persisted.appearance).toEqual(appearance);
    expect(reloaded?.appearance).toEqual(appearance);
    expect(created.derivedStats).toEqual(calculateDerivedStats(initialAttributes()));
  });

  it("returns race defaults for existing rows with a null appearance", async () => {
    getSessionMock.mockResolvedValue(legacySession);
    await prisma.character.create({
      data: {
        userId: legacySession.sub,
        name: `Old${suffix.slice(-10).replace(/[^A-Za-z0-9]/g, "")}`,
        race: "MORVATH",
      },
    });

    const reloaded = await getCharacter();
    expect(reloaded?.appearance).toEqual(getDefaultAppearance("MORVATH"));
  });

  it("does not overspend attribute points under concurrent equal-point requests", async () => {
    getSessionMock.mockResolvedValue(allocSession);
    const created = await createCharacter({
      name: `Alloc${suffix.slice(-10).replace(/[^A-Za-z0-9]/g, "")}`,
      race: "VALKOR",
      appearance: getDefaultAppearance("VALKOR"),
    });
    await prisma.character.update({
      where: { id: created.id },
      data: { level: 2, unspentAttributePoints: 5 },
    });

    const request = (attribute: "strength" | "agility") =>
      allocateAttributePoints({ attribute, points: 5 });
    const outcomes = await Promise.allSettled([request("strength"), request("agility")]);
    const fulfilled = outcomes.filter((outcome): outcome is PromiseFulfilledResult<Awaited<ReturnType<typeof allocateAttributePoints>>> => outcome.status === "fulfilled");
    const rejected = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(["INVALID_ALLOCATION", "ALLOCATION_CONFLICT"]).toContain(rejected[0].reason?.code);

    const final = await prisma.character.findUniqueOrThrow({ where: { id: created.id } });
    expect(final.unspentAttributePoints).toBe(0);
    expect(final.strength + final.agility + final.intelligence + final.endurance + final.luck).toBe(55);
    expect(final.intelligence).toBe(10);
    expect(final.endurance).toBe(10);
    expect(final.luck).toBe(10);
    const events = await prisma.characterEvent.findMany({
      where: { characterId: created.id, type: "ATTRIBUTE_POINTS_ALLOCATED" },
    });
    expect(events).toHaveLength(1);
  });
});
