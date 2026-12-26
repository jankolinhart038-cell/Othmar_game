import { getSession } from "@/infrastructure/auth/session";
import { getCharacter } from "@/features/characters/application/character-service";
import { AppError } from "@/shared/errors/app-error";
import type { CombatResult } from "../domain/types";
import { prisma } from "@/infrastructure/database/client";
import { usesDemoPersistence } from "@/infrastructure/database/persistence-mode";
import { z } from "zod";

const rewardsSchema = z.object({
  xp: z.number().int().nonnegative().default(0),
  gold: z.number().int().nonnegative().default(0),
  items: z.array(z.object({
    templateId: z.string(),
    rarity: z.string(),
    quantity: z.number().int().positive(),
  })).default([]),
});

function resultFromRecord(record: Awaited<ReturnType<typeof prisma.combatRecord.findUniqueOrThrow>>): CombatResult {
  return {
    combatId: record.id,
    combatType: record.combatType as "PVE" | "PVP",
    seed: record.seed,
    status: record.status as CombatResult["status"],
    winnerId: record.winnerId,
    loserId: record.loserId,
    totalTurns: record.totalTurns,
    initialCombatantSnapshots: record.snapshots as unknown as CombatResult["initialCombatantSnapshots"],
    finalCombatantStates: record.finalStates as unknown as CombatResult["finalCombatantStates"],
    combatLog: record.combatLog as unknown as CombatResult["combatLog"],
    createdAt: record.createdAt.toISOString(),
  };
}

function ownsRecord(record: { characterId: string | null; snapshots: unknown }, characterId: string) {
  if (record.characterId) return record.characterId === characterId;
  const snapshots = record.snapshots;
  return Array.isArray(snapshots) && snapshots.some(
    (snapshot) => typeof snapshot === "object" && snapshot !== null
      && "id" in snapshot && snapshot.id === characterId,
  );
}

function reportFromRecord(
  record: Awaited<ReturnType<typeof prisma.combatRecord.findUniqueOrThrow>>,
  characterId: string,
  playerVisuals?: Extract<CombatResult["initialCombatantSnapshots"][number]["visuals"], { kind: "PLAYER" }>,
) {
  const storedResult = resultFromRecord(record);
  const result = playerVisuals ? {
    ...storedResult,
    initialCombatantSnapshots: [
      storedResult.initialCombatantSnapshots[0].id === characterId && !storedResult.initialCombatantSnapshots[0].visuals
        ? { ...storedResult.initialCombatantSnapshots[0], visuals: playerVisuals }
        : storedResult.initialCombatantSnapshots[0],
      storedResult.initialCombatantSnapshots[1].id === characterId && !storedResult.initialCombatantSnapshots[1].visuals
        ? { ...storedResult.initialCombatantSnapshots[1], visuals: playerVisuals }
        : storedResult.initialCombatantSnapshots[1],
    ],
  } : storedResult;
  const rewards = rewardsSchema.safeParse(record.rewards);
  if (!rewards.success) throw new AppError("Stored combat rewards are invalid.", "INVALID_COMBAT_REPORT", 500);
  const enemy = result.initialCombatantSnapshots.find((snapshot) => snapshot.id !== characterId);
  const encounterType = record.encounterType === "LEGACY" && record.combatType === "PVE"
    ? "EXPEDITION"
    : record.encounterType;
  return {
    ...result,
    encounterId: record.encounterId ?? record.id,
    encounterType,
    enemyTemplateId: record.enemyTemplateId ?? enemy?.enemyMetadata?.templateId ?? null,
    enemyName: enemy?.name ?? "Unknown enemy",
    rewards: rewards.data,
    completedAt: (record.encounterType === "LEGACY" ? record.createdAt : record.completedAt).toISOString(),
  };
}

export async function startCombat(): Promise<never> {
  const session = await getSession();
  if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  throw new AppError(
    "Combat must be started through an authorized expedition.",
    "ENCOUNTER_NOT_AUTHORIZED",
    403,
  );
}

export async function getCombatResult(combatId: string) {
  const session = await getSession();
  if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  if (usesDemoPersistence()) throw new AppError("Combat result not found.", "COMBAT_NOT_FOUND", 404);
  const record = await prisma.combatRecord.findUnique({ where: { id: combatId } });
  if (!record) throw new AppError("Combat result not found.", "COMBAT_NOT_FOUND", 404);
  const character = await getCharacter();
  if (!character || !ownsRecord(record, character.id)) {
    throw new AppError("Access denied.", "FORBIDDEN", 403);
  }
  return resultFromRecord(record);
}

export async function listCombatReports() {
  const session = await getSession();
  if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  if (usesDemoPersistence()) throw new AppError("Combat reports require PostgreSQL.", "DATABASE_REQUIRED", 503);
  const character = await getCharacter();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  const records = await prisma.combatRecord.findMany({
    where: { characterId: character.id },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const bossStorage = await prisma.activityRewardStorage.findMany({
    where: {
      characterId: character.id,
      activityId: { in: records.filter((record) => record.encounterType === "BOSS").map((record) => `boss:${record.id}`) },
    },
    select: { activityId: true, claimed: true },
  });
  const claimedByActivity = new Map(bossStorage.map((storage) => [storage.activityId, storage.claimed]));
  return records.map((record) => {
    const report = reportFromRecord(record, character.id);
    return {
      combatId: report.combatId,
      encounterId: report.encounterId,
      encounterType: report.encounterType,
      enemyTemplateId: report.enemyTemplateId,
      enemyName: report.enemyName,
      status: report.status,
      totalTurns: report.totalTurns,
      completedAt: report.completedAt,
      rewards: report.rewards,
      rewardClaimed: record.encounterType !== "BOSS" || (claimedByActivity.get(`boss:${record.id}`) ?? true),
    };
  });
}

export async function getCombatReport(combatId: string) {
  const session = await getSession();
  if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  if (usesDemoPersistence()) throw new AppError("Combat reports require PostgreSQL.", "DATABASE_REQUIRED", 503);
  if (!combatId || combatId.length > 100) throw new AppError("Combat id is invalid.", "INVALID_COMBAT_ID", 400);
  const character = await getCharacter();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  const record = await prisma.combatRecord.findUnique({ where: { id: combatId } });
  if (!record) throw new AppError("Combat report not found.", "COMBAT_NOT_FOUND", 404);
  if (!ownsRecord(record, character.id)) throw new AppError("Access denied.", "FORBIDDEN", 403);
  const report = reportFromRecord(record, character.id, {
    kind: "PLAYER",
    race: character.race,
    appearance: character.appearance,
  });
  const storage = record.encounterType === "BOSS"
    ? await prisma.activityRewardStorage.findUnique({
      where: { characterId_activityId: { characterId: character.id, activityId: `boss:${record.id}` } },
      select: { claimed: true },
    })
    : null;
  return { ...report, rewardClaimed: record.encounterType !== "BOSS" || (storage?.claimed ?? true) };
}
