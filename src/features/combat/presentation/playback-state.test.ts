import { describe, expect, it } from "vitest";
import type { CombatAttackLogEntry, CombatLogEntry, CombatSnapshot } from "../domain/types";
import {
  getHpAfterEvents,
  getPlaybackEventPresentation,
  getPlaybackEventType,
  type LegacyAttackLogEntry,
} from "./playback-state";

const player: CombatSnapshot = {
  id: "player",
  name: "Hero",
  maximumHp: 100,
  remainingHp: 100,
  strength: 10,
  agility: 10,
  intelligence: 10,
  endurance: 10,
  luck: 10,
  weapon: null,
  armor: 0,
  magicalDefense: 0,
  evadeChance: 0,
  criticalChance: 0,
  criticalDamageMultiplier: 1.4,
  damageMitigation: 0,
  physicalArmorPenetration: 0,
  magicalDefensePenetration: 0,
};

const enemy: CombatSnapshot = { ...player, id: "enemy", name: "Wolf", maximumHp: 60, remainingHp: 60 };

const events: CombatLogEntry[] = [
  {
    eventType: "ATTACK",
    turnNumber: 1,
    roundNumber: 1,
    attackerId: "player",
    defenderId: "enemy",
    actionType: "CRITICAL",
    baseDamage: 10,
    offensiveDamage: 15,
    wasEvaded: false,
    wasCritical: true,
    criticalMultiplier: 1.5,
    defenseReduction: 0,
    mitigationReduction: 0,
    finalDamage: 15,
    defenderRemainingHp: 45,
    abilityIds: [],
    damageMultiplier: 1,
  },
  {
    eventType: "ATTACK",
    turnNumber: 2,
    roundNumber: 1,
    attackerId: "enemy",
    defenderId: "player",
    actionType: "EVADE",
    baseDamage: 10,
    offensiveDamage: 10,
    wasEvaded: true,
    wasCritical: false,
    criticalMultiplier: 1,
    defenseReduction: 0,
    mitigationReduction: 0,
    finalDamage: 0,
    defenderRemainingHp: 100,
    abilityIds: [],
    damageMultiplier: 1,
  },
  {
    eventType: "STATUS_TICK",
    turnNumber: 3,
    roundNumber: 2,
    actorId: "enemy",
    targetId: "player",
    abilityId: "poison",
    abilityName: "Poison",
    damage: 4,
    targetRemainingHp: 96,
  },
  {
    eventType: "ABILITY",
    turnNumber: 3,
    roundNumber: 2,
    actorId: "enemy",
    targetId: "player",
    abilityId: "venom-call",
    abilityName: "Venom Call",
    description: "Releases a toxic cloud.",
    effect: { type: "POISON", damagePercentOfTargetMaxHp: 0.05 },
  },
  {
    eventType: "PHASE_CHANGE",
    turnNumber: 4,
    roundNumber: 2,
    combatantId: "enemy",
    phaseId: "enraged",
    phaseName: "Enraged",
    hpPercent: 0.5,
  },
];

const names = new Map([["player", "Hero"], ["enemy", "Wolf"]]);

describe("combat playback event mapping", () => {
  it("preserves source order and maps hit, critical, evasion, status, ability, and phase events", () => {
    expect(events.map(getPlaybackEventType)).toEqual([
      "ATTACK",
      "ATTACK",
      "STATUS_TICK",
      "ABILITY",
      "PHASE_CHANGE",
    ]);

    expect(getPlaybackEventPresentation(events[0], names)).toMatchObject({
      type: "ATTACK",
      actorId: "player",
      targetId: "enemy",
      damage: 15,
      critical: true,
      evaded: false,
    });
    expect(getPlaybackEventPresentation(events[0], names).message).toContain("critical");
    expect(getPlaybackEventPresentation(events[1], names)).toMatchObject({
      type: "ATTACK",
      damage: null,
      critical: false,
      evaded: true,
      message: "Hero evaded Wolf.",
    });
    expect(getPlaybackEventPresentation(events[2], names)).toMatchObject({
      type: "STATUS_TICK",
      targetId: "player",
      damage: 4,
      message: "Hero took 4 Poison damage; 96 HP remained.",
    });
    expect(getPlaybackEventPresentation(events[3], names).message).toContain("used Venom Call");
    expect(getPlaybackEventPresentation(events[4], names).message).toContain("entered Enraged at 50% HP");
  });

  it("reconstructs exact HP from each persisted event without applying damage calculations", () => {
    expect(getHpAfterEvents([player, enemy], [], 0)).toEqual(new Map([
      ["player", 100],
      ["enemy", 60],
    ]));
    expect(getHpAfterEvents([player, enemy], events, -1)).toEqual(new Map([
      ["player", 100],
      ["enemy", 60],
    ]));
    expect(getHpAfterEvents([player, enemy], events, 0).get("enemy")).toBe(45);
    expect(getHpAfterEvents([player, enemy], events, 1).get("player")).toBe(100);
    expect(getHpAfterEvents([player, enemy], events, 2).get("player")).toBe(96);
    expect(getHpAfterEvents([player, enemy], events, 4)).toEqual(new Map([
      ["player", 96],
      ["enemy", 45],
    ]));
  });

  it("treats a legacy event without an event type as an attack", () => {
    const attack = events.find((event): event is CombatAttackLogEntry => event.eventType === "ATTACK");
    if (!attack) throw new Error("Test attack fixture is missing.");
    const legacyEvent: LegacyAttackLogEntry = { ...attack, eventType: undefined };
    expect(getPlaybackEventType(legacyEvent)).toBe("ATTACK");
    expect(getHpAfterEvents([player, enemy], [legacyEvent], 0).get("enemy")).toBe(45);
  });
});
