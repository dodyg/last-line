import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';
import { validateSnapshot } from '../src/persistence';
import { demolitionSites, demolitionTargetExists } from '../src/simulation/sappers';
import { Simulation } from '../src/simulation/simulation';
import { generateTerrain } from '../src/simulation/terrain';

function fixture() {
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
  sim.state.weather = 'clear';
  sim.state.weatherChangeTick = 100_000;
  const tick = (count: number) => Array.from({ length: count }, () => sim.step()).flat();
  return { sim, tick };
}

describe('fortification durability and engineer repair', () => {
  it('blasts sandbags and trenches, destroying them and emitting demolition events', () => {
    const { sim } = fixture();
    const bag = { id: sim.state.nextEntityId++, pos: { x: 300, y: 600 }, health: CONFIG.fortification.sandbagHealth };
    const trench = { id: sim.state.nextEntityId++, pos: { x: 620, y: 600 }, health: CONFIG.fortification.trenchHealth };
    sim.state.sandbags.push(bag); sim.state.trenches.push(trench);
    sim.artilleryStrikeFor(1, bag.pos);
    let impact = sim.step();
    expect(impact.some((event) => event.type === 'structureDemolished' && event.kind === 'sandbag')).toBe(true);
    expect(sim.state.sandbags).toEqual([]);

    sim.artilleryStrikeFor(1, trench.pos); sim.step();
    expect(sim.state.trenches[0]!.health).toBeLessThan(CONFIG.fortification.trenchHealth);
    expect(sim.state.trenches[0]!.health).toBeGreaterThan(0);
    sim.artilleryStrikeFor(1, trench.pos); impact = sim.step();
    expect(sim.state.trenches).toEqual([]);
    expect(impact.some((event) => event.type === 'structureDemolished' && event.kind === 'trench')).toBe(true);
  });

  it('lets enemy vehicles crush fortifications they drive over', () => {
    const { sim, tick } = fixture();
    const bag = { id: sim.state.nextEntityId++, pos: { x: 480, y: 500 }, health: CONFIG.fortification.sandbagHealth };
    sim.state.sandbags.push(bag);
    sim.spawnEnemy('vehicle', { ...bag.pos });
    tick(1);
    expect(sim.state.sandbags[0]!.health).toBeLessThan(CONFIG.fortification.sandbagHealth);
  });

  it('lets sappers target and demolish sandbags and trenches with charges', () => {
    const { sim } = fixture();
    const bag = { id: sim.state.nextEntityId++, pos: { x: 480, y: 600 }, health: CONFIG.fortification.sandbagHealth };
    const trench = { id: sim.state.nextEntityId++, pos: { x: 620, y: 600 }, health: CONFIG.fortification.trenchHealth };
    sim.state.sandbags.push(bag); sim.state.trenches.push(trench);
    const sites = demolitionSites(sim.state);
    expect(sites.some((site) => site.target.kind === 'sandbag' && site.target.id === bag.id)).toBe(true);
    expect(sites.some((site) => site.target.kind === 'trench' && site.target.id === trench.id)).toBe(true);
    expect(demolitionTargetExists(sim.state, { kind: 'sandbag', id: bag.id })).toBe(true);
    sim.state.enemyDemolitionCharges.push({ id: sim.state.nextEntityId++, unitId: 999, target: { kind: 'sandbag', id: bag.id }, pos: { ...bag.pos }, ticksRemaining: 1 });
    const events = sim.step();
    expect(events.some((event) => event.type === 'structureDemolished' && event.kind === 'sandbag')).toBe(true);
    expect(sim.state.sandbags).toEqual([]);
  });

  it('lets engineers repair damaged fortifications with the repair duty', () => {
    const { sim, tick } = fixture();
    const engineer = sim.spawnFriendly('engineer', { x: 492, y: 612 });
    const bag = { id: sim.state.nextEntityId++, pos: { x: 480, y: 600 }, health: 20 };
    const trench = { id: sim.state.nextEntityId++, pos: { x: 620, y: 600 }, health: CONFIG.fortification.trenchHealth };
    sim.state.sandbags.push(bag); sim.state.trenches.push(trench);
    expect(sim.command({ type: 'roleAbility', unitId: engineer.id }).ok).toBe(true);
    tick(2 * CONFIG.tickRate);
    expect(bag.health).toBeCloseTo(40);
    expect(trench.health).toBe(CONFIG.fortification.trenchHealth);
    expect(sim.state.points).toBe(99);
  });

  it('saves fortification health and rejects corrupt values', () => {
    const { sim } = fixture();
    sim.state.sandbags.push({ id: 1, pos: { x: 300, y: 600 }, health: 45 });
    sim.state.trenches.push({ id: 2, pos: { x: 620, y: 600 }, health: 120 });
    const checked = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    if ('error' in checked) throw new Error(checked.error);
    const restored = Simulation.fromSnapshot(checked.snap).snapshot();
    expect(restored.sandbags[0]!.health).toBe(45);
    expect(restored.trenches[0]!.health).toBe(120);
    const badBag = JSON.parse(JSON.stringify(sim.snapshot())); badBag.sandbags[0].health = -1;
    expect(validateSnapshot(badBag)).toMatchObject({ error: 'Corrupt sandbag health.' });
    const badTrench = JSON.parse(JSON.stringify(sim.snapshot())); badTrench.trenches[0].health = 999;
    expect(validateSnapshot(badTrench)).toMatchObject({ error: 'Corrupt trench health.' });
  });
});
