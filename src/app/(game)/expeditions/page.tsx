"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ItemArtwork } from "@/components/items/item-artwork";

type ExpeditionEnemy = {
  id: string;
  slug: string;
  name: string;
  rank: string;
  minLevel: number;
  maxLevel: number;
  image?: string;
};

type ExpeditionView = {
  id: string;
  slug: string;
  name: string;
  description: string;
  location: { id: string; name: string };
  minLevel: number;
  maxLevel: number;
  encounterCount: number;
  encounterIntervalSeconds: number;
  enemies: ExpeditionEnemy[];
  rewards: {
    xpPerEnemy: number;
    goldPerEnemy: number;
    itemDrops: Array<{ templateId: string; rarity: string; quantity: number; chance: number }>;
  };
  completionBonus: {
    xp: number;
    gold: number;
    items: Array<{ templateId: string; rarity: string; quantity: number }>;
  };
};

type QueueEntry = {
  id: string;
  activityType: "QUEST" | "EXPEDITION";
  activityId: string;
  name: string;
  position: number;
  status: string;
  scheduledAt: string;
  startedAt: string | null;
  completedAt: string | null;
  resultId: string | null;
  nextEncounterAt: string | null;
  endsAt: string | null;
  currentEncounterIndex: number;
  encounterCount: number | null;
  rewardSummary: {
    xp: number;
    gold: number;
    items: Array<{ templateId: string; rarity: string; quantity: number }>;
  } | null;
  rewardClaimed: boolean;
  claimedAt: string | null;
};

type CombatReport = {
  id: string;
  name: string;
  status: "COMPLETED" | "FAILED";
  startedAt: string;
  completedAt: string;
  xpEarned: number;
  goldEarned: number;
  combatResults: Array<{
    combatId: string;
    status: string;
    totalTurns: number;
    initialCombatantSnapshots: Array<{ name: string; maximumHp: number }>;
    finalCombatantStates: Array<{ name: string; remainingHp: number }>;
  }>;
  storedItemRewards: Array<{ templateId: string; rarity: string; quantity: number }>;
  reason: string | null;
};

function formatRemainingSeconds(targetIso: string | null, nowMs: number) {
  if (!targetIso) return null;
  const diffSeconds = Math.max(0, Math.ceil((new Date(targetIso).getTime() - nowMs) / 1000));
  return diffSeconds;
}

