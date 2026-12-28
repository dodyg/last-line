import { CONFIG } from '../content/config';
import { battlefieldMetrics } from '../content/map-sizes';
import type { SimState, Unit, Vec2 } from './types';

export const styles = ['Classic', 'Rally', 'Rush', 'Split'] as const;
export type WaveStyle = typeof styles[number];

/** Route-independent style lookup, also used to preview a future sector. */
export function waveStyleFor(seed: number, mapsCleared: number, waveIndex: number): WaveStyle {
  if (waveIndex === 0) return 'Classic';
  return styles[1 + ((seed >>> 0) + waveIndex + mapsCleared) % 3]!;
}

/** No RNG draws or hidden player positions. Same map and wave always get the same style. */
export function waveStyle(s: SimState): WaveStyle {
  return waveStyleFor(s.seed, s.mapsCleared, s.scheduler.waveIndex);
}

/** Change spacing in time, never the authored roster, stats, or victory conditions. */
export function arrivalScale(s: SimState): number {
  const style = waveStyle(s);
  if (style === 'Classic') return 1;
  const remaining = s.integrity / CONFIG.start.integrity;
  const relief = remaining <= .35 ? 1.16 : remaining <= .65 ? 1.07 : remaining >= .95 ? .96 : 1;
  if (s.scheduler.plan === 'siege') return relief;
  const index = s.scheduler.spawnQueue.length;
  const rhythm = style === 'Rally' ? (index % 3 ? .82 : 1.36) : style === 'Rush' ? .92 : (index % 2 ? .91 : 1.09);
  return Math.max(.78, Math.min(1.5, relief * rhythm));
}

export function lanePreference(style: WaveStyle, lane: number, width: number, count: number, previous?: number): number {
  if (style === 'Split') return Math.abs(lane / width - (count % 2 ? .22 : .78)) * 3;
  if (style === 'Rally' && previous !== undefined && count % 3) return Math.min(3, Math.abs(lane - previous) / 72);
  return 0;
}

/** Optional intermediate goals expire ahead of the final objective. */
export function waveCheckpoint(s: SimState, unit: Unit): Vec2 | undefined {
  if (unit.role !== 'rifle' && unit.role !== 'assault') return;
  const style = waveStyle(s);
  if (style === 'Classic' || style === 'Rush') return;
  const metrics = battlefieldMetrics(s.terrain);
  const limit = metrics.height * .65;
  const targetY = metrics.height * 290 / 720;
  let best = Infinity;
  let point: Vec2 | undefined;
  const consider = (x: number, y: number) => {
    if (y < unit.pos.y + 60 || y > limit) return;
    const score = Math.abs(x - unit.laneX) + Math.abs(y - targetY) * .24;
    if (score < best && score < 200) { best = score; point = { x, y }; }
  };
  if (style === 'Rally') {
    for (const b of s.buildings) {
      if (b.destroyed) continue;
      const cell = s.terrain.cell;
      consider(b.pos.x + b.cols * cell / 2, b.pos.y + (b.rows + 1) * cell);
    }
  } else {
    for (const b of s.terrain.bridges ?? []) consider(b.x, b.y);
  }
  return point;
}
