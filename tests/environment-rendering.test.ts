import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { battlefieldDetails, MAX_BATTLEFIELD_DETAILS } from '../src/render/app/environment-dressing';
import { MovementEffects, MOVEMENT_PARTICLE_CAP } from '../src/render/app/movement-effects';
import { FoliageWind } from '../src/render/app/foliage-wind';
import { BlastClouds, Precipitation, puffGeometry } from '../src/render/app/atmosphere';
import { generateTerrain, TERRAIN_KIND } from '../src/simulation/terrain';
import { Simulation } from '../src/simulation/simulation';

describe('bounded environment rendering', () => {
  it('spaces snow prints by distance and emits paired dry vehicle trails in the same pool', () => {
    const { state } = new Simulation(2026), unit = state.units[0]!;
    state.weather = 'clear'; state.season = 'winter';
    unit.pos = { x: 100, y: 100 }; unit.prevPos = { x: 99, y: 100 };
    state.terrain.kinds!.fill(TERRAIN_KIND.tallGrass);
    const effects = new MovementEffects(), wind = new FoliageWind();
    const root = new THREE.Group(), views = new Map([[unit.id, root]]);
    const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, .1, 10);
    camera.position.set(0, 2, 2); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
    const advance = (x: number) => {
      state.ticks++; root.position.x = x;
      effects.update(state, views, camera, .1, true, 1, wind);
    };
    const center = (i: number) => {
      const matrix = new THREE.Matrix4();
      effects.mesh.getMatrixAt(i, matrix);
      return new THREE.Vector3().setFromMatrixPosition(matrix);
    };
    advance(0); advance(.05); expect(effects.mesh.count).toBe(1);
    advance(.3); expect(effects.mesh.count).toBe(2);
    expect(center(0).z).toBeCloseTo(-center(1).z);
    expect(wind.contacts.some(p => p.w > 0)).toBe(true);
    wind.advance(.5, true);
    expect(wind.contacts.every(p => p.w === 0)).toBe(true);
    effects.reset(); unit.role = 'gun_truck';
    advance(.5); expect(effects.mesh.count).toBe(0);
    state.season = 'summer'; advance(.7);
    expect(effects.mesh.count).toBe(2);
    expect(center(1).z - center(0).z).toBeCloseTo(.52);
    expect(center(0).x).toBeLessThan(root.position.x);
    effects.dispose();
  });

  it('limits foliage contacts and clears impulses on expiry and reduced motion', () => {
    const wind = new FoliageWind();
    for (let i = 0; i < 50; i++) wind.brush(i, i);
    expect(wind.contacts).toHaveLength(4);
    wind.blast.set(1, 1, 2, 1);
    wind.advance(.1, true);
    expect(wind.blast.w).toBeCloseTo(.84);
    wind.advance(0, false);
    expect(wind.blast.w).toBe(0);
    expect(wind.contacts.every(p => p.w === 0)).toBe(true);
    wind.blast.w = 1;
    wind.advance(1, true);
    expect(wind.blast.w).toBe(0);
  });

  it('keeps distinct flakes and rain streaks over the field after a long battle', () => {
    const weather = new Precipitation(99);
    weather.update(3600, 0, 1, 1);
    const snow = weather.snow.geometry, rain = weather.rain.geometry;
    const flakes = snow.getAttribute('position');
    expect(snow.drawRange.count).toBe(480);
    expect(snow.drawRange.count).toBe(flakes.count);
    const xs = Array.from({ length: flakes.count }, (_, i) => flakes.getX(i));
    expect(new Set(xs).size).toBeGreaterThan(470);
    expect(Math.min(...xs)).toBeLessThan(-18); expect(Math.max(...xs)).toBeGreaterThan(18);
    expect(xs.every(x => Math.abs(x) <= 20)).toBe(true);
    weather.update(7200, 1, 0, .5);
    expect(weather.snow.visible).toBe(false);
    expect(rain.drawRange.count).toBe(160);
    const streaks = rain.getAttribute('position');
    for (let i = 0; i < rain.drawRange.count; i += 2) {
      expect(Math.abs(streaks.getX(i))).toBeLessThanOrEqual(20);
      expect(streaks.getY(i)).toBeGreaterThanOrEqual(streaks.getY(i + 1));
    }
    weather.update(7300, 0, 0, 1);
    expect(weather.rain.visible || weather.snow.visible).toBe(false);
    for (const mesh of [weather.rain, weather.snow]) { mesh.geometry.dispose(); mesh.material.dispose(); }
  });


  it('spreads rain and snow across the full extent of larger battlefields', () => {
    const width = 1920 / 24, depth = 1440 / 24;
    const weather = new Precipitation(99, width, depth);
    weather.update(3600, 0, 1, 1);
    const flakes = weather.snow.geometry.getAttribute('position');
    const snowX = Array.from({ length: flakes.count }, (_, i) => flakes.getX(i));
    const snowZ = Array.from({ length: flakes.count }, (_, i) => flakes.getZ(i));
    expect(Math.max(...snowX) - Math.min(...snowX)).toBeGreaterThan(width * 0.7);
    expect(Math.max(...snowZ) - Math.min(...snowZ)).toBeGreaterThan(depth * 0.7);
    expect(snowX.every((x) => Math.abs(x) <= width / 2 + 0.5)).toBe(true);
    expect(snowZ.every((z) => Math.abs(z) <= depth / 2 + 0.5)).toBe(true);

    weather.update(7200, 1, 0, 1);
    const rain = weather.rain.geometry.getAttribute('position');
    const rainX: number[] = [], rainZ: number[] = [];
    for (let i = 0; i < weather.rain.geometry.drawRange.count; i++) {
      rainX.push(rain.getX(i)); rainZ.push(rain.getZ(i));
    }
    expect(Math.max(...rainX) - Math.min(...rainX)).toBeGreaterThan(width * 0.7);
    expect(Math.max(...rainZ) - Math.min(...rainZ)).toBeGreaterThan(depth * 0.7);
    expect(rainX.every((x) => Math.abs(x) <= width / 2 + 1)).toBe(true);
    expect(rainZ.every((z) => Math.abs(z) <= depth / 2 + 0.5)).toBe(true);
    for (const mesh of [weather.rain, weather.snow]) { mesh.geometry.dispose(); mesh.material.dispose(); }
  });

  it('bounds overlapping blast plumes and clears them on expiry or disabled particles', () => {
    const clouds = new BlastClouds(puffGeometry());
    const buffer = clouds.mesh.instanceMatrix;
    for (let i = 0; i < 100; i++) clouds.start(i, 0, 0, 1);
    clouds.update(.1, true);
    expect(clouds.mesh.count).toBe(buffer.count);
    expect(clouds.mesh.visible).toBe(true);
    clouds.update(2.4, true);
    expect(clouds.mesh.visible).toBe(false);
    clouds.start(5, 2, 5, 2); clouds.update(.1, false); clouds.update(.1, true);
    expect(clouds.mesh.count).toBe(0);
    expect(clouds.mesh.instanceMatrix).toBe(buffer);
    clouds.mesh.dispose(); clouds.mesh.geometry.dispose();
    (clouds.mesh.material as THREE.Material).dispose();
  });

  it('keeps seeded dressing deterministic and within three shadow-free batches', () => {
    const data = generateTerrain(2026, true, 4, 'france');
    const ground = (x: number, y: number): [number, number, number] => [x, 0, y];
    const a = battlefieldDetails(data, ground), b = battlefieldDetails(data, ground);
    expect(a.children.length).toBeGreaterThan(0);
    expect(a.children.length).toBeLessThanOrEqual(3);
    let count = 0;
    a.children.forEach((object, i) => {
      const mesh = object as THREE.InstancedMesh;
      count += mesh.count;
      expect(mesh.castShadow).toBe(false);
      expect(Array.from(mesh.instanceMatrix.array)).toEqual(Array.from((b.children[i] as THREE.InstancedMesh).instanceMatrix.array));
    });
    expect(count).toBeLessThanOrEqual(MAX_BATTLEFIELD_DETAILS);
    for (const group of [a, b]) for (const child of group.children) {
      const mesh = child as THREE.InstancedMesh;
      mesh.dispose(); mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose();
    }
  });

  it('pools movement particles and skips hidden, offscreen, stationary and disabled emitters', () => {
    const sim = new Simulation(2026), state = sim.state, unit = state.units[0]!;
    state.weather = 'clear'; state.season = 'summer';
    unit.running = true; unit.pos = { x: 100, y: 100 }; unit.prevPos = { x: 99, y: 100 }; unit.buildingPosition = undefined; unit.bridgePosition = undefined;
    state.terrain.kinds?.fill(0);
    const root = new THREE.Group(), views = new Map([[unit.id, root]]);
    const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, .1, 10);
    camera.position.set(0, 2, 2); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
    const effects = new MovementEffects(), geometry = effects.mesh.geometry;
    const rng = state.rng.s, nextId = state.nextEntityId;
    const update = () => { state.ticks++; effects.update(state, views, camera, .1, true, 1); };
    root.visible = false; update(); expect(effects.mesh.count).toBe(0);
    root.visible = true; root.position.x = 100; update(); expect(effects.mesh.count).toBe(0);
    root.position.x = 0; unit.prevPos = { ...unit.pos }; update(); expect(effects.mesh.count).toBe(0);
    unit.prevPos.x--; update(); expect(effects.mesh.visible).toBe(true);
    for (let i = 0; i < 150; i++) update();
    expect(effects.mesh.count).toBeLessThanOrEqual(MOVEMENT_PARTICLE_CAP);
    expect(effects.mesh.geometry).toBe(geometry);
    effects.update(state, views, camera, .1, false, 1);
    expect(effects.mesh.count).toBe(0); expect(effects.mesh.visible).toBe(false);
    unit.running = false; state.weather = 'rain'; state.terrain.kinds?.fill(TERRAIN_KIND.mud);
    update(); expect(effects.mesh.visible).toBe(true);
    effects.reset(); unit.bridgePosition = { key: 'test', level: 'deck' };
    update(); expect(effects.mesh.count).toBe(0);
    expect(state.rng.s).toBe(rng); expect(state.nextEntityId).toBe(nextId);
    effects.dispose();
  });
});
