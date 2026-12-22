import { z } from "zod";
import { getSession } from "@/infrastructure/auth/session";
import { getCharacter, grantCharacterXp } from "@/features/characters/application/character-service";
import { calculateDerivedStats } from "@/features/characters/domain/derived-stats";
import { getDemoInventory, addDemoItem, removeDemoItem } from "@/features/items/infrastructure/demo-item-store";
import { getDemoTemplate } from "@/features/items/infrastructure/demo-catalog";
import { generateEnemyForEncounter } from "@/features/enemies/application/enemy-service";
import { runCombat } from "@/features/combat/domain/engine";
import type { CombatSnapshot } from "@/features/combat/domain/types";
import { setDemoCharacter, getDemoCharacter } from "@/features/characters/infrastructure/demo-character-store";
import { AppError } from "@/shared/errors/app-error";
import { reorderQueue, validateQueueLimit } from "../domain/queue";
import type { QueueEntry } from "../domain/types";
import {
  DEMO_EXPEDITIONS,
  DEMO_QUESTS,
  expeditionStates,
  questAttempts,
  queueByCharacter,
  questProgress,
  reports,
  storedRewards,
} from "../infrastructure/demo-activity-store";

const scheduleSchema = z.object({
  activityType: z.enum(["QUEST", "EXPEDITION"]),
  activityId: z.string().min(1),
});

const reorderSchema = z.object({ entryId: z.string().min(1), position: z.number().int().nonnegative() });
const healingSchema = z.object({ thresholdPercent: z.number().min(0).max(1) });

async function requireCharacter() {
  const session = await getSession();
  if (!session) throw new AppError("Authentication required.", "UNAUTHORIZED", 401);
  const character = await getCharacter();
  if (!character) throw new AppError("Character not found.", "CHARACTER_NOT_FOUND", 404);
  return { session, character };
}

function playerSnapshot(character: NonNullable<Awaited<ReturnType<typeof getCharacter>>>): CombatSnapshot {
  const inventory = getDemoInventory(character.id);
  const derived = calculateDerivedStats({
    strength: character.strength,
    agility: character.agility,
    intelligence: character.intelligence,
    endurance: character.endurance,
    luck: character.luck,
  });
  const affixes = Object.values(inventory.equipment).flatMap((item) => item?.affixes ?? []);
  const weaponItem = inventory.equipment.WEAPON;
  const template = weaponItem ? getDemoTemplate(weaponItem.templateId) : null;
  const flat = (stat: string) => affixes.filter((affix) => affix.stat === stat && affix.modifierType === "flat")
    .reduce((sum, affix) => sum + affix.value, 0);
  return {
    id: character.id,
    name: character.name,
    maximumHp: derived.maximumHp,
    remainingHp: derived.maximumHp,
    strength: character.strength,
    agility: character.agility,
    intelligence: character.intelligence,
    endurance: character.endurance,
    luck: character.luck,
    weapon: template && weaponItem ? {
      templateId: template.id,
      name: template.name,
      damageType: template.damageType ?? "PHYSICAL",
      primaryAttribute: template.primaryAttribute ?? "strength",
      minDamage: template.minDamage ?? 1,
      maxDamage: template.maxDamage ?? 1,
    } : null,
    armor: flat("armor"),
    magicalDefense: flat("magicalDefense"),
    evadeChance: Math.min(0.30, derived.dodgeChance + flat("dodge")),
    criticalChance: Math.min(0.50, derived.criticalChance + flat("criticalChance")),
    criticalDamageMultiplier: derived.criticalDamageMultiplier + flat("criticalDamage"),
    damageMitigation: derived.damageMitigation + flat("damageMitigation"),
    physicalArmorPenetration: derived.physicalArmorPenetration,
    magicalDefensePenetration: derived.magicalDefensePenetration,
  };
}

function enemySnapshot(snapshot: Awaited<ReturnType<typeof generateEnemyForEncounter>>, seed: string): CombatSnapshot {
  return {
    id: `enemy-${seed}`,
    name: snapshot.name,
    maximumHp: snapshot.stats.maxHp,
    remainingHp: snapshot.stats.maxHp,
    strength: 10,
    agility: 10,
    intelligence: 10,
    endurance: 10,
    luck: 10,
    weapon: null,
    directAttack: {
      attackType: snapshot.stats.attackType,
      minDamage: snapshot.stats.minDamage,
      maxDamage: snapshot.stats.maxDamage,
    },
    armor: snapshot.stats.armor,
    magicalDefense: snapshot.stats.magicalDefense,
    evadeChance: snapshot.stats.evadeChance,
    criticalChance: snapshot.stats.criticalChance,
    criticalDamageMultiplier: snapshot.stats.criticalDamageMultiplier,
    damageMitigation: snapshot.stats.damageMitigation,
    physicalArmorPenetration: 0,
    magicalDefensePenetration: 0,
    enemyMetadata: {
      templateId: snapshot.templateId,
      templateVersion: snapshot.templateVersion,
      generatorVersion: snapshot.generatorVersion,
      encounterLevel: snapshot.encounterLevel,
      rank: snapshot.rank,
      archetype: snapshot.archetype,
      generationSeed: snapshot.generationSeed,
    },
  };
}

