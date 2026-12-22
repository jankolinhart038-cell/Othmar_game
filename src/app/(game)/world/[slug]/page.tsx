"use client";

import Link from "next/link";
import { useEffect, useState, use } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";

type ScenePoint = { id: string; name: string; description: string; type: string; x: number; y: number; destination: string };
type SceneLocation = {
  id: string;
  name: string;
  lore: string;
  navigationType: "scene" | "feature";
  artwork: string | null;
  unlocked: boolean;
  points: ScenePoint[];
};

export default function LocationScenePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const router = useRouter();
  const [location, setLocation] = useState<SceneLocation | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/world/locations", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.message ?? "Location could not be loaded.");
        const found = (body.locations as SceneLocation[]).find((item) => item.id === slug);
        if (!found) throw new Error("Location not found.");
        if (active) setLocation(found);
      })
      .catch((loadError: Error) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, [slug]);

  useEffect(() => {
    if (!location) return;
    if (location.navigationType === "feature") {
      router.replace("/arena");
      return;
    }
    if (!location.unlocked) {
      router.replace("/world");
      return;
    }
  }, [location, router]);

  if (error) return <><h1>Location unavailable</h1><p className="form-error" role="alert">{error}</p><Link className="button-secondary" href="/world">Return to World Map</Link></>;
  if (!location) return <p>Loading location...</p>;

  return (
    <section className="location-scene">
      <div className="location-scene-heading">
        <div><p className="eyebrow">Location</p><h1>{location.name}</h1></div>
        <Link className="button-secondary" href="/world">Return to World Map</Link>
      </div>
      <div className="location-scene-map">
        {location.artwork ? (
          <Image src={location.artwork} alt={`${location.name} illustrated location map`} width={5408} height={3042} />
        ) : (
          <div className="location-art-fallback location-scene-fallback" role="img" aria-label={`No artwork available for ${location.name}`}>
            <span>{location.name}</span>
          </div>
        )}
        {location.points.map((point) => (
          <Link
            className="location-point"
            style={{ left: `${point.x}%`, top: `${point.y}%` }}
            href={point.destination}
            key={point.id}
            aria-label={`${point.name}: ${point.description}`}
          >
            <span className="location-point-mark" aria-hidden="true" />
            <span className="location-point-label"><strong>{point.name}</strong><small>{point.description}</small></span>
          </Link>
        ))}
      </div>
    </section>
  );
}
