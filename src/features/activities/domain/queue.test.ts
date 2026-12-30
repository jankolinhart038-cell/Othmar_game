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

  it("returns queued entries in their requested order while keeping unrelated entries intact", () => {
    const active = entry("active", "EXPEDITION", 0, "ACTIVE");
    const entries = [active, entry("e1", "EXPEDITION", 1), entry("e2", "EXPEDITION", 2), entry("q1", "QUEST", 3)];
    const reordered = reorderQueue(entries, "q1", 0);
    expect(reordered.filter((item) => item.status === "QUEUED").map((item) => item.id)).toEqual(["q1", "e1", "e2"]);
    expect(reordered.filter((item) => item.status === "QUEUED").map((item) => item.position)).toEqual([0, 1, 2]);
    expect(reordered.at(-1)).toBe(active);
    expect(() => reorderQueue(entries, active.id, 0)).toThrow("Only queued activities can be reordered.");
  });

  it("counts active entries against limits", () => {
    expect(() => validateQueueLimit([entry("q1", "QUEST", 0, "ACTIVE")], "QUEST")).toThrow(QueueLimitError);
  });
});