export async function getLocations() {
  const { character } = await requireCharacter();
  const { WORLD_LOCATIONS } = await import("@/features/world/domain/location-registry");
  return WORLD_LOCATIONS.map((location) => {
    const completed = questProgress.get(character.id) ?? new Set<string>();
    const unlocked = location.requirements.every((requirement) =>
      requirement.type === "MIN_LEVEL"
        ? character.level >= requirement.value
        : completed.has(requirement.questId),
    );
    return {
      id: location.id,
      slug: location.id,
      name: location.name,
      description: location.description,
      minLevel: location.requirements.find((requirement) => requirement.type === "MIN_LEVEL")?.value ?? 1,
      unlockRules: location.requirements,
      unlocked,
    };
  });
}

export function hasCompletedQuest(characterId: string, questId: string) {
  return (questProgress.get(characterId) ?? new Set<string>()).has(questId);
}

export async function getAvailableActivities() {
  const { character } = await requireCharacter();
  const completed = questProgress.get(character.id) ?? new Set<string>();
  const quests = DEMO_QUESTS.filter((quest) => quest.prerequisiteIds.every((id) => completed.has(id)));
  const expeditions = DEMO_EXPEDITIONS.filter((expedition) =>
    character.level >= expedition.minLevel && character.level <= expedition.maxLevel,
  );
  return { quests, expeditions };
}

export async function getQueue() {
  const { character } = await requireCharacter();
  await resolveDueActivities();
  return queueByCharacter.get(character.id) ?? [];
}

export async function scheduleActivity(input: unknown) {
  const data = scheduleSchema.parse(input);
  const { character, session } = await requireCharacter();
  const entries = queueByCharacter.get(character.id) ?? [];
  validateQueueLimit(entries, data.activityType);

  const activity = data.activityType === "QUEST"
    ? DEMO_QUESTS.find((quest) => quest.id === data.activityId)
    : DEMO_EXPEDITIONS.find((expedition) => expedition.id === data.activityId);
  if (!activity) throw new AppError("Activity not found.", "ACTIVITY_NOT_FOUND", 404);

  const entry: QueueEntry = {
    id: `queue-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    characterId: character.id,
    activityType: data.activityType,
    activityId: data.activityId,
    position: entries.filter((item) => item.status === "QUEUED").length,
    status: "QUEUED",
    scheduledAt: new Date().toISOString(),
    startedAt: null,
    completedAt: null,
  };
  entries.push(entry);
  queueByCharacter.set(character.id, entries);
  await startNextActivity(character.id, session.sub);
  return entries;
}

async function startNextActivity(characterId: string, sessionUserId: string) {
  const entries = queueByCharacter.get(characterId) ?? [];
  if (entries.some((entry) => entry.status === "ACTIVE")) return;
  const next = entries
    .filter((entry) => entry.status === "QUEUED")
    .sort((left, right) => left.position - right.position)[0];
  if (!next) return;
  const character = getDemoCharacter(sessionUserId);
  if (!character) return;
  next.status = "ACTIVE";
  next.startedAt = new Date().toISOString();

  if (next.activityType === "QUEST") {
    const quest = DEMO_QUESTS.find((item) => item.id === next.activityId);
    if (!quest) return;
    const attemptId = `attempt-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    questAttempts.set(attemptId, {
      id: attemptId,
      characterId,
      questId: quest.id,
      status: "ACTIVE",
      startedAt: next.startedAt,
      scheduledFor: new Date(Date.now() + quest.durationSeconds * 1000).toISOString(),
      completedAt: null,
      combatResult: null,
    });
  } else {
    const template = DEMO_EXPEDITIONS.find((item) => item.id === next.activityId);
    if (!template) return;
    const seed = `exp-${character.id}-${Date.now()}`;
    const snapshots = [];
    for (let index = 0; index < template.encounterCount; index += 1) {
      const enemyId = template.allowedEnemyIds[index % template.allowedEnemyIds.length];
      const level = Math.max(
        template.minLevel,
        Math.min(template.maxLevel, character.level + (index % 2 === 0 ? -1 : 1)),
      );
      snapshots.push(await generateEnemyForEncounter(enemyId, level, character.level));
    }
    expeditionStates.set(next.activityId, {
      id: next.activityId,
      characterId,
      templateId: template.id,
      status: "ACTIVE",
      startedAt: next.startedAt,
      nextEncounterAt: new Date(Date.now() + template.encounterIntervalSeconds * 1000).toISOString(),
      completedAt: null,
      currentEncounterIndex: 0,
      seed,
      enemySnapshots: snapshots,
      combatResults: [],
      currentHp: playerSnapshot(character).maximumHp,
      maximumHp: playerSnapshot(character).maximumHp,
      xpEarned: 0,
      goldEarned: 0,
      healingThreshold: 0.4,
    });
  }
}

