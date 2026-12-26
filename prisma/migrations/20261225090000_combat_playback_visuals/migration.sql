ALTER TABLE "ItemTemplate"
ADD COLUMN "imagePath" TEXT;

ALTER TABLE "EnemyTemplate"
ADD COLUMN "imagePath" TEXT,
ADD COLUMN "weaponImagePath" TEXT;
