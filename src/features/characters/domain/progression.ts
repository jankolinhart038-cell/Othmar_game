export function xpRequiredForLevel(level: number): number {
  if (!Number.isInteger(level) || level < 1 || level > 100) {
    throw new RangeError("Level must be a positive integer.");
  }
  return Math.round(100 * Math.pow(level, 1.5));
}

export type ProgressionState = { level: number; xp: number };

export function grantXp(state: ProgressionState, xpReward: number): ProgressionState & { levelsGained: number } {
  if (!Number.isInteger(xpReward) || xpReward < 0) {
    throw new RangeError("XP reward must be a non-negative integer.");
  }
  let level = state.level;
  let xp = state.xp + xpReward;
  const startingLevel = level;

  while (level < 100) {
    const required = xpRequiredForLevel(level);
    if (xp < required) break;
    xp -= required;
    level += 1;
  }

  if (level === 100) xp = 0;
  return { level, xp, levelsGained: level - startingLevel };
}

export function totalEarnedAttributePoints(level: number): number {
  if (!Number.isInteger(level) || level < 1 || level > 100) {
    throw new RangeError("Level must be between 1 and 100.");
  }
  return (level - 1) * 5;
}
