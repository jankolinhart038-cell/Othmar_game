ALTER TABLE "ItemTemplate"
  ADD COLUMN "damageType" TEXT,
  ADD COLUMN "primaryAttribute" TEXT,
  ADD COLUMN "minDamage" INTEGER,
  ADD COLUMN "maxDamage" INTEGER,
  ADD COLUMN "healingEffect" INTEGER;

UPDATE "ItemTemplate"
SET "damageType" = 'PHYSICAL', "primaryAttribute" = 'strength',
    "minDamage" = 24, "maxDamage" = 34
WHERE "slug" = 'iron-sword';
UPDATE "ItemTemplate"
SET "healingEffect" = 25
WHERE "slug" = 'health-potion';

ALTER TABLE "ItemTemplate"
  ADD CONSTRAINT "ItemTemplate_requiredLevel_check" CHECK ("requiredLevel" >= 1),
  ADD CONSTRAINT "ItemTemplate_maxStackSize_check" CHECK ("maxStackSize" >= 1),
  ADD CONSTRAINT "ItemTemplate_prices_check" CHECK ("baseBuyPrice" >= 0 AND "baseSellPrice" >= 0);

ALTER TABLE "ItemInstance"
  ADD COLUMN "ownerCharacterId" TEXT;

UPDATE "ItemInstance" ii
SET "ownerCharacterId" = inv."characterId"
FROM "InventoryEntry" ie
JOIN "Inventory" inv ON inv."id" = ie."inventoryId"
WHERE ie."itemInstanceId" = ii."id";

UPDATE "ItemInstance" ii
SET "ownerCharacterId" = ce."characterId"
FROM "CharacterEquipment" ce
WHERE ce."itemInstanceId" = ii."id";

ALTER TABLE "ItemInstance"
  ADD CONSTRAINT "ItemInstance_ownerCharacterId_fkey"
  FOREIGN KEY ("ownerCharacterId") REFERENCES "Character"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "ItemInstance_ownerCharacterId_idx"
  ON "ItemInstance"("ownerCharacterId");

ALTER TABLE "InventoryEntry"
  DROP CONSTRAINT IF EXISTS "InventoryEntry_inventoryId_itemInstanceId_key";
DROP INDEX IF EXISTS "InventoryEntry_inventoryId_itemInstanceId_key";
CREATE UNIQUE INDEX "InventoryEntry_itemInstanceId_key"
  ON "InventoryEntry"("itemInstanceId");

ALTER TABLE "InventoryEntry"
  ADD CONSTRAINT "InventoryEntry_quantity_check" CHECK ("quantity" >= 1);

ALTER TABLE "Inventory"
  ADD CONSTRAINT "Inventory_capacity_check" CHECK ("capacity" >= 0);

ALTER TABLE "Character"
  ADD CONSTRAINT "Character_goldMinor_check" CHECK ("goldMinor" >= 0);

ALTER TABLE "ShopTransaction"
  ADD CONSTRAINT "ShopTransaction_amount_check" CHECK ("amount" >= 0),
  ADD CONSTRAINT "ShopTransaction_quantity_check" CHECK ("quantity" >= 1),
  ADD CONSTRAINT "ShopTransaction_itemTemplateId_fkey"
  FOREIGN KEY ("itemTemplateId") REFERENCES "ItemTemplate"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION validate_inventory_entry()
RETURNS TRIGGER AS $$
DECLARE
  inv_capacity INTEGER;
  inv_character_id TEXT;
  owner_character_id TEXT;
  template_stackable BOOLEAN;
  template_max_stack INTEGER;
