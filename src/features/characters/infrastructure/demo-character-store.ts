import type { CharacterRace } from "../domain/races";
import type { CharacterDto } from "../contracts/character";
import { initialAttributes } from "../domain/attributes";
import { xpRequiredForLevel } from "../domain/progression";
import { calculateDerivedStats } from "../domain/derived-stats";
import { getDefaultAppearance, type CharacterAppearance } from "../domain/appearance";

const characters = new Map<string, CharacterDto>();
const names = new Set<string>();

export function createDemoCharacter(
  userId: string,
  name: string,
  race: CharacterRace,
  appearance: CharacterAppearance = getDefaultAppearance(race),
) {
  if (characters.has(userId)) return { ok: false as const, reason: "ONE_CHARACTER_ALLOWED" };
  if (names.has(name.toLowerCase())) return { ok: false as const, reason: "NAME_TAKEN" };
  const attributes = initialAttributes();
  const character: CharacterDto = {
    id: `character-${userId}`,
    name,
    race,
    appearance,
    level: 1,
    xp: 0,
    xpForNextLevel: xpRequiredForLevel(1),
    xpProgressPercent: 0,
    ...attributes,
    unspentAttributePoints: 0,
    goldMinor: 0,
    ashSeals: "0",
    currentHp: 180,
    currentLocationSlug: "vesperfall",
    derivedStats: calculateDerivedStats(attributes),
  };
  characters.set(userId, character);
  names.add(name.toLowerCase());
  return { ok: true as const, character };
}

export function getDemoCharacter(userId: string) {
  return characters.get(userId) ?? null;
}

export function setDemoCharacter(userId: string, character: CharacterDto) {
  characters.set(userId, character);
}
