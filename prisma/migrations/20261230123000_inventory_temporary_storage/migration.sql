CREATE TABLE "TemporaryStorageItem" (
  "id" TEXT NOT NULL,
  "characterId" TEXT NOT NULL,
  "itemInstanceId" TEXT NOT NULL,
  "depositedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "claimedAt" TIMESTAMP(3),
  CONSTRAINT "TemporaryStorageItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TemporaryStorageItem_itemInstanceId_key"
  ON "TemporaryStorageItem"("itemInstanceId");
CREATE INDEX "TemporaryStorageItem_characterId_expiresAt_idx"
  ON "TemporaryStorageItem"("characterId", "expiresAt");

ALTER TABLE "TemporaryStorageItem"
  ADD CONSTRAINT "TemporaryStorageItem_characterId_fkey"
  FOREIGN KEY ("characterId") REFERENCES "Character"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "TemporaryStorageItem_itemInstanceId_fkey"
  FOREIGN KEY ("itemInstanceId") REFERENCES "ItemInstance"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Notification" (
  "id" TEXT NOT NULL,
  "characterId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "itemInstanceId" TEXT,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deliveredAt" TIMESTAMP(3),
  "readAt" TIMESTAMP(3),
  CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Notification_characterId_type_itemInstanceId_key"
  ON "Notification"("characterId", "type", "itemInstanceId");
CREATE INDEX "Notification_characterId_dueAt_deliveredAt_idx"
  ON "Notification"("characterId", "dueAt", "deliveredAt");

ALTER TABLE "Notification"
  ADD CONSTRAINT "Notification_characterId_fkey"
  FOREIGN KEY ("characterId") REFERENCES "Character"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
