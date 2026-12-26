import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCharacter } from "@/features/characters/application/character-service";
import { createActivityRewardStorage } from "@/features/activities/application/activity-rewards";
import { recordQuestEvent } from "@/features/activities/application/quest-service";
import { templateFromPrisma } from "@/features/enemies/application/enemy-service";
import { generateEnemySnapshot } from "@/features/enemies/domain/generator";
import type { EnemyTemplate } from "@/features/enemies/domain/types";
import { secureSeed } from "@/features/items/domain/rng";
import { getSession } from "@/infrastructure/auth/session";
import { prisma } from "@/infrastructure/database/client";
import { usesDemoPersistence } from "@/infrastructure/database/persistence-mode";
import { AppError } from "@/shared/errors/app-error";
import { WORLD_LOCATIONS } from "@/features/world/domain/location-registry";
import { buildCombatSnapshot, toEnemyCombatSnapshot } from "./combat-snapshot";
import { runCombat } from "../domain/engine";

const bossIdSchema = z.string().trim().min(1).max(100);
const idempotencyKeySchema = z.string().uuid();

type BossState = {
  defeatedAt: Date | null;
  cooldownUntil: Date | null;
};

async function requirePersistentCharacter() {
  if (usesDemoPersistence()) {
    throw new AppError("Boss encounters require PostgreSQL.", "DATABASE_REQUIRED", 503);
  }
  const session = await getSession();
  if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  const character = await getCharacter();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  return character;
}

async function questIsComplete(
  database: Prisma.TransactionClient | typeof prisma,
  characterId: string,
  questId: string,
) {
  return (await database.questProgress.findFirst({
    where: {
      characterId,
      status: { in: ["COMPLETED", "CLAIMED"] },
      quest: { OR: [{ id: questId }, { slug: questId }] },
    },
    select: { id: true },
  })) !== null;
}

async function locationIsUnlocked(
  database: Prisma.TransactionClient | typeof prisma,
  characterId: string,
  level: number,
  locationSlug: string,
) {
  const location = WORLD_LOCATIONS.find((candidate) => candidate.id === locationSlug);
  if (!location) {
    throw new AppError("Boss location configuration is invalid.", "INVALID_BOSS_CONFIGURATION", 500);
  }
  for (const requirement of location.requirements) {
    if (requirement.type === "MIN_LEVEL" && level < requirement.value) return false;
    if (requirement.type === "QUEST_COMPLETED"
      && !(await questIsComplete(database, characterId, requirement.questId))) return false;
  }
  return true;
}

function bossLockReason(template: EnemyTemplate, state: BossState | null, now: Date) {
  if (state?.defeatedAt && template.isStoryBoss) return "This story boss has already been defeated.";
  if (state?.cooldownUntil && state.cooldownUntil > now) return "This boss is recovering from a recent encounter.";
  return null;
}

async function availability(
  database: Prisma.TransactionClient | typeof prisma,
  template: EnemyTemplate,
  character: { id: string; level: number },
  state: BossState | null,
  now: Date,
) {
  let lockedReason = bossLockReason(template, state, now);
  if (!lockedReason && (character.level < template.minLevel || character.level > template.maxLevel)) {
    lockedReason = `Requires character level ${template.minLevel}–${template.maxLevel}.`;
  }
  if (!lockedReason && (!template.locationSlug
    || !(await locationIsUnlocked(database, character.id, character.level, template.locationSlug)))) {
    lockedReason = "The required location or story progression is locked.";
  }
  return {
    id: template.id,
    slug: template.slug,
    name: template.name,
    description: template.description,
    locationSlug: template.locationSlug,
    locationName: template.locationSlug
      ? WORLD_LOCATIONS.find((location) => location.id === template.locationSlug)?.name ?? template.locationSlug
      : null,
    minLevel: template.minLevel,
    maxLevel: template.maxLevel,
    isStoryBoss: template.isStoryBoss,
    available: lockedReason === null,
    lockedReason,
    defeatedAt: state?.defeatedAt?.toISOString() ?? null,
    cooldownUntil: state?.cooldownUntil?.toISOString() ?? null,
  };
}

export async function getBossEncounters() {
  const character = await requirePersistentCharacter();
  const templates = await prisma.enemyTemplate.findMany({
    where: { rank: "BOSS", isActive: true, locationSlug: { not: null } },
    orderBy: { name: "asc" },
  });
  const states = await prisma.bossEncounterState.findMany({
    where: { characterId: character.id, enemyTemplateId: { in: templates.map((template) => template.id) } },
  });
  const stateByTemplate = new Map(states.map((state) => [state.enemyTemplateId, state]));
  const now = new Date();
  const encounters = await Promise.all(templates.map(async (record) => {
    const template = templateFromPrisma(record);
    return availability(prisma, template, character, stateByTemplate.get(template.id) ?? null, now);
  }));
  return { encounters };
}

