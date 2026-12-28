import { CONFIG } from '../content/config';
import type {
  EnemyAdaptationNote,
  EnemyAdaptationState,
  EnemyArchetype,
  EnemyCounter,
  EnemyDefenseObservation,
  EnemyFlank,
  SimState,
  Vec2,
} from './types';

function activeCount(items: readonly { health?: number }[] | undefined): number {
  return (items ?? []).filter((item) => (item.health ?? 1) > 0).length;
}

/** Count the field works the Axis scouts can see on the current map. */
export function scanEnemyDefenses(s: SimState): EnemyDefenseObservation {
  return {
    sandbags: activeCount(s.sandbags),
    trenches: activeCount(s.trenches),
    bunkers: activeCount(s.bunkers),
    barbedWire: s.barbedWire?.length ?? 0,
    mines: (s.mines ?? []).filter((mine) => mine.armed).length,
    bridges: s.builtBridges?.length ?? 0,
  };
}

export function totalObservedDefenses(d: EnemyDefenseObservation): number {
  return d.sandbags + d.trenches + d.bunkers + d.barbedWire + d.mines + d.bridges;
}

function mapWidth(s: SimState): number {
  return s.terrain.cols * s.terrain.cell;
}

function laneOf(x: number, width: number): 'left' | 'center' | 'right' {
  if (x < width / 3) return 'left';
  if (x > width * 2 / 3) return 'right';
  return 'center';
}

function emptyAdaptation(defenses: EnemyDefenseObservation): EnemyAdaptationState {
  return {
    killZones: { left: 0, center: 0, right: 0 },
    defenses: { ...defenses },
    used: { engineers: false, smoke: false, artillery: false },
    history: [],
  };
}

function ensureAdaptation(s: SimState): EnemyAdaptationState {
  if (!s.enemyAdaptation) s.enemyAdaptation = emptyAdaptation(scanEnemyDefenses(s));
  return s.enemyAdaptation;
}

function defenseLanes(s: SimState): { left: number; center: number; right: number } {
  const width = mapWidth(s);
  const lanes = { left: 0, center: 0, right: 0 };
  const add = (pos: Vec2, weight: number) => { lanes[laneOf(pos.x, width)] += weight; };
  for (const item of s.sandbags ?? []) if ((item.health ?? 1) > 0) add(item.pos, 1);
  for (const item of s.trenches ?? []) if ((item.health ?? 1) > 0) add(item.pos, 2);
  for (const item of s.bunkers ?? []) if ((item.health ?? 1) > 0) add(item.pos, 2);
  for (const item of s.barbedWire ?? []) add(item.pos, 1);
  for (const item of s.mines ?? []) if (item.armed) add(item.pos, 1);
  for (const item of s.builtBridges ?? []) add(item.pos, 2);
  return lanes;
}

/**
 * Record an enemy casualty for the local kill-zone map. Scouting starts once the
 * squad has built something worth observing; a bare skirmish line triggers no
 * adaptation and leaves the captured reference replays untouched.
 */
export function recordEnemyKillZone(s: SimState, pos: Vec2, count = 1): void {
  const defenses = scanEnemyDefenses(s);
  if (!s.enemyAdaptation && totalObservedDefenses(defenses) === 0) return;
  const adaptation = ensureAdaptation(s);
  adaptation.defenses = defenses;
  const lane = laneOf(pos.x, mapWidth(s));
  adaptation.killZones[lane] = Math.min(100000, adaptation.killZones[lane] + Math.max(1, count));
}

/**
 * What Axis scouts would apply to a wave if it starts now. Pure: the forecast
 * calls this every frame, while startWave commits it through applyEnemyAdaptation.
 */
