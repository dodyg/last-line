import { CONFIG } from '../content/config';
import { fieldWidth } from '../content/map-sizes';
import { sectorWaves } from '../content/operations';
import { dayNightAtTick } from './daynight';
import { seasonForSeed, seasonWeatherFor } from './seasons';
import type { EnemyArchetype, SimState, Unit, WaveScheduler, WeatherKind } from './types';
import { activeAdaptationNote, currentAdaptationNote } from './enemy-adaptation';

export const plans = {
  recon: ['Reconnaissance', 'Small groups probe different lanes.'],
  infiltration: ['Infiltration', 'Watch the outer lanes.'],
  combined: ['Combined assault', 'Mixed squads arrive together.'],
  diversion: ['Diversion', 'The main group follows on the opposite side.'],
  night: ['Night raid', 'Groups move along the edges in darkness.'],
  siege: ['Siege', 'Expect steady arrivals with few gaps.'],
  final: ['Desperate assault', 'The last squads arrive in a rush.'],
} as const;
export type WavePlan = keyof typeof plans;

const sequence: WavePlan[] = [
  'recon', 'recon', 'combined', 'infiltration', 'diversion',
  'combined', 'siege', 'infiltration', 'diversion', 'combined',
  'infiltration', 'diversion', 'siege', 'siege', 'final',
];

/**
 * Poor visibility rewards dispersed approaches; clear weather lets the Axis
 * concentrate mixed squads into a combined push again. The pair is reversible,
 * so a later weather change can restore the original plan without extra state.
 */
export function weatherAdjustedPlan(plan: WavePlan, weather: WeatherKind): WavePlan {
  const visibility = CONFIG.weather[weather].visibilityMult;
  if (visibility <= 0.75 && plan === 'combined') return 'infiltration';
  if (weather === 'clear' && plan === 'infiltration') return 'combined';
  return plan;
}

/** Weather expected at a future tick, assuming the map's seasonal cycle continues. */
export function weatherAtTick(s: SimState, tick: number): WeatherKind {
  const interval = Math.round(CONFIG.weatherChangeSeconds * CONFIG.tickRate);
  if (tick < s.weatherChangeTick || interval <= 0) return s.weather;
  const changes = Math.floor((tick - s.weatherChangeTick) / interval) + 1;
  const season = s.season ?? seasonForSeed(s.seed);
  const cycle = seasonWeatherFor(s.campaignCountry, season);
  const start = cycle.indexOf(s.weather);
  const index = start < 0 ? (changes - 1) % cycle.length : (start + changes) % cycle.length;
  return cycle[index]!;
}

/** Forecast at the scheduled start. An early call uses the actual light and weather at launch. */
export function forecastPlan(s: SimState, tick = s.ticks + s.scheduler.prepTicksLeft): WavePlan {
  const index = s.endless ? s.scheduler.endlessWavesCleared : s.scheduler.waveIndex;
  const base = sequence[index % sequence.length]!;
  if (!s.endless && index + 1 === sectorWaves(s)) return 'final';
  if ((base === 'infiltration' || base === 'combined') && dayNightAtTick(tick, s.dayNightStartTick).night) return 'night';
  return weatherAdjustedPlan(base, weatherAtTick(s, tick));
}

/** Preserve the reserved teams at the front and interleave the other roles. */
export function planQueue(queue: EnemyArchetype[], plan: WavePlan): EnemyArchetype[] {
  if (plan !== 'combined') return queue;
  const ordered: EnemyArchetype[] = queue.filter(role => role === 'sapper');
  const members = queue.filter(role => role === 'rifle' || role === 'assault');
  const specialists = queue.filter(role => role !== 'sapper' && role !== 'rifle' && role !== 'assault');
  while (members.length || specialists.length) {
    ordered.push(...specialists.splice(0, 1), ...members.splice(0, 2));
  }
  return ordered;
}

function decoys(size: number): number {
  // Keep the diversion to one squad, even for very large endless waves.
  return Math.min(3, Math.max(2, Math.floor(size / 4)));
}

