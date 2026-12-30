import { describe, expect, it } from "vitest";
import { rotationCycleKey, rotationCycleStart } from "./merchant-config";

describe("merchant rotation", () => {
  it("uses stable UTC six-hour boundaries", () => {
    const now = new Date("2026-12-30T10:00:00.000Z");
    const key = rotationCycleKey(now);
    expect(rotationCycleStart(key).toISOString()).toBe("2026-12-30T06:00:00.000Z");
    expect(rotationCycleKey(new Date("2026-12-30T11:59:59.999Z"))).toBe(key);
    expect(rotationCycleKey(new Date("2026-12-30T12:00:00.000Z"))).toBe(key + 1);
  });
});
