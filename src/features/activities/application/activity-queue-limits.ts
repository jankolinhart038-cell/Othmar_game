import type { Prisma } from "@prisma/client";
import { AppError } from "@/shared/errors/app-error";
import { QueueLimitError, validateQueueLimit } from "../domain/queue";
import type { ActivityType } from "../domain/types";

type QueueEntryRow = {
  id: string;
  characterId: string;
  activityType: string;
  activityId: string;
  position: number;
  status: string;
  scheduledAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
};

export function toQueueEntry(entry: QueueEntryRow) {
  return {
    id: entry.id,
    characterId: entry.characterId,
    activityType: entry.activityType as ActivityType,
    activityId: entry.activityId,
    position: entry.position,
    status: entry.status as "QUEUED" | "ACTIVE" | "COMPLETED" | "FAILED",
    scheduledAt: entry.scheduledAt.toISOString(),
    startedAt: entry.startedAt?.toISOString() ?? null,
    completedAt: entry.completedAt?.toISOString() ?? null,
  };
}

export async function assertActivityQueueLimit(
  tx: Prisma.TransactionClient,
  characterId: string,
  activityType: ActivityType,
) {
  const entries = await tx.activityQueueEntry.findMany({
    where: { characterId, status: { in: ["QUEUED", "ACTIVE"] } },
  });
  try {
    validateQueueLimit(entries.map(toQueueEntry), activityType);
  } catch (error) {
    if (error instanceof QueueLimitError) {
      throw new AppError(error.message, "ACTIVITY_QUEUE_LIMIT", 409);
    }
    throw error;
  }
}

export async function renumberQueuedEntries(
  tx: Prisma.TransactionClient,
  characterId: string,
  orderedQueuedIds?: string[],
) {
  const entries = await tx.activityQueueEntry.findMany({
    where: { characterId },
    orderBy: [{ position: "asc" }],
  });
  const maxPosition = entries.reduce((max, entry) => Math.max(max, entry.position), -1);
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const queued = orderedQueuedIds
    ? orderedQueuedIds.map((id) => byId.get(id)).filter((entry): entry is (typeof entries)[number] => Boolean(entry))
    : entries
      .filter((entry) => entry.status === "QUEUED")
      .sort((left, right) => left.position - right.position);
  if (queued.length === 0) return;

  const offset = maxPosition + queued.length + 2;
  await tx.activityQueueEntry.updateMany({
    where: { characterId, status: "QUEUED" },
    data: { position: { increment: offset } },
  });
  for (let index = 0; index < queued.length; index += 1) {
    await tx.activityQueueEntry.update({
      where: { id: queued[index].id },
      data: { position: maxPosition + index + 1 },
    });
  }
}
