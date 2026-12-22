import { z } from "zod";
import { getSession } from "@/infrastructure/auth/session";
import { getCharacter as getCharacterOverview } from "@/features/characters/application/character-service";
import { AppError } from "@/shared/errors/app-error";
import { getDemoTemplate, DEMO_TEMPLATES } from "../infrastructure/demo-catalog";
import {
  addDemoItem,
  equipDemoItem,
  getDemoInventory,
  removeDemoItem,
  unequipDemoItem,
} from "../infrastructure/demo-item-store";
import { setDemoCharacter } from "@/features/characters/infrastructure/demo-character-store";
import type { EquipmentSlot } from "../domain/types";

const shopSchema = z.object({ templateId: z.string().min(1).max(80) });
const equipSchema = z.object({ itemInstanceId: z.string().min(1), slot: z.enum(["HELMET","CHEST","WEAPON","OFF_HAND","PANTS","GLOVES","BOOTS","SPECIAL_1","SPECIAL_2","SPECIAL_3"]).optional() });
const sellSchema = z.object({ itemInstanceId: z.string().min(1) });

async function requireCharacter() {
  const session = await getSession();
  if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  const character = await getCharacterOverview();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  return { session, character };
}

export async function getInventory() {
  const { character } = await requireCharacter();
  return getDemoInventory(character.id);
}

export async function getShop() {
  await requireCharacter();
  return DEMO_TEMPLATES.map((template) => ({
    id: template.id,
    name: template.name,
    description: template.description,
    category: template.category,
    type: template.type,
    baseBuyPrice: template.baseBuyPrice,
    baseSellPrice: template.baseSellPrice,
  }));
}

export async function buyItem(input: unknown) {
  const { templateId } = shopSchema.parse(input);
  const { session, character } = await requireCharacter();
  const template = getDemoTemplate(templateId);
  if (!template?.active) throw new AppError("Item template is unavailable.", "ITEM_UNAVAILABLE", 404);
  if (character.goldMinor < template.baseBuyPrice) throw new AppError("Insufficient gold.", "INSUFFICIENT_GOLD", 402);
  const inventory = getDemoInventory(character.id);
  const existingStack = inventory.entries.find((entry) => entry.templateId === templateId && entry.stackable);
  if (!existingStack && inventory.entries.length >= inventory.capacity) {
    throw new AppError("Inventory capacity exceeded.", "INVENTORY_FULL", 409);
  }

  addDemoItem(character.id, templateId, "COMMON", character.level);
  setDemoCharacter(session.sub, {
    ...character,
    goldMinor: character.goldMinor - template.baseBuyPrice,
  });
  return getDemoInventory(character.id);
}

export async function sellItem(input: unknown) {
  const { itemInstanceId } = sellSchema.parse(input);
  const { session, character } = await requireCharacter();
  const inventory = getDemoInventory(character.id);
  const item = inventory.entries.find((entry) => entry.id === itemInstanceId);
  if (!item) throw new AppError("Item is not owned or is equipped.", "ITEM_NOT_FOUND", 404);
  if (item.equippedSlot) throw new AppError("Unequip the item before selling.", "ITEM_EQUIPPED", 409);

  removeDemoItem(character.id, itemInstanceId, 1);
  setDemoCharacter(session.sub, {
    ...character,
    goldMinor: character.goldMinor + item.baseSellPrice,
  });
  return getDemoInventory(character.id);
}

export async function equipItem(input: unknown) {
  const { itemInstanceId, slot } = equipSchema.parse(input);
  const { character } = await requireCharacter();
  const inventory = getDemoInventory(character.id);
  const item = inventory.entries.find((entry) => entry.id === itemInstanceId);
  if (!item) throw new AppError("Item is not in inventory.", "ITEM_NOT_FOUND", 404);
  if (slot && item.equipmentSlot !== slot) throw new AppError("Item is incompatible with that slot.", "INVALID_SLOT", 400);
  if (item.requiredLevel > character.level) throw new AppError("Character level is insufficient.", "LEVEL_REQUIRED", 400);
  equipDemoItem(character.id, itemInstanceId);
  return getDemoInventory(character.id);
}

export async function unequipItem(input: unknown) {
  const { slot } = z.object({
    slot: z.enum(["HELMET","CHEST","WEAPON","OFF_HAND","PANTS","GLOVES","BOOTS","SPECIAL_1","SPECIAL_2","SPECIAL_3"]),
  }).parse(input);
  const { character } = await requireCharacter();
  unequipDemoItem(character.id, slot as EquipmentSlot);
  return getDemoInventory(character.id);
}
