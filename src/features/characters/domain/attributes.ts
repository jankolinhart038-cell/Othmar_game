export type AttributeName =
  | "strength"
  | "agility"
  | "intelligence"
  | "endurance"
  | "luck";

export const ATTRIBUTE_NAMES: readonly AttributeName[] = [
  "strength",
  "agility",
  "intelligence",
  "endurance",
  "luck",
];

export type CharacterAttributes = Record<AttributeName, number>;

export function initialAttributes(): CharacterAttributes {
  return { strength: 10, agility: 10, intelligence: 10, endurance: 10, luck: 10 };
}

export function isAttributeName(value: unknown): value is AttributeName {
  return typeof value === "string" && ATTRIBUTE_NAMES.includes(value as AttributeName);
}
