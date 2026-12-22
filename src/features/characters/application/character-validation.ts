import { z } from "zod";
import { RACES } from "../domain/races";

export const characterNameSchema = z
  .string()
  .trim()
  .min(3, "Name must be at least 3 characters.")
  .max(20, "Name must be at most 20 characters.")
  .regex(/^[A-Za-z][A-Za-z0-9 _'-]*$/, "Name contains invalid characters.");

export const createCharacterSchema = z.object({
  name: characterNameSchema,
  race: z.enum(RACES),
});

export const attributeAllocationSchema = z.object({
  attribute: z.enum(["strength", "agility", "intelligence", "endurance", "luck"]),
  points: z.number().int().positive(),
});
