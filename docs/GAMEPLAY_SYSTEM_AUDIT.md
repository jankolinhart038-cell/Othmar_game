# Othmar Gameplay Systems Audit

## Scope and method

This document records a source-and-schema audit of combat, activities, quests, progression, items/economy, persistence, and test coverage, followed by the combat authorization remediation. G-01 describes the pre-fix behavior; its resolution and verification are recorded below.

The initial source-audit phase was read-only; this document also records the focused remediation and its verification. No production database or deployment was touched. The launcher/environment changes and local database setup predate this work and were preserved.

## Executive summary

Core game state has moved substantially beyond the in-memory persistence described in the existing persistence-gaps note: expedition and quest state, encounter results, reward storage, shop transactions, inventory, and equipment have PostgreSQL-backed paths with transactional safeguards. Inventory integrity is particularly strong, with database triggers and broad integration coverage.

The audit found that the standalone authenticated combat endpoint allowed arbitrary reward-bearing fights; this follow-up has disabled that entry point. Reward-bearing combat now continues through persisted expedition encounters. Other confirmed gaps remain: the UI’s Mirewatch unlock requires a `travel-mirewatch` quest that is not seeded, database and UI location rules disagree, and activity cancellation has a payload mismatch.

The final checks passed: 105 unit tests, typecheck, lint, 18 database integration tests on the isolated local test database, and both Playwright tests. The integration runner found no pending test migrations; Playwright verified the direct-combat rejection and legitimate expedition flow.

## Findings

### G-01 — Standalone combat bypassed progression and permitted repeat reward farming

**Severity: High at discovery — confirmed; resolved by the remediation below.**

`POST /api/combat` accepts a caller-provided `templateId`, `encounterLevel`, and `seed`. The service checks authentication and character existence, then generates an enemy for the supplied active template and immediately grants its XP and gold on victory. This path does not check location unlocks, quest prerequisites, expedition availability, or a one-time boss/story completion. Each fresh seed creates a fresh combat ID, so the per-record `rewardClaimed` flag does not stop repeat wins. The enemy migration defines `lord-of-haze` with 5,000 XP and 2,500 gold overrides.

**Impact:** A player can bypass intended encounter access and repeatedly farm configured rewards through an API call. Caller-selected seeds also make outcomes reproducible and allow outcome probing.

