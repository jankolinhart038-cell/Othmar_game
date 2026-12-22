ALTER TABLE "ShopTransaction"
  ADD COLUMN "currencyBefore" INTEGER,
  ADD COLUMN "currencyAfter" INTEGER,
  ADD COLUMN "templateSnapshot" JSONB,
  ADD COLUMN "itemSnapshot" JSONB,
  ADD COLUMN "parametersSnapshot" JSONB;

UPDATE "ShopTransaction" st
SET "templateSnapshot" = jsonb_build_object(
      'id', it."id", 'slug', it."slug", 'name', it."name",
      'category', it."category", 'type', it."type",
      'baseBuyPrice', it."baseBuyPrice", 'baseSellPrice', it."baseSellPrice",
      'requiredLevel', it."requiredLevel"
    )
FROM "ItemTemplate" it
WHERE it."id" = st."itemTemplateId";

UPDATE "ShopTransaction"
SET "templateSnapshot" = '{}'::jsonb
WHERE "templateSnapshot" IS NULL;

UPDATE "ShopTransaction" st
SET "itemSnapshot" = jsonb_build_object(
      'id', ii."id", 'templateId', ii."templateId",
      'rarity', ii."rarity", 'itemLevel', ii."itemLevel",
      'generatedBaseStats', ii."generatedBaseStats",
      'generatedAffixes', ii."generatedAffixes"
    )
FROM "ItemInstance" ii
WHERE ii."id" = st."itemInstanceId";

UPDATE "ShopTransaction"
SET "parametersSnapshot" = '{}'::jsonb
WHERE "parametersSnapshot" IS NULL;

ALTER TABLE "ShopTransaction"
  ALTER COLUMN "templateSnapshot" SET NOT NULL,
  ALTER COLUMN "parametersSnapshot" SET NOT NULL,
  ALTER COLUMN "itemTemplateId" DROP NOT NULL;

ALTER TABLE "ShopTransaction"
  DROP CONSTRAINT IF EXISTS "ShopTransaction_itemTemplateId_fkey";

ALTER TABLE "ShopTransaction"
  ADD CONSTRAINT "ShopTransaction_itemTemplateId_fkey"
  FOREIGN KEY ("itemTemplateId") REFERENCES "ItemTemplate"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
