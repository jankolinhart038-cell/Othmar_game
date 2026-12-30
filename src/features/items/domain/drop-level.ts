export class InvalidDropLevelError extends Error {
  constructor() {
    super("The character and area level ranges have no valid intersection.");
  }
}

export function calculateDropLevel(characterLevel: number, areaMinLevel: number, areaMaxLevel: number): number {
  if (
    !Number.isInteger(characterLevel) || !Number.isInteger(areaMinLevel) || !Number.isInteger(areaMaxLevel) ||
    characterLevel < 1 || characterLevel > 100 || areaMinLevel < 1 || areaMaxLevel < areaMinLevel
  ) {
    throw new InvalidDropLevelError();
  }
  const min = Math.max(areaMinLevel, characterLevel - 2);
  const max = Math.min(areaMaxLevel, characterLevel + 2);
  if (min > max) {
    if (characterLevel + 2 < areaMinLevel) return areaMinLevel;
    if (characterLevel - 2 > areaMaxLevel) return areaMaxLevel;
    throw new InvalidDropLevelError();
  }
  return min;
}

export function generateDropLevel(
  characterLevel: number,
  areaMinLevel: number,
  areaMaxLevel: number,
  random: () => number = Math.random,
) {
  const min = Math.max(areaMinLevel, characterLevel - 2);
  const max = Math.min(areaMaxLevel, characterLevel + 2);
  if (min > max) {
    if (characterLevel + 2 < areaMinLevel) return areaMinLevel;
    if (characterLevel - 2 > areaMaxLevel) return areaMaxLevel;
    throw new InvalidDropLevelError();
  }
  const roll = Math.min(1 - Number.EPSILON, Math.max(0, random()));
  return min + Math.floor(roll * (max - min + 1));
}
