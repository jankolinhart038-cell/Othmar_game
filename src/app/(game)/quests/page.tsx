"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ItemArtwork } from "@/components/items/item-artwork";

type QuestObjectiveView = {
  type: string;
  targetId?: string;
  targetCount: number;
  label: string;
  progress: number;
};

type QuestRewardItemView = {
  templateId: string;
  rarity: string;
  quantity: number;
};

type QuestView = {
  id: string;
  slug: string;
  name: string;
  description: string;
  location: { slug: string; name: string };
  requiredLevel: number;
  prerequisiteIds: string[];
  objectives: QuestObjectiveView[];
  rewards: {
    xp: number;
    gold: number;
    ashSeals?: number;
    ashRewardMin?: number;
    ashRewardMax?: number;
    items: QuestRewardItemView[];
  };
  state: "AVAILABLE" | "ACTIVE" | "COMPLETED" | "CLAIMED" | "LOCKED";
  acceptedAt: string | null;
  completedAt: string | null;
  claimedAt: string | null;
};

const stateLabels: Record<QuestView["state"], string> = {
  AVAILABLE: "Available",
  ACTIVE: "Active",
  COMPLETED: "Ready to claim",
  CLAIMED: "Claimed",
  LOCKED: "Locked",
};

export default function QuestsPage() {
  const router = useRouter();
  const [quests, setQuests] = useState<QuestView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [pendingQuestId, setPendingQuestId] = useState<string | null>(null);

  const loadQuests = useCallback(async () => {
    try {
      const response = await fetch("/api/activities", { cache: "no-store" });
      const body = await response.json();
      if (response.ok) {
        setQuests(body.available?.quests ?? []);
      } else {
        setError(body.message ?? "Quests could not be loaded.");
      }
    } catch {
      setError("Could not connect to the quest service.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadQuests(), 0);
    return () => window.clearTimeout(timer);
  }, [loadQuests]);

  async function acceptQuest(questId: string) {
    if (pendingQuestId) return;
    setPendingQuestId(questId);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "acceptQuest", questId }),
      });
      const body = await response.json();
      if (response.ok) {
        setQuests(body.quests ?? []);
        setSuccess("Quest accepted.");
      } else {
        setError(body.message ?? "Could not accept quest.");
      }
    } catch {
      setError("Could not connect to the quest service.");
    } finally {
      setPendingQuestId(null);
    }
  }

  async function claimQuest(questId: string) {
    if (pendingQuestId) return;
    setPendingQuestId(questId);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claimQuest", questId }),
      });
      const body = await response.json();
      if (response.ok) {
        setSuccess(`Claimed ${body.reward?.xp ?? 0} XP, ${body.reward?.gold ?? 0} gold and ${body.reward?.ashSeals ?? 0} Ash Seals.`);
        await loadQuests();
        router.refresh();
      } else {
        setError(body.message ?? "Could not claim quest reward.");
      }
    } catch {
      setError("Could not connect to the quest service.");
    } finally {
      setPendingQuestId(null);
    }
  }

  const orderedQuests = [...quests].sort((a, b) => {
    const priority: Record<QuestView["state"], number> = {
      COMPLETED: 0,
      ACTIVE: 1,
      AVAILABLE: 2,
      LOCKED: 3,
      CLAIMED: 4,
    };
    return priority[a.state] - priority[b.state];
  });

  return (
    <>
      <div className="world-heading">
        <div>
          <p className="eyebrow">Vesperfall Board</p>
          <h1>Quests</h1>
        </div>
        <button
          className="button-secondary"
          type="button"
          onClick={() => void loadQuests()}
          disabled={loading || pendingQuestId !== null}
        >
          Refresh
        </button>
      </div>

      {loading && <p>Loading quests...</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {success && <p className="status-message" role="status">{success}</p>}

      {!loading && orderedQuests.length === 0 && (
        <div className="panel">
          <h2>Quest Journal</h2>
          <p>No quests are currently available.</p>
        </div>
      )}

      {!loading && orderedQuests.length > 0 && (
        <div className="shop-grid">
          {orderedQuests.map((quest) => {
            const isBusy = pendingQuestId === quest.id;
            return (
              <article
                className={`panel ${quest.state === "LOCKED" ? "locked" : ""}`}
                key={quest.id}
                data-testid={`quest-card-${quest.slug}`}
              >
                <p className="eyebrow">
                  {quest.location.name} · Level {quest.requiredLevel} · {stateLabels[quest.state]}
                </p>
                <h2>{quest.name}</h2>
                <p>{quest.description}</p>

                <ul className="activity-list" aria-label="Quest objectives">
                  {quest.objectives.map((objective, index) => (
                    <li key={`${quest.id}-obj-${index}`}>
                      <div>
                        <strong>{objective.label}</strong>{" "}
                        <span className="muted">
                          ({objective.progress} / {objective.targetCount})
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>

                {quest.state === "LOCKED" && (
                  <p className="muted">
                    Requires level {quest.requiredLevel}
                    {quest.prerequisiteIds.length > 0
                      ? ` and quest: ${quest.prerequisiteIds.join(", ")}`
                      : ""}
                    .
                  </p>
                )}

                <div style={{ marginTop: "0.75rem" }}>
                  <p className="eyebrow">Rewards</p>
                  <p>
                    {quest.rewards.xp} XP · {quest.rewards.gold} gold
                    {" · "}
                    {quest.rewards.ashRewardMin === quest.rewards.ashRewardMax
                      ? `${quest.rewards.ashRewardMin} Ash Seals`
                      : `${quest.rewards.ashRewardMin ?? 1}-${quest.rewards.ashRewardMax ?? 1} Ash Seals`}
                  </p>
                  {quest.rewards.items.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginTop: "0.4rem" }}>
                      {quest.rewards.items.map((item, index) => (
                        <div
                          key={`${quest.id}-reward-${index}`}
                          style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}
                        >
                          <ItemArtwork src="/assets/placeholder.png" alt={item.templateId} size={36} />
                          <span>
                            {item.quantity}x {item.templateId} ({item.rarity})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ marginTop: "1rem" }}>
                  {quest.state === "AVAILABLE" && (
                    <button
                      className="button-primary"
                      type="button"
                      disabled={isBusy || pendingQuestId !== null}
                      onClick={() => void acceptQuest(quest.id)}
                    >
                      {isBusy ? "Accepting..." : "Accept Quest"}
                    </button>
                  )}
                  {quest.state === "ACTIVE" && (
                    <button className="button-secondary" type="button" disabled>
                      In Progress
                    </button>
                  )}
                  {quest.state === "COMPLETED" && (
                    <button
                      className="button-primary"
                      type="button"
                      disabled={isBusy || pendingQuestId !== null}
                      onClick={() => void claimQuest(quest.id)}
                    >
                      {isBusy ? "Claiming..." : "Claim Reward"}
                    </button>
                  )}
                  {quest.state === "CLAIMED" && (
                    <button className="button-secondary" type="button" disabled>
                      Reward Claimed
                    </button>
                  )}
                  {quest.state === "LOCKED" && (
                    <button className="button-secondary" type="button" disabled>
                      Locked
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
