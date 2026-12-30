export const MERCHANT_ROTATION_MS = 6 * 60 * 60 * 1000;
export const MERCHANT_OFFER_COUNT = 8;
export const MERCHANT_RARITY_WEIGHTS = {
  COMMON: 0.70,
  UNCOMMON: 0.20,
  RARE: 0.08,
  EPIC: 0.019,
  LEGENDARY: 0.001,
} as const;
export const MERCHANT_RARITY_CAPS = { EPIC: 1, LEGENDARY: 0 } as const;
export const ELIXIR_COOLDOWN_SECONDS = 30;

export function rotationCycleKey(now = new Date()) {
  return Math.floor(now.getTime() / MERCHANT_ROTATION_MS);
}

export function rotationCycleStart(cycleKey: number) {
  return new Date(cycleKey * MERCHANT_ROTATION_MS);
}
