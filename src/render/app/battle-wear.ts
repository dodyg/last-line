import * as THREE from 'three';
import { MAX_VEHICLE_TRACKS, type VehicleTrack } from '../../simulation/battle-wear';
import { MAX_GROUND_IMPACTS, type GroundImpact, type Vec2 } from '../../simulation/types';
import { GROUND_IMPACT_LOOK } from './ground-impacts';
import { deriveRng, rngRange } from '../../simulation/rng';
import { simulationToWorld, WORLD_UNITS_PER_PIXEL, type FieldBounds } from './coordinates';
import { CONFIG } from '../../content/config';

export const DETAILED_IMPACTS = 12;
const spokes = 16, verticesPerScar = 1 + spokes * 3;

/** Older craters share one buffer. Recycle only expired slots when history rolls over. */
export class ScarGeometry extends THREE.BufferGeometry {
  private readonly slots = new Map<number, number>();
  private readonly free: number[] = [];
  private readonly points = new THREE.BufferAttribute(new Float32Array(MAX_GROUND_IMPACTS * verticesPerScar * 3), 3);
  private readonly shades = new THREE.BufferAttribute(new Float32Array(MAX_GROUND_IMPACTS * verticesPerScar * 4), 4);

  constructor() {
    super();
    this.setAttribute('position', this.points.setUsage(THREE.DynamicDrawUsage));
    this.setAttribute('color', this.shades.setUsage(THREE.DynamicDrawUsage));
    this.setIndex(new THREE.BufferAttribute(new Uint16Array(MAX_GROUND_IMPACTS * spokes * 15), 1).setUsage(THREE.DynamicDrawUsage));
    for (let i = MAX_GROUND_IMPACTS - 1; i >= 0; i--) this.free.push(i);
  }

  sync(marks: readonly GroundImpact[], seed: number, height: (x: number, y: number) => number,
    land: (x: number, y: number) => boolean, field: FieldBounds = CONFIG.field): void {
    const live = new Set(marks.map(mark => mark.id));
    for (const [id, slot] of this.slots) if (!live.has(id)) {
      this.slots.delete(id); this.free.push(slot);
    }
    const index = this.index!;
    let count = 0;
    const triangle = (a: number, b: number, c: number) => {
      // Negative alpha is a CPU-only sentinel for water, bridges and map edges.
      if (this.shades.getW(a) < 0 || this.shades.getW(b) < 0 || this.shades.getW(c) < 0) return;
      index.setX(count++, a); index.setX(count++, b); index.setX(count++, c);
    };
    for (const mark of marks) {
      if (!this.slots.has(mark.id)) {
        const slot = this.free.pop()!;
        this.slots.set(mark.id, slot);
        const start = slot * verticesPerScar;
        const rng = deriveRng(seed ^ mark.id, 0x53434152);
        const radius = GROUND_IMPACT_LOOK[mark.kind].radius;
        const point = (i: number, dx: number, dy: number, lift: number, shade: number, alpha: number) => {
          const x = mark.pos.x + dx, y = mark.pos.y + dy, valid = land(x, y);
          this.points.setXYZ(start + i, ...simulationToWorld(x, y, valid ? height(x, y) + lift : 0, field));
          this.shades.setXYZW(start + i, shade, shade * .75, shade * .52, valid ? alpha : -1);
        };
        point(0, 0, 0, .018, .043, .76);
        for (let i = 0; i < spokes; i++) {
          const angle = i * 2 * Math.PI / spokes, r = radius * rngRange(rng, .8, 1.16);
          const x = Math.cos(angle) * r, y = Math.sin(angle) * r;
          point(i + 1, x * .68, y * .68, .03, rngRange(rng, .055, .093), .62);
          point(i + 1 + spokes, x, y, .085, rngRange(rng, .14, .27), .68);
          point(i + 1 + 2 * spokes, x * 1.48, y * 1.48, .02, .085, 0);
        }
        for (const attr of [this.points, this.shades]) {
          attr.addUpdateRange(start * attr.itemSize, verticesPerScar * attr.itemSize);
          attr.needsUpdate = true;
        }
      }
      const base = this.slots.get(mark.id)! * verticesPerScar;
      for (let i = 0; i < spokes; i++) {
        const a = base + 1 + i, b = base + 1 + (i + 1) % spokes;
        triangle(base, b, a);
        for (const offset of [0, spokes]) {
          triangle(a + offset, b + offset, a + offset + spokes);
          triangle(b + offset, b + offset + spokes, a + offset + spokes);
        }
      }
    }
    index.needsUpdate = true;
    this.setDrawRange(0, count);
  }
}

