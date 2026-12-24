import { z } from "zod";
import { getSession } from "@/infrastructure/auth/session";
import { getCharacter } from "@/features/characters/application/character-service";
import { AppError } from "@/shared/errors/app-error";
import { runCombat } from "../domain/engine";
import type { CombatResult, CombatSnapshot } from "../domain/types";
import { prisma } from "@/infrastructure/database/client";
import { generateEnemyForEncounter } from "@/features/enemies/application/enemy-service";
import { grantXp } from "@/features/characters/domain/progression";
import { setDemoCharacter } from "@/features/characters/infrastructure/demo-character-store";
import { usesDemoPersistence } from "@/infrastructure/database/persistence-mode";
import { buildCombatSnapshot } from "./combat-snapshot";

const startSchema = z.object({
  enemyName: z.string().trim().min(2).max(40).optional(),
  templateId: z.string().min(1).max(80).optional(),
  encounterLevel: z.number().int().min(1).max(100).optional(),
  seed: z.string().min(1).max(128).optional(),
});

const combatRecords = new Map<string, CombatResult>();
const rewardClaims = new Set<string>();

function secureCombatSeed() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

export async function startCombat(input: unknown) {
  const data = startSchema.parse(input);
  const session = await getSession();
  if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  const character = await getCharacter();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);

  const seed = data.seed ?? secureCombatSeed();
  const player = await buildCombatSnapshot(character);
  const enemySnapshot = data.templateId
    ? await generateEnemyForEncounter(
        data.templateId,
        data.encounterLevel ?? character.level,
        character.level,
      )
    : null;
  const enemy: CombatSnapshot = enemySnapshot ? {
    id: `enemy-${seed}`,
    name: enemySnapshot.name,
    maximumHp: enemySnapshot.stats.maxHp,
    remainingHp: enemySnapshot.stats.maxHp,
    strength: 10,
    agility: 10,
    intelligence: 10,
    endurance: 10,
    luck: 10,
    weapon: null,
    directAttack: {
      attackType: enemySnapshot.stats.attackType,
      minDamage: enemySnapshot.stats.minDamage,
      maxDamage: enemySnapshot.stats.maxDamage,
    },
    armor: enemySnapshot.stats.armor,
    magicalDefense: enemySnapshot.stats.magicalDefense,
    evadeChance: enemySnapshot.stats.evadeChance,
    criticalChance: enemySnapshot.stats.criticalChance,
    criticalDamageMultiplier: enemySnapshot.stats.criticalDamageMultiplier,
    damageMitigation: enemySnapshot.stats.damageMitigation,
    physicalArmorPenetration: 0.01,
    magicalDefensePenetration: 0.01,
    enemyMetadata: {
      templateId: enemySnapshot.templateId,
      templateVersion: enemySnapshot.templateVersion,
      generatorVersion: enemySnapshot.generatorVersion,
      encounterLevel: enemySnapshot.encounterLevel,
      rank: enemySnapshot.rank,
      archetype: enemySnapshot.archetype,
      generationSeed: enemySnapshot.generationSeed,
    },
  } : {
    id: `enemy-${seed}`,
    name: data.enemyName ?? "Ashbound Marauder",
    maximumHp: 180,
    remainingHp: 180,
    strength: 10,
    agility: 10,
    intelligence: 10,
    endurance: 10,
    luck: 10,
    weapon: null,
    directAttack: { attackType: "PHYSICAL", minDamage: 8, maxDamage: 14 },
    armor: 20,
    magicalDefense: 10,
    evadeChance: 0.03,
    criticalChance: 0.05,
    criticalDamageMultiplier: 1.4,
    damageMitigation: 0.005,
    physicalArmorPenetration: 0.01,
    magicalDefensePenetration: 0.01,
  };
  const result = runCombat({ combatType: "PVE", seed, attacker: player, defender: enemy });
  combatRecords.set(result.combatId, result);
  if (!usesDemoPersistence()) {
    await prisma.combatRecord.upsert({
      where: { id: result.combatId },
      update: {},
      create: {
        id: result.combatId,
        combatType: result.combatType,
        status: result.status,
        seed: result.seed,
        winnerId: result.winnerId,
        loserId: result.loserId,
        totalTurns: result.totalTurns,
        snapshots: JSON.parse(JSON.stringify(result.initialCombatantSnapshots)),
        finalStates: JSON.parse(JSON.stringify(result.finalCombatantStates)),
        combatLog: JSON.parse(JSON.stringify(result.combatLog)),
      },
    });
  }

  if (result.status === "VICTORY" && enemySnapshot && !rewardClaims.has(result.combatId)) {
    rewardClaims.add(result.combatId);
    if (!usesDemoPersistence()) {
      await prisma.$transaction(async (tx) => {
        const claimed = await tx.combatRecord.updateMany({
          where: { id: result.combatId, rewardClaimed: false },
          data: { rewardClaimed: true, claimedAt: new Date() },
        });
        if (claimed.count === 1) {
          const progression = grantXp(character, enemySnapshot.xpReward);
          await tx.character.update({
            where: { id: character.id },
            data: {
              level: progression.level,
              xp: progression.xp,
              unspentAttributePoints: character.unspentAttributePoints + progression.levelsGained * 5,
              goldMinor: { increment: enemySnapshot.goldReward },
            },
          });
        }
      });
    } else {
      const progression = grantXp(character, enemySnapshot.xpReward);
      setDemoCharacter(session.sub, {
        ...character,
        level: progression.level,
        xp: progression.xp,
        unspentAttributePoints: character.unspentAttributePoints + progression.levelsGained * 5,
        goldMinor: character.goldMinor + enemySnapshot.goldReward,
      });
    }
  }
  return result;
}

export async function getCombatResult(combatId: string) {
  const session = await getSession();
  if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  let result = combatRecords.get(combatId);
  if (!result && !usesDemoPersistence()) {
    const record = await prisma.combatRecord.findUnique({ where: { id: combatId } });
    if (record) {
      result = {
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
  }
  if (!result) throw new AppError("Combat result not found.", "COMBAT_NOT_FOUND", 404);
  const character = await getCharacter();
  const owns = character !== null && result.initialCombatantSnapshots.some(
    (snapshot) => snapshot.id === character.id,
  );
  if (!owns) throw new AppError("Access denied.", "FORBIDDEN", 403);
  return result;
}
