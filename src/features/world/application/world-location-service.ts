import { getCharacter } from "@/features/characters/application/character-service";
import { hasCompletedQuestForCharacter } from "@/features/activities/application/activity-service";
import { AppError } from "@/shared/errors/app-error";
import { WORLD_LOCATIONS, type LocationState, type WorldLocation } from "../domain/location-registry";

export type WorldLocationView = WorldLocation & {
  state: LocationState;
  unlocked: boolean;
  requirementStatus: { type: "MIN_LEVEL" | "QUEST_COMPLETED"; label: string; satisfied: boolean }[];
};

export async function evaluateLocation(location: WorldLocation): Promise<WorldLocationView> {
  const character = await getCharacter();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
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

  return { ...location, state, unlocked, requirementStatus };
}

export async function getWorldLocations(): Promise<WorldLocationView[]> {
  return Promise.all(WORLD_LOCATIONS.map(evaluateLocation));
}

export async function getWorldLocation(slug: string): Promise<WorldLocationView> {
  const location = WORLD_LOCATIONS.find((item) => item.id === slug);
  if (!location) throw new AppError("Location not found.", "LOCATION_NOT_FOUND", 404);
  return evaluateLocation(location);
}

