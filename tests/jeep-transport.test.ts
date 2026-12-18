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

  it('requires confirmed drop-off numbers and rejects invalid assignments', () => {
    const sim = fixture();
    const jeep = sim.spawnFriendly('jeep_transport', { x: 480, y: 620 });
    const a = sim.spawnFriendly('rifleman', { x: 470, y: 610 });
    const b = sim.spawnFriendly('rifleman', { x: 480, y: 610 });
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [a.id, b.id], dropoff: 2 }).ok).toBe(true);
    expect(a.jeepDropoff).toBe(2);
    expect(b.jeepDropoff).toBe(2);
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [a.id], dropoff: 0 }).ok).toBe(true);
    expect(a.jeepDropoff).toBeUndefined();
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [a.id], dropoff: CONFIG.jeepTransport.maxDropoffs + 1 }).ok).toBe(false);
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [jeep.id], dropoff: 1 }).ok).toBe(false);

    // Once a route is active, boarding requires a drop-off number that exists on the route.
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 480, y: 620 }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 660, y: 620 } }).ok).toBe(true);
    const manual = sim.spawnFriendly('rifleman', { x: 480, y: 620 });
    expect(sim.command({ type: 'boardTransport', transportId: jeep.id, unitIds: [manual.id] }).ok).toBe(false);
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [manual.id], dropoff: 1 }).ok).toBe(true);
    expect(sim.command({ type: 'boardTransport', transportId: jeep.id, unitIds: [manual.id] }).ok).toBe(true);
    expect(manual.aboardJeepId).toBe(jeep.id);
  });

  it('automatically picks up confirmed infantry inside the pickup zone and drops each group inside its numbered zone', () => {
    const sim = fixture();
    const radius = CONFIG.jeepTransport.routeZoneRadius;
    const jeep = sim.spawnFriendly('jeep_transport', { x: 300, y: 620 });
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 400, y: 620 }, reset: true }).ok).toBe(true);
    const pickup = jeep.jeepRoute!.pickup;
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 620, y: 620 } }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 620, y: 460 } }).ok).toBe(true);
    const drop1 = jeep.jeepRoute!.dropoffs[0]!;
    const drop2 = jeep.jeepRoute!.dropoffs[1]!;

    const riderA = sim.spawnFriendly('rifleman', { x: pickup.pos.x - 12, y: pickup.pos.y });
    const riderB = sim.spawnFriendly('rifleman', { x: pickup.pos.x + 12, y: pickup.pos.y });
    const riderC = sim.spawnFriendly('rifleman', { x: pickup.pos.x, y: pickup.pos.y - 12 });
    const unconfirmed = sim.spawnFriendly('rifleman', { x: pickup.pos.x, y: pickup.pos.y + 12 });
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [riderA.id, riderB.id], dropoff: 1 }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [riderC.id], dropoff: 2 }).ok).toBe(true);

    const runUntil = (predicate: () => boolean, maxTicks = 2000): boolean => {
      for (let tick = 0; tick < maxTicks; tick++) {
        if (predicate()) return true;
        sim.step();
      }
      return predicate();
    };

    expect(runUntil(() => jeep.jeepPassengers?.length === 3)).toBe(true);
    expect(riderA.aboardJeepId).toBe(jeep.id);
    expect(riderB.aboardJeepId).toBe(jeep.id);
    expect(riderC.aboardJeepId).toBe(jeep.id);
    expect(unconfirmed.aboardJeepId).toBeUndefined();

    expect(runUntil(() => riderA.aboardJeepId === undefined && riderB.aboardJeepId === undefined
      && riderC.aboardJeepId === jeep.id)).toBe(true);
    expect(Math.hypot(riderA.pos.x - drop1.pos.x, riderA.pos.y - drop1.pos.y)).toBeLessThanOrEqual(radius + 0.001);
    expect(Math.hypot(riderB.pos.x - drop1.pos.x, riderB.pos.y - drop1.pos.y)).toBeLessThanOrEqual(radius + 0.001);
    expect(riderA.jeepDropoff).toBe(1);
    expect(riderB.jeepDropoff).toBe(1);

    expect(runUntil(() => riderC.aboardJeepId === undefined)).toBe(true);
    expect(Math.hypot(riderC.pos.x - drop2.pos.x, riderC.pos.y - drop2.pos.y)).toBeLessThanOrEqual(radius + 0.001);
    expect(jeep.jeepPassengers).toEqual([]);
    expect(unconfirmed.aboardJeepId).toBeUndefined();
    expect(runUntil(() => Math.hypot(jeep.pos.x - pickup.pos.x, jeep.pos.y - pickup.pos.y) <= 6)).toBe(true);
    expect(jeep.jeepRoute?.phase).toBe('pickup');
  });

  it('saves, restores, and validates Jeep routes and drop-off confirmations', () => {
    const sim = fixture();
    const jeep = sim.spawnFriendly('jeep_transport', { x: 480, y: 620 });
    const soldier = sim.spawnFriendly('rifleman', { x: 470, y: 610 });
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 480, y: 620 }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 650, y: 620 } }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [soldier.id], dropoff: 1 }).ok).toBe(true);
    const checked = validateSnapshot(sim.snapshot());
    expect('snap' in checked).toBe(true);
    if (!('snap' in checked)) return;
    const restored = Simulation.fromSnapshot(checked.snap);
    const restoredJeep = restored.state.units.find((unit) => unit.id === jeep.id)!;
    expect(restoredJeep.jeepRoute?.dropoffs).toHaveLength(1);
    expect(restored.state.units.find((unit) => unit.id === soldier.id)?.jeepDropoff).toBe(1);

    const badRoute = structuredClone(sim.snapshot()) as any;
    badRoute.units.find((unit: any) => unit.id === jeep.id).jeepRoute.phase = 'nowhere';
    expect('error' in validateSnapshot(badRoute)).toBe(true);
    const badDropoff = structuredClone(sim.snapshot()) as any;
    badDropoff.units.find((unit: any) => unit.id === soldier.id).jeepDropoff = 99;
    expect('error' in validateSnapshot(badDropoff)).toBe(true);
  });
});