**Evidence:** [combat route gate](../src/app/api/combat/route.ts#L8), [combat service gate](../src/features/combat/application/combat-service.ts#L8), [enemy generation service](../src/features/enemies/application/enemy-service.ts#L123), [boss migration data](../prisma/migrations/20261222113000_enemy_system/migration.sql#L48).

**Recommendation:** Remove caller control of encounter identity/level/seed from public combat initiation, or make the service resolve an authorized encounter from server-owned progression state. Route all reward-bearing combat through the same transactional activity/quest progression boundary. Add endpoint tests covering locked templates, repeated wins, and replayed seeds.

**Resolution:** The standalone POST now requires authentication and then returns `403 ENCOUNTER_NOT_AUTHORIZED`; it no longer parses or uses request-supplied encounter fields, runs combat, persists a result, or grants rewards. No legitimate UI/gameplay flow depended on the standalone POST. Expedition combat remains available through the server-authorized activity flow.

### G-02 — Mirewatch has conflicting unlock rules and no seeded unlock quest

**Severity: High — confirmed progression blocker.**

The static world map requires level 8 and completion of `travel-mirewatch`; the database migration instead sets Mirewatch’s minimum level to 15 and also requires that quest. No matching `travel-mirewatch` quest is present in the current seed data. The static map contains nine locations, while the migration seeds only Vesperfall and Mirewatch. Quest journal availability is derived from level and quest prerequisites; quest acceptance does not enforce the location’s unlock rules.

**Impact:** The UI route to Mirewatch cannot satisfy its quest gate from the current content, and content/configuration consumers can disagree about the level requirement. Separately, a direct quest ID may be accepted without the associated location being unlocked.

**Evidence:** [world location registry](../src/features/world/domain/location-registry.ts#L33), [location migration seed](../prisma/migrations/20261222120000_quest_expedition_system/migration.sql#L88), [quest availability](../src/features/activities/application/quest-service.ts#L128), [quest acceptance](../src/features/activities/application/quest-service.ts#L181), [quest seed data](../prisma/seed.ts#L109).

**Recommendation:** Establish one authoritative location/unlock source, seed the required travel quest or remove that requirement, align Mirewatch’s level requirement, and enforce location access when listing and accepting quests.

### G-03 — Activity queue cancellation passes the wrong value to validation

**Severity: Moderate — confirmed API defect.**

The `cancel` action passes `body.entryId` (a string) to `cancelQueuedActivity`; the service parses its input as an object shaped like `{ entryId: string }`. Consequently, valid cancellation requests fail schema validation and return HTTP 400.

**Evidence:** [activities route](../src/app/api/activities/route.ts#L47), [cancellation schema and service](../src/features/activities/application/activity-service.ts#L35).

**Recommendation:** Pass the action body object (or change the service contract consistently) and add a route-level regression test asserting that a queued entry can be cancelled while an active entry remains protected.

### G-04 — Healing settings and consumable healing are not implemented end-to-end

**Severity: Moderate — confirmed incomplete behavior.**

An API action can store `healingThreshold` on active expeditions, but encounter resolution never reads that value. `healingEffect` exists on item templates (including the health tonic), yet no item-use/consume service or API applies it. The current activity UI does not expose the threshold setting.

**Impact:** The stored setting has no gameplay effect, and restorative items cannot perform their advertised healing function.

**Evidence:** [threshold storage](../src/features/activities/application/activity-service.ts#L678), [encounter resolution](../src/features/activities/application/activity-service.ts#L700), [item healing metadata](../src/features/items/domain/types.ts#L40).

**Recommendation:** Either implement threshold-triggered healing and transactional consumable use (including inventory decrement and healing limits), or remove/label these currently inert controls and item properties until supported. Test healing at threshold boundaries and consumable rollback on invalid use.

### G-05 — Concurrent attribute allocations can spend the same unspent points

**Severity: Moderate — confirmed concurrency risk.**

Persistent allocation reads the character, validates the allocation in application code, then writes the resulting attribute and remaining-point values in a default-isolation transaction. There is no row lock, serializable isolation, or conditional update tying the write to the amount read. Concurrent requests can both validate against the same unspent balance and overwrite one another’s balance.

**Evidence:** [attribute allocation service](../src/features/characters/application/character-service.ts#L113), [allocation invariant](../src/features/characters/domain/allocation.ts#L20).

**Recommendation:** Serialize allocations with a character row lock or use a guarded atomic update that requires the current unspent balance to match and fails on conflict. Add a concurrent database test.

### G-06 — Migration-created wolf templates can retain empty overrides after seeding

**Severity: Moderate — confirmed configuration mismatch.**

The enemy migration inserts `corrupted-wolf` and `alpha-wolf` with empty stat and reward override JSON. `prisma/seed.ts` later inserts those same IDs using `createMany({ skipDuplicates: true })`, which skips existing migration rows instead of updating them.

**Impact:** A database built from migrations may keep defaults rather than the values intended by the seed, making generated enemy stats/rewards differ from the seed configuration.

**Evidence:** [enemy migration](../prisma/migrations/20261222113000_enemy_system/migration.sql#L46), [seed definitions and insert](../prisma/seed.ts#L67), [seed insert mode](../prisma/seed.ts#L229).

**Recommendation:** Make migration and seed values consistent, or use an explicit upsert/update strategy for seed-owned template fields. Add a deterministic test that verifies effective generated stats and rewards after applying the supported setup path.

### G-07 — Quest acceptance and activity queue have separate lifecycle models

**Severity: Moderate — confirmed design divergence.**

Quest acceptance creates `QuestProgress` directly. The activity auto-start routine only selects queued expedition entries. Thus quests are persisted and progress correctly through events, but they do not participate in the same queue lifecycle or scheduling/reordering model as expeditions. The queue’s advertised shared limits should not be assumed to constrain accepted quests.

**Evidence:** [quest acceptance](../src/features/activities/application/quest-service.ts#L181), [expedition-only queue start](../src/features/activities/application/activity-service.ts#L471).

**Recommendation:** Decide whether quests are intended to consume activity slots. If yes, represent them in the queue and enforce limits transactionally; otherwise, document them as a separate system and avoid presenting shared queue limits.

### G-08 — Activities resolve only when a request polls them

**Severity: Low — operational limitation.**

Due encounters are resolved while handling an activity request. There is no background scheduler in the inspected application path. When a player is offline, expedition state and reward readiness therefore remain unadvanced until a later request; overdue encounters are then resolved sequentially from their scheduled times.

**Evidence:** [activity resolution entry point](../src/features/activities/application/activity-service.ts#L849), [activities GET route](../src/app/api/activities/route.ts#L17).

**Recommendation:** Confirm that request-driven catch-up is the intended product behavior. If not, add an authenticated-safe background job or scheduler with the same per-character locking and idempotency guarantees.

### G-09 — Persistence-gap documentation describes an obsolete architecture

**Severity: Low — confirmed documentation defect.**

`docs/PERSISTENCE_GAPS.md` says active combat snapshots use demo inventory and that activity queues, quests, expeditions, results, reports, and rewards rely on in-memory maps. Current activity services use Prisma-backed records, and combat snapshot construction has a persistent inventory path. The document therefore directs future work toward persistence already present and obscures the current real gaps.

**Evidence:** [stale persistence note](./PERSISTENCE_GAPS.md), [combat snapshot builder](../src/features/combat/application/combat-snapshot.ts), [activity service](../src/features/activities/application/activity-service.ts).

**Recommendation:** Replace the note with an accurate current-state document or mark it historical and link to this audit. Keep future persistence work focused on the actual gaps above.

### G-10 — Several game systems are represented only as data or scaffolding

**Severity: Low — incomplete/intentional scope to confirm.**

Combat supports core attacks, defenses, evasion, and critical hits, but no ability/cooldown flow was found. Races are selectable but do not affect derived stats. `QuestAttempt` exists in schema/demo scaffolding but is not used by the active quest service. Ash Seals are stored and displayed but have no earning or spending operation.

**Evidence:** [combat engine](../src/features/combat/domain/engine.ts), [derived stats](../src/features/characters/domain/derived-stats.ts), [quest service](../src/features/activities/application/quest-service.ts), [character service DTO](../src/features/characters/application/character-service.ts#L32).

**Recommendation:** Treat these as roadmap items unless they are promised player-facing mechanics; otherwise, remove inactive scaffolding/display to avoid implying supported behavior.

## System-by-system assessment

| System | Current behavior | Assessment |
|---|---|---|
| Combat | Seeded turn-based PVE; alternating turns after a random first attacker; physical/magical mitigation, penetration, evade, criticals; enemy snapshots and combat logs are persisted. Expedition rewards use server-side encounter state. | Standalone reward-bearing entry point is disabled (G-01); deterministic engine is unchanged. No abilities/cooldowns found. |
| Activities | Expeditions persist snapshots, scheduled encounters, remaining HP, combat results, and reward summaries. Resolution uses per-character locking and serializable transactions; overdue encounters can catch up on demand. | Persistence and transaction design are sound; cancellation is broken (G-03), healing is inert (G-04), and there is no background scheduler (G-08). |
| Quests/world | Quest events progress objectives idempotently; prerequisites and level checks are enforced. | Location data and unlock rules are inconsistent, a required seeded quest is missing, and acceptance does not enforce location access (G-02). Quest attempts are inactive scaffolding. |
| Progression | XP threshold is `round(100 × level^1.5)`, level cap is 100, overflow can cross multiple levels, and each gained level awards five attribute points. | Core progression is implemented; persistent concurrent allocation needs protection (G-05). Race-specific mechanics are absent. |
| Items/economy | Persistent shop purchase/sale, equipment, generated item properties, stack handling, operation idempotency, reward storage, and inventory capacity/ownership checks are implemented. Migration triggers protect inventory/equipment invariants. | Strong persistence/integrity foundation and extensive integration tests. Consumable use is missing (G-04); seed override behavior needs correction (G-06). |
| Persistence | Active activity and item paths are PostgreSQL-backed; demo persistence is explicitly rejected for activities. Combat results are loaded from PostgreSQL and checked against the current character. | Current state is materially more durable than `PERSISTENCE_GAPS.md` claims (G-09). Activity resolution is request-driven (G-08). |

## Test and validation results

Commands run during this audit and its remediation:

- `npm test` — **passed:** 34 test files, 105 tests. This script excludes `*.integration.test.ts`.
- `npm run typecheck` — **passed** (`tsc --noEmit`).
- `npm run lint` — **passed**.
- `npm run build` — **passed**; Next.js emitted existing non-fatal prerender warnings involving `cookies()` for `/api/items/inventory` and `/api/world/locations`.
- `npm run test:integration` — **passed:** 3 files, 18 tests against `127.0.0.1:5433/othmar_test`. The guarded runner checked migrations and reported no pending migrations.
- `npm run test:e2e` — **passed:** 2 Playwright tests against the local development app/database.

The integration runner invokes `prisma migrate deploy` only after verifying the isolated local test target; no migrations were pending. Playwright used the existing local development setup and its test-created account is deleted by the suite cleanup. No production target was used.

Coverage includes deterministic combat/damage, progression, queue-domain behavior, activity rewards, item domain rules, extensive PostgreSQL item repository cases, and the quest-to-expedition-to-combat-to-reward browser flow. New checks cover authenticated direct enemy/boss/seed attempts, persistent concurrent expedition resolution, failed-combat rewards, and cross-player combat-result access. Remaining gaps include activity cancellation route wiring, healing/consumable behavior, location unlock consistency, concurrent attribute allocation, and migration-versus-seed enemy configuration.

## Recommended implementation order

1. Repair the Mirewatch unlock dead-end and establish authoritative location checks (G-02).
2. Fix activity cancellation and add route-level regression coverage (G-03).
3. Decide and implement or explicitly defer consumable/healing behavior (G-04).
4. Make attribute allocation safe under concurrent requests (G-05).
5. Align migration and seed-owned enemy template data (G-06).
6. Queue contract clarified and offline resolution implemented in the expedition follow-up (G-07, G-08).
7. Replace or archive the obsolete persistence-gap note and confirm the roadmap for inactive mechanics (G-09, G-10).

## Data-safety confirmation

During the source-audit phase, no database was accessed. During remediation verification, the guarded integration runner targeted only the isolated local `othmar_test` database, and Playwright used the existing local development database for a temporary test account that the suite cleans up. **No production database was accessed or modified, no production deployment or production migration was performed, and no changes were committed or pushed.** The earlier launcher/environment changes remain untouched.

## Combat authorization remediation — 2026-12-24

### A. Root cause

The public combat POST forwarded untrusted JSON into `startCombat`. That service accepted caller-selected enemy template, encounter level, and seed, built and resolved the fight directly, then awarded configured XP and gold on a win. Combat IDs were derived from seeds, so changing the seed created a new ID and bypassed the per-record `rewardClaimed` guard. An in-process reward set was not a persistence or concurrency boundary.

### B. Changes

- [combat-service.ts](../src/features/combat/application/combat-service.ts): removed the standalone combat generator, client input schema, direct reward granting, and in-memory combat/reward caches. `startCombat()` now requires a session and rejects authenticated direct starts with `403 ENCOUNTER_NOT_AUTHORIZED`. Result lookup is PostgreSQL-only and retains character ownership checks.
- [combat route](../src/app/api/combat/route.ts): POST no longer reads or forwards a request body; existing GET result reporting remains.
- [activity-service.ts](../src/features/activities/application/activity-service.ts): expedition combat persistence now inserts the deterministic per-expedition/per-encounter ID with `createMany(..., skipDuplicates: true)` and returns without processing a duplicate. Serializable write conflicts are surfaced as a controlled `409 CONFLICT`.
- [combat-service.test.ts](../src/features/combat/application/combat-service.test.ts): added unauthenticated and authenticated direct-start regression tests.
- [activities.integration.test.ts](../src/features/activities/application/activities.integration.test.ts): added concurrent resolution uniqueness, cross-player result access, and failed-combat no-reward coverage.
- [quests-expeditions.spec.ts](../tests/e2e/quests-expeditions.spec.ts): added authenticated direct normal-enemy/boss attempts with different caller seeds and a post-reward refresh assertion.

### C. Security guarantees

No public request can select a reward-bearing enemy, level, or seed through `/api/combat`; unauthenticated requests receive 401 and authenticated direct starts receive 403. The standalone service no longer calls the combat engine, enemy generator, persistence layer, or progression/reward code. Legitimate combat starts only after an authorized expedition is scheduled and activated using server-owned template eligibility, seed, enemy snapshot, and player snapshot.

### D. Database integrity

Each expedition encounter is already uniquely identified by `(expeditionId, index)`, and each combat record has a primary-key ID deterministically derived from that identity. Combat record creation, encounter status/result, expedition summary, quest events, and reward-storage creation remain within the same locked database transaction. Duplicate insertion is harmless; transaction conflicts are returned as 409 rather than an internal error. XP/gold/item grants continue through the existing character-bound reward pipeline. No Prisma schema or migration change was needed for the combat authorization remediation.

### E. Tests

The commands and results are listed above. The isolated database integration suite additionally verified one persisted combat record after simultaneous resolution requests, one successful reward claim under concurrent claims, owner-only combat-result access, and zero rewards for a defeated encounter. Existing deterministic combat unit tests passed.

### F. Playwright

The actual Chromium suite passed 2/2. In an authenticated browser context, direct requests for an Ashen Rat and the Lord of the Haze—with caller-selected levels and distinct seeds—both returned 403. The legitimate quest → expedition → combat → report → reward flow still passed; the test also refreshed after claiming and confirmed XP/gold did not increase again. No UI standalone combat flow existed to preserve.

### G. Remaining issues

Standalone combat POST is intentionally unavailable until a legitimate feature can bind it to a server-created, persistent, single-use encounter entitlement. No new boss/story encounter lifecycle was added; current boss access is blocked through the public direct endpoint. Other gameplay findings G-02 through G-10 remain outside this focused change.

### H. Safety confirmation

Production database access/modification: **No**. Production deployment: **No**. Production migrations: **No**. Commits or pushes: **No**. Integration verification used the guarded local `othmar_test` database; Playwright used only the local development environment.

## Expedition system follow-up — 2026-12-24

The expedition follow-up addresses the previously reported missing offline resolution (G-08), and clarifies the queue contract (G-07):

- Current location and six-hour, location-scoped expedition offers are persisted; scheduling validates the current location and that the selected template is in the active offer.
- Encounter selection, level bounds, rank, timing, and seed are server-owned and persisted before resolution. Pre-start offer responses expose approximate profiles, not selected enemy identities.
- Each due encounter is resolved and its XP/gold credited in one database transaction. Wins deliver items through inventory or persistent activity storage; losses award only the configured partial XP. Completion bonuses and offer refreshes occur only after full success.
- The internal resolver is bearer-secret protected and prepared for an external scheduler. Configure cron-job.org (or equivalent) to call `GET https://<production-domain>/api/internal/activities/resolve` every minute with `Authorization: Bearer <CRON_SECRET>`; set `CRON_SECRET` in Vercel Production Environment Variables. Player requests can still trigger earlier catch-up. The previous Vercel-native cron entry was removed for Hobby-plan compatibility; minute scheduling starts only after the external scheduler is configured.
- A new Prisma migration stores current location, offers, difficulty/rank/timing configuration, and per-encounter schedules. It was applied only to the isolated local `othmar_test` database during verification.

Content remains incomplete: some location/level combinations have fewer than four distinct offers, and only neutral/default difficulty, timing, and bonus values are configured until approved game data is supplied. Other gameplay audit findings remain outside this follow-up.
