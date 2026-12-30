ALTER TABLE "Character"
  ADD COLUMN "currentHp" INTEGER NOT NULL DEFAULT 180;

UPDATE "Character"
SET "currentHp" = 100 + "endurance" * 8;
