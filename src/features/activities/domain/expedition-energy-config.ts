import type { ExpeditionDifficulty } from "./types";

export const EXPEDITION_MAX_DAILY_ENERGY = 100;

export function expeditionDifficultyEnergyCost(difficulty: ExpeditionDifficulty | string): number {
  if (difficulty === "EASY") return 10;
  if (difficulty === "NORMAL") return 20;
  if (difficulty === "HARD") return 30;
  if (difficulty === "VERY_HARD") return 40;
  throw new Error("Expedition difficulty is invalid.");
}
