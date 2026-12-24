import { describe, expect, it } from "vitest";
import {
  getAppearanceFields,
  getDefaultAppearance,
  isCharacterAppearanceForRace,
  readCharacterAppearance,
} from "./appearance";

describe("character appearance", () => {
  it("preserves the legacy editor choices for each race", () => {
    const valkor = getAppearanceFields("VALKOR");
    const morvath = getAppearanceFields("MORVATH");
    const choices = (raceFields: typeof valkor, field: string) =>
      raceFields.find((entry) => entry.name === field)?.options.map((option) => option.value);

    expect(choices(valkor, "headShape")).toEqual(["balanced", "angular", "broad", "narrow"]);
    expect(choices(valkor, "eyeColor")).toEqual(["ice-blue", "steel-grey", "muted-gold"]);
    expect(choices(valkor, "hairStyle")).toEqual(["close-cropped", "braided", "long", "wild", "none"]);
    expect(choices(valkor, "facialHair")).toEqual(["none", "short-beard", "full-beard", "braided-beard"]);
    expect(choices(valkor, "skinTone")).toEqual(["pale-ash", "stone-grey", "cold-ivory"]);
    expect(choices(valkor, "runePattern")).toEqual(["sealed-band", "rune-lattice", "ward-mark"]);
    expect(choices(valkor, "runeColor")).toEqual(["ice-blue", "steel", "muted-gold"]);
    expect(choices(valkor, "boneGrowths")).toEqual(["none", "brow-spurs", "cheek-spurs", "spine-crest"]);
    expect(choices(valkor, "scars")).toEqual(["none", "single-scar", "battle-scars", "ritual-scars"]);
    expect(choices(morvath, "eyeColor")).toEqual(["ember", "violet", "toxic-green", "crimson"]);
    expect(choices(morvath, "skinTone")).toEqual(["ash-grey", "coal", "charred"]);
    expect(choices(morvath, "runePattern")).toEqual(["fracture-veins", "root-vein", "torn-sigil"]);
    expect(choices(morvath, "runeColor")).toEqual(["carmine", "violet", "ember-orange", "toxic-green"]);
  });

  it("provides versioned race-specific defaults and reads legacy null values safely", () => {
    expect(getDefaultAppearance("VALKOR")).toMatchObject({
      version: 1,
      headShape: "balanced",
      eyeColor: "ice-blue",
      hairStyle: "close-cropped",
      runePattern: "sealed-band",
    });
    expect(getDefaultAppearance("MORVATH")).toMatchObject({
      version: 1,
      headShape: "angular",
      eyeColor: "ember",
      hairStyle: "wild",
      runePattern: "fracture-veins",
    });
    expect(readCharacterAppearance(null, "MORVATH")).toEqual(getDefaultAppearance("MORVATH"));
  });

  it("rejects values that are invalid for the selected race", () => {
    const valkorDefaults = getDefaultAppearance("VALKOR");
    const morvathDefaults = getDefaultAppearance("MORVATH");

    expect(isCharacterAppearanceForRace(valkorDefaults, "VALKOR")).toBe(true);
    expect(isCharacterAppearanceForRace({ ...valkorDefaults, eyeColor: "ember" }, "VALKOR")).toBe(false);
    expect(isCharacterAppearanceForRace({ ...morvathDefaults, version: 2 }, "MORVATH")).toBe(false);
    expect(() => readCharacterAppearance({ ...valkorDefaults, runeColor: "carmine" }, "VALKOR")).toThrow(
      "Stored character appearance is invalid.",
    );
  });
});
