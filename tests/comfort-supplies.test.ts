import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';
import { validateSnapshot } from '../src/persistence';
import { COMFORT_LABELS, applyComfort, comfortItemFor } from '../src/simulation/comfort';
import { Simulation } from '../src/simulation/simulation';
import { generateTerrain } from '../src/simulation/terrain';
import { COMFORT_ITEMS, type Unit } from '../src/simulation/types';

function fixture() {
  const data = generateTerrain(2026, false, 2);
  data.terrain.blocked.fill(0);
  data.terrain.baseBlocked = new Uint8Array(data.terrain.blocked.length);
  data.terrain.elevation?.heights.fill(0);
  data.kinds.fill(0);
  data.zones = { river: null, bridges: [], rapids: [], mud: [] };
  const sim = new Simulation(2026, undefined, data, false);
  sim.state.units = [];
  sim.state.scheduler.phase = 'prep';
  sim.state.scheduler.prepTicksLeft = 100_000;
  sim.state.weather = 'clear';
  sim.state.weatherChangeTick = 100_000;
  const soldier = sim.spawnFriendly('rifleman', { x: 588, y: 612 });
  const officer = sim.spawnFriendly('supply_officer', { x: 560, y: 612 });
  const tick = (count: number) => Array.from({ length: count }, () => sim.step()).flat();
  return { sim, soldier, officer, tick };
}

