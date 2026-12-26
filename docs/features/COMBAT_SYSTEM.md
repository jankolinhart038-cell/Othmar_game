# Combat System v1.0

## Architecture

Combat is an independent feature module. Domain logic is framework-free and consumes character and item snapshots. Application services authenticate and own the player; infrastructure persistence retains combat results and logs.

## Flow

The engine snapshots combatants, initializes seeded RNG, chooses initiative once, alternates attacks, resolves damage and ends at 0 HP or the configured attack limit.

## Damage

Weapon damage is selected inclusively from the actual weapon instance range. The relevant character attribute bonus is added before critical and defensive reductions. Physical and magical damage use armor or magical defense through diminishing returns `Defense / (Defense + 100)`. Defense penetration and character damage mitigation are applied multiplicatively.

## Critical and evade

Evade is evaluated before criticals. Critical chance is capped at 50% and multiplier uses Luck plus supported equipment modifiers. Evaded attacks deal 0 and are recorded as evade actions.

## RNG

All random rolls use a deterministic string seed. Combat logs and snapshots provide sufficient audit data to replay the result.

## Configuration

The maximum number of attacks is `COMBAT_CONFIG.maxAttacks` and the defense constant is `COMBAT_CONFIG.defenseConstant`. These are centralized provisional balance values.

## Persistence

Combat records store status, seed, snapshots, final states and structured combat log. Local fallback records are in memory only until PostgreSQL is configured.

Combat snapshots support backward-compatible direct enemy attacks. Enemy combat uses `directAttack`, while player combat continues to use equipped weapon instances.

## Shared report playback

The Journal uses one `CombatPlayback` component for persisted expedition (normal and elite) and boss reports. It starts from each report's initial snapshots and applies each stored event in array order; it reads recorded HP values and never invokes the combat engine or changes reward state. Each expedition encounter has its own report and playback link, including encounters resolved while the player was offline.

Playback starts automatically at 1×. Events are spaced 900 ms apart at 1× and 450 ms at 2×. Attack lunge and weapon swing animations use 430 ms at 1× and 215 ms at 2×; attack hit numbers apply after 280 ms or 140 ms. Ability and status indicators appear after 220 ms or 110 ms. Impacts use a 280 ms hit flash and an 80 ms hit-stop. Status ticks do not animate a normal weapon attack. `prefers-reduced-motion` disables the visual animations.

Player appearance and equipped weapon image paths, plus optional enemy image and weapon paths, are copied into combat snapshots so saved reports retain fight-time visuals. The seeded Iron Sword uses `/assets/weapons/sword0.png`; the Corrupted and Alpha Wolves use `/assets/enemies/wolf.jpeg`. Enemy artwork paths are optional local `/assets/` paths; missing artwork falls back to the existing placeholder.

## Future entry points

Dungeons and PvP do not currently have reward-bearing entry flows. They can reuse the playback component by supplying persisted combat snapshots and an ordered combat log.
