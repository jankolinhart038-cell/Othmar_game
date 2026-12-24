import { CharacterCreateForm } from "@/components/characters/character-create-form";

export default function CharacterCreatePage() {
  return (
    <main className="character-create-page">
      <p className="eyebrow">Your first oath</p>
      <h1>Create your character</h1>
      <p className="character-create-intro">
        Choose a race, shape a likeness, and give your wanderer a name.
      </p>
      <CharacterCreateForm />
    </main>
  );
}
