import * as THREE from 'three';
import { expect, it } from 'vitest';
import { generateTerrain, isRiverAt } from '../src/simulation/terrain';
import { villageDetails } from '../src/render/app/village-details';

it('keeps settlement dressing deterministic, bounded and away from water', () => {
  const data = generateTerrain(5, true, 4, 'france');
  const build = () => villageDetails(data, (x, y) => [x / 24, 0, y / 24], new THREE.Vector2());
  const first = build(), second = build();
  expect(first.userData.sites).toEqual(second.userData.sites);
  expect(first.userData.sites.length).toBeGreaterThan(0);
  expect(first.userData.sites.length).toBeLessThanOrEqual(24);
  for (const site of first.userData.sites) expect(isRiverAt(data.zones, data.seed, site.x, site.y)).toBe(false);
  for (const mesh of [first, second]) {
    const pos = mesh.geometry.getAttribute('position');
    expect(mesh.geometry.getAttribute('flutter').count).toBe(pos.count);
    expect(pos.count).toBeLessThan(10000);
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  }
});
