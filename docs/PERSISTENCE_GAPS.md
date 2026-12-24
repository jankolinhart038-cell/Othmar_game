# Persistence gaps

This note records existing Combat and Activities persistence gaps. Their implementations are intentionally unchanged in this local database-isolation batch.

## Combat

`src/features/combat/application/combat-service.ts` builds the player combat snapshot with `getDemoInventory()` even when the character, combat record, and rewards use PostgreSQL. As a result, persisted equipped items, generated affixes, and item-derived combat stats are not reliably reflected in combat. The database may contain the combat record and reward while the combat snapshot was calculated from demo inventory state.

Later work should update the combat snapshot path to read the persisted inventory/equipment and template data through the existing item persistence boundary. Keep demo snapshot behavior only for explicitly selected non-production demo mode. Add persistence tests proving that equipped persistent items affect the snapshot and that demo data is not consulted in database mode.

## Activities

`src/features/activities/application/activity-service.ts` uses in-memory maps from `src/features/activities/infrastructure/demo-activity-store.ts`, plus demo character and inventory stores. Its queue, quest attempts and progress, expedition state, combat results, reports, stored rewards, generated item drops, and activity-driven gold updates are not reliable across process restarts or serverless instances. Some character XP paths call the persistent character service, but that does not make the activity state or other demo-store mutations durable.

Later work should introduce persistence boundaries for activity queues, quest progress/attempts, expedition state/results, reports, and reward claims. The likely implementation touchpoints are:

- `src/features/activities/application/activity-service.ts`
- `src/features/activities/infrastructure/demo-activity-store.ts`
- `src/features/characters/application/character-service.ts`
- `src/features/items/application/item-service.ts` and the existing item repository
- Prisma schema and additive migrations for durable activity state

## Recommended repair order

1. Make Combat snapshots read persisted character equipment and item properties, then test database-mode and demo-mode behavior separately.
2. Define durable Activity state and transaction boundaries before changing service behavior.
3. Add repository/schema/migration support for queue scheduling, quest and expedition resolution, and reward claims.
4. Move Activities off demo stores and add PostgreSQL tests for restart persistence, repeated resolution, concurrent requests, and rollback.

Do not treat these gaps as part of the local database guard: they require separate gameplay-persistence work and review.
