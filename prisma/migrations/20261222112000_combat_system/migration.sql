CREATE TABLE "CombatRecord" (
 "id" TEXT NOT NULL,
 "combatType" TEXT NOT NULL,
 "status" TEXT NOT NULL,
 "seed" TEXT NOT NULL,
 "winnerId" TEXT,
 "loserId" TEXT,
 "totalTurns" INTEGER NOT NULL,
 "snapshots" JSONB NOT NULL,
 "finalStates" JSONB NOT NULL,
 "combatLog" JSONB NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "CombatRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CombatRecord_combatType_createdAt_idx" ON "CombatRecord"("combatType","createdAt");
CREATE INDEX "CombatRecord_winnerId_idx" ON "CombatRecord"("winnerId");
