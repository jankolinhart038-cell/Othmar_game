CREATE TYPE "ItemCategory" AS ENUM ('WEAPON','OFF_HAND','ARMOR','SPECIAL','CONSUMABLE');
CREATE TYPE "ItemBehavior" AS ENUM ('EQUIPMENT','CONSUMABLE');
CREATE TYPE "EquipmentSlot" AS ENUM ('HELMET','CHEST','WEAPON','OFF_HAND','PANTS','GLOVES','BOOTS','SPECIAL_1','SPECIAL_2','SPECIAL_3');
CREATE TYPE "HandType" AS ENUM ('ONE_HANDED','TWO_HANDED');
CREATE TYPE "ItemRarity" AS ENUM ('COMMON','UNCOMMON','RARE','EPIC','LEGENDARY');

CREATE TABLE "ItemTemplate" (
 "id" TEXT NOT NULL,
 "slug" TEXT NOT NULL,
 "name" TEXT NOT NULL,
 "description" TEXT NOT NULL,
 "category" "ItemCategory" NOT NULL,
 "type" TEXT NOT NULL,
 "behavior" "ItemBehavior" NOT NULL,
 "equipmentSlot" "EquipmentSlot",
 "handType" "HandType",
 "stackable" BOOLEAN NOT NULL DEFAULT false,
 "maxStackSize" INTEGER NOT NULL DEFAULT 1,
 "requiredLevel" INTEGER NOT NULL DEFAULT 1,
 "baseStats" JSONB NOT NULL,
 "allowedAffixes" JSONB NOT NULL,
 "baseBuyPrice" INTEGER NOT NULL,
 "baseSellPrice" INTEGER NOT NULL,
 "active" BOOLEAN NOT NULL DEFAULT true,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "ItemTemplate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ItemTemplate_slug_key" ON "ItemTemplate"("slug");
CREATE INDEX "ItemTemplate_category_active_idx" ON "ItemTemplate"("category","active");
CREATE INDEX "ItemTemplate_equipmentSlot_idx" ON "ItemTemplate"("equipmentSlot");

CREATE TABLE "ItemInstance" (
 "id" TEXT NOT NULL,
 "templateId" TEXT NOT NULL,
 "rarity" "ItemRarity" NOT NULL,
 "itemLevel" INTEGER NOT NULL,
 "generatedBaseStats" JSONB NOT NULL,
 "generatedAffixes" JSONB NOT NULL,
 "generationSeed" TEXT NOT NULL,
 "generationMetadata" JSONB NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "ItemInstance_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ItemInstance_templateId_rarity_idx" ON "ItemInstance"("templateId","rarity");
CREATE INDEX "ItemInstance_itemLevel_idx" ON "ItemInstance"("itemLevel");
ALTER TABLE "ItemInstance" ADD CONSTRAINT "ItemInstance_templateId_fkey"
FOREIGN KEY ("templateId") REFERENCES "ItemTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "Inventory" (
 "id" TEXT NOT NULL,
 "characterId" TEXT NOT NULL,
 "capacity" INTEGER NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "Inventory_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Inventory_characterId_key" ON "Inventory"("characterId");
ALTER TABLE "Inventory" ADD CONSTRAINT "Inventory_characterId_fkey"
FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "InventoryEntry" (
 "id" TEXT NOT NOT NULL,
 "inventoryId" TEXT NOT NULL,
 "itemInstanceId" TEXT NOT NULL,
 "quantity" INTEGER NOT NULL DEFAULT 1,
 "slotIndex" INTEGER NOT NULL,
 CONSTRAINT "InventoryEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InventoryEntry_inventoryId_slotIndex_key" ON "InventoryEntry"("inventoryId","slotIndex");
CREATE UNIQUE INDEX "InventoryEntry_inventoryId_itemInstanceId_key" ON "InventoryEntry"("inventoryId","itemInstanceId");
CREATE INDEX "InventoryEntry_itemInstanceId_idx" ON "InventoryEntry"("itemInstanceId");
ALTER TABLE "InventoryEntry" ADD CONSTRAINT "InventoryEntry_inventoryId_fkey"
FOREIGN KEY ("inventoryId") REFERENCES "Inventory"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InventoryEntry" ADD CONSTRAINT "InventoryEntry_itemInstanceId_fkey"
FOREIGN KEY ("itemInstanceId") REFERENCES "ItemInstance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "CharacterEquipment" (
 "id" TEXT NOT NULL,
 "characterId" TEXT NOT NULL,
 "slot" "EquipmentSlot" NOT NULL,
 "itemInstanceId" TEXT NOT NULL,
 CONSTRAINT "CharacterEquipment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CharacterEquipment_itemInstanceId_key" ON "CharacterEquipment"("itemInstanceId");
CREATE UNIQUE INDEX "CharacterEquipment_characterId_slot_key" ON "CharacterEquipment"("characterId","slot");
CREATE INDEX "CharacterEquipment_characterId_idx" ON "CharacterEquipment"("characterId");
ALTER TABLE "CharacterEquipment" ADD CONSTRAINT "CharacterEquipment_characterId_fkey"
FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CharacterEquipment" ADD CONSTRAINT "CharacterEquipment_itemInstanceId_fkey"
FOREIGN KEY ("itemInstanceId") REFERENCES "ItemInstance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
