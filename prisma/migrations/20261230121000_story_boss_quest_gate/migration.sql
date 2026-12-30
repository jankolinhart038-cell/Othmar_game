ALTER TABLE "EnemyTemplate"
  ADD COLUMN "storyQuestSlug" TEXT;

CREATE INDEX "EnemyTemplate_storyQuestSlug_idx"
  ON "EnemyTemplate"("storyQuestSlug");
