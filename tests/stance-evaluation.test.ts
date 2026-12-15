import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';
import { validateSnapshot } from '../src/persistence';
import { evaluateStance } from '../src/simulation/posture';
import { Simulation } from '../src/simulation/simulation';
import { generateTerrain } from '../src/simulation/terrain';

const quiet = { moving: false, underFire: false, heavyPressure: false };
const base = {
  stance: 'standing' as const,
  stancePreference: undefined,
  crawling: false,
  terrainCrawling: false,
  pinned: false,
  panicTicks: 0,
};

function fixture() {
  const data = generateTerrain(2026, false, 2);
  data.terrain.blocked.fill(0); data.terrain.baseBlocked = new Uint8Array(data.terrain.blocked.length);
  data.terrain.elevation?.heights.fill(0); data.kinds.fill(0);
  data.buildings = []; data.zones = { river: null, bridges: [], rapids: [], mud: [] };
  const sim = new Simulation(2026, undefined, data, false);
  const unit = sim.state.units[0]!;
  sim.state.units = [unit];
  delete unit.attributes;
  unit.pos = { x: 36, y: 600 }; unit.prevPos = { ...unit.pos };
  unit.grenades = 0; unit.reloadTimer = 100_000; unit.morale = 100;
  sim.state.scheduler.prepTicksLeft = 100_000;
  sim.state.weather = 'clear'; sim.state.weatherChangeTick = 100_000;
  return { sim, unit };
}

