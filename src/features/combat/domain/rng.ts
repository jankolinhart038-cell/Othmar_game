export type CombatRandom = () => number;

export function createCombatRandom(seed: string): CombatRandom {
  let state = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    state ^= seed.charCodeAt(index);
    state = Math.imul(state, 16777619);
  }
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomInteger(random: CombatRandom, min: number, max: number) {
  if (max < min) throw new RangeError("Invalid damage range.");
  return min + Math.floor(random() * (max - min + 1));
}
