import * as THREE from 'three';
import type { GroundLights } from './atmosphere';

const sources = 6, puffs = 5, flecks = 6, edges = 10;
const capacity = sources * (puffs + flecks + 1) * (edges + 1);

/** Short-lived, cosmetic wisps. One transparent draw even after a mass collapse. */
export class AftermathSmoke {
  private readonly plumes: { origin: THREE.Vector3; age: number; elapsed: number; lifetime: number }[] = [];
  private readonly points = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
  private readonly colors = new THREE.BufferAttribute(new Float32Array(capacity * 4), 4);
  readonly mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));

  constructor() {
    const indices: number[] = [];
    for (let i = 0; i < capacity / (edges + 1); i++) {
      const base = i * (edges + 1);
      for (let j = 0; j < edges; j++) {
        indices.push(base, base + 1 + j, base + 1 + (j + 1) % edges);
        this.colors.setXYZW(base + 1 + j, .22, .21, .19, 0);
      }
    }
    this.mesh.name = 'aftermath-smoke';
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.material.forceSinglePass = true;
    this.mesh.geometry.setIndex(indices);
    this.mesh.geometry.setAttribute('position', this.points.setUsage(THREE.DynamicDrawUsage));
    this.mesh.geometry.setAttribute('color', this.colors.setUsage(THREE.DynamicDrawUsage));
  }

  start(x: number, y: number, z: number, lifetime = 18): void {
    if (this.plumes.length === sources) this.plumes.shift();
    this.plumes.push({ origin: new THREE.Vector3(x, y, z), age: 0, elapsed: 0, lifetime });
  }

  reset(): void { this.plumes.length = 0; this.mesh.visible = false; }

  update(dt: number, enabled: boolean, budget = 1, lights?: GroundLights, rain = 0): void {
    if (!enabled) { this.reset(); return; }
    let count = 0;
    for (let i = this.plumes.length - 1; i >= 0; i--) {
      const plume = this.plumes[i]!;
      plume.elapsed += dt;
      // Keep the actual motion at normal speed while rain hastens burnout.
      plume.age += dt * (18 / plume.lifetime) * (1 + rain * 6);
      if (plume.age >= 18) { this.plumes.splice(i, 1); continue; }
      const { age, origin, elapsed: clock } = plume;
      for (let j = 0; j < puffs; j++) {
        const elapsed = clock - j * .6;
        if (elapsed < 0) continue;
        const t = (elapsed % 3) / 3, base = count++ * (edges + 1);
        const x = origin.x + t * .95, y = origin.y + .27 + t * 1.6;
        const z = origin.z + .14 * Math.sin(clock * 1.4 + j);
        const radius = .26 + .67 * t;
        this.points.setXYZ(base, x, y, z);
        this.colors.setXYZW(base, .035, .03, .025, .52 * Math.sin(Math.PI * t) * Math.min(1, (18 - age) / 6));
        for (let k = 0; k < edges; k++) {
          const angle = k * Math.PI * 2 / edges;
          this.points.setXYZ(base + 1 + k, x + radius * Math.cos(angle), y, z + radius * Math.sin(angle));
        }
      }
      // A hot center dies away before the last smoke clears.
      if (age < 12) {
        const base = count++ * (edges + 1);
        const heat = (1 - .85 * rain) * (.85 + .1 * Math.sin(clock * 9 + origin.x) + .05 * Math.sin(clock * 16)) * (1 - age / 12);
        lights?.add(origin.x, origin.z, 2.4, heat);
        this.points.setXYZ(base, origin.x, origin.y + .54 + heat * .48, origin.z);
        this.colors.setXYZW(base, 2.2, .48, .025, heat);
        for (let k = 0; k < edges; k++) {
          const angle = k * Math.PI * 2 / edges;
          const radius = (.25 + heat * .32) * (1 + .2 * Math.sin(k * 4 + clock * 6));
          this.points.setXYZ(base + 1 + k, origin.x + radius * Math.cos(angle), origin.y + .35, origin.z + radius * Math.sin(angle));
        }
      }
      // Reuse the same feathered fans for sparks cooling into drifting ash.
      for (let j = 0; j < Math.floor(flecks * budget * (1 - rain)); j++) {
        const t = (clock * (.44 + .035 * j) + j * .618) % 1;
        const base = count++ * (edges + 1), phase = j * 2.4 + origin.x;
        const x = origin.x + .39 * Math.cos(phase) + t * 1.12;
        const y = origin.y + .4 + 1.7 * t;
        const z = origin.z + .42 * Math.sin(phase + t * 3.2);
        const heat = Math.max(0, 1 - t * 1.6 - age / 12);
        const size = .045 + .045 * heat;
        this.points.setXYZ(base, x, y, z);
        this.colors.setXYZW(base, .32 + 2.6 * heat, .29 + .49 * heat, .26 * (1 - heat),
          Math.sin(Math.PI * t) * Math.min(1, (18 - age) / 5));
        for (let k = 0; k < edges; k++) {
          const angle = k * Math.PI * 2 / edges;
          this.points.setXYZ(base + 1 + k, x + size * Math.cos(angle), y, z + size * Math.sin(angle));
        }
      }
    }
    this.mesh.visible = count > 0;
    if (!count) return;
    this.mesh.geometry.setDrawRange(0, count * edges * 3);
    this.points.needsUpdate = this.colors.needsUpdate = true;
  }
}
