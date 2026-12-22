# Quest and Expedition System v1.0

## Architecture

This feature combines story quests, repeatable expeditions and a shared FIFO activity queue. Character, item, combat and enemy logic remains in its existing modules. Quest and expedition data is persisted through Prisma models.

## Activity lifecycle

Scheduling creates a queued activity. One active activity owns the character's queue slot. Quest and expedition activities start sequentially, then resolve from persisted timestamps when data is requested.

## Queue limits

The queue allows at most three entries, at most two expeditions and at most one quest. Active entries retain their slot while moving from queued to active.

## Quests

Quest templates contain location, prerequisite quests, enemy template, exact encounter level, duration and rewards. A failed attempt remains retryable. Successful completion writes permanent quest progression and only then unlocks dependent quests or locations.

## Expeditions

Expedition templates contain level range, encounter count and interval, allowed enemies/ranks, rank weights and completion rewards. Encounter enemy snapshots are generated once at expedition start and remain immutable. HP carries over between encounters.

## Offline resolution

All activity timestamps and encounter schedules are stored. Resolving overdue work is request-safe and bounded conceptually through timestamp iteration. Combat and reward writes are idempotent and do not depend on a browser timer or exact cron execution.

## Combat

Quest attempts use one existing Combat Engine run. Expeditions run one existing Combat Engine instance per scheduled encounter. Player and enemy snapshots are immutable except player HP, which carries over through expedition encounters.

## Elixir settings

The current fallback consumes the existing health-potion template, heals by its configured 25 HP effect, and never overheals. The threshold is server-validated as a decimal between 0 and 1.

## Rewards

Successful encounter and quest rewards use existing Character progression and Gold fields. Item drops use the existing item generator/store interface. Items that cannot fit inventory are represented through the activity reward-storage data model.

## Locations

Locations contain data-driven unlock rules. The initial Vesperfall location is level 1. Mirewatch requires a future quest completion rule and cannot be unlocked solely by the player's current location.

## Database

The migration adds Location, QuestTemplate, QuestProgress, QuestAttempt, ExpeditionTemplate, ExpeditionInstance, ExpeditionEncounter, ActivityQueueEntry, ActivityRewardStorage and ActivityReward.

## Limitations

The local demo store remains in-memory while PostgreSQL credentials are absent. Arena victory counters are represented only as a future interface; the Arena module is not implemented.
