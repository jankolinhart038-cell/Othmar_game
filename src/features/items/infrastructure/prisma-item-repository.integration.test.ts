import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/infrastructure/database/client";
import { AppError } from "@/shared/errors/app-error";
import {
  equipPersistedItem,
  getPersistedInventory,
  purchasePersistedItem,
  sellPersistedItem,
  sellPersistedItems,
  unequipPersistedItem,
} from "./prisma-item-repository";
import { assertSafeIntegrationDatabaseEnvironment } from "./test-database-safety";

const databaseUrl = assertSafeIntegrationDatabaseEnvironment({
  DATABASE_URL: process.env.DATABASE_URL,
  TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
  OTHMAR_PRODUCTION_DATABASE_URL: process.env.OTHMAR_PRODUCTION_DATABASE_URL,
});

describe.sequential("PostgreSQL item persistence", () => {
  let userId: string;
  let characterId: string;
  let secondUserId: string;
  let secondCharacterId: string;
  let testTemplateIds: string[] = [];

  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    testTemplateIds = [
      `test-level-sword-${suffix}`,
      `test-twohand-sword-${suffix}`,
      `test-shield-${suffix}`,
      `test-history-sword-${suffix}`,
      `test-removed-sword-${suffix}`,
    ];
    const fixture = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: `primary-${suffix}@item-test.invalid`, passwordHash: "test", name: "Primary" },
      });
      const character = await tx.character.create({
        data: { userId: user.id, name: `Primary-${suffix}`, race: "VALKOR", level: 20, goldMinor: 10000 },
      });
      const secondUser = await tx.user.create({
        data: { email: `secondary-${suffix}@item-test.invalid`, passwordHash: "test", name: "Secondary" },
      });
      const secondCharacter = await tx.character.create({
        data: { userId: secondUser.id, name: `Secondary-${suffix}`, race: "MORVATH", level: 20, goldMinor: 10000 },
      });
      return { user, character, secondUser, secondCharacter };
    });
    userId = fixture.user.id;
    characterId = fixture.character.id;
    secondUserId = fixture.secondUser.id;
    secondCharacterId = fixture.secondCharacter.id;
    await prisma.itemTemplate.createMany({
      data: [
        {
          id: testTemplateIds[0],
          slug: testTemplateIds[0],
          name: "Test Level Sword",
          description: "Test-only required-level sword",
          category: "WEAPON",
          type: "Sword",
          behavior: "EQUIPMENT",
          equipmentSlot: "WEAPON",
          handType: "ONE_HANDED",
          stackable: false,
          maxStackSize: 1,
          requiredLevel: 99,
          baseStats: { physicalDamage: 12 },
          allowedAffixes: [],
          baseBuyPrice: 120,
          baseSellPrice: 60,
          active: true,
        },
        {
          id: testTemplateIds[1],
          slug: testTemplateIds[1],
          name: "Test Two-Handed Sword",
          description: "Test-only two-handed sword",
          category: "WEAPON",
          type: "Sword",
          behavior: "EQUIPMENT",
          equipmentSlot: "WEAPON",
          handType: "TWO_HANDED",
          stackable: false,
          maxStackSize: 1,
          requiredLevel: 1,
          baseStats: { physicalDamage: 14 },
          allowedAffixes: [],
          baseBuyPrice: 120,
          baseSellPrice: 60,
          active: true,
        },
        {
          id: testTemplateIds[2],
          slug: testTemplateIds[2],
          name: "Test Shield",
          description: "Test-only off-hand shield",
          category: "OFF_HAND",
          type: "Shield",
          behavior: "EQUIPMENT",
          equipmentSlot: "OFF_HAND",
          handType: "ONE_HANDED",
          stackable: false,
          maxStackSize: 1,
          requiredLevel: 1,
          baseStats: { armor: 5 },
          allowedAffixes: [],
          baseBuyPrice: 50,
          baseSellPrice: 25,
          active: true,
        },
        {
          id: testTemplateIds[3],
          slug: testTemplateIds[3],
          name: "Test History Sword",
          description: "Test-only history sword",
          category: "WEAPON",
          type: "Sword",
          behavior: "EQUIPMENT",
          equipmentSlot: "WEAPON",
          handType: "ONE_HANDED",
          stackable: false,
          maxStackSize: 1,
          requiredLevel: 1,
          baseStats: { physicalDamage: 10 },
          allowedAffixes: [],
          baseBuyPrice: 100,
          baseSellPrice: 50,
          active: true,
        },
        {
          id: testTemplateIds[4],
          slug: testTemplateIds[4],
          name: "Test Removed Sword",
          description: "Test-only replay sword",
          category: "WEAPON",
          type: "Sword",
          behavior: "EQUIPMENT",
          equipmentSlot: "WEAPON",
          handType: "ONE_HANDED",
          stackable: false,
          maxStackSize: 1,
          requiredLevel: 1,
          baseStats: { physicalDamage: 11 },
          allowedAffixes: [],
          baseBuyPrice: 110,
          baseSellPrice: 55,
          active: true,
        },
      ],
      skipDuplicates: true,
    });
  });

  afterAll(async () => {
    const characterIds = [characterId, secondCharacterId].filter(Boolean);
    const userIds = [userId, secondUserId].filter(Boolean);
    try {
      try {
        await prisma.shopTransaction.deleteMany({ where: { characterId: { in: characterIds } } });
      } finally {
        try {
          await prisma.characterEquipment.deleteMany({ where: { characterId: { in: characterIds } } });
        } finally {
          try {
            await prisma.inventoryEntry.deleteMany({
              where: { inventory: { characterId: { in: characterIds } } },
            });
          } finally {
            try {
              await prisma.itemInstance.deleteMany({
                where: {
                  OR: [
                    { ownerCharacterId: { in: characterIds } },
                    { templateId: { in: testTemplateIds } },
                  ],
                },
              });
            } finally {
              try {
                await prisma.inventory.deleteMany({ where: { characterId: { in: characterIds } } });
              } finally {
                await prisma.user.deleteMany({ where: { id: { in: userIds } } });
              }
            }
          }
        }
      }
    } finally {
      await prisma.itemTemplate.deleteMany({ where: { id: { in: testTemplateIds } } });
    }
  });

  beforeEach(async () => {
    await prisma.shopTransaction.deleteMany({
      where: { characterId: { in: [characterId, secondCharacterId].filter(Boolean) } },
    });
    await prisma.characterEquipment.deleteMany({
      where: { characterId: { in: [characterId, secondCharacterId].filter(Boolean) } },
    });
    await prisma.inventoryEntry.deleteMany({
      where: { inventory: { characterId: { in: [characterId, secondCharacterId].filter(Boolean) } } },
    });
    await prisma.itemInstance.deleteMany({
      where: { ownerCharacterId: { in: [characterId, secondCharacterId].filter(Boolean) } },
    });
    await prisma.inventory.upsert({
      where: { characterId },
      create: { characterId, capacity: 20 },
      update: { capacity: 20 },
    });
    await prisma.inventory.upsert({
      where: { characterId: secondCharacterId },
      create: { characterId: secondCharacterId, capacity: 20 },
      update: { capacity: 20 },
    });
    await prisma.character.update({
      where: { id: characterId },
      data: { goldMinor: 10000, level: 20, currentLocationSlug: "vesperfall" },
    });
    await prisma.character.update({
      where: { id: secondCharacterId },
      data: { goldMinor: 10000, level: 20, currentLocationSlug: "vesperfall" },
    });
  });

  it("persists generated instances through purchase, equip, restart and unequip", async () => {
    const key = `purchase-restart-${characterId}`;
    await purchasePersistedItem(characterId, "iron-sword", key);
    const first = await getPersistedInventory(characterId);
    const sword = first.entries.find((item) => item.templateId === "iron-sword");
    expect(sword).toBeTruthy();
    expect(sword?.baseStats).toBeDefined();
    const originalStats = sword?.baseStats;

    await equipPersistedItem(characterId, sword!.id, "WEAPON");
    const fresh = new PrismaClient({ datasourceUrl: databaseUrl });
    try {
      const equipped = await fresh.characterEquipment.findFirst({
        where: { characterId, slot: "WEAPON" },
        include: { item: true },
      });
      expect(equipped?.item.id).toBe(sword!.id);
      expect(equipped?.item.generatedBaseStats).toEqual(originalStats);
    } finally {
      await fresh.$disconnect();
    }

    await unequipPersistedItem(characterId, "WEAPON");
    const returned = await getPersistedInventory(characterId);
    expect(returned.equipment.WEAPON).toBeUndefined();
    expect(returned.entries.find((item) => item.id === sword!.id)).toBeTruthy();
  });

  it("makes repeated purchase and sale requests idempotent", async () => {
    const purchaseKey = `purchase-repeat-${characterId}`;
    await purchasePersistedItem(characterId, "health-potion", purchaseKey);
    await purchasePersistedItem(characterId, "health-potion", purchaseKey);
    await purchasePersistedItem(characterId, "health-potion", `purchase-second-${characterId}`);
    const inventory = await getPersistedInventory(characterId);
    const potion = inventory.entries.find((item) => item.templateId === "health-potion");
    expect(potion?.quantity).toBe(2);
    expect(await prisma.shopTransaction.count({ where: { operationKey: purchaseKey } })).toBe(1);

    const before = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    const saleKey = `sale-repeat-${characterId}`;
    await sellPersistedItem(characterId, potion!.id, saleKey);
    await sellPersistedItem(characterId, potion!.id, saleKey);
    const after = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    expect(after.goldMinor - before.goldMinor).toBe(8);
    expect(await prisma.shopTransaction.count({ where: { operationKey: saleKey } })).toBe(1);
  });

  it("rolls back insufficient currency, full inventory and invalid equipment operations", async () => {
    await prisma.character.update({ where: { id: characterId }, data: { goldMinor: 0 } });
    await expect(purchasePersistedItem(characterId, "iron-sword", `insufficient-${characterId}`))
      .rejects.toMatchObject({ code: "INSUFFICIENT_GOLD" });

    await prisma.character.update({ where: { id: characterId }, data: { goldMinor: 10000 } });
    await prisma.inventory.update({ where: { characterId }, data: { capacity: 1 } });
    await purchasePersistedItem(characterId, "health-potion", `full-empty-${characterId}`);
    await expect(purchasePersistedItem(characterId, "iron-sword", `full-${characterId}`))
      .rejects.toMatchObject({ code: "INVENTORY_FULL" });
    await prisma.inventory.update({ where: { characterId }, data: { capacity: 20 } });

    const inventory = await getPersistedInventory(characterId);
    const ownedSword = inventory.entries.find((item) => item.templateId === "iron-sword");
    if (ownedSword) {
      await expect(equipPersistedItem(secondCharacterId, ownedSword.id, "WEAPON"))
        .rejects.toBeInstanceOf(AppError);
    }

    await purchasePersistedItem(characterId, testTemplateIds[0], `level-test-${characterId}`);
    const sword = (await getPersistedInventory(characterId)).entries.find((item) => item.templateId === testTemplateIds[0]);
    if (sword) {
      await expect(equipPersistedItem(characterId, sword.id, "WEAPON"))
        .rejects.toMatchObject({ code: "LEVEL_REQUIRED" });
    }
  });

  it("prevents selling equipped or cross-character items and blocks concurrent double sale", async () => {
    await purchasePersistedItem(characterId, "iron-sword", `sale-source-${characterId}`);
    const inventory = await getPersistedInventory(characterId);
    const sword = inventory.entries.find((item) => item.templateId === "iron-sword");
    expect(sword).toBeTruthy();
    await equipPersistedItem(characterId, sword!.id, "WEAPON");
    await expect(sellPersistedItem(characterId, sword!.id, `sale-equipped-${characterId}`))
      .rejects.toMatchObject({ code: "ITEM_EQUIPPED" });

    await unequipPersistedItem(characterId, "WEAPON");
    const before = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    const results = await Promise.allSettled([
      sellPersistedItem(characterId, sword!.id, `concurrent-sale-a-${characterId}`),
      sellPersistedItem(characterId, sword!.id, `concurrent-sale-b-${characterId}`),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const after = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    expect(after.goldMinor - before.goldMinor).toBe(60);

    await expect(equipPersistedItem(secondCharacterId, sword!.id, "WEAPON"))
      .rejects.toBeInstanceOf(AppError);
  });

  it("enforces database cross-location and global-instance invariants", async () => {
    await purchasePersistedItem(characterId, "iron-sword", `invariant-${characterId}`);
    const inventory = await getPersistedInventory(characterId);
    const sword = inventory.entries.find((item) => item.templateId === "iron-sword");
    expect(sword).toBeTruthy();

    await equipPersistedItem(characterId, sword!.id, "WEAPON");
    await expect(prisma.inventoryEntry.create({
      data: {
        inventoryId: (await prisma.inventory.findUniqueOrThrow({ where: { characterId } })).id,
        itemInstanceId: sword!.id,
        quantity: 1,
        slotIndex: 19,
      },
    })).rejects.toBeTruthy();
    await unequipPersistedItem(characterId, "WEAPON");

    const secondInventory = await prisma.inventory.upsert({
      where: { characterId: secondCharacterId },
      create: { characterId: secondCharacterId, capacity: 20 },
      update: {},
    });
    await expect(prisma.inventoryEntry.create({
      data: {
        inventoryId: secondInventory.id,
        itemInstanceId: sword!.id,
        quantity: 1,
        slotIndex: 0,
      },
    })).rejects.toBeTruthy();
  });

  it("prevents repeated operation keys from crossing characters or operation types", async () => {
    const purchaseKey = `cross-character-${characterId}`;
    await purchasePersistedItem(characterId, "health-potion", purchaseKey);
    await expect(purchasePersistedItem(secondCharacterId, "health-potion", purchaseKey))
      .rejects.toMatchObject({ code: "OPERATION_CONFLICT" });

    const inventory = await getPersistedInventory(characterId);
    const potion = inventory.entries.find((item) => item.templateId === "health-potion");
    expect(potion).toBeTruthy();
    await expect(sellPersistedItem(characterId, potion!.id, purchaseKey))
      .rejects.toMatchObject({ code: "OPERATION_CONFLICT" });
  });

  it("replays purchase after template removal without another charge", async () => {
    const key = `deleted-template-purchase-${characterId}`;
    const removedTemplateId = testTemplateIds[4];
    await purchasePersistedItem(characterId, removedTemplateId, key);
    const inventory = await getPersistedInventory(characterId);
    const sword = inventory.entries.find((item) => item.templateId === removedTemplateId);
    expect(sword).toBeTruthy();
    await sellPersistedItem(characterId, sword!.id, `cleanup-sword-${characterId}`);
    await prisma.itemTemplate.delete({ where: { id: removedTemplateId } });
    const before = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    const replay = await purchasePersistedItem(characterId, removedTemplateId, key);
    const after = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    expect(replay.entries).toBeDefined();
    expect(after.goldMinor).toBe(before.goldMinor);
    expect(await prisma.shopTransaction.count({ where: { operationKey: key } })).toBe(1);
  });

  it("replays sale after the final item instance is removed without another credit", async () => {
    await purchasePersistedItem(characterId, "iron-sword", `sale-instance-purchase-${characterId}`);
    const inventory = await getPersistedInventory(characterId);
    const sword = inventory.entries.find((item) => item.templateId === "iron-sword");
    expect(sword).toBeTruthy();
    const key = `deleted-instance-sale-${characterId}`;
    const before = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    await sellPersistedItem(characterId, sword!.id, key);
    const afterSale = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    expect(afterSale.goldMinor - before.goldMinor).toBe(60);

    const replay = await sellPersistedItem(characterId, sword!.id, key);
    const afterReplay = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    expect(replay.entries).toBeDefined();
    expect(afterReplay.goldMinor).toBe(afterSale.goldMinor);
    expect(await prisma.shopTransaction.count({ where: { operationKey: key } })).toBe(1);
  });

  it("rejects same keys used with different purchase, sale or cross-character parameters", async () => {
    const purchaseKey = `different-purchase-${characterId}`;
    await purchasePersistedItem(characterId, "iron-sword", purchaseKey);
    await expect(purchasePersistedItem(characterId, "health-potion", purchaseKey))
      .rejects.toMatchObject({ code: "OPERATION_CONFLICT" });
    await expect(purchasePersistedItem(secondCharacterId, "iron-sword", purchaseKey))
      .rejects.toMatchObject({ code: "OPERATION_CONFLICT" });

    await purchasePersistedItem(characterId, "health-potion", `sale-key-source-${characterId}`);
    const potionInventory = await getPersistedInventory(characterId);
    const potion = potionInventory.entries.find((item) => item.templateId === "health-potion");
    await expect(sellPersistedItem(characterId, potion!.id, purchaseKey))
      .rejects.toMatchObject({ code: "OPERATION_CONFLICT" });

    await purchasePersistedItem(characterId, "iron-sword", `same-sale-source-a-${characterId}`);
    await purchasePersistedItem(characterId, "iron-sword", `same-sale-source-b-${characterId}`);
    const swordInventory = await getPersistedInventory(characterId);
    const swords = swordInventory.entries.filter((item) => item.templateId === "iron-sword");
    const saleKey = `different-sale-${characterId}`;
    expect(swords.length).toBeGreaterThanOrEqual(2);
    await sellPersistedItem(characterId, swords[0].id, saleKey);
    await expect(sellPersistedItem(characterId, swords[1].id, saleKey))
      .rejects.toMatchObject({ code: "OPERATION_CONFLICT" });
  });

  it("stacks only compatible generated properties and preserves stack separation", async () => {
    await purchasePersistedItem(characterId, "health-potion", `stack-a-${characterId}`);
    await purchasePersistedItem(characterId, "health-potion", `stack-b-${characterId}`);
    let inventory = await getPersistedInventory(characterId);
    let potions = inventory.entries.filter((item) => item.templateId === "health-potion");
    expect(potions).toHaveLength(1);
    expect(potions[0].quantity).toBe(2);

    await prisma.character.update({ where: { id: characterId }, data: { level: 10 } });
    await purchasePersistedItem(characterId, "health-potion", `stack-level-${characterId}`);
    inventory = await getPersistedInventory(characterId);
    potions = inventory.entries.filter((item) => item.templateId === "health-potion");
    expect(potions).toHaveLength(2);
  });

  it("preserves transaction history snapshots after item and template removal", async () => {
    const historyTemplateId = testTemplateIds[3];
    await purchasePersistedItem(characterId, historyTemplateId, `history-purchase-${characterId}`);
    const inventory = await getPersistedInventory(characterId);
    const sword = inventory.entries.find((item) => item.templateId === historyTemplateId);
    await sellPersistedItem(characterId, sword!.id, `history-sale-${characterId}`);
    await prisma.itemTemplate.delete({ where: { id: historyTemplateId } });

    const purchase = await prisma.shopTransaction.findUnique({
      where: { operationKey: `history-purchase-${characterId}` },
    });
    const sale = await prisma.shopTransaction.findUnique({
      where: { operationKey: `history-sale-${characterId}` },
    });
    expect(purchase?.templateSnapshot).toBeTruthy();
    expect(purchase?.itemSnapshot).toBeTruthy();
    expect(purchase?.itemTemplateId).toBeNull();
    expect(sale?.templateSnapshot).toBeTruthy();
    expect(sale?.itemSnapshot).toBeTruthy();
    expect(sale?.itemTemplateId).toBeNull();

  });

  it("protects capacity from inconsistent lower values and out-of-range slots", async () => {
    await purchasePersistedItem(characterId, "iron-sword", `capacity-sword-${characterId}`);
    await purchasePersistedItem(characterId, "health-potion", `capacity-potion-${characterId}`);
    await expect(prisma.inventory.update({
      where: { characterId },
      data: { capacity: 1 },
    })).rejects.toBeTruthy();

    const inventory = await prisma.inventory.findUniqueOrThrow({ where: { characterId } });
    const potion = await prisma.inventoryEntry.findFirst({
      where: { inventoryId: inventory.id },
    });
    expect(potion).toBeTruthy();
    await expect(prisma.inventoryEntry.update({
      where: { id: potion!.id },
      data: { slotIndex: inventory.capacity + 5 },
    })).rejects.toBeTruthy();
  });

  it("concurrently protects purchase, equip and unequip operations", async () => {
    const conflictKey = `concurrent-different-params-${characterId}`;
    const conflictBefore = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    const conflictResults = await Promise.allSettled([
      purchasePersistedItem(characterId, "iron-sword", conflictKey),
      purchasePersistedItem(characterId, "health-potion", conflictKey),
    ]);
    expect(conflictResults.filter((result) => result.status === "fulfilled").length).toBeLessThanOrEqual(1);
    expect(conflictResults.filter((result) => result.status === "rejected").length).toBeGreaterThanOrEqual(1);
    const conflictAfter = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    const currencyEffect = conflictBefore.goldMinor - conflictAfter.goldMinor;
    expect([0, 20, 120]).toContain(currencyEffect);
    expect(await prisma.shopTransaction.count({ where: { operationKey: conflictKey } })).toBeLessThanOrEqual(1);

    const purchaseBefore = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    const sameKey = `concurrent-purchase-${characterId}`;
    const purchaseResults = await Promise.allSettled([
      purchasePersistedItem(characterId, "iron-sword", sameKey),
      purchasePersistedItem(characterId, "iron-sword", sameKey),
    ]);
    expect(purchaseResults.filter((result) => result.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    const purchaseAfter = await prisma.character.findUniqueOrThrow({ where: { id: characterId } });
    expect(purchaseBefore.goldMinor - purchaseAfter.goldMinor).toBe(120);
    expect(await prisma.shopTransaction.count({ where: { operationKey: sameKey } })).toBe(1);

    const inventory = await getPersistedInventory(characterId);
    const sword = inventory.entries.find((item) => item.templateId === "iron-sword");
    expect(sword).toBeTruthy();

    const equipResults = await Promise.allSettled([
      equipPersistedItem(characterId, sword!.id, "WEAPON"),
      equipPersistedItem(characterId, sword!.id, "WEAPON"),
    ]);
    expect(equipResults.filter((result) => result.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    expect(await prisma.characterEquipment.count({
      where: { characterId, itemInstanceId: sword!.id, slot: "WEAPON" },
    })).toBe(1);

    const unequipResults = await Promise.allSettled([
      unequipPersistedItem(characterId, "WEAPON"),
      unequipPersistedItem(characterId, "WEAPON"),
    ]);
    expect(unequipResults.filter((result) => result.status === "fulfilled").length).toBe(1);
    expect(await prisma.characterEquipment.count({
      where: { characterId, slot: "WEAPON" },
    })).toBe(0);
  });

  it("enforces two-handed equipment conflicts and unequip capacity rollback", async () => {
    const twoHandTemplateId = testTemplateIds[1];
    const shieldTemplateId = testTemplateIds[2];
    await purchasePersistedItem(characterId, twoHandTemplateId, `twohand-sword-${characterId}`);
    await purchasePersistedItem(characterId, shieldTemplateId, `offhand-${characterId}`);
    const inventory = await getPersistedInventory(characterId);
    const sword = inventory.entries.find((item) => item.templateId === twoHandTemplateId);
    const shield = inventory.entries.find((item) => item.name === "Test Shield");
    expect(sword).toBeTruthy();
    expect(shield).toBeTruthy();

    await equipPersistedItem(characterId, shield!.id, "OFF_HAND");
    await equipPersistedItem(characterId, sword!.id, "WEAPON");
    const afterTwoHanded = await getPersistedInventory(characterId);
    expect(afterTwoHanded.equipment.WEAPON?.id).toBe(sword!.id);
    expect(afterTwoHanded.equipment.OFF_HAND).toBeUndefined();
    expect(afterTwoHanded.entries.find((item) => item.id === shield!.id)).toBeTruthy();
    await expect(equipPersistedItem(characterId, shield!.id, "OFF_HAND"))
      .rejects.toMatchObject({ code: "TWO_HANDED_CONFLICT" });

    await unequipPersistedItem(characterId, "WEAPON");
    await purchasePersistedItem(characterId, "health-potion", `fill-before-unequip-${characterId}`);
    await equipPersistedItem(characterId, shield!.id, "OFF_HAND");
    for (let index = 0; index < 18; index += 1) {
      await purchasePersistedItem(characterId, "iron-sword", `fill-sword-${characterId}-${index}`);
    }
    await expect(unequipPersistedItem(characterId, "OFF_HAND"))
      .rejects.toMatchObject({ code: "INVENTORY_FULL" });
  });

  it("allows exactly one concurrent bulk sale replay and rejects conflicting bulk parameters", async () => {
    await purchasePersistedItem(characterId, "health-potion", `bulk-replay-potion-${characterId}`);
    await purchasePersistedItem(characterId, "iron-sword", `bulk-replay-sword-${characterId}`);
    const inventory = await getPersistedInventory(characterId);
    const potion = inventory.entries.find((item) => item.templateId === "health-potion");
    const sword = inventory.entries.find((item) => item.templateId === "iron-sword");
    expect(potion).toBeTruthy();
    expect(sword).toBeTruthy();
    const key = `bulk-replay-${characterId}`;
    const before = (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).goldMinor;
    const attempts = await Promise.allSettled([
      sellPersistedItems(characterId, [potion!.id, sword!.id], key),
      sellPersistedItems(characterId, [potion!.id, sword!.id], key),
    ]);
    expect(attempts.filter((attempt) => attempt.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    expect(await prisma.shopTransaction.count({ where: { operationKey: key } })).toBe(1);
    const after = (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).goldMinor;
    expect(after - before).toBe(68);

    await purchasePersistedItem(characterId, "health-potion", `bulk-conflict-potion-${characterId}`);
    const refreshed = await getPersistedInventory(characterId);
    const secondPotion = refreshed.entries.find((item) => item.templateId === "health-potion");
    await expect(sellPersistedItems(characterId, [secondPotion!.id], key))
      .rejects.toMatchObject({ code: "OPERATION_CONFLICT" });
  });

  it("allows single and bulk sales only at active locations with configured merchants", async () => {
    await purchasePersistedItem(characterId, "health-potion", `sale-location-potion-${characterId}`);
    await purchasePersistedItem(characterId, "iron-sword", `sale-location-sword-${characterId}`);
    const inventoryBefore = await getPersistedInventory(characterId);
    const potion = inventoryBefore.entries.find((item) => item.templateId === "health-potion");
    const sword = inventoryBefore.entries.find((item) => item.templateId === "iron-sword");
    expect(potion).toBeTruthy();
    expect(sword).toBeTruthy();

    const citySlug = "vesperfall";
    await prisma.merchant.create({
      data: {
        id: `test-sale-merchant-${characterId}`,
        slug: `test-sale-merchant-${characterId}`,
        name: "Test Merchant",
        description: "Test-only merchant.",
        category: "BLACKSMITH",
        locationId: citySlug,
        itemPool: ["iron-sword", "iron-helm"],
        rarityWeights: {},
        rarityCaps: {},
        isActive: true,
      },
    }).catch(() => prisma.merchant.update({
      where: { slug: `test-sale-merchant-${characterId}` },
      data: {
        locationId: citySlug,
        itemPool: ["iron-sword", "iron-helm"],
        isActive: true,
      },
    }));
    await prisma.character.update({
      where: { id: characterId },
      data: { currentLocationSlug: citySlug },
    });

    const goldAtMerchant = (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).goldMinor;
    await sellPersistedItem(characterId, potion!.id, `sale-valid-single-${characterId}`);
    await expect(sellPersistedItems(characterId, [sword!.id], `sale-valid-bulk-${characterId}`))
      .resolves.toBeDefined();
    const goldAfterMerchant = (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).goldMinor;
    expect(goldAfterMerchant).toBeGreaterThan(goldAtMerchant);

    await purchasePersistedItem(characterId, "health-potion", `sale-wilderness-potion-${characterId}`);
    await purchasePersistedItem(characterId, "iron-sword", `sale-wilderness-sword-${characterId}`);
    const inventoryForBlockedSales = await getPersistedInventory(characterId);
    const blockedPotion = inventoryForBlockedSales.entries.find((item) => item.templateId === "health-potion");
    const blockedSword = inventoryForBlockedSales.entries.find((item) => item.templateId === "iron-sword");

    const hostileSlug = "cinderwall";
    await prisma.character.update({
      where: { id: characterId },
      data: { currentLocationSlug: hostileSlug },
    });
    const hostileGold = (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).goldMinor;
    await expect(sellPersistedItem(characterId, blockedPotion!.id, `sale-hostile-single-${characterId}`))
      .rejects.toMatchObject({ code: "MERCHANT_NOT_AVAILABLE" });
    await expect(sellPersistedItems(characterId, [blockedSword!.id], `sale-hostile-bulk-${characterId}`))
      .rejects.toMatchObject({ code: "MERCHANT_NOT_AVAILABLE" });
    expect((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).goldMinor).toBe(hostileGold);

    const safeSlug = "mirewatch";
    await prisma.merchant.updateMany({
      where: { location: { slug: safeSlug } },
      data: { isActive: false },
    });
    await prisma.character.update({
      where: { id: characterId },
      data: { currentLocationSlug: safeSlug },
    });
    await expect(sellPersistedItem(characterId, blockedPotion!.id, `sale-safe-single-${characterId}`))
      .rejects.toMatchObject({ code: "MERCHANT_NOT_AVAILABLE" });
  });
});
