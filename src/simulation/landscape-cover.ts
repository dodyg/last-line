import { CONFIG } from '../content/config';
import { elevationAt } from './elevation';
import { foliageAlongLine, posToCol, posToRow, TERRAIN_KIND as K } from './terrain';
import type { GroundImpact, Season, SimState, Terrain, Vec2 } from './types';

// These are independent fractions. A tile can obscure a unit without
// providing physical cover. Line weights are relative to one woodland tile.
const profile = (concealment: number, cover: number, sight: number, obstruction: number) =>
  ({ concealment, cover, sight, obstruction });
const open = profile(0, 0, 0, 0);
const vegetation: Record<number, typeof open> = {
  [K.trees]: profile(.29, .28, 1.3, .85),
  [K.oak]: profile(.24, .37, 1.1, 1.1),
  [K.beech]: profile(.23, .34, 1, 1),
  [K.pine]: profile(.26, .32, 1.1, 1),
  [K.birch]: profile(.21, .27, 1, .9),
  [K.fruitTree]: profile(.22, .26, 1, .8),
  [K.palm]: profile(.25, .25, 1.05, .9),
  [K.cypress]: profile(.28, .30, 1.2, .95),
  [K.olive]: profile(.22, .26, 1, .85),
  [K.acacia]: profile(.27, .30, 1.15, .9),
  [K.shrub]: profile(.20, .08, .8, .2),
  [K.tallGrass]: profile(.18, .02, .65, .05),
};
const corn = {
  spring: profile(.06, 0, .2, 0), summer: profile(.27, .02, .9, .05),
  autumn: profile(.16, .01, .5, .03), winter: open,
};

function growth(t: Terrain, season: Season, kind: number, index: number) {
  return kind === K.crops && t.corn?.[index] ? corn[season] : vegetation[kind] ?? open;
}

export function vegetationAt(s: SimState, p: Vec2) {
  const t = s.terrain;
  const i = posToRow(t, p.y) * t.cols + posToCol(t, p.x);
  return growth(t, s.season ?? 'summer', t.kinds?.[i] ?? 0, i);
}

export function vegetationLine(s: SimState, kinds: Uint8Array, from: Vec2, to: Vec2, channel: 'sight' | 'obstruction') {
  return foliageAlongLine(s.terrain, kinds, from, to, (kind, i) => growth(s.terrain, s.season ?? 'summer', kind, i)[channel]);
}

export function sightFactor(s: SimState, kinds: Uint8Array, from: Vec2, to: Vec2, vehicle = false): number {
  // Low growth cannot hide a vehicle occupying the same cell. Intervening vegetation still counts.
  return (vehicle ? 1 : 1 - vegetationAt(s, to).concealment) *
    CONFIG.treeCover.lineVisibilityMult ** vegetationLine(s, kinds, from, to, 'sight');
}

// Index recent marks once per change so the map and AI do not scan the
// entire history for each point. The mark buffer evicts the oldest first.
const craters = new WeakMap<Terrain, { last: GroundImpact; count: number; buckets: GroundImpact[][] }>();
function inCrater(s: SimState, p: Vec2, i: number): boolean {
  const marks = s.groundImpacts, last = marks?.at(-1);
  if (!marks || !last) return false;
  const t = s.terrain;
  let cache = craters.get(t);
  if (cache?.last !== last || cache.count !== marks.length) {
    cache = { last, count: marks.length, buckets: [] };
    for (const mark of marks) {
      const x = posToCol(t, mark.pos.x), y = posToRow(t, mark.pos.y);
      for (let r = Math.max(0, y - 1); r <= Math.min(t.rows - 1, y + 1); r++)
        for (let c = Math.max(0, x - 1); c <= Math.min(t.cols - 1, x + 1); c++)
          (cache.buckets[r * t.cols + c] ??= []).push(mark);
    }
    craters.set(t, cache);
  }
  return cache.buckets[i]?.some(m => (m.pos.x - p.x) ** 2 + (m.pos.y - p.y) ** 2 <= (m.kind === 'mortar' ? 9 : 14) ** 2) ?? false;
}

const directions = [[1,0],[-1,0],[0,1],[0,-1]] as const;
export function landscapeAt(s: SimState, p: Vec2, source?: Vec2) {
  const t = s.terrain, x = posToCol(t, p.x), y = posToRow(t, p.y), i = y * t.cols + x;
  const layer = vegetationAt(s, p);
  let cover = layer.cover, feature = '';
  if (s.treeDamage?.some(tree => tree.cell === i && !tree.health && !tree.cleared)) {
    cover = .32; feature = 'Fallen timber';
  }
  if (inCrater(s, p, i) && cover < .35) { cover = .35; feature = 'Crater'; }
  // Without a source, show potential cover from any side on the field map.
  for (const [dx, dy] of directions) {
    if (source && (source.x - p.x) * dx + (source.y - p.y) * dy <= 0) continue;
    if (x + dx < 0 || x + dx >= t.cols || y + dy < 0 || y + dy >= t.rows) continue;
    const edge = t.kinds?.[i + dx + dy * t.cols];
    if (edge === K.rocks) return { cover: .6, concealment: layer.concealment, feature: 'Boulder' };
    if (!source && edge === K.stoneFence && cover < .55) { cover = .55; feature = 'Stone wall'; }
    if (cover < .25 && t.elevation && elevationAt(t, p.x + dx * 14, p.y + dy * 14) - elevationAt(t, p.x, p.y) > 7) {
      cover = .25; feature = 'Earth bank';
    }
  }
  return { cover, concealment: layer.concealment, feature };
}
