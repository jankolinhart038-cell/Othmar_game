CREATE TYPE "MerchantCategory" AS ENUM ('BLACKSMITH', 'ALCHEMIST', 'SPECIAL');
ALTER TYPE "ShopTransactionType" ADD VALUE IF NOT EXISTS 'REROLL';

ALTER TABLE "Location"
  ADD COLUMN "lootMinLevel" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "lootMaxLevel" INTEGER NOT NULL DEFAULT 100;

CREATE TABLE "Merchant" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "category" "MerchantCategory" NOT NULL,
  "locationId" TEXT NOT NULL,
  "itemPool" JSONB NOT NULL,
  "rarityWeights" JSONB NOT NULL,
  "rarityCaps" JSONB NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "Merchant_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Merchant_slug_key" ON "Merchant"("slug");
CREATE INDEX "Merchant_locationId_category_isActive_idx" ON "Merchant"("locationId","category","isActive");
ALTER TABLE "Merchant"
  ADD CONSTRAINT "Merchant_locationId_fkey"
  FOREIGN KEY ("locationId") REFERENCES "Location"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MerchantStock" (
  "id" TEXT NOT NULL,
  "characterId" TEXT NOT NULL,
  "merchantId" TEXT NOT NULL,
  "cycleKey" INTEGER NOT NULL,
  "offers" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MerchantStock_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MerchantStock_characterId_merchantId_cycleKey_key"
  ON "MerchantStock"("characterId","merchantId","cycleKey");
CREATE INDEX "MerchantStock_merchantId_cycleKey_idx" ON "MerchantStock"("merchantId","cycleKey");
ALTER TABLE "MerchantStock"
  ADD CONSTRAINT "MerchantStock_characterId_fkey"
  FOREIGN KEY ("characterId") REFERENCES "Character"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MerchantStock_merchantId_fkey"
  FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MerchantRerollState" (
  "id" TEXT NOT NULL,
  "characterId" TEXT NOT NULL,
  "merchantId" TEXT NOT NULL,
  "cycleKey" INTEGER NOT NULL,
  "rerollCount" INTEGER NOT NULL DEFAULT 0,
  "rarityCapState" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "MerchantRerollState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MerchantRerollState_characterId_merchantId_cycleKey_key"
  ON "MerchantRerollState"("characterId","merchantId","cycleKey");
ALTER TABLE "MerchantRerollState"
  ADD CONSTRAINT "MerchantRerollState_characterId_fkey"
  FOREIGN KEY ("characterId") REFERENCES "Character"("id")
  ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MerchantRerollState_merchantId_fkey"
  FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CharacterElixirCooldown" (
  "characterId" TEXT NOT NULL,
  "elixirType" TEXT NOT NULL,
  "cooldownUntil" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CharacterElixirCooldown_pkey" PRIMARY KEY ("characterId","elixirType")
);
ALTER TABLE "CharacterElixirCooldown"
  ADD CONSTRAINT "CharacterElixirCooldown_characterId_fkey"
  FOREIGN KEY ("characterId") REFERENCES "Character"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
