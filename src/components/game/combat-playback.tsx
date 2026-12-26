"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CharacterPortrait } from "@/components/characters/character-portrait";
import { ItemArtwork } from "@/components/items/item-artwork";
import { Placeholder } from "@/components/placeholders/placeholder";
import type { CombatResult, CombatSnapshot } from "@/features/combat/domain/types";
import {
  getHpAfterEvents,
  getPlaybackEventPresentation,
  getPlaybackEventType,
} from "@/features/combat/presentation/playback-state";

type CombatPlaybackProps = {
  result: Pick<CombatResult, "status" | "initialCombatantSnapshots" | "combatLog">;
  onPlaybackStart?: () => void;
  onPlaybackComplete?: () => void;
};

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return reduced;
}

function isEnemyWeapon(snapshot: CombatSnapshot) {
  return snapshot.visuals?.kind === "ENEMY"
    && snapshot.visuals.archetype !== "BEAST"
    && snapshot.visuals.weaponImagePath !== null;
}

function weaponImage(snapshot: CombatSnapshot) {
  if (snapshot.weapon) return snapshot.weapon.imagePath ?? null;
  return isEnemyWeapon(snapshot) && snapshot.visuals?.kind === "ENEMY"
    ? snapshot.visuals.weaponImagePath
    : null;
}

function CombatantView({
  snapshot,
  hp,
  side,
  activeEvent,
  impact,
  reducedMotion,
}: {
  snapshot: CombatSnapshot;
  hp: number;
  side: "left" | "right";
  activeEvent: { presentation: ReturnType<typeof getPlaybackEventPresentation>; type: string } | null;
  impact: boolean;
  reducedMotion: boolean;
}) {
  const isAttacker = activeEvent?.presentation.actorId === snapshot.id;
  const isTarget = activeEvent?.presentation.targetId === snapshot.id;
  const weaponSrc = weaponImage(snapshot);
  const showWeapon = Boolean(snapshot.weapon || isEnemyWeapon(snapshot));
  const isBeast = snapshot.visuals?.kind === "ENEMY" && snapshot.visuals.archetype === "BEAST";
  const isPlayer = snapshot.visuals?.kind === "PLAYER";
  const animationClasses = [
    "combat-playback-combatant",
    isAttacker && activeEvent?.type === "ATTACK" ? `is-lunging-${side}` : "",
    isTarget && impact && activeEvent?.type === "ATTACK" && !activeEvent.presentation.evaded ? "is-hit" : "",
    isTarget && impact && activeEvent?.presentation.evaded ? "is-evading" : "",
    isTarget && impact && activeEvent?.type === "STATUS_TICK" ? "is-status-hit" : "",
    reducedMotion ? "reduced-motion" : "",
  ].filter(Boolean).join(" ");

  return (
    <article className={animationClasses} data-testid={`combatant-${snapshot.id}`} data-combatant-id={snapshot.id}>
      <div className="combat-playback-portrait">
        {isPlayer && snapshot.visuals?.kind === "PLAYER" ? (
          <CharacterPortrait
            race={snapshot.visuals.race}
            appearance={snapshot.visuals.appearance}
            name={snapshot.name}
            className="combat-playback-character-portrait"
            showSummary={false}
          />
        ) : snapshot.visuals?.kind === "ENEMY" && snapshot.visuals.imagePath ? (
          <ItemArtwork src={snapshot.visuals.imagePath} alt={`${snapshot.name} artwork`} size={160} loading="eager" />
        ) : (
          <Placeholder label={snapshot.name} variant="portrait" className="combat-playback-placeholder" />
        )}
        {activeEvent && isTarget && impact && (
          <span
            className={`combat-playback-floating ${activeEvent.presentation.evaded ? "is-dodge" : ""} ${activeEvent.presentation.critical ? "is-critical" : ""} ${activeEvent.type === "STATUS_TICK" ? "is-status" : ""}`}
            data-testid="floating-combat-effect"
            aria-live="assertive"
          >
            {activeEvent.presentation.evaded
              ? "DODGE"
              : activeEvent.presentation.damage === null
                ? activeEvent.type === "PHASE_CHANGE"
                  ? "PHASE"
                  : activeEvent.type === "ABILITY"
                    ? activeEvent.presentation.message.split(" used ")[1]?.split(":")[0] ?? "ABILITY"
                    : ""
                : `-${activeEvent.presentation.damage}${activeEvent.presentation.critical ? " CRITICAL!" : ""}`}
          </span>
        )}
        {activeEvent && activeEvent.type === "ATTACK" && isAttacker && (
          <span
            className={`combat-playback-attack-effect ${isBeast ? "is-claw" : showWeapon ? "is-weapon" : "is-unarmed"}`}
            aria-hidden="true"
          >
            {isBeast ? <><i /><i /><i /></> : showWeapon ? null : <span>STRIKE</span>}
          </span>
        )}
        {activeEvent && (activeEvent.type === "ABILITY" || activeEvent.type === "PHASE_CHANGE")
          && (isAttacker || isTarget) && (
            <span className="combat-playback-special-effect" aria-hidden="true">✦</span>
          )}
      </div>
      <div className="combat-playback-combatant-details">
        <h3>{snapshot.name}</h3>
        {showWeapon && (
          <div className={`combat-playback-weapon ${isAttacker && activeEvent?.type === "ATTACK" ? "is-swinging" : ""}`}>
            <ItemArtwork src={weaponSrc} alt={`${snapshot.name}'s ${snapshot.weapon?.name ?? "weapon"}`} size={54} loading="eager" />
            <span>{snapshot.weapon?.name ?? "Equipped weapon"}</span>
          </div>
        )}
        <div
          className="combat-playback-health"
          role="progressbar"
          aria-label={`${snapshot.name} health`}
          aria-valuemin={0}
          aria-valuemax={snapshot.maximumHp}
          aria-valuenow={hp}
        >
          <span style={{ width: `${snapshot.maximumHp > 0 ? Math.max(0, Math.min(100, hp / snapshot.maximumHp * 100)) : 0}%` }} />
        </div>
        <p data-testid={`combatant-hp-${snapshot.id}`}>{hp} / {snapshot.maximumHp} HP</p>
      </div>
    </article>
  );
}

