"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type ExpeditionView = {
  id: string;
  slug: string;
  name: string;
  description: string;
  location: { id: string; name: string };
  difficulty: "EASY" | "NORMAL" | "HARD" | "VERY_HARD";
  difficultyOptions: Array<{
    difficulty: "EASY" | "NORMAL" | "HARD" | "VERY_HARD";
    rankProfile: { NORMAL: number; ELITE: number };
    estimatedDurationSeconds: number;
    estimatedXp: number;
    estimatedGold: number;
    enemyLevel: number;
    enemyLevelOffset: number;
    enemyStrengthMultiplier: number;
    durationMultiplier: number;
    rewardMultiplier: number;
    lootChanceMultiplier: number;
    maxItemDropsPerEncounter: number;
    possibleLoot: Array<{ name: string; rarity: string; chance: number }>;
  }>;
  recommendedLevel: number;
  minLevel: number;
  maxLevel: number;
  enemyMinLevel: number;
  enemyMaxLevel: number;
  encounterCount: number;
  rankProfile: { NORMAL: number; ELITE: number };
  estimatedDurationSeconds: number;
  estimatedXp: number;
  estimatedGold: number;
  possibleLoot: Array<{ name: string; rarity: string }>;
};

type QueueEntry = {
  id: string;
  activityType: "QUEST" | "EXPEDITION";
  activityId: string;
  difficulty?: "EASY" | "NORMAL" | "HARD" | "VERY_HARD";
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
  combatReportIds: string[];
  pendingItemCount: number;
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
  const [difficultyByOffer, setDifficultyByOffer] = useState<Record<string, ExpeditionView["difficulty"]>>({});
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [report, setReport] = useState<CombatReport | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(true);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [offerExpiresAt, setOfferExpiresAt] = useState<string | null>(null);
  const [characterLevel, setCharacterLevel] = useState(1);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const resolvingRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/activities", { cache: "no-store" });
      const body = await response.json();
      if (response.ok) {
        setExpeditions(body.available?.expeditions ?? []);
        setOfferExpiresAt(body.available?.offerExpiresAt ?? null);
        setCharacterLevel(body.available?.characterLevel ?? 1);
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
        router.refresh();
      }
    } catch {
      // Ignore transient background poll errors; manual refresh/resolve still works.
    } finally {
      resolvingRef.current = false;
    }
  }, [router]);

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

  async function scheduleExpedition(activityId: string, difficulty: ExpeditionView["difficulty"]) {
    if (pendingAction) return;
    setPendingAction(`schedule:${activityId}`);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "schedule", activityType: "EXPEDITION", activityId, difficulty }),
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

  async function retryExpedition(expeditionId: string) {
    if (pendingAction) return;
    setPendingAction(`retry:${expeditionId}`);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry", expeditionId }),
      });
      const body = await response.json();
      if (response.ok) {
        setQueue(body.queue ?? []);
        setSuccess("A new expedition lineup has been queued.");
      } else {
        setError(body.message ?? "Could not retry expedition.");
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
        setSuccess(body.reward?.items?.length
          ? `Moved ${body.reward.items.length} stored item(s) into your inventory.`
          : `Claimed ${body.reward?.xp ?? 0} XP and ${body.reward?.gold ?? 0} gold.`);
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
      {offerExpiresAt && (
        <p className="muted">
          Offers expire {new Date(offerExpiresAt).toLocaleString()} (server time).
        </p>
      )}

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
                const isBusy = pendingAction === `schedule:${expedition.id}`;
                const selectedDifficulty = difficultyByOffer[expedition.id] ?? "NORMAL";
                const selectedProfile = expedition.difficultyOptions.find(
                  (option) => option.difficulty === selectedDifficulty,
                ) ?? expedition.difficultyOptions.find((option) => option.difficulty === "NORMAL");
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
                    <label htmlFor={`difficulty-${expedition.id}`}>Difficulty</label>
                    <select
                      id={`difficulty-${expedition.id}`}
                      aria-label={`Difficulty for ${expedition.name}`}
                      value={selectedDifficulty}
                      onChange={(event) => {
                        const selected = expedition.difficultyOptions.find(
                          (option) => option.difficulty === event.target.value,
                        );
                        if (selected) {
                          setDifficultyByOffer((current) => ({
                            ...current,
                            [expedition.id]: selected.difficulty,
                          }));
                        }
                      }}
                    >
                      {expedition.difficultyOptions.map((option) => (
                        <option key={option.difficulty} value={option.difficulty}>
                          {option.difficulty.replace("_", " ")}
                        </option>
                      ))}
                    </select>
                    <p className="muted">
                      Recommended level {expedition.recommendedLevel}
                    </p>
                    <p className="muted">
                      {expedition.encounterCount} encounters · enemies approximately level {expedition.enemyMinLevel}–{expedition.enemyMaxLevel}
                    </p>
                    <p className="muted">
                      Selected difficulty: enemy level {selectedProfile?.enemyLevel} ({(selectedProfile?.enemyLevelOffset ?? 0) >= 0 ? "+" : ""}
                      {selectedProfile?.enemyLevelOffset ?? 0} offset) · enemy strength ×{selectedProfile?.enemyStrengthMultiplier}
                      · reward ×{selectedProfile?.rewardMultiplier} · timing ×{selectedProfile?.durationMultiplier}
                    </p>
                    <p className="muted">
                      Approximate profile: Normal ~{selectedProfile?.rankProfile.NORMAL.toFixed(1)} · Elite ~{selectedProfile?.rankProfile.ELITE.toFixed(1)}
                    </p>
                    <p className="muted">
                      Approximate rewards: {selectedProfile?.estimatedXp} XP · {selectedProfile?.estimatedGold} gold · approximately {selectedProfile?.estimatedDurationSeconds}s
                    </p>
                    {selectedProfile && selectedProfile.possibleLoot.length > 0 && (
                      <p className="muted">
                        Possible loot: {selectedProfile.possibleLoot.map((item) =>
                          `${item.rarity} ${item.name} (${Math.round(item.chance * 100)}% chance)`,
                        ).join(", ")} · up to {selectedProfile.maxItemDropsPerEncounter} item drop(s) per encounter
                      </p>
                    )}
                    <p className="muted">
                      Difficulty modifiers: {Math.round((selectedProfile?.lootChanceMultiplier ?? 1) * 100)}% loot chance.
                    </p>
                    {characterLevel < expedition.recommendedLevel && (
                      <p className="muted">
                        Your level is below the recommended level. This expedition may be difficult.
                      </p>
                    )}
                    {characterLevel > expedition.recommendedLevel && (
                      <p className="muted">
                        Your level is above the recommended level.
                      </p>
                    )}

                    <button
                      className="button-primary"
                      type="button"
                      disabled={isBusy || pendingAction !== null}
                      onClick={() => void scheduleExpedition(expedition.id, selectedDifficulty)}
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
              <p className="muted">XP and gold were credited after each encounter.</p>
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
                      <Link href={`/journal/${encodeURIComponent(combat.combatId)}`}>
                        Watch Encounter {index + 1} Playback
                      </Link>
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
                const isRetrying = pendingAction === `retry:${entry.resultId}`;
                const hasClaimableReward =
                  (entry.status === "COMPLETED" || entry.status === "FAILED") &&
                  entry.resultId &&
                  !entry.rewardClaimed &&
                  entry.pendingItemCount > 0;

                return (
                  <li key={entry.id} data-testid={`queue-entry-${entry.id}`}>
                    <span>{entry.activityType}</span>
                    <strong>{entry.name}</strong>
                    <small>Status: {entry.status}</small>

                    {entry.status === "ACTIVE" && (
                      <>
                        {entry.encounterCount !== null && (
                          <small>
                            Encounter: {Math.min(entry.currentEncounterIndex + 1, entry.encounterCount)} / {entry.encounterCount}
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
                        {entry.combatReportIds.map((combatId, index) => (
                          <Link key={combatId} href={`/journal/${encodeURIComponent(combatId)}`}>
                            View Encounter {index + 1} Report
                          </Link>
                        ))}
                        {entry.rewardSummary && (
                          <small>
                            Credited so far: {entry.rewardSummary.xp} XP · {entry.rewardSummary.gold} gold
                            {entry.pendingItemCount > 0
                              ? ` · ${entry.pendingItemCount} item(s) in central storage`
                              : ""}
                          </small>
                        )}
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
                            Credited: {entry.rewardSummary.xp} XP · {entry.rewardSummary.gold} gold
                            {entry.pendingItemCount > 0
                              ? ` · ${entry.pendingItemCount} item(s) in central storage`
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
                            <small>{entry.pendingItemCount > 0 ? "Reward Claimed" : "Items delivered or none pending"}</small>
                          )}
                          {entry.status === "FAILED" && entry.activityType === "EXPEDITION" && (
                            <button
                              type="button"
                              disabled={isRetrying || pendingAction !== null}
                              onClick={() => void retryExpedition(entry.resultId!)}
                            >
                              {isRetrying ? "Queuing..." : "Retry"}
                            </button>
                          )}
                        </div>
                        {entry.combatReportIds.map((combatId, index) => (
                          <Link key={combatId} href={`/journal/${encodeURIComponent(combatId)}`}>
                            View Encounter {index + 1} Report
                          </Link>
                        ))}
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
