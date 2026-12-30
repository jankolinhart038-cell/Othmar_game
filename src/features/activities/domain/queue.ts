import type { QueueEntry, ActivityType } from "./types";

export class QueueLimitError extends Error {}

export function validateQueueLimit(entries: QueueEntry[], activityType: ActivityType) {
  const activeOrQueued = entries.filter((entry) => entry.status === "QUEUED" || entry.status === "ACTIVE");
  if (activeOrQueued.length >= 3) throw new QueueLimitError("The activity queue is limited to 3 activities.");
  const expeditions = activeOrQueued.filter((entry) => entry.activityType === "EXPEDITION").length;
  if (activityType === "EXPEDITION" && expeditions >= 2) throw new QueueLimitError("The player can queue at most 2 expeditions.");
  const quests = activeOrQueued.filter((entry) => entry.activityType === "QUEST").length;
  if (activityType === "QUEST" && quests >= 1) throw new QueueLimitError("The player can queue at most 1 quest.");
}

export function reorderQueue(entries: QueueEntry[], entryId: string, newPosition: number) {
  const queued = entries
    .filter((entry) => entry.status === "QUEUED")
    .sort((left, right) => left.position - right.position || left.id.localeCompare(right.id));
  const index = queued.findIndex((entry) => entry.id === entryId);
  if (index < 0) throw new Error("Only queued activities can be reordered.");
  const bounded = Math.max(0, Math.min(queued.length - 1, newPosition));
  const [entry] = queued.splice(index, 1);
  queued.splice(bounded, 0, entry);
  queued.forEach((item, position) => {
    item.position = position;
  });
  // Return entries ordered by the newly assigned positions; unrelated entries keep
  // their relative order after the queued entries.
  return [
    ...queued,
    ...entries.filter((entry) => entry.status !== "QUEUED"),
  ];
}
