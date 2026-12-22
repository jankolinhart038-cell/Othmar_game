CREATE OR REPLACE FUNCTION validate_inventory_capacity()
RETURNS TRIGGER AS $$
DECLARE
  occupied_count INTEGER;
  max_slot INTEGER;
BEGIN
  IF NEW."capacity" < 0 THEN
    RAISE EXCEPTION 'Inventory capacity cannot be negative';
  END IF;

  SELECT COUNT(*), COALESCE(MAX("slotIndex"), -1)
  INTO occupied_count, max_slot
  FROM "InventoryEntry"
  WHERE "inventoryId" = NEW."id";

  IF occupied_count > NEW."capacity" THEN
    RAISE EXCEPTION 'Inventory capacity cannot be below occupied entries';
  END IF;
  IF max_slot >= NEW."capacity" THEN
    RAISE EXCEPTION 'Inventory capacity cannot exclude existing slot indexes';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS inventory_capacity_validate ON "Inventory";
CREATE TRIGGER inventory_capacity_validate
BEFORE UPDATE ON "Inventory"
FOR EACH ROW EXECUTE FUNCTION validate_inventory_capacity();
