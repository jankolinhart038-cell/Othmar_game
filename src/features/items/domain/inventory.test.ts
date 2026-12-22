import { describe, expect, it } from "vitest";
import { mergeStacks, moveInventoryItem, removeInventoryItem, splitStack, validateCapacity } from "./inventory";
import type { InventoryState } from "./inventory";

const inventory: InventoryState = {
  characterId: "c",
  capacity: 2,
  entries: [{
    id: "entry", itemInstanceId: "potion", templateId: "potion-template",
    stackable: true, quantity: 5, slotIndex: 0, maxStackSize: 10,
  }],
};

describe("inventory domain", () => {
  it("splits and merges stacks", () => {
    const split = structuredClone(inventory);
    splitStack(split, "potion", 2);
    expect(split.entries[0].quantity).toBe(3);
    expect(split.entries[1].quantity).toBe(2);
    mergeStacks(split, split.entries[1].itemInstanceId, split.entries[0].itemInstanceId);
    expect(split.entries[0].quantity).toBe(5);
  });

  it("moves items and removes the last quantity", () => {
    const moved = structuredClone(inventory);
    moveInventoryItem(moved, "potion", 1);
    expect(moved.entries[0].slotIndex).toBe(1);
    removeInventoryItem(moved, "potion", 5);
    expect(moved.entries).toHaveLength(0);
  });

  it("rejects exceeded capacity", () => {
    const full = structuredClone(inventory);
    full.entries.push({ ...full.entries[0], id: "second", itemInstanceId: "second", slotIndex: 1 });
    expect(() => validateCapacity(full)).toThrow("capacity");
  });
});
