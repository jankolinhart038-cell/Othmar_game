ALTER TABLE "Character"
ALTER COLUMN "ashSeals" TYPE BIGINT
USING "ashSeals"::BIGINT;

ALTER TABLE "QuestTemplate"
ADD COLUMN "ashRewardMin" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "ashRewardMax" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "isFinalLocationQuest" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ActivityReward"
ADD COLUMN "ashSeals" BIGINT NOT NULL DEFAULT 0;

ALTER TABLE "ActivityQueueEntry"
ADD COLUMN "reservedEnergy" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "energyDayKey" TEXT,
ADD COLUMN "energyConsumed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "energyRefunded" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "AshSealTransaction" (
    "id" TEXT NOT NULL,
    "characterId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "balanceBefore" BIGINT NOT NULL,
    "balanceAfter" BIGINT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceReference" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AshSealTransaction_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AshSealTransaction_characterId_fkey"
      FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AshSealTransaction_characterId_idempotencyKey_key"
ON "AshSealTransaction"("characterId", "idempotencyKey");
CREATE INDEX "AshSealTransaction_characterId_createdAt_idx"
ON "AshSealTransaction"("characterId", "createdAt");
CREATE INDEX "AshSealTransaction_sourceType_createdAt_idx"
ON "AshSealTransaction"("sourceType", "createdAt");

CREATE TABLE "CharacterExpeditionEnergy" (
    "characterId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "available" INTEGER NOT NULL DEFAULT 100,
    "consumed" INTEGER NOT NULL DEFAULT 0,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "refreshCount" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CharacterExpeditionEnergy_pkey" PRIMARY KEY ("characterId", "dayKey"),
    CONSTRAINT "CharacterExpeditionEnergy_characterId_fkey"
      FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "CharacterExpeditionEnergy_dayKey_idx"
ON "CharacterExpeditionEnergy"("dayKey");

INSERT INTO "AshSealTransaction"
  ("id","characterId","direction","amount","balanceBefore","balanceAfter","sourceType","sourceReference","idempotencyKey","metadata","createdAt")
SELECT
  "id",
  "characterId",
  'SPEND',
  ("currencyBefore" - "currencyAfter")::BIGINT,
  "currencyBefore"::BIGINT,
  "currencyAfter"::BIGINT,
  'MERCHANT_REROLL',
  "id",
  'backfill-reroll:' || "id",
  '{"backfilledFrom":"ShopTransaction"}'::JSONB,
  "createdAt"
FROM "ShopTransaction"
WHERE "type" = 'REROLL'
  AND "currencyBefore" IS NOT NULL
  AND "currencyAfter" IS NOT NULL
  AND "currencyBefore" >= "currencyAfter"
ON CONFLICT ("characterId", "idempotencyKey") DO NOTHING;
