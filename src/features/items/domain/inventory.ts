export type InventoryEntryState = {
  id: string;
  itemInstanceId: string;
  templateId: string;
  stackable: boolean;
  quantity: number;
  slotIndex: number;
  maxStackSize: number;
};

export type InventoryState = {
  characterId: string;
  capacity: number;
  entries: InventoryEntryState[];
};

export function validateCapacity(inventory: InventoryState) {
  if (inventory.entries.length >= inventory.capacity) throw new Error("Inventory capacity exceeded.");
}

export function findEmptySlot(inventory: InventoryState) {
  const occupied = new Set(inventory.entries.map((entry) => entry.slotIndex));
  for (let slot = 0; slot < inventory.capacity; slot += 1) {
    if (!occupied.has(slot)) return slot;
  }
  throw new Error("Inventory capacity exceeded.");
}

export function removeInventoryItem(inventory: InventoryState, itemInstanceId: string, quantity = 1) {
  const entry = inventory.entries.find((candidate) => candidate.itemInstanceId === itemInstanceId);
  if (!entry) throw new Error("Item is not in inventory.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > entry.quantity) {
    throw new Error("Invalid item quantity.");
  }
  if (entry.quantity === quantity) {
    inventory.entries = inventory.entries.filter((candidate) => candidate.id !== entry.id);
  } else {
    entry.quantity -= quantity;
  }
  return inventory;
}

export function moveInventoryItem(inventory: InventoryState, itemInstanceId: string, targetSlot: number) {
  if (!Number.isInteger(targetSlot) || targetSlot < 0 || targetSlot >= inventory.capacity) {
    throw new Error("Invalid inventory slot.");
  }
  const entry = inventory.entries.find((candidate) => candidate.itemInstanceId === itemInstanceId);
  if (!entry) throw new Error("Item is not in inventory.");
  const occupant = inventory.entries.find((candidate) => candidate.slotIndex === targetSlot);
  if (occupant && occupant.id !== entry.id) {
    occupant.slotIndex = entry.slotIndex;
  }
  entry.slotIndex = targetSlot;
  return inventory;
}

export function splitStack(inventory: InventoryState, itemInstanceId: string, quantity: number) {
  const entry = inventory.entries.find((candidate) => candidate.itemInstanceId === itemInstanceId);
  if (!entry?.stackable) throw new Error("Only stackable items can be split.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity >= entry.quantity) {
    throw new Error("Invalid split quantity.");
  }
  const slotIndex = findEmptySlot(inventory);
  entry.quantity -= quantity;
  inventory.entries.push({
    ...entry,
    id: `${entry.id}-split`,
    itemInstanceId: `${entry.itemInstanceId}-split`,
    quantity,
    slotIndex,
  });
  return inventory;
}

export function mergeStacks(inventory: InventoryState, sourceInstanceId: string, targetInstanceId: string) {
  const source = inventory.entries.find((entry) => entry.itemInstanceId === sourceInstanceId);
  const target = inventory.entries.find((entry) => entry.itemInstanceId === targetInstanceId);
  if (!source || !target || !source.stackable || source.templateId !== target.templateId) {
    throw new Error("Stacks are not mergeable.");
  }
  const available = target.maxStackSize - target.quantity;
  const moved = Math.min(source.quantity, available);
  if (moved < 1) throw new Error("Target stack is full.");
  source.quantity -= moved;
  target.quantity += moved;
  if (source.quantity === 0) inventory.entries = inventory.entries.filter((entry) => entry.id !== source.id);
  return inventory;
}
