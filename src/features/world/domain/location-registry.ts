export type LocationNavigationType = "scene" | "feature";
export type LocationState = "locked" | "unlocked" | "current" | "completed";
export type LocationPointType = "quest_board" | "shop" | "npc" | "expedition" | "dungeon" | "boss" | "special";

export type LocationRequirement =
  | { type: "MIN_LEVEL"; value: number }
  | { type: "QUEST_COMPLETED"; questId: string; label: string };

export type LocationType = "CITY" | "OUTPOST" | "WILDERNESS" | "HOSTILE_ZONE";

export type LocationPoint = {
  id: string;
  name: string;
  description: string;
  type: LocationPointType;
  x: number;
  y: number;
  destination: string;
};

export type WorldLocation = {
  id: string;
  name: string;
  description: string;
  lore: string;
  locationType: LocationType;
  navigationType: LocationNavigationType;
  featureDestination?: string;
  x: number;
  y: number;
  artwork: string | null;
  recommendedMinLevel: number;
  recommendedMaxLevel: number | null;
  initiallyUnlocked: boolean;
  displayOrder: number;
  requirements: LocationRequirement[];
  points: LocationPoint[];
};

export const WORLD_LOCATIONS: WorldLocation[] = [
  {
    id: "vesperfall",
    name: "Vesperfall",
    description: "The last functioning civilized settlement in this part of Othmar.",
    lore: "Its harbor, old walls and workshops shelter people facing the growing threat of the Haze. Valkor, Morvath and neutral inhabitants coexist under a council, though distrust and sabotage have begun to strain the peace.",
    locationType: "CITY",
    navigationType: "scene",
    x: 31,
    y: 62,
    artwork: "/assets/world/vesperfall.jpg",
    recommendedMinLevel: 1,
    recommendedMaxLevel: null,
    initiallyUnlocked: true,
    displayOrder: 0,
    requirements: [{ type: "MIN_LEVEL", value: 1 }],
    points: [
      { id: "quest-board", name: "Quest Board", description: "Accept available quests.", type: "quest_board", x: 31, y: 58, destination: "/quests" },
      { id: "council", name: "Council Hall", description: "Meet representatives of Vesperfall.", type: "npc", x: 52, y: 42, destination: "/quests" },
      { id: "market", name: "Workshop Market", description: "Browse the NPC shop.", type: "shop", x: 68, y: 64, destination: "/shop" },
      { id: "harbor", name: "Harbor Expeditions", description: "Choose an available expedition.", type: "expedition", x: 18, y: 72, destination: "/expeditions" },
    ],
  },
  {
    id: "mirewatch",
    name: "Mirewatch",
    description: "A dangerous borderland of marsh, forest and mountain.",
    lore: "Beyond Vesperfall, Mirewatch watches the roads that no longer feel safe.",
    locationType: "OUTPOST",
    navigationType: "scene",
    x: 45,
    y: 32,
    artwork: "/assets/world/mirewatch.jpg",
    recommendedMinLevel: 8,
    recommendedMaxLevel: null,
    initiallyUnlocked: false,
    displayOrder: 1,
    requirements: [
      { type: "MIN_LEVEL", value: 8 },
      { type: "QUEST_COMPLETED", questId: "travel-mirewatch", label: "Complete the road to Mirewatch" },
    ],
    points: [
      { id: "quests", name: "Border Quests", description: "Seek assignments from Mirewatch.", type: "quest_board", x: 38, y: 55, destination: "/quests" },
      { id: "expeditions", name: "Dangerous Pass", description: "Enter a Mirewatch expedition.", type: "expedition", x: 67, y: 62, destination: "/expeditions" },
    ],
  },
  {
    id: "nullgard",
    name: "Nullgard",
    description: "A central fortress standing against the Haze.",
    lore: "Nullgard is a fortress of long memory, where the old roads converge.",
    locationType: "CITY",
    navigationType: "scene",
    x: 61,
    y: 73,
    artwork: "/assets/world/nullgard.jpg",
    recommendedMinLevel: 12,
    recommendedMaxLevel: null,
    initiallyUnlocked: false,
    displayOrder: 2,
    requirements: [
      { type: "MIN_LEVEL", value: 12 },
      { type: "QUEST_COMPLETED", questId: "mirewatch-q6", label: "Complete The Growing Haze" },
    ],
    points: [
      { id: "quest-npc", name: "Fortress Envoy", description: "Speak to the fortress envoy.", type: "npc", x: 50, y: 52, destination: "/quests" },
      { id: "expedition", name: "Outer Ramparts", description: "Choose a fortress expedition.", type: "expedition", x: 72, y: 67, destination: "/expeditions" },
    ],
  },
  {
    id: "pit-of-oaths",
    name: "Pit of Oaths",
    description: "The arena where rival oaths are tested.",
    lore: "The Pit has witnessed generations of champions, but the arena has not yet opened through this interface.",
    locationType: "HOSTILE_ZONE",
    navigationType: "feature",
    featureDestination: "/arena",
    x: 56,
    y: 39,
    artwork: "/assets/world/pit_of_oaths.jpg",
    recommendedMinLevel: 5,
    recommendedMaxLevel: null,
    initiallyUnlocked: false,
    displayOrder: 3,
    requirements: [
      { type: "MIN_LEVEL", value: 10 },
      { type: "QUEST_COMPLETED", questId: "p1", label: "Complete Prísaha bez kráľa" },
    ],
    points: [],
  },
  {
    id: "duskrend",
    name: "Duskrend",
    description: "A remote eastern watchtower on hostile ground.",
    lore: "Its signal fires mark the edge of settled Othmar.",
    locationType: "OUTPOST",
    navigationType: "scene",
    x: 92,
    y: 46,
    artwork: null,
    recommendedMinLevel: 14,
    recommendedMaxLevel: null,
    initiallyUnlocked: false,
    displayOrder: 4,
    requirements: [{ type: "MIN_LEVEL", value: 14 }],
    points: [
      { id: "watch", name: "High Watch", description: "Review Duskrend assignments.", type: "special", x: 50, y: 46, destination: "/quests" },
      { id: "expedition", name: "Hostile Frontier", description: "Choose a frontier expedition.", type: "expedition", x: 68, y: 70, destination: "/expeditions" },
    ],
  },
  {
    id: "cinderwall",
    name: "Cinderwall",
    description: "Mountain ruins and passages scarred by ancient fire.",
    lore: "Cinderwall stands above the northern roads, abandoned and still dangerous.",
    locationType: "HOSTILE_ZONE",
    navigationType: "scene",
    x: 25,
    y: 16,
    artwork: "/assets/world/cinderwall.jpg",
    recommendedMinLevel: 10,
    recommendedMaxLevel: null,
    initiallyUnlocked: false,
    displayOrder: 5,
    requirements: [{ type: "MIN_LEVEL", value: 10 }],
    points: [
      { id: "ruins", name: "Cinder Ruins", description: "Explore an expedition through the ruins.", type: "dungeon", x: 43, y: 59, destination: "/expeditions" },
      { id: "boss", name: "Ashbound Passage", description: "A dangerous encounter, if available.", type: "boss", x: 70, y: 42, destination: "/expeditions" },
    ],
  },
  {
    id: "sunken-vaults",
    name: "Sunken Vaults",
    description: "Ancient underground structures beneath submerged ruins.",
    lore: "Old vault doors remain below the flooded stone, though their purpose is not widely known.",
    locationType: "WILDERNESS",
    navigationType: "scene",
    x: 80,
    y: 34,
    artwork: "/assets/world/sunken_vaults.jpg",
    recommendedMinLevel: 16,
    recommendedMaxLevel: null,
    initiallyUnlocked: false,
    displayOrder: 6,
    requirements: [{ type: "MIN_LEVEL", value: 16 }],
    points: [
      { id: "vault", name: "Flooded Vault", description: "Enter an available dungeon activity.", type: "dungeon", x: 48, y: 58, destination: "/expeditions" },
      { id: "story", name: "Vault Records", description: "Review vault-related story quests.", type: "quest_board", x: 72, y: 42, destination: "/quests" },
    ],
  },
  {
    id: "othmars-spire",
    name: "Othmar's Spire",
    description: "The summit where the first major saga reaches its climax.",
    lore: "The path to the Spire is reserved for those who have carried Othmar's story to its decisive turning point.",
    locationType: "HOSTILE_ZONE",
    navigationType: "scene",
    x: 72,
    y: 23,
    artwork: null,
    recommendedMinLevel: 20,
    recommendedMaxLevel: null,
    initiallyUnlocked: false,
    displayOrder: 7,
    requirements: [
      { type: "MIN_LEVEL", value: 20 },
      { type: "QUEST_COMPLETED", questId: "main-saga-finale", label: "Complete the first major saga finale" },
    ],
    points: [
      { id: "finale", name: "The Last Ascension", description: "Confront the story climax.", type: "boss", x: 52, y: 38, destination: "/quests" },
    ],
  },
  {
    id: "voidreach",
    name: "Voidreach",
    description: "A disturbed region beyond the known borders.",
    lore: "The edge of Othmar is marked by a wound that was never meant to open.",
    locationType: "WILDERNESS",
    navigationType: "scene",
    x: 22,
    y: 31,
    artwork: null,
    recommendedMinLevel: 20,
    recommendedMaxLevel: null,
    initiallyUnlocked: false,
    displayOrder: 8,
    requirements: [
      { type: "MIN_LEVEL", value: 20 },
      { type: "QUEST_COMPLETED", questId: "main-saga-finale", label: "Complete Othmar's Spire storyline" },
    ],
    points: [
      { id: "anomaly", name: "Reality Fracture", description: "Observe the postgame anomaly.", type: "special", x: 50, y: 55, destination: "/journal" },
    ],
  },
];
