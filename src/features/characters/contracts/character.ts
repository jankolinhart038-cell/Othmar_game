import type { CharacterRace } from "../domain/races";
import type { AttributeName } from "../domain/attributes";
import type { DerivedStats } from "../domain/derived-stats";

export type CharacterDto = {
  id: string;
  name: string;
  race: CharacterRace;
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
  ashSeals: number;
  derivedStats: DerivedStats;
};

export type CreateCharacterInput = { name: string; race: CharacterRace };
export type AllocateAttributeInput = { attribute: AttributeName; points: number };
