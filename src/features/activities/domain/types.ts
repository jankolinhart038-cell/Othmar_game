export type ActivityType = "QUEST" | "EXPEDITION";
export type ActivityStatus = "QUEUED" | "ACTIVE" | "COMPLETED" | "FAILED";

export type QueueEntry = {
  id: string;
  characterId: string;
  activityType: ActivityType;
  activityId: string;
  position: number;
  status: ActivityStatus;
  scheduledAt: string;
  startedAt: string | null;
  completedAt: string | null;
};

export type QuestTemplate = {
  id: string;
  locationId: string;
  name: string;
  description: string;
  prerequisiteIds: string[];
  enemyTemplateId: string;
  encounterLevel: number;
  durationSeconds: number;
  rewards: { xp: number; gold: number };
};

export type ExpeditionTemplate = {
  id: string;
  locationId: string;
  name: string;
  description: string;
  minLevel: number;
  maxLevel: number;
  encounterCount: number;
  encounterIntervalSeconds: number;
  allowedEnemyIds: string[];
  allowedRanks: ("NORMAL" | "ELITE")[];
  rankWeights: Record<"NORMAL" | "ELITE", number>;
  enemyLevelOffset: number;
  rewards: { xpPerEnemy: number; goldPerEnemy: number };
  completionBonus: { xp: number; gold: number };
};

export type ActivityReport = {
  id: string;
  activityType: ActivityType;
  name: string;
  status: "COMPLETED" | "FAILED";
  startedAt: string;
  completedAt: string;
  xpEarned: number;
  goldEarned: number;
  combatResults: unknown[];
  storedItemRewards: unknown[];
  reason: string | null;
};