BEGIN
  IF NEW."quantity" < 1 THEN
    RAISE EXCEPTION 'Inventory quantity must be positive';
  END IF;

  SELECT i."capacity", i."characterId"
  INTO inv_capacity, inv_character_id
  FROM "Inventory" i
  WHERE i."id" = NEW."inventoryId";

  IF inv_capacity IS NULL THEN
    RAISE EXCEPTION 'Inventory does not exist';
  END IF;
  IF NEW."slotIndex" < 0 OR NEW."slotIndex" >= inv_capacity THEN
    RAISE EXCEPTION 'Inventory slot is outside capacity';
  END IF;
  IF (SELECT COUNT(*) FROM "InventoryEntry"
      WHERE "inventoryId" = NEW."inventoryId"
        AND ("id" <> NEW."id" OR TG_OP = 'INSERT')) >= inv_capacity THEN
    RAISE EXCEPTION 'Inventory capacity exceeded';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "CharacterEquipment"
    WHERE "itemInstanceId" = NEW."itemInstanceId"
  ) THEN
    RAISE EXCEPTION 'Item instance cannot be in inventory and equipment';
  END IF;

  SELECT ii."ownerCharacterId", it."stackable", it."maxStackSize"
  INTO owner_character_id, template_stackable, template_max_stack
  FROM "ItemInstance" ii
  JOIN "ItemTemplate" it ON it."id" = ii."templateId"
  WHERE ii."id" = NEW."itemInstanceId";

  IF template_stackable IS NULL THEN
    RAISE EXCEPTION 'Item instance or template does not exist';
  END IF;
  IF owner_character_id IS NOT NULL AND owner_character_id <> inv_character_id THEN
    RAISE EXCEPTION 'Item owner does not match inventory owner';
  END IF;
  IF NOT template_stackable AND NEW."quantity" <> 1 THEN
    RAISE EXCEPTION 'Non-stackable item quantity must be one';
  END IF;
  IF template_stackable AND NEW."quantity" > template_max_stack THEN
    RAISE EXCEPTION 'Inventory stack exceeds template maximum';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS inventory_entry_validate ON "InventoryEntry";
CREATE TRIGGER inventory_entry_validate
BEFORE INSERT OR UPDATE ON "InventoryEntry"
FOR EACH ROW EXECUTE FUNCTION validate_inventory_entry();

CREATE OR REPLACE FUNCTION validate_character_equipment()
RETURNS TRIGGER AS $$
DECLARE
  owner_character_id TEXT;
  template_slot "EquipmentSlot";
  template_behavior "ItemBehavior";
  template_category "ItemCategory";
  template_required_level INTEGER;
  character_level INTEGER;
BEGIN
  SELECT ii."ownerCharacterId", it."equipmentSlot", it."behavior",
         it."category", it."requiredLevel"
  INTO owner_character_id, template_slot, template_behavior,
       template_category, template_required_level
  FROM "ItemInstance" ii
  JOIN "ItemTemplate" it ON it."id" = ii."templateId"
  WHERE ii."id" = NEW."itemInstanceId";

  IF template_slot IS NULL THEN
    RAISE EXCEPTION 'Item is not equipment';
  END IF;
  IF template_behavior <> 'EQUIPMENT' THEN
    RAISE EXCEPTION 'Item behavior is not equipment';
  END IF;
  IF template_slot <> NEW."slot" THEN
    RAISE EXCEPTION 'Item is incompatible with equipment slot';
  END IF;
  IF owner_character_id IS NOT NULL AND owner_character_id <> NEW."characterId" THEN
    RAISE EXCEPTION 'Item owner does not match equipped character';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "InventoryEntry"
    WHERE "itemInstanceId" = NEW."itemInstanceId"
  ) THEN
    RAISE EXCEPTION 'Item instance cannot be in inventory and equipment';
  END IF;
  SELECT "level" INTO character_level
  FROM "Character"
  WHERE "id" = NEW."characterId";
  IF character_level IS NULL THEN
    RAISE EXCEPTION 'Character does not exist';
  END IF;
  IF template_required_level > character_level THEN
    RAISE EXCEPTION 'Character level is insufficient';
  END IF;
  IF template_category = 'OFF_HAND' AND NEW."slot" <> 'OFF_HAND' THEN
    RAISE EXCEPTION 'Invalid off-hand equipment';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS character_equipment_validate ON "CharacterEquipment";
CREATE TRIGGER character_equipment_validate
BEFORE INSERT OR UPDATE ON "CharacterEquipment"
FOR EACH ROW EXECUTE FUNCTION validate_character_equipment();
