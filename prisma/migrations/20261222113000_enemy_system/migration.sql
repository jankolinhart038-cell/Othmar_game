CREATE TYPE "EnemyRank" AS ENUM ('NORMAL','ELITE','BOSS');
CREATE TYPE "EnemyArchetype" AS ENUM ('BEAST','WARRIOR','TANK','ASSASSIN','MAGE','GUARDIAN','BALANCED');
CREATE TYPE "EnemyAttackType" AS ENUM ('PHYSICAL','MAGICAL');

ALTER TABLE "CombatRecord" ADD COLUMN "rewardClaimed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CombatRecord" ADD COLUMN "claimedAt" TIMESTAMP(3);

CREATE TABLE "EnemyTemplate" (
 "id" TEXT NOT NULL,
 "name" TEXT NOT NULL,
 "slug" TEXT NOT NULL,
 "description" TEXT NOT NULL,
 "rank" "EnemyRank" NOT NULL,
 "archetype" "EnemyArchetype" NOT NULL,
 "attackType" "EnemyAttackType" NOT NULL,
 "minLevel" INTEGER NOT NULL,
 "maxLevel" INTEGER NOT NULL,
 "statOverrides" JSONB NOT NULL,
 "rewardOverrides" JSONB NOT NULL,
 "difficulty" INTEGER NOT NULL DEFAULT 1,
 "version" INTEGER NOT NULL DEFAULT 1,
 "isActive" BOOLEAN NOT NULL DEFAULT true,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "EnemyTemplate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EnemyTemplate_slug_key" ON "EnemyTemplate"("slug");
CREATE INDEX "EnemyTemplate_rank_isActive_idx" ON "EnemyTemplate"("rank","isActive");
CREATE INDEX "EnemyTemplate_archetype_isActive_idx" ON "EnemyTemplate"("archetype","isActive");

CREATE TABLE "EnemyTemplateEvent" (
 "id" TEXT NOT NULL,
 "templateId" TEXT NOT NULL,
 "action" TEXT NOT NULL,
 "payload" JSONB,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "EnemyTemplateEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EnemyTemplateEvent_templateId_createdAt_idx" ON "EnemyTemplateEvent"("templateId","createdAt");
ALTER TABLE "EnemyTemplateEvent" ADD CONSTRAINT "EnemyTemplateEvent_templateId_fkey"
FOREIGN KEY ("templateId") REFERENCES "EnemyTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "EnemyTemplate"
 ("id","name","slug","description","rank","archetype","attackType","minLevel","maxLevel","statOverrides","rewardOverrides","difficulty","version","isActive","createdAt","updatedAt")
 VALUES
 ('corrupted-wolf','Corrupted Wolf','corrupted-wolf','A gaunt beast marked by the ash.','NORMAL','BEAST','PHYSICAL',1,30,'{}','{}',1,1,true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
 ('alpha-wolf','Alpha Wolf','alpha-wolf','A powerful leader of the ash-stricken pack.','ELITE','BEAST','PHYSICAL',5,50,'{}','{}',3,1,true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
 ('lord-of-haze','Lord of the Haze','lord-of-haze','A stationary boss entity awaiting encounter integration.','BOSS','MAGE','MAGICAL',20,100,
 '{"maxHp":800,"minDamage":25,"maxDamage":38,"armor":80,"magicalDefense":120,"evadeChance":0.05,"criticalChance":0.12,"criticalDamageMultiplier":1.5,"damageMitigation":0.08}',
 '{"xpReward":5000,"goldReward":2500}',8,1,true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
