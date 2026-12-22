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

## Not implemented

Skills, abilities, status effects, rewards, enemy catalog, dungeon and PvP presentation.
