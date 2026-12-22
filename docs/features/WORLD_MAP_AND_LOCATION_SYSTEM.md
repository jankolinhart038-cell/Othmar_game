# World Map and Location System

## Architecture reused

The world map uses the authenticated `(game)` layout and its existing navigation. Character access comes from `character-service`; activity and quest progression continues to come from the existing activity application store. No location database records or duplicate progression service are introduced.

## Main modules

- `src/features/world/domain/location-registry.ts`: static location metadata, coordinates, artwork, points and navigation destinations.
- `src/features/world/application/world-location-service.ts`: combines character level and existing quest progression into location states and requirement status.
- `src/app/api/world/locations/route.ts`: returns locations for the authenticated player.
- `src/app/api/world/locations/[slug]/enter/route.ts`: authoritative server-side entry check.
- `src/app/(game)/world/page.tsx`: interactive world map and preview.
- `src/app/(game)/world/[slug]/page.tsx`: static illustrated location scene.
- `src/app/(game)/arena/page.tsx`: minimal integration point for PvP, because no existing opponent-selection interface is present.

## Location configuration

All locations are typed in `WORLD_LOCATIONS`. Each entry contains normalized map coordinates, lore, artwork, navigation type, requirements and scene points. `scene` locations render a second-level map. `feature` locations route directly to `featureDestination`.

## Coordinates

Map coordinates are percentages from the top-left of `world_map.jpeg`:

- `x`: 0-100 from left to right.
- `y`: 0-100 from top to bottom.

The map and its labels share the same responsive image container. Label coordinates are not viewport-relative.

## Adding a tenth location

Add one typed entry to `WORLD_LOCATIONS`:

```ts
{
  id: "example-reach",
  name: "Example Reach",
  description: "A short preview summary.",
  lore: "Established Othmar lore for this location.",
  navigationType: "scene",
  x: 50,
  y: 50,
  artwork: null,
  requirements: [{ type: "MIN_LEVEL", value: 1 }],
  points: [],
}
```

No new page or database migration is required. The registry automatically supplies the world label and scene routing.

## Adding a point of interest

Append a `LocationPoint` to a location's `points` collection. It requires a stable ID, name, description, category, normalized `x`/`y` coordinates and an existing destination. Point categories connect to existing pages rather than implementing gameplay.

## Feature destinations

A feature location sets `navigationType: "feature"` and `featureDestination`. The Pit of Oaths currently uses `/arena`, whose opponent-selection UI is explicitly marked unavailable because the PvP interface does not exist.

## Unlock requirements

Requirements support minimum character level and completed quest IDs. The UI renders satisfied and missing requirements. The POST entry route re-evaluates the same character and quest state and rejects locked entries with HTTP 403.

## Assets and fallback

The global map is `/assets/world/world_map.jpeg`. Location artwork uses known `.jpg` files from `/assets/world`. Duskrend, Othmar's Spire and Voidreach intentionally have no configured artwork and use the reusable text fallback. There must be no broken image URLs.
