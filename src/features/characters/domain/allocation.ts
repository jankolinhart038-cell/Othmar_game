import { ATTRIBUTE_NAMES, type AttributeName, type CharacterAttributes } from "./attributes";
import { totalEarnedAttributePoints } from "./progression";

export type AllocatableCharacter = CharacterAttributes & {
  level: number;
  unspentAttributePoints: number;
};

export function validateAllocation(
  character: AllocatableCharacter,
  attribute: AttributeName,
  points: number,
) {
  if (!ATTRIBUTE_NAMES.includes(attribute)) throw new RangeError("Invalid attribute.");
  if (!Number.isInteger(points) || points < 1) throw new RangeError("Points must be a positive integer.");
  if (points > character.unspentAttributePoints) {
    throw new RangeError("Insufficient attribute points.");
  }

  const allocated =
    ATTRIBUTE_NAMES.reduce((sum, name) => sum + (character[name] - 10), 0);
  const earned = totalEarnedAttributePoints(character.level);
  if (allocated + character.unspentAttributePoints !== earned) {
    throw new Error("Character attribute state is inconsistent.");
  }

  return {
    ...character,
    [attribute]: character[attribute] + points,
    unspentAttributePoints: character.unspentAttributePoints - points,
  };
}
