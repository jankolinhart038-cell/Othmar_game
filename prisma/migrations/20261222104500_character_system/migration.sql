CREATE TYPE "Race" AS ENUM ('VALKOR', 'MORVATH');
CREATE TYPE "CharacterEventType" AS ENUM ('CHARACTER_CREATED', 'ATTRIBUTE_POINTS_ALLOCATED', 'XP_GRANTED', 'LEVEL_UP');

ALTER TABLE "Character" ADD COLUMN "race" "Race" NOT NULL DEFAULT 'VALKOR';
ALTER TABLE "Character" ADD COLUMN "xp" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Character" ADD COLUMN "strength" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "Character" ADD COLUMN "agility" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "Character" ADD COLUMN "intelligence" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "Character" ADD COLUMN "endurance" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "Character" ADD COLUMN "luck" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "Character" ADD COLUMN "unspentAttributePoints" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Character" ADD COLUMN "ashSeals" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Character" DROP COLUMN "health";
ALTER TABLE "Character" RENAME COLUMN "goldMinor" TO "goldMinor";
DROP INDEX "Character_userId_name_key";
CREATE UNIQUE INDEX "Character_userId_key" ON "Character"("userId");
CREATE UNIQUE INDEX "Character_name_key" ON "Character"("name");

CREATE TABLE "CharacterEvent" (
  "id" TEXT NOT NULL,
  "characterId" TEXT NOT NULL,
  "type" "CharacterEventType" NOT NULL,
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CharacterEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CharacterEvent_characterId_createdAt_idx" ON "CharacterEvent"("characterId", "createdAt");
ALTER TABLE "CharacterEvent" ADD CONSTRAINT "CharacterEvent_characterId_fkey"
FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;
