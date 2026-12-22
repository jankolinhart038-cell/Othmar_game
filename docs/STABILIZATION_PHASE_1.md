# Stabilization Phase 1: Persistent Items

## Production persistence

PostgreSQL is authoritative in production. Production Prisma initialization reads only `DATABASE_URL` and its existing Prisma configuration. `TEST_DATABASE_URL` is never referenced by the production client.

Demo persistence remains available only outside production when `AUTH_MODE=memory` or `DATABASE_URL` is absent. Production mode rejects missing database configuration and does not fall back to demo data.

## Database architecture

Phase 1 reuses `ItemTemplate`, `ItemInstance`, `Inventory`, `InventoryEntry`, `CharacterEquipment` and `Character`. `ShopTransaction` records purchase and sale history.

Shop transactions store:

- Unique `operationKey`.
- Character and operation type.
- Historical item-template and item-instance snapshots.
- Currency before and after.
- Quantity and amount.
- Normalized `parametersSnapshot` for replay validation.

Template deletion uses `ON DELETE SET NULL`, preserving transaction history. Character deletion cascades transaction rows because character-owned history is not retained after character deletion. Item-instance deletion does not remove ShopTransaction history.

## Idempotency

`operationId` is mandatory at API and repository boundaries. API routes accept it only in the JSON body or a matching `Idempotency-Key` header; mismatches return `OPERATION_CONFLICT`.

The original operation parameters are stored in `parametersSnapshot`. Replay checks character, operation type and exact parameter identity. Replay never depends on the current ItemTemplate or ItemInstance record existing.

Prisma `P2002` is handled as an operation-key replay only when the unique target or constraint identifies `operationKey`. Other unique conflicts use `DATABASE_CONFLICT`.

`P2034` serialization conflicts replay only when the original operation key and parameters can be proven to have completed. Otherwise they return `CONFLICT`.

## Client retries

Shop and inventory components retain operation keys in component state and `sessionStorage` for uncertain network failures. A key is removed only after a confirmed successful response or a known terminal failure.

A reload reuses the pending key for the same item/template operation. A successfully completed operation removes the pending key, so a later user action creates a new key.

## Inventory and equipment

Inventory capacity and slot indexes are protected by repository transactions and database triggers. Item instances are globally unique to one inventory entry and cannot simultaneously be equipped.

Stackable consumables merge only when template, rarity, item level, base stats and generated affixes are compatible. This prevents incompatible generated properties from being combined.

Equipment operations validate ownership, slot, category, level and two-handed conflicts. Unequip returns an item to inventory atomically.

## Test database safety

Integration tests require `TEST_DATABASE_URL`. The dedicated launcher:

1. Verifies the URL is PostgreSQL.
2. Rejects missing or malformed URLs.
3. Requires a strict test/integration/isolated database name.
4. Rejects equality with production `DATABASE_URL`.
5. Starts Vitest only after validation.

The production Prisma client never reads `TEST_DATABASE_URL`.

Commands:

- `npm test` runs unit tests.
- `npm run test:integration` runs the mandatory PostgreSQL integration suite.
- `npm run test:integration` exits non-zero with `BLOCKED` when no valid test URL is available.

## Seed and migrations

Runtime seed uses `createMany(..., skipDuplicates: true)` and never overwrites existing template balancing or custom names. Migration seed data supplies the initial records; future balancing changes belong to explicit migrations or administrative updates.

Migration 20261222170000 adds historical transaction snapshots and nullable template reference behavior. Historical migrations that may already have been applied are not silently rewritten.

Use `npx prisma migrate deploy` for database migrations. Do not use `db push` as migration deployment.

## Known limitations

- Demo persistence remains only an explicit non-production fallback.
- Stack splitting and merging APIs are not exposed outside the existing inventory domain.
- Browser sessionStorage is scoped to one browser origin and does not synchronize across devices.

## Integration test isolation

The integration suite creates unique users and dedicated test templates for each run. It stores the exact created user and character IDs and never performs a shared email-suffix or name-suffix deletion.

The suite does not delete or modify the shared `iron-sword`, `iron-helm`, or `health-potion` templates. Tests that require template deletion or balancing behavior use dedicated templates created for that run.

`afterAll` cleans transaction, equipment, inventory-entry, item-instance, inventory and user records owned by the suite. Cleanup is organized with `try/finally` so test-template cleanup and exact-user cleanup are attempted independently of earlier cleanup failures.

The integration launcher validates `TEST_DATABASE_URL` before spawning Vitest. The test runtime receives the test URL as `DATABASE_URL` only in the child process. The production Prisma client never reads `TEST_DATABASE_URL`.

The integration suite also executes a top-level safety guard before `beforeAll`:

- `TEST_DATABASE_URL` must exist.
- `DATABASE_URL` must exist and exactly equal `TEST_DATABASE_URL`.
- `OTHMAR_PRODUCTION_DATABASE_URL`, when provided, must differ from `TEST_DATABASE_URL`.
- PostgreSQL protocol and isolated test database naming remain mandatory.

Thus direct Vitest execution fails before database queries if production and test URLs are mismatched or missing.

## Final verification counts

- Unit tests: 62 passed.
- PostgreSQL integration tests: 14 passed in each of two consecutive runs.
- Missing `TEST_DATABASE_URL`: one dedicated command run returned `BLOCKED`.
- TypeScript typecheck: passed.
- ESLint: passed.
- Prisma validation: passed.
- Migration status: 11 migrations, database up to date.
- Migration/schema drift: none.
- Production build: passed.
- Test cleanup: zero test users, characters, inventory entries, equipment, transactions, instances or test templates remained.
