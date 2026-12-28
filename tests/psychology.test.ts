import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';
import { validateSnapshot } from '../src/persistence';
import { Simulation } from '../src/simulation/simulation';
import { generateTerrain } from '../src/simulation/terrain';
import type { FriendlyRole } from '../src/simulation/types';

function fixture() {
  const data = generateTerrain(2026, false, 2);
  data.terrain.blocked.fill(0); data.terrain.baseBlocked = new Uint8Array(data.terrain.blocked.length);
  data.terrain.elevation?.heights.fill(0); data.kinds.fill(0);
  data.zones = { river: null, bridges: [], rapids: [], mud: [] }; data.buildings = [];
  const sim = new Simulation(2026, undefined, data, false);
  sim.state.units = []; sim.state.points = 100;
  sim.state.scheduler.prepTicksLeft = 100_000;
  sim.state.weather = 'clear'; sim.state.weatherChangeTick = 100_000;
  const recruit = (role: FriendlyRole, x = 492, y = 612) => {
    const unit = sim.spawnFriendly(role, { x, y }); unit.reloadTimer = 100_000; unit.grenades = 0; return unit;
  };
  const tick = (count: number) => Array.from({ length: count }, () => sim.step()).flat();
  return { sim, recruit, tick };
}

describe('infantry psychology', () => {
  it('builds cohesion in numbered groups, decays apart and ignores vehicles', () => {
    const { sim, recruit, tick } = fixture();
    const a = recruit('rifleman'), b = recruit('rifleman', 540), truck = recruit('gun_truck', 660);
    tick(30);
    expect(a.cohesion).toBe(0);
    sim.orders.groups.set(1, [a.id, b.id, truck.id]);
    tick(60);
    expect(a.cohesion).toBeCloseTo(10);
    expect(truck.fatigue).toBeUndefined();
    b.pos.x = 800;
    tick(30);
    expect(a.cohesion).toBe(0);
  });

  it('pauses a route, waits for recovery and prevents repeated panic', () => {
    const { sim, recruit, tick } = fixture();
    const a = recruit('rifleman');
    a.morale = 4; a.suppression = 11;
    tick(10);
    expect(a.panicTicks).toBe(59);
    sim.orders.begin();
    sim.command({ type: 'moveGroup', unitIds: [a.id], pos: { x: 612, y: 612 } });
    sim.orders.finish(true);
    tick(59);
    expect(a.panicTicks).toBe(0);
    expect(sim.orders.list).toHaveLength(1);
    expect(a.composureTicks).toBe(360);
    tick(1);
    expect(sim.orders.list).toHaveLength(0);
    expect(a.path.length).toBeGreaterThan(0);
    a.suppression = 11;
    tick(10);
    expect(a.panicTicks).toBe(0);
  });

  it('seeks nearby shelter without making a route and stops on rally', () => {
    const { sim, recruit, tick } = fixture();
    const a = recruit('rifleman'), officer = recruit('officer', 430);
    sim.state.sandbags.push({ id: sim.state.nextEntityId++, pos: { x: 534, y: 612 } });
    a.panicTicks = 60;
    tick(10);
    expect(a.pos.x).toBeGreaterThan(492);
    expect(a.path).toHaveLength(0);
    expect(sim.command({ type: 'roleAbility', unitId: officer.id }).ok).toBe(true);
    tick(1);
    expect(a.panicTicks).toBe(0);
    expect(a.composureTicks).toBeGreaterThan(0);
  });

  it('veterans keep their composure and steady nearby infantry', () => {
    const { recruit, tick } = fixture();
    const a = recruit('rifleman'), b = recruit('rifleman', 540), c = recruit('rifleman', 800);
    a.xp = CONFIG.automaticSupport.unlockXp;
    a.morale = c.morale = 15;
    a.suppression = c.suppression = 11;
    tick(10);
    expect(a.panicTicks).toBeUndefined();
    expect(c.panicTicks).toBeGreaterThan(0);
    a.morale = 80; a.suppression = 0; b.morale = 50;
    tick(30);
    expect(b.morale).toBeCloseTo(54);
  });

  it('spreads alarm only near a retreat, and fatigue recovers at rest', () => {
    const { sim, recruit, tick } = fixture();
    const a = recruit('rifleman'), b = recruit('rifleman', 536), c = recruit('rifleman', 820);
    b.morale = c.morale = 50;
    const pos = { x: 405, y: 612 };
    sim.orders.fallback.set(a.id, pos);
    sim.command({ type: 'move', unitId: a.id, pos });
    tick(10);
    expect(b.morale).toBeLessThan(50);
    expect(c.morale).toBeGreaterThan(50);
    b.suppression = 11;
    tick(10);
    expect(b.fatigue).toBeGreaterThan(0);
    b.suppression = 0;
    tick(30);
    expect(b.fatigue).toBe(0);
  });

  it('slows fatigued soldiers without spending their running stamina', () => {
    function distance(fatigue: number) {
      const { sim, recruit, tick } = fixture();
      const a = recruit('rifleman');
      a.fatigue = fatigue;
      sim.command({ type: 'move', unitId: a.id, pos: { x: 612, y: 612 } });
      tick(8);
      expect(a.stamina ?? 1).toBe(1);
      return a.pos.x - 492;
    }
    const fresh = distance(0);
    expect(fresh).toBeGreaterThan(0);
    expect(distance(70)).toBeCloseTo(fresh * .895);
    expect(distance(100)).toBeCloseTo(fresh * .75);
  });

  it('preserves condition across saves and rejects invalid values', () => {
    const { sim, recruit } = fixture();
    const a = recruit('rifleman');
    a.panicTicks = 24; a.fatigue = 33; a.cohesion = 80;
    const snap = sim.snapshot();
    expect(validateSnapshot(snap)).toHaveProperty('snap');
    expect(Simulation.fromSnapshot(snap).state.units[0]).toMatchObject({ panicTicks: 24, fatigue: 33, cohesion: 80 });
    snap.units[0]!.fatigue = 101;
    expect(validateSnapshot(snap)).toHaveProperty('error');
    snap.units[0]!.fatigue = 0;
    snap.units[0]!.panicTicks = -1;
    expect(validateSnapshot(snap)).toHaveProperty('error');
  });
});
