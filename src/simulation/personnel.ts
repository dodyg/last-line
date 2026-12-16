import { CONFIG } from '../content/config';
import { isInfantry } from './movement';
import type { CommandResult, FriendlyRole, Personnel, SimState, Unit } from './types';

export const BOND_WAVES = 3;
export const LEADER_WAVES = 5;
export const MAX_MEMORIAL = 5000;
export const CRITICAL_HEALTH = .25;

export const TRAITS = {
  Brave: 'Panics at a lower morale level.',
  Cautious: 'Goes prone when shaken under fire.',
  Dependable: 'Loses 25% less morale when nearby troops retreat.',
  Nervous: 'More alarmed by retreats, but steadies faster beside a friend.',
  Aggressive: 'Less likely to panic while engaging a target.',
};

/** Like names, traits are stable across maps without advancing combat RNG. */
const traits = Object.keys(TRAITS) as (keyof typeof TRAITS)[];
export function personality(seed: number, id: number) {
  let hash = (seed ^ Math.imul(id, 0x9e3779b1)) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  return traits[((hash ^ (hash >>> 13)) >>> 0) % traits.length]!;
}

export function emptyPersonnel(): Personnel {
  return { bonds: [], recovering: [], memorial: [] };
}

export function availableSoldier(unit: Unit): boolean {
  return unit.team === 'friendly' && isInfantry(unit) && !unit.dead && !unit.crossed && unit.health > 0;
}

export function canLead(unit: Unit): boolean {
  return availableSoldier(unit) && !unit.squadLeader &&
    (unit.xp >= CONFIG.automaticSupport.unlockXp || (unit.wavesServed ?? 0) >= LEADER_WAVES);
}

export function promote(unit: Unit | undefined): CommandResult {
  if (!unit || !availableSoldier(unit)) return { ok: false, reason: 'Select active infantry.' };
  if (unit.squadLeader) return { ok: false, reason: 'Already a squad leader.' };
  if (!canLead(unit)) return { ok: false, reason: `Earn ${CONFIG.automaticSupport.unlockXp} XP or survive ${LEADER_WAVES} waves.` };
  unit.squadLeader = true;
  return { ok: true };
}

export function recordWave(state: SimState): void {
  const { bonds } = state.personnel ??= emptyPersonnel();
  const squad = state.units.filter(availableSoldier).sort((a, b) => a.id - b.id);
  for (const [i, a] of squad.entries()) {
    a.wavesServed = (a.wavesServed ?? 0) + 1;
    for (let j = i + 1; j < squad.length; j++) {
      const b = squad[j]!;
      if (Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) > CONFIG.morale.cohesionRange) continue;
      const pair = bonds.find(bond => bond.first === a.id && bond.second === b.id);
      if (pair) pair.waves++;
      else bonds.push({ first: a.id, second: b.id, waves: 1 });
    }
  }
}

export function removeComrade(state: SimState, unit: Unit, fallen: boolean): void {
  if (unit.team !== 'friendly' || !isInfantry(unit)) return;
  const records = state.personnel ??= emptyPersonnel();
  if (fallen) {
    if (records.memorial.length >= MAX_MEMORIAL) records.memorial.shift();
    records.memorial.push({
      id: unit.id, role: unit.role as FriendlyRole, xp: unit.xp, kills: unit.kills,
      wavesServed: unit.wavesServed ?? 0, squadLeader: !!unit.squadLeader, service: { ...unit.service },
      map: state.mapNumber, wave: state.scheduler.waveIndex + 1,
    });
  }
  records.bonds = records.bonds.filter(pair => {
    if (pair.first !== unit.id && pair.second !== unit.id) return true;
    if (fallen && pair.waves >= BOND_WAVES) {
      const friend = state.units.find(u => u.id === (pair.first === unit.id ? pair.second : pair.first));
      if (friend && availableSoldier(friend)) friend.morale = Math.max(0, friend.morale - 5);
    }
    return false;
  });
}

/** An abandoned map cannot be used to skip recovery. Keep one defender if all are hurt. */
export function rotateWounded(state: SimState, arrivals: Unit[], maxHealth: (unit: Unit) => number): Unit[] {
  const records = state.personnel ??= emptyPersonnel();
  const returning = state.sectorCaptured ? records.recovering.splice(0) : [];
  for (const unit of returning) unit.health = maxHealth(unit);
  const ready = arrivals.filter(unit => !isInfantry(unit) || unit.health > maxHealth(unit) * CRITICAL_HEALTH);
  const wounded = arrivals.filter(unit => !ready.includes(unit));
  if (!ready.length && !returning.length && wounded.length) {
    wounded.sort((a, b) => b.health / maxHealth(b) - a.health / maxHealth(a) || a.id - b.id);
    ready.push(wounded.shift()!);
  }
  for (const unit of wounded) {
    unit.crossed = false;
    records.recovering.push(unit);
  }
  return ready.concat(returning);
}
