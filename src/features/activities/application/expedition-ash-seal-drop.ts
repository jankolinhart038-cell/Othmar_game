import { createSeededRandom } from "@/features/items/domain/rng";

// Provisional balance value. Centralize any future drop-balance changes here.
export const EXPEDITION_ASH_SEAL_DROP_CHANCE = 0.05;

export function rollExpeditionAshSealDrop(seed: string): number {
  const random = createSeededRandom(`${seed}:ash-seal-drop`);
  if (random() >= EXPEDITION_ASH_SEAL_DROP_CHANCE) return 0;
  const amountRandom = createSeededRandom(`${seed}:ash-seal-drop-amount`);
  return amountRandom() < 0.5 ? 1 : 2;
}