export function previewEnemyAdaptation(s: SimState, waveIndex = s.scheduler.waveIndex): EnemyAdaptationNote | undefined {
  if (waveIndex < 1) return undefined;
  const defenses = scanEnemyDefenses(s);
  const total = totalObservedDefenses(defenses);
  const killZones = s.enemyAdaptation?.killZones ?? { left: 0, center: 0, right: 0 };
  if (total === 0 && killZones.left + killZones.center + killZones.right === 0) return undefined;
  const used = s.enemyAdaptation?.used ?? { engineers: false, smoke: false, artillery: false };
  const lanes = defenseLanes(s);
  const leftThreat = killZones.left + lanes.left;
  const rightThreat = killZones.right + lanes.right;
  let axis: EnemyFlank | undefined;
  let axisReason = '';
  if (leftThreat > rightThreat) {
    axis = 'right';
    axisReason = lanes.left > 0 && killZones.left > 0
      ? 'shifting to the right flank away from the left kill zone and works'
      : lanes.left > 0 ? 'shifting to the right flank away from the left works'
      : 'shifting to the right flank away from the left kill zone';
  } else if (rightThreat > leftThreat) {
    axis = 'left';
    axisReason = lanes.right > 0 && killZones.right > 0
      ? 'shifting to the left flank away from the right kill zone and works'
      : lanes.right > 0 ? 'shifting to the left flank away from the right works'
      : 'shifting to the left flank away from the right kill zone';
  } else {
    axis = waveIndex % 2 === 0 ? 'left' : 'right';
    axisReason = axis === 'left' ? 'shifting to the left flank around the central works' : 'shifting to the right flank around the central works';
  }

  let counter: EnemyCounter | undefined;
  let counterReason = '';
  const waveNumber = waveIndex + 1;
  const engineerEligible = s.endless || waveNumber >= CONFIG.enemySappers.firstWave;
  const smokeEligible = s.endless || waveNumber >= CONFIG.enemy.smokeAssault.startWave;
  const artilleryEligible = s.endless || waveNumber >= 2;
  if (!used.engineers && engineerEligible && (defenses.barbedWire + defenses.mines > 0 || total >= 3)) {
    counter = 'engineers';
    counterReason = 'an engineer team to cut wire and mines';
  } else if (!used.smoke && smokeEligible
    && (defenses.sandbags + defenses.trenches + defenses.bunkers >= 2 || defenses.barbedWire >= 2)) {
    counter = 'smoke';
    counterReason = 'smoke teams to blind the prepared positions';
  } else if (!used.artillery && artilleryEligible && (total >= 4 || defenses.bridges > 0)) {
    counter = 'artillery';
    counterReason = 'an artillery observer to register the works';
  }

  const reasons = [axisReason, counterReason].filter((reason) => reason.length > 0);
  if (!axis && !counter) return undefined;
  return {
    wave: waveNumber,
    ...(axis === undefined ? {} : { axis }),
    ...(counter === undefined ? {} : { counter }),
    reason: reasons.join(' · '),
  };
}

/** Extra roles added to a wave for its tailored counter. */
export function adaptationQueueAdds(note: EnemyAdaptationNote | undefined): EnemyArchetype[] {
  if (note?.counter === 'engineers') return ['sapper', 'rifle', 'rifle'];
  if (note?.counter === 'smoke') return ['assault', 'assault'];
  if (note?.counter === 'artillery') return ['observer'];
  return [];
}

/** Apply the previewed adaptation to a wave about to start, adding counters to its queue. */
export function applyEnemyAdaptation(s: SimState, waveIndex: number, queue: EnemyArchetype[]): EnemyAdaptationNote | undefined {
  const note = previewEnemyAdaptation(s, waveIndex);
  if (!note) return undefined;
  const adaptation = ensureAdaptation(s);
  adaptation.defenses = scanEnemyDefenses(s);
  if (note.counter === 'engineers') adaptation.used.engineers = true;
  else if (note.counter === 'smoke') adaptation.used.smoke = true;
  else if (note.counter === 'artillery') {
    adaptation.used.artillery = true;
    adaptation.artilleryWave = waveIndex;
  }
  queue.push(...adaptationQueueAdds(note));
  adaptation.history.push({ ...note });
  if (adaptation.history.length > 24) adaptation.history.splice(0, adaptation.history.length - 24);
  return note;
}

/** The adaptation attached to the wave currently being fought or spawned. */
export function activeAdaptationNote(s: SimState): EnemyAdaptationNote | undefined {
  const notes = s.enemyAdaptation?.history ?? [];
  for (let index = notes.length - 1; index >= 0; index--) {
    if (notes[index]!.wave === s.scheduler.waveIndex + 1) return notes[index];
  }
  return undefined;
}

/** The adaptation shown in the forecast during preparation, or the active wave's note. */
export function currentAdaptationNote(s: SimState): EnemyAdaptationNote | undefined {
  return s.scheduler.phase === 'prep' ? previewEnemyAdaptation(s) : activeAdaptationNote(s);
}

/** One-line reasoning for the wave forecast; empty when the Axis has no adaptation. */
export function adaptationIntel(s: SimState): string {
  const note = currentAdaptationNote(s);
  if (!note) return '';
  return 'Axis scouts: ' + note.reason;
}

/** True when an early artillery observer was attached to the current wave. */
export function earlyArtilleryAdapted(s: SimState): boolean {
  return s.enemyAdaptation?.artilleryWave === s.scheduler.waveIndex;
}

export function resetEnemyAdaptation(s: SimState): void {
  delete s.enemyAdaptation;
}
