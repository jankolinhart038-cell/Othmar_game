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

export const enemyAbilitySchema = z.object({
  id: z.string().trim().min(1).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(240),
  activationChance: z.number().min(0).max(1),
  cooldownTurns: z.number().int().nonnegative(),
  maxUses: z.number().int().positive(),
  conditions: z.object({
    selfHpAtMost: z.number().min(0).max(1).optional(),
    targetHpAtMost: z.number().min(0).max(1).optional(),
    phaseIds: z.array(z.string().min(1)).optional(),
  }),
  effect: z.discriminatedUnion("type", [
    z.object({ type: z.literal("POWER_STRIKE"), damageMultiplier: z.number().gt(1).max(10) }),
    z.object({ type: z.literal("POISON"), damagePercentOfTargetMaxHp: z.number().gt(0).max(0.5) }),
  ]),
});

export const bossPhaseSchema = z.object({
  id: z.string().trim().min(1).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().trim().min(1).max(60),
  hpAtMost: z.number().gt(0).lte(1),
  damageMultiplier: z.number().gt(0).max(10).optional(),
  armorMultiplier: z.number().nonnegative().max(10).optional(),
  magicalDefenseMultiplier: z.number().nonnegative().max(10).optional(),
  abilityIds: z.array(z.string().min(1)).optional(),
});

export const enemyTemplateSchema = z.object({
  name: z.string().trim().min(2).max(60),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().trim().max(240),
  imagePath: z.string().regex(/^\/assets\/[a-z0-9/_-]+\.(?:png|jpe?g|webp|svg)$/i).nullable().default(null),
  weaponImagePath: z.string().regex(/^\/assets\/[a-z0-9/_-]+\.(?:png|jpe?g|webp|svg)$/i).nullable().default(null),
  rank: enemyRankSchema,
  archetype: enemyArchetypeSchema,
  attackType: enemyAttackTypeSchema,
  minLevel: z.number().int().min(1).max(100),
  maxLevel: z.number().int().min(1).max(100),
  difficulty: z.number().int().min(1).max(10).default(1),
  statOverrides: enemyStatOverridesSchema.default({}),
  rewardOverrides: enemyRewardOverridesSchema.default({}),
  abilities: z.array(enemyAbilitySchema).default([]),
  bossPhases: z.array(bossPhaseSchema).default([]),
  locationSlug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).nullable().default(null),
  storyQuestSlug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).nullable().default(null),
  isStoryBoss: z.boolean().default(false),
  failureCooldownSeconds: z.number().int().nonnegative().default(0),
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
  } else if (value.bossPhases.length > 0 || value.locationSlug !== null
    || value.storyQuestSlug !== null || value.isStoryBoss || value.failureCooldownSeconds > 0) {
    context.addIssue({ code: "custom", message: "Boss phase, location, and lifecycle settings require a BOSS template." });
  }
  if (new Set(value.abilities.map((ability) => ability.id)).size !== value.abilities.length) {
    context.addIssue({ code: "custom", message: "Ability ids must be unique." });
  }
  if (new Set(value.bossPhases.map((phase) => phase.id)).size !== value.bossPhases.length) {
    context.addIssue({ code: "custom", message: "Boss phase ids must be unique." });
  }
  for (let index = 1; index < value.bossPhases.length; index += 1) {
    if (value.bossPhases[index - 1].hpAtMost <= value.bossPhases[index].hpAtMost) {
      context.addIssue({ code: "custom", message: "Boss phase HP thresholds must be in descending order." });
      break;
    }
  }
  const abilityIds = new Set(value.abilities.map((ability) => ability.id));
  for (const phase of value.bossPhases) {
    if (phase.abilityIds?.some((abilityId) => !abilityIds.has(abilityId))) {
      context.addIssue({ code: "custom", message: "Boss phases can only reference configured abilities." });
      break;
    }
  }
});
