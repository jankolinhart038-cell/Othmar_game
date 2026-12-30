import { Prisma } from "@prisma/client";
import { AppError } from "@/shared/errors/app-error";

export type AshSealSourceType =
  | "QUEST_REWARD"
  | "EXPEDITION_DROP"
  | "MERCHANT_REROLL"
  | "EXPEDITION_ENERGY_REFRESH"
  | "EXPEDITION_COOLDOWN_SKIP"
  | "FUTURE_REAL_MONEY_PURCHASE";

function positiveAmount(amount: bigint) {
  if (amount <= BigInt(0)) throw new AppError("Ash Seal amount must be positive.", "INVALID_ASH_SEAL_AMOUNT", 400);
}

export async function grantAshSeals(
  tx: Prisma.TransactionClient,
  characterId: string,
  amount: bigint,
  sourceType: AshSealSourceType,
  idempotencyKey: string,
  sourceReference?: string,
  metadata?: Record<string, unknown>,
) {
  positiveAmount(amount);
  const existing = await tx.ashSealTransaction.findUnique({
    where: { characterId_idempotencyKey: { characterId, idempotencyKey } },
  });
  if (existing) {
    if (existing.direction !== "EARN"
      || existing.amount !== amount
      || existing.sourceType !== sourceType
      || existing.sourceReference !== (sourceReference ?? null)) {
      throw new AppError("Ash Seal operation key was reused with different parameters.", "ASH_SEAL_OPERATION_CONFLICT", 409);
    }
    return { replayed: true, balanceBefore: existing.balanceBefore, balanceAfter: existing.balanceAfter, amount };
  }
  await tx.$queryRaw(Prisma.sql`
    SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE
  `);
  const character = await tx.character.findUnique({ where: { id: characterId }, select: { ashSeals: true } });
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  const balanceAfter = character.ashSeals + amount;
  await tx.character.update({ where: { id: characterId }, data: { ashSeals: balanceAfter } });
  await tx.ashSealTransaction.create({
    data: {
      characterId,
      direction: "EARN",
      amount,
      balanceBefore: character.ashSeals,
      balanceAfter,
      sourceType,
      sourceReference: sourceReference ?? null,
      idempotencyKey,
      metadata: metadata ? metadata as Prisma.InputJsonValue : undefined,
    },
  });
  return { replayed: false, balanceBefore: character.ashSeals, balanceAfter, amount };
}

export async function spendAshSeals(
  tx: Prisma.TransactionClient,
  characterId: string,
  amount: bigint,
  sourceType: AshSealSourceType,
  idempotencyKey: string,
  sourceReference?: string,
  metadata?: Record<string, unknown>,
) {
  positiveAmount(amount);
  const existing = await tx.ashSealTransaction.findUnique({
    where: { characterId_idempotencyKey: { characterId, idempotencyKey } },
  });
  if (existing) {
    if (existing.direction !== "SPEND"
      || existing.amount !== amount
      || existing.sourceType !== sourceType
      || existing.sourceReference !== (sourceReference ?? null)) {
      throw new AppError("Ash Seal operation key was reused with different parameters.", "ASH_SEAL_OPERATION_CONFLICT", 409);
    }
    return { replayed: true, balanceBefore: existing.balanceBefore, balanceAfter: existing.balanceAfter, amount };
  }
  await tx.$queryRaw(Prisma.sql`
    SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE
  `);
  const character = await tx.character.findUnique({ where: { id: characterId }, select: { ashSeals: true } });
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  if (character.ashSeals < amount) {
    throw new AppError("Insufficient Ash Seals.", "INSUFFICIENT_ASH_SEALS", 402);
  }
  const balanceAfter = character.ashSeals - amount;
  await tx.character.update({ where: { id: characterId }, data: { ashSeals: balanceAfter } });
  await tx.ashSealTransaction.create({
    data: {
      characterId,
      direction: "SPEND",
      amount,
      balanceBefore: character.ashSeals,
      balanceAfter,
      sourceType,
      sourceReference: sourceReference ?? null,
      idempotencyKey,
      metadata: metadata ? metadata as Prisma.InputJsonValue : undefined,
    },
  });
  return { replayed: false, balanceBefore: character.ashSeals, balanceAfter, amount };
}