describe('situational stance evaluation', () => {
  it.each(['crouching', 'prone'] as const)('keeps a run queued while resting %s', (stance) => {
    const { sim, unit } = fixture();
    const unitIds = [unit.id];
    expect(sim.command({ type: 'posture', unitIds, stance, crawling: false }).ok).toBe(true);
    expect(sim.command({ type: 'pace', unitIds, pace: 'run' }).ok).toBe(true);
    sim.step();
    expect(unit.stance).toBe(stance);
    expect(unit.movementPace).toBe('run');
    expect(sim.command({ type: 'move', unitId: unit.id, pos: { x: 924, y: 600 } }).ok).toBe(true);
    sim.step();
    expect(unit.running).toBe(true);
    expect(unit.stance).toBe('standing');
    expect(unit.stancePreference).toBe(stance);
  });

  it.each(['crouching', 'prone'] as const)('migrates a version 31 %s stance to the resting preference', (stance) => {
    const { sim } = fixture();
    const legacy = sim.snapshot();
    legacy.schemaVersion = 31;
    legacy.units[0]!.stance = stance;
    delete legacy.units[0]!.stancePreference;
    const checked = validateSnapshot(legacy);
    if ('error' in checked) throw new Error(checked.error);
    const restored = Simulation.fromSnapshot(checked.snap);
    restored.step();
    expect(restored.state.units[0]).toMatchObject({ stance, stancePreference: stance });
  });

  it('does not turn a transient combat crouch into a preference on Continue', () => {
    const { sim, unit } = fixture();
    unit.stance = 'crouching';
    delete unit.stancePreference;
    const checked = validateSnapshot(sim.snapshot());
    if ('error' in checked) throw new Error(checked.error);
    const restored = Simulation.fromSnapshot(checked.snap);
    restored.step();
    expect(restored.state.units[0]!.stance).toBe('standing');
  });

  it('stands while moving on normal ground, crouches under fire, and goes prone under heavy pressure', () => {
    expect(evaluateStance({ ...base, stancePreference: 'crouching' }, quiet)).toBe('crouching');
    expect(evaluateStance({ ...base, stancePreference: 'crouching' }, { ...quiet, moving: true })).toBe('standing');
    expect(evaluateStance(base, { moving: true, underFire: true, heavyPressure: false })).toBe('standing');
    expect(evaluateStance(base, { moving: false, underFire: true, heavyPressure: false })).toBe('crouching');
    expect(evaluateStance(base, { moving: false, underFire: true, heavyPressure: true })).toBe('prone');
    expect(evaluateStance({ ...base, panicTicks: 1 }, { ...quiet, moving: true })).toBe('prone');
    expect(evaluateStance({ ...base, crawling: true, stancePreference: 'standing' }, { ...quiet, moving: true })).toBe('prone');
    expect(evaluateStance({ ...base, terrainCrawling: true, stancePreference: 'crouching' }, { ...quiet, moving: true })).toBe('crouching');
  });

  it('stands mid-move on flat streets and returns to the chosen resting posture on arrival', () => {
    const { sim, unit } = fixture();
    expect(sim.command({ type: 'posture', unitIds: [unit.id], stance: 'crouching', crawling: false }).ok).toBe(true);
    expect(unit.stance).toBe('crouching');
    expect(unit.stancePreference).toBe('crouching');
    expect(sim.command({ type: 'move', unitId: unit.id, pos: { x: 924, y: 600 } }).ok).toBe(true);
    sim.step();
    expect(unit.path.length).toBeGreaterThan(0);
    expect(unit.stance).toBe('standing');

    unit.path = [{ x: unit.pos.x + 1, y: 600 }]; unit.moveGoal = { x: unit.pos.x + 1, y: 600 };
    for (let i = 0; i < 10 && unit.path.length; i++) sim.step();
    expect(unit.path).toHaveLength(0);
    sim.step();
    expect(unit.stance).toBe('crouching');
  });

  it('takes cover under fire and stands again once the firefight is quiet', () => {
    const { sim, unit } = fixture();
    unit.suppression = CONFIG.suppression.recoverThreshold - 1;
    sim.step();
    expect(unit.stance).toBe('crouching');

    unit.suppression = CONFIG.suppression.pinThreshold;
    sim.step();
    expect(unit.stance).toBe('prone');

    unit.suppression = 0; unit.pinned = false;
    sim.step();
    expect(unit.stance).toBe('standing');
  });

  it('keeps explicit crawling prone while moving and stands upright under fire', () => {
    const crawling = fixture();
    expect(crawling.sim.command({ type: 'posture', unitIds: [crawling.unit.id], stance: 'prone', crawling: true }).ok).toBe(true);
    expect(crawling.sim.command({ type: 'move', unitId: crawling.unit.id, pos: { x: 924, y: 600 } }).ok).toBe(true);
    crawling.sim.step();
    expect(crawling.unit.stance).toBe('prone');
    expect(crawling.unit.crawling).toBe(true);

    const walking = fixture();
    walking.unit.suppression = 2;
    expect(walking.sim.command({ type: 'move', unitId: walking.unit.id, pos: { x: 924, y: 600 } }).ok).toBe(true);
    walking.sim.step();
    expect(walking.unit.stance).toBe('standing');

    const running = fixture();
    running.unit.suppression = 2;
    expect(running.sim.command({ type: 'pace', unitIds: [running.unit.id], pace: 'run' }).ok).toBe(true);
    expect(running.sim.command({ type: 'move', unitId: running.unit.id, pos: { x: 924, y: 600 } }).ok).toBe(true);
    running.sim.step();
    expect(running.unit.stance).toBe('standing');
    expect(running.unit.running).toBe(true);
  });

  it('saves and validates resting posture', () => {
    const { sim, unit } = fixture();
    expect(sim.command({ type: 'posture', unitIds: [unit.id], stance: 'crouching', crawling: false }).ok).toBe(true);
    const checked = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    if ('error' in checked) throw new Error(checked.error);
    expect(Simulation.fromSnapshot(checked.snap).state.units[0]!.stancePreference).toBe('crouching');
    const bad = JSON.parse(JSON.stringify(sim.snapshot()));
    bad.units[0].stancePreference = 'lounging';
    expect(validateSnapshot(bad)).toMatchObject({ error: 'Corrupt posture preference.' });
  });
});
