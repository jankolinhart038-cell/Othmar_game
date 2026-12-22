CREATE TABLE "Location" (
 "id" TEXT NOT NULL, "slug" TEXT NOT NULL, "name" TEXT NOT NULL, "description" TEXT NOT NULL,
 "minLevel" INTEGER NOT NULL DEFAULT 1, "unlockRules" JSONB NOT NULL, "isActive" BOOLEAN NOT NULL DEFAULT true,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "Location_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "Location_slug_key" ON "Location"("slug");
CREATE INDEX "Location_isActive_idx" ON "Location"("isActive");

CREATE TABLE "QuestTemplate" (
 "id" TEXT NOT NULL, "locationId" TEXT NOT NULL, "name" TEXT NOT NULL, "slug" TEXT NOT NULL,
 "description" TEXT NOT NULL, "prerequisiteIds" JSONB NOT NULL, "enemyTemplateId" TEXT NOT NULL,
 "encounterLevel" INTEGER NOT NULL, "durationSeconds" INTEGER NOT NULL, "rewards" JSONB NOT NULL,
 "isActive" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "QuestTemplate_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "QuestTemplate_slug_key" ON "QuestTemplate"("slug");
CREATE INDEX "QuestTemplate_locationId_isActive_idx" ON "QuestTemplate"("locationId","isActive");
ALTER TABLE "QuestTemplate" ADD CONSTRAINT "QuestTemplate_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "QuestProgress" (
 "id" TEXT NOT NULL, "characterId" TEXT NOT NULL, "questId" TEXT NOT NULL, "status" TEXT NOT NULL,
 "completedAt" TIMESTAMP(3), CONSTRAINT "QuestProgress_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "QuestProgress_characterId_questId_key" ON "QuestProgress"("characterId","questId");
CREATE INDEX "QuestProgress_characterId_status_idx" ON "QuestProgress"("characterId","status");
ALTER TABLE "QuestProgress" ADD CONSTRAINT "QuestProgress_questId_fkey" FOREIGN KEY ("questId") REFERENCES "QuestTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "QuestAttempt" (
 "id" TEXT NOT NULL, "characterId" TEXT NOT NULL, "questId" TEXT NOT NULL, "status" TEXT NOT NULL,
 "startedAt" TIMESTAMP(3) NOT NULL, "completedAt" TIMESTAMP(3), "enemySnapshot" JSONB NOT NULL,
 "playerSnapshot" JSONB NOT NULL, "combatResult" JSONB,
 CONSTRAINT "QuestAttempt_pkey" PRIMARY KEY ("id"));
CREATE INDEX "QuestAttempt_characterId_questId_idx" ON "QuestAttempt"("characterId","questId");
CREATE INDEX "QuestAttempt_status_idx" ON "QuestAttempt"("status");
ALTER TABLE "QuestAttempt" ADD CONSTRAINT "QuestAttempt_questId_fkey" FOREIGN KEY ("questId") REFERENCES "QuestTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ExpeditionTemplate" (
 "id" TEXT NOT NULL, "locationId" TEXT NOT NULL, "name" TEXT NOT NULL, "slug" TEXT NOT NULL,
 "description" TEXT NOT NULL, "minLevel" INTEGER NOT NULL, "maxLevel" INTEGER NOT NULL,
 "encounterCount" INTEGER NOT NULL, "encounterIntervalSeconds" INTEGER NOT NULL,
 "allowedEnemyIds" JSONB NOT NULL, "allowedRanks" JSONB NOT NULL, "rankWeights" JSONB NOT NULL,
 "enemyLevelOffset" INTEGER NOT NULL DEFAULT 2, "rewards" JSONB NOT NULL, "completionBonus" JSONB NOT NULL,
 "isActive" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "ExpeditionTemplate_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "ExpeditionTemplate_slug_key" ON "ExpeditionTemplate"("slug");
CREATE INDEX "ExpeditionTemplate_locationId_isActive_idx" ON "ExpeditionTemplate"("locationId","isActive");
ALTER TABLE "ExpeditionTemplate" ADD CONSTRAINT "ExpeditionTemplate_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ExpeditionInstance" (
 "id" TEXT NOT NULL, "characterId" TEXT NOT NULL, "templateId" TEXT NOT NULL, "status" TEXT NOT NULL,
 "startedAt" TIMESTAMP(3) NOT NULL, "nextEncounterAt" TIMESTAMP(3), "completedAt" TIMESTAMP(3),
 "currentEncounterIndex" INTEGER NOT NULL DEFAULT 0, "seed" TEXT NOT NULL, "playerSnapshot" JSONB NOT NULL,
 "enemySnapshots" JSONB NOT NULL, "combatResults" JSONB NOT NULL, "currentHp" INTEGER NOT NULL,
 "rewardSummary" JSONB NOT NULL, CONSTRAINT "ExpeditionInstance_pkey" PRIMARY KEY ("id"));
CREATE INDEX "ExpeditionInstance_characterId_status_idx" ON "ExpeditionInstance"("characterId","status");
CREATE INDEX "ExpeditionInstance_nextEncounterAt_idx" ON "ExpeditionInstance"("nextEncounterAt");
ALTER TABLE "ExpeditionInstance" ADD CONSTRAINT "ExpeditionInstance_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ExpeditionTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ExpeditionEncounter" (
 "id" TEXT NOT NULL, "expeditionId" TEXT NOT NULL, "index" INTEGER NOT NULL, "scheduledAt" TIMESTAMP(3) NOT NULL,
 "resolvedAt" TIMESTAMP(3), "status" TEXT NOT NULL, "enemySnapshot" JSONB NOT NULL, "combatResult" JSONB,
 CONSTRAINT "ExpeditionEncounter_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "ExpeditionEncounter_expeditionId_index_key" ON "ExpeditionEncounter"("expeditionId","index");
CREATE INDEX "ExpeditionEncounter_scheduledAt_status_idx" ON "ExpeditionEncounter"("scheduledAt","status");
ALTER TABLE "ExpeditionEncounter" ADD CONSTRAINT "ExpeditionEncounter_expeditionId_fkey" FOREIGN KEY ("expeditionId") REFERENCES "ExpeditionInstance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ActivityQueueEntry" (
 "id" TEXT NOT NULL, "characterId" TEXT NOT NULL, "activityType" TEXT NOT NULL, "activityId" TEXT NOT NULL,
 "position" INTEGER NOT NULL, "status" TEXT NOT NULL, "scheduledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "startedAt" TIMESTAMP(3), "completedAt" TIMESTAMP(3),
 CONSTRAINT "ActivityQueueEntry_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "ActivityQueueEntry_characterId_position_key" ON "ActivityQueueEntry"("characterId","position");
CREATE INDEX "ActivityQueueEntry_characterId_status_position_idx" ON "ActivityQueueEntry"("characterId","status","position");

CREATE TABLE "ActivityRewardStorage" (
 "id" TEXT NOT NULL, "characterId" TEXT NOT NULL, "activityId" TEXT NOT NULL, "claimed" BOOLEAN NOT NULL DEFAULT false,
 "claimedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "ActivityRewardStorage_pkey" PRIMARY KEY ("id"));
CREATE INDEX "ActivityRewardStorage_characterId_claimed_idx" ON "ActivityRewardStorage"("characterId","claimed");

CREATE TABLE "ActivityReward" (
 "id" TEXT NOT NULL, "characterId" TEXT NOT NULL, "activityId" TEXT NOT NULL, "storageId" TEXT,
 "rewardType" TEXT NOT NULL, "itemInstanceId" TEXT, "xp" INTEGER NOT NULL DEFAULT 0, "gold" INTEGER NOT NULL DEFAULT 0,
 "quantity" INTEGER NOT NULL DEFAULT 1, "claimed" BOOLEAN NOT NULL DEFAULT false,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "ActivityReward_pkey" PRIMARY KEY ("id"));
CREATE INDEX "ActivityReward_characterId_claimed_idx" ON "ActivityReward"("characterId","claimed");
ALTER TABLE "ActivityReward" ADD CONSTRAINT "ActivityReward_storageId_fkey" FOREIGN KEY ("storageId") REFERENCES "ActivityRewardStorage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "Location" ("id","slug","name","description","minLevel","unlockRules","isActive","createdAt","updatedAt")
VALUES
 ('vesperfall','vesperfall','Vesperfall','A rain-blackened frontier of ruined halls.',1,'{"all":[{"type":"MIN_LEVEL","value":1}]}',true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
 ('mirewatch','mirewatch','Mirewatch','A marsh citadel beyond Vesperfall.',15,'{"all":[{"type":"QUEST_COMPLETED","questId":"travel-mirewatch"}]}',true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
