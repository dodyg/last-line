import { describe, expect, it } from 'vitest';
import { Simulation, sec } from '../src/simulation/simulation';
import { CONFIG } from '../src/content/config';
import { validateSnapshot } from '../src/persistence';
import { earlyWaveReward } from '../src/simulation/waves';

function clearWave(sim: Simulation) {
  sim.state.scheduler.spawnQueue = [];
  sim.state.scheduler.phase = 'active';
  sim.state.units = sim.state.units.filter((u) => u.team === 'friendly');
  return sim.step();
}

describe('adaptive preparation', () => {
  it('can field a medic, Supply Officer and mortarman before the first wave without an early call', () => {
    const sim = new Simulation(2026);
    for (const [index, role] of (['medic', 'supply_officer', 'mortarman'] as const).entries()) {
      expect(sim.command({ type: 'recruit', role, pos: { x: 340 + index * 60, y: 610 } }).ok).toBe(true);
    }
    expect(sim.state.points).toBe(0);
    expect(sim.state.scheduler.phase).toBe('prep');
  });

  it.each([
    [1, 0, 45], [2, 1, 45], [3, 2, 60], [5, 0, 75], [10, 3, 75], [14, 2, 90],
  ])('after wave %i with %i losses allows %i seconds', (wave, losses, duration) => {
    const sim = new Simulation(2026);
    expect(sim.state.scheduler.prepTicksLeft).toBe(sec(30));
    sim.state.scheduler.waveIndex = wave - 1;
    sim.state.battleRecord.casualties = 4;
    sim.command({ type: 'callWave' });
    sim.state.battleRecord.casualties += losses;
    expect(clearWave(sim)).toContainEqual(expect.objectContaining({ type: 'wavePhase', phase: 'prep', prepTicksLeft: sec(duration) }));
    expect(sim.state.scheduler.prepTotalTicks).toBe(sec(duration));
    expect(sim.command({ type: 'callWave' }).ok).toBe(true);
  });

  it('uses sector length for operations and skips the final countdown in endless play', () => {
    const sim = new Simulation(2026);
    sim.state.runMode = 'operation';
    sim.state.scheduler.waveIndex = 1;
    sim.command({ type: 'callWave' });
    clearWave(sim);
    expect(sim.state.scheduler.prepTicksLeft).toBe(sec(90));
    sim.state.endless = true;
    sim.state.scheduler.waveIndex = 1;
    sim.command({ type: 'callWave' });
    clearWave(sim);
    expect(sim.state.scheduler.prepTicksLeft).toBe(sec(45));
  });

  it('retains wave losses and the countdown through validated saves', () => {
    const restore = (sim: Simulation) => {
      const result = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
      if ('error' in result) throw Error(result.error);
      return Simulation.fromSnapshot(result.snap);
    };
    const sim = new Simulation(2026);
    sim.command({ type: 'callWave' });
    sim.state.battleRecord.casualties += 2;
    const restored = restore(sim);
    clearWave(restored);
    restored.step();
    expect(restore(restored).state.scheduler).toMatchObject({ prepTicksLeft: sec(60) - 1, prepTotalTicks: sec(60) });
  });
});

describe('battle initiative and clean defense', () => {
  it('starts an early wave immediately and pays only once', () => {
    const sim = new Simulation(2026);
    sim.state.scheduler.prepTicksLeft = sec(30);
    const points = sim.state.points;
    expect(sim.command({ type: 'callWave' }).ok).toBe(true);
    expect(sim.state.scheduler.phase).toBe('spawning');
    expect(sim.state.scheduler.spawnQueue.length).toBeGreaterThan(0);
    expect(sim.state.points).toBe(points + 3);
    expect(sim.command({ type: 'callWave' }).ok).toBe(false);
    expect(sim.state.points).toBe(points + 3);
  });

  it('rejects calls while paused, after battle, and during extraction', () => {
    const sim = new Simulation(2026);
    sim.paused = true;
    expect(sim.command({ type: 'callWave' }).ok).toBe(false);
    sim.paused = false;
    sim.state.scheduler.phase = 'advance';
    expect(sim.command({ type: 'callWave' }).ok).toBe(false);
    sim.state.phase = 'defeat';
    expect(sim.command({ type: 'callWave' }).ok).toBe(false);
    expect(sim.state.points).toBe(CONFIG.start.points);
  });

  it('bounds rewards and reduces them with the skipped time', () => {
    expect([0, 1, 10, 11, 20, 21, 100].map((s) => earlyWaveReward(sec(s)))).toEqual([0, 1, 1, 2, 2, 3, 3]);
  });

  it('keeps the standard wave economy when preparation is not skipped', () => {
    const sim = new Simulation(2026);
    sim.state.scheduler.prepTicksLeft = 1;
    sim.step();
    expect(sim.state.scheduler.phase).toBe('spawning');
    expect(sim.state.scheduler.calledEarly).toBe(false);
    const points = sim.state.points;
    expect(clearWave(sim).find((e) => e.type === 'waveCleared')).toMatchObject({ cleanBonus: 0, streak: 0 });
    expect(sim.state.points).toBe(points + CONFIG.rewards.waveClearBase);
  });

  it('grows clean rewards to a cap, persists them, and resets on losses', () => {
    let sim = new Simulation(2026);
    for (const bonus of [1, 2, 3, 3]) {
      sim.command({ type: 'callWave' });
      const event = clearWave(sim).find((e) => e.type === 'waveCleared');
      expect(event).toMatchObject({ type: 'waveCleared', cleanBonus: bonus });
      sim = Simulation.fromSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    }
    expect(sim.state.scheduler.cleanStreak).toBe(4);
    sim.command({ type: 'callWave' });
    // A real casualty anywhere during the wave invalidates the reward.
    sim.state.battleRecord.casualties++;
    expect(clearWave(sim).find((e) => e.type === 'waveCleared')).toMatchObject({ cleanBonus: 0, streak: 0 });
    sim.command({ type: 'callWave' });
    expect(clearWave(sim).find((e) => e.type === 'waveCleared')).toMatchObject({ cleanBonus: 1, streak: 1 });
    sim.command({ type: 'callWave' });
    sim.state.battleRecord.breakthroughs++;
    expect(clearWave(sim).find((e) => e.type === 'waveCleared')).toMatchObject({ cleanBonus: 0, streak: 0 });
  });

  it('keeps a mid-wave save in lockstep and does not invent legacy clean rewards', () => {
    const sim = new Simulation(2026);
    sim.command({ type: 'callWave' });
    const restored = Simulation.fromSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    expect(clearWave(restored).filter((e) => e.type === 'waveCleared')).toEqual(clearWave(sim).filter((e) => e.type === 'waveCleared'));
    expect(restored.snapshot()).toEqual(sim.snapshot());
    delete sim.state.scheduler.startCasualties;
    delete sim.state.scheduler.startBreakthroughs;
    expect(clearWave(sim).find((e) => e.type === 'waveCleared')).toMatchObject({ cleanBonus: 0 });
  });
});
