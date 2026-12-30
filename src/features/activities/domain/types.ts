import type { CombatResult } from "@/features/combat/domain/types";

export type ActivityType = "QUEST" | "EXPEDITION";
export type ActivityStatus = "QUEUED" | "ACTIVE" | "COMPLETED" | "FAILED";
export type ExpeditionDifficulty = "EASY" | "NORMAL" | "HARD" | "VERY_HARD";
export type ExpeditionRank = "NORMAL" | "ELITE";
export type ExpeditionDifficultyProfile = {
  enemyLevelOffset: number;
  enemyStrengthMultiplier: number;
  rankWeightMultipliers: Record<ExpeditionRank, number>;
  durationMultiplier: number;
  rewardMultiplier: number;
  lootChanceMultiplier: number;
  completionBonusMultiplier: number;
  maxItemDropsPerEncounter: number;
};

export type QueueEntry = {
  id: string;
  characterId: string;
  activityType: ActivityType;
  activityId: string;
  difficulty?: ExpeditionDifficulty;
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
  difficulty?: ExpeditionDifficulty;
  difficultyProfiles?: Partial<Record<ExpeditionDifficulty, ExpeditionDifficultyProfile>>;
  recommendedLevel?: number | null;
  minLevel: number;
  maxLevel: number;
  enemyMinLevel?: number | null;
  enemyMaxLevel?: number | null;
  encounterCount: number;
  encounterIntervalSeconds: number;
  allowedEnemyIds: string[];
  allowedRanks: ("NORMAL" | "ELITE")[];
  rankWeights: Record<"NORMAL" | "ELITE", number>;
  enemyLevelOffset: number;
  encounterDurationByRank?: Partial<Record<"NORMAL" | "ELITE", number>>;
  difficultyTimeMultiplier?: number;
  completionBonusMultiplier?: number;
  rewards: ExpeditionRewards;
  completionBonus: QuestRewards;
};

export type ActivityReport = {
  id: string;
  activityType: ActivityType;
  name: string;
  location: string;
  difficulty: string;
  encounterCount: number;
  status: "COMPLETED" | "FAILED";
  startedAt: string;
  completedAt: string;
  xpEarned: number;
  goldEarned: number;
  combatResults: CombatResult[];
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
  ashSeals?: number;
  items: QuestRewardItem[];
};

export type ExpeditionItemDrop = QuestRewardItem & {
  chance: number;
  rank?: "NORMAL" | "ELITE";
  enemyTemplateId?: string;
  difficulties?: ExpeditionDifficulty[];
};

export type ExpeditionRewards = {
  xpPerEnemy: number;
  goldPerEnemy: number;
  itemDrops: ExpeditionItemDrop[];
};
