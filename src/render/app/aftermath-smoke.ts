import * as THREE from 'three';

const sources = 6, puffs = 5, edges = 10;

/** Short-lived, cosmetic wisps. One transparent draw even after a mass collapse. */
export class AftermathSmoke {
  private readonly plumes: { origin: THREE.Vector3; age: number }[] = [];
  private readonly points = new THREE.BufferAttribute(new Float32Array(sources * puffs * (edges + 1) * 3), 3);
  private readonly colors = new THREE.BufferAttribute(new Float32Array(sources * puffs * (edges + 1) * 4), 4);
  readonly mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));

  constructor() {
    const indices: number[] = [];
    for (let i = 0; i < sources * puffs; i++) {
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

  start(x: number, y: number, z: number): void {
    if (this.plumes.length === sources) this.plumes.shift();
    this.plumes.push({ origin: new THREE.Vector3(x, y, z), age: 0 });
  }

  reset(): void { this.plumes.length = 0; this.mesh.visible = false; }

  update(dt: number, enabled: boolean): void {
    if (!enabled) { this.reset(); return; }
    let count = 0;
    for (let i = this.plumes.length - 1; i >= 0; i--) {
      const plume = this.plumes[i]!;
      plume.age += dt;
      if (plume.age >= 18) { this.plumes.splice(i, 1); continue; }
      const { age, origin } = plume;
      for (let j = 0; j < puffs; j++) {
        const elapsed = age - j * .6;
        if (elapsed < 0) continue;
        const t = (elapsed % 3) / 3, base = count++ * (edges + 1);
        const x = origin.x + t * .95, y = origin.y + .27 + t * 1.6;
        const z = origin.z + .14 * Math.sin(age * 1.4 + j);
        const radius = .26 + .67 * t;
        this.points.setXYZ(base, x, y, z);
        this.colors.setXYZW(base, .035, .03, .025, .52 * Math.sin(Math.PI * t) * Math.min(1, (18 - age) / 6));
        for (let k = 0; k < edges; k++) {
          const angle = k * Math.PI * 2 / edges;
          this.points.setXYZ(base + 1 + k, x + radius * Math.cos(angle), y, z + radius * Math.sin(angle));
        }
      }
    }
    this.mesh.visible = count > 0;
    if (!count) return;
    this.mesh.geometry.setDrawRange(0, count * edges * 3);
    this.points.needsUpdate = this.colors.needsUpdate = true;
  }
}
