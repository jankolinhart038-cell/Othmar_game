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

  it("requires complete boss statistics and rewards", () => {
    expect(enemyTemplateSchema.safeParse({ ...base, rank: "BOSS" }).success).toBe(false);
  });
});
