import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';
import { getContent } from '../src/content/validate';
import { isVehicle, targetIsValid } from '../src/simulation/combat';
import { isInfantry } from '../src/simulation/movement';
import { Simulation } from '../src/simulation/simulation';
import { generateTerrain } from '../src/simulation/terrain';
import { validateSnapshot } from '../src/persistence';
import type { Unit } from '../src/simulation/types';

function fixture() {
  const data = generateTerrain(2026, false, 2);
  data.terrain.blocked.fill(0); data.terrain.baseBlocked = new Uint8Array(data.terrain.blocked.length);
  data.kinds.fill(0); data.zones = { river: null, bridges: [], rapids: [], mud: [] };
  const sim = new Simulation(2026, undefined, data, false);
  sim.state.units = []; sim.state.points = 100;
  sim.state.scheduler.prepTicksLeft = 100_000;
  sim.state.weather = 'clear'; sim.state.weatherChangeTick = 100_000;
  return sim;
}

describe('Jeep Transport', () => {
  it('recruits as a fast, unarmed vehicle with four empty seats', () => {
    const sim = fixture();
    expect(sim.command({ type: 'recruit', role: 'jeep_transport', pos: { x: 480, y: 620 } }).ok).toBe(true);
    const jeep = sim.state.units.at(-1)!;
    expect(jeep.role).toBe('jeep_transport');
    expect(jeep.jeepPassengers).toEqual([]);
    expect(isVehicle(getContent(), jeep)).toBe(true);
    expect(isInfantry(jeep)).toBe(false);
    expect(CONFIG.costs.recruit.jeep_transport).toBe(16);
    expect(CONFIG.jeepTransport.capacity).toBe(4);
    expect(CONFIG.jeepTransport.roadSpeedMult).toBeGreaterThan(1);
    expect(getContent().friendly.jeep_transport.weapon).toBeNull();
  });

  it('moves substantially faster than walking infantry', () => {
    const sim = fixture();
    const jeep = sim.spawnFriendly('jeep_transport', { x: 400, y: 610 });
    const soldier = sim.spawnFriendly('rifleman', { x: 400, y: 660 });
    expect(sim.command({ type: 'move', unitId: jeep.id, pos: { x: 760, y: 610 } }).ok).toBe(true);
    expect(sim.command({ type: 'move', unitId: soldier.id, pos: { x: 760, y: 660 } }).ok).toBe(true);
    for (let tick = 0; tick < 60; tick++) sim.step();
    expect(jeep.pos.x - 400).toBeGreaterThan((soldier.pos.x - 400) * 2);
  });

  it('boards at most four nearby infantry, carries them while driving, and unloads them together', () => {
    const sim = fixture();
    const jeep = sim.spawnFriendly('jeep_transport', { x: 480, y: 620 });
    const squad = Array.from({ length: 5 }, (_, index) =>
      sim.spawnFriendly('rifleman', { x: 460 + index * 10, y: 610 }));
    const boarded = sim.command({ type: 'boardTransport', transportId: jeep.id, unitIds: squad.map((unit) => unit.id) });
    expect(boarded.ok).toBe(true);
    expect(jeep.jeepPassengers).toHaveLength(4);
    const aboard = squad.filter((unit) => unit.aboardJeepId === jeep.id);
    expect(aboard).toHaveLength(4);
    const outsider = squad.find((unit) => unit.aboardJeepId === undefined)!;
    expect(outsider).toBeDefined();

    // A second boarding order cannot exceed the four-seat capacity.
    expect(sim.command({ type: 'boardTransport', transportId: jeep.id, unitIds: [outsider.id] }).ok).toBe(false);

    // Passengers cannot receive separate movement orders while aboard.
    expect(sim.command({ type: 'move', unitId: aboard[0]!.id, pos: { x: 600, y: 600 } }).ok).toBe(false);

    expect(sim.command({ type: 'move', unitId: jeep.id, pos: { x: 740, y: 620 } }).ok).toBe(true);
    for (let tick = 0; tick < 40; tick++) sim.step();
    expect(jeep.pos.x).toBeGreaterThan(500);
    for (const passenger of aboard) expect(Math.hypot(passenger.pos.x - jeep.pos.x, passenger.pos.y - jeep.pos.y)).toBeLessThan(1);

    // Passengers stay hidden from combat targeting while riding.
    const enemy = { ...outsider, team: 'enemy', role: 'rifle', pos: { x: 480, y: 500 } } as Unit;
    expect(targetIsValid(getContent(), sim.state.terrain, sim.state.sandbags, enemy, aboard[0]!, getContent().weapons.rifle!, CONFIG, sim.state.trenches, sim.state.smokes)).toBe(false);

    const unloaded = sim.command({ type: 'unloadTransport', transportId: jeep.id });
    expect(unloaded.ok).toBe(true);
    expect(jeep.jeepPassengers).toEqual([]);
    expect(aboard.every((unit) => unit.aboardJeepId === undefined)).toBe(true);
    expect(new Set(aboard.map((unit) => `${Math.round(unit.pos.x)},${Math.round(unit.pos.y)}`)).size).toBe(4);
    for (const unit of aboard) expect(Math.hypot(unit.pos.x - jeep.pos.x, unit.pos.y - jeep.pos.y)).toBeLessThan(90);
    expect(sim.command({ type: 'unloadTransport', transportId: jeep.id }).ok).toBe(false);
  });

  it('ejects passengers safely when the Jeep is destroyed', () => {
    const sim = fixture();
    const jeep = sim.spawnFriendly('jeep_transport', { x: 480, y: 620 });
    const squad = Array.from({ length: 2 }, (_, index) => sim.spawnFriendly('rifleman', { x: 470 + index * 10, y: 610 }));
    expect(sim.command({ type: 'boardTransport', transportId: jeep.id, unitIds: squad.map((unit) => unit.id) }).ok).toBe(true);
    (sim as unknown as { killUnit(unit: Unit, killerId: number | null): void }).killUnit(jeep, null);
    expect(jeep.jeepPassengers).toEqual([]);
    for (const passenger of squad) {
      expect(passenger.dead).toBe(false);
      expect(passenger.aboardJeepId).toBeUndefined();
      expect(Math.hypot(passenger.pos.x - jeep.pos.x, passenger.pos.y - jeep.pos.y)).toBeLessThan(90);
    }
  });

  it('validates and restores passenger state through snapshots', () => {
    const sim = fixture();
    const jeep = sim.spawnFriendly('jeep_transport', { x: 480, y: 620 });
    const squad = Array.from({ length: 3 }, (_, index) => sim.spawnFriendly('rifleman', { x: 470 + index * 10, y: 610 }));
    expect(sim.command({ type: 'boardTransport', transportId: jeep.id, unitIds: squad.map((unit) => unit.id) }).ok).toBe(true);
    const snap = sim.snapshot();
    const checked = validateSnapshot(snap);
    expect('snap' in checked).toBe(true);
    if (!('snap' in checked)) return;
    const restored = Simulation.fromSnapshot(checked.snap);
    const restoredJeep = restored.state.units.find((unit) => unit.id === jeep.id)!;
    expect(restoredJeep.jeepPassengers).toEqual(jeep.jeepPassengers);
    for (const passenger of squad) {
      expect(restored.state.units.find((unit) => unit.id === passenger.id)?.aboardJeepId).toBe(jeep.id);
    }

    const corrupt = structuredClone(snap) as any;
    const corruptJeep = corrupt.units.find((unit: any) => unit.id === jeep.id);
    corruptJeep.jeepPassengers = [999, 999, 999, 999];
    const rejected = validateSnapshot(corrupt);
    expect('error' in rejected).toBe(true);
  });
});
