import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../src/content/config';
import { validateSnapshot } from '../src/persistence';
import { rngNext } from '../src/simulation/rng';
import { Simulation, sec } from '../src/simulation/simulation';
import { generateTerrain } from '../src/simulation/terrain';

function fixture() {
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
  sim.state.weather = 'clear';
  sim.state.weatherChangeTick = 100_000;
  const radio = sim.spawnFriendly('radio_engineer', { x: 480, y: 612 });
  const tick = (count: number) => Array.from({ length: count }, () => sim.step()).flat();
  return { sim, radio, tick };
}

describe('counter-battery risk from player indirect fire', () => {
  it('opens a counter-battery window when the player calls artillery', () => {
    const { sim } = fixture();
    expect(sim.command({ type: 'artillery', pos: { x: 480, y: 300 } }).ok).toBe(true);
    expect(sim.state.enemyArtilleryExposedUntil).toBe(sim.state.ticks + sec(CONFIG.enemyArtillery.counterBattery.windowSeconds));
  });

  it('opens the window when a friendly mortar fires, but not when an enemy mortar fires', () => {
    const { sim } = fixture();
    const mortar = sim.spawnFriendly('mortarman', { x: 588, y: 612 });
    mortar.mortarTimer = 0;
    sim.spawnEnemy('rifle', { x: 588, y: 372 });
    const enemy = sim.state.units.at(-1)!;
    enemy.health = 100_000; enemy.pinned = true; enemy.suppression = CONFIG.suppression.max; enemy.reloadTimer = 100_000;
    const events = sim.step();
    expect(events.some((event) => event.type === 'mortarFired' && event.unitId === mortar.id)).toBe(true);
    expect(sim.state.enemyArtilleryExposedUntil).toBeGreaterThan(sim.state.ticks);

    const enemyOnly = fixture();
    enemyOnly.sim.spawnEnemy('mortar_team', { x: 480, y: 300 });
    const team = enemyOnly.sim.state.units.at(-1)!;
    team.pinned = true; team.suppression = CONFIG.suppression.max;
    enemyOnly.tick(2);
    expect(enemyOnly.sim.state.enemyArtilleryExposedUntil ?? 0).toBe(0);
  });

  it('tightens future barrage scatter while the exposure window is active', () => {
    const sim = new Simulation(2026);
    const aim = sim.state.units[0]!;
    aim.pos = { x: 480, y: 612 };
    let normalMax = 0, exposedMax = 0;
    for (let seed = 1; seed <= 20; seed++) {
      sim.state.enemyArtilleryCooldown = 0;
      sim.state.enemyArtilleryExposedUntil = 0;
      sim.state.enemyArtilleryRng = { s: seed };
      const normal = sim.fireEnemyBarrage(aim, 15, 1)[0]!;
      sim.state.enemyArtilleryCooldown = 0;
      sim.state.enemyArtilleryExposedUntil = sim.state.ticks + 1000;
      sim.state.enemyArtilleryRng = { s: seed };
      const exposed = sim.fireEnemyBarrage(aim, 15, 1)[0]!;
      normalMax = Math.max(normalMax, Math.hypot(normal.pos.x - aim.pos.x, normal.pos.y - aim.pos.y));
      exposedMax = Math.max(exposedMax, Math.hypot(exposed.pos.x - aim.pos.x, exposed.pos.y - aim.pos.y));
    }
    expect(exposedMax).toBeLessThan(normalMax);
  });

  it('raises the barrage chance while exposed', () => {
    const { sim } = fixture();
    sim.orders.autonomy.resupply = 'manual';
    const target = sim.state.units[0]!;
    target.pos = { x: 480, y: 612 };
    sim.spawnEnemy('observer', { x: 480, y: 420 });
    const observer = sim.state.units.at(-1)!;
    observer.pinned = false; observer.health = 100_000;
    sim.state.scheduler.phase = 'active';
    sim.state.scheduler.waveIndex = CONFIG.enemyArtillery.firstWaveWithBarrage - 1;
    sim.state.enemyArtilleryCooldown = 0;
    const tuning = CONFIG.enemyArtillery;
    const escalation = 1;
    const base = Math.min(tuning.maxChancePerSecond, tuning.chancePerWave * escalation) / CONFIG.tickRate;
    const boosted = Math.min(tuning.counterBattery.maxChancePerSecond, Math.min(tuning.maxChancePerSecond, tuning.chancePerWave * escalation) * tuning.counterBattery.chanceMult) / CONFIG.tickRate;
    let seed = 1;
    while (true) {
      const roll = rngNext({ s: seed });
      if (roll >= base && roll < boosted) break;
      seed++;
    }
    const spy = vi.spyOn(sim, 'fireEnemyBarrage').mockReturnValue([]);
    sim.state.enemyArtilleryRng = { s: seed };
    sim.step();
    expect(spy).not.toHaveBeenCalled();
    sim.state.enemyArtilleryCooldown = 0;
    sim.state.enemyArtilleryExposedUntil = sim.state.ticks + 1000;
    sim.state.enemyArtilleryRng = { s: seed };
    sim.step();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('saves and validates the counter-battery window', () => {
    const { sim } = fixture();
    sim.state.enemyArtilleryExposedUntil = 12345;
    const checked = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    if ('error' in checked) throw new Error(checked.error);
    expect(Simulation.fromSnapshot(checked.snap).state.enemyArtilleryExposedUntil).toBe(12345);
    const bad = JSON.parse(JSON.stringify(sim.snapshot())); bad.enemyArtilleryExposedUntil = -1;
    expect(validateSnapshot(bad)).toMatchObject({ error: 'Corrupt enemy counter-battery window.' });
  });
});
