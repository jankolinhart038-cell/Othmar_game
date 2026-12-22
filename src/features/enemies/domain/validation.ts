import { z } from "zod";

export const enemyRankSchema = z.enum(["NORMAL", "ELITE", "BOSS"]);
export const enemyArchetypeSchema = z.enum(["BEAST","WARRIOR","TANK","ASSASSIN","MAGE","GUARDIAN","BALANCED"]);
export const enemyAttackTypeSchema = z.enum(["PHYSICAL","MAGICAL"]);

export const enemyStatOverridesSchema = z.object({
  maxHp: z.number().int().positive().optional(),
  minDamage: z.number().int().nonnegative().optional(),
  maxDamage: z.number().int().nonnegative().optional(),
  armor: z.number().nonnegative().optional(),
  magicalDefense: z.number().nonnegative().optional(),
  evadeChance: z.number().min(0).max(0.30).optional(),
  criticalChance: z.number().min(0).max(0.50).optional(),
  criticalDamageMultiplier: z.number().min(1).optional(),
  damageMitigation: z.number().min(0).max(0.30).optional(),
}).refine((value) => value.maxDamage === undefined || value.minDamage === undefined || value.minDamage <= value.maxDamage, "minDamage cannot exceed maxDamage.");

export const enemyRewardOverridesSchema = z.object({
  xpReward: z.number().int().nonnegative().optional(),
  goldReward: z.number().int().nonnegative().optional(),
});

export const enemyTemplateSchema = z.object({
  name: z.string().trim().min(2).max(60),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().trim().max(240),
  rank: enemyRankSchema,
  archetype: enemyArchetypeSchema,
  attackType: enemyAttackTypeSchema,
  minLevel: z.number().int().min(1).max(100),
  maxLevel: z.number().int().min(1).max(100),
  difficulty: z.number().int().min(1).max(10).default(1),
  statOverrides: enemyStatOverridesSchema.default({}),
  rewardOverrides: enemyRewardOverridesSchema.default({}),
  isActive: z.boolean().default(true),
}).superRefine((value, context) => {
  if (value.minLevel > value.maxLevel) context.addIssue({ code: "custom", message: "minLevel cannot exceed maxLevel." });
  if (value.rank === "BOSS") {
    const overrides = value.statOverrides;
    if (overrides.maxHp === undefined || overrides.minDamage === undefined || overrides.maxDamage === undefined ||
        overrides.armor === undefined || overrides.magicalDefense === undefined ||
        overrides.evadeChance === undefined || overrides.criticalChance === undefined ||
        overrides.criticalDamageMultiplier === undefined || overrides.damageMitigation === undefined) {
      context.addIssue({ code: "custom", message: "Boss templates require complete manual combat statistics." });
    }
    if (value.rewardOverrides.xpReward === undefined || value.rewardOverrides.goldReward === undefined) {
      context.addIssue({ code: "custom", message: "Boss templates require manual XP and Gold rewards." });
    }
  }
});
