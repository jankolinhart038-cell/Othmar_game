import type { CharacterRace } from "./races";

export type AppearanceOption = { value: string; label: string };
export type AppearanceFieldName =
  | "headShape"
  | "eyeColor"
  | "hairStyle"
  | "facialHair"
  | "skinTone"
  | "runePattern"
  | "runeColor"
  | "boneGrowths"
  | "scars";

type OptionValue<T extends readonly AppearanceOption[]> = T[number]["value"];

const HEAD_SHAPES = [
  { value: "balanced", label: "Balanced" },
  { value: "angular", label: "Angular" },
  { value: "broad", label: "Broad" },
  { value: "narrow", label: "Narrow" },
] as const;

const HAIR_STYLES = [
  { value: "close-cropped", label: "Close-cropped" },
  { value: "braided", label: "Braided" },
  { value: "long", label: "Long" },
  { value: "wild", label: "Wild" },
  { value: "none", label: "Bare" },
] as const;

const FACIAL_HAIR = [
  { value: "none", label: "Clean / none" },
  { value: "short-beard", label: "Short beard" },
  { value: "full-beard", label: "Full beard" },
  { value: "braided-beard", label: "Braided beard" },
] as const;

const BONE_GROWTHS = [
  { value: "none", label: "Clean / none" },
  { value: "brow-spurs", label: "Brow spurs" },
  { value: "cheek-spurs", label: "Cheek spurs" },
  { value: "spine-crest", label: "Spine crest" },
] as const;

const SCARS = [
  { value: "none", label: "Clean / none" },
  { value: "single-scar", label: "Single scar" },
  { value: "battle-scars", label: "Battle scars" },
  { value: "ritual-scars", label: "Ritual scars" },
] as const;

const RACE_OPTIONS = {
  VALKOR: {
    eyeColor: [
      { value: "ice-blue", label: "Ice blue" },
      { value: "steel-grey", label: "Steel grey" },
      { value: "muted-gold", label: "Muted gold" },
    ],
    skinTone: [
      { value: "pale-ash", label: "Pale ash" },
      { value: "stone-grey", label: "Stone grey" },
      { value: "cold-ivory", label: "Cold ivory" },
    ],
    runePattern: [
      { value: "sealed-band", label: "Sealed band" },
      { value: "rune-lattice", label: "Rune lattice" },
      { value: "ward-mark", label: "Ward mark" },
    ],
    runeColor: [
      { value: "ice-blue", label: "Ice blue" },
      { value: "steel", label: "Steel" },
      { value: "muted-gold", label: "Muted gold" },
    ],
  },
  MORVATH: {
    eyeColor: [
      { value: "ember", label: "Ember" },
      { value: "violet", label: "Violet" },
      { value: "toxic-green", label: "Toxic green" },
      { value: "crimson", label: "Crimson" },
    ],
    skinTone: [
      { value: "ash-grey", label: "Ash grey" },
      { value: "coal", label: "Coal" },
      { value: "charred", label: "Charred" },
    ],
    runePattern: [
      { value: "fracture-veins", label: "Fracture veins" },
      { value: "root-vein", label: "Root vein" },
      { value: "torn-sigil", label: "Torn sigil" },
    ],
    runeColor: [
      { value: "carmine", label: "Carmine" },
      { value: "violet", label: "Violet" },
      { value: "ember-orange", label: "Ember orange" },
      { value: "toxic-green", label: "Toxic green" },
    ],
  },
} as const satisfies Record<
  CharacterRace,
  Record<"eyeColor" | "skinTone" | "runePattern" | "runeColor", readonly AppearanceOption[]>
>;

export type CharacterAppearance = {
  version: 1;
  headShape: OptionValue<typeof HEAD_SHAPES>;
  eyeColor: OptionValue<typeof RACE_OPTIONS.VALKOR.eyeColor> | OptionValue<typeof RACE_OPTIONS.MORVATH.eyeColor>;
  hairStyle: OptionValue<typeof HAIR_STYLES>;
  facialHair: OptionValue<typeof FACIAL_HAIR>;
  skinTone: OptionValue<typeof RACE_OPTIONS.VALKOR.skinTone> | OptionValue<typeof RACE_OPTIONS.MORVATH.skinTone>;
  runePattern: OptionValue<typeof RACE_OPTIONS.VALKOR.runePattern> | OptionValue<typeof RACE_OPTIONS.MORVATH.runePattern>;
  runeColor: OptionValue<typeof RACE_OPTIONS.VALKOR.runeColor> | OptionValue<typeof RACE_OPTIONS.MORVATH.runeColor>;
  boneGrowths: OptionValue<typeof BONE_GROWTHS>;
  scars: OptionValue<typeof SCARS>;
};

export type AppearanceField = {
  name: AppearanceFieldName;
  label: string;
  options: readonly AppearanceOption[];
};

const DEFAULT_APPEARANCE: Record<CharacterRace, CharacterAppearance> = {
  VALKOR: {
    version: 1,
    headShape: "balanced",
    eyeColor: "ice-blue",
    hairStyle: "close-cropped",
    facialHair: "none",
    skinTone: "stone-grey",
    runePattern: "sealed-band",
    runeColor: "ice-blue",
    boneGrowths: "none",
    scars: "none",
  },
  MORVATH: {
    version: 1,
    headShape: "angular",
    eyeColor: "ember",
    hairStyle: "wild",
    facialHair: "none",
    skinTone: "ash-grey",
    runePattern: "fracture-veins",
    runeColor: "carmine",
    boneGrowths: "brow-spurs",
    scars: "single-scar",
  },
};

export function getAppearanceFields(race: CharacterRace): AppearanceField[] {
  const palette = RACE_OPTIONS[race];
  return [
    { name: "headShape", label: "Head shape", options: HEAD_SHAPES },
    { name: "eyeColor", label: "Eye color", options: palette.eyeColor },
    { name: "hairStyle", label: "Hair", options: HAIR_STYLES },
    { name: "facialHair", label: "Facial hair", options: FACIAL_HAIR },
    { name: "skinTone", label: "Skin tone", options: palette.skinTone },
    { name: "runePattern", label: "Rune pattern", options: palette.runePattern },
    { name: "runeColor", label: "Rune color", options: palette.runeColor },
    { name: "boneGrowths", label: "Bone growths", options: BONE_GROWTHS },
    { name: "scars", label: "Scars", options: SCARS },
  ];
}

export function getDefaultAppearance(race: CharacterRace): CharacterAppearance {
  return { ...DEFAULT_APPEARANCE[race] };
}

export function isCharacterAppearanceForRace(
  value: unknown,
  race: CharacterRace,
): value is CharacterAppearance {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.version !== 1) return false;

  return getAppearanceFields(race).every(({ name, options }) =>
    options.some((option) => option.value === candidate[name]),
  );
}

export function readCharacterAppearance(value: unknown, race: CharacterRace): CharacterAppearance {
  if (value === null || value === undefined) return getDefaultAppearance(race);
  if (!isCharacterAppearanceForRace(value, race)) {
    throw new Error("Stored character appearance is invalid.");
  }
  return value;
}
