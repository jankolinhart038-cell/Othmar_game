"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { expeditionDifficultyEnergyCost } from "@/features/activities/domain/expedition-energy-config";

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

type QuestView = {
  id: string;
  slug: string;
  name: string;
  description: string;
  location: { slug: string; name: string };
  requiredLevel: number;
  state: "AVAILABLE" | "ACTIVE" | "COMPLETED" | "CLAIMED" | "LOCKED";
  objectives: Array<{
    type: string;
    targetId?: string;
    targetCount: number;
    label: string;
    progress: number;
  }>;
  rewards: {
    xp: number;
    gold: number;
    items: Array<{ templateId: string; rarity: string; quantity: number }>;
  };
  acceptedAt: string | null;
  completedAt: string | null;
  claimedAt: string | null;
};

type QueueEntry = {
  id: string;
  activityType: "QUEST" | "EXPEDITION";
  activityId: string;
  difficulty?: "EASY" | "NORMAL" | "HARD" | "VERY_HARD";
  name: string;
  locationName: string | null;
  position: number;
  status: string;
  scheduledAt: string;
  startedAt: string | null;
  completedAt: string | null;
  healingThreshold: number | null;
  resultId: string | null;
  nextEncounterAt: string | null;
  cooldownRemainingSeconds: number;
  cooldownSkipCost: number;
  endsAt: string | null;
  currentEncounterIndex: number;
  encounterCount: number | null;
  combatReportIds: string[];
  rewardSummary: {
    xp: number;
    gold: number;
    items: Array<{ templateId: string; rarity: string; quantity: number }>;
  } | null;
  pendingXp: number;
  pendingGold: number;
  pendingItemCount: number;
  rewardClaimed: boolean;
  claimedAt: string | null;
};