type Ground = (x: number, y: number) => [number, number, number];

/** Twin ribbons drape over the heightfield; gaps retain the ground's own texture. */
function trackVertices(track: VehicleTrack, ground: Ground, wear: number): number[] {
  const vertices: number[] = [];
  const dx = track.to.x - track.from.x, dy = track.to.y - track.from.y, length = Math.hypot(dx, dy);
  if (length < .01) return vertices;
  const nx = -dy / length, ny = dx / length;
  const steps = Math.max(1, Math.ceil(length / 4));
  for (let step = 0; step < steps; step++) for (const side of [-1, 1]) {
    const corners: number[][] = [];
    for (const [t, edge] of [[step / steps, -1], [(step + .9) / steps, -1], [(step + .9) / steps, 1], [step / steps, 1]]) {
      const offset = side * 5 + edge! * (1.38 + .45 * wear);
      const point = ground(track.from.x + dx * t! + nx * offset, track.from.y + dy * t! + ny * offset);
      corners.push([point[0], point[1] + .012, point[2]]);
    }
    for (const i of [0, 2, 1, 0, 3, 2]) vertices.push(...corners[i]!);
  }
  return vertices;
}

/** Reuse the GPU buffer and resample only tracks that moved since the last tick. */
export class VehicleTrackGeometry extends THREE.BufferGeometry {
  // Saves allow up to 32 pixels per track, subdivided into four-pixel sections.
  private readonly positions = new THREE.BufferAttribute(new Float32Array(MAX_VEHICLE_TRACKS * 8 * 12 * 3), 3);
  private readonly cache = new WeakMap<VehicleTrack, { tick: number; wear: number; vertices: number[] }>();

  constructor() {
    super();
    this.setAttribute('position', this.positions.setUsage(THREE.DynamicDrawUsage));
  }

  sync(tracks: readonly VehicleTrack[], ground: Ground): void {
    let offset = 0;
    // Repeated passes churn the same patch into a wider rut.
    const visits = new Map<number, number>();
    for (const track of tracks) {
      const cell = Math.floor((track.from.x + track.to.x) / 40) + 64 * Math.floor((track.from.y + track.to.y) / 40);
      const wear = Math.min(3, visits.get(cell) ?? 0);
      visits.set(cell, wear + 1);
      let cached = this.cache.get(track);
      if (!cached || cached.tick !== track.tick || cached.wear !== wear) {
        cached = { tick: track.tick, wear, vertices: trackVertices(track, ground, wear) };
        this.cache.set(track, cached);
      }
      this.positions.array.set(cached.vertices, offset);
      offset += cached.vertices.length;
    }
    this.positions.clearUpdateRanges();
    this.positions.addUpdateRange(0, offset);
    this.positions.needsUpdate = true;
    this.setDrawRange(0, offset / 3);
  }
}

/** Vertex alpha fades the scorch halo into the existing ground without a hard decal edge. */
export function scorchGeometry(radius: number, seed: number, ground: (x: number, z: number) => number, land: (x: number, z: number) => boolean): THREE.BufferGeometry {
  const rng = deriveRng(seed, 0x53434f52), vertices: number[] = [], colors: number[] = [];
  const points: Vec2[] = Array.from({ length: 32 }, (_, i) => {
    const angle = i / 32 * Math.PI * 2, r = radius * WORLD_UNITS_PER_PIXEL * rngRange(rng, 1.45, 2.15);
    return { x: Math.cos(angle) * r, y: Math.sin(angle) * r };
  });
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!;
    const triangle = [{ x: 0, y: 0 }, b, a];
    if (!triangle.every((p) => land(p.x, p.y))) continue;
    triangle.forEach((p, corner) => {
      vertices.push(p.x, ground(p.x, p.y) + .009, p.y);
      colors.push(.12, .10, .075, corner === 0 ? .42 : 0);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4)); return geometry;
}
