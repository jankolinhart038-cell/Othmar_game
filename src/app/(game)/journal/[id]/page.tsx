"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CombatPlayback } from "@/components/game/combat-playback";
import type { CombatResult } from "@/features/combat/domain/types";

type CombatReport = CombatResult & {
  encounterId: string;
  encounterType: string;
  enemyTemplateId: string | null;
  enemyName: string;
  rewards: { xp: number; gold: number; items: Array<{ templateId: string; rarity: string; quantity: number }> };
  completedAt: string;
  rewardClaimed: boolean;
};

export default function CombatReportPage({ params }: { params: Promise<{ id: string }> }) {
  const [report, setReport] = useState<CombatReport | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [playbackComplete, setPlaybackComplete] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [claimMessage, setClaimMessage] = useState("");

  useEffect(() => {
    let active = true;
    void params.then(({ id }) => fetch(`/api/combat/reports/${encodeURIComponent(id)}`, { cache: "no-store" }))
      .then(async (response) => {
        const body = await response.json() as { report?: CombatReport; message?: string };
        if (!response.ok || !body.report) throw new Error(body.message ?? "Combat report could not be loaded.");
        if (active) {
          setReport(body.report);
          setPlaybackComplete(false);
        }
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Combat report could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [params]);

  async function claimRewards() {
    if (!report) return;
    setClaiming(true);
    setClaimMessage("");
    try {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claim", activityId: report.combatId }),
      });
      const body = await response.json() as { message?: string; reward?: { xp: number; gold: number } };
      if (!response.ok) throw new Error(body.message ?? "Boss rewards could not be claimed.");
      setReport({ ...report, rewardClaimed: true });
      setClaimMessage(`Claimed ${body.reward?.xp ?? report.rewards.xp} XP and ${body.reward?.gold ?? report.rewards.gold} gold.`);
    } catch (claimError) {
      setClaimMessage(claimError instanceof Error ? claimError.message : "Boss rewards could not be claimed.");
    } finally {
      setClaiming(false);
    }
  }

  if (loading) return <p>Loading combat report...</p>;
  if (error || !report) {
    return (
      <section>
        <h1>Combat Report</h1>
        <p className="form-error" role="alert">{error || "Combat report not found."}</p>
        <Link className="button-secondary" href="/journal">Back to Journal</Link>
      </section>
    );
  }

  return (
    <section className="combat-report-detail" data-testid="combat-report-detail">
      <Link className="button-secondary" href="/journal">Back to Journal</Link>
      <p className="eyebrow">{report.encounterType} · {new Date(report.completedAt).toLocaleString()}</p>
      <h1>Combat Report: {report.enemyName}</h1>

      <CombatPlayback
        key={report.combatId}
        result={report}
        onPlaybackStart={() => setPlaybackComplete(false)}
        onPlaybackComplete={() => setPlaybackComplete(true)}
      />

      {playbackComplete && (
        <section className="panel" aria-labelledby="combat-status-heading" data-testid="combat-result">
          <h2 id="combat-status-heading">Result: {report.status}</h2>
          <p>Rewards: {report.rewards.xp} XP · {report.rewards.gold} gold</p>
          {report.rewards.items.map((item, index) => (
            <p key={`${item.templateId}-${index}`}>Item reward: {item.templateId} · {item.rarity} × {item.quantity}</p>
          ))}
          {report.encounterType === "BOSS" && report.status === "VICTORY" && !report.rewardClaimed && (
            <button className="button-primary" type="button" disabled={claiming} onClick={() => void claimRewards()}>
              {claiming ? "Claiming..." : "Claim Boss Rewards"}
            </button>
          )}
          {claimMessage && <p role="status">{claimMessage}</p>}
        </section>
      )}
    </section>
  );
}
