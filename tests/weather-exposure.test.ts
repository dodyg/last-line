import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';
import { validateSnapshot } from '../src/persistence';
import { Simulation } from '../src/simulation/simulation';
import { generateTerrain } from '../src/simulation/terrain';
import type { WeatherKind } from '../src/simulation/types';

function fixture(weather: WeatherKind = 'clear', withOfficer = true) {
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
  const soldier = sim.spawnFriendly('rifleman', { x: 588, y: 612 });
  const officer = withOfficer ? sim.spawnFriendly('supply_officer', { x: 560, y: 612 }) : undefined;
  const tick = (count: number) => Array.from({ length: count }, () => sim.step()).flat();
  return { sim, soldier, officer, tick };
}

describe('weather exposure and poncho shelters', () => {
  it('queues a storm poncho immediately during an ordinary comfort cooldown', () => {
    const { sim, soldier, tick } = fixture();
    soldier.comfortItem = 'coffee';
    sim.state.comfortSupplyQueue = [soldier.id];
    expect(tick(2)).toContainEqual(expect.objectContaining({ type: 'comfortSupplied', item: 'coffee' }));
    expect(soldier.comfortReadyAt).toBeGreaterThan(sim.state.ticks);
    sim.state.weather = 'rain';
    sim.state.scheduler.phase = 'active';
    sim.spawnEnemy('rifle', { x: 588, y: 200 });
    expect(sim.step()).toContainEqual({ type: 'comfortRequested', unitId: soldier.id, item: 'poncho' });
    expect(sim.state.comfortSupplyQueue).toEqual([soldier.id]);
    expect(soldier.poncho).toBeUndefined();
  });

  it.each(['lightRain', 'rain', 'heavyRain', 'lightSnow', 'snow', 'heavySnow'] as const)(
    'asks for a poncho during a lull in %s even when morale and stamina are full', (weather) => {
      const { sim, soldier, tick } = fixture(weather);
      expect(soldier.morale).toBeGreaterThanOrEqual(CONFIG.comfortSupplies.moraleThreshold);
      expect(soldier.stamina ?? 1).toBe(1);
      const first = sim.step();
      expect(first).toContainEqual({ type: 'comfortRequested', unitId: soldier.id, item: 'poncho' });
      expect(soldier.comfortItem).toBe('poncho');
      const events = tick(4);
      expect(events).toContainEqual(expect.objectContaining({ type: 'comfortSupplied', targetId: soldier.id, item: 'poncho' }));
      expect(soldier.poncho).toBe(true);
      expect(soldier.comfortItem).toBeUndefined();
      expect(tick(3).some((event) => event.type === 'comfortRequested')).toBe(false);
    });

  it.each(['rain', 'heavySnow'] as const)(
    'queues a poncho request during active combat in %s and delivers it once a lull returns', (weather) => {
      const { sim, soldier, officer, tick } = fixture(weather);
      sim.state.scheduler.phase = 'active';
      sim.spawnEnemy('rifle', { x: 588, y: 520 });
      const enemy = sim.state.units.at(-1)!;
      enemy.pinned = true; enemy.suppression = CONFIG.suppression.max; enemy.reloadTimer = 100_000;
      expect(soldier.morale).toBeGreaterThanOrEqual(CONFIG.comfortSupplies.moraleThreshold);
      expect(soldier.stamina ?? 1).toBe(1);

      const events = sim.step();
      expect(events).toContainEqual({ type: 'comfortRequested', unitId: soldier.id, item: 'poncho' });
      expect(soldier.comfortItem).toBe('poncho');
      expect(sim.state.comfortSupplyQueue).toEqual([soldier.id]);
      expect(officer?.supplyTargetId).toBeUndefined();
      expect(tick(3).some((event) => event.type === 'comfortSupplied')).toBe(false);
      expect(soldier.poncho).toBeUndefined();

      enemy.health = 0; enemy.dead = true;
      sim.state.scheduler.phase = 'prep'; sim.state.scheduler.prepTicksLeft = 100_000;
      const lullEvents = tick(8);
      expect(lullEvents).toContainEqual(expect.objectContaining({ type: 'comfortSupplied', targetId: soldier.id, item: 'poncho' }));
      expect(soldier.poncho).toBe(true);
    },
  );

  it('keeps other comforts lull-only and Manual resupply suppresses storm poncho requests', () => {
    const fighting = fixture('rain');
    fighting.soldier.poncho = true; fighting.soldier.morale = 60; fighting.soldier.stamina = 0.4;
    fighting.sim.state.scheduler.phase = 'active';
    fighting.sim.spawnEnemy('rifle', { x: 588, y: 520 });
    const enemy = fighting.sim.state.units.at(-1)!;
    enemy.pinned = true; enemy.reloadTimer = 100_000;
    expect(fighting.tick(2).some((event) => event.type === 'comfortRequested')).toBe(false);
    expect(fighting.sim.state.comfortSupplyQueue).toEqual([]);

    const manual = fixture('heavySnow');
    manual.sim.state.scheduler.phase = 'active';
    manual.sim.spawnEnemy('rifle', { x: 588, y: 520 });
    const enemy2 = manual.sim.state.units.at(-1)!;
    enemy2.pinned = true; enemy2.reloadTimer = 100_000;
    manual.sim.orders.autonomy.resupply = 'manual';
    expect(manual.tick(2).some((event) => event.type === 'comfortRequested')).toBe(false);
    expect(manual.sim.state.comfortSupplyQueue).toEqual([]);
  });

  it('does not ask for a poncho in clear weather or when already wearing one', () => {
    const clear = fixture('clear');
    expect(clear.tick(3).some((event) => event.type === 'comfortRequested')).toBe(false);
    expect(clear.soldier.comfortItem).toBeUndefined();
    const rainy = fixture('rain');
    rainy.soldier.poncho = true;
    expect(rainy.tick(3).some((event) => event.type === 'comfortRequested')).toBe(false);
    expect(rainy.soldier.weatherExposure).toBeUndefined();
  });

  it('accumulates exposure in bad weather and drains morale and stamina unless sheltered', () => {
    const { sim, soldier, tick } = fixture('heavySnow', false);
    const sheltered = sim.spawnFriendly('rifleman', { x: 500, y: 612 });
    sheltered.poncho = true;
    soldier.morale = 80; soldier.stamina = 0.6;
    sheltered.morale = 80; sheltered.stamina = 0.6;
    tick(CONFIG.tickRate * 70);
    expect(soldier.weatherExposure).toBeGreaterThan(CONFIG.weatherExposure.threshold);
    expect(sheltered.weatherExposure).toBeUndefined();
    expect(soldier.morale).toBeLessThan(sheltered.morale);
    expect(soldier.stamina).toBeLessThan(sheltered.stamina);
  });

  it('recovers exposure once a soldier reaches a trench or dries off in clear weather', () => {
    const rainy = fixture('heavyRain', false);
    const unit = rainy.soldier;
    rainy.sim.state.trenches.push({ id: rainy.sim.state.nextEntityId++, pos: { ...unit.pos } });
    unit.morale = 80; unit.stamina = 0.8;
    rainy.tick(CONFIG.tickRate * 30);
    expect(unit.weatherExposure).toBeUndefined();

    const exposed = fixture('heavyRain', false);
    exposed.tick(CONFIG.tickRate * 100);
    expect(exposed.soldier.weatherExposure).toBeGreaterThan(CONFIG.weatherExposure.threshold);
    exposed.sim.state.weather = 'clear';
    exposed.tick(CONFIG.tickRate * 20);
    expect(exposed.soldier.weatherExposure).toBeUndefined();
  });

  it('saves poncho and exposure state and rejects corrupt values', () => {
    const { sim, soldier } = fixture('rain', false);
    soldier.poncho = true; soldier.weatherExposure = 42;
    const checked = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    if ('error' in checked) throw new Error(checked.error);
    const restored = Simulation.fromSnapshot(checked.snap).state.units[0]!;
    expect(restored.poncho).toBe(true); expect(restored.weatherExposure).toBe(42);
    const badPoncho = JSON.parse(JSON.stringify(sim.snapshot())); badPoncho.units[0].poncho = 'yes';
    expect(validateSnapshot(badPoncho)).toMatchObject({ error: 'Corrupt poncho state.' });
    const badExposure = JSON.parse(JSON.stringify(sim.snapshot())); badExposure.units[0].weatherExposure = 101;
    expect(validateSnapshot(badExposure)).toMatchObject({ error: 'Corrupt weather exposure.' });
  });
});
