export const INVENTORY_STARTING_CAPACITY = 10;
export const INVENTORY_EXPANSIONS = [
  { slots: 5, goldCost: 500 },
  { slots: 5, goldCost: 1000 },
  { slots: 5, goldCost: 2000 },
] as const;

export function nextInventoryExpansion(capacity: number) {
  const index = (capacity - INVENTORY_STARTING_CAPACITY) / 5;
  if (!Number.isInteger(index) || index < 0 || index >= INVENTORY_EXPANSIONS.length) return null;
  return INVENTORY_EXPANSIONS[index];
}
