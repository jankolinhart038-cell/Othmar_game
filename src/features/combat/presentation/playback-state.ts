import type {
  CombatAttackLogEntry,
  CombatLogEntry,
  CombatSnapshot,
} from "../domain/types";

export type PlaybackEventType = "ATTACK" | "ABILITY" | "STATUS_TICK" | "PHASE_CHANGE";
export type LegacyAttackLogEntry = Omit<CombatAttackLogEntry, "eventType"> & { eventType?: undefined };
export type PlaybackEvent = CombatLogEntry | LegacyAttackLogEntry;

export type PlaybackEventPresentation = {
  type: PlaybackEventType;
  actorId: string | null;
  targetId: string | null;
  damage: number | null;
  critical: boolean;
  evaded: boolean;
  message: string;
};

export function getPlaybackEventType(event: PlaybackEvent): PlaybackEventType {
  return event.eventType ?? "ATTACK";
}

function isAttackEvent(event: PlaybackEvent): event is CombatAttackLogEntry | LegacyAttackLogEntry {
  return event.eventType === undefined || event.eventType === "ATTACK";
}

export function getPlaybackEventPresentation(
  event: PlaybackEvent,
  combatantNames: ReadonlyMap<string, string>,
): PlaybackEventPresentation {
  const name = (id: string | null | undefined, fallback: string) =>
    id ? combatantNames.get(id) ?? fallback : fallback;

  if (event.eventType === "ABILITY") {
    return {
      type: "ABILITY",
      actorId: event.actorId,
      targetId: event.targetId,
      damage: null,
      critical: false,
      evaded: false,
      message: `${name(event.actorId, "Combatant")} used ${event.abilityName}${event.description ? `: ${event.description}` : "."}`,
    };
  }

  if (event.eventType === "STATUS_TICK") {
    return {
      type: "STATUS_TICK",
      actorId: event.actorId,
      targetId: event.targetId,
      damage: event.damage,
      critical: false,
      evaded: false,
      message: `${name(event.targetId, "Combatant")} took ${event.damage} ${event.abilityName} damage; ${event.targetRemainingHp} HP remained.`,
    };
  }

  if (event.eventType === "PHASE_CHANGE") {
    return {
      type: "PHASE_CHANGE",
      actorId: event.combatantId,
      targetId: event.combatantId,
      damage: null,
      critical: false,
      evaded: false,
      message: `${name(event.combatantId, "Boss")} entered ${event.phaseName} at ${Math.round(event.hpPercent * 100)}% HP.`,
    };
  }

  if (!isAttackEvent(event)) {
    throw new Error("Combat playback received an unsupported event.");
  }

  const evaded = event.wasEvaded || event.actionType === "EVADE";
  const critical = !evaded && (event.wasCritical || event.actionType === "CRITICAL");
  return {
    type: "ATTACK",
    actorId: event.attackerId,
    targetId: event.defenderId,
    damage: evaded ? null : event.finalDamage,
    critical,
    evaded,
    message: evaded
      ? `${name(event.defenderId, "Combatant")} evaded ${name(event.attackerId, "the attack")}.`
      : `${name(event.attackerId, "Combatant")} hit ${name(event.defenderId, "their opponent")} for ${event.finalDamage}${critical ? " critical" : ""} damage.`,
  };
}

export function getHpAfterEvents(
  initialCombatants: readonly CombatSnapshot[],
  events: readonly PlaybackEvent[],
  lastIncludedIndex: number,
): ReadonlyMap<string, number> {
  const hp = new Map(initialCombatants.map((combatant) => [combatant.id, combatant.remainingHp]));
  for (const event of events.slice(0, lastIncludedIndex + 1)) {
    if (isAttackEvent(event)) {
      hp.set(event.defenderId, event.defenderRemainingHp);
    } else if (event.eventType === "STATUS_TICK") {
      hp.set(event.targetId, event.targetRemainingHp);
    }
  }
  return hp;
}