export default function ExpeditionsPage() {
  const router = useRouter();
  const [expeditions, setExpeditions] = useState<ExpeditionView[]>([]);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [report, setReport] = useState<CombatReport | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(true);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const resolvingRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/activities", { cache: "no-store" });
      const body = await response.json();
      if (response.ok) {
        setExpeditions(body.available?.expeditions ?? []);
        setQueue(body.queue ?? []);
      } else {
        setError(body.message ?? "Activities could not be loaded.");
      }
    } catch {
      setError("Could not connect to the activity service.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const resolveDue = useCallback(async () => {
    if (resolvingRef.current) return;
    resolvingRef.current = true;
    try {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resolve" }),
      });
      const body = await response.json();
      if (response.ok && body.queue) {
        setQueue(body.queue);
      }
    } catch {
      // Ignore transient background poll errors; manual refresh/resolve still works.
    } finally {
      resolvingRef.current = false;
    }
  }, []);

  const hasActiveExpedition = queue.some((entry) => entry.status === "ACTIVE");

  useEffect(() => {
    if (!hasActiveExpedition) return;
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      const due = queue.some(
        (entry) =>
          entry.status === "ACTIVE" &&
          entry.nextEncounterAt &&
          new Date(entry.nextEncounterAt).getTime() <= current,
      );
      if (due) {
        void resolveDue();
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [hasActiveExpedition, queue, resolveDue]);

  async function scheduleExpedition(activityId: string) {
    if (pendingAction) return;
    setPendingAction(`schedule:${activityId}`);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "schedule", activityType: "EXPEDITION", activityId }),
      });
      const body = await response.json();
      if (response.ok) {
        setQueue(body.queue ?? []);
        setSuccess("Expedition started.");
      } else {
        setError(body.message ?? "Could not start expedition.");
      }
    } catch {
      setError("Could not connect to the activity service.");
    } finally {
      setPendingAction(null);
    }
  }

  async function cancel(entryId: string) {
    if (pendingAction) return;
    setPendingAction(`cancel:${entryId}`);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", entryId }),
      });
      const body = await response.json();
      if (response.ok) {
        setQueue(body.queue ?? []);
        setSuccess("Queued expedition cancelled.");
      } else {
        setError(body.message ?? "Could not cancel activity.");
      }
    } catch {
      setError("Could not connect to the activity service.");
    } finally {
      setPendingAction(null);
    }
  }

  async function claimReward(activityId: string) {
    if (pendingAction) return;
    setPendingAction(`claim:${activityId}`);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claim", activityId }),
      });
      const body = await response.json();
      if (response.ok) {
        setSuccess(`Claimed ${body.reward?.xp ?? 0} XP and ${body.reward?.gold ?? 0} gold.`);
        await load();
        router.refresh();
      } else {
        setError(body.message ?? "Could not claim expedition rewards.");
      }
    } catch {
      setError("Could not connect to the activity service.");
    } finally {
      setPendingAction(null);
    }
  }

  async function viewReport(activityId: string) {
    if (pendingAction) return;
    setPendingAction(`report:${activityId}`);
    setError("");
    try {
      const response = await fetch(`/api/activities?report=${encodeURIComponent(activityId)}`, {
        cache: "no-store",
      });
      const body = await response.json();
      if (response.ok) {
        setReport(body.report);
      } else {
        setError(body.message ?? "Could not load expedition report.");
      }
    } catch {
      setError("Could not connect to the activity service.");
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <>
      <div className="world-heading">
        <div>
          <p className="eyebrow">Frontier Operations</p>
          <h1>Expeditions</h1>
        </div>
        <button
          className="button-secondary"
          type="button"
          onClick={() => void load()}
          disabled={loading || pendingAction !== null}
        >
          Refresh
        </button>
      </div>

      {loading && <p>Loading expeditions...</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {success && <p className="status-message" role="status">{success}</p>}

      <div className="activity-layout">
        <section>
          <h2>Available Expeditions</h2>
          {!loading && expeditions.length === 0 ? (
            <div className="panel">
              <p>No expeditions are unlocked for your current level and location.</p>
            </div>
          ) : (
            <div className="shop-grid">
              {expeditions.map((expedition) => {
                const totalDuration = expedition.encounterCount * expedition.encounterIntervalSeconds;
                const isBusy = pendingAction === `schedule:${expedition.id}`;
                return (
                  <article
                    className="panel"
                    key={expedition.id}
                    data-testid={`expedition-card-${expedition.slug}`}
                  >
                    <p className="eyebrow">
                      {expedition.location.name} · Level {expedition.minLevel}–{expedition.maxLevel}
                    </p>
                    <h3>{expedition.name}</h3>
                    <p>{expedition.description}</p>
                    <p className="muted">
                      {expedition.encounterCount} encounters · {totalDuration}s total ({expedition.encounterIntervalSeconds}s each)
                    </p>

                    <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", margin: "0.75rem 0" }}>
                      {expedition.enemies.map((enemy) => (
                        <div
                          key={enemy.id}
                          style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}
                        >
                          <ItemArtwork
                            src={enemy.image ?? "/assets/placeholder.png"}
                            alt={enemy.name}
                            size={36}
                          />
                          <span>
                            {enemy.name} ({enemy.rank})
                          </span>
                        </div>
                      ))}
                    </div>

                    <p>
                      Per enemy: {expedition.rewards.xpPerEnemy} XP / {expedition.rewards.goldPerEnemy} gold
                      <br />
                      Completion bonus: {expedition.completionBonus.xp} XP / {expedition.completionBonus.gold} gold
                    </p>

                    {expedition.rewards.itemDrops.length > 0 && (
                      <p className="muted">
                        Drops:{" "}
                        {expedition.rewards.itemDrops
                          .map((drop) => `${drop.templateId} (${Math.round(drop.chance * 100)}%)`)
                          .join(", ")}
                      </p>
                    )}

                    <button
                      className="button-primary"
                      type="button"
                      disabled={isBusy || pendingAction !== null}
                      onClick={() => void scheduleExpedition(expedition.id)}
                    >
                      {isBusy ? "Starting..." : "Start Expedition"}
                    </button>
                  </article>
                );
              })}
            </div>
          )}

          {report && (
            <section className="panel" style={{ marginTop: "1.25rem" }} data-testid="expedition-report">
              <div className="world-heading" style={{ marginBottom: "0.5rem" }}>
                <div>
                  <p className="eyebrow">Expedition Report · {report.status}</p>
                  <h2>{report.name}</h2>
                </div>
                <button
                  className="button-secondary"
                  type="button"
                  onClick={() => setReport(null)}
                >
                  Close
                </button>
              </div>
              {report.reason && <p className="muted">{report.reason}</p>}
              <p>
                Earned: <strong>{report.xpEarned} XP</strong> · <strong>{report.goldEarned} gold</strong>
              </p>
              {report.storedItemRewards.length > 0 && (
                <p>
                  Items:{" "}
                  {report.storedItemRewards
                    .map((item) => `${item.quantity}x ${item.templateId} (${item.rarity})`)
                    .join(", ")}
                </p>
              )}
              <ul className="activity-list" style={{ marginTop: "0.75rem" }}>
                {report.combatResults.map((combat, index) => {
                  const playerStart = combat.initialCombatantSnapshots[0];
                  const enemyStart = combat.initialCombatantSnapshots[1];
                  const playerEnd = combat.finalCombatantStates[0];
                  return (
                    <li key={combat.combatId}>
                      <strong>
                        Encounter {index + 1}: {playerStart?.name} vs {enemyStart?.name}
                      </strong>
                      <div>
                        Result: <strong>{combat.status}</strong> in {combat.totalTurns} turns · Remaining HP:{" "}
                        {playerEnd?.remainingHp ?? 0} / {playerStart?.maximumHp ?? 0}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </section>

        <aside className="panel">
          <h2>Activity Queue</h2>
          {queue.length === 0 ? (
            <p>No expeditions in queue.</p>
          ) : (
            <ol className="queue-list" data-testid="activity-queue">
              {queue.map((entry) => {
                const remainingNext = formatRemainingSeconds(entry.nextEncounterAt, nowMs);
                const remainingEnd = formatRemainingSeconds(entry.endsAt, nowMs);
                const isClaiming = pendingAction === `claim:${entry.resultId}`;
                const isCancelling = pendingAction === `cancel:${entry.id}`;
                const isLoadingReport = pendingAction === `report:${entry.resultId}`;
                const hasClaimableReward =
                  (entry.status === "COMPLETED" || entry.status === "FAILED") &&
                  entry.resultId &&
                  !entry.rewardClaimed &&
                  entry.rewardSummary &&
                  (entry.rewardSummary.xp > 0 ||
                    entry.rewardSummary.gold > 0 ||
                    entry.rewardSummary.items.length > 0);

                return (
                  <li key={entry.id} data-testid={`queue-entry-${entry.id}`}>
                    <span>{entry.activityType}</span>
                    <strong>{entry.name}</strong>
                    <small>Status: {entry.status}</small>

                    {entry.status === "ACTIVE" && (
                      <>
                        {entry.encounterCount !== null && (
                          <small>
                            Encounter: {entry.currentEncounterIndex} / {entry.encounterCount}
                          </small>
                        )}
                        {remainingNext !== null && (
                          <small data-testid="expedition-timer">
                            Next encounter in: {remainingNext}s
                            {remainingEnd !== null && remainingEnd !== remainingNext
                              ? ` (Total: ${remainingEnd}s)`
                              : ""}
                          </small>
                        )}
                        <button
                          type="button"
                          onClick={() => void resolveDue()}
                        >
                          Resolve Now
                        </button>
                      </>
                    )}

                    {entry.status === "QUEUED" && (
                      <button
                        type="button"
                        disabled={isCancelling || pendingAction !== null}
                        onClick={() => void cancel(entry.id)}
                      >
                        {isCancelling ? "Cancelling..." : "Cancel"}
                      </button>
                    )}

                    {(entry.status === "COMPLETED" || entry.status === "FAILED") && entry.resultId && (
                      <>
                        {entry.rewardSummary && (
                          <small>
                            Reward: {entry.rewardSummary.xp} XP · {entry.rewardSummary.gold} gold
                            {entry.rewardSummary.items.length > 0
                              ? ` · ${entry.rewardSummary.items.length} item(s)`
                              : ""}
                          </small>
                        )}
                        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.25rem" }}>
                          <button
                            type="button"
                            disabled={isLoadingReport || pendingAction !== null}
                            onClick={() => void viewReport(entry.resultId!)}
                          >
                            {isLoadingReport ? "Loading..." : "View Report"}
                          </button>
                          {hasClaimableReward ? (
                            <button
                              className="button-primary"
                              type="button"
                              disabled={isClaiming || pendingAction !== null}
                              onClick={() => void claimReward(entry.resultId!)}
                            >
                              {isClaiming ? "Claiming..." : "Claim Reward"}
                            </button>
                          ) : (
                            <small>Reward Claimed</small>
                          )}
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </aside>
      </div>
    </>
  );
}
