import { getCharacter } from "@/features/characters/application/character-service";
import { prisma } from "@/infrastructure/database/client";
import { usesDemoPersistence } from "@/infrastructure/database/persistence-mode";
import { AppError } from "@/shared/errors/app-error";
import { type LocationState, type WorldLocation } from "../domain/location-registry";
import { getLocationUnlockStatuses, travelToLocation } from "./location-access";

export type WorldLocationView = WorldLocation & {
  state: LocationState;
  unlocked: boolean;
  isCurrent: boolean;
  requirementStatus: { type: "MIN_LEVEL" | "QUEST_COMPLETED"; label: string; satisfied: boolean }[];
};

export async function evaluateLocation(location: WorldLocation): Promise<WorldLocationView> {
  const character = await getCharacter();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  const persistedCharacter = await prisma.character.findUnique({
        where: { id: character.id },
        select: { currentLocationSlug: true },
      });
  if (!persistedCharacter) {
    throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  }
  const access = (await getLocationUnlockStatuses(character.id, character.level))
    .find((item) => item.location.slug === location.id);
  if (!access) throw new AppError("Location not found.", "LOCATION_NOT_FOUND", 404);
  const sagaCompleted = (await prisma.questProgress.findFirst({
    where: {
      characterId: character.id,
      status: { in: ["COMPLETED", "CLAIMED"] },
      quest: { slug: "main-saga-finale" },
    },
    select: { id: true },
  })) !== null;
  const unlocked = access.unlocked;
  let state: LocationState = unlocked ? "unlocked" : "locked";
  if (location.id === "vesperfall" && !sagaCompleted) state = "current";
  if (sagaCompleted && location.id === "othmars-spire") state = "completed";
  if (location.id === "voidreach" && sagaCompleted) state = unlocked ? "completed" : "locked";

  return {
    ...location,
    state,
    unlocked,
    isCurrent: persistedCharacter?.currentLocationSlug === location.id,
    requirementStatus: access.requirementStatus,
  };
}

export async function recordLocationVisit(slug: string) {
  if (usesDemoPersistence()) {
    throw new AppError("Persistent game storage is required to enter a location.", "PERSISTENCE_REQUIRED", 503);
  }
  const character = await getCharacter();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  await travelToLocation(character.id, slug);
}

export async function getWorldLocations(): Promise<WorldLocationView[]> {
  const character = await getCharacter();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  const accesses = await getLocationUnlockStatuses(character.id, character.level);
  const persistedCharacter = await prisma.character.findUnique({
    where: { id: character.id },
    select: { currentLocationSlug: true },
  });
  if (!persistedCharacter) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  const sagaCompleted = (await prisma.questProgress.findFirst({
    where: {
      characterId: character.id,
      status: { in: ["COMPLETED", "CLAIMED"] },
      quest: { slug: "main-saga-finale" },
    },
    select: { id: true },
  })) !== null;
  return accesses.map((access) => {
    const location = access.location;
    const isCurrent = persistedCharacter.currentLocationSlug === location.slug;
    let state: LocationState = access.unlocked ? "unlocked" : "locked";
    if (isCurrent) state = "current";
    if (sagaCompleted && location.slug === "othmars-spire") state = "completed";
    if (location.slug === "voidreach" && sagaCompleted) state = access.unlocked ? "completed" : "locked";
    return {
      id: location.slug,
      name: location.name,
      description: location.description,
      lore: location.lore,
      locationType: location.locationType as WorldLocation["locationType"],
      navigationType: location.navigationType === "feature" ? "feature" : "scene",
      featureDestination: location.featureDestination ?? undefined,
      x: location.x,
      y: location.y,
      artwork: location.artwork,
      recommendedMinLevel: location.recommendedMinLevel,
      recommendedMaxLevel: location.recommendedMaxLevel,
      initiallyUnlocked: location.initiallyUnlocked,
      displayOrder: location.displayOrder,
      requirements: [],
      points: Array.isArray(location.points) ? location.points as WorldLocation["points"] : [],
      state,
      unlocked: access.unlocked,
      isCurrent,
      requirementStatus: access.requirementStatus,
    };
  });
}

export async function getWorldLocation(slug: string): Promise<WorldLocationView> {
  const locations = await getWorldLocations();
  const location = locations.find((item) => item.id === slug);
  if (!location) throw new AppError("Location not found.", "LOCATION_NOT_FOUND", 404);
  return location;
}

