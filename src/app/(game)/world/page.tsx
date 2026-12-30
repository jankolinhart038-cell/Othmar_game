"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Image from "next/image";

type RequirementStatus = { type: "MIN_LEVEL" | "QUEST_COMPLETED"; label: string; satisfied: boolean };
type Location = {
  id: string;
  name: string;
  description: string;
  lore: string;
  navigationType: "scene" | "feature";
  featureDestination?: string;
  x: number;
  y: number;
  artwork: string | null;
  state: "locked" | "unlocked" | "current" | "completed";
  unlocked: boolean;
  isCurrent: boolean;
  requirementStatus: RequirementStatus[];
};

export default function WorldPage() {
  const router = useRouter();
  const pathname = usePathname();
  const [locations, setLocations] = useState<Location[]>([]);
  const [selected, setSelected] = useState<Location | null>(null);
  const [error, setError] = useState("");
  const [entering, setEntering] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setSelected(null));
    return () => window.cancelAnimationFrame(frame);
  }, [pathname]);

  useEffect(() => {
    let active = true;
    void fetch("/api/world/locations", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.message ?? "Locations could not be loaded.");
        if (active) setLocations(body.locations);
      })
      .catch((loadError: Error) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selected) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [selected]);

  async function enterLocation(location: Location) {
    setEntering(true);
    setError("");
    try {
      const response = await fetch(`/api/world/locations/${location.id}/enter`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? "Location entry was denied.");
      setSelected(null);
      router.push(body.destination);
    } catch (entryError) {
      setError(entryError instanceof Error ? entryError.message : "Location entry failed.");
    } finally {
      setEntering(false);
    }
  }

  return (
    <>
      <div className="world-heading">
        <div><p className="eyebrow">Chapter I</p><h1>World of Othmar</h1></div>
        <p>Choose a known location</p>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="world-map-shell">
        <Image className="world-map-image" src="/assets/world/world_map.jpeg" alt="Map of Othmar" width={5408} height={3042} priority />
        {locations.map((location) => (
          <button
            type="button"
            className={`world-location world-location-${location.state}`}
            style={{ left: `${location.x}%`, top: `${location.y}%` }}
            key={location.id}
            onClick={() => setSelected(location)}
            aria-label={`${location.name}, ${location.state}`}
          >
            <span className="world-location-mark" aria-hidden="true" />
            <span className="world-location-name">{location.name}</span>
          </button>
        ))}
      </div>

      {selected && (
        <div className="location-preview-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSelected(null);
        }}>
          <section className="location-preview" role="dialog" aria-modal="true" aria-labelledby="location-preview-title">
            <button className="location-preview-close" type="button" onClick={() => setSelected(null)} aria-label="Close location preview">×</button>
            <div className="location-preview-art">
              {selected.artwork ? (
                <Image src={selected.artwork} alt="" fill sizes="(max-width: 820px) 100vw, 820px" />
              ) : (
                <div className="location-art-fallback" role="img" aria-label={`No artwork available for ${selected.name}`}>
                  <span>{selected.name}</span>
                </div>
              )}
              <div className="location-preview-shade" />
            </div>
            <div className="location-preview-panel">
              <p className="eyebrow">{selected.isCurrent ? "Current Location" : selected.state}</p>
              <h2 id="location-preview-title">{selected.name}</h2>
              <p>{selected.lore}</p>
              <div className="requirement-list">
                {selected.requirementStatus.map((requirement) => (
                  <p className={requirement.satisfied ? "requirement-met" : "requirement-missing"} key={`${requirement.type}-${requirement.label}`}>
                    <span aria-hidden="true">{requirement.satisfied ? "✓" : "✕"}</span> {requirement.label}
                  </p>
                ))}
              </div>
              <button
                className="button-primary"
                type="button"
                disabled={!selected.unlocked || entering}
                onClick={() => void enterLocation(selected)}
              >
                {entering ? "Entering..." : selected.unlocked ? "Enter Location" : "Location Locked"}
              </button>
              {!selected.unlocked && <p className="locked-explanation">Complete the listed requirements before entering.</p>}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
