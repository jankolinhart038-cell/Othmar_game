import { describe, expect, it } from "vitest";
import { WORLD_LOCATIONS } from "./location-registry";

describe("world location registry", () => {
  it("registers exactly nine locations with valid normalized coordinates", () => {
    expect(WORLD_LOCATIONS).toHaveLength(9);
    expect(new Set(WORLD_LOCATIONS.map((location) => location.id)).size).toBe(9);
    for (const location of WORLD_LOCATIONS) {
      expect(location.x).toBeGreaterThanOrEqual(0);
      expect(location.x).toBeLessThanOrEqual(100);
      expect(location.y).toBeGreaterThanOrEqual(0);
      expect(location.y).toBeLessThanOrEqual(100);
      for (const point of location.points) {
        expect(point.x).toBeGreaterThanOrEqual(0);
        expect(point.x).toBeLessThanOrEqual(100);
        expect(point.y).toBeGreaterThanOrEqual(0);
        expect(point.y).toBeLessThanOrEqual(100);
      }
    }
  });

  it("configures Vesperfall as an accessible scene", () => {
    const vesperfall = WORLD_LOCATIONS.find((location) => location.id === "vesperfall");
    expect(vesperfall?.navigationType).toBe("scene");
    expect(vesperfall?.requirements).toContainEqual({ type: "MIN_LEVEL", value: 1 });
  });

  it("keeps Pit of Oaths on the feature path and never on a scene path", () => {
    const pit = WORLD_LOCATIONS.find((location) => location.id === "pit-of-oaths");
    expect(pit?.navigationType).toBe("feature");
    expect(pit?.featureDestination).toBe("/arena");
    expect(pit?.points).toEqual([]);
  });

  it("requires the first saga finale for Voidreach", () => {
    const voidreach = WORLD_LOCATIONS.find((location) => location.id === "voidreach");
    expect(voidreach?.requirements).toContainEqual({
      type: "QUEST_COMPLETED",
      questId: "main-saga-finale",
      label: "Complete Othmar's Spire storyline",
    });
  });

  it("allows missing artwork to use the fallback and does not register a broken URL", () => {
    const missing = WORLD_LOCATIONS.filter((location) => location.artwork === null);
    expect(missing.length).toBeGreaterThan(0);
    for (const location of WORLD_LOCATIONS) {
      if (location.artwork) expect(location.artwork.startsWith("/assets/world/")).toBe(true);
    }
  });
});
