"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type BossEncounterView = {
  id: string;
  slug: string;
  name: string;
  description: string;
  locationSlug: string | null;
  locationName: string | null;
  minLevel: number;
  maxLevel: number;
  isStoryBoss: boolean;
  available: boolean;
  lockedReason: string | null;
  defeatedAt: string | null;
  cooldownUntil: string | null;
};

export default function BossesPage() {
  const router = useRouter();
  const [encounters, setEncounters] = useState<BossEncounterView[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [pendingBossId, setPendingBossId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/bosses", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { encounters?: BossEncounterView[]; message?: string };
        if (!response.ok) throw new Error(body.message ?? "Boss encounters could not be loaded.");
        if (active) setEncounters(body.encounters ?? []);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Boss encounters could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function startEncounter(bossId: string) {
    setPendingBossId(bossId);
    setError("");
    try {
      const response = await fetch(`/api/bosses/${encodeURIComponent(bossId)}/start`, {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
      });
      const body = await response.json() as {
        encounter?: { combatId: string };
        message?: string;
      };
      if (!response.ok || !body.encounter) throw new Error(body.message ?? "Boss encounter could not be started.");
      router.push(`/journal/${encodeURIComponent(body.encounter.combatId)}`);
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : "Boss encounter could not be started.");
      setPendingBossId(null);
    }
  }

  if (loading) return <p>Loading boss encounters...</p>;

  return (
    <section>
      <h1>Boss Encounters</h1>
      {error && <p className="form-error" role="alert">{error}</p>}
      {encounters.length === 0 ? (
        <div className="panel">
          <h2>No encounters available</h2>
          <p>There are no boss encounters configured for this world yet.</p>
        </div>
      ) : (
        <div className="boss-encounter-list">
          {encounters.map((encounter) => (
            <article className="panel boss-encounter-card" key={encounter.id} data-testid={`boss-card-${encounter.slug}`}>
              <div>
                <p className="eyebrow">{encounter.isStoryBoss ? "Story Boss" : "Boss"} · Level {encounter.minLevel}–{encounter.maxLevel}</p>
                <h2>{encounter.name}</h2>
                <p>{encounter.description}</p>
                {encounter.locationName && <p>Location: {encounter.locationName}</p>}
                {!encounter.available && encounter.lockedReason && (
                  <p className="form-error" role="status">Unavailable: {encounter.lockedReason}</p>
                )}
              </div>
              <button
                className="button-primary"
                type="button"
                disabled={!encounter.available || pendingBossId !== null}
                onClick={() => void startEncounter(encounter.id)}
              >
                {pendingBossId === encounter.id ? "Starting..." : "Start Boss Encounter"}
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
