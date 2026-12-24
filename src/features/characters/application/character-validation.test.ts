import { describe, expect, it } from "vitest";
import { getDefaultAppearance } from "../domain/appearance";
import { createCharacterSchema } from "./character-validation";

describe("character creation validation", () => {
  it("defaults appearance when older callers omit it", () => {
    const character = createCharacterSchema.parse({ name: "Ashwalker", race: "MORVATH" });
    expect(character.appearance).toEqual(getDefaultAppearance("MORVATH"));
  });

  it("accepts a complete appearance supported by the selected race", () => {
    const appearance = {
      ...getDefaultAppearance("VALKOR"),
      headShape: "broad",
      hairStyle: "braided",
      facialHair: "braided-beard",
      scars: "battle-scars",
    };
    expect(createCharacterSchema.parse({ name: "Ashwalker", race: "VALKOR", appearance }).appearance)
      .toEqual(appearance);
  });

  it("rejects cross-race and incomplete appearance values on the server", () => {
    const valkor = getDefaultAppearance("VALKOR");
    expect(createCharacterSchema.safeParse({
      name: "Ashwalker",
      race: "VALKOR",
      appearance: { ...valkor, eyeColor: "ember" },
    }).success).toBe(false);
    expect(createCharacterSchema.safeParse({
      name: "Ashwalker",
      race: "MORVATH",
      appearance: { ...getDefaultAppearance("MORVATH"), scars: "unknown" },
    }).success).toBe(false);
  });
});
