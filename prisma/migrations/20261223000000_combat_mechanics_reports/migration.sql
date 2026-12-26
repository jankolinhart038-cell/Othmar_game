ALTER TABLE "EnemyTemplate"
  ADD COLUMN "abilities" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "bossPhases" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "locationSlug" TEXT,
  ADD COLUMN "isStoryBoss" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "failureCooldownSeconds" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "EnemyTemplate_failureCooldownSeconds_check"
    CHECK ("failureCooldownSeconds" >= 0);

ALTER TABLE "CombatRecord"
  ADD COLUMN "characterId" TEXT,
  ADD COLUMN "encounterType" TEXT NOT NULL DEFAULT 'LEGACY',
  ADD COLUMN "encounterId" TEXT,
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "enemyTemplateId" TEXT,
  ADD COLUMN "rewards" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "CombatRecord" AS report
SET "characterId" = (
  SELECT character."id"
  FROM jsonb_array_elements(report."snapshots") WITH ORDINALITY AS snapshot(value, ordinal)
  JOIN "Character" AS character ON character."id" = snapshot.value ->> 'id'
  ORDER BY snapshot.ordinal
  LIMIT 1
)
WHERE report."characterId" IS NULL;

CREATE UNIQUE INDEX "CombatRecord_encounterId_key"
  ON "CombatRecord"("encounterId");
CREATE UNIQUE INDEX "CombatRecord_characterId_idempotencyKey_key"
  ON "CombatRecord"("characterId", "idempotencyKey");
CREATE INDEX "CombatRecord_characterId_completedAt_idx"
  ON "CombatRecord"("characterId", "completedAt");
CREATE INDEX "CombatRecord_enemyTemplateId_idx"
  ON "CombatRecord"("enemyTemplateId");

ALTER TABLE "CombatRecord"
  ADD CONSTRAINT "CombatRecord_characterId_fkey"
  FOREIGN KEY ("characterId") REFERENCES "Character"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "BossEncounterState" (
  "id" TEXT NOT NULL,
  "characterId" TEXT NOT NULL,
  "enemyTemplateId" TEXT NOT NULL,
  "defeatedAt" TIMESTAMP(3),
  "cooldownUntil" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BossEncounterState_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BossEncounterState_characterId_fkey"
    FOREIGN KEY ("characterId") REFERENCES "Character"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "BossEncounterState_enemyTemplateId_fkey"
    FOREIGN KEY ("enemyTemplateId") REFERENCES "EnemyTemplate"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "BossEncounterState_characterId_enemyTemplateId_key"
  ON "BossEncounterState"("characterId", "enemyTemplateId");
CREATE INDEX "BossEncounterState_enemyTemplateId_defeatedAt_idx"
  ON "BossEncounterState"("enemyTemplateId", "defeatedAt");

CREATE FUNCTION reject_combat_report_update() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Combat reports are immutable';
END;
$$;

CREATE TRIGGER "CombatRecord_immutable_update"
  BEFORE UPDATE ON "CombatRecord"
  FOR EACH ROW EXECUTE FUNCTION reject_combat_report_update();
