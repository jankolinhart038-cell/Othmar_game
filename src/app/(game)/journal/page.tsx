"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type CombatReportSummary = {
  combatId: string;
  encounterType: string;
  enemyTemplateId: string | null;
  enemyName: string;
  status: "VICTORY" | "DEFEAT" | "DRAW";
  totalTurns: number;
  completedAt: string;
  rewards: { xp: number; gold: number; items: Array<{ templateId: string; rarity: string; quantity: number }> };
};

export default function JournalPage() {
  const [reports, setReports] = useState<CombatReportSummary[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void fetch("/api/combat/reports", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { reports?: CombatReportSummary[]; message?: string };
        if (!response.ok) throw new Error(body.message ?? "Combat reports could not be loaded.");
        if (active) setReports(body.reports ?? []);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Combat reports could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section>
      <h1>Combat Journal</h1>
      {error && <p className="form-error" role="alert">{error}</p>}
      {loading ? (
        <p>Loading combat reports...</p>
      ) : reports.length === 0 ? (
        <div className="panel">
          <h2>No reports yet</h2>
          <p>Completed combat reports will appear here.</p>
        </div>
      ) : (
        <div className="combat-report-list">
          {reports.map((report) => (
            <article className="panel combat-report-card" key={report.combatId}>
              <div>
                <p className="eyebrow">{report.encounterType} · {new Date(report.completedAt).toLocaleString()}</p>
                <h2>{report.enemyName}</h2>
                <p>{report.status} · {report.totalTurns} turns</p>
                <p>
                  Rewards: {report.rewards.xp} XP · {report.rewards.gold} gold
                  {report.rewards.items.length > 0 && ` · ${report.rewards.items.length} item reward(s)`}
                </p>
              </div>
              <Link className="button-secondary" href={`/journal/${encodeURIComponent(report.combatId)}`}>
                Open Combat Report
              </Link>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
