# Quest and Expedition System v1.1

## Architecture

This feature combines story quests, repeatable expeditions and a shared FIFO activity queue. Character, item, combat and enemy logic remains in its existing modules. Quest and expedition data is persisted through Prisma models.

## Activity lifecycle

Scheduling creates a queued activity. One active activity owns the character's queue slot. Quest and expedition activities start sequentially, then resolve from persisted timestamps on authenticated activity requests or the secured scheduled resolver.

## Queue limits

The queue allows at most three entries, at most two expeditions and at most one quest. Active entries retain their slot while moving from queued to active.

## Quests

Quest templates contain location, prerequisite quests, enemy template, exact encounter level, duration and rewards. A failed attempt remains retryable. Successful completion writes permanent quest progression and only then unlocks dependent quests or locations.

## Expedition offers and configuration

Each character has a persisted current location. Entering an unlocked world location updates it server-side. Expedition offers are keyed by character and database location, contain at most four template IDs, and expire six hours after their server-generated timestamp. Reopening the page or visiting another location does not reset an offer. A successful expedition refreshes the offer for its location; a failed run leaves it intact. Scheduling checks that the template is in the unexpired offer for the character's current location.

Each usable offer presents all four server-supported difficulties. The client submits only the offered template ID and difficulty; the server checks the current location, unexpired offer, level range, and saved profile. Enemy IDs, encounter levels, lineup, seed, rewards, and retry configuration are server-selected. Offers remain scoped to the character/location pair for six hours. Offers with fewer than three still-valid templates are refreshed instead of reusing stale legacy offer rows.

The configured difficulty profiles are data-driven JSON on `ExpeditionTemplate` (with code defaults for older rows):

| Tier | Enemy level offset | Enemy stat multiplier | Base Normal/Elite weight factors | Duration multiplier | Per-enemy XP/gold | Completion XP/gold | Loot chance | Max random item drops per encounter |
|---|---:|---:|---|---:|---:|---:|---:|---:|
| Easy | -1 | 0.85x | 1.25x / 0.5x | 0.85x | 0.8x | 0.8x | 0.75x | 1 |
| Normal | 0 | 1.0x | 1.0x / 1.0x | 1.0x | 1.0x | 1.0x | 1.0x | 1 |
| Hard | +1 | 1.15x | 0.75x / 1.25x | 1.2x | 1.25x | 1.25x | 1.25x | 2 |
| Very Hard | +2 | 1.3x | 0.5x / 1.5x | 1.4x | 1.5x | 1.5x | 1.5x | 2 |

Weight factors multiply the template's rank weights before normalization. Enemy level is the player's level plus the template and tier offsets, clamped to the configured enemy band; only enemies valid at that resulting level can be selected. The strength factors are bounded by the existing 1.35 Normal-to-Elite power ratio. Easy reduces rewards and time by 20% and 15%; Hard and Very Hard use 25% and 50% reward steps, with proportionate 20% and 40% longer base timing. Loot chance follows those reward steps, capped at 100%; high tiers permit a second independently rolled drop. Normal preserves the existing one-random-drop limit.

Normal is neutral to preserve existing values. The rank weight factors create progressively more Elite encounters on higher tiers while favoring Normal enemies on Easy. Seeded rank durations use 60 seconds for Normal and 90 seconds for Elite, based on the existing 60-second demo activity and 90-second quest timing. Rank also determines the enemy's existing XP/gold override and filters rank-specific item drops. Existing drop chances are reused: 100% for the Iron Sword and 25% for the Iron Helm. Newly added two-encounter completion bonuses of 50 XP/24 gold derive from twice the existing 25/12 bonus; longer routes reuse the existing 100/60 bonus. Existing enemy reward overrides remain 20/8 for Ashen Rats, 45/20 for Corrupted Wolves, and 100/55 for Alpha Wolves.

The supported standard locations and seeded offer counts are:

| Location | Player levels | Distinct seeded templates available |
|---|---:|---:|
| Vesperfall | 1–4 | 3 |
| Vesperfall | 5–10 | 4 |
| Vesperfall | 11–50 | 3 |
| Mirewatch | 8–50 | 3 |

Seed files are not applied automatically to an existing local database. After applying pending local migrations, run `npm run prisma:seed` to safely upsert the configured locations and expedition templates by slug; this updates existing template ranges and profiles without requiring a database reset.

Vesperfall offers are Vesperfall Road, Ashen Rat Burrow, Vesperfall Road Watch, and (level 5+) Ashen Patrol. Mirewatch offers are Mirewatch Perimeter, Greywater Crossing, and Hunters in the Reeds. Mirewatch requires level 8 and completion of the seeded `travel-mirewatch` progression quest, which itself requires First Foray and a Corrupted Wolf defeat. Sunken Vaults, Pit of Oaths, Othmar's Spire, and Voidreach receive no standard expedition templates. The longer-term target of three templates per difficulty/location is not generated as filler; the current templates are shared across the four selectable tiers.