/** Slots count queue entries, including escorts. Casualties never renumber a squad. */
function squadStart(sched: WaveScheduler, slot: number): number {
  if (sched.plan === 'recon' || sched.plan === 'infiltration') return slot - slot % 2;
  const first = sched.plan === 'diversion' ? decoys(sched.planSize!) : 0;
  if (slot < first) return 0;
  return slot - (slot - first) % 3;
}

export function squadMate(sched: WaveScheduler, a: Unit, b: Unit): boolean {
  return a.waveSlot !== undefined && b.waveSlot !== undefined &&
    squadStart(sched, a.waveSlot) === squadStart(sched, b.waveSlot);
}

export function flankMember(sched: WaveScheduler, u: Unit): boolean {
  return u.waveSlot !== undefined && squadStart(sched, u.waveSlot) + 1 === u.waveSlot &&
    (sched.plan === 'infiltration' || sched.plan === 'night' || sched.plan === 'diversion');
}

export function planSpacing(sched: WaveScheduler): number {
  if (!sched.plan || !sched.planSize || (sched.waveIndex === 0 && sched.plan === 'recon')) return 1;
  const next = sched.planSize - sched.spawnQueue.length;
  const lead = squadStart(sched, next) === next;
  switch (sched.plan) {
    case 'recon': return lead ? 1.45 : .7;
    case 'diversion': return next === decoys(sched.planSize) ? 2.5 : lead ? 1.2 : .72;
    case 'combined': return lead ? 1.7 : .65;
    case 'siege': return 1.1;
    case 'night': return lead ? 1.25 : .75;
    case 'final': return sched.spawnQueue.length <= Math.ceil(sched.planSize / 3) ? .38 : 1.05;
    case 'infiltration': return lead ? 1.4 : .8;
  }
}

export function planEntry(s: SimState, slot: number, randomX: number): number {
  const sched = s.scheduler;
  if (sched.waveIndex === 0 && sched.plan === 'recon') return randomX;
  const start = squadStart(sched, slot);
  const width = fieldWidth(s.terrain);
  // Local scouts can commit this wave to the flank away from a kill zone or a
  // fortified side; without an adaptation the original seed parity still rules.
  const adaptedAxis = activeAdaptationNote(s)?.axis;
  const left = adaptedAxis === 'left' ? true : adaptedAxis === 'right' ? false : ((s.seed ^ sched.waveIndex) & 1) === 0;
  const edge = (west: boolean) => width * (west ? .16 : .84);
  const offset = (slot - start) * 26 * (slot % 2 ? 1 : -1);
  switch (sched.plan) {
    case 'diversion': return edge(start === 0 ? left : !left) + offset;
    case 'night': return width * ((start % 2 === 0) === left ? .1 : .9) + offset;
    case 'infiltration': return edge((start % 2 === 0) === left) + offset;
    case 'recon': {
      const lanes = adaptedAxis === 'left' ? [.22, .5, .78] : adaptedAxis === 'right' ? [.78, .5, .22] : [.22, .5, .78];
      const laneIndex = adaptedAxis ? Math.floor(start / 2) % lanes.length : (start / 2 + (s.seed >>> 0)) % 3;
      return width * lanes[laneIndex]! + offset;
    }
    default: {
      const member = s.units.find(u => u.waveSlot !== undefined && u.waveSlot >= start && u.waveSlot < slot && !u.dead);
      if (member) return Math.max(32, Math.min(width - 32, member.pos.x + offset));
      if (adaptedAxis !== undefined) return width * (adaptedAxis === 'left' ? .22 : .78) + offset;
      return randomX;
    }
  }
}

export function planIntel(s: SimState): string {
  const sched = s.scheduler;
  const plan = sched.phase === 'prep' ? forecastPlan(s) : sched.plan;
  if (!plan) return '';
  if (plan !== 'diversion' || !sched.planSize) return plans[plan][0];
  const adaptedAxis = currentAdaptationNote(s)?.axis;
  const left = adaptedAxis === 'left' ? true : adaptedAxis === 'right' ? false : ((s.seed ^ sched.waveIndex) & 1) === 0;
  const opening = sched.planSize - sched.spawnQueue.length <= decoys(sched.planSize);
  return opening ? 'Diversion · Watch both sides' : 'Main push · ' + (left ? 'Right' : 'Left');
}
