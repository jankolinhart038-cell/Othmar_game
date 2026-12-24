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

import { buildCombatSnapshot } from "./combat-snapshot";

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
    });
  });
});
