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
  requiredLevel: number;
  objectives: QuestObjective[];
  enemyTemplateId: string;
  encounterLevel: number;
  durationSeconds: number;
  rewards: QuestRewards;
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
  rewards: ExpeditionRewards;
  completionBonus: QuestRewards;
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

export type QuestObjectiveType =
  | "EXPEDITIONS_COMPLETED"
  | "ENEMY_DEFEATED"
  | "ITEM_ACQUIRED";

export type QuestObjective = {
  type: QuestObjectiveType;
  targetId?: string;
  targetCount: number;
  label: string;
};

export type QuestRewardItem = {
  templateId: string;
  rarity: "COMMON" | "UNCOMMON" | "RARE" | "EPIC" | "LEGENDARY";
  quantity: number;
};

export type QuestRewards = {
  xp: number;
  gold: number;
  items: QuestRewardItem[];
};

export type ExpeditionItemDrop = QuestRewardItem & {
  chance: number;
};

export type ExpeditionRewards = {
  xpPerEnemy: number;
  goldPerEnemy: number;
  itemDrops: ExpeditionItemDrop[];
};
