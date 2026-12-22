# Item System v1.0

## Architecture

The Item feature owns item templates, item instances, generation, inventories, equipment and basic NPC shop operations. Character data and gold remain owned by the Character System. Item code consumes character DTOs and never changes character attributes directly.

## Templates and instances

`ItemTemplate` is the reusable definition: identity, category, type, behavior, slot, hand type, stacking, level requirement, base stats, allowed affixes and NPC prices.

`ItemInstance` is a generated owned item: rarity, item level, generated base stats, generated affixes, seed and generation metadata. Generated values are persisted with the instance and are not recalculated when inventory is loaded.

## Categories and slots

Categories are weapon, off-hand, armor, special and consumable. Behavior is equipment or consumable. Equipment uses helmet, chest, weapon, off-hand, pants, gloves, boots and Special 1–3 slots. One-handed weapons use weapon plus off-hand; two-handed weapons block off-hand.

## Rarity and affixes

Common, Uncommon, Rare, Epic and Legendary grant 0, 1, 2, 3 and 4 affixes. Affixes are selected without repetition from template-controlled definitions and supported stat identifiers. Modifier types are flat, percent-add or percent-mult.

## Scaling

The provisional rarity multipliers and item-level scaling are centralized in `domain/config.ts` and `domain/generator.ts`. They are explicitly provisional balancing parameters, not final values.

## Drop levels

The future area system supplies an area range. An item level is generated from the intersection of `[areaMin, areaMax]` and `[characterLevel - 2, characterLevel + 2]`. A missing intersection raises a domain error.

## Inventory

Each equipment item is a separate instance. Consumables may stack and split or merge within a configurable capacity. Inventory operations are server validated.

## Equipment

Items must match their template slot and required level. Replacing equipment returns the previous item to inventory. Two-handed weapons return an occupied off-hand item and reject the operation if no inventory space remains.

## NPC shop

The shop provides server-owned template prices. Purchase validates price, gold and inventory capacity in one operation. Sale validates ownership and unequipped state, then removes the instance and credits server-defined sell gold.

## Security

Clients cannot submit prices, rarities, item levels, affixes or generated stats. Item and character ownership is checked by server application services. Character and inventory mutations use server-side transactions with persistent providers.

## Future integration

Equipment affixes aggregate through `aggregateEquipmentAffixes` and can be supplied to the Character derived-stat calculation. Future systems may add drops, crafting, durability or shop rotations without changing item-instance ownership rules.

## Not implemented

Durability, repairs, player trading, auctions, crafting, unique Legendary effects, item upgrades, sockets, combat, enemy drops, expeditions, dungeons and dynamic shop stock.
