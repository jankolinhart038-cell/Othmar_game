"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { RACE_DETAILS, RACES } from "@/features/characters/domain/races";

export default function CharacterCreatePage() {
  const router = useRouter();
  const [race, setRace] = useState<(typeof RACES)[number]>("VALKOR");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/characters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: form.get("name"), race }),
    });
    const body = await response.json();
    if (response.ok) router.push("/character");
    else setError(body.message ?? "Character creation failed.");
  }

  return (
    <main>
      <p className="eyebrow">Character creation</p>
      <h1>Choose your identity</h1>
      <form className="character-create" onSubmit={submit}>
        <div className="field">
          <label htmlFor="character-name">Character name</label>
          <input id="character-name" name="name" minLength={3} maxLength={20} pattern="[A-Za-z][A-Za-z0-9 _'-]*" required />
        </div>
        <fieldset className="race-options">
          <legend>Race</legend>
          {RACES.map((option) => (
            <button
              type="button"
              key={option}
              className={race === option ? `race-option selected race-${option.toLowerCase()}` : `race-option race-${option.toLowerCase()}`}
              onClick={() => setRace(option)}
              aria-pressed={race === option}
            >
              <strong>{RACE_DETAILS[option].label}</strong>
              <span>{RACE_DETAILS[option].description}</span>
            </button>
          ))}
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button-primary" type="submit">Create character</button>
      </form>
    </main>
  );
}
