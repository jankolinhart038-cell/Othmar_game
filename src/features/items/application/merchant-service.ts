import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getSession } from "@/infrastructure/auth/session";
import { getCharacter } from "@/features/characters/application/character-service";
import { prisma } from "@/infrastructure/database/client";
import { AppError } from "@/shared/errors/app-error";
import { generateDropLevel } from "../domain/drop-level";
import { generateItemInstance } from "../domain/generator";
import { createSeededRandom, secureSeed } from "../domain/rng";
import { toItemTemplate } from "../infrastructure/prisma-item-mapping";
import { MERCHANT_OFFER_COUNT, rotationCycleKey, rotationCycleStart } from "../domain/merchant-config";
import type { ItemRarity } from "../domain/types";
import { recordQuestEvent } from "@/features/activities/application/quest-service";
import { spendAshSeals } from "@/features/currency/application/ash-seal-service";

type MerchantRow = {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: "BLACKSMITH" | "ALCHEMIST" | "SPECIAL";
  itemPool: unknown;
  rarityWeights: unknown;
  rarityCaps: unknown;
  location: { slug: string; lootMinLevel: number; lootMaxLevel: number };
};
type StockRow = { offers: unknown };
type StateRow = { rerollCount: number; rarityCapState: unknown };

function merchantDb(database: Prisma.TransactionClient | typeof prisma) {
  return (database as unknown as {
    merchant: {
      findMany(args: unknown): Promise<MerchantRow[]>;
      findFirst(args: unknown): Promise<MerchantRow | null>;
    };
  }).merchant;
}
function stockDb(database: Prisma.TransactionClient | typeof prisma) {
  return (database as unknown as {
    merchantStock: {
      findUnique(args: unknown): Promise<StockRow | null>;
      create(args: unknown): Promise<StockRow>;
      update(args: unknown): Promise<StockRow>;
    };
  }).merchantStock;
}
function stateDb(database: Prisma.TransactionClient | typeof prisma) {
  return (database as unknown as {
    merchantRerollState: {
      findUnique(args: unknown): Promise<StateRow | null>;
      upsert(args: unknown): Promise<StateRow>;
    };
  }).merchantRerollState;
}

const offerSchema = z.object({
  id: z.string(),
  slot: z.number().int().min(0).max(7),
  cycleKey: z.number().int(),
  templateId: z.string(),
  rarity: z.enum(["COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY"]),
  itemLevel: z.number().int().positive(),
  seed: z.string(),
  buyPrice: z.number().int().nonnegative(),
});
const offersSchema = z.array(offerSchema).length(MERCHANT_OFFER_COUNT);

