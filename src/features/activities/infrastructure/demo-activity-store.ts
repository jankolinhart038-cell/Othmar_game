import type { ActivityReport, ExpeditionTemplate, QueueEntry, QuestTemplate } from "../domain/types";

export const DEMO_QUESTS: QuestTemplate[] = [
  {
    id: "investigate-ruins",
    locationId: "vesperfall",
    name: "Investigate the Ruins",
    description: "Enter the eastern ruins and confront the ashbound presence.",
    prerequisiteIds: [],
    requiredLevel: 1,
    objectives: [],
    enemyTemplateId: "corrupted-wolf",
    encounterLevel: 3,
    durationSeconds: 60,
    rewards: { xp: 120, gold: 80, items: [] },
  },
  {
    id: "travel-mirewatch",
    locationId: "vesperfall",
    name: "Travel to Mirewatch",
    description: "Secure the road and complete the crossing to Mirewatch.",
    prerequisiteIds: ["investigate-ruins"],
    requiredLevel: 5,
    objectives: [],
    enemyTemplateId: "alpha-wolf",
    encounterLevel: 8,
    durationSeconds: 90,
    rewards: { xp: 260, gold: 180, items: [] },
  },
];

export const DEMO_EXPEDITIONS: ExpeditionTemplate[] = [
  {
    id: "vesperfall-road",
    locationId: "vesperfall",
    name: "Road of Ash",
    description: "A repeatable expedition through the contested road.",
    minLevel: 1,
    maxLevel: 20,
    encounterCount: 3,
    encounterIntervalSeconds: 60,
    allowedEnemyIds: ["corrupted-wolf", "alpha-wolf"],
    allowedRanks: ["NORMAL", "ELITE"],
    rankWeights: { NORMAL: 0.8, ELITE: 0.2 },
    enemyLevelOffset: 2,
    rewards: { xpPerEnemy: 40, goldPerEnemy: 30, itemDrops: [] },
    completionBonus: { xp: 100, gold: 80, items: [] },
  },
];

export type QuestAttemptState = {
  id: string;
  characterId: string;
  questId: string;
  status: "QUEUED" | "ACTIVE" | "COMPLETED" | "FAILED";
  startedAt: string;
  scheduledFor: string;
  completedAt: string | null;
  combatResult: unknown | null;
};

export type ExpeditionState = {
  id: string;
  characterId: string;
  templateId: string;
  status: "QUEUED" | "ACTIVE" | "COMPLETED" | "FAILED";
  startedAt: string;
  nextEncounterAt: string | null;
  completedAt: string | null;
  currentEncounterIndex: number;
  seed: string;
  enemySnapshots: unknown[];
  combatResults: unknown[];
  currentHp: number;
  maximumHp: number;
  xpEarned: number;
  goldEarned: number;
  healingThreshold: number;
};

export const queueByCharacter = new Map<string, QueueEntry[]>();
export const questAttempts = new Map<string, QuestAttemptState>();
export const expeditionStates = new Map<string, ExpeditionState>();
export const reports = new Map<string, ActivityReport>();
export const storedRewards = new Map<string, { characterId: string; activityId: string; items: unknown[]; xp: number; gold: number; claimed: boolean }>();
export const questProgress = new Map<string, Set<string>>();
