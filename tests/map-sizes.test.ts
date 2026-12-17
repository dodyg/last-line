import { describe, expect, it } from 'vitest';
import { CAMPAIGN_COUNTRIES, CAMPAIGNS, campaignSectorForSeed } from '../src/content/campaigns';
import { battlefieldMetrics, battlefieldMetricsForSize, BATTLEFIELD_PROFILES, BATTLEFIELD_SIZE_IDS, MAX_SQUAD_CAP } from '../src/content/map-sizes';
import * as THREE from 'three';
import { tacticalFoliageMaterial } from '../src/render/app/tactical-foliage';
import { validateSnapshot } from '../src/persistence';
import { Simulation } from '../src/simulation/simulation';
import { generateTerrain } from '../src/simulation/terrain';

describe('per-sector battlefield sizes', () => {
  it('defines the three intended footprints', () => {
    expect(BATTLEFIELD_PROFILES.small).toMatchObject({ width: 960, height: 720, cell: 24, maxSquad: 14 });
    expect(BATTLEFIELD_PROFILES.medium).toMatchObject({ width: 1440, height: 960, cell: 24, maxSquad: 20 });
    expect(BATTLEFIELD_PROFILES.large).toMatchObject({ width: 1920, height: 1440, cell: 24, maxSquad: 28 });
    for (const id of BATTLEFIELD_SIZE_IDS) {
      const m = battlefieldMetricsForSize(id);
      expect(m.lineY).toBe(m.height - 80);
      expect(m.breakthroughY).toBe(m.height - 56);
      expect(m.deploymentZone.yMax).toBe(m.height - 12);
      expect(m.width / m.cell).toBe(Math.floor(m.width / m.cell));
    }
  });

  it('varies sizes across campaign sectors and covers every preset', () => {
    for (const country of CAMPAIGN_COUNTRIES) {
      const sizes = new Set(CAMPAIGNS[country].sectors.map((sector) => sector.size));
      expect(sizes).toEqual(new Set(BATTLEFIELD_SIZE_IDS));
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const sector = campaignSectorForSeed(country, seed);
        const data = generateTerrain(seed, true, 4, country);
        expect(data.battlefieldSize).toBe(sector.size);
        const metrics = battlefieldMetrics(data.terrain);
        expect(metrics.width).toBe(BATTLEFIELD_PROFILES[sector.size].width);
        expect(metrics.height).toBe(BATTLEFIELD_PROFILES[sector.size].height);
      }
    }
  });

  it('places gameplay anchors relative to each footprint and starts the squad in its deployment zone', () => {
    for (const size of BATTLEFIELD_SIZE_IDS) {
      const data = generateTerrain(11, true, 4, undefined, undefined, size);
      const metrics = battlefieldMetrics(data.terrain);
      const sim = new Simulation(11, undefined, data);
      expect(sim.state.battlefieldSize).toBe(size);
      for (const unit of sim.state.units.filter((candidate) => candidate.team === 'friendly')) {
        expect(unit.pos.y).toBeGreaterThanOrEqual(metrics.deploymentZone.yMin);
        expect(unit.pos.y).toBeLessThanOrEqual(metrics.deploymentZone.yMax);
        expect(unit.pos.x).toBeGreaterThan(0);
        expect(unit.pos.x).toBeLessThan(metrics.width);
      }
      for (let tick = 0; tick < 3; tick++) sim.step();

      // The deployment guard and placement preview use the scaled southern zone.
      sim.state.points = 1000;
      const north = sim.validatePlacement('recruit', { x: metrics.width / 2, y: metrics.deploymentZone.yMin - 24 }, 'rifleman');
      expect(north.ok).toBe(false);
      expect(north.reason).toContain('southern zone');
      let acceptedInZone = false;
      for (let y = metrics.deploymentZone.yMin + 6; y < metrics.deploymentZone.yMax && !acceptedInZone; y += 24) {
        for (let x = 24; x < metrics.width - 24; x += 24) {
          if (sim.validatePlacement('recruit', { x, y }, 'rifleman').ok) { acceptedInZone = true; break; }
        }
      }
      expect(acceptedInZone).toBe(true);
    }
  });

  it('saves and restores the chosen size, while older saves stay on the small footprint', () => {
    const large = generateTerrain(7, true, 4, undefined, undefined, 'large');
    const sim = new Simulation(7, undefined, large);
    const saved = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    if ('error' in saved) throw new Error(saved.error);
    expect(saved.snap.battlefieldSize).toBe('large');
    const restored = Simulation.fromSnapshot(saved.snap);
    expect(restored.state.battlefieldSize).toBe('large');
    expect(restored.terrainData()).toEqual(sim.terrainData());

    const legacy = JSON.parse(JSON.stringify(new Simulation(7).snapshot())) as Record<string, unknown>;
    legacy.schemaVersion = 33;
    delete legacy.battlefieldSize;
    const migrated = validateSnapshot(legacy);
    if ('error' in migrated) throw new Error(migrated.error);
    expect(migrated.snap.battlefieldSize).toBe('small');
    expect(Simulation.fromSnapshot(migrated.snap).state.terrain.cols).toBe(40);
  });

  it('scales the squad capacity with the battlefield size', () => {
    for (const size of BATTLEFIELD_SIZE_IDS) {
      const data = generateTerrain(11, true, 4, undefined, undefined, size);
      const metrics = battlefieldMetrics(data.terrain);
      const sim = new Simulation(11, undefined, data);
      sim.state.points = 10000;
      const cap = BATTLEFIELD_PROFILES[size].maxSquad;
      while (sim.rosterSize < cap - 1) sim.spawnFriendly('rifleman', { x: metrics.width / 2, y: metrics.deploymentZone.yMin + 24 });
      expect(sim.rosterSize).toBe(cap - 1);
      let spot: { x: number; y: number } | null = null;
      for (let y = metrics.deploymentZone.yMin + 18; y < metrics.deploymentZone.yMax && !spot; y += 24) {
        for (let x = 24; x < metrics.width - 24; x += 24) {
          if (sim.validatePlacement('recruit', { x, y }, 'rifleman').ok) { spot = { x, y }; break; }
        }
      }
      expect(spot, `${size} deployment spot`).not.toBeNull();
      expect(sim.command({ type: 'recruit', role: 'rifleman', pos: spot! }).ok).toBe(true);
      expect(sim.rosterSize).toBe(cap);
      const blocked = sim.command({ type: 'recruit', role: 'rifleman', pos: spot! });
      expect(blocked.ok).toBe(false);
      expect(blocked.reason).toContain(`(${cap})`);
    }
  });

  it('normalizes survivors and hospital patients when advancing to a smaller sector', () => {
    // France seed 34 runs Large on map 1 and Small on map 2.
    const sim = new Simulation(34, undefined, generateTerrain(34, true, 4, 'france'));
    expect(sim.state.battlefieldSize).toBe('large');
    const friendlies = sim.state.units.filter((unit) => unit.team === 'friendly' && !unit.dead);
    const patient = friendlies[0]!;
    const survivor = friendlies[1]!;
    patient.health = 10; // critical, so the transition keeps this soldier in hospital
    patient.pos = { x: 1400, y: 600 }; patient.prevPos = { ...patient.pos };
    survivor.laneX = 1400;
    const thresholdY = battlefieldMetrics(sim.state.terrain).thresholdY;
    for (const unit of friendlies) {
      unit.pos.y = thresholdY; unit.prevPos = { ...unit.pos };
      unit.path = []; unit.moveGoal = null;
    }
    sim.state.sectorCaptured = true;
    for (let tick = 0; tick < 200 && sim.state.mapNumber === 1; tick++) sim.step();
    expect(sim.state.mapNumber).toBe(2);
    expect(sim.state.battlefieldSize).toBe('small');
    expect(sim.state.terrain.cols).toBe(40);
    expect(sim.state.personnel!.recovering).toContainEqual(expect.objectContaining({ id: patient.id }));
    const metrics = battlefieldMetrics(sim.state.terrain);
    for (const unit of [...sim.state.units, ...sim.state.personnel!.recovering]) {
      expect(unit.laneX).toBeLessThanOrEqual(metrics.width + 100);
      expect(unit.pos.x).toBeLessThan(metrics.width);
      expect(unit.pos.x).toBeGreaterThanOrEqual(0);
      expect(unit.pos.y).toBeLessThan(metrics.height);
      expect(unit.pos.y).toBeGreaterThanOrEqual(0);
    }
    const saved = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    if ('error' in saved) throw new Error(saved.error);
    expect(saved.snap.battlefieldSize).toBe('small');
  });

  it('sizes the tactical foliage fade for the largest squad', () => {
    const points = Array.from({ length: MAX_SQUAD_CAP }, () => new THREE.Vector3());
    const active = { value: 0 };
    const material = tacticalFoliageMaterial(0xffffff, points, active);
    const shader = { uniforms: {} as Record<string, unknown>, vertexShader: '#include <worldpos_vertex>', fragmentShader: '#include <alphatest_fragment>' };
    material.onBeforeCompile(shader as never, {} as never);
    expect(MAX_SQUAD_CAP).toBe(28);
    expect(shader.fragmentShader).toContain(`uniform vec3 tacticalPoints[${MAX_SQUAD_CAP}]`);
    expect(shader.fragmentShader).toContain(`i < ${MAX_SQUAD_CAP}`);
  });

  it('rejects unknown battlefield sizes', () => {
    const save = new Simulation(7).snapshot();
    expect(validateSnapshot({ ...save, battlefieldSize: 'enormous' })).toHaveProperty('error');
  });
});
