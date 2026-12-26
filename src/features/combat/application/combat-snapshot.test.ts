import { describe, expect, it, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({
  demoMode: false,
  equipmentRows: [] as Array<{
    slot: string;
    item: {
      generatedBaseStats: Record<string, number>;
      generatedAffixes: Array<{ stat: string; modifierType: string; value: number }>;
      template: {
        id: string;
        name: string;
        imagePath?: string | null;
        damageType: string | null;
        primaryAttribute: string | null;
        minDamage: number | null;
        maxDamage: number | null;
      };
    };
  }>,
}));

vi.mock("@/infrastructure/database/persistence-mode", () => ({
  usesDemoPersistence: () => state.demoMode,
}));

vi.mock("@/infrastructure/database/client", () => ({
  prisma: {
    characterEquipment: {
      findMany: async () => state.equipmentRows,
    },
  },
}));

import { buildCombatSnapshot, toEnemyCombatSnapshot } from "./combat-snapshot";
import { getDefaultAppearance } from "@/features/characters/domain/appearance";
import type { EnemySnapshot } from "@/features/enemies/domain/types";

describe("buildCombatSnapshot", () => {
  const baseCharacter = {
    id: "char-1",
    name: "Othmar",
    level: 5,
    strength: 12,
    agility: 10,
    intelligence: 10,
    endurance: 11,
    luck: 10,
    race: "VALKOR" as const,
    appearance: null,
  };

  beforeEach(() => {
    state.demoMode = false;
    state.equipmentRows = [];
  });

  it("includes persisted equipped weapon, armor, and affixes in database mode", async () => {
    state.equipmentRows = [
      {
        slot: "WEAPON",
        item: {
          generatedBaseStats: { physicalDamage: 12 },
          generatedAffixes: [
            { stat: "strength", modifierType: "flat", value: 3 },
            { stat: "physicalDamage", modifierType: "flat", value: 4 },
          ],
          template: {
            id: "iron-sword",
            name: "Iron Sword",
            imagePath: "/assets/weapons/sword0.png",
            damageType: "PHYSICAL",
            primaryAttribute: "strength",
            minDamage: 24,
            maxDamage: 34,
          },
        },
      },
      {
        slot: "HELMET",
        item: {
          generatedBaseStats: { armor: 8 },
          generatedAffixes: [{ stat: "endurance", modifierType: "flat", value: 2 }],
          template: {
            id: "iron-helm",
            name: "Iron Helm",
            damageType: null,
            primaryAttribute: null,
            minDamage: null,
            maxDamage: null,
          },
        },
      },
    ];

    const snapshot = await buildCombatSnapshot(baseCharacter);
    expect(snapshot.strength).toBe(15);
    expect(snapshot.endurance).toBe(13);
    expect(snapshot.armor).toBe(8);
    expect(snapshot.weapon).toEqual({
      templateId: "iron-sword",
      name: "Iron Sword",
      damageType: "PHYSICAL",
      primaryAttribute: "strength",
      minDamage: 40,
      maxDamage: 50,
      imagePath: "/assets/weapons/sword0.png",
    });
    expect(snapshot.visuals).toEqual({
      kind: "PLAYER",
      race: "VALKOR",
      appearance: getDefaultAppearance("VALKOR"),
    });
  });

  it("persists configured enemy and humanoid weapon artwork into the combat snapshot", () => {
    const enemy: EnemySnapshot = {
      templateId: "guard",
      templateVersion: 1,
      generatorVersion: "test",
      name: "Ash Guard",
      rank: "ELITE",
      archetype: "WARRIOR",
      imagePath: "/assets/enemies/guard.png",
      weaponImagePath: "/assets/weapons/axe1.png",
      encounterLevel: 10,
      stats: {
        maxHp: 100,
        minDamage: 10,
        maxDamage: 15,
        attackType: "PHYSICAL",
        armor: 2,
        magicalDefense: 0,
        evadeChance: 0,
        criticalChance: 0,
        criticalDamageMultiplier: 1.4,
        damageMitigation: 0,
      },
      xpReward: 10,
      goldReward: 5,
      generationSeed: "server-seed",
    };

    expect(toEnemyCombatSnapshot(enemy, "enemy-1").visuals).toEqual({
      kind: "ENEMY",
      imagePath: "/assets/enemies/guard.png",
      weaponImagePath: "/assets/weapons/axe1.png",
      archetype: "WARRIOR",
    });
  });
});
