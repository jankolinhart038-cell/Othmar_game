import { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/database/client";
import { getSession } from "@/infrastructure/auth/session";
import { AppError } from "@/shared/errors/app-error";
import type { CharacterDto, CreateCharacterInput, AllocateAttributeInput } from "../contracts/character";
import { attributeAllocationSchema, createCharacterSchema } from "./character-validation";
import { calculateDerivedStats } from "../domain/derived-stats";
import { grantXp, xpRequiredForLevel } from "../domain/progression";
import { validateAllocation } from "../domain/allocation";
import { initialAttributes } from "../domain/attributes";
import { createDemoCharacter, getDemoCharacter, setDemoCharacter } from "../infrastructure/demo-character-store";
import { usesDemoPersistence } from "@/infrastructure/database/persistence-mode";
import { readCharacterAppearance } from "../domain/appearance";

function usesDemoCharacters() {
  return usesDemoPersistence();
}

function toDto(character: {
  id: string;
  name: string;
  race: "VALKOR" | "MORVATH";
  appearance: unknown;
  level: number;
  xp: number;
  strength: number;
  agility: number;
  intelligence: number;
  endurance: number;
  luck: number;
  unspentAttributePoints: number;
  goldMinor: number;
  ashSeals: bigint | number | string;
  currentHp?: number;
  currentLocationSlug: string;
}): CharacterDto {
  const attributes = {
    strength: character.strength,
    agility: character.agility,
    intelligence: character.intelligence,
    endurance: character.endurance,
    luck: character.luck,
  };
  const xpForNextLevel = character.level >= 100 ? null : xpRequiredForLevel(character.level);
  return {
    id: character.id,
    name: character.name,
    race: character.race,
    appearance: readCharacterAppearance(character.appearance, character.race),
    level: character.level,
    xp: character.xp,
    xpForNextLevel,
    xpProgressPercent: xpForNextLevel ? Math.min(100, (character.xp / xpForNextLevel) * 100) : 100,
    ...attributes,
    unspentAttributePoints: character.unspentAttributePoints,
    goldMinor: character.goldMinor,
    ashSeals: character.ashSeals.toString(),
    currentHp: (character as unknown as { currentHp?: number }).currentHp ?? 180,
    currentLocationSlug: character.currentLocationSlug,
    derivedStats: calculateDerivedStats(attributes),
  };
}

async function requireUserId() {
  const session = await getSession();
  if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  return session.sub;
}

export async function getCharacter() {
  const userId = await requireUserId();
  if (usesDemoCharacters()) return getDemoCharacter(userId);

  const character = await prisma.character.findUnique({ where: { userId } });
  return character ? toDto(character) : null;
}

export async function createCharacter(input: CreateCharacterInput) {
  const userId = await requireUserId();
  const data = createCharacterSchema.parse(input);

  if (usesDemoCharacters()) {
    const result = createDemoCharacter(userId, data.name, data.race, data.appearance);
    if (!result.ok && result.reason === "ONE_CHARACTER_ALLOWED") {
      throw new AppError("This account already has an active character.", "CHARACTER_EXISTS", 409);
    }
    if (!result.ok) throw new AppError("That character name is already taken.", "NAME_TAKEN", 409);
    return result.character;
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const character = await tx.character.create({
        data: ({
          userId,
          name: data.name,
          race: data.race,
          appearance: data.appearance,
          level: 1,
          xp: 0,
          ...initialAttributes(),
          unspentAttributePoints: 0,
          goldMinor: 0,
          ashSeals: BigInt(0),
          currentHp: 180,
        } as never),
      });
      await tx.characterEvent.create({
        data: { characterId: character.id, type: "CHARACTER_CREATED", payload: { race: data.race } },
      });
      const vesperfall = await tx.location.findUnique({ where: { slug: "vesperfall" }, select: { id: true } });
      if (vesperfall) {
        await tx.characterLocationUnlock.create({
          data: { characterId: character.id, locationId: vesperfall.id },
        });
      }
      return character;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return toDto(created);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      throw new AppError("That name is taken or this account already has a character.", "CHARACTER_CONFLICT", 409);
    }
    throw error;
  }
}

export async function allocateAttributePoints(input: AllocateAttributeInput) {
  const userId = await requireUserId();
  const data = attributeAllocationSchema.parse(input);

  if (usesDemoCharacters()) {
    const current = getDemoCharacter(userId);
    if (!current) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
    const result = validateAllocation(current, data.attribute, data.points);
    const updated = toDto({
      ...current,
      [data.attribute]: result[data.attribute],
      unspentAttributePoints: result.unspentAttributePoints,
    });
    setDemoCharacter(userId, updated);
    return updated;
  }

  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id" FROM "Character" WHERE "userId" = ${userId} FOR UPDATE
    `);
    if (rows.length === 0) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
    const current = await tx.character.findUnique({ where: { id: rows[0].id } });
    if (!current) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
    let result;
    try {
      result = validateAllocation(current, data.attribute, data.points);
    } catch (error) {
      if (error instanceof RangeError) {
        throw new AppError(error.message, "INVALID_ALLOCATION", 400);
      }
      throw error;
    }
    const allocated = await tx.character.updateMany({
      where: {
        id: current.id,
        unspentAttributePoints: current.unspentAttributePoints,
        [data.attribute]: current[data.attribute],
      },
      data: {
        [data.attribute]: result[data.attribute],
        unspentAttributePoints: result.unspentAttributePoints,
      },
    });
    if (allocated.count !== 1) {
      throw new AppError("Character attribute state changed during allocation. Retry safely.", "ALLOCATION_CONFLICT", 409);
    }
    const updated = await tx.character.findUniqueOrThrow({ where: { id: current.id } });
    await tx.characterEvent.create({
      data: {
        characterId: updated.id,
        type: "ATTRIBUTE_POINTS_ALLOCATED",
        payload: { attribute: data.attribute, points: data.points },
      },
    });
    return toDto(updated);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

export async function grantCharacterXp(characterId: string, xpReward: number) {
  if (!Number.isSafeInteger(xpReward) || xpReward < 0) {
    throw new AppError("XP reward must be a non-negative integer.", "INVALID_XP", 400);
  }
  if (usesDemoCharacters()) {
    const session = await getSession();
    if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
    const character = getDemoCharacter(session.sub);
    if (!character || character.id !== characterId) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
    const result = grantXp(character, xpReward);
    const updated = toDto({ ...character, level: result.level, xp: result.xp,
      unspentAttributePoints: character.unspentAttributePoints + result.levelsGained * 5 });
    setDemoCharacter(session.sub, updated);
    return updated;
  }

  return prisma.$transaction(async (tx) => {
    const character = await tx.character.findUnique({ where: { id: characterId } });
    if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
    const result = grantXp(character, xpReward);
    const updated = await tx.character.update({
      where: { id: characterId },
      data: {
        level: result.level,
        xp: result.xp,
        unspentAttributePoints: character.unspentAttributePoints + result.levelsGained * 5,
      },
    });
    await tx.characterEvent.create({
      data: { characterId, type: "XP_GRANTED", payload: { xpReward } },
    });
    if (result.levelsGained > 0) {
      await tx.characterEvent.create({
        data: { characterId, type: "LEVEL_UP", payload: { from: character.level, to: result.level } },
      });
    }
    return toDto(updated);
  });
}
