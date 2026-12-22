# Character System v1.0

## Data model

`Character` stores one character per user, including race, level, XP, five primary attributes, unspent attribute points, gold minor units and Ash Seals. `CharacterEvent` records creation, XP, level-up and attribute-allocation events. Derived statistics are calculated from attributes and are not persisted.

## Races

Valkor and Morvath have identical starting attributes, progression, allocation rules and combat potential. Race differences are name, description and UI accent only.

## Initial state

Level 1, XP 0, all attributes 10, 0 unspent points, 0 gold and 0 Ash Seals.

## Progression

The next-level requirement is `round(100 * level^1.5)`. Level 100 is maximum. XP is retained at the threshold and level-up grants 5 attribute points per level. Earned points are always `(level - 1) * 5`.

## Attribute allocation

Allocations are validated server-side and persisted transactionally. The allocated and unspent sums must equal earned points. No respec is provided.

## Derived statistics

- Maximum HP: `100 + endurance * 8`
- Physical damage: `strength * 0.005`
- Physical armor penetration: `strength * 0.001`
- Agility damage: `agility * 0.005`
- Dodge: `min(0.30, 0.03 + agility * 0.00025)`
- Magical damage: `intelligence * 0.005`
- Magical defense penetration: `intelligence * 0.001`
- Damage mitigation: `min(0.30, endurance * 0.0005)`
- Critical chance: `min(0.50, 0.05 + luck * 0.0003)`
- Critical multiplier: `1.4 + luck * 0.001`

## Application services

`createCharacter`, `getCharacter`, `allocateAttributePoints`, and internal `grantCharacterXp` are exposed through the character application module. Raw Prisma records are converted to DTOs.

## API

- `GET /api/characters`
- `POST /api/characters`
- `POST /api/characters/allocate`

There is deliberately no public XP-grant endpoint.

## Extension points

Future equipment and temporary effects should be supplied to the derived-stat calculation interface as additional inputs. Future combat, inventory and progression systems must consume Character DTOs and application interfaces rather than reproducing formulas.