Seeded template values (rank weights are Normal/Elite; template enemy-level offsets are added to the selected tier's offset):

| Expedition | Player level | Encounters | Rank weights | Template level offset | Completion bonus XP/gold |
|---|---:|---:|---:|---:|---:|
| Vesperfall Road | 1–50 | 1 | 1 / 0.1 | 0 | 25 / 12 |
| Ashen Patrol | 5–50 | 3 | 0.75 / 0.25 | +1 | 100 / 60 |
| Ashen Rat Burrow | 1–10 | 2 | 1 / 0 | 0 | 50 / 24 |
| Vesperfall Road Watch | 1–50 | 2 | 0.9 / 0.1 | 0 | 50 / 24 |
| Mirewatch Perimeter | 8–50 | 2 | 0.8 / 0.2 | 0 | 50 / 24 |
| Greywater Crossing | 8–50 | 3 | 0.7 / 0.3 | +1 | 100 / 60 |
| Hunters in the Reeds | 8–50 | 4 | 0.6 / 0.4 | +1 | 100 / 60 |

All seeded templates use a 60-second fallback interval. Templates with both ranks explicitly set Normal to 60 seconds and Elite to 90 seconds; Ashen Rat Burrow allows only Normal. Rat Burrow uses the existing guaranteed Iron Sword drop. Wolf routes use the existing 25% Iron Helm chance filtered to Elite encounters.

## Encounter timing and offline progress

The server creates concrete enemy snapshots and a rank plan at expedition start using a fresh server-generated seed. It stores the seed, difficulty, rank plan, selected enemy snapshots, player snapshot, level band, reward/drop configuration, and rank durations in a run configuration snapshot. A failed expedition can be retried only by its owner from its current location; one unique queue row per failed instance prevents duplicate retries. A retry receives a new server seed and a different eligible enemy where alternatives exist, while preserving encounter count, exact rank plan, difficulty, level band, and reward settings.

Encounter time uses the configured rank duration when present, otherwise the template interval, multiplied by the selected difficulty timing factor.

Due encounters are resolved from persisted timestamps by the authenticated activity flow and by `GET /api/internal/activities/resolve`. A third-party scheduler (planned: cron-job.org) must call `https://<production-domain>/api/internal/activities/resolve` once per minute using the GET method and the `Authorization: Bearer <CRON_SECRET>` header. Set `CRON_SECRET` in the Vercel project's **Production Environment Variables** and configure the same value as the scheduler's bearer token. The endpoint compares the bearer token using a timing-safe check, returns 401 when it does not match, and returns 503 when `CRON_SECRET` is missing. Vercel-native Cron is not configured; activity processing continues through player catch-up, and external scheduled processing begins only after the external scheduler is configured.

The scheduler queries at most 100 due expeditions ordered by their current `nextEncounterAt` and processes that batch oldest-first; later invocations continue any larger backlog. Player catch-up and external scheduler calls use the same per-character database row lock, and the unique combat encounter identity prevents duplicate records/rewards. Each encounter and its rewards commit in one transaction before the next can resolve. The next encounter is rescheduled to `resolvedAt + its configured duration`, so a scheduler outage resolves all currently due expeditions in order but does not instantly fast-forward future sequential encounters. Browser timers are display/early-trigger aids only, not the source of truth.

Each encounter is resolved once in a transaction guarded by a per-character row lock, a unique combat encounter identity and a persisted encounter status. XP/gold, item storage, combat record, encounter result and expedition progress commit together. Rewards from previous victories remain when a later encounter fails; defeat grants 20% of that encounter's already difficulty-scaled XP, no gold/items for that encounter and no completion bonus. HP carries between encounters and is restored to full when the expedition ends.

## Combat

Quest attempts use one existing Combat Engine run. Expeditions run one existing Combat Engine instance per scheduled encounter. Player and enemy snapshots are immutable except player HP, which carries over through expedition encounters.

## Elixir settings

The current fallback consumes the existing health-potion template, heals by its configured 25 HP effect, and never overheals. The threshold is server-validated as a decimal between 0 and 1.

## Rewards and HP

Each victory immediately credits that encounter's configured XP and gold and independently rolls eligible configured drops, subject to tier chance and drop-count limits. A successful final encounter also grants the template completion bonus using both the template and difficulty multipliers; failures grant no completion bonus. Item instances are generated server-side. Items that fit are delivered to inventory; overflow stays in persistent activity reward storage and can be claimed later after making room.

HP is carried from one encounter to the next in the persisted expedition instance. Every new activity snapshot starts at maximum HP, and the stored expedition HP is reset to maximum when the expedition ends, whether in victory or defeat. No automatic healing or consumable use is performed.

## Locations

Locations contain data-driven unlock rules. Vesperfall is available at level 1. Mirewatch is seeded at level 8 with the `travel-mirewatch` quest prerequisite; changing a client's location value alone cannot unlock it.

## Database

The existing migration added Location, QuestTemplate, QuestProgress, QuestAttempt, ExpeditionTemplate, ExpeditionInstance, ExpeditionEncounter, ActivityQueueEntry, ActivityRewardStorage and ActivityReward. The additive `20261224133000_expedition_profiles_retry` migration adds data-driven difficulty profiles, persisted run/retry snapshots, constrained difficulty values, and a unique retry source index.

## Limitations

The local demo store remains in-memory while PostgreSQL credentials are absent; persistent activities reject demo persistence. Current content intentionally provides three or four offers rather than the long-term twelve-template catalog. Difficulty values are configurable balancing defaults and may need playtesting; no new Boss mechanics, manual Ash Seal refresh, PvP, healing automation or expedition instant-completion features are included. The external scheduler must be configured for minute-granularity processing and requires `CRON_SECRET` in Vercel Production Environment Variables. Arena victory counters are represented only as a future interface; the Arena module is not implemented.
