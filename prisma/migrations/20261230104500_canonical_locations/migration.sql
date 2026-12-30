DO $$ BEGIN
  CREATE TYPE "LocationType" AS ENUM ('CITY', 'OUTPOST', 'WILDERNESS', 'HOSTILE_ZONE');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "Location"
  ADD COLUMN IF NOT EXISTS "lore" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "locationType" "LocationType" NOT NULL DEFAULT 'WILDERNESS',
  ADD COLUMN IF NOT EXISTS "navigationType" TEXT NOT NULL DEFAULT 'scene',
  ADD COLUMN IF NOT EXISTS "featureDestination" TEXT,
  ADD COLUMN IF NOT EXISTS "x" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "y" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "artwork" TEXT,
  ADD COLUMN IF NOT EXISTS "points" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS "displayOrder" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "recommendedMinLevel" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "recommendedMaxLevel" INTEGER,
  ADD COLUMN IF NOT EXISTS "initiallyUnlocked" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "CharacterLocationUnlock" (
  "id" TEXT NOT NULL,
  "characterId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CharacterLocationUnlock_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CharacterLocationUnlock_characterId_locationId_key"
  ON "CharacterLocationUnlock"("characterId", "locationId");
CREATE INDEX IF NOT EXISTS "CharacterLocationUnlock_locationId_idx"
  ON "CharacterLocationUnlock"("locationId");

ALTER TABLE "CharacterLocationUnlock"
  ADD CONSTRAINT "CharacterLocationUnlock_characterId_fkey"
  FOREIGN KEY ("characterId") REFERENCES "Character"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CharacterLocationUnlock_locationId_fkey"
  FOREIGN KEY ("locationId") REFERENCES "Location"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "CharacterLocationUnlock" ("id", "characterId", "locationId", "unlockedAt")
SELECT 'unlock-' || "Character"."id" || '-vesperfall', "Character"."id", "Location"."id", CURRENT_TIMESTAMP
FROM "Character"
JOIN "Location" ON "Location"."slug" = 'vesperfall'
ON CONFLICT ("characterId", "locationId") DO NOTHING;

INSERT INTO "CharacterLocationUnlock" ("id", "characterId", "locationId", "unlockedAt")
SELECT 'unlock-' || "Character"."id" || '-' || "Location"."slug", "Character"."id", "Location"."id", CURRENT_TIMESTAMP
FROM "Character"
JOIN "Location" ON "Location"."slug" = "Character"."currentLocationSlug"
ON CONFLICT ("characterId", "locationId") DO NOTHING;
