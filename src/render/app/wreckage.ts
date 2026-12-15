import * as THREE from 'three';
import { CONFIG } from '../../content/config';
import { MAX_WRECKS, type Wreck } from '../../simulation/battle-wear';

const pieces = 16;

/** One batch of crushed chassis, charred frames and scattered panels. */
export class Wreckage {
  readonly mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({
    roughness: .96,
  }), MAX_WRECKS * pieces);
  private last?: Wreck;
  private lastHeat = -1;
  private readonly tint = new THREE.Color();
  private readonly part = new THREE.Object3D();
  private readonly origin = new THREE.Matrix4();

  constructor() {
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'vehicle-wreckage';
  }

  sync(history: readonly Wreck[], ticks: number, ground: (x: number, y: number) => [number, number, number], rain: number): void {
    const latest = history[history.length - 1];
    const heatStep = Math.floor(ticks / (CONFIG.tickRate / 3));
    const changed = this.last !== latest;
    if (!changed && (!latest || this.lastHeat === heatStep || this.lastHeat > latest.tick * 3 / CONFIG.tickRate + 75)) return;
    this.lastHeat = heatStep;
    this.last = latest;
    this.mesh.visible = history.length > 0;
    this.mesh.count = history.length * pieces;
    for (let i = 0; i < history.length; i++) {
      const mark = history[i]!, base = i * pieces;
      if (changed) {
        const [x, y, z] = ground(mark.x, mark.y);
        this.origin.makeRotationY(mark.yaw).setPosition(x, y, z);
        let index = base;
        const panel = (px: number, py: number, pz: number, w: number, h: number, d: number, roll: number, color: number, yaw = 0) => {
          this.part.position.set(px, py, pz);
          this.part.rotation.set(.04, yaw, roll);
          this.part.scale.set(w, h, d);
          this.part.updateMatrix();
          this.mesh.setMatrixAt(index, this.part.matrix.premultiply(this.origin));
          this.mesh.setColorAt(index++, this.tint.setHex(color));
        };
        const bend = Math.sin(mark.x * .41 + mark.y) * .38;
        panel(0, .16, 0, .67, .21, 1.24, .07, 0x302e29);
        panel(0, .29, .13, .39, .07, .48, .04, 0x191b1a, bend);
        for (const side of [-1, 1]) {
          panel(.33 * side, .13, 0, .14, .21, 1.08, .1 * side, 0x222421);
          panel(.25 * side, .39, .14, .045, .26, .62, -.21 * side, 0x423b32, bend * side);
          panel(.26 * side, .33, -.38, .06, .15, .34, .34 * side, 0x574838);
          panel(.56 * side, .045, .36 * side, .26, .045, .31, .12, 0x4b4034, .62 + bend);
          panel(.19 * side, .065, .77 * side, .11, .08, .2, .26, 0x262723, bend);
          panel(.12 * side, .41, .24 * side, .24, .06, .29, .48 * side, 0x393732, .5 + bend);
          panel(.08 * side, .37, .04, .035, .055, .55, bend, 0x252421, .78 * side);
        }
      }
      const heat = Math.max(0, 1 - (ticks - mark.tick) / (CONFIG.tickRate * 24)) ** 2 * (1 - rain * .88);
      this.mesh.setColorAt(base + 1, this.tint.setRGB(.012 + heat, .011 + heat * .13, .009));
    }
    if (changed) this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
