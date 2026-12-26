ALTER TABLE "ExpeditionTemplate"
ADD COLUMN "difficultyProfiles" JSONB;

ALTER TABLE "ExpeditionInstance"
ADD COLUMN "difficulty" TEXT NOT NULL DEFAULT 'NORMAL',
ADD COLUMN "configurationSnapshot" JSONB,
ADD COLUMN "retryOfExpeditionId" TEXT;

ALTER TABLE "ExpeditionInstance"
ADD CONSTRAINT "ExpeditionInstance_difficulty_check"
CHECK ("difficulty" IN ('EASY', 'NORMAL', 'HARD', 'VERY_HARD'));

ALTER TABLE "ExpeditionInstance"
ADD CONSTRAINT "ExpeditionInstance_retryOfExpeditionId_fkey"
FOREIGN KEY ("retryOfExpeditionId") REFERENCES "ExpeditionInstance"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "ExpeditionInstance_retryOfExpeditionId_idx"
ON "ExpeditionInstance"("retryOfExpeditionId");

ALTER TABLE "ActivityQueueEntry"
ADD COLUMN "difficulty" TEXT,
ADD COLUMN "configurationSnapshot" JSONB,
ADD COLUMN "retryOfExpeditionId" TEXT;

ALTER TABLE "ActivityQueueEntry"
ADD CONSTRAINT "ActivityQueueEntry_difficulty_check"
CHECK ("difficulty" IS NULL OR "difficulty" IN ('EASY', 'NORMAL', 'HARD', 'VERY_HARD'));

ALTER TABLE "ActivityQueueEntry"
ADD CONSTRAINT "ActivityQueueEntry_retryOfExpeditionId_fkey"
FOREIGN KEY ("retryOfExpeditionId") REFERENCES "ExpeditionInstance"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "ActivityQueueEntry_retryOfExpeditionId_key"
ON "ActivityQueueEntry"("retryOfExpeditionId");
