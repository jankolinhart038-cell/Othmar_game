export const RACES = ["VALKOR", "MORVATH"] as const;
export type CharacterRace = (typeof RACES)[number];

export const RACE_DETAILS: Record<CharacterRace, { label: string; description: string }> = {
  VALKOR: {
    label: "Valkor",
    description: "Children of the northern veil, marked by iron discipline and blue-starred rites.",
  },
  MORVATH: {
    label: "Morvath",
    description: "Keepers of forbidden archives and the old purple flame.",
  },
};

export function isCharacterRace(value: unknown): value is CharacterRace {
  return typeof value === "string" && RACES.includes(value as CharacterRace);
}
