import * as THREE from 'three';
import { expect, it } from 'vitest';
import { generateTerrain } from '../src/simulation/terrain';
import { AmbientLife, WeatherBlend } from '../src/render/app/ambient-life';
import { celestialAtTick } from '../src/render/app/lighting';
import { simulationToWorld } from '../src/render/app/coordinates';

it('blends precipitation, fog and flow without advancing when paused', () => {
  const weather = new WeatherBlend();
  weather.update('clear', 0, 0, true);
  weather.update('heavyRain', .5, .5, true);
  expect(weather.rainIntensity).toBeGreaterThan(0);
  expect(weather.rainIntensity).toBeLessThan(1);
  expect(weather.riverFlowMult).toBeGreaterThan(1);
  const paused = { ...weather };
  weather.update('heavyRain', 0, .5, true);
  expect({ ...weather }).toEqual(paused);
  weather.update('heavyFog', 0, 1, false);
  expect(weather.rainIntensity).toBe(0);
  expect(weather.fogIntensity).toBe(1);
  expect(weather.drift).toBe(paused.drift);
});

it('batches deterministic seasonal sprites and retires only the damaged chimney', () => {
  const data = generateTerrain(5, true, 4, 'france');
  const house = new THREE.Group();
  house.userData.chimney = new THREE.Vector3(1, 2, 3);
  house.position.x = 5;
  const build = () => new AmbientLife(data, new Map([[1, house], [2, house]]), simulationToWorld);
  data.season = 'autumn';
  const a = build(), b = build();
  const anchors = a.mesh.geometry.getAttribute('anchor');
  expect(anchors.array).toEqual(b.mesh.geometry.getAttribute('anchor').array);
  expect(anchors.getX(0)).toBe(6);
  expect(anchors.count).toBeLessThanOrEqual(196);
  a.stopChimney(1);
  const sprites = a.mesh.geometry.getAttribute('sprite');
  expect(sprites.getX(5)).toBe(-1);
  expect(sprites.getX(6)).toBe(0);
  a.update(1, new WeatherBlend(), celestialAtTick(0, 0), 0);
  expect(a.mesh.visible).toBe(false);
  data.season = 'winter';
  const winter = build();
  expect(winter.mesh.geometry.instanceCount).toBeLessThan(anchors.count);
  for (const { mesh } of [a, b, winter]) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});
