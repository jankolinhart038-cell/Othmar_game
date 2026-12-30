import { Prisma } from "@prisma/client";
import { AppError } from "@/shared/errors/app-error";
import { spendAshSeals } from "@/features/currency/application/ash-seal-service";
import type { ExpeditionDifficulty } from "../domain/types";
import {
  expeditionDifficultyEnergyCost,
  EXPEDITION_MAX_DAILY_ENERGY,
} from "../domain/expedition-energy-config";
export { EXPEDITION_MAX_DAILY_ENERGY, expeditionDifficultyEnergyCost } from "../domain/expedition-energy-config";

export function gameDayKeyUTC(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export async function ensureExpeditionEnergy(tx: Prisma.TransactionClient, characterId: string, now = new Date()) {
  const dayKey = gameDayKeyUTC(now);
  let state = await tx.characterExpeditionEnergy.findUnique({
    where: { characterId_dayKey: { characterId, dayKey } },
  });
  if (!state) {
    state = await tx.characterExpeditionEnergy.create({
      data: { characterId, dayKey, available: 100, consumed: 0, reserved: 0, refreshCount: 0 },
    });
  }
  const queued = await tx.activityQueueEntry.findMany({
    where: {
      characterId,
      activityType: "EXPEDITION",
      status: "QUEUED",
      reservedEnergy: { gt: 0 },
      energyRefunded: false,
      energyDayKey: dayKey,
    },
    select: { reservedEnergy: true },
  });
  const reserved = queued.reduce((sum, entry) => sum + entry.reservedEnergy, 0);
  if (state.reserved !== reserved) {
    state = await tx.characterExpeditionEnergy.update({
      where: { characterId_dayKey: { characterId, dayKey } },
      data: { reserved },
    });
  }
  return state;
}

export async function reserveExpeditionEnergy(
  tx: Prisma.TransactionClient,
  characterId: string,
  difficulty: ExpeditionDifficulty | string,
  now = new Date(),
) {
  const cost = expeditionDifficultyEnergyCost(difficulty);
  const state = await ensureExpeditionEnergy(tx, characterId, now);
  if (state.available < cost) {
    throw new AppError("Insufficient expedition energy.", "INSUFFICIENT_EXPEDITION_ENERGY", 409);
  }
  const updated = await tx.characterExpeditionEnergy.update({
    where: { characterId_dayKey: { characterId, dayKey: state.dayKey } },
    data: { available: state.available - cost, reserved: state.reserved + cost },
  });
  return { cost, dayKey: state.dayKey, available: updated.available };
}

export async function consumeExpeditionEnergy(
  tx: Prisma.TransactionClient,
  characterId: string,
  entry: { id: string; reservedEnergy: number; energyDayKey: string | null; energyConsumed: boolean },
) {
  if (entry.energyConsumed || entry.reservedEnergy <= 0) return;
  await tx.activityQueueEntry.update({
    where: { id: entry.id },
    data: { energyConsumed: true, reservedEnergy: 0 },
  });
  const dayKey = entry.energyDayKey;
  if (!dayKey) return;
  const state = await tx.characterExpeditionEnergy.findUnique({
    where: { characterId_dayKey: { characterId, dayKey } },
  });
  if (!state) return;
  await tx.characterExpeditionEnergy.update({
    where: { characterId_dayKey: { characterId, dayKey } },
    data: {
      consumed: state.consumed + entry.reservedEnergy,
      reserved: Math.max(0, state.reserved - entry.reservedEnergy),
    },
  });
}

export async function refundExpeditionEnergy(
  tx: Prisma.TransactionClient,
  characterId: string,
  entry: { id: string; reservedEnergy: number; energyDayKey: string | null; energyRefunded: boolean; energyConsumed: boolean },
) {
  if (entry.energyRefunded || entry.energyConsumed || entry.reservedEnergy <= 0) return;
  await tx.activityQueueEntry.update({
    where: { id: entry.id },
    data: { energyRefunded: true },
  });
  const dayKey = entry.energyDayKey;
  if (!dayKey) return;
  const state = await tx.characterExpeditionEnergy.findUnique({
    where: { characterId_dayKey: { characterId, dayKey } },
  });
  if (!state) return;
  await tx.characterExpeditionEnergy.update({
    where: { characterId_dayKey: { characterId, dayKey } },
    data: {
      available: Math.min(EXPEDITION_MAX_DAILY_ENERGY, state.available + entry.reservedEnergy),
      reserved: Math.max(0, state.reserved - entry.reservedEnergy),
    },
  });
}

export async function refreshExpeditionEnergy(
  tx: Prisma.TransactionClient,
  characterId: string,
  operationId: string,
  now = new Date(),
) {
  const state = await ensureExpeditionEnergy(tx, characterId, now);
  const existing = await tx.ashSealTransaction.findUnique({
    where: { characterId_idempotencyKey: { characterId, idempotencyKey: `expedition-energy-refresh:${operationId}` } },
  });
  if (existing) {
    if (existing.direction !== "SPEND"
      || existing.sourceType !== "EXPEDITION_ENERGY_REFRESH"
      || existing.sourceReference !== state.dayKey) {
      throw new AppError("Ash Seal operation key was reused with different parameters.", "ASH_SEAL_OPERATION_CONFLICT", 409);
    }
    return { replayed: true, available: state.available, maximum: EXPEDITION_MAX_DAILY_ENERGY, refreshCost: 0 };
  }

  const effectiveAvailable = EXPEDITION_MAX_DAILY_ENERGY - state.reserved;
  if (state.available >= effectiveAvailable) {
    throw new AppError("Expedition energy is already full.", "EXPEDITION_ENERGY_FULL", 409);
  }
  const cost = state.refreshCount + 1;
  await spendAshSeals(
    tx,
    characterId,
    BigInt(cost),
    "EXPEDITION_ENERGY_REFRESH",
    `expedition-energy-refresh:${operationId}`,
    state.dayKey,
    { dayKey: state.dayKey, refreshCount: cost },
  );
  await tx.characterExpeditionEnergy.update({
    where: { characterId_dayKey: { characterId, dayKey: state.dayKey } },
    data: { available: effectiveAvailable, refreshCount: state.refreshCount + 1 },
  });
  return { replayed: false, available: effectiveAvailable, maximum: EXPEDITION_MAX_DAILY_ENERGY, refreshCost: cost };
}
