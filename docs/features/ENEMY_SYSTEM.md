# Enemy System v1.0

## Architecture

Enemy Templates are database content. Archetype, rank and reward rules are centralized TypeScript configuration. Encounter level is supplied at snapshot creation. Enemy snapshots are immutable and passed to the existing Combat Engine.

## Templates

Templates contain identity, rank, archetype, attack type, supported level range, JSON stat/reward overrides, difficulty and active state. Normal and Elite use generated statistics. Boss statistics and rewards are authoritative manual values.

## Archetypes

BEAST, WARRIOR, TANK, ASSASSIN, MAGE, GUARDIAN and BALANCED profiles centralize HP, damage, armor, defense and secondary-stat distribution. Attack type defaults to physical except MAGE; templates may override it.

## Generation

Power budget = enemy level × 20 × rank power multiplier. Rank multipliers are Normal 1.0, Elite 1.35 and Boss 1.8. Bosses do not use automatic generation.

Generated HP, damage and defenses receive archetype distribution. Manual stat overrides are applied after generation. Values are validated and negative, inverted or invalid probability values are rejected.

## Rewards

XP = `round(xpRequiredForLevel(enemyLevel) × 0.08 × rank XP multiplier)`, using the Character System function. Gold = `round(4 × enemyLevel^1.15 × rank gold multiplier)`. Rank XP multipliers are Normal 1.0, Elite 1.65 and Boss 3.0; Gold multipliers are Normal 1.0, Elite 1.5 and Boss 2.5.

Boss rewards and Normal/Elite overrides are direct values and are not combined with automatic multipliers.

The conservative level penalty starts at 5 levels below the player, reduces XP by 10% per level above the threshold, is capped at 90%, and is configurable centrally.

## Combat integration

Enemies do not create Item Instances or weapons. Their snapshot has direct min/max damage and attack type. The existing Combat Engine uses direct enemy damage while retaining player weapon behavior.

## Payout

Victory-only XP and Gold payout is server-side and atomic. Combat records contain a reward claimed flag to prevent replay.

## Persistence and security

Templates are PostgreSQL records. Only users with the ADMIN role can create, update or deactivate templates. Players can only generate an encounter and receive server-calculated rewards.

## Not implemented

Enemy equipment, item drops, abilities, phases, AI beyond basic attacks, quests, expeditions and dungeons.
