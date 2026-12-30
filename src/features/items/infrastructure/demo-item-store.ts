import type { EquipmentSlot, ItemInstance, ItemRarity } from "../domain/types";
import type { InventoryEntryState } from "../domain/inventory";
import type { InventoryDto, ItemDto } from "../contracts/item";
import { getDemoTemplate } from "./demo-catalog";
import { generateItemInstance } from "../domain/generator";
import { secureSeed } from "../domain/rng";
import { mergeStacks as mergeInventoryStacks, moveInventoryItem as moveInventoryEntry, splitStack as splitInventoryStack } from "../domain/inventory";

type DemoInventory = {
  characterId: string;
  capacity: number;
  entries: (InventoryEntryState & { instance: ItemInstance })[];
  equipment: Partial<Record<EquipmentSlot, ItemInstance>>;
};

const inventories = new Map<string, DemoInventory>();

function ensure(characterId: string) {
  let inventory = inventories.get(characterId);
  if (!inventory) {
    inventory = { characterId, capacity: 10, entries: [], equipment: {} };
    inventories.set(characterId, inventory);
  }
  return inventory;
}

function toDto(inventory: DemoInventory, entry: InventoryEntryState & { instance: ItemInstance }): ItemDto {
  const template = getDemoTemplate(entry.templateId)!;
  const equippedSlot = (Object.entries(inventory.equipment) as [EquipmentSlot, ItemInstance][])
    .find(([, instance]) => instance.id === entry.instance.id)?.[0] ?? null;
  return {
    id: entry.instance.id,
    templateId: template.id,
    name: template.name,
    description: template.description,
    category: template.category,
    type: template.type,
    rarity: entry.instance.rarity,
    itemLevel: entry.instance.itemLevel,
    requiredLevel: template.requiredLevel,
    equipmentSlot: template.equipmentSlot,
    handType: template.handType,
    baseStats: entry.instance.generatedBaseStats,
    affixes: entry.instance.generatedAffixes.map((affix) => ({
      stat: affix.stat,
      modifierType: affix.modifierType,
      value: affix.value,
    })),
    quantity: entry.quantity,
    stackable: template.stackable,
    slotIndex: entry.slotIndex,
    equippedSlot,
    baseBuyPrice: template.baseBuyPrice,
    baseSellPrice: template.baseSellPrice,
  };
}

export function getDemoInventory(characterId: string): InventoryDto {
  const inventory = ensure(characterId);
  const equipment: Partial<Record<EquipmentSlot, ItemDto>> = {};
  for (const [slot, instance] of Object.entries(inventory.equipment) as [EquipmentSlot, ItemInstance][]) {
    const template = getDemoTemplate(instance.templateId)!;
    equipment[slot] = {
      id: instance.id,
      templateId: template.id,
      name: template.name,
      description: template.description,
      category: template.category,
      type: template.type,
      rarity: instance.rarity,
      itemLevel: instance.itemLevel,
      requiredLevel: template.requiredLevel,
      equipmentSlot: template.equipmentSlot,
      handType: template.handType,
      baseStats: instance.generatedBaseStats,
      affixes: instance.generatedAffixes.map((affix) => ({ stat: affix.stat, modifierType: affix.modifierType, value: affix.value })),
      quantity: 1,
      stackable: template.stackable,
      slotIndex: null,
      equippedSlot: slot,
      baseBuyPrice: template.baseBuyPrice,
      baseSellPrice: template.baseSellPrice,
    };
  }
  return {
    capacity: inventory.capacity,
    entries: inventory.entries.map((entry) => toDto(inventory, entry)),
    equipment,
  };
}

export function addDemoItem(characterId: string, templateId: string, rarity: ItemRarity, itemLevel: number) {
  const inventory = ensure(characterId);
  const template = getDemoTemplate(templateId);
  if (!template) throw new Error("Invalid item template.");
  if (template.stackable) {
    const existing = inventory.entries.find((entry) => entry.templateId === templateId);
    if (existing && existing.quantity < existing.maxStackSize) {
      existing.quantity += 1;
      return existing.instance.id;
    }
  }
  if (inventory.entries.length >= inventory.capacity) throw new Error("Inventory capacity exceeded.");
  const occupied = new Set(inventory.entries.map((entry) => entry.slotIndex));
  let slotIndex = 0;
  while (occupied.has(slotIndex)) slotIndex += 1;
  const instance = generateItemInstance({ template, rarity, itemLevel, seed: secureSeed() });
  inventory.entries.push({
    id: `entry-${instance.id}`,
    itemInstanceId: instance.id,
    templateId: template.id,
    stackable: template.stackable,
    quantity: 1,
    slotIndex,
    maxStackSize: template.maxStackSize,
    instance,
  });
  return instance.id;
}

