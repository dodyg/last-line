import { expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';
import { validateSnapshot } from '../src/persistence';
import { Simulation } from '../src/simulation/simulation';
import { forecastPlan, planEntry, planIntel, planQueue, plans, planSpacing, squadMate } from '../src/simulation/wave-plan';
import { buildSpawnQueue } from '../src/simulation/waves';

function launch(wave: number) {
  const sim = new Simulation(7);
  sim.state.scheduler.waveIndex = wave - 1;
  expect(sim.command({ type: 'callWave' }).ok).toBe(true);
  return sim;
}

function spawn(sim: Simulation) {
  sim.state.scheduler.spawnTimer = 1;
  sim.step();
  return sim.state.units.filter(u => u.team === 'enemy');
}

it('forecasts all seven plans without drawing random numbers, including shorter operations', () => {
  const s = new Simulation(7).state;
  const before = s.rng.s;
  const seen = new Set<string>();
  for (let index = 0; index < 15; index++) {
    s.scheduler.waveIndex = index;
    seen.add(forecastPlan(s));
  }
  s.dayNightStartTick = 0;
  s.scheduler.waveIndex = 3;
  const night = CONFIG.tickRate * CONFIG.dayNight.cycleSeconds / 2;
  seen.add(forecastPlan(s, night));
  expect(seen).toEqual(new Set(Object.keys(plans)));
  s.runMode = 'operation';
  s.scheduler.waveIndex = 2;
  expect(forecastPlan(s, night)).toBe('final');
  expect(s.rng.s).toBe(before);
});

it('locks the plan at actual launch even when an early call skips dusk', () => {
  const sim = new Simulation(7);
  const s = sim.state;
  s.scheduler.waveIndex = 3;
  s.dayNightStartTick = 0;
  s.ticks = Math.round(CONFIG.tickRate * CONFIG.dayNight.cycleSeconds * .24);
  expect(planIntel(s)).toBe('Night raid');
  sim.command({ type: 'callWave' });
  expect(planIntel(s)).toBe('Infiltration');
  s.ticks *= 2;
  expect(planIntel(s)).toBe('Infiltration');
});

it('preserves all authored counts and brings mixed roles together', () => {
  for (let wave = 1; wave <= 15; wave++) {
    const sim = launch(wave);
    const sched = sim.state.scheduler;
    const original = buildSpawnQueue({ s: 7 }, sched, false).queue;
    expect([...sched.spawnQueue].sort()).toEqual(original.sort());
  }
  expect(planQueue(['rifle', 'rifle', 'assault', 'mg_team', 'observer'], 'combined'))
    .toEqual(['mg_team', 'rifle', 'rifle', 'observer', 'assault']);
});

it('moves the main group to the other side despite losing the diversion and reloading', () => {
  const sim = launch(5);
  const first = spawn(sim)[0]!;
  const pair = spawn(sim);
  expect(squadMate(sim.state.scheduler, first, pair[1]!)).toBe(true);
  expect(planSpacing(sim.state.scheduler)).toBeGreaterThan(2);
  expect(planIntel(sim.state)).toContain('Diversion');
  sim.state.units = sim.state.units.filter(u => u.team !== 'enemy');
  const result = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
  if ('error' in result) throw new Error(result.error);
  const restored = Simulation.fromSnapshot(result.snap);
  const next = spawn(restored)[0]!;
  expect(Math.abs(next.pos.x - first.pos.x)).toBeGreaterThan(CONFIG.field.width / 2);
  expect(next.waveSlot).toBe(2);
  expect(planIntel(restored.state)).toBe(next.pos.x > CONFIG.field.width / 2 ? 'Main push · Right' : 'Main push · Left');
  expect(next.pos).toEqual(spawn(sim)[0]!.pos);
});

it('keeps even the largest endless diversion on the map with one small opening squad', () => {
  const s = new Simulation(7).state;
  s.endless = true;
  s.scheduler.endlessWavesCleared = 49;
  s.scheduler.plan = forecastPlan(s);
  expect(s.scheduler.plan).toBe('diversion');
  s.scheduler.planSize = buildSpawnQueue({ s: 7 }, s.scheduler, true).queue.length;
  const entries = Array.from({ length: s.scheduler.planSize }, (_, i) => planEntry(s, i, 480));
  expect(entries.every(x => x > 0 && x < CONFIG.field.width)).toBe(true);
  const left = (x: number) => x < CONFIG.field.width / 2;
  expect(entries.filter(x => left(x) === left(entries[0]!))).toHaveLength(3);
});

it('preserves reserved teams and rejects duplicate slots or unknown plans', () => {
  const sim = launch(8);
  const team = spawn(sim);
  expect(team.map(u => u.waveSlot)).toEqual([0, 1, 2]);
  expect(spawn(sim).at(-1)!.waveSlot).toBe(3);
  const saved = sim.snapshot();
  const result = validateSnapshot(saved);
  if ('error' in result) throw new Error(result.error);
  expect(result.snap.units.at(-1)!.waveSlot).toBe(3);
  saved.units.at(-1)!.waveSlot = 1;
  expect(validateSnapshot(saved)).toHaveProperty('error');
  expect(validateSnapshot({ ...saved, scheduler: { ...saved.scheduler, plan: 'unknown' } })).toHaveProperty('error');
});

it('keeps siege spacing steady and compresses the last third of the final wave', () => {
  const sim = launch(13);
  const siege = sim.state.scheduler;
  const final = launch(15).state.scheduler;
  spawn(sim);
  const pace = siege.spawnTimer;
  spawn(sim);
  expect(siege.spawnTimer).toBe(pace);
  sim.state.integrity = 4;
  spawn(sim);
  expect(siege.spawnTimer).toBeGreaterThan(pace);
  const early = planSpacing(final);
  final.spawnQueue = ['rifle', 'rifle'];
  expect(planSpacing(final)).toBeLessThan(early / 2);
});
