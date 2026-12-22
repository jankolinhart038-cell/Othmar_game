CREATE TYPE "ShopTransactionType" AS ENUM ('PURCHASE','SALE');

CREATE TABLE "ShopTransaction" (
 "id" TEXT NOT NULL,
 "characterId" TEXT NOT NULL,
 "type" "ShopTransactionType" NOT NULL,
 "operationKey" TEXT NOT NULL,
 "itemTemplateId" TEXT NOT NULL,
 "itemInstanceId" TEXT,
 "quantity" INTEGER NOT NULL DEFAULT 1,
 "amount" INTEGER NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "ShopTransaction_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ShopTransaction_operationKey_key" ON "ShopTransaction"("operationKey");
CREATE INDEX "ShopTransaction_characterId_createdAt_idx" ON "ShopTransaction"("characterId","createdAt");
CREATE INDEX "ShopTransaction_itemTemplateId_idx" ON "ShopTransaction"("itemTemplateId");
ALTER TABLE "ShopTransaction" ADD CONSTRAINT "ShopTransaction_characterId_fkey"
FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "ItemTemplate"
 ("id","slug","name","description","category","type","behavior","equipmentSlot","handType","stackable","maxStackSize","requiredLevel","baseStats","allowedAffixes","baseBuyPrice","baseSellPrice","active","createdAt","updatedAt")
VALUES
 ('iron-sword','iron-sword','Iron Sword','A plain tempered sword','WEAPON','Sword','EQUIPMENT','WEAPON','ONE_HANDED',false,1,1,'{"physicalDamage":12}','[{"stat":"strength","modifierType":"flat","weight":3,"min":1,"max":4},{"stat":"physicalDamage","modifierType":"flat","weight":2,"min":2,"max":6},{"stat":"criticalChance","modifierType":"percent_add","weight":2,"min":0.01,"max":0.04},{"stat":"agility","modifierType":"flat","weight":1,"min":1,"max":3}]',120,60,true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
 ('iron-helm','iron-helm','Iron Helm','A dented iron helm','ARMOR','Helmet','EQUIPMENT','HELMET',NULL,false,1,1,'{"armor":8}','[{"stat":"endurance","modifierType":"flat","weight":3,"min":1,"max":4},{"stat":"armor","modifierType":"flat","weight":3,"min":1,"max":5},{"stat":"damageMitigation","modifierType":"percent_add","weight":1,"min":0.01,"max":0.03},{"stat":"luck","modifierType":"flat","weight":1,"min":1,"max":3}]',90,45,true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
 ('health-potion','health-potion','Crimson Tonic','A stackable restorative tonic','CONSUMABLE','Potion','CONSUMABLE',NULL,NULL,true,10,1,'{}','[]',20,8,true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
