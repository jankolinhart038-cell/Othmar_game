import { describe, expect, it } from "vitest";
import { QueueLimitError, reorderQueue, validateQueueLimit } from "./queue";
import type { QueueEntry } from "./types";

function entry(id: string, type: "QUEST" | "EXPEDITION", position: number, status: "QUEUED" | "ACTIVE" = "QUEUED"): QueueEntry {
  return {
    id, characterId: "character", activityType: type, activityId: id, position,
    status, scheduledAt: new Date().toISOString(), startedAt: null, completedAt: null,
  };
}

describe("activity queue", () => {
  it("enforces combined and per-type limits", () => {
    const entries = [entry("e1", "EXPEDITION", 0), entry("e2", "EXPEDITION", 1), entry("q1", "QUEST", 2)];
    expect(() => validateQueueLimit(entries, "EXPEDITION")).toThrow(QueueLimitError);
  });

  it("reorders only queued entries", () => {
    const entries = [entry("e1", "EXPEDITION", 0), entry("e2", "EXPEDITION", 1)];
    reorderQueue(entries, "e2", 0);
    expect(entries.find((item) => item.id === "e2")?.position).toBe(0);
  });

  it("counts active entries against limits", () => {
    expect(() => validateQueueLimit([entry("q1", "QUEST", 0, "ACTIVE")], "QUEST")).toThrow(QueueLimitError);
  });
});
