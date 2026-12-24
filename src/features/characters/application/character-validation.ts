import { z } from "zod";
import { RACES } from "../domain/races";
import { getDefaultAppearance, isCharacterAppearanceForRace } from "../domain/appearance";

export const characterNameSchema = z
  .string()
  .trim()
  .min(3, "Name must be at least 3 characters.")
  .max(20, "Name must be at most 20 characters.")
  .regex(/^[A-Za-z][A-Za-z0-9 _'-]*$/, "Name contains invalid characters.");

const appearanceSchema = z.object({
  version: z.literal(1),
  headShape: z.string(),
  eyeColor: z.string(),
  hairStyle: z.string(),
  facialHair: z.string(),
  skinTone: z.string(),
  runePattern: z.string(),
  runeColor: z.string(),
  boneGrowths: z.string(),
  scars: z.string(),
});

export const createCharacterSchema = z
  .object({
    name: characterNameSchema,
    race: z.enum(RACES),
    appearance: z.unknown().optional(),
  })
  .transform((input, context) => {
    if (input.appearance === undefined) {
      return { ...input, appearance: getDefaultAppearance(input.race) };
    }

    const parsedAppearance = appearanceSchema.safeParse(input.appearance);
    if (!parsedAppearance.success) {
      for (const issue of parsedAppearance.error.issues) {
        context.addIssue({ ...issue, path: ["appearance", ...issue.path] });
      }
      return z.NEVER;
    }
    if (!isCharacterAppearanceForRace(parsedAppearance.data, input.race)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["appearance"],
        message: "Appearance selection is not available for this race.",
      });
      return z.NEVER;
    }
    return { ...input, appearance: parsedAppearance.data };
  });

export const attributeAllocationSchema = z.object({
  attribute: z.enum(["strength", "agility", "intelligence", "endurance", "luck"]),
  points: z.number().int().positive(),
});
