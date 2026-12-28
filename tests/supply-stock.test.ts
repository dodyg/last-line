import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';
import { validateSnapshot } from '../src/persistence';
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
  const soldier = sim.spawnFriendly('rifleman', { x: 588, y: 612 });
  const officer = sim.spawnFriendly('supply_officer', { x: 560, y: 612 });
  const tick = (count: number) => Array.from({ length: count }, () => sim.step()).flat();
  return { sim, soldier, officer, tick };
}

describe('finite Supply Officer field stock', () => {
  it('starts with crates and spends one per ammunition refill', () => {
    const { sim, soldier, officer, tick } = fixture();
    expect(officer.supplyStock).toBe(CONFIG.supplyStock.starting);
    soldier.grenades = 0;
    expect(sim.command({ type: 'callGrenadeSupplies', unitId: soldier.id }).ok).toBe(true);
    tick(5);
    expect(soldier.grenades).toBe(4);
    expect(officer.supplyStock).toBe(CONFIG.supplyStock.starting - 1);
  });

  it('spends two crates when ammunition and comfort are handed over together', () => {
    const { sim, soldier, officer, tick } = fixture();
    soldier.grenades = 0; soldier.morale = 50;
    expect(sim.command({ type: 'callGrenadeSupplies', unitId: soldier.id }).ok).toBe(true);
    const events = tick(6);
    expect(events.some((event) => event.type === 'grenadesResupplied')).toBe(true);
    expect(events.some((event) => event.type === 'comfortSupplied')).toBe(true);
    expect(officer.supplyStock).toBe(CONFIG.supplyStock.starting - 2);
  });

  it('refuses new calls when empty and replenishes on wave clear and radioed rations', () => {
    const { sim, soldier, officer, tick } = fixture();
    officer.supplyStock = 0;
    soldier.morale = 50; soldier.grenades = 0;
    expect(sim.command({ type: 'callGrenadeSupplies', unitId: soldier.id }).ok).toBe(false);
    expect(tick(3).some((event) => event.type === 'comfortRequested')).toBe(false);
    expect(sim.state.comfortSupplyQueue).toEqual([]);

    sim.state.scheduler.phase = 'active';
    sim.state.scheduler.waveIndex = 0;
    sim.state.scheduler.rewardGranted = false;
    tick(1);
    expect(officer.supplyStock).toBe(Math.min(CONFIG.supplyStock.max, CONFIG.supplyStock.waveClearCrates));

    const radio = sim.spawnFriendly('radio_engineer', { x: 560, y: 612 });
    sim.state.foodSupplyCooldown = 0;
    const before = officer.supplyStock!;
    expect(sim.command({ type: 'foodSupplies' }).ok).toBe(true);
    expect(officer.supplyStock).toBe(Math.min(CONFIG.supplyStock.max, before + CONFIG.supplyStock.rationCrates));
    expect(radio.health).toBeGreaterThan(0);
  });

  it('draws forward supply from the same crate stock', () => {
    const { sim, officer } = fixture();
    officer.supplyStock = 1;
    expect(sim.command({ type: 'roleAbility', unitId: officer.id }).ok).toBe(true);
    expect(officer.supplyStock).toBe(0);
    expect(sim.command({ type: 'roleAbility', unitId: officer.id }).ok).toBe(true);
    expect(sim.command({ type: 'roleAbility', unitId: officer.id })).toMatchObject({ ok: false, reason: 'The Supply Officer has no crates left.' });
  });

  it('saves and validates officer stock', () => {
    const { sim, officer } = fixture();
    officer.supplyStock = 3;
    const checked = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    if ('error' in checked) throw new Error(checked.error);
    expect(Simulation.fromSnapshot(checked.snap).state.units.find((unit) => unit.id === officer.id)?.supplyStock).toBe(3);
    const bad = JSON.parse(JSON.stringify(sim.snapshot())); bad.units.find((unit: { id: number }) => unit.id === officer.id).supplyStock = CONFIG.supplyStock.max + 1;
    expect(validateSnapshot(bad)).toMatchObject({ error: 'Corrupt supply stock.' });
  });
});