describe('comfort supplies from the Supply Officer', () => {
  it('lets a rookie ask automatically during a lull and raises morale and stamina on delivery', () => {
    const { sim, soldier, officer, tick } = fixture();
    soldier.xp = 0; soldier.morale = 60; soldier.stamina = 0.4;
    const item = comfortItemFor(soldier, sim.state.wavesCompleted ?? 0);
    expect(COMFORT_ITEMS).toContain(item);
    const first = sim.step();
    expect(first).toContainEqual({ type: 'comfortRequested', unitId: soldier.id, item });
    expect(soldier.comfortItem).toBe(item);
    expect(sim.state.comfortSupplyQueue).toEqual([soldier.id]);
    expect(officer.supplyTargetId).toBe(soldier.id);
    expect(COMFORT_LABELS[item]).toBe(item);

    const events = tick(4);
    const delivery = events.find((event) => event.type === 'comfortSupplied');
    expect(delivery).toMatchObject({ type: 'comfortSupplied', officerId: officer.id, targetId: soldier.id, item });
    expect(delivery?.type === 'comfortSupplied' && delivery.morale).toBeCloseTo(CONFIG.comfortSupplies.items[item].morale);
    expect(delivery?.type === 'comfortSupplied' && delivery.stamina).toBeGreaterThan(0);
    expect(soldier.comfortItem).toBeUndefined();
    expect(sim.state.comfortSupplyQueue).toEqual([]);
    expect(officer.supplyTargetId).toBeUndefined();
    expect(soldier.comfortReadyAt).toBeGreaterThan(sim.state.ticks);
  });

  it('rotates through cigarettes, coffee, poncho, food and chocolate and applies both gains', () => {
    const { soldier } = fixture();
    const items = Array.from({ length: COMFORT_ITEMS.length }, (_, wave) => comfortItemFor(soldier, wave));
    expect(new Set(items)).toEqual(new Set(COMFORT_ITEMS));
    for (const item of COMFORT_ITEMS) {
      soldier.morale = 50; soldier.stamina = 0.5;
      const before = { morale: soldier.morale, stamina: soldier.stamina };
      const gained = applyComfort(soldier, item);
      expect(gained.morale).toBeCloseTo(CONFIG.comfortSupplies.items[item].morale);
      expect(gained.stamina).toBeCloseTo(CONFIG.comfortSupplies.items[item].stamina);
      expect(soldier.morale).toBeCloseTo(before.morale + gained.morale);
      expect(soldier.stamina).toBeCloseTo(before.stamina + gained.stamina);
    }
  });

  it('does not ask while fighting, when resupply is manual, with full morale and stamina, or without an officer', () => {
    const { sim, soldier, officer, tick } = fixture();
    soldier.morale = 60; soldier.stamina = 0.4;
    sim.spawnEnemy('rifle', { x: 588, y: 520 });
    const enemy = sim.state.units.at(-1)!;
    enemy.health = 10_000; enemy.pinned = true; enemy.reloadTimer = 100_000;
    expect(sim.step().some((event) => event.type === 'comfortRequested')).toBe(false);

    sim.state.units = [soldier, officer];
    sim.state.scheduler.phase = 'prep'; sim.orders.autonomy.resupply = 'manual';
    expect(sim.step().some((event) => event.type === 'comfortRequested')).toBe(false);

    sim.orders.autonomy.resupply = 'veterans';
    officer.morale = 20; officer.stamina = 0.2;
    sim.state.units = [officer];
    expect(tick(2).some((event) => event.type === 'comfortRequested')).toBe(false);
    expect(sim.state.comfortSupplyQueue).toEqual([]);

    const healthy = fixture();
    healthy.soldier.morale = 100; healthy.soldier.stamina = 1;
    expect(healthy.tick(2).some((event) => event.type === 'comfortRequested')).toBe(false);
  });

  it('delivers ammunition and the requested comfort item on the same visit', () => {
    const { sim, soldier, officer, tick } = fixture();
    soldier.xp = CONFIG.automaticSupport.unlockXp; soldier.morale = 60; soldier.stamina = 0.4; soldier.grenades = 0;
    const step = sim.step();
    expect(step.find((event) => event.type === 'automaticSupportRequested')).toBeDefined();
    expect(step.find((event) => event.type === 'comfortRequested')).toBeDefined();
    expect(sim.state.grenadeSupplyQueue).toEqual([soldier.id]);
    expect(sim.state.comfortSupplyQueue).toEqual([soldier.id]);
    expect(officer.supplyTargetId).toBe(soldier.id);
    const events = tick(5);
    expect(events.some((event) => event.type === 'grenadesResupplied')).toBe(true);
    expect(events.some((event) => event.type === 'comfortSupplied')).toBe(true);
    expect(soldier.grenades).toBeGreaterThan(0);
    expect(soldier.comfortItem).toBeUndefined();
    expect(sim.state.grenadeSupplyQueue).toEqual([]);
    expect(sim.state.comfortSupplyQueue).toEqual([]);
  });

  it('cancels the errand when the officer is given a replacement order, then retries after ten seconds', () => {
    const { sim, soldier, officer, tick } = fixture();
    soldier.morale = 60; soldier.stamina = 0.4;
    sim.step();
    expect(soldier.comfortItem).toBeDefined();
    expect(sim.command({ type: 'move', unitId: officer.id, pos: { x: 560, y: 540 } }).ok).toBe(true);
    expect(soldier.comfortItem).toBeUndefined();
    expect(sim.state.comfortSupplyQueue).toEqual([]);
    expect(officer.supplyTargetId).toBeUndefined();
    const wait = CONFIG.automaticSupport.retrySeconds * CONFIG.tickRate;
    expect(soldier.comfortReadyAt).toBe(sim.state.ticks + wait);
    expect(tick(wait - 1).some((event) => event.type === 'comfortRequested')).toBe(false);
    soldier.morale = 60; soldier.stamina = 0.4;
    expect(sim.step().some((event) => event.type === 'comfortRequested')).toBe(true);
  });

  it('finishes a replacement move before dispatching the next waiting request', () => {
    const { sim, soldier, officer } = fixture();
    const second = sim.spawnFriendly('rifleman', { x: 300, y: 612 });
    soldier.morale = second.morale = 50;
    sim.step();
    expect(sim.state.comfortSupplyQueue).toEqual([soldier.id, second.id]);
    const pos = { x: 560, y: 540 };
    expect(sim.command({ type: 'move', unitId: officer.id, pos }).ok).toBe(true);
    const goal = { ...officer.moveGoal! };
    sim.step();
    expect(officer.supplyTargetId).toBeUndefined();
    expect(officer.moveGoal).toEqual(goal);
    for (let i = 0; i < 300 && officer.supplyTargetId === undefined; i++) sim.step();
    expect(officer.supplyTargetId).toBe(second.id);
    expect(Math.hypot(officer.pos.x - goal.x, officer.pos.y - goal.y)).toBeLessThan(5);
  });

  it.each([true, false])('suspends comfort in Manual and resumes later (already assigned: %s)', (assigned) => {
    const { sim, soldier, officer, tick } = fixture();
    soldier.morale = 50;
    officer.pinned = !assigned;
    if (!assigned) officer.suppression = CONFIG.suppression.max;
    sim.step();
    expect(sim.state.comfortSupplyQueue).toEqual([soldier.id]);
    expect(officer.supplyTargetId).toBe(assigned ? soldier.id : undefined);
    sim.orders.autonomy.resupply = 'manual';
    officer.pinned = false;
    officer.suppression = 0;
    expect(tick(5).some(e => e.type === 'comfortSupplied')).toBe(false);
    expect(officer.supplyTargetId).toBeUndefined();
    expect(sim.state.comfortSupplyQueue).toEqual([soldier.id]);
    sim.orders.autonomy.resupply = 'veterans';
    expect(tick(5).filter(e => e.type === 'comfortSupplied')).toHaveLength(1);
  });

  it('honors a manual ammunition order while a comfort request is suspended', () => {
    const { sim, soldier, tick } = fixture();
    soldier.morale = 50;
    sim.step();
    sim.orders.autonomy.resupply = 'manual';
    soldier.grenades = 0;
    expect(sim.command({ type: 'callGrenadeSupplies', unitId: soldier.id }).ok).toBe(true);
    const events = tick(5);
    expect(events.some(e => e.type === 'grenadesResupplied')).toBe(true);
    expect(events.some(e => e.type === 'comfortSupplied')).toBe(false);
    expect(sim.state.comfortSupplyQueue).toEqual([soldier.id]);
    expect(soldier.comfortItem).toBeDefined();
  });

  it('delivers only comfort to a rookie without an ammunition request under Veterans', () => {
    const { sim, soldier, tick } = fixture();
    soldier.morale = 50;
    soldier.grenades = 0;
    expect(soldier.xp).toBe(0);
    expect(sim.orders.autonomy.resupply).toBe('veterans');
    const events = tick(5);
    expect(events.some(e => e.type === 'comfortSupplied')).toBe(true);
    expect(events.some(e => e.type === 'grenadesResupplied')).toBe(false);
    expect(soldier.grenades).toBe(0);
  });

  it('waits for the cooldown before asking again', () => {
    const { sim, soldier, tick } = fixture();
    soldier.morale = 50; soldier.stamina = 0.3;
    sim.step(); tick(4);
    expect(soldier.comfortItem).toBeUndefined();
    const events = tick(20);
    expect(events.some((event) => event.type === 'comfortRequested')).toBe(false);
    const remaining = Math.max(0, (soldier.comfortReadyAt ?? 0) - sim.state.ticks);
    let asked = false;
    for (let i = 0; i < remaining; i++) {
      soldier.morale = 50; soldier.stamina = 0.3;
      if (sim.step().some((event) => event.type === 'comfortRequested')) { asked = i === remaining - 1; break; }
    }
    expect(asked).toBe(true);
  });

  it('saves pending requests, cooldowns and queues for Continue and migrates older saves', () => {
    const { sim, soldier, officer } = fixture();
    soldier.morale = 60; soldier.stamina = 0.4;
    officer.pinned = true; officer.suppression = CONFIG.suppression.max;
    sim.step();
    const checked = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    if ('error' in checked) throw new Error(checked.error);
    expect(checked.snap.schemaVersion).toBe(32);
    expect(checked.snap.comfortSupplyQueue).toEqual([soldier.id]);
    expect(checked.snap.units.find((unit) => unit.id === soldier.id)?.comfortItem).toBe(soldier.comfortItem);
    const restored = Simulation.fromSnapshot(checked.snap);
    expect(restored.snapshot()).toEqual(sim.snapshot());

    const old = JSON.parse(JSON.stringify(sim.snapshot()));
    old.schemaVersion = 30; delete old.comfortSupplyQueue;
    for (const unit of old.units as Unit[]) delete unit.comfortItem, unit.comfortReadyAt;
    const migrated = validateSnapshot(old);
    if ('error' in migrated) throw new Error(migrated.error);
    expect(migrated.snap.schemaVersion).toBe(32);
    expect(migrated.snap.comfortSupplyQueue).toEqual([]);
  });

  it('rejects corrupt comfort requests, cooldowns and queues', () => {
    const { sim, soldier, officer } = fixture();
    soldier.morale = 60; soldier.stamina = 0.4; officer.pinned = true;
    sim.step();
    const base = () => JSON.parse(JSON.stringify(sim.snapshot()));
    const badItem = base(); badItem.units[0].comfortItem = 'beer';
    expect(validateSnapshot(badItem)).toMatchObject({ error: 'Corrupt comfort supply request.' });
    const badRole = base(); badRole.units[0].role = 'supply_officer';
    expect(validateSnapshot(badRole)).toMatchObject({ error: 'Corrupt comfort supply request.' });
    const badTimer = base(); badTimer.units[0].comfortReadyAt = -1;
    expect(validateSnapshot(badTimer)).toMatchObject({ error: 'Corrupt comfort supply timer.' });
    const badQueue = base(); badQueue.comfortSupplyQueue = [0];
    expect(validateSnapshot(badQueue)).toMatchObject({ error: 'Corrupt comfort supply queue.' });
  });
});