type CombatReport = {
  id: string;
  name: string;
  location: string;
  difficulty: string;
  encounterCount: number;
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

type ActivityStateBody = {
  log?: QueueEntry[];
  scheduled?: QueueEntry[];
  expeditionEnergy?: {
    available: number;
    maximum: number;
    consumed: number;
    reserved: number;
    refreshCount: number;
    refreshCost: number;
    dayKey: string;
  };
};

function formatRemainingSeconds(targetIso: string | null, nowMs: number) {
  if (!targetIso) return null;
  const diffSeconds = Math.max(0, Math.ceil((new Date(targetIso).getTime() - nowMs) / 1000));
  return diffSeconds;
}

function isFinished(entry: QueueEntry) {
  return entry.status === "COMPLETED" || entry.status === "FAILED";
}

function hasPendingRewards(entry: QueueEntry) {
  return entry.pendingXp > 0 || entry.pendingGold > 0 || entry.pendingItemCount > 0;
}

function describeRewards(entry: QueueEntry) {
  const parts: string[] = [];
  if (entry.pendingXp > 0) parts.push(`${entry.pendingXp} XP`);
  if (entry.pendingGold > 0) parts.push(`${entry.pendingGold} gold`);
  if (entry.pendingItemCount > 0) parts.push(`${entry.pendingItemCount} item(s)`);
  return parts.length > 0 ? parts.join(" · ") : "No rewards";
}

function expeditionEnergyCost(difficulty: ExpeditionView["difficulty"]) {
  return expeditionDifficultyEnergyCost(difficulty);
}

export default function ExpeditionsPage() {
  const router = useRouter();
  const [expeditions, setExpeditions] = useState<ExpeditionView[]>([]);
  const [difficultyByOffer, setDifficultyByOffer] = useState<Record<string, ExpeditionView["difficulty"]>>({});
  const [log, setLog] = useState<QueueEntry[]>([]);
  const [scheduled, setScheduled] = useState<QueueEntry[]>([]);
  const [availableQuests, setAvailableQuests] = useState<QuestView[]>([]);
  const [selectedLogEntryId, setSelectedLogEntryId] = useState<string | null>(null);
  const [report, setReport] = useState<CombatReport | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(true);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [offerExpiresAt, setOfferExpiresAt] = useState<string | null>(null);
  const [healingThreshold, setHealingThreshold] = useState(0.4);
  const [healingPercent, setHealingPercent] = useState(40);
  const [characterLevel, setCharacterLevel] = useState(1);
  const [expeditionEnergy, setExpeditionEnergy] = useState<ActivityStateBody["expeditionEnergy"]>();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const resolvingRef = useRef(false);
  const loadSeqRef = useRef(0);

  const applyActivityState = useCallback((body: ActivityStateBody) => {
    if (Array.isArray(body.log)) setLog(body.log);
    if (Array.isArray(body.scheduled)) setScheduled(body.scheduled);
    if (body.expeditionEnergy) setExpeditionEnergy(body.expeditionEnergy);
  }, []);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const response = await fetch("/api/activities", { cache: "no-store" });
      const body = await response.json();
      if (seq !== loadSeqRef.current) return;
      if (response.ok) {
        setExpeditions(body.available?.expeditions ?? []);
        setAvailableQuests(body.available?.quests ?? []);
        setOfferExpiresAt(body.available?.offerExpiresAt ?? null);
        setCharacterLevel(body.available?.characterLevel ?? 1);
        applyActivityState(body);
        const threshold = typeof body.healingThreshold === "number" ? body.healingThreshold : 0.4;
        setHealingThreshold(threshold);
        setHealingPercent(Math.round(threshold * 100));
      } else {
        setError(body.message ?? "Activities could not be loaded.");
      }
    } catch {
      if (seq === loadSeqRef.current) setError("Could not connect to the activity service.");
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [applyActivityState]);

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
      if (response.ok) {
        applyActivityState(body);
        router.refresh();
      }
    } catch {
      // Ignore transient background poll errors; manual refresh/resolve still works.
    } finally {
      resolvingRef.current = false;
    }
  }, [applyActivityState, router]);

  const hasActiveExpedition = log.some((entry) => entry.status === "ACTIVE");

  useEffect(() => {
    if (!hasActiveExpedition) return;
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      const due = log.some(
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
  }, [hasActiveExpedition, log, resolveDue]);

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
        applyActivityState(body);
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
        applyActivityState(body);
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
        applyActivityState(body);
        setSuccess("Queued activity cancelled.");
      } else {
        setError(body.message ?? "Could not cancel activity.");
      }
    } catch {
      setError("Could not connect to the activity service.");
    } finally {
      setPendingAction(null);
    }
  }

  async function refreshEnergy() {
    if (pendingAction) return;
    setPendingAction("refresh-energy");
    setError("");
    setSuccess("");
    try {
      const operationId = crypto.randomUUID();
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "refreshEnergy", operationId }),
      });
      const body = await response.json();
      if (response.ok) {
        applyActivityState(body);
        setSuccess("Expedition energy refreshed.");
      } else {
        setError(body.message ?? "Could not refresh expedition energy.");
      }
    } catch {
      setError("Could not connect to the activity service.");
    } finally {
      setPendingAction(null);
    }
  }

  async function skipCooldown(entryId: string) {
    if (pendingAction) return;
    setPendingAction(`skip:${entryId}`);
    setError("");
    setSuccess("");
    try {
      const operationId = crypto.randomUUID();
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "skipCooldown", entryId, operationId }),
      });
      const body = await response.json();
      if (response.ok) {
        applyActivityState(body);
        setSuccess("Expedition encounter cooldown skipped.");
      } else {
        setError(body.message ?? "Could not skip encounter cooldown.");
      }
    } catch {
      setError("Could not connect to the activity service.");
    } finally {
      setPendingAction(null);
    }
  }

  async function reorder(entryId: string, position: number) {
    if (pendingAction) return;
    setPendingAction(`reorder:${entryId}`);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reorder", entryId, position }),
      });
      const body = await response.json();
      if (response.ok) {
        applyActivityState(body);
        setSuccess("Scheduled queue order updated.");
      } else {
        setError(body.message ?? "Could not reorder activity.");
      }
    } catch {
      setError("Could not connect to the activity service.");
    } finally {
      setPendingAction(null);
    }
  }

  async function saveHealingThreshold() {
    if (pendingAction) return;
    const thresholdPercent = healingPercent / 100;
    if (!Number.isFinite(thresholdPercent) || thresholdPercent < 0 || thresholdPercent > 1) {
      setError("Healing threshold must be between 0% and 100%.");
      return;
    }
    setPendingAction("healing");
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "healing", thresholdPercent }),
      });
      const body = await response.json();
      if (response.ok) {
        const updated = typeof body.healing?.thresholdPercent === "number"
          ? body.healing.thresholdPercent
          : thresholdPercent;
        setHealingThreshold(updated);
        setHealingPercent(Math.round(updated * 100));
        setSuccess(`Automatic healing threshold set to ${Math.round(updated * 100)}%.`);
        await load();
      } else {
        setError(body.message ?? "Could not update the healing threshold.");
      }
    } catch {
      setError("Could not connect to the activity service.");
    } finally {
      setPendingAction(null);
    }
  }

  async function viewReport(activityId: string) {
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

  async function openLogEntry(entry: QueueEntry) {
    setSelectedLogEntryId(entry.id);
    setReport(null);
    setError("");
    if (entry.activityType === "EXPEDITION" && isFinished(entry) && entry.resultId) {
      await viewReport(entry.resultId);
    }
  }

  async function claimActivity(entry: QueueEntry) {
    if (pendingAction) return;
    setPendingAction(`claim:${entry.id}`);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entry.activityType === "QUEST"
          ? { action: "claimQuest", questId: entry.activityId }
          : { action: "claim", activityId: entry.resultId }),
      });
      const body = await response.json();
      if (response.ok) {
        // Remove the claimed entry from the log immediately without waiting for a reload.
        setLog((current) => current.filter((candidate) => candidate.id !== entry.id));
        setSelectedLogEntryId(null);
        setReport(null);
        const reward = body.reward ?? {};
        setSuccess(hasPendingRewards(entry) || reward.items?.length
          ? `Claimed ${reward.xp ?? 0} XP, ${reward.gold ?? 0} gold${reward.items?.length ? ` and ${reward.items.length} item(s)` : ""}.`
          : "Result acknowledged.");
        await load();
        router.refresh();
      } else {
        setError(body.message ?? "Could not claim activity rewards.");
      }
    } catch {
      setError("Could not connect to the activity service.");
    } finally {
      setPendingAction(null);
    }
  }

  const selectedEntry = log.find((entry) => entry.id === selectedLogEntryId) ?? null;
  const selectedQuest = selectedEntry?.activityType === "QUEST"
    ? availableQuests.find((quest) => quest.id === selectedEntry.activityId) ?? null
    : null;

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

      {expeditionEnergy && (
        <div className="panel" data-testid="expedition-energy">
          <p>
            Daily expedition energy: <strong>{expeditionEnergy.available}/{expeditionEnergy.maximum}</strong>
            {" · "}Reserved: {expeditionEnergy.reserved} · Consumed: {expeditionEnergy.consumed}
          </p>
          <p className="muted">
            EASY 10 · NORMAL 20 · HARD 30 · VERY HARD 40 · Refresh cost: {expeditionEnergy.refreshCost} Ash Seals
          </p>
          <button
            type="button"
            className="button-primary"
            disabled={pendingAction !== null}
            onClick={() => void refreshEnergy()}
          >
            Refresh Energy
          </button>
        </div>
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
                const selectedEnergyCost = expeditionEnergyCost(selectedDifficulty);
                const insufficientEnergy = (expeditionEnergy?.available ?? 0) < selectedEnergyCost;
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
                    <p data-testid={`expedition-cost-${expedition.slug}`}>
                      Energy cost: <strong>{selectedEnergyCost}</strong>
                      {insufficientEnergy && <span className="form-error"> · Insufficient available energy</span>}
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
                      disabled={isBusy || pendingAction !== null || insufficientEnergy}
                      onClick={() => void scheduleExpedition(expedition.id, selectedDifficulty)}
                    >
                      {isBusy ? "Starting..." : "Start Expedition"}
                    </button>
                  </article>
                );
              })}
            </div>
          )}

          {selectedEntry && (
            <section className="panel" style={{ marginTop: "1.25rem" }} data-testid="activity-detail">
              <div className="world-heading" style={{ marginBottom: "0.5rem" }}>
                <div>
                  <p className="eyebrow">
                    {selectedEntry.activityType === "EXPEDITION" ? "Expedition" : "Quest"} · {selectedEntry.status}
                    {isFinished(selectedEntry) ? " · Awaiting claim" : " · Running"}
                  </p>
                  <h2>{selectedEntry.name}</h2>
                </div>
                <button
                  className="button-secondary"
                  type="button"
                  onClick={() => { setSelectedLogEntryId(null); setReport(null); }}
                >
                  Close
                </button>
              </div>

              {selectedEntry.activityType === "EXPEDITION" && (
                <>
                  <p className="muted">
                    {report?.location ?? selectedEntry.locationName ?? "Unknown location"}
                    {selectedEntry.difficulty ? ` · ${selectedEntry.difficulty.replace("_", " ")} difficulty` : ""}
                    {selectedEntry.encounterCount !== null ? ` · ${selectedEntry.encounterCount} encounter(s)` : ""}
                  </p>
                  {report?.reason && <p className="muted">{report.reason}</p>}
                  {selectedEntry.status === "ACTIVE" && (
                    <>
                      {selectedEntry.encounterCount !== null && (
                        <p>
                          Encounter {Math.min(selectedEntry.currentEncounterIndex + 1, selectedEntry.encounterCount)} / {selectedEntry.encounterCount}
                        </p>
                      )}
                      {selectedEntry.nextEncounterAt && (
                        <p className="muted">
                          Next encounter in: {formatRemainingSeconds(selectedEntry.nextEncounterAt, nowMs)}s
                        </p>
                      )}
                      {selectedEntry.status === "ACTIVE" && selectedEntry.nextEncounterAt && (
                        <button
                          type="button"
                          disabled={pendingAction !== null}
                          onClick={() => void skipCooldown(selectedEntry.id)}
                        >
                          Skip Cooldown ({selectedEntry.cooldownSkipCost} Ash Seals)
                        </button>
                      )}
                      <button type="button" onClick={() => void resolveDue()}>Resolve Now</button>
                    </>
                  )}
                  {isFinished(selectedEntry) && (
                    <>
                      <p>
                        Rewards available: <strong>{describeRewards(selectedEntry)}</strong>
                      </p>
                      {selectedEntry.rewardSummary && (
                        <p className="muted">
                          Result totals: {selectedEntry.rewardSummary.xp} XP · {selectedEntry.rewardSummary.gold} gold
                          {selectedEntry.rewardSummary.items.length > 0
                            ? ` · ${selectedEntry.rewardSummary.items.map((item) => `${item.quantity}x ${item.templateId} (${item.rarity})`).join(", ")}`
                            : ""}
                        </p>
                      )}
                      {pendingAction === `report:${selectedEntry.resultId}` && <p className="muted">Loading report...</p>}
                      {report && (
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
                      )}
                    </>
                  )}
                  {selectedEntry.combatReportIds.map((combatId, index) => (
                    <Link key={combatId} href={`/journal/${encodeURIComponent(combatId)}`}>
                      View Encounter {index + 1} Report
                    </Link>
                  ))}
                  {selectedEntry.healingThreshold !== null && (
                    <p className="muted">
                      Auto-heals at or below {Math.round(selectedEntry.healingThreshold * 100)}% HP
                    </p>
                  )}
                </>
              )}

              {selectedEntry.activityType === "QUEST" && (
                <>
                  {selectedQuest && (
                    <>
                      <p className="muted">{selectedQuest.location.name} · {selectedQuest.description}</p>
                      <ul className="activity-list" style={{ marginTop: "0.75rem" }}>
                        {selectedQuest.objectives.map((objective, index) => (
                          <li key={`${objective.type}-${index}`}>
                            <strong>{objective.label}</strong> ({objective.progress} / {objective.targetCount})
                          </li>
                        ))}
                      </ul>
                      <p>
                        Rewards available: <strong>{describeRewards(selectedEntry)}</strong>
                      </p>
                      <p className="muted">
                        Quest rewards: {selectedQuest.rewards.xp} XP · {selectedQuest.rewards.gold} gold
                        {selectedQuest.rewards.items.length > 0
                          ? ` · ${selectedQuest.rewards.items.map((item) => `${item.quantity}x ${item.templateId} (${item.rarity})`).join(", ")}`
                          : ""}
                      </p>
                    </>
                  )}
                </>
              )}

              {isFinished(selectedEntry) && !selectedEntry.rewardClaimed && (
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.75rem" }}>
                  <button
                    className="button-primary"
                    type="button"
                    data-testid="claim-activity-reward"
                    disabled={pendingAction !== null}
                    onClick={() => void claimActivity(selectedEntry)}
                  >
                    {pendingAction === `claim:${selectedEntry.id}`
                      ? "Processing..."
                      : hasPendingRewards(selectedEntry) ? "Claim Reward" : "Acknowledge Result"}
                  </button>
                  {selectedEntry.status === "FAILED" && selectedEntry.activityType === "EXPEDITION" && (
                    <button
                      type="button"
                      disabled={pendingAction !== null}
                      onClick={() => void retryExpedition(selectedEntry.resultId!)}
                    >
                      {pendingAction === `retry:${selectedEntry.resultId}` ? "Queuing..." : "Retry"}
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
        </section>

        <aside className="panel">
          <section data-testid="healing-threshold-settings">
            <h2>Auto-Healing</h2>
            <p className="muted" data-testid="healing-threshold-value">
              Threshold: {Math.round(healingThreshold * 100)}% HP or less
            </p>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <label htmlFor="healing-threshold-input">Heal at or below (%)</label>
              <input
                id="healing-threshold-input"
                data-testid="healing-threshold-input"
                type="number"
                min={0}
                max={100}
                step={1}
                value={healingPercent}
                disabled={pendingAction !== null}
                onChange={(event) => setHealingPercent(Number(event.target.value))}
                style={{ width: "5rem" }}
              />
              <button
                type="button"
                data-testid="healing-threshold-save"
                disabled={pendingAction !== null}
                onClick={() => void saveHealingThreshold()}
              >
                {pendingAction === "healing" ? "Saving..." : "Save Threshold"}
              </button>
            </div>
            <p className="muted">
              After a victorious encounter at or below this HP percentage, healing consumables in your
              inventory (Crimson Tonic: 25 HP) are used automatically, up to your maximum HP. If there
              are not enough consumables, the expedition ends as FAILED while keeping the victory
              rewards already earned. Defeats are never revived.
            </p>
          </section>

          <h2>Activity Log</h2>
          {log.length === 0 ? (
            <p>No running or unclaimed activities.</p>
          ) : (
            <ol className="queue-list" data-testid="activity-log">
              {log.map((entry) => {
                const remainingNext = formatRemainingSeconds(entry.nextEncounterAt, nowMs);
                const remainingEnd = formatRemainingSeconds(entry.endsAt, nowMs);
                const isRetrying = pendingAction === `retry:${entry.resultId}`;
                return (
                  <li key={entry.id} data-testid={`queue-entry-${entry.id}`}>
                    <span>{entry.activityType}</span>
                    <strong>{entry.name}</strong>
                    <small>
                      Status: {entry.status}
                      {entry.status === "ACTIVE" ? " · Running" : " · Awaiting claim"}
                    </small>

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
                        {entry.cooldownSkipCost > 0 && (
                          <button
                            type="button"
                            disabled={pendingAction !== null}
                            onClick={() => void skipCooldown(entry.id)}
                          >
                            Skip Cooldown ({entry.cooldownSkipCost} Ash Seals)
                          </button>
                        )}
                        {entry.rewardSummary && (
                          <small>
                            Earned so far (claim after finish): {entry.rewardSummary.xp} XP · {entry.rewardSummary.gold} gold
                          </small>
                        )}
                      </>
                    )}

                    {isFinished(entry) && (
                      <>
                        <small>Rewards available: {describeRewards(entry)}</small>
                        {entry.status === "FAILED" && entry.activityType === "EXPEDITION" && (
                          <button
                            type="button"
                            disabled={isRetrying || pendingAction !== null}
                            onClick={() => void retryExpedition(entry.resultId!)}
                          >
                            {isRetrying ? "Queuing..." : "Retry"}
                          </button>
                        )}
                      </>
                    )}

                    <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.25rem" }}>
                      <button
                        type="button"
                        data-testid={`log-open-${entry.id}`}
                        disabled={pendingAction !== null}
                        onClick={() => void openLogEntry(entry)}
                      >
                        {isFinished(entry) ? "Open Result" : "Open Activity"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          <h2 style={{ marginTop: "1.25rem" }}>Scheduled</h2>
          {scheduled.length === 0 ? (
            <p>Nothing scheduled.</p>
          ) : (
            <ol className="queue-list" data-testid="scheduled-queue">
              {scheduled.map((entry) => {
                const queuedIndex = scheduled.findIndex((candidate) => candidate.id === entry.id);
                const isCancelling = pendingAction === `cancel:${entry.id}`;
                return (
                  <li key={entry.id} data-testid={`scheduled-entry-${entry.id}`}>
                    <span>{entry.activityType}</span>
                    <strong>{entry.name}</strong>
                    <small>Status: {entry.status}</small>
                    <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.25rem" }}>
                      <button
                        type="button"
                        data-testid={`queue-move-up-${entry.id}`}
                        aria-label={`Move ${entry.name} up`}
                        disabled={queuedIndex <= 0 || pendingAction !== null}
                        onClick={() => void reorder(entry.id, queuedIndex - 1)}
                      >
                        Move Up
                      </button>
                      <button
                        type="button"
                        data-testid={`queue-move-down-${entry.id}`}
                        aria-label={`Move ${entry.name} down`}
                        disabled={queuedIndex >= scheduled.length - 1 || pendingAction !== null}
                        onClick={() => void reorder(entry.id, queuedIndex + 1)}
                      >
                        Move Down
                      </button>
                      <button
                        type="button"
                        disabled={isCancelling || pendingAction !== null}
                        onClick={() => void cancel(entry.id)}
                      >
                        {isCancelling ? "Cancelling..." : "Cancel"}
                      </button>
                    </div>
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
