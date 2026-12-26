import { getCharacter } from "@/features/characters/application/character-service";
import { hasCompletedQuestForCharacter } from "@/features/activities/application/activity-service";
import { prisma } from "@/infrastructure/database/client";
import { usesDemoPersistence } from "@/infrastructure/database/persistence-mode";
import { AppError } from "@/shared/errors/app-error";
import { WORLD_LOCATIONS, type LocationState, type WorldLocation } from "../domain/location-registry";

export type WorldLocationView = WorldLocation & {
  state: LocationState;
  unlocked: boolean;
  isCurrent: boolean;
  requirementStatus: { type: "MIN_LEVEL" | "QUEST_COMPLETED"; label: string; satisfied: boolean }[];
};

export async function evaluateLocation(location: WorldLocation): Promise<WorldLocationView> {
  const character = await getCharacter();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  const persistedCharacter = usesDemoPersistence()
    ? null
    : await prisma.character.findUnique({
        where: { id: character.id },
        select: { currentLocationSlug: true },
      });
  if (!usesDemoPersistence() && !persistedCharacter) {
    throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  }
  const completed = (questId: string) => hasCompletedQuestForCharacter(character.id, questId);

  const requirementStatus = await Promise.all(location.requirements.map(async (requirement) => {
    if (requirement.type === "MIN_LEVEL") {
      return {
        type: requirement.type,
        label: `Character level ${requirement.value}`,
        satisfied: character.level >= requirement.value,
      };
    }
    return {
      type: requirement.type,
      label: requirement.label,
      satisfied: await completed(requirement.questId),
    };
  }));
  const unlocked = requirementStatus.every((requirement) => requirement.satisfied);
  const sagaCompleted = await completed("main-saga-finale");
  let state: LocationState = unlocked ? "unlocked" : "locked";
  if (location.id === "vesperfall" && !sagaCompleted) state = "current";
  if (sagaCompleted && location.id === "othmars-spire") state = "completed";
  if (location.id === "voidreach" && sagaCompleted) state = unlocked ? "completed" : "locked";

  return {
    ...location,
    state,
    unlocked,
    isCurrent: persistedCharacter?.currentLocationSlug === location.id,
    requirementStatus,
  };
}

export async function recordLocationVisit(slug: string) {
  if (usesDemoPersistence()) {
    throw new AppError("Persistent game storage is required to enter a location.", "PERSISTENCE_REQUIRED", 503);
  }
  const character = await getCharacter();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  const updated = await prisma.character.updateMany({
    where: { id: character.id },
    data: { currentLocationSlug: slug },
  });
  if (updated.count !== 1) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
}

export async function getWorldLocations(): Promise<WorldLocationView[]> {
  return Promise.all(WORLD_LOCATIONS.map(evaluateLocation));
}

export async function getWorldLocation(slug: string): Promise<WorldLocationView> {
  const location = WORLD_LOCATIONS.find((item) => item.id === slug);
  if (!location) throw new AppError("Location not found.", "LOCATION_NOT_FOUND", 404);
  return evaluateLocation(location);
}

