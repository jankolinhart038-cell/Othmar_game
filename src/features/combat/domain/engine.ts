import { COMBAT_CONFIG } from "./config";
import { calculateAttackDamage } from "./damage";
import { createCombatRandom, randomInteger } from "./rng";
import type { BossPhase, CombatAbility, CombatLogEntry, CombatResult, CombatSnapshot } from "./types";

export type CombatInput = {
  combatId?: string;
  combatType: "PVE" | "PVP";
  seed: string;
  attacker: CombatSnapshot;
  defender: CombatSnapshot;
  preserveRemainingHp?: boolean;
};

export function runCombat(input: CombatInput): CombatResult {
  const random = createCombatRandom(input.seed);
  const attacker = structuredClone(input.attacker);
  const defender = structuredClone(input.defender);
  attacker.remainingHp = input.preserveRemainingHp
    ? Math.max(0, Math.min(attacker.maximumHp, attacker.remainingHp))
    : attacker.maximumHp;
  defender.remainingHp = input.preserveRemainingHp
    ? Math.max(0, Math.min(defender.maximumHp, defender.remainingHp))
    : defender.maximumHp;
  const snapshots: [CombatSnapshot, CombatSnapshot] = [structuredClone(attacker), structuredClone(defender)];

  let currentAttacker = random() < 0.5 ? attacker : defender;
  let currentDefender = currentAttacker === attacker ? defender : attacker;
  const combatLog: CombatLogEntry[] = [];
  let attacks = 0;
  const abilityUses = new Map<string, number>();
  const abilityLastUsedTurn = new Map<string, number>();
  const attackMultipliers = new Map<string, number>([[attacker.id, 1], [defender.id, 1]]);
  const baseDefenses = new Map([
    [attacker.id, { armor: attacker.armor, magicalDefense: attacker.magicalDefense }],
    [defender.id, { armor: defender.armor, magicalDefense: defender.magicalDefense }],
  ]);
  const nextPhaseIndexes = new Map<string, number>([[attacker.id, 0], [defender.id, 0]]);
  const phases = new Map<string, BossPhase[]>(
    [attacker, defender].map((combatant) => [
      combatant.id,
      [...(combatant.bossPhases ?? [])].sort((left, right) => right.hpAtMost - left.hpAtMost),
    ]),
  );
  const poisonEffects: Array<{
    actorId: string;
    targetId: string;
    ability: CombatAbility;
    damage: number;
    startsAtRound: number;
  }> = [];

  function activateAbilities(actor: CombatSnapshot, target: CombatSnapshot, turnNumber: number, roundNumber: number) {
    const activePhaseId = actor.activePhaseId;
    const activePhase = (phases.get(actor.id) ?? []).find((phase) => phase.id === activePhaseId);
    const enabledIds = activePhase?.abilityIds;
    const triggered: CombatAbility[] = [];
    let abilityDamageMultiplier = 1;

    for (const ability of actor.abilities ?? []) {
      if (enabledIds && !enabledIds.includes(ability.id)) continue;
      if (ability.conditions.phaseIds && !ability.conditions.phaseIds.includes(activePhaseId ?? "")) continue;
      if (ability.conditions.selfHpAtMost !== undefined
        && actor.remainingHp / actor.maximumHp > ability.conditions.selfHpAtMost) continue;
      if (ability.conditions.targetHpAtMost !== undefined
        && target.remainingHp / target.maximumHp > ability.conditions.targetHpAtMost) continue;
      const useKey = `${actor.id}:${ability.id}`;
      const uses = abilityUses.get(useKey) ?? 0;
      if (uses >= ability.maxUses) continue;
      const lastUsedTurn = abilityLastUsedTurn.get(useKey);
      if (lastUsedTurn !== undefined && turnNumber - lastUsedTurn <= ability.cooldownTurns) continue;
      if (random() >= ability.activationChance) continue;

      abilityUses.set(useKey, uses + 1);
      abilityLastUsedTurn.set(useKey, turnNumber);
      triggered.push(ability);
      if (ability.effect.type === "POWER_STRIKE") {
        abilityDamageMultiplier *= ability.effect.damageMultiplier;
      } else {
        poisonEffects.push({
          actorId: actor.id,
          targetId: target.id,
          ability,
          damage: Math.max(1, Math.ceil(target.maximumHp * ability.effect.damagePercentOfTargetMaxHp)),
          startsAtRound: roundNumber + 1,
        });
      }
      combatLog.push({
        eventType: "ABILITY",
        turnNumber,
        roundNumber,
        actorId: actor.id,
        targetId: target.id,
        abilityId: ability.id,
        abilityName: ability.name,
        description: ability.description,
        effect: structuredClone(ability.effect),
      });
    }
    return { triggered, abilityDamageMultiplier };
  }

  function applyPhaseChanges(combatant: CombatSnapshot, turnNumber: number, roundNumber: number) {
    const combatantPhases = phases.get(combatant.id) ?? [];
    let nextIndex = nextPhaseIndexes.get(combatant.id) ?? 0;
    while (nextIndex < combatantPhases.length
      && combatant.remainingHp / combatant.maximumHp <= combatantPhases[nextIndex].hpAtMost) {
      const phase = combatantPhases[nextIndex];
      const base = baseDefenses.get(combatant.id)!;
      combatant.activePhaseId = phase.id;
      combatant.armor = base.armor * (phase.armorMultiplier ?? 1);
      combatant.magicalDefense = base.magicalDefense * (phase.magicalDefenseMultiplier ?? 1);
      attackMultipliers.set(combatant.id, phase.damageMultiplier ?? 1);
      combatLog.push({
        eventType: "PHASE_CHANGE",
        turnNumber,
        roundNumber,
        combatantId: combatant.id,
        phaseId: phase.id,
        phaseName: phase.name,
        hpPercent: combatant.remainingHp / combatant.maximumHp,
      });
      nextIndex += 1;
      nextPhaseIndexes.set(combatant.id, nextIndex);
    }
  }

  while (attacks < COMBAT_CONFIG.maxAttacks && attacker.remainingHp > 0 && defender.remainingHp > 0) {
    const roundNumber = Math.floor(attacks / 2) + 1;
    if (attacks > 0 && attacks % 2 === 0) {
      for (const effect of poisonEffects) {
        if (effect.startsAtRound > roundNumber) continue;
        const target = effect.targetId === attacker.id ? attacker : defender;
        if (target.remainingHp <= 0) continue;
        target.remainingHp = Math.max(0, target.remainingHp - effect.damage);
        combatLog.push({
          eventType: "STATUS_TICK",
          turnNumber: attacks + 1,
          roundNumber,
          actorId: effect.actorId,
          targetId: effect.targetId,
          abilityId: effect.ability.id,
          abilityName: effect.ability.name,
          damage: effect.damage,
          targetRemainingHp: target.remainingHp,
        });
      }
      if (attacker.remainingHp <= 0 || defender.remainingHp <= 0) break;
    }

    attacks += 1;
    const round = Math.floor((attacks - 1) / 2) + 1;
    const { triggered, abilityDamageMultiplier } = activateAbilities(
      currentAttacker,
      currentDefender,
      attacks,
      round,
    );
    const direct = currentAttacker.directAttack;
    const weapon = currentAttacker.weapon;
    const baseDamage = direct
      ? randomInteger(random, direct.minDamage, direct.maxDamage)
      : weapon
        ? randomInteger(random, weapon.minDamage, weapon.maxDamage)
        : 1;
    const damageMultiplier = (attackMultipliers.get(currentAttacker.id) ?? 1) * abilityDamageMultiplier;
    const resolved = calculateAttackDamage(
      { attacker: currentAttacker, defender: currentDefender },
      baseDamage * damageMultiplier,
      random(),
      random(),
    );
    currentDefender.remainingHp = Math.max(0, currentDefender.remainingHp - resolved.finalDamage);
    combatLog.push({
      eventType: "ATTACK",
      turnNumber: attacks,
      roundNumber: round,
      attackerId: currentAttacker.id,
      defenderId: currentDefender.id,
      actionType: resolved.wasEvaded ? "EVADE" : resolved.wasCritical ? "CRITICAL" : "HIT",
      baseDamage: resolved.baseDamage,
      offensiveDamage: resolved.offensiveDamage,
      wasEvaded: resolved.wasEvaded,
      wasCritical: resolved.wasCritical,
      criticalMultiplier: resolved.criticalMultiplier,
      defenseReduction: resolved.defenseReduction,
      mitigationReduction: resolved.mitigationReduction,
      finalDamage: resolved.finalDamage,
      defenderRemainingHp: currentDefender.remainingHp,
      abilityIds: triggered.map((ability) => ability.id),
      damageMultiplier,
    });
    applyPhaseChanges(currentDefender, attacks, round);
    [currentAttacker, currentDefender] = [currentDefender, currentAttacker];
  }

  let status: "VICTORY" | "DEFEAT" | "DRAW";
  let winnerId: string | null = null;
  let loserId: string | null = null;
  if (attacker.remainingHp <= 0 && defender.remainingHp <= 0) {
    status = "DRAW";
  } else if (attacker.remainingHp <= 0) {
    status = input.combatType === "PVE" ? "DEFEAT" : "VICTORY";
    winnerId = defender.id;
    loserId = attacker.id;
  } else if (defender.remainingHp <= 0) {
    status = "VICTORY";
    winnerId = attacker.id;
    loserId = defender.id;
  } else {
    status = "DRAW";
  }

  return {
    combatId: input.combatId ?? `combat-${input.seed}`,
    combatType: input.combatType,
    seed: input.seed,
    status,
    winnerId,
    loserId,
    totalTurns: attacks,
    initialCombatantSnapshots: snapshots,
    finalCombatantStates: [structuredClone(attacker), structuredClone(defender)],
    combatLog,
    createdAt: new Date().toISOString(),
  };
}
