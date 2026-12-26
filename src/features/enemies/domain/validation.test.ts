import { describe, expect, it } from "vitest";
import { enemyTemplateSchema } from "./validation";

const base = {
  name: "Corrupted Wolf", slug: "corrupted-wolf", description: "",
  rank: "NORMAL", archetype: "BEAST", attackType: "PHYSICAL",
  minLevel: 5, maxLevel: 15, statOverrides: {}, rewardOverrides: {}, isActive: true,
};

describe("enemy template validation", () => {
  it("accepts valid normal and elite templates", () => {
    expect(enemyTemplateSchema.safeParse(base).success).toBe(true);
    expect(enemyTemplateSchema.safeParse({ ...base, rank: "ELITE" }).success).toBe(true);
  });

  it("rejects invalid level and damage ranges", () => {
    expect(enemyTemplateSchema.safeParse({ ...base, minLevel: 20 }).success).toBe(false);
    expect(enemyTemplateSchema.safeParse({
      ...base,
      statOverrides: { minDamage: 20, maxDamage: 10 },
    }).success).toBe(false);
  });

  it("accepts only local configured artwork paths", () => {
    expect(enemyTemplateSchema.safeParse({
      ...base,
      imagePath: "/assets/enemies/wolf.jpeg",
      weaponImagePath: "/assets/weapons/sword0.png",
    }).success).toBe(true);
    expect(enemyTemplateSchema.safeParse({
      ...base,
      imagePath: "https://example.invalid/wolf.jpeg",
    }).success).toBe(false);
  });

  it("requires complete boss statistics and rewards", () => {
    expect(enemyTemplateSchema.safeParse({ ...base, rank: "BOSS" }).success).toBe(false);
  });

  it("validates boss abilities, phase references, and lifecycle configuration", () => {
    const boss = {
      ...base,
      rank: "BOSS",
      minLevel: 75,
      maxLevel: 100,
      statOverrides: {
        maxHp: 800,
        minDamage: 25,
        maxDamage: 38,
        armor: 10,
        magicalDefense: 10,
        evadeChance: 0,
        criticalChance: 0,
        criticalDamageMultiplier: 1.5,
        damageMitigation: 0,
      },
      rewardOverrides: { xpReward: 500, goldReward: 250 },
      locationSlug: "othmars-spire",
      isStoryBoss: true,
      failureCooldownSeconds: 60,
      abilities: [{
        id: "venom-breath",
        name: "Venom Breath",
        description: "Test-only ability.",
        activationChance: 1,
        cooldownTurns: 0,
        maxUses: 1,
        conditions: { selfHpAtMost: 0.4 },
        effect: { type: "POISON", damagePercentOfTargetMaxHp: 0.05 },
      }],
      bossPhases: [{
        id: "enraged",
        name: "Enraged",
        hpAtMost: 0.4,
        abilityIds: ["venom-breath"],
      }],
    };
    expect(enemyTemplateSchema.safeParse(boss).success).toBe(true);
    expect(enemyTemplateSchema.safeParse({
      ...boss,
      abilities: [{ ...boss.abilities[0], activationChance: 1.1 }],
    }).success).toBe(false);
    expect(enemyTemplateSchema.safeParse({
      ...boss,
      bossPhases: [{ ...boss.bossPhases[0], abilityIds: ["missing"] }],
    }).success).toBe(false);
  });
});
