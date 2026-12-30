import type { CharacterRace } from "../domain/races";
import type { AttributeName } from "../domain/attributes";
import type { DerivedStats } from "../domain/derived-stats";
import type { CharacterAppearance } from "../domain/appearance";

export type CharacterDto = {
  id: string;
  name: string;
  race: CharacterRace;
  appearance: CharacterAppearance;
  level: number;
  xp: number;
  xpForNextLevel: number | null;
  xpProgressPercent: number;
  strength: number;
  agility: number;
  intelligence: number;
  endurance: number;
  luck: number;
  unspentAttributePoints: number;
  goldMinor: number;
  ashSeals: string;
  currentHp: number;
  currentLocationSlug: string;
  derivedStats: DerivedStats;
};

export type CreateCharacterInput = {
  name: string;
  race: CharacterRace;
  appearance?: CharacterAppearance;
};
export type AllocateAttributeInput = { attribute: AttributeName; points: number };
