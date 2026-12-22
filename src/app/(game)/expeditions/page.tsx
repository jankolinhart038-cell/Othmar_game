"use client";

import { useEffect, useState } from "react";

type Quest = { id: string; name: string; description: string; encounterLevel: number; durationSeconds: number; rewards: { xp: number; gold: number } };
type Expedition = { id: string; name: string; description: string; encounterCount: number; encounterIntervalSeconds: number; completionBonus: { xp: number; gold: number } };
type QueueEntry = { id: string; activityType: "QUEST" | "EXPEDITION"; activityId: string; position: number; status: string; startedAt: string | null };

export default function ExpeditionsPage() {
  const [quests, setQuests] = useState<Quest[]>([]);
  const [expeditions, setExpeditions] = useState<Expedition[]>([]);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const response = await fetch("/api/activities", { cache: "no-store" });
      const body = await response.json();
      if (response.ok) {
        setQuests(body.available.quests);
        setExpeditions(body.available.expeditions);
        setQueue(body.queue);
      } else setError(body.message ?? "Activities could not be loaded.");
    } catch {
      setError("Could not connect to the activity service.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function schedule(activityType: "QUEST" | "EXPEDITION", activityId: string) {
    setError("");
    const response = await fetch("/api/activities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "schedule", activityType, activityId }),
    });
    const body = await response.json();
    if (response.ok) setQueue(body.queue);
    else setError(body.message ?? "Could not schedule activity.");
  }

  async function cancel(entryId: string) {
    const response = await fetch("/api/activities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel", entryId }),
    });
    const body = await response.json();
    if (response.ok) setQueue(body.queue);
    else setError(body.message ?? "Could not cancel activity.");
  }

  return (
    <>
      <h1>Expeditions & Quests</h1>
      {loading && <p>Loading activities...</p>}
      {!loading && error && <p className="form-error" role="alert">{error}</p>}
      <div className="activity-layout">
        <section>
          <h2>Available quests</h2>
          <div className="shop-grid">
            {quests.map((quest) => (
              <article className="panel" key={quest.id}>
                <p className="eyebrow">Quest · Level {quest.encounterLevel}</p>
                <h3>{quest.name}</h3>
                <p>{quest.description}</p>
                <p>{quest.durationSeconds}s · {quest.rewards.xp} XP · {quest.rewards.gold} gold</p>
                <button className="button-primary" type="button" onClick={() => schedule("QUEST", quest.id)}>Schedule quest</button>
              </article>
            ))}
          </div>
          <h2>Expeditions</h2>
          <div className="shop-grid">
            {expeditions.map((expedition) => (
              <article className="panel" key={expedition.id}>
                <p className="eyebrow">Expedition · {expedition.encounterCount} encounters</p>
                <h3>{expedition.name}</h3>
                <p>{expedition.description}</p>
                <p>Interval {expedition.encounterIntervalSeconds}s · Completion {expedition.completionBonus.xp} XP / {expedition.completionBonus.gold} gold</p>
                <button className="button-primary" type="button" onClick={() => schedule("EXPEDITION", expedition.id)}>Schedule expedition</button>
              </article>
            ))}
          </div>
        </section>
        <aside className="panel">
          <h2>Activity Queue</h2>
          {queue.length === 0 ? <p>No activities scheduled.</p> : (
            <ol className="queue-list">
              {queue.map((entry) => (
                <li key={entry.id}>
                  <span>{entry.activityType}</span>
                  <strong>{entry.activityId}</strong>
                  <small>{entry.status}</small>
                  {entry.status === "QUEUED" && <button type="button" onClick={() => cancel(entry.id)}>Cancel</button>}
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </>
  );
}
