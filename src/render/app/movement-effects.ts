import * as THREE from 'three';
import { CONFIG } from '../../content/config';
import { TERRAIN_KIND } from '../../simulation/terrain';
import type { SimState } from '../../simulation/types';
import type { FoliageWind } from './foliage-wind';

export const MOVEMENT_PARTICLE_CAP = 96;
const EMITTER_CAP = 12;
enum Kind { Dust, Spray, Trail, Soil, Snow, Wake, Exhaust }
const durations = [.55, .45, .9, 1.6, 7, .75, .85];
const tints = [0xcbac7e, 0xd2e5e8, 0xb99b71, 0x634931, 0x627991, 0xd2eceb, 0x595955];

function particleGeometry() {
  const geometry = new THREE.CircleGeometry(1, 8).rotateX(-Math.PI / 2);
  const colors = new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 4), 4);
  for (let i = 0; i < colors.count; i++) colors.setXYZW(i, 1, 1, 1, i ? 0 : .85);
  return geometry.setAttribute('color', colors);
}

/** A single reusable batch for dust and splashes; no per-emission GPU allocations. */
export class MovementEffects {
  readonly mesh = new THREE.InstancedMesh(particleGeometry(), new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false,
  }), MOVEMENT_PARTICLE_CAP);
  private readonly life = new Float32Array(MOVEMENT_PARTICLE_CAP);
  private readonly positions = new Float32Array(MOVEMENT_PARTICLE_CAP * 3);
  private readonly kinds = new Uint8Array(MOVEMENT_PARTICLE_CAP);
  private readonly angle = new Float32Array(MOVEMENT_PARTICLE_CAP);
  private steps = new WeakMap<THREE.Group, { x: number; z: number; side: number }>();
  private readonly transform = new THREE.Object3D();
  private readonly projected = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private cursor = 0;
  private scan = 0;
  private lastTick = -1;
  private elapsed = 0;

  constructor() {
    this.mesh.name = 'movement-dust-and-splashes'; this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.reset();
  }

  reset(): void {
    if (this.lastTick !== -1) this.steps = new WeakMap();
    this.life.fill(0); this.mesh.count = 0; this.mesh.visible = false;
    this.cursor = this.scan = this.elapsed = 0; this.lastTick = -1;
  }

  private emit(kind: Kind, origin: THREE.Vector3, dx: number, dz: number, back: number, side: number): void {
    const i = this.cursor++ % MOVEMENT_PARTICLE_CAP;
    this.kinds[i] = kind;
    this.life[i] = durations[kind]!;
    this.positions[i * 3] = origin.x - dx * back - dz * side;
    this.positions[i * 3 + 1] = origin.y + (kind === Kind.Exhaust ? .32 : .036);
    this.positions[i * 3 + 2] = origin.z - dz * back + dx * side;
    this.angle[i] = Math.atan2(dx, dz) + (kind === Kind.Wake ? Math.sign(side) * .48 : 0);
  }

  update(state: SimState, views: ReadonlyMap<number, THREE.Group>, camera: THREE.Camera, dt: number, enabled: boolean, budgetScale: number, wind?: FoliageWind): void {
    if (!enabled) { this.reset(); return; }
    const delta = Math.min(Math.max(dt, 0), .1);
    this.elapsed += delta;
    let spawned = false;
    if (delta > 0 && this.elapsed >= .1 && state.ticks !== this.lastTick) {
      this.elapsed = 0; this.lastTick = state.ticks;
      let emitted = 0;
      const limit = Math.max(3, Math.floor(EMITTER_CAP * budgetScale));
      for (let n = 0; n < state.units.length && emitted < limit; n++) {
        const unit = state.units[(this.scan + n) % state.units.length]!;
        const root = views.get(unit.id);
        const distance = Math.hypot(unit.pos.x - unit.prevPos.x, unit.pos.y - unit.prevPos.y);
        if (!root?.visible || unit.dead || unit.crossed || unit.health <= 0 || unit.buildingPosition || unit.bridgePosition || distance < .15 || distance > 12) continue;
        this.projected.copy(root.position).project(camera);
        if (Math.abs(this.projected.x) > 1.05 || Math.abs(this.projected.y) > 1.05 || Math.abs(this.projected.z) > 1) continue;
        const { cell, cols, kinds } = state.terrain;
        const kind = kinds?.[Math.floor(unit.pos.y / cell) * cols + Math.floor(unit.pos.x / cell)];
        if (kind === TERRAIN_KIND.tallGrass || kind === TERRAIN_KIND.shrub) wind?.brush(root.position.x, root.position.z);
        const wet = kind === TERRAIN_KIND.river || kind === TERRAIN_KIND.rapids || (kind === TERRAIN_KIND.mud && state.season !== 'winter');
        const vehicle = unit.role === 'vehicle' || unit.role === 'gun_truck' || unit.role === 'jeep_transport' || unit.role === 'troop_transport';
        const dx = (unit.pos.x - unit.prevPos.x) / distance, dz = (unit.pos.y - unit.prevPos.y) / distance;
        // Space prints by distance travelled, independent of frame rate and game speed.
        let side = .068;
        if (!wet && !vehicle) {
          let step = this.steps.get(root);
          if (step && (step.x - root.position.x) ** 2 + (step.z - root.position.z) ** 2 < .04) continue;
          if (!step) {
            step = { x: 0, z: 0, side };
            this.steps.set(root, step);
          }
          side = -step.side;
          step.x = root.position.x; step.z = root.position.z; step.side = side;
        }
        if (vehicle && budgetScale > .9 && camera instanceof THREE.OrthographicCamera && camera.zoom > 1.2) {
          this.emit(Kind.Exhaust, root.position, dx, dz, .62, -.21);
          spawned = true;
          emitted++;
        }
        if (wet) {
          this.emit(Kind.Spray, root.position, dx, dz, .12, side);
          if (kind !== TERRAIN_KIND.mud) {
            this.emit(Kind.Wake, root.position, dx, dz, .21, -.14);
            this.emit(Kind.Wake, root.position, dx, dz, .21, .14);
          }
        }
        else if (state.season === 'winter') {
          if (vehicle) continue; // Persistent paired treads are drawn by VehicleTrackGeometry.
          this.emit(Kind.Snow, root.position, dx, dz, .1, side);
        } else if (CONFIG.weather[state.weather].rainIntensity > .1) continue;
        else if (vehicle) {
          this.emit(Kind.Trail, root.position, dx, dz, .48, -.26);
          this.emit(Kind.Trail, root.position, dx, dz, .48, .26);
        } else {
          if (unit.running || budgetScale >= .75) this.emit(Kind.Dust, root.position, dx, dz, .14, side);
          if (kind !== TERRAIN_KIND.road && kind !== TERRAIN_KIND.rocks) this.emit(Kind.Soil, root.position, dx, dz, .1, side);
        }
        spawned = true;
        emitted++;
      }
      this.scan = (this.scan + limit) % Math.max(1, state.units.length);
    }
    if (!spawned && this.mesh.count === 0) return;
    let count = 0;
    for (let i = 0; i < MOVEMENT_PARTICLE_CAP; i++) {
      this.life[i] = Math.max(0, this.life[i]! - delta);
      if (!this.life[i]) continue;
      const kind = this.kinds[i]!, t = 1 - this.life[i]! / durations[kind]!;
      const print = kind === Kind.Snow || kind === Kind.Soil, spray = kind === Kind.Spray;
      const size = print ? .065 * Math.min(1, (1 - t) * 3)
        : (spray ? .075 : kind === Kind.Trail ? .29 : kind === Kind.Exhaust ? .18 : .13) * Math.sin(Math.PI * t);
      this.transform.position.fromArray(this.positions, i * 3);
      if (kind === Kind.Wake) {
        this.transform.position.addScaledVector(this.projected.set(Math.sin(this.angle[i]!), 0, Math.cos(this.angle[i]!)), -t * .29);
      } else if (!print) {
        this.transform.position.x += t * (spray ? .15 * Math.sin(i * 7) : .17);
        this.transform.position.y += spray ? t * (1 - t) * .54 : t * .26;
      }
      this.transform.rotation.y = this.angle[i]!;
      this.transform.scale.set(size, 1, size * (kind === Kind.Wake ? 2.6 : print ? 1.95 : 1.15));
      this.transform.updateMatrix();
      this.mesh.setColorAt(count, this.color.setHex(tints[kind]!));
      this.mesh.setMatrixAt(count++, this.transform.matrix);
    }
    this.mesh.count = count; this.mesh.visible = count > 0; this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void { this.mesh.dispose(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
