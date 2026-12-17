import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';
import { validateSnapshot } from '../src/persistence';
import { insidePatrolArea } from '../src/simulation/patrol';
import { Simulation } from '../src/simulation/simulation';
import { generateTerrain } from '../src/simulation/terrain';

function fixture(
  role: 'rifleman' | 'medic' | 'mg' = 'medic',
  bounds = { from: { x: 380, y: 340 }, to: { x: 620, y: 520 } },
) {
  const data = generateTerrain(2026, false, 2);
  data.terrain.blocked.fill(0);
  data.terrain.baseBlocked = new Uint8Array(data.terrain.blocked.length);
  data.kinds.fill(0);
  data.buildings = [];
  data.zones = { river: null, bridges: [], rapids: [], mud: [] };
  const sim = new Simulation(2026, undefined, data, false);
  const unit = sim.state.units[0]!;
  unit.role = role;
  sim.state.units = [unit];
  unit.pos = { x: 480, y: 470 };
  unit.prevPos = { ...unit.pos };
  unit.grenades = 0;
  unit.reloadTimer = 100_000;
  unit.morale = 100;
  sim.state.scheduler.prepTicksLeft = 100_000;
  sim.state.weather = 'clear';
  sim.state.weatherChangeTick = 100_000;
  const area = bounds;
  const order = () => sim.command({ type: 'defend', unitIds: [unit.id], ...area });
  const tick = (n: number) => { for (let i = 0; i < n; i++) sim.step(); };
  return { sim, unit, area, order, tick };
}

describe('defensive sectors', () => {
  it.each(['rifleman', 'medic', 'mg'] as const)('assigns %s a bounded defensive area and keeps it inside', (role) => {
    const { sim, unit, order } = fixture(role);
    expect(order().ok).toBe(true);
    expect(unit.patrol?.mode).toBe('defend');
    for (let i = 0; i < 600; i++) {
      sim.step();
      expect(insidePatrolArea(unit.patrol!.area, unit.pos)).toBe(true);
    }
  });

  it('repositions within the sector when the nearest visible threat shifts sides', () => {
    const { sim, unit, order, tick } = fixture('medic');
    sim.spawnEnemy('rifle', { x: 330, y: 400 });
    const west = sim.state.units.at(-1)!;
    west.pinned = true;
    west.reloadTimer = 100_000;
    expect(order().ok).toBe(true);
    tick(240);
    expect(insidePatrolArea(unit.patrol!.area, unit.pos)).toBe(true);
    expect(unit.moveGoal?.x ?? unit.pos.x).toBeLessThan(480);
    const westGoal = unit.moveGoal!;

    west.pos = { x: 640, y: 400 };
    west.prevPos = { ...west.pos };
    unit.patrol!.retryTick = 0;
    tick(2);
    expect(insidePatrolArea(unit.patrol!.area, unit.pos)).toBe(true);
    expect(unit.moveGoal?.x ?? unit.pos.x).toBeGreaterThan(480);
    expect(unit.moveGoal).not.toEqual(westGoal);
  });


  it('ignores enemies it cannot observe when selecting positions', () => {
    const { sim, unit, order } = fixture('medic');
    sim.spawnEnemy('rifle', { x: 330, y: 400 });
    const enemy = sim.state.units.at(-1)!;
    enemy.pinned = true;
    enemy.reloadTimer = 100_000;
    expect(order().ok).toBe(true);
    expect(sim['defenseThreat'](unit.patrol!.area, unit)?.id).toBe(enemy.id);
    sim.state.smokes = [{ id: 1, pos: { x: 405, y: 435 }, radius: 100, ticksRemaining: 1000 }];
    expect(sim['defenseThreat'](unit.patrol!.area, unit)).toBeUndefined();
  });

  it('does not leave the sector during artillery avoidance or crowd separation', () => {
    const bounds = { from: { x: 430, y: 420 }, to: { x: 530, y: 520 } };
    const { sim, unit, order } = fixture('medic', bounds);
    expect(order().ok).toBe(true);
    unit.pos = { x: 512, y: 470 };
    unit.prevPos = { ...unit.pos };
    sim['nudge'](unit, 50, 0);
    expect(unit.pos).toEqual({ x: 512, y: 470 });
    unit.pos = { x: 480, y: 470 };
    unit.prevPos = { ...unit.pos };
    sim.state.strikes = [{ id: sim.state.nextEntityId++, pos: { ...unit.pos }, landTick: 20,
      radius: 42, damage: 0, suppressionAmount: 0, source: 'enemy', delivery: 'mortar' }];
    for (let i = 0; i < 80; i++) {
      sim.step();
      expect(insidePatrolArea(unit.patrol!.area, unit.pos)).toBe(true);
    }
  });

  it('pauses for a target and holds the area when pinned', () => {
    const { sim, unit, order, tick } = fixture('rifleman');
    expect(order().ok).toBe(true);
    tick(10);
    sim.spawnEnemy('rifle', { x: 480, y: 360 });
    const enemy = sim.state.units.at(-1)!;
    enemy.suppression = CONFIG.suppression.max;
    enemy.pinned = true;
    enemy.reloadTimer = 100_000;
    unit.reloadTimer = 0;
    const before = { ...unit.pos };
    sim.step();
    expect(unit.targetId).toBe(enemy.id);
    expect(unit.pos).toEqual(before);
    expect(unit.patrol?.mode).toBe('defend');
    sim.state.units = [unit];
    unit.suppression = CONFIG.suppression.max;
    tick(20);
    expect(unit.pinned).toBe(true);
    const pinned = { ...unit.pos };
    tick(20);
    expect(unit.pos).toEqual(pinned);
    unit.suppression = 0;
    tick(1);
    expect(unit.pinned).toBe(false);
  });

  it('cancels with a move order or stop command and survives save validation', () => {
    const { sim, unit, order } = fixture();
    expect(order().ok).toBe(true);
    const area = structuredClone(unit.patrol!.area);
    const save = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    if ('error' in save) throw new Error(save.error);
    const restored = Simulation.fromSnapshot(save.snap);
    expect(restored.state.units[0]!.patrol?.mode).toBe('defend');
    expect(restored.state.units[0]!.patrol?.area).toEqual(area);
    expect(sim.command({ type: 'stopPatrol', unitIds: [unit.id] }).ok).toBe(true);
    expect(unit.patrol).toBeUndefined();
    expect(order().ok).toBe(true);
    expect(sim.command({ type: 'move', unitId: unit.id, pos: { x: 420, y: 470 } }).ok).toBe(true);
    expect(unit.patrol).toBeUndefined();
  });

  it('rejects non-infantry, undersized areas, and corrupt saved modes', () => {
    const { sim, unit, order } = fixture();
    expect(sim.command({ type: 'defend', unitIds: [unit.id], from: { x: 380, y: 340 }, to: { x: 400, y: 360 } }).ok).toBe(false);
    const vehicle = structuredClone(unit);
    vehicle.id = sim.state.nextEntityId++;
    vehicle.role = 'vehicle';
    sim.state.units.push(vehicle);
    expect(sim.command({ type: 'defend', unitIds: [vehicle.id], from: { x: 380, y: 340 }, to: { x: 620, y: 520 } }).ok).toBe(false);
    expect(order().ok).toBe(true);
    const save = JSON.parse(JSON.stringify(sim.snapshot()));
    save.units[0].patrol.mode = 'charge';
    expect(validateSnapshot(save)).toHaveProperty('error');
  });
});
