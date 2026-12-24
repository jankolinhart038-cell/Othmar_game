"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { CharacterRace } from "@/features/characters/domain/races";
import { RACES, RACE_DETAILS } from "@/features/characters/domain/races";
import {
  getAppearanceFields,
  getDefaultAppearance,
  type AppearanceFieldName,
  type CharacterAppearance,
} from "@/features/characters/domain/appearance";
import { CharacterPortrait } from "./character-portrait";

export function CharacterCreateForm() {
  const router = useRouter();
  const [race, setRace] = useState<CharacterRace>("VALKOR");
  const [appearance, setAppearance] = useState<CharacterAppearance>(() => getDefaultAppearance("VALKOR"));
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const fields = getAppearanceFields(race);

  function chooseRace(nextRace: CharacterRace) {
    setRace(nextRace);
    setAppearance(getDefaultAppearance(nextRace));
  }

  function changeAppearance(field: AppearanceFieldName, value: string) {
    setAppearance((current) => ({ ...current, [field]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPending(true);
    try {
      const response = await fetch("/api/characters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, race, appearance }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.message ?? "Character creation failed.");
        return;
      }
      router.replace("/dashboard");
    } catch {
      setError("Could not connect to the character service.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="character-editor-layout" onSubmit={submit}>
      <div className="character-editor-preview">
        <p className="eyebrow">Live portrait</p>
        <CharacterPortrait race={race} appearance={appearance} name={name} />
      </div>

      <div className="character-editor-fields">
        <fieldset className="race-options">
          <legend>Choose your race</legend>
          {RACES.map((option) => (
            <button
              type="button"
              key={option}
              className="race-option"
              data-selected={race === option}
              data-race={option}
              aria-pressed={race === option}
              onClick={() => chooseRace(option)}
            >
              <strong>{RACE_DETAILS[option].label}</strong>
              <span>{RACE_DETAILS[option].description}</span>
            </button>
          ))}
        </fieldset>

        <section className="appearance-section" aria-labelledby="appearance-heading">
          <h2 id="appearance-heading">Shape your appearance</h2>
          <div className="appearance-fields">
            {fields.map((field) => (
              <label className="field" key={field.name}>
                <span>{field.label}</span>
                <select
                  name={field.name}
                  value={appearance[field.name]}
                  onChange={(event) => changeAppearance(field.name, event.target.value)}
                >
                  {field.options.map((option) => (
                    <option value={option.value} key={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </section>

        <label className="field character-name-field">
          <span>Character name</span>
          <input
            name="name"
            autoComplete="off"
            minLength={3}
            maxLength={20}
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>

        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button-primary" type="submit" disabled={pending}>
          {pending ? "Creating..." : "Create character"}
        </button>
      </div>
    </form>
  );
}
