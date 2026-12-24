"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { CharacterDto } from "@/features/characters/contracts/character";
import type { AttributeName } from "@/features/characters/domain/attributes";
import { Panel } from "@/components/ui/panel";
import { CharacterPortrait } from "@/components/characters/character-portrait";

const ATTRIBUTES: readonly { key: AttributeName; label: string }[] = [
  { key: "strength", label: "Strength" },
  { key: "agility", label: "Agility" },
  { key: "intelligence", label: "Intelligence" },
  { key: "endurance", label: "Endurance" },
  { key: "luck", label: "Luck" },
];

export default function CharacterPage() {
  const [character, setCharacter] = useState<CharacterDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<AttributeName>("strength");
  const [points, setPoints] = useState(1);
  const [error, setError] = useState("");

  async function load() {
    const response = await fetch("/api/characters", { cache: "no-store" });
    if (response.ok) setCharacter((await response.json()).character);
    setLoading(false);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function allocate() {
    setError("");
    const response = await fetch("/api/characters/allocate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ attribute: selected, points }),
    });
    const body = await response.json();
    if (response.ok) setCharacter(body.character);
    else setError(body.message ?? "Allocation failed.");
  }

  if (loading) return <><h1>Character</h1><p>Loading character...</p></>;
  if (!character) {
    return (
      <>
        <p className="eyebrow">Identity pending</p>
        <h1>Character</h1>
        <Panel title="No character created">
          <p>Choose a name and race to begin.</p>
          <Link className="button-primary inline-button" href="/character/create">Create character</Link>
        </Panel>
      </>
    );
  }

  const xpLabel = character.level === 100
    ? "Maximum level"
    : `${character.xp} / ${character.xpForNextLevel} XP`;

  return (
    <>
      <p className={`eyebrow race-${character.race.toLowerCase()}`}>{character.race}</p>
      <h1>{character.name}</h1>
      <div className="character-overview">
        <div className="character-profile-portrait">
          <CharacterPortrait
            race={character.race}
            appearance={character.appearance}
            name={character.name}
          />
        </div>
        <div className="page-grid">
        <Panel title="Progression">
          <p>Level {character.level}</p>
          <p>{xpLabel}</p>
          {character.level < 100 && (
            <div className="progress-track" role="progressbar" aria-label="XP progress">
              <div style={{ width: `${character.xpProgressPercent}%` }} />
            </div>
          )}
          <p>Available points: <strong>{character.unspentAttributePoints}</strong></p>
        </Panel>
        <Panel title="Derived statistics">
          <dl className="stat-list">
            <div><dt>Maximum HP</dt><dd>{character.derivedStats.maximumHp}</dd></div>
            <div><dt>Physical damage</dt><dd>+{character.derivedStats.physicalDamageBonus.toFixed(3)}</dd></div>
            <div><dt>Armor penetration</dt><dd>+{character.derivedStats.physicalArmorPenetration.toFixed(3)}</dd></div>
            <div><dt>Dodge chance</dt><dd>{(character.derivedStats.dodgeChance * 100).toFixed(1)}%</dd></div>
            <div><dt>Magical damage</dt><dd>+{character.derivedStats.magicalDamageBonus.toFixed(3)}</dd></div>
            <div><dt>Mitigation</dt><dd>{(character.derivedStats.damageMitigation * 100).toFixed(1)}%</dd></div>
            <div><dt>Critical chance</dt><dd>{(character.derivedStats.criticalChance * 100).toFixed(1)}%</dd></div>
            <div><dt>Critical multiplier</dt><dd>{character.derivedStats.criticalDamageMultiplier.toFixed(3)}x</dd></div>
          </dl>
        </Panel>
        <Panel title="Attributes">
          <div className="attribute-grid">
            {ATTRIBUTES.map((attribute) => (
              <button
                type="button"
                key={attribute.key}
                className={selected === attribute.key ? "attribute-row selected" : "attribute-row"}
                onClick={() => setSelected(attribute.key)}
              >
                <span>{attribute.label}</span>
                <strong>{character[attribute.key]}</strong>
              </button>
            ))}
          </div>
          <div className="allocation-controls">
            <label htmlFor="points">Points</label>
            <input
              id="points"
              type="number"
              min={1}
              max={character.unspentAttributePoints}
              value={points}
              onChange={(event) => setPoints(Number(event.target.value))}
              disabled={character.unspentAttributePoints === 0}
            />
            <button
              type="button"
              className="button-primary"
              onClick={allocate}
              disabled={character.unspentAttributePoints === 0}
            >
              Allocate
            </button>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
        </Panel>
        <Panel title="Treasury">
          <p>Gold: <strong>{character.goldMinor}</strong> minor units</p>
          <p>Ash Seals: <strong>{character.ashSeals}</strong></p>
        </Panel>
        </div>
      </div>
    </>
  );
}
