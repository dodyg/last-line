import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';

import { Simulation } from '../src/simulation/simulation';
import { generateTerrain, TERRAIN_KIND } from '../src/simulation/terrain';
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

function scene() {
  const { sim, recruit, tick } = fixture();
  const soldier = recruit('rifleman');
  soldier.suppression = 10;
  const terrain = sim.state.terrain;
  const cell = (dx: number, dy = 0) => (25 + dy) * terrain.cols + 20 + dx;
  const foliage = (dx: number, dy = 0) => { terrain.kinds![cell(dx, dy)] = TERRAIN_KIND.shrub; };
  const ai = sim.orders.autonomy.protection;
  return { sim, soldier, recruit, ai, terrain, cell, foliage, tick };
}

describe('individual self-preservation', () => {
  it('defaults to Adaptive and moves into adjacent foliage without replacing the assigned position', () => {
    const { soldier, ai, foliage, tick } = scene();
    expect(ai.mode).toBe('adaptive');
    soldier.moveGoal = { ...soldier.pos };
    foliage(1);
    tick(36);
    expect(soldier.pos.x).toBeGreaterThan(492);
    expect(soldier.moveGoal.x).toBe(492);
    expect(soldier.path).toHaveLength(0);
  });

  it('only Autonomous uses more distant cover and never cuts through blocked cells', () => {
    const { soldier, terrain, ai, foliage, tick, cell } = scene();
    foliage(2);
    tick(16);
    expect(soldier.pos.x).toBe(492);
    ai.mode = 'autonomous';
    terrain.blocked[cell(1)] = 1;
    tick(16);
    expect(soldier.pos.x).toBe(492);
    terrain.blocked[cell(1)] = 0;
    soldier.suppression = 10;
    tick(16);
    expect(soldier.pos.x).toBeGreaterThan(492);
  });

  it('lets Hold position stop a sidestep and manual movement take priority', () => {
    const { sim, soldier, ai, foliage, tick } = scene();
    foliage(1);
    tick(16);
    const x = soldier.pos.x;
    expect(x).toBeGreaterThan(492);
    ai.mode = 'hold';
    tick(5);
    expect(soldier.pos.x).toBe(x);
    ai.mode = 'adaptive';
    sim.command({ type: 'move', unitId: soldier.id, pos: { x: 396, y: 612 } });
    tick(20);
    expect(soldier.pos.x).toBeLessThan(x);
  });

  it('stays put without pressure, when concealed, and when another soldier occupies the spot', () => {
    const { recruit, soldier, foliage, tick } = scene();
    soldier.suppression = 0;
    foliage(1);
    tick(20);
    expect(soldier.pos.x).toBe(492);
    const b = recruit('rifleman', 516);
    soldier.suppression = 10;
    tick(16);
    expect(soldier.pos.x).toBe(492);
    b.pos.x = 700;
    soldier.suppression = 10;
    foliage(0);
    tick(16);
    expect(soldier.pos.x).toBe(492);
  });

  it('respects fatigue, morale, veteran judgment, and queued orders', () => {
    const { sim, ai, soldier, foliage } = scene();
    ai.mode = 'autonomous';
    sim.state.ticks = 30 - soldier.id % 15;
    const target = { ...soldier, pos: { x: 492, y: 470 } };
    const choose = () => ai.destination(sim.state, sim.orders, soldier, target);
    foliage(0,-2);
    soldier.fatigue = 100;
    expect(choose()).toBeUndefined();
    soldier.fatigue = 0;
    soldier.morale = 20;
    expect(choose()).toBeUndefined();
    soldier.morale = 90;
    sim.orders.begin();
    sim.command({ type: 'moveGroup', unitIds: [soldier.id], pos: { x: 700, y: 612 } });
    expect(choose()).toBeUndefined();
    sim.orders.finish(false);
    foliage(1);
    sim.state.sandbags.push({ id: 900, pos: { x: 492, y: 552 } });
    soldier.xp = CONFIG.automaticSupport.unlockXp;
    expect(choose()).toEqual({ x: 492, y: 564 });
  });

  it('holds the assigned slot on first contact unless Autonomous is selected', () => {
    const { sim, soldier, ai, foliage } = scene();
    soldier.suppression = 0;
    sim.state.ticks = 30 - soldier.id % 15;
    const target = { ...soldier, pos: { x: 492, y: 470 } };
    foliage(1);
    expect(ai.destination(sim.state, sim.orders, soldier, target)).toBeUndefined();
    ai.mode = 'autonomous';
    expect(ai.destination(sim.state, sim.orders, soldier, target)).toEqual({ x: 516, y: 612 });
  });

  it('abandons a destination when the terrain changes', () => {
    const { sim, soldier, ai, foliage, cell, terrain } = scene();
    foliage(1);
    sim.state.ticks = 30 - soldier.id % 15;
    expect(ai.destination(sim.state, sim.orders, soldier, null)).toBeDefined();
    terrain.kinds![cell(1)] = TERRAIN_KIND.open;
    sim.state.ticks += 15;
    expect(ai.destination(sim.state, sim.orders, soldier, null)).toBeUndefined();
  });

  it('does not interrupt specialist duties or support calls', () => {
    const { sim, ai, soldier, foliage } = scene();
    foliage(1);
    sim.state.ticks = 30 - soldier.id % 15;
    soldier.roleDuty = { kind: 'observe', ticksRemaining: 100, origin: soldier.pos, stock: 0 };
    expect(ai.destination(sim.state, sim.orders, soldier, null)).toBeUndefined();
    delete soldier.roleDuty;
    soldier.medicalTargetId = 12;
    expect(ai.destination(sim.state, sim.orders, soldier, null)).toBeUndefined();
  });
});
