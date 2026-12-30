import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/infrastructure/database/client";
import { AppError } from "@/shared/errors/app-error";

export const locationUnlockSchema = z.object({
  all: z.array(z.discriminatedUnion("type", [
    z.object({ type: z.literal("MIN_LEVEL"), value: z.number().int().positive() }),
    z.object({ type: z.literal("QUEST_COMPLETED"), questId: z.string().min(1) }),
  ])).default([]),
});

export type LocationUnlockRequirement =
  | { type: "MIN_LEVEL"; value: number }
  | { type: "QUEST_COMPLETED"; questId: string };

export type LocationAccess = {
  location: {
    id: string;
    slug: string;
    name: string;
    description: string;
    lore: string;
    locationType: string;
    navigationType: string;
    featureDestination: string | null;
    x: number;
    y: number;
    artwork: string | null;
    points: unknown;
    displayOrder: number;
    recommendedMinLevel: number;
    recommendedMaxLevel: number | null;
    initiallyUnlocked: boolean;
    minLevel: number;
    unlockRules: unknown;
    isActive: boolean;
  };
  unlocked: boolean;
  previouslyUnlocked: boolean;
  requirementStatus: {
    type: "MIN_LEVEL" | "QUEST_COMPLETED";
    label: string;
    satisfied: boolean;
  }[];
};

export function evaluateLocationRequirements(
  requirements: LocationUnlockRequirement[],
  level: number,
  completedQuestIds: Set<string>,
) {
  return requirements.map((requirement) => ({
    type: requirement.type,
    label: requirement.type === "MIN_LEVEL"
      ? `Character level ${requirement.value}`
      : `Complete quest ${requirement.questId}`,
    satisfied: requirement.type === "MIN_LEVEL"
      ? level >= requirement.value
      : completedQuestIds.has(requirement.questId),
  }));
}

async function completedQuestIds(database: Prisma.TransactionClient | typeof prisma, characterId: string) {
  const records = await database.questProgress.findMany({
    where: {
      characterId,
      status: { in: ["COMPLETED", "CLAIMED"] },
    },
    select: { quest: { select: { id: true, slug: true } } },
  });
  return new Set(records.flatMap((record) =>
    [record.quest.id, record.quest.slug],
  ));
}

export async function getLocationAccess(
  database: Prisma.TransactionClient | typeof prisma,
  characterId: string,
  level: number,
  slug: string,
): Promise<LocationAccess> {
  const location = await database.location.findFirst({
    where: { slug, isActive: true },
  });
  if (!location) throw new AppError("Location not found.", "LOCATION_NOT_FOUND", 404);
  const parsed = locationUnlockSchema.safeParse(location.unlockRules);
  if (!parsed.success) {
    throw new AppError("Location unlock rules are invalid.", "INVALID_LOCATION_CONFIGURATION", 500);
  }
  const [unlock, completed] = await Promise.all([
    database.characterLocationUnlock.findUnique({
      where: { characterId_locationId: { characterId, locationId: location.id } },
      select: { id: true },
    }),
    completedQuestIds(database, characterId),
  ]);
  const requirementStatus = evaluateLocationRequirements(parsed.data.all, level, completed);
  const previouslyUnlocked = unlock !== null;
  const unlocked = previouslyUnlocked || location.initiallyUnlocked || requirementStatus.every((item) => item.satisfied);
  return {
    location,
    unlocked,
    previouslyUnlocked,
    requirementStatus,
  };
}

export async function getLocationUnlockStatuses(characterId: string, level: number) {
  const locations = await prisma.location.findMany({
    where: { isActive: true },
    orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
  });
  const completed = await completedQuestIds(prisma, characterId);
  const unlocks = await prisma.characterLocationUnlock.findMany({
    where: { characterId, locationId: { in: locations.map((location) => location.id) } },
    select: { locationId: true },
  });
  const unlockedIds = new Set(unlocks.map((unlock) => unlock.locationId));
  return locations.map((location) => {
    const parsed = locationUnlockSchema.safeParse(location.unlockRules);
    if (!parsed.success) {
      throw new AppError("Location unlock rules are invalid.", "INVALID_LOCATION_CONFIGURATION", 500);
    }
    const requirementStatus = evaluateLocationRequirements(parsed.data.all, level, completed);
    const previouslyUnlocked = unlockedIds.has(location.id);
    return {
      location,
      unlocked: previouslyUnlocked || location.initiallyUnlocked || requirementStatus.every((item) => item.satisfied),
      previouslyUnlocked,
      requirementStatus,
    } satisfies LocationAccess;
  });
}

export async function assertLocationUnlocked(
  database: Prisma.TransactionClient | typeof prisma,
  characterId: string,
  level: number,
  slug: string,
) {
  const access = await getLocationAccess(database, characterId, level, slug);
  if (!access.unlocked) {
    throw new AppError("This location is locked.", "LOCATION_LOCKED", 403);
  }
  return access;
}

export async function travelToLocation(characterId: string, slug: string) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE
    `);
    const character = await tx.character.findUnique({
      where: { id: characterId },
      select: { level: true },
    });
    if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
    const access = await getLocationAccess(tx, characterId, character.level, slug);
    if (!access.unlocked) {
      throw new AppError("This location is locked.", "LOCATION_LOCKED", 403);
    }
    if (!access.previouslyUnlocked) {
      await tx.characterLocationUnlock.create({
        data: { characterId, locationId: access.location.id },
      });
    }
    await tx.character.update({
      where: { id: characterId },
      data: { currentLocationSlug: access.location.slug },
    });
    return access.location;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
