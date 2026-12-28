import { expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';
import { validateSnapshot } from '../src/persistence';
import { Simulation } from '../src/simulation/simulation';
import { flankMember, forecastPlan, planEntry, planIntel, planQueue, plans, planSpacing, squadMate, weatherAdjustedPlan } from '../src/simulation/wave-plan';
import type { Unit } from '../src/simulation/types';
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

it('adapts combined and infiltration plans to visibility without drawing random numbers', () => {
  const s = new Simulation(7).state;
  s.weather = 'clear';
  s.scheduler.waveIndex = 2;
  const before = s.rng.s;
  expect(forecastPlan(s)).toBe('combined');
  s.weather = 'heavyFog';
  expect(forecastPlan(s)).toBe('infiltration');
  s.scheduler.waveIndex = 3;
  expect(forecastPlan(s)).toBe('infiltration');
  s.weather = 'clear';
  expect(forecastPlan(s)).toBe('combined');
  expect(weatherAdjustedPlan('infiltration', 'rain')).toBe('infiltration');
  expect(weatherAdjustedPlan('combined', 'rain')).toBe('combined');
  expect(s.rng.s).toBe(before);
});

it('forecasts the weather expected at the scheduled launch', () => {
  const s = new Simulation(7).state;
  s.season = 'summer';
  s.weather = 'rain';
  s.scheduler.waveIndex = 2;
  s.weatherChangeTick = s.ticks + 1;
  s.scheduler.prepTicksLeft = 1;
  expect(forecastPlan(s, s.ticks)).toBe('combined');
  expect(forecastPlan(s)).toBe('infiltration');
});

it('gives combined assault and infiltration different squad and flanking behavior', () => {
  const sched = new Simulation(7).state.scheduler;
  sched.planSize = 6;
  const first = { waveSlot: 0 } as Unit;
  const flanker = { waveSlot: 1 } as Unit;
  const third = { waveSlot: 2 } as Unit;
  sched.plan = 'combined';
  expect(flankMember(sched, flanker)).toBe(false);
  expect(squadMate(sched, first, third)).toBe(true);
  sched.plan = 'infiltration';
  expect(flankMember(sched, flanker)).toBe(true);
  expect(squadMate(sched, first, third)).toBe(false);
});

it('redirects deployed attackers and unlocks flanking when fog replaces clear weather', () => {
  const sim = new Simulation(7);
  const s = sim.state;
  s.season = 'autumn';
  s.weather = 'lightFog';
  s.weatherChangeTick = 100_000;
  s.scheduler.waveIndex = 2;
  expect(sim.command({ type: 'callWave' }).ok).toBe(true);
  expect(s.scheduler.plan).toBe('combined');
  s.scheduler.phase = 'active';
  s.scheduler.spawnQueue = [];
  sim.spawnEnemy('rifle', { x: 480, y: 300 }, 0);
  sim.spawnEnemy('rifle', { x: 500, y: 340 }, 1);
  const [first, second] = s.units.filter((unit) => unit.team === 'enemy');
  first!.laneX = 480; second!.laneX = 500;
  second!.flankUntilTick = s.ticks + 50;
  s.units = [first!, second!];
  s.weatherChangeTick = s.ticks + 1;
  const events = sim.step();
  expect(s.weather).toBe('fog');
  expect(s.scheduler.plan).toBe('infiltration');
  expect(Math.abs(first!.laneX - s.terrain.cols * s.terrain.cell / 2)).toBeGreaterThan(250);
  expect(Math.abs(second!.laneX - s.terrain.cols * s.terrain.cell / 2)).toBeGreaterThan(250);
  expect(second!.flankUntilTick).toBeUndefined();
  expect(flankMember(s.scheduler, second!)).toBe(true);
  expect(events).toContainEqual(expect.objectContaining({ type: 'wavePlanAdapted', from: 'combined', to: 'infiltration', weather: 'fog' }));
});

it('concentrates deployed infiltrators and cancels flank orders when clear weather returns', () => {
  const sim = new Simulation(7);
  const s = sim.state;
  s.season = 'summer';
  s.weather = 'heavyFog';
  s.weatherChangeTick = 100_000;
  s.scheduler.waveIndex = 3;
  expect(sim.command({ type: 'callWave' }).ok).toBe(true);
  expect(s.scheduler.plan).toBe('infiltration');
  s.scheduler.phase = 'active';
  s.scheduler.spawnQueue = [];
  sim.spawnEnemy('rifle', { x: 100, y: 300 }, 0);
  sim.spawnEnemy('rifle', { x: 140, y: 340 }, 1);
  const [first, second] = s.units.filter((unit) => unit.team === 'enemy');
  first!.laneX = 100; second!.laneX = 140;
  second!.flankUntilTick = s.ticks + 50;
  s.units = [first!, second!];
  s.weatherChangeTick = s.ticks + 1;
  const events = sim.step();
  expect(s.weather).toBe('clear');
  expect(s.scheduler.plan).toBe('combined');
  expect(first!.laneX).toBeGreaterThan(300);
  expect(second!.laneX).toBeGreaterThan(300);
  expect(second!.flankUntilTick).toBeUndefined();
  expect(flankMember(s.scheduler, second!)).toBe(false);
  expect(events).toContainEqual(expect.objectContaining({ type: 'wavePlanAdapted', from: 'infiltration', to: 'combined', weather: 'clear' }));
});

it('adapts an active wave plan and remaining spawn order when the weather changes', () => {
  const sim = new Simulation(7);
  const s = sim.state;
  s.season = 'summer';
  s.weather = 'heavyFog';
  s.weatherChangeTick = 100_000;
  s.scheduler.waveIndex = 2;
  expect(sim.command({ type: 'callWave' }).ok).toBe(true);
  const sched = s.scheduler;
  expect(sched.plan).toBe('infiltration');
  const remaining = [...sched.spawnQueue].sort();
  sched.spawnTimer = 100_000;
  s.weatherChangeTick = s.ticks + 1;
  const events = sim.step();
  expect(s.weather).toBe('clear');
  expect(sched.plan).toBe('combined');
  expect([...sched.spawnQueue].sort()).toEqual(remaining);
  expect(events).toContainEqual(expect.objectContaining({ type: 'wavePlanAdapted', from: 'infiltration', to: 'combined', weather: 'clear' }));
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
