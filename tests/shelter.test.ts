import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';
import { validateSnapshot } from '../src/persistence';
import { Simulation } from '../src/simulation/simulation';
import { generateTerrain } from '../src/simulation/terrain';
import type { WeatherKind } from '../src/simulation/types';

function fixture(weather: WeatherKind = 'clear', withEngineer = true) {
  const data = generateTerrain(2026, false, 2);
  data.terrain.blocked.fill(0);
  data.terrain.baseBlocked = new Uint8Array(data.terrain.blocked.length);
  data.terrain.elevation?.heights.fill(0);
  data.kinds.fill(0);
  data.zones = { river: null, bridges: [], rapids: [], mud: [] };
  const sim = new Simulation(2026, undefined, data, false);
  sim.state.units = [];
  sim.state.points = 100;
  sim.state.scheduler.phase = 'prep';
  sim.state.scheduler.prepTicksLeft = 100_000;
  sim.state.weather = weather;
  sim.state.weatherChangeTick = 100_000;
  if (withEngineer) sim.spawnFriendly('engineer', { x: 400, y: 600 });
  const tick = (count: number) => Array.from({ length: count }, () => sim.step()).flat();
  return { sim, tick };
}

describe('weather shelters', () => {
  it('builds a shelter and allows it to be combined with sandbags or a trench', () => {
    const withSandbag = fixture();
    const pos = { x: 480, y: 600 };
    withSandbag.sim.state.sandbags.push({ id: withSandbag.sim.state.nextEntityId++, pos: { ...pos } });
    expect(withSandbag.sim.validatePlacement('shelter', pos).ok).toBe(true);
    expect(withSandbag.sim.command({ type: 'shelter', pos }).ok).toBe(true);
    expect(withSandbag.sim.state.points).toBe(100 - CONFIG.costs.shelter);
    expect(withSandbag.sim.state.constructionSites[0]!.kind).toBe('shelter');

    const withTrench = fixture();
    withTrench.sim.state.trenches.push({ id: withTrench.sim.state.nextEntityId++, pos: { ...pos } });
    expect(withTrench.sim.validatePlacement('shelter', pos).ok).toBe(true);
    expect(withTrench.sim.command({ type: 'shelter', pos }).ok).toBe(true);
    expect(withTrench.sim.state.constructionSites[0]!.kind).toBe('shelter');
  });

  it('completes shelter construction and rejects overlapping shelters', () => {
    const { sim, tick } = fixture();
    const pos = { x: 480, y: 600 };
    expect(sim.command({ type: 'shelter', pos }).ok).toBe(true);
    tick(CONFIG.construction.shelterSeconds * CONFIG.tickRate + 5);
    expect(sim.state.constructionSites).toEqual([]);
    expect(sim.state.shelters).toEqual([{ id: expect.any(Number), pos }]);
    expect(sim.command({ type: 'shelter', pos }).ok).toBe(false);
    expect(sim.validatePlacement('shelter', pos)).toMatchObject({ ok: false, reason: 'Too close to another shelter.' });
  });

  it('rejects overlapping shelters and blocked terrain under their footprint', () => {
    const spacing = fixture();
    const engineer = spacing.sim.state.units[0]!;
    engineer.pos = { x: 520, y: 600 };
    spacing.sim.state.shelters.push({ id: spacing.sim.state.nextEntityId++, pos: { x: 480, y: 600 } });
    expect(spacing.sim.validatePlacement('shelter', { x: 555, y: 600 }))
      .toMatchObject({ ok: false, reason: 'Too close to another shelter.' });
    expect(spacing.sim.validatePlacement('shelter', { x: 590, y: 600 }).ok).toBe(true);

    const concurrent = fixture();
    concurrent.sim.state.units[0]!.pos = { x: 520, y: 600 };
    concurrent.sim.state.constructionSites.push({
      id: concurrent.sim.state.nextEntityId++, kind: 'shelter', pos: { x: 480, y: 600 },
      builderId: 999, totalTicks: 100, ticksRemaining: 50,
    });
    expect(concurrent.sim.validatePlacement('shelter', { x: 555, y: 600 }))
      .toMatchObject({ ok: false, reason: 'Too close to another construction site.' });

    const blocked = fixture();
    const pos = { x: 480, y: 600 };
    const cell = blocked.sim.state.terrain.cell;
    const col = Math.floor((pos.x + CONFIG.shelter.halfLength - 4) / cell);
    const row = Math.floor((pos.y + CONFIG.shelter.halfDepth - 4) / cell);
    blocked.sim.state.terrain.blocked[row * blocked.sim.state.terrain.cols + col] = 1;
    expect(blocked.sim.validatePlacement('shelter', pos))
      .toMatchObject({ ok: false, reason: 'Build shelters on open ground.' });
  });

  it('rejects mines inside a completed or in-progress shelter', () => {
    const { sim } = fixture();
    const pos = { x: 480, y: 560 };
    sim.state.shelters.push({ id: sim.state.nextEntityId++, pos: { ...pos } });
    expect(sim.validatePlacement('mine', pos, undefined, 'ap'))
      .toMatchObject({ ok: false, reason: 'Too close to a shelter.' });
    sim.state.shelters = [];
    sim.state.constructionSites.push({
      id: sim.state.nextEntityId++, kind: 'shelter', pos: { ...pos },
      builderId: 999, totalTicks: 100, ticksRemaining: 50,
    });
    expect(sim.validatePlacement('mine', pos, undefined, 'ap'))
      .toMatchObject({ ok: false, reason: 'Too close to a shelter.' });
  });

  it('protects infantry from weather exposure without changing fire cover', () => {
    const { sim, tick } = fixture('heavySnow', false);
    const sheltered = sim.spawnFriendly('rifleman', { x: 500, y: 612 });
    const exposed = sim.spawnFriendly('rifleman', { x: 700, y: 612 });
    sim.state.sandbags.push({ id: sim.state.nextEntityId++, pos: { ...sheltered.pos } });
    sim.state.shelters.push({ id: sim.state.nextEntityId++, pos: { ...sheltered.pos } });
    tick(CONFIG.tickRate * 70);
    expect(sheltered.weatherExposure).toBeUndefined();
    expect(exposed.weatherExposure).toBeGreaterThan(CONFIG.weatherExposure.threshold);
    expect(sim.state.sandbags).toHaveLength(1);
    expect(sim.state.shelters).toHaveLength(1);

    const bagOnly = fixture('heavySnow', false);
    const unsheltered = bagOnly.sim.spawnFriendly('rifleman', { x: 500, y: 612 });
    bagOnly.sim.state.sandbags.push({ id: bagOnly.sim.state.nextEntityId++, pos: { ...unsheltered.pos } });
    bagOnly.tick(CONFIG.tickRate * 70);
    expect(unsheltered.weatherExposure).toBeGreaterThan(CONFIG.weatherExposure.threshold);
  });

  it('saves and validates shelters and migrates older saves without them', () => {
    const { sim } = fixture();
    sim.state.shelters.push({ id: sim.state.nextEntityId++, pos: { x: 480, y: 600 } });
    const checked = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    if ('error' in checked) throw new Error(checked.error);
    expect(checked.snap.schemaVersion).toBe(38);
    expect(checked.snap.shelters).toEqual(sim.state.shelters);
    const restored = Simulation.fromSnapshot(checked.snap);
    expect(restored.state.shelters).toEqual(sim.state.shelters);

    const legacy = JSON.parse(JSON.stringify(sim.snapshot()));
    legacy.schemaVersion = 34;
    delete legacy.shelters;
    const migrated = validateSnapshot(legacy);
    if ('error' in migrated) throw new Error(migrated.error);
    expect(migrated.snap.shelters).toEqual([]);

    const badBounds = JSON.parse(JSON.stringify(sim.snapshot()));
    badBounds.shelters[0].pos.x = -1;
    expect(validateSnapshot(badBounds)).toMatchObject({ error: 'Shelter out of bounds.' });
    const badList = JSON.parse(JSON.stringify(sim.snapshot()));
    badList.shelters = 'no';
    expect(validateSnapshot(badList)).toMatchObject({ error: 'Corrupt shelter list.' });
  });
});