export function CombatPlayback({
  result,
  onPlaybackStart,
  onPlaybackComplete,
}: CombatPlaybackProps) {
  const events = result.combatLog;
  const combatants = result.initialCombatantSnapshots;
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [nextIndex, setNextIndex] = useState(0);
  const [appliedIndex, setAppliedIndex] = useState(-1);
  const [playing, setPlaying] = useState(events.length > 0);
  const [finished, setFinished] = useState(events.length === 0);
  const [replayCount, setReplayCount] = useState(0);
  const reducedMotion = usePrefersReducedMotion();
  const completionNotified = useRef(false);
  const speedRef = useRef(speed);
  const reducedMotionRef = useRef(reducedMotion);
  useEffect(() => {
    speedRef.current = speed;
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion, speed]);
  const combatantNames = useMemo(
    () => new Map(combatants.map((combatant) => [combatant.id, combatant.name])),
    [combatants],
  );
  const hp = useMemo(
    () => getHpAfterEvents(combatants, events, appliedIndex),
    [combatants, events, appliedIndex],
  );
  const activeIndex = playing && nextIndex < events.length ? nextIndex : null;
  const impact = activeIndex !== null && appliedIndex >= activeIndex;
  const activeEvent = activeIndex === null ? null : events[activeIndex];
  const presentation = activeEvent ? getPlaybackEventPresentation(activeEvent, combatantNames) : null;
  const activeType = activeEvent ? getPlaybackEventType(activeEvent) : null;
  const leftCombatant = combatants.find((combatant) => combatant.visuals?.kind === "PLAYER") ?? combatants[0];
  const rightCombatant = combatants.find((combatant) => combatant.id !== leftCombatant.id) ?? combatants[1];
  const currentPresentation = presentation && activeType ? { presentation, type: activeType } : null;
  const visibleEventCount = Math.max(appliedIndex + 1, activeIndex === null ? 0 : activeIndex + 1);

  useEffect(() => {
    if (!playing) return;
    if (nextIndex >= events.length) return;

    const eventIndex = nextIndex;
    const event = events[eventIndex];
    const eventType = getPlaybackEventType(event);
    const eventSpeed = speedRef.current;
    const eventDuration = 900 / eventSpeed;
    const impactDelay = reducedMotionRef.current
      ? 0
      : Math.min((eventType === "ATTACK" ? 280 : 220) / eventSpeed, eventDuration);
    const impactTimer = window.setTimeout(() => {
      setAppliedIndex(eventIndex);
    }, impactDelay);
    const nextTimer = window.setTimeout(() => {
      if (eventIndex + 1 === events.length) {
        setPlaying(false);
        setFinished(true);
      } else {
        setNextIndex(eventIndex + 1);
      }
    }, eventDuration);
    return () => {
      window.clearTimeout(impactTimer);
      window.clearTimeout(nextTimer);
    };
  }, [events, nextIndex, playing, replayCount]);

  useEffect(() => {
    if (!finished || completionNotified.current) return;
    completionNotified.current = true;
    onPlaybackComplete?.();
  }, [finished, onPlaybackComplete]);

  function skipToFinalResult() {
    setPlaying(false);
    setAppliedIndex(events.length - 1);
    setNextIndex(events.length);
    setFinished(true);
  }

  function replay() {
    completionNotified.current = false;
    onPlaybackStart?.();
    setAppliedIndex(-1);
    setNextIndex(0);
    setFinished(events.length === 0);
    setPlaying(events.length > 0);
    setReplayCount((count) => count + 1);
  }

  return (
    <section
      className={`panel combat-playback ${impact && activeType === "ATTACK" && !presentation?.evaded ? "is-impact" : ""}`}
      aria-labelledby="combat-playback-heading"
      data-testid="combat-playback"
      data-playback-speed={speed}
    >
      <div className="combat-playback-heading">
        <div>
          <h2 id="combat-playback-heading">Combat Playback</h2>
          <p aria-live="polite">
            {finished ? `Playback complete · ${result.status}` : `Attack ${Math.min(nextIndex + 1, events.length)} of ${events.length}`}
          </p>
        </div>
        <div className="combat-playback-controls" aria-label="Playback controls">
          <button type="button" className="button-secondary" aria-pressed={speed === 1} onClick={() => setSpeed(1)}>1×</button>
          <button type="button" className="button-secondary" aria-pressed={speed === 2} onClick={() => setSpeed(2)}>2×</button>
          <button type="button" className="button-secondary" onClick={skipToFinalResult} disabled={finished || events.length === 0}>Skip to final result</button>
          <button type="button" className="button-secondary" onClick={replay}>Replay from beginning</button>
        </div>
      </div>

      <div className={`combat-playback-arena ${impact && activeType === "ATTACK" && !presentation?.evaded ? "is-shaking" : ""}`}>
        <CombatantView
          snapshot={leftCombatant}
          hp={hp.get(leftCombatant.id) ?? leftCombatant.remainingHp}
          side="left"
          activeEvent={currentPresentation}
          impact={impact}
          reducedMotion={reducedMotion}
        />
        <span className="combat-playback-versus" aria-hidden="true">VS</span>
        <CombatantView
          snapshot={rightCombatant}
          hp={hp.get(rightCombatant.id) ?? rightCombatant.remainingHp}
          side="right"
          activeEvent={currentPresentation}
          impact={impact}
          reducedMotion={reducedMotion}
        />
      </div>

      <div
        className={`combat-playback-current-event ${activeType ? `is-${activeType.toLowerCase()}` : ""} ${presentation?.critical ? "is-critical" : ""} ${presentation?.evaded ? "is-evaded" : ""}`}
        aria-live="polite"
        data-testid="playback-current-event"
      >
        {presentation ? (
          <>
            <strong className={`combat-event-badge combat-event-badge-${activeType?.toLowerCase()}`}>
              {presentation.evaded ? "DODGE" : presentation.critical ? "CRITICAL HIT" : activeType?.replace("_", " ")}
            </strong>
            <span>{presentation.message}</span>
          </>
        ) : events.length === 0 ? (
          <span>No combat events were recorded.</span>
        ) : finished ? (
          <span>Final result: {result.status}</span>
        ) : (
          <span>Preparing combat...</span>
        )}
      </div>

      <ol className="combat-playback-event-list" aria-label="Combat event sequence">
        {events.slice(0, visibleEventCount).map((event, index) => {
          const row = getPlaybackEventPresentation(event, combatantNames);
          return (
            <li
              key={`${event.turnNumber}-${index}`}
              className={`combat-playback-event combat-event-${row.type.toLowerCase()} ${index === activeIndex ? "is-current" : ""}`}
              data-testid="playback-event"
              data-event-type={row.type}
              aria-current={index === activeIndex ? "step" : undefined}
            >
              <span>Turn {event.turnNumber}</span>
              <span>{row.message}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
