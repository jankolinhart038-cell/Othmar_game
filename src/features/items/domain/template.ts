import { z } from "zod";
import { SUPPORTED_STATS } from "./config";

const affixSchema = z.object({
  stat: z.string().refine((value) => SUPPORTED_STATS.has(value), "Unsupported stat identifier."),
  modifierType: z.enum(["flat", "percent_add", "percent_mult"]),
  weight: z.number().positive(),
  min: z.number().nonnegative(),
  max: z.number().nonnegative(),
}).refine((value) => value.max >= value.min, "Affix maximum must be greater than or equal to minimum.");

export const itemTemplateSchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(240),
  category: z.enum(["WEAPON", "OFF_HAND", "ARMOR", "SPECIAL", "CONSUMABLE"]),
  type: z.string().trim().min(1).max(40),
  behavior: z.enum(["EQUIPMENT", "CONSUMABLE"]),
  equipmentSlot: z.enum(["HELMET","CHEST","WEAPON","OFF_HAND","PANTS","GLOVES","BOOTS","SPECIAL_1","SPECIAL_2","SPECIAL_3"]).nullable(),
  handType: z.enum(["ONE_HANDED","TWO_HANDED"]).nullable(),
  stackable: z.boolean(),
  maxStackSize: z.number().int().positive(),
  requiredLevel: z.number().int().min(1).max(100),
  baseStats: z.record(z.string(), z.number()),
  allowedAffixes: z.array(affixSchema),
  baseBuyPrice: z.number().int().nonnegative(),
  baseSellPrice: z.number().int().nonnegative(),
  active: z.boolean(),
}).superRefine((value, context) => {
  if (value.behavior === "CONSUMABLE" && value.equipmentSlot !== null) {
    context.addIssue({ code: "custom", message: "Consumables cannot have an equipment slot." });
  }
  if (value.behavior === "EQUIPMENT" && value.equipmentSlot === null) {
    context.addIssue({ code: "custom", message: "Equipment must have an equipment slot." });
  }
  if (value.allowedAffixes.length < 4 && value.category !== "CONSUMABLE") {
    const legendarySupported = value.allowedAffixes.length >= 4;
    if (!legendarySupported) {
      context.addIssue({ code: "custom", message: "An equipment template should support four affixes for Legendary items." });
    }
  }
  if (value.category === "CONSUMABLE" && (!value.stackable || value.maxStackSize < 2 || value.maxStackSize > 25)) {
    context.addIssue({ code: "custom", message: "Consumables must be stackable." });
  }
});
