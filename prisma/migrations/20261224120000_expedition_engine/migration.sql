ALTER TABLE "Character"
  ADD COLUMN "currentLocationSlug" TEXT NOT NULL DEFAULT 'vesperfall';

ALTER TABLE "ExpeditionTemplate"
  ADD COLUMN "difficulty" TEXT NOT NULL DEFAULT 'NORMAL',
  ADD COLUMN "recommendedLevel" INTEGER,
  ADD COLUMN "enemyMinLevel" INTEGER,
  ADD COLUMN "enemyMaxLevel" INTEGER,
  ADD COLUMN "encounterDurationByRank" JSONB,
  ADD COLUMN "difficultyTimeMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 1,
  ADD COLUMN "completionBonusMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 1,
  ADD COLUMN "completionItemDrops" JSONB,
  ADD CONSTRAINT "ExpeditionTemplate_difficulty_check"
    CHECK ("difficulty" IN ('EASY', 'NORMAL', 'HARD', 'VERY_HARD')),
  ADD CONSTRAINT "ExpeditionTemplate_level_range_check"
    CHECK ("enemyMinLevel" IS NULL OR "enemyMaxLevel" IS NULL OR "enemyMinLevel" <= "enemyMaxLevel"),
  ADD CONSTRAINT "ExpeditionTemplate_difficultyTimeMultiplier_check"
    CHECK ("difficultyTimeMultiplier" > 0 AND "difficultyTimeMultiplier" <= 100),
  ADD CONSTRAINT "ExpeditionTemplate_completionBonusMultiplier_check"
    CHECK ("completionBonusMultiplier" >= 0 AND "completionBonusMultiplier" <= 100),
  ADD CONSTRAINT "ExpeditionTemplate_no_boss_rank_check"
    CHECK (NOT ("allowedRanks" @> '["BOSS"]'::jsonb));

ALTER TABLE "ExpeditionEncounter"
  ADD COLUMN "durationSeconds" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "ExpeditionEncounter_durationSeconds_check"
    CHECK ("durationSeconds" >= 0);

CREATE TABLE "ExpeditionOffer" (
  "id" TEXT NOT NULL,
  "characterId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "templateIds" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ExpeditionOffer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ExpeditionOffer_characterId_fkey"
    FOREIGN KEY ("characterId") REFERENCES "Character"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ExpeditionOffer_locationId_fkey"
    FOREIGN KEY ("locationId") REFERENCES "Location"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ExpeditionOffer_characterId_locationId_key"
  ON "ExpeditionOffer"("characterId", "locationId");
CREATE INDEX "ExpeditionOffer_expiresAt_idx"
  ON "ExpeditionOffer"("expiresAt");
