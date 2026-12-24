ALTER TABLE "QuestTemplate"
  ADD COLUMN "requiredLevel" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "objectives" JSONB NOT NULL DEFAULT '[]';

ALTER TABLE "QuestProgress"
  ADD COLUMN "progress" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "claimedAt" TIMESTAMP(3),
  ADD COLUMN "rewardStorageId" TEXT;

ALTER TABLE "ExpeditionInstance"
  ADD COLUMN "healingThreshold" DOUBLE PRECISION NOT NULL DEFAULT 0.4,
  ADD COLUMN "claimedAt" TIMESTAMP(3);

ALTER TABLE "ActivityQueueEntry"
  ADD COLUMN "resultId" TEXT,
  ADD COLUMN "rewardClaimedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "QuestProgress_rewardStorageId_key"
  ON "QuestProgress"("rewardStorageId");
CREATE UNIQUE INDEX "ActivityRewardStorage_characterId_activityId_key"
  ON "ActivityRewardStorage"("characterId", "activityId");
CREATE UNIQUE INDEX "ActivityReward_itemInstanceId_key"
  ON "ActivityReward"("itemInstanceId");
CREATE UNIQUE INDEX "ActivityQueueEntry_one_active_per_character_key"
  ON "ActivityQueueEntry"("characterId")
  WHERE "status" = 'ACTIVE';

ALTER TABLE "QuestProgress"
  ADD CONSTRAINT "QuestProgress_characterId_fkey"
  FOREIGN KEY ("characterId") REFERENCES "Character"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "QuestProgress_rewardStorageId_fkey"
  FOREIGN KEY ("rewardStorageId") REFERENCES "ActivityRewardStorage"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "QuestAttempt"
  ADD CONSTRAINT "QuestAttempt_characterId_fkey"
  FOREIGN KEY ("characterId") REFERENCES "Character"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ExpeditionInstance"
  ADD CONSTRAINT "ExpeditionInstance_characterId_fkey"
  FOREIGN KEY ("characterId") REFERENCES "Character"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ExpeditionInstance_healingThreshold_check"
  CHECK ("healingThreshold" >= 0 AND "healingThreshold" <= 1);

ALTER TABLE "ActivityQueueEntry"
  ADD CONSTRAINT "ActivityQueueEntry_characterId_fkey"
  FOREIGN KEY ("characterId") REFERENCES "Character"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ActivityQueueEntry_position_check"
  CHECK ("position" >= 0);

ALTER TABLE "ActivityRewardStorage"
  ADD CONSTRAINT "ActivityRewardStorage_characterId_fkey"
  FOREIGN KEY ("characterId") REFERENCES "Character"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ActivityReward"
  ADD CONSTRAINT "ActivityReward_characterId_fkey"
  FOREIGN KEY ("characterId") REFERENCES "Character"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ActivityReward_itemInstanceId_fkey"
  FOREIGN KEY ("itemInstanceId") REFERENCES "ItemInstance"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "ActivityReward_quantity_check"
  CHECK ("quantity" > 0);

CREATE TABLE "QuestEvent" (
  "id" TEXT NOT NULL,
  "characterId" TEXT NOT NULL,
  "sourceKey" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "metadata" JSONB,
  CONSTRAINT "QuestEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "QuestEvent_quantity_check" CHECK ("quantity" > 0),
  CONSTRAINT "QuestEvent_characterId_fkey"
    FOREIGN KEY ("characterId") REFERENCES "Character"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "QuestEvent_characterId_sourceKey_key"
  ON "QuestEvent"("characterId", "sourceKey");
CREATE INDEX "QuestEvent_characterId_eventType_targetId_idx"
  ON "QuestEvent"("characterId", "eventType", "targetId");
