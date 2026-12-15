import { it, expect } from 'vitest';
import { Simulation } from '../src/simulation/simulation';
import { arrivalScale, lanePreference, waveCheckpoint, waveStyle } from '../src/simulation/wave-style';

it('keeps the opening wave and varies later waves deterministically without consuming RNG', () => {
  const sim = new Simulation(99), s = sim.state;
  const rng = s.rng.s;
  expect(waveStyle(s)).toBe('Classic');
  expect(arrivalScale(s)).toBe(1);
  const styles = new Set<string>();
  for (let i = 1; i <= 3; i++) {
    s.scheduler.waveIndex = i;
    styles.add(waveStyle(s));
    s.integrity = 20;
    const high = arrivalScale(s);
    s.integrity = 5;
    expect(arrivalScale(s)).toBeGreaterThan(high);
    expect(waveStyle(Simulation.fromSnapshot(sim.snapshot()).state)).toBe(waveStyle(s));
  }
  expect(styles.size).toBe(3);
  expect(s.rng.s).toBe(rng);
});

it('shifts group preferences and drops a lost village checkpoint', () => {
  expect(lanePreference('Rally', 180, 960, 1, 190)).toBeLessThan(lanePreference('Rally', 480, 960, 1, 190));
  expect(lanePreference('Split', 220, 960, 1)).toBeLessThan(lanePreference('Split', 220, 960, 2));
  const sim = new Simulation(99), s = sim.state;
  s.scheduler.waveIndex = 3;
  expect(waveStyle(s)).toBe('Rally');
  const b = s.buildings[0]!;
  sim.spawnEnemy('rifle', { x: b.pos.x + b.cols * s.terrain.cell / 2, y: 0 });
  const u = s.units.at(-1)!;
  expect(waveCheckpoint(s, u)).toBeDefined();
  for (const building of s.buildings) building.destroyed = true;
  expect(waveCheckpoint(s, u)).toBeUndefined();
});

it('runs the new profiles through actual spawn and movement ticks', () => {
  for (const waveIndex of [1,2,3]) {
    const sim = new Simulation(99);
    Object.assign(sim.state.scheduler, { waveIndex, phase: 'spawning', spawnQueue: ['rifle','rifle','rifle'], spawnTimer: 1 });
    for (let i = 0; i < 100; i++) sim.step();
    expect(sim.state.units.some(u => u.team === 'enemy' && u.pos.y > 0)).toBe(true);
  }
});
