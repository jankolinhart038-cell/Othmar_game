DROP INDEX IF EXISTS "ActivityQueueEntry_one_active_per_character_key";

CREATE UNIQUE INDEX "ActivityQueueEntry_characterId_activityType_active_key"
  ON "ActivityQueueEntry"("characterId", "activityType")
  WHERE "status" = 'ACTIVE';
