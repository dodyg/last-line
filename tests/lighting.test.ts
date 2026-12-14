import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../src/content/config';
import { BattleLighting, celestialAtTick, stormFlash } from '../src/render/app/lighting';
import { GroundLights } from '../src/render/app/atmosphere';
import { headlightMaterial } from '../src/render/app/headlights';
import { simulationToWorld } from '../src/render/app/coordinates';

const cycle = CONFIG.dayNight.cycleSeconds * CONFIG.tickRate;

describe('sun and moon lighting', () => {
  it('limits valley mist to dawn and restores the same storm pulse at a saved tick', () => {
    expect(celestialAtTick(.75 * cycle, 0).dawnMist).toBeGreaterThan(.9);
    for (const fraction of [0, .25, .5, 1]) expect(celestialAtTick(fraction * cycle, 0).dawnMist).toBe(0);
    const peak = CONFIG.tickRate * 4;
    expect(stormFlash(peak)).toBe(1);
    expect(stormFlash(peak + CONFIG.tickRate)).toBe(0);
    expect(stormFlash(peak + 31 * CONFIG.tickRate)).toBe(stormFlash(peak));
  });

  it('caps ground lighting, expires flashes and clears them when motion is disabled', () => {
    const lights = new GroundLights();
    const first = lights.sources[0]!;
    lights.begin(.5);
    lights.add(2, 3, 4, -.7);
    for (let i = 0; i < 50; i++) lights.flash(i, 0, 2);
    lights.animate(.5, true);
    expect(lights.count.value).toBe(6);
    expect(first.toArray()).toEqual([2, 3, 1 / 16, -.7]);
    lights.begin(1);
    lights.animate(.1, true);
    expect(lights.count.value).toBe(0);
    lights.flash(1, 2, 3);
    lights.animate(0, false);
    lights.animate(.1, true);
    expect(lights.count.value).toBe(0);
    lights.add(1, 1, 4, 1);
    expect(lights.sources[0]).toBe(first);
    lights.reset();
    expect(lights.count.value).toBe(0);
  });

  it('feathers both the sides and the far end of each beam', () => {
    const material = headlightMaterial();
    const { data, width, height } = material.map!.image as { data: Uint8Array; width: number; height: number };
    const opacity = (x: number, y: number) => data[(y * width + x) * 4 + 3]!;
    expect(opacity(width / 2, 12)).toBeGreaterThan(opacity(width / 2, height / 2));
    expect(opacity(0, height / 2)).toBe(0);
    expect(opacity(width / 2, height - 1)).toBe(0);
    material.map!.dispose();
    material.dispose();
  });

  it('resizes existing shadow targets under pressure and restores their full resolution', () => {
    const lights = new BattleLighting(new THREE.Scene());
    lights.sun.shadow.map = new THREE.WebGLRenderTarget(2048, 2048);
    const dispose = vi.spyOn(lights.sun.shadow.map, 'dispose');
    lights.setResolutionScale(.5);
    expect(lights.sun.shadow.mapSize.x).toBe(1024);
    expect(lights.moon.shadow.mapSize.x).toBe(512);
    expect(lights.sun.shadow.map.width).toBe(1024);
    expect(dispose).toHaveBeenCalledOnce();
    lights.setResolutionScale(.5);
    expect(dispose).toHaveBeenCalledOnce();
    lights.setResolutionScale(1);
    expect(lights.sun.shadow.map.width).toBe(2048);
    expect(lights.moon.shadow.mapSize.x).toBe(1024);
    lights.dispose();
  });
  it('moves the sun east to west and casts longer, opposite-facing morning/evening shadows', () => {
    const morning = celestialAtTick(cycle * .8, 0).sun;
    const evening = celestialAtTick(cycle * .2, 0).sun;
    const noon = celestialAtTick(0, 0).sun;
    const shadow = (position: [number, number, number]) => new THREE.Vector2(-position[0] / position[1], -position[2] / position[1]);
    expect(morning.position[0]).toBeGreaterThan(0);
    expect(evening.position[0]).toBeLessThan(0);
    expect(shadow(morning.position).x).toBeLessThan(0);
    expect(shadow(evening.position).x).toBeGreaterThan(0);
    expect(shadow(morning.position).length()).toBeGreaterThan(shadow(noon.position).length() * 3);
    expect(shadow(evening.position).length()).toBeCloseTo(shadow(morning.position).length());
  });

  it('uses the moon for directional light and shadows when the sun is below the horizon', () => {
    const scene = new THREE.Scene();
    const lights = new BattleLighting(scene);
    lights.update(celestialAtTick(cycle * .5, 0), 'clear');
    expect(lights.sun.visible).toBe(false);
    expect(lights.sun.intensity).toBe(0);
    expect(lights.moon.visible).toBe(true);
    expect(lights.moon.intensity).toBeGreaterThan(0);
    expect(lights.moon.castShadow).toBe(true);
    expect(lights.moon.shadow.intensity).toBeGreaterThan(0);
    expect(lights.moon.position.y).toBeGreaterThan(0);
    lights.dispose();
  });

  it('moves moon shadows during the night as well', () => {
    const rising = celestialAtTick(cycle * .3, 0).moon;
    const setting = celestialAtTick(cycle * .7, 0).moon;
    expect(rising.position[0] * setting.position[0]).toBeLessThan(0);
    expect(rising.elevation).toBeGreaterThan(0);
    expect(setting.elevation).toBeGreaterThan(0);
  });

  it.each([.125, .25, .375, .625, .75, .875, 1])('crosses cycle fraction %s without light or color jumps', (fraction) => {
    const scene = new THREE.Scene();
    const lights = new BattleLighting(scene);
    lights.update(celestialAtTick(cycle * fraction - .01, 0), 'clear');
    const before = { color: lights.ambient.color.toArray(), intensity: lights.ambient.intensity, sun: lights.sun.intensity, moon: lights.moon.intensity };
    lights.update(celestialAtTick(cycle * fraction + .01, 0), 'clear');
    lights.ambient.color.toArray().forEach((value, i) => expect(Math.abs(value - before.color[i]!)).toBeLessThan(.001));
    expect(Math.abs(lights.ambient.intensity - before.intensity)).toBeLessThan(.001);
    expect(Math.abs(lights.sun.intensity - before.sun)).toBeLessThan(.001);
    expect(Math.abs(lights.moon.intensity - before.moon)).toBeLessThan(.001);
    lights.dispose();
  });

  it('keeps ground and tall props inside the shadow camera throughout the entire orbit', () => {
    const scene = new THREE.Scene();
    const lights = new BattleLighting(scene);
    for (let i = 0; i < 48; i++) {
      lights.update(celestialAtTick(cycle * i / 48, 0), 'clear');
      scene.updateMatrixWorld(true);
      for (const light of [lights.sun, lights.moon]) {
        if (!light.visible) continue;
        light.shadow.updateMatrices(light);
        for (const x of [0, CONFIG.field.width]) for (const y of [0, CONFIG.field.height]) for (const height of [0, 3.5]) {
          const clip = new THREE.Vector3(...simulationToWorld(x, y, height)).project(light.shadow.camera);
          expect(Math.abs(clip.x)).toBeLessThan(1);
          expect(Math.abs(clip.y)).toBeLessThan(1);
          expect(Math.abs(clip.z)).toBeLessThan(1);
        }
      }
    }
    lights.dispose();
  });

  it('reduces direct light and shadow strength under heavy clouds while keeping ambient fill', () => {
    const scene = new THREE.Scene();
    const lights = new BattleLighting(scene);
    const noon = celestialAtTick(0, 0);
    lights.update(noon, 'clear');
    const clear = { direct: lights.sun.intensity, shadow: lights.sun.shadow.intensity };
    lights.update(noon, 'heavyRain');
    expect(lights.sun.intensity).toBeLessThan(clear.direct);
    expect(lights.sun.shadow.intensity).toBeLessThan(clear.shadow);
    expect(lights.ambient.intensity).toBeGreaterThan(1);
    lights.dispose();
  });

  it('holds daylight before the cycle unlocks and reproduces paused, restored, and wrapped times', () => {
    expect(celestialAtTick(10_000, null)).toEqual(celestialAtTick(0, null));
    expect(celestialAtTick(90, 100)).toEqual(celestialAtTick(0, null));
    const at = celestialAtTick(1234.5, 100);
    expect(celestialAtTick(1234.5, 100)).toEqual(at);
    const nextCycle = celestialAtTick(1234.5 + cycle, 100);
    expect(nextCycle).toEqual(at);
    expect(celestialAtTick(1234.75, 100).sun.position).not.toEqual(at.sun.position);
  });

  it('releases both shadow maps and their scene objects', () => {
    const scene = new THREE.Scene();
    const lights = new BattleLighting(scene);
    const sunDispose = vi.spyOn(lights.sun.shadow, 'dispose');
    const moonDispose = vi.spyOn(lights.moon.shadow, 'dispose');
    lights.dispose();
    expect(sunDispose).toHaveBeenCalledOnce();
    expect(moonDispose).toHaveBeenCalledOnce();
    expect(scene.children).toHaveLength(0);
  });
});