async function requireCharacter() {
  const session = await getSession();
  if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  const character = await getCharacter();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  return character;
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function selectRarity(
  weights: Record<string, number>,
  caps: Record<string, number>,
  used: Record<string, number>,
  random: () => number,
): ItemRarity {
  const eligible = Object.entries(weights).filter(([rarity]) =>
    rarity !== "EPIC" && rarity !== "LEGENDARY"
      ? true
      : (used[rarity] ?? 0) < (caps[rarity] ?? 0),
  );
  const total = eligible.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  for (const [rarity, weight] of eligible) {
    roll -= weight;
    if (roll <= 0) return rarity as ItemRarity;
  }
  return eligible.at(-1)?.[0] as ItemRarity ?? "COMMON";
}

async function generateOffer(
  tx: Prisma.TransactionClient,
  merchant: { id: string; category: "BLACKSMITH" | "ALCHEMIST" | "SPECIAL"; itemPool: unknown; rarityWeights: unknown; rarityCaps: unknown },
  location: { lootMinLevel: number; lootMaxLevel: number },
  characterLevel: number,
  slot: number,
  cycleKey: number,
  capState: { epicUsed: number; legendaryUsed: number },
  random: () => number,
) {
  const pool = z.array(z.string()).safeParse(merchant.itemPool);
  if (!pool.success || pool.data.length === 0) {
    throw new AppError("Merchant item pool is invalid.", "INVALID_MERCHANT_CONFIGURATION", 500);
  }
  const templates = await tx.itemTemplate.findMany({
    where: {
      active: true,
      OR: [{ id: { in: pool.data } }, { slug: { in: pool.data } }],
    },
  });
  const eligible = templates.filter((template) =>
    merchant.category === "ALCHEMIST"
      ? template.category === "CONSUMABLE"
      : merchant.category === "SPECIAL"
        ? template.category === "SPECIAL"
        : template.category === "WEAPON" || template.category === "OFF_HAND" || template.category === "ARMOR",
  );
  if (eligible.length === 0) throw new AppError("Merchant has no eligible items.", "INVALID_MERCHANT_CONFIGURATION", 500);
  const templateRow = eligible[Math.floor(random() * eligible.length)];
  const template = toItemTemplate(templateRow);
  const itemLevel = generateDropLevel(characterLevel, location.lootMinLevel, location.lootMaxLevel, random);
  const weights = merchant.rarityWeights as Record<string, number>;
  const caps = merchant.rarityCaps as Record<string, number>;
  const rarity = merchant.category === "ALCHEMIST"
    ? "COMMON"
    : selectRarity(weights, caps, {
        EPIC: capState.epicUsed,
        LEGENDARY: capState.legendaryUsed,
      }, random);
  const seed = secureSeed();
  generateItemInstance({ template, rarity, itemLevel, seed });
  if (rarity === "EPIC") capState.epicUsed += 1;
  if (rarity === "LEGENDARY") capState.legendaryUsed += 1;
  return {
    id: `${merchant.id}-${cycleKey}-${slot}-${seed}`,
    slot,
    cycleKey,
    templateId: template.id,
    rarity,
    itemLevel,
    seed,
    buyPrice: template.baseBuyPrice,
  };
}

async function generateOffers(
  tx: Prisma.TransactionClient,
  merchant: { id: string; category: "BLACKSMITH" | "ALCHEMIST" | "SPECIAL"; itemPool: unknown; rarityWeights: unknown; rarityCaps: unknown },
  location: { lootMinLevel: number; lootMaxLevel: number },
  characterLevel: number,
  cycleKey: number,
  capState: { epicUsed: number; legendaryUsed: number },
) {
  const random = createSeededRandom(secureSeed());
  const offers = [];
  for (let slot = 0; slot < MERCHANT_OFFER_COUNT; slot += 1) {
    offers.push(await generateOffer(tx, merchant, location, characterLevel, slot, cycleKey, capState, random));
  }
  return offers;
}

async function ensureStock(
  tx: Prisma.TransactionClient,
  characterId: string,
  merchant: { id: string; category: "BLACKSMITH" | "ALCHEMIST" | "SPECIAL"; itemPool: unknown; rarityWeights: unknown; rarityCaps: unknown },
  location: { lootMinLevel: number; lootMaxLevel: number },
  characterLevel: number,
  cycleKey: number,
) {
  const existing = await stockDb(tx).findUnique({
    where: { characterId_merchantId_cycleKey: { characterId, merchantId: merchant.id, cycleKey } },
  });
  if (existing) return existing;
  let state = await stateDb(tx).findUnique({
    where: { characterId_merchantId_cycleKey: { characterId, merchantId: merchant.id, cycleKey } },
  });
  const capState = {
    epicUsed: (state?.rarityCapState as { epicUsed?: number } | null)?.epicUsed ?? 0,
    legendaryUsed: (state?.rarityCapState as { legendaryUsed?: number } | null)?.legendaryUsed ?? 0,
  };
  const offers = await generateOffers(tx, merchant, location, characterLevel, cycleKey, capState);
  const stock = await stockDb(tx).create({
    data: { characterId, merchantId: merchant.id, cycleKey, offers: asJson(offers) },
  });
  state = await stateDb(tx).upsert({
    where: { characterId_merchantId_cycleKey: { characterId, merchantId: merchant.id, cycleKey } },
    create: { characterId, merchantId: merchant.id, cycleKey, rarityCapState: asJson(capState) },
    update: { rarityCapState: asJson(capState) },
  });
  return stock;
}

async function currentCharacterLocation(characterId: string) {
  const character = await prisma.character.findUnique({
    where: { id: characterId },
    select: { level: true, currentLocationSlug: true, ashSeals: true },
  });
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  return character;
}

export async function getMerchants() {
  const character = await requireCharacter();
  const current = await currentCharacterLocation(character.id);
  const merchants = await merchantDb(prisma).findMany({
    where: { isActive: true, location: { slug: current.currentLocationSlug, isActive: true } },
    include: { location: true },
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });
  const cycleKey = rotationCycleKey();
  const result = [];
  for (const merchant of merchants) {
    const stock = await prisma.$transaction((tx) =>
      ensureStock(tx, character.id, merchant, merchant.location, current.level, cycleKey),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    const state = await stateDb(prisma).findUnique({
      where: { characterId_merchantId_cycleKey: { characterId: character.id, merchantId: merchant.id, cycleKey } },
    });
    result.push({
      id: merchant.id,
      slug: merchant.slug,
      name: merchant.name,
      description: merchant.description,
      category: merchant.category,
      offers: offersSchema.parse(stock.offers),
      rerollCount: state?.rerollCount ?? 0,
      rerollCost: (state?.rerollCount ?? 0) + 1,
      ashSeals: current.ashSeals.toString(),
      cycleEnd: rotationCycleStart(cycleKey + 1).toISOString(),
    });
  }
  return result;
}

export async function purchaseMerchantOffer(input: unknown) {
  const data = z.object({
    merchantId: z.string(),
    offerId: z.string(),
    operationId: z.string().min(1).max(128),
  }).parse(input);
  const character = await requireCharacter();
  try {
    return await prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "Character" WHERE "id" = ${character.id} FOR UPDATE
    `);
    const existing = await tx.shopTransaction.findUnique({ where: { operationKey: data.operationId } });
    if (existing) {
      if (existing.characterId !== character.id || existing.type !== "PURCHASE") {
        throw new AppError("Operation key conflicts with an existing operation.", "OPERATION_CONFLICT", 409);
      }
      const parameters = existing.parametersSnapshot as { merchantId?: string; offerId?: string; cycleKey?: number } | null;
      if (
        parameters?.merchantId !== data.merchantId
        || parameters?.offerId !== data.offerId
      ) {
        throw new AppError("Operation key was used with different parameters.", "OPERATION_CONFLICT", 409);
      }
      return buildInventory(tx, character.id);
    }
    const current = await currentCharacterLocation(character.id);
    const merchant = await merchantDb(tx).findFirst({
      where: { id: data.merchantId, isActive: true, location: { slug: current.currentLocationSlug, isActive: true } },
      include: { location: true },
    });
    if (!merchant) throw new AppError("Merchant not found at current location.", "MERCHANT_NOT_FOUND", 404);
    const cycleKey = rotationCycleKey();
    const stock = await ensureStock(tx, character.id, merchant, merchant.location, current.level, cycleKey);
    const offers = offersSchema.parse(stock.offers);
    const offer = offers.find((item) => item.id === data.offerId);
    if (!offer || offer.cycleKey !== cycleKey) throw new AppError("This merchant offer has expired.", "MERCHANT_OFFER_EXPIRED", 409);
    const templateRow = await tx.itemTemplate.findFirst({
      where: { active: true, OR: [{ id: offer.templateId }, { slug: offer.templateId }] },
    });
    if (!templateRow) throw new AppError("Offer item is unavailable.", "ITEM_UNAVAILABLE", 404);
    const template = toItemTemplate(templateRow);
    const currentCharacter = await tx.character.findUnique({ where: { id: character.id }, select: { goldMinor: true } });
    if (!currentCharacter || currentCharacter.goldMinor < offer.buyPrice) {
      throw new AppError("Insufficient gold.", "INSUFFICIENT_GOLD", 402);
    }
    const inventory = await tx.inventory.upsert({
      where: { characterId: character.id },
      create: { characterId: character.id, capacity: 10 },
      update: {},
      include: { entries: { include: { item: true } } },
    });
    let instanceId: string | null = null;
    if (template.stackable) {
      const stack = inventory.entries.find((entry) =>
        entry.item.templateId === template.id && entry.quantity < template.maxStackSize,
      );
      if (stack) {
        await tx.inventoryEntry.update({ where: { id: stack.id }, data: { quantity: stack.quantity + 1 } });
        instanceId = stack.itemInstanceId;
      }
    }
    if (!instanceId) {
      if (inventory.entries.length >= inventory.capacity) throw new AppError("Inventory capacity exceeded.", "INVENTORY_FULL", 409);
      const generated = generateItemInstance({ template, rarity: offer.rarity, itemLevel: offer.itemLevel, seed: offer.seed });
      const created = await tx.itemInstance.create({
        data: {
          id: generated.id,
          templateId: generated.templateId,
          rarity: generated.rarity,
          itemLevel: generated.itemLevel,
          generatedBaseStats: generated.generatedBaseStats,
          generatedAffixes: generated.generatedAffixes,
          generationSeed: generated.generationSeed,
          generationMetadata: generated.generationMetadata,
          ownerCharacterId: character.id,
        },
      });
      const occupied = new Set(inventory.entries.map((entry) => entry.slotIndex));
      let slot = 0;
      while (occupied.has(slot)) slot += 1;
      await tx.inventoryEntry.create({
        data: { inventoryId: inventory.id, itemInstanceId: created.id, quantity: 1, slotIndex: slot },
      });
      instanceId = created.id;
    }
    await tx.character.update({
      where: { id: character.id },
      data: { goldMinor: currentCharacter.goldMinor - offer.buyPrice },
    });
    const state = await stateDb(tx).findUnique({
      where: { characterId_merchantId_cycleKey: { characterId: character.id, merchantId: merchant.id, cycleKey } },
    });
    const capState = {
      epicUsed: (state?.rarityCapState as { epicUsed?: number } | null)?.epicUsed ?? 0,
      legendaryUsed: (state?.rarityCapState as { legendaryUsed?: number } | null)?.legendaryUsed ?? 0,
    };
    const replacement = await generateOffer(tx, merchant, merchant.location, current.level, offer.slot, cycleKey, capState, createSeededRandom(secureSeed()));
    const nextOffers = offers.map((item) => item.id === offer.id ? replacement : item);
    await stockDb(tx).update({
      where: { characterId_merchantId_cycleKey: { characterId: character.id, merchantId: merchant.id, cycleKey } },
      data: { offers: asJson(nextOffers) },
    });
    await stateDb(tx).upsert({
      where: { characterId_merchantId_cycleKey: { characterId: character.id, merchantId: merchant.id, cycleKey } },
      create: { characterId: character.id, merchantId: merchant.id, cycleKey, rarityCapState: asJson(capState) },
      update: { rarityCapState: asJson(capState) },
    });
    await tx.shopTransaction.create({
      data: {
        characterId: character.id,
        type: "PURCHASE",
        operationKey: data.operationId,
        itemTemplateId: template.id,
        itemInstanceId: instanceId,
        quantity: 1,
        amount: offer.buyPrice,
        currencyBefore: currentCharacter.goldMinor,
        currencyAfter: currentCharacter.goldMinor - offer.buyPrice,
        templateSnapshot: { id: template.id, slug: template.slug, name: template.name, category: template.category },
        parametersSnapshot: { merchantId: merchant.id, offerId: offer.id, cycleKey },
      },
    });
    await recordQuestEvent(tx, {
      characterId: character.id,
      sourceKey: `merchant-purchase:${data.operationId}`,
      eventType: "item.acquired",
      targetId: template.id,
    });
    return buildInventory(tx, character.id);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError
      && (error.code === "P2034" || error.code === "P2010" || error.code === "P2002")) {
      const replay = await prisma.$transaction(async (tx) => {
        const existing = await tx.shopTransaction.findUnique({ where: { operationKey: data.operationId } });
        if (!existing) return null;
        if (existing.characterId !== character.id || existing.type !== "PURCHASE") {
          throw new AppError("Operation key conflicts with an existing operation.", "OPERATION_CONFLICT", 409);
        }
        const parameters = existing.parametersSnapshot as { merchantId?: string; offerId?: string } | null;
        if (parameters?.merchantId !== data.merchantId || parameters?.offerId !== data.offerId) {
          throw new AppError("Operation key was used with different parameters.", "OPERATION_CONFLICT", 409);
        }
        return buildInventory(tx, character.id);
      });
      if (replay) return replay;
      throw new AppError("The merchant purchase conflicted with another request. Retry safely.", "CONFLICT", 409);
    }
    throw error;
  }
}

async function buildInventory(tx: Prisma.TransactionClient, characterId: string) {
  const inventory = await tx.inventory.findUnique({
    where: { characterId },
    include: { entries: { include: { item: { include: { template: true } } } } },
  });
  return { capacity: inventory?.capacity ?? 10, entries: inventory?.entries ?? [] };
}

export async function rerollMerchantStock(input: unknown) {
  const data = z.object({ merchantId: z.string(), operationId: z.string().min(1).max(128) }).parse(input);
  const character = await requireCharacter();
  try {
    return await prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "Character" WHERE "id" = ${character.id} FOR UPDATE
    `);
    const existing = await tx.shopTransaction.findUnique({ where: { operationKey: data.operationId } });
    if (existing) {
      if (existing.characterId !== character.id || existing.type !== "REROLL") {
        throw new AppError("Operation key conflicts with an existing operation.", "OPERATION_CONFLICT", 409);
      }
      const parameters = existing.parametersSnapshot as { merchantId?: string; cycleKey?: number } | null;
      if (parameters?.merchantId !== data.merchantId) {
        throw new AppError("Operation key was used with different parameters.", "OPERATION_CONFLICT", 409);
      }
      const snapshot = existing.templateSnapshot as { offers?: unknown; rerollCount?: number } | null;
      return {
        offers: snapshot?.offers ? offersSchema.parse(snapshot.offers) : [],
        rerollCount: snapshot?.rerollCount ?? 0,
        rerollCost: (snapshot?.rerollCount ?? 0) + 1,
      };
    }
    const current = await currentCharacterLocation(character.id);
    const merchant = await merchantDb(tx).findFirst({
      where: { id: data.merchantId, isActive: true, location: { slug: current.currentLocationSlug, isActive: true } },
      include: { location: true },
    });
    if (!merchant) throw new AppError("Merchant not found at current location.", "MERCHANT_NOT_FOUND", 404);
    const cycleKey = rotationCycleKey();
    await ensureStock(tx, character.id, merchant, merchant.location, current.level, cycleKey);
    const state = await stateDb(tx).findUnique({
      where: { characterId_merchantId_cycleKey: { characterId: character.id, merchantId: merchant.id, cycleKey } },
    });
    const cost = (state?.rerollCount ?? 0) + 1;
    const currency = await spendAshSeals(
      tx,
      character.id,
      BigInt(cost),
      "MERCHANT_REROLL",
      `merchant-reroll:${data.operationId}`,
      merchant.id,
      { cycleKey },
    );
    if (currency.replayed) {
      const snapshot = await tx.shopTransaction.findUnique({ where: { operationKey: data.operationId } });
      if (snapshot) {
        const rerollSnapshot = snapshot.templateSnapshot as { offers?: unknown; rerollCount?: number } | null;
        return {
          offers: rerollSnapshot?.offers ? offersSchema.parse(rerollSnapshot.offers) : [],
          rerollCount: rerollSnapshot?.rerollCount ?? 0,
          rerollCost: (rerollSnapshot?.rerollCount ?? 0) + 1,
        };
      }
    }
    const capState = {
      epicUsed: (state?.rarityCapState as { epicUsed?: number } | null)?.epicUsed ?? 0,
      legendaryUsed: (state?.rarityCapState as { legendaryUsed?: number } | null)?.legendaryUsed ?? 0,
    };
    const offers = await generateOffers(tx, merchant, merchant.location, current.level, cycleKey, capState);
    await stockDb(tx).update({
      where: { characterId_merchantId_cycleKey: { characterId: character.id, merchantId: merchant.id, cycleKey } },
      data: { offers: asJson(offers) },
    });
    await stateDb(tx).upsert({
      where: { characterId_merchantId_cycleKey: { characterId: character.id, merchantId: merchant.id, cycleKey } },
      create: { characterId: character.id, merchantId: merchant.id, cycleKey, rerollCount: 1, rarityCapState: asJson(capState) },
      update: { rerollCount: { increment: 1 }, rarityCapState: asJson(capState) },
    });
    await tx.shopTransaction.create({
      data: {
        characterId: character.id,
        type: "REROLL" as never,
        operationKey: data.operationId,
        quantity: 8,
        amount: cost,
        templateSnapshot: {
          type: "MERCHANT_REROLL",
          merchantId: merchant.id,
          cycleKey,
          offers,
          rerollCount: (state?.rerollCount ?? 0) + 1,
        },
        parametersSnapshot: { merchantId: merchant.id, cycleKey },
      },
    });
    return { offers, rerollCount: (state?.rerollCount ?? 0) + 1, rerollCost: (state?.rerollCount ?? 0) + 2 };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError
      && (error.code === "P2034" || error.code === "P2010" || error.code === "P2002")) {
      const replay = await prisma.$transaction(async (tx) => {
        const existing = await tx.shopTransaction.findUnique({ where: { operationKey: data.operationId } });
        if (!existing) return null;
        if (existing.characterId !== character.id || existing.type !== "REROLL") {
          throw new AppError("Operation key conflicts with an existing operation.", "OPERATION_CONFLICT", 409);
        }
        const parameters = existing.parametersSnapshot as { merchantId?: string } | null;
        if (parameters?.merchantId !== data.merchantId) {
          throw new AppError("Operation key was used with different parameters.", "OPERATION_CONFLICT", 409);
        }
        const snapshot = existing.templateSnapshot as { offers?: unknown; rerollCount?: number } | null;
        return {
          offers: snapshot?.offers ? offersSchema.parse(snapshot.offers) : [],
          rerollCount: snapshot?.rerollCount ?? 0,
          rerollCost: (snapshot?.rerollCount ?? 0) + 1,
        };
      });
      if (replay) return replay;
      throw new AppError("The merchant reroll conflicted with another request. Retry safely.", "CONFLICT", 409);
    }
    throw error;
  }
}