export function removeDemoItem(characterId: string, itemInstanceId: string, quantity = 1) {
  const inventory = ensure(characterId);
  const entry = inventory.entries.find((candidate) => candidate.itemInstanceId === itemInstanceId);
  if (!entry) throw new Error("Item is not in inventory.");
  if (entry.quantity < quantity) throw new Error("Invalid item quantity.");
  entry.quantity -= quantity;
  if (entry.quantity === 0) inventory.entries = inventory.entries.filter((candidate) => candidate.id !== entry.id);
}

export function equipDemoItem(characterId: string, itemInstanceId: string) {
  const inventory = ensure(characterId);
  const entry = inventory.entries.find((candidate) => candidate.itemInstanceId === itemInstanceId);
  if (!entry) throw new Error("Item is not in inventory.");
  const template = getDemoTemplate(entry.templateId)!;
  if (!template.equipmentSlot) throw new Error("Item is not equipment.");
  if (template.category === "WEAPON" && template.handType === "TWO_HANDED" && inventory.equipment.OFF_HAND) {
    const offHandInstance = inventory.equipment.OFF_HAND;
    if (inventory.entries.length >= inventory.capacity) throw new Error("Inventory capacity exceeded.");
    const occupied = new Set(inventory.entries.map((candidate) => candidate.slotIndex));
    let slotIndex = 0;
    while (occupied.has(slotIndex)) slotIndex += 1;
    const offTemplate = getDemoTemplate(offHandInstance.templateId)!;
    inventory.entries.push({
      id: `entry-${offHandInstance.id}`,
      itemInstanceId: offHandInstance.id,
      templateId: offTemplate.id,
      stackable: offTemplate.stackable,
      quantity: 1,
      slotIndex,
      maxStackSize: offTemplate.maxStackSize,
      instance: offHandInstance,
    });
    delete inventory.equipment.OFF_HAND;
  }
  const previous = inventory.equipment[template.equipmentSlot];
  if (previous) {
    const occupied = new Set(inventory.entries.map((candidate) => candidate.slotIndex));
    let slotIndex = 0;
    while (occupied.has(slotIndex) && slotIndex < inventory.capacity) slotIndex += 1;
    if (slotIndex >= inventory.capacity) throw new Error("Inventory capacity exceeded.");
    const previousTemplate = getDemoTemplate(previous.templateId)!;
    inventory.entries.push({
      id: `entry-${previous.id}`,
      itemInstanceId: previous.id,
      templateId: previousTemplate.id,
      stackable: previousTemplate.stackable,
      quantity: 1,
      slotIndex,
      maxStackSize: previousTemplate.maxStackSize,
      instance: previous,
    });
  }
  inventory.equipment[template.equipmentSlot] = entry.instance;
  inventory.entries = inventory.entries.filter((candidate) => candidate.id !== entry.id);
  return previous?.id ?? null;
}

export function unequipDemoItem(characterId: string, slot: EquipmentSlot) {
  const inventory = ensure(characterId);
  const instance = inventory.equipment[slot];
  if (!instance) throw new Error("Equipment slot is empty.");
  if (inventory.entries.length >= inventory.capacity) throw new Error("Inventory capacity exceeded.");
  const occupied = new Set(inventory.entries.map((candidate) => candidate.slotIndex));
  let slotIndex = 0;
  while (occupied.has(slotIndex)) slotIndex += 1;
  const template = getDemoTemplate(instance.templateId)!;
  inventory.entries.push({
    id: `entry-${instance.id}`,
    itemInstanceId: instance.id,
    templateId: template.id,
    stackable: template.stackable,
    quantity: 1,
    slotIndex,
    maxStackSize: template.maxStackSize,
    instance,
  });
  delete inventory.equipment[slot];
  return instance.id;
}

export function moveDemoItem(characterId: string, itemInstanceId: string, targetSlot: number) {
  const inventory = ensure(characterId);
  moveInventoryEntry(
    { characterId, capacity: inventory.capacity, entries: inventory.entries },
    itemInstanceId,
    targetSlot,
  );
  const moved = inventory.entries.find((entry) => entry.itemInstanceId === itemInstanceId);
  if (moved) inventory.entries = inventory.entries.map((entry) => entry.itemInstanceId === moved.itemInstanceId ? moved : entry);
  return getDemoInventory(characterId);
}

export function splitDemoStack(characterId: string, itemInstanceId: string, quantity: number) {
  const inventory = ensure(characterId);
  splitInventoryStack(
    { characterId, capacity: inventory.capacity, entries: inventory.entries },
    itemInstanceId,
    quantity,
  );
  return getDemoInventory(characterId);
}

export function mergeDemoStacks(characterId: string, sourceInstanceId: string, targetInstanceId: string) {
  const inventory = ensure(characterId);
  mergeInventoryStacks(
    { characterId, capacity: inventory.capacity, entries: inventory.entries },
    sourceInstanceId,
    targetInstanceId,
  );
  return getDemoInventory(characterId);
}