export async function cancelQueuedActivity(entryId: string) {
  const { character } = await requireCharacter();
  const entries = queueByCharacter.get(character.id) ?? [];
  const entry = entries.find((item) => item.id === entryId);
  if (!entry) throw new AppError("Activity not found.", "ACTIVITY_NOT_FOUND", 404);
  if (entry.status !== "QUEUED") throw new AppError("Only queued activities can be cancelled.", "ACTIVE_ACTIVITY", 409);
  entries.splice(entries.indexOf(entry), 1);
  entries.filter((item) => item.status === "QUEUED").forEach((item, position) => { item.position = position; });
  return entries;
}

export async function reorderActivityQueue(input: unknown) {
  const data = reorderSchema.parse(input);
  const { character } = await requireCharacter();
  const entries = queueByCharacter.get(character.id) ?? [];
  return reorderQueue(entries, data.entryId, data.position);
}

export async function updateHealingThreshold(input: unknown) {
  const data = healingSchema.parse(input);
  const { character } = await requireCharacter();
  const state = [...expeditionStates.values()].find((item) => item.characterId === character.id && item.status === "ACTIVE");
  if (state) state.healingThreshold = data.thresholdPercent;
  return { thresholdPercent: data.thresholdPercent };
}

export async function resolveDueActivities() {
  const { character, session } = await requireCharacter();
  const now = Date.now();
  const entries = queueByCharacter.get(character.id) ?? [];
  for (const attempt of questAttempts.values()) {
    if (attempt.characterId !== character.id || attempt.status !== "ACTIVE") continue;
    if (Date.parse(attempt.scheduledFor) <= now) {
      const quest = DEMO_QUESTS.find((item) => item.id === attempt.questId);
      if (!quest) continue;
      const enemy = await generateEnemyForEncounter(quest.enemyTemplateId, quest.encounterLevel, character.level);
      const result = runCombat({
        combatType: "PVE",
        seed: `quest-${attempt.id}`,
        attacker: playerSnapshot(character),
        defender: enemySnapshot(enemy, attempt.id),
      });
      attempt.status = result.status === "VICTORY" ? "COMPLETED" : "FAILED";
      attempt.completedAt = new Date().toISOString();
      attempt.combatResult = result;
      if (result.status === "VICTORY") {
        const completed = questProgress.get(character.id) ?? new Set<string>();
        completed.add(quest.id);
        questProgress.set(character.id, completed);
        setDemoCharacter(session.sub, {
          ...character,
          goldMinor: character.goldMinor + quest.rewards.gold,
        });
        const updated = getDemoCharacter(session.sub);
        if (updated) await grantCharacterXp(updated.id, quest.rewards.xp).catch(() => undefined);
      }
      const queueEntry = entries.find((item) => item.activityId === quest.id);
      if (queueEntry) {
        queueEntry.status = attempt.status === "COMPLETED" ? "COMPLETED" : "FAILED";
        queueEntry.completedAt = attempt.completedAt;
      }
      reports.set(attempt.id, {
        id: attempt.id,
        activityType: "QUEST",
        name: quest.name,
        status: attempt.status,
        startedAt: attempt.startedAt,
        completedAt: attempt.completedAt,
        xpEarned: result.status === "VICTORY" ? quest.rewards.xp : 0,
        goldEarned: result.status === "VICTORY" ? quest.rewards.gold : 0,
        combatResults: [result],
        storedItemRewards: [],
        reason: result.status === "VICTORY" ? null : "The quest combat was lost.",
      });
    }
  }

  for (const state of expeditionStates.values()) {
    if (state.characterId !== character.id || state.status !== "ACTIVE") continue;
    const template = DEMO_EXPEDITIONS.find((item) => item.id === state.templateId);
    if (!template) continue;
    const player = playerSnapshot(character);
    player.remainingHp = state.currentHp;
    while (state.nextEncounterAt && Date.parse(state.nextEncounterAt) <= now && state.status === "ACTIVE") {
      const snapshot = state.enemySnapshots[state.currentEncounterIndex] as Awaited<ReturnType<typeof generateEnemyForEncounter>>;
      if (!snapshot) break;
      const result = runCombat({
        combatType: "PVE",
        seed: `${state.seed}-${state.currentEncounterIndex}`,
        attacker: player,
        defender: enemySnapshot(snapshot, `${state.id}-${state.currentEncounterIndex}`),
      });
      state.combatResults.push(result);
      state.currentHp = result.finalCombatantStates[0].remainingHp;
      player.remainingHp = state.currentHp;

      if (result.status === "VICTORY") {
        const enemyRewards = snapshot.xpReward ?? template.rewards.xpPerEnemy;
        state.xpEarned += enemyRewards;
        state.goldEarned += snapshot.goldReward ?? template.rewards.goldPerEnemy;
        if (Math.random() < 0.25) {
          const inventory = getDemoInventory(character.id);
          const existingCount = inventory.entries.length;
          if (existingCount < inventory.capacity) addDemoItem(character.id, "iron-helm", "COMMON", snapshot.encounterLevel);
        }
        if (state.currentHp / state.maximumHp < state.healingThreshold) {
          const inventory = getDemoInventory(character.id);
          const potion = inventory.entries.find((item) => item.templateId === "health-potion");
          if (potion) {
            removeDemoItem(character.id, potion.id, 1);
            state.currentHp = Math.min(state.maximumHp, state.currentHp + 25);
            player.remainingHp = state.currentHp;
          }
        }
        state.currentEncounterIndex += 1;
        if (state.currentEncounterIndex >= template.encounterCount) {
          state.status = "COMPLETED";
          state.completedAt = new Date().toISOString();
          state.nextEncounterAt = null;
          state.xpEarned += template.completionBonus.xp;
          state.goldEarned += template.completionBonus.gold;
          state.currentHp = state.maximumHp;
        } else {
          state.nextEncounterAt = new Date(
            Date.parse(state.nextEncounterAt) + template.encounterIntervalSeconds * 1000,
          ).toISOString();
        }
      } else {
        state.status = "FAILED";
        state.completedAt = new Date().toISOString();
        state.nextEncounterAt = null;
        state.currentHp = state.maximumHp;
        player.remainingHp = state.maximumHp;
      }
    }

    if (state.status === "COMPLETED" || state.status === "FAILED") {
      const updated = getDemoCharacter(session.sub);
      if (updated) {
        await grantCharacterXp(updated.id, state.xpEarned).catch(() => undefined);
        setDemoCharacter(session.sub, {
          ...updated,
          goldMinor: updated.goldMinor + state.goldEarned,
        });
      }
      const queueEntry = entries.find((item) => item.activityId === state.templateId);
      if (queueEntry) {
        queueEntry.status = state.status;
        queueEntry.completedAt = state.completedAt;
      }
      reports.set(state.id, {
        id: state.id,
        activityType: "EXPEDITION",
        name: template.name,
        status: state.status,
        startedAt: state.startedAt,
        completedAt: state.completedAt ?? new Date().toISOString(),
        xpEarned: state.xpEarned,
        goldEarned: state.goldEarned,
        combatResults: state.combatResults,
        storedItemRewards: [],
        reason: state.status === "FAILED" ? "An expedition encounter was lost." : null,
      });
    }
  }

  await startNextActivity(character.id, session.sub);
  return getQueueWithoutResolution(character.id);
}

function getQueueWithoutResolution(characterId: string) {
  return queueByCharacter.get(characterId) ?? [];
}

export async function getActivityReport(activityId: string) {
  const { character } = await requireCharacter();
  const report = reports.get(activityId);
  if (!report) throw new AppError("Activity report not found.", "REPORT_NOT_FOUND", 404);
  if (questAttempts.get(activityId)?.characterId !== character.id &&
      ![...expeditionStates.values()].some((item) => item.id === activityId && item.characterId === character.id)) {
    throw new AppError("Access denied.", "FORBIDDEN", 403);
  }
  return report;
}

export async function claimStoredActivityRewards(activityId: string) {
  const { character } = await requireCharacter();
  const reward = storedRewards.get(activityId);
  if (!reward || reward.characterId !== character.id) throw new AppError("Reward storage not found.", "REWARD_NOT_FOUND", 404);
  if (reward.claimed) throw new AppError("Rewards already claimed.", "REWARD_CLAIMED", 409);
  reward.claimed = true;
  return reward;
}