async function lockCharacter(tx: Prisma.TransactionClient, characterId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE
  `);
  if (rows.length === 0) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
}

export async function startBossEncounter(input: { bossId: unknown; idempotencyKey: unknown }) {
  const bossId = bossIdSchema.parse(input.bossId);
  const idempotencyKey = idempotencyKeySchema.parse(input.idempotencyKey);
  const character = await requirePersistentCharacter();
  const now = new Date();

  try {
    return await prisma.$transaction(async (tx) => {
      await lockCharacter(tx, character.id);
      const existing = await tx.combatRecord.findFirst({
        where: { characterId: character.id, idempotencyKey },
        select: { id: true, enemyTemplateId: true, status: true },
      });
      if (existing) {
        const requestedTemplate = await tx.enemyTemplate.findFirst({
          where: { OR: [{ id: bossId }, { slug: bossId }] },
          select: { id: true },
        });
        if (existing.enemyTemplateId !== (requestedTemplate?.id ?? bossId)) {
          throw new AppError("Idempotency key was already used for another encounter.", "CONFLICT", 409);
        }
        return { combatId: existing.id, status: existing.status, replayed: true };
      }

      const record = await tx.enemyTemplate.findFirst({
        where: { isActive: true, rank: "BOSS", OR: [{ id: bossId }, { slug: bossId }] },
      });
      if (!record) throw new AppError("Boss encounter not found.", "BOSS_NOT_FOUND", 404);
      const template = templateFromPrisma(record);
      if (!template.locationSlug) {
        throw new AppError("Boss encounter is not authorized for gameplay.", "BOSS_NOT_AVAILABLE", 404);
      }
      const currentCharacter = await tx.character.findUnique({ where: { id: character.id } });
      if (!currentCharacter) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
      const state = await tx.bossEncounterState.findUnique({
        where: {
          characterId_enemyTemplateId: {
            characterId: character.id,
            enemyTemplateId: template.id,
          },
        },
      });
      const encounterView = await availability(tx, template, currentCharacter, state, now);
      if (!encounterView.available) {
        const code = state?.defeatedAt && template.isStoryBoss
          ? "BOSS_DEFEATED"
          : state?.cooldownUntil && state.cooldownUntil > now
            ? "BOSS_COOLDOWN"
            : "BOSS_LOCKED";
        throw new AppError(encounterView.lockedReason ?? "Boss encounter is locked.", code, 409);
      }

      const seed = secureSeed();
      const enemySnapshot = generateEnemySnapshot(template, currentCharacter.level, currentCharacter.level, seed);
      const playerSnapshot = await buildCombatSnapshot(currentCharacter, tx);
      const combatId = randomUUID();
      const result = runCombat({
        combatId,
        combatType: "PVE",
        seed,
        attacker: playerSnapshot,
        defender: toEnemyCombatSnapshot(enemySnapshot, `enemy-${combatId}`),
      });
      const victory = result.status === "VICTORY";
      const rewards = victory
        ? { xp: enemySnapshot.xpReward, gold: enemySnapshot.goldReward, items: [] }
        : { xp: 0, gold: 0, items: [] };
      const reportId = result.combatId;
      await tx.combatRecord.create({
        data: {
          id: reportId,
          characterId: character.id,
          encounterType: "BOSS",
          encounterId: reportId,
          idempotencyKey,
          enemyTemplateId: template.id,
          combatType: result.combatType,
          status: result.status,
          seed: result.seed,
          winnerId: result.winnerId,
          loserId: result.loserId,
          totalTurns: result.totalTurns,
          snapshots: JSON.parse(JSON.stringify(result.initialCombatantSnapshots)),
          finalStates: JSON.parse(JSON.stringify(result.finalCombatantStates)),
          combatLog: JSON.parse(JSON.stringify(result.combatLog)),
          rewards,
          rewardClaimed: false,
          completedAt: now,
          createdAt: now,
        },
      });

      if (victory) {
        await createActivityRewardStorage(tx, character.id, `boss:${reportId}`, rewards, currentCharacter.level);
        await recordQuestEvent(tx, {
          characterId: character.id,
          sourceKey: `boss:${reportId}:defeated`,
          eventType: "enemy.defeated",
          targetId: template.id,
          metadata: { bossEncounterId: reportId },
        });
      }

      const defeatedAt = victory && template.isStoryBoss ? now : state?.defeatedAt ?? null;
      const failureCooldownSeconds = template.failureCooldownSeconds ?? 0;
      const cooldownUntil = !victory && failureCooldownSeconds > 0
        ? new Date(now.getTime() + failureCooldownSeconds * 1000)
        : null;
      await tx.bossEncounterState.upsert({
        where: {
          characterId_enemyTemplateId: {
            characterId: character.id,
            enemyTemplateId: template.id,
          },
        },
        create: {
          characterId: character.id,
          enemyTemplateId: template.id,
          defeatedAt,
          cooldownUntil,
        },
        update: { defeatedAt, cooldownUntil },
      });
      return { combatId: reportId, status: result.status, replayed: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError
      && (error.code === "P2034" || error.code === "P2002")) {
      throw new AppError("Boss encounter conflicted with another request. Retry safely.", "CONFLICT", 409);
    }
    throw error;
  }
}
