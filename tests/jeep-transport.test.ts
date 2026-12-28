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
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [manual.id], dropoff: 3 }).ok).toBe(false);
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [manual.id], dropoff: 2 }).ok).toBe(true);
    expect(sim.command({ type: 'boardTransport', transportId: jeep.id, unitIds: [manual.id] }).ok).toBe(true);
    expect(manual.aboardJeepId).toBe(jeep.id);
  });

  it('automatically picks up selected infantry inside any route zone and drops each group inside its numbered zone', () => {
    const sim = fixture();
    const radius = CONFIG.jeepTransport.routeZoneRadius;
    const jeep = sim.spawnFriendly('jeep_transport', { x: 300, y: 620 });
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 400, y: 620 }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 620, y: 620 } }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 620, y: 460 } }).ok).toBe(true);
    const drop1 = jeep.jeepRoute!.dropoffs[0]!;
    const drop2 = jeep.jeepRoute!.dropoffs[1]!;
    const drop3 = jeep.jeepRoute!.dropoffs[2]!;

    const riderA = sim.spawnFriendly('rifleman', { x: drop1.pos.x - 12, y: drop1.pos.y });
    const riderB = sim.spawnFriendly('rifleman', { x: drop1.pos.x + 12, y: drop1.pos.y });
    riderB.pinned = true; riderB.suppression = CONFIG.suppression.pinThreshold;
    const riderC = sim.spawnFriendly('rifleman', { x: drop1.pos.x, y: drop1.pos.y - 12 });
    const unconfirmed = sim.spawnFriendly('rifleman', { x: drop1.pos.x, y: drop1.pos.y + 12 });
    const hopOn = sim.spawnFriendly('rifleman', { x: drop2.pos.x + 8, y: drop2.pos.y });
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [riderA.id, riderB.id], dropoff: 2 }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [riderC.id], dropoff: 3 }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [hopOn.id], dropoff: 3 }).ok).toBe(true);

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
    expect(Math.hypot(riderA.pos.x - drop2.pos.x, riderA.pos.y - drop2.pos.y)).toBeLessThanOrEqual(radius + 0.001);
    expect(Math.hypot(riderB.pos.x - drop2.pos.x, riderB.pos.y - drop2.pos.y)).toBeLessThanOrEqual(radius + 0.001);
    expect(riderA.jeepDropoff).toBe(2);
    expect(riderB.jeepDropoff).toBe(2);
    // A soldier waiting in drop-off zone D2 can hop on and ride to D3.
    expect(hopOn.aboardJeepId).toBe(jeep.id);

    expect(runUntil(() => riderC.aboardJeepId === undefined && hopOn.aboardJeepId === undefined)).toBe(true);
    expect(Math.hypot(riderC.pos.x - drop3.pos.x, riderC.pos.y - drop3.pos.y)).toBeLessThanOrEqual(radius + 0.001);
    expect(Math.hypot(hopOn.pos.x - drop3.pos.x, hopOn.pos.y - drop3.pos.y)).toBeLessThanOrEqual(radius + 0.001);
    expect(jeep.jeepPassengers).toEqual([]);
    expect(unconfirmed.aboardJeepId).toBeUndefined();

    // With an active route the Jeep loops continuously through every zone without stopping.
    let stationaryRun = 0, maxStationary = 0, visitedDrop1 = false, visitedDrop2 = false, visitedDrop3 = false;
    let previous = { ...jeep.pos };
    for (let tick = 0; tick < 400; tick++) {
      sim.step();
      const moved = Math.hypot(jeep.pos.x - previous.x, jeep.pos.y - previous.y);
      if (moved < 0.001) maxStationary = Math.max(maxStationary, ++stationaryRun);
      else stationaryRun = 0;
      previous = { ...jeep.pos };
      if (Math.hypot(jeep.pos.x - drop1.pos.x, jeep.pos.y - drop1.pos.y) <= radius) visitedDrop1 = true;
      if (Math.hypot(jeep.pos.x - drop2.pos.x, jeep.pos.y - drop2.pos.y) <= radius) visitedDrop2 = true;
      if (Math.hypot(jeep.pos.x - drop3.pos.x, jeep.pos.y - drop3.pos.y) <= radius) visitedDrop3 = true;
    }
    expect(maxStationary).toBeLessThanOrEqual(2);
    expect(visitedDrop1 && visitedDrop2 && visitedDrop3).toBe(true);
  });

  it('saves, restores, and validates Jeep routes and drop-off selections', () => {
    const sim = fixture();
    const radius = CONFIG.jeepTransport.routeZoneRadius;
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
    expect(restoredJeep.jeepRoute?.dropoffs).toHaveLength(2);
    expect(restored.state.units.find((unit) => unit.id === soldier.id)?.jeepDropoff).toBe(1);

    const badRoute = structuredClone(sim.snapshot()) as any;
    badRoute.units.find((unit: any) => unit.id === jeep.id).jeepRoute.dropoffIndex = 99;
    expect('error' in validateSnapshot(badRoute)).toBe(true);
    const badDropoff = structuredClone(sim.snapshot()) as any;
    badDropoff.units.find((unit: any) => unit.id === soldier.id).jeepDropoff = 99;
    expect('error' in validateSnapshot(badDropoff)).toBe(true);

    // v37 placed a separate pickup zone; loading converts it into a numbered route zone.
    const legacy = structuredClone(sim.snapshot()) as any;
    legacy.schemaVersion = 37;
    const legacyJeep = legacy.units.find((unit: any) => unit.id === jeep.id);
    const legacyZones = legacyJeep.jeepRoute.dropoffs;
    legacyJeep.jeepRoute = { pickup: { pos: { x: 200, y: 300 }, radius: radius }, dropoffs: [legacyZones[0]], phase: 'pickup', dropoffIndex: 0, dwellTicks: 0 };
    const migrated = validateSnapshot(legacy);
    expect('snap' in migrated).toBe(true);
    if ('snap' in migrated) {
      const migratedJeep = migrated.snap.units.find((unit) => unit.id === jeep.id)!;
      expect(migratedJeep.jeepRoute?.dropoffs).toHaveLength(2);
      expect(migratedJeep.jeepRoute?.dropoffs[1]?.pos).toEqual({ x: 200, y: 300 });
    }
  });

  it('warns once when a numbered route zone is unreachable instead of silently stopping the loop', () => {
    const sim = fixture();
    const jeep = sim.spawnFriendly('jeep_transport', { x: 300, y: 620 });
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 400, y: 620 }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 620, y: 620 } }).ok).toBe(true);
    const target = jeep.jeepRoute!.dropoffs[1]!;
    const terrain = sim.state.terrain, cell = terrain.cell;
    const col = Math.floor(target.pos.x / cell), row = Math.floor(target.pos.y / cell);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const c = col + dx, r = row + dy;
      if (c < 0 || r < 0 || c >= terrain.cols || r >= terrain.rows) continue;
      const index = r * terrain.cols + c;
      terrain.blocked[index] = 1;
      if (terrain.baseBlocked) terrain.baseBlocked[index] = 1;
    }
    const warnings: Array<{ type: string; unitId?: number; zoneIndex?: number }> = [];
    for (let tick = 0; tick < 300; tick++) {
      for (const event of sim.step()) {
        if (event.type === 'jeepRouteUnreachable') warnings.push(event);
      }
    }
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ type: 'jeepRouteUnreachable', unitId: jeep.id, zoneIndex: 1 });
  });

  it('warns when a zone center is blocked and the nearest passable substitute is outside the zone', () => {
    const sim = fixture();
    const jeep = sim.spawnFriendly('jeep_transport', { x: 300, y: 620 });
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 400, y: 620 }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 620, y: 620 } }).ok).toBe(true);
    const target = jeep.jeepRoute!.dropoffs[1]!;
    const terrain = sim.state.terrain, cell = terrain.cell;
    for (let row = 0; row < terrain.rows; row++) for (let col = 0; col < terrain.cols; col++) {
      const point = { x: (col + .5) * cell, y: (row + .5) * cell };
      if (Math.hypot(point.x - target.pos.x, point.y - target.pos.y) > target.radius + cell * .75) continue;
      const index = row * terrain.cols + col;
      terrain.blocked[index] = 1;
      if (terrain.baseBlocked) terrain.baseBlocked[index] = 1;
    }
    const warnings: Array<{ type: string; unitId?: number; zoneIndex?: number }> = [];
    for (let tick = 0; tick < 300; tick++) {
      for (const event of sim.step()) if (event.type === 'jeepRouteUnreachable') warnings.push(event);
    }
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ type: 'jeepRouteUnreachable', unitId: jeep.id, zoneIndex: 1 });
  });

  it('keeps the route moving when the zone center is blocked but a passable cell remains inside the zone', () => {
    const sim = fixture();
    const jeep = sim.spawnFriendly('jeep_transport', { x: 300, y: 620 });
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 400, y: 620 }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: 620, y: 620 } }).ok).toBe(true);
    const target = jeep.jeepRoute!.dropoffs[1]!;
    const terrain = sim.state.terrain, cell = terrain.cell;
    const col = Math.floor(target.pos.x / cell), row = Math.floor(target.pos.y / cell);
    const centerIndex = row * terrain.cols + col;
    terrain.blocked[centerIndex] = 1;
    if (terrain.baseBlocked) terrain.baseBlocked[centerIndex] = 1;
    let visited = false;
    const warnings: string[] = [];
    for (let tick = 0; tick < 300; tick++) {
      for (const event of sim.step()) if (event.type === 'jeepRouteUnreachable') warnings.push(event.type);
      if (Math.hypot(jeep.pos.x - target.pos.x, jeep.pos.y - target.pos.y) <= target.radius) visited = true;
    }
    expect(visited).toBe(true);
    expect(warnings).toHaveLength(0);
  });

  it('routes an autonomous medic over an active Jeep route when that is faster than walking', () => {
    const sim = fixture();
    const left = 180, right = CONFIG.field.width - 180, y = 620;
    const jeep = sim.spawnFriendly('jeep_transport', { x: left, y });
    const medic = sim.spawnFriendly('medic', { x: left, y });
    const patient = sim.spawnFriendly('rifleman', { x: right, y });
    patient.health = 40;
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: left, y }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: right, y } }).ok).toBe(true);
    expect(sim.command({ type: 'callMedic', unitId: patient.id }).ok).toBe(true);
    expect(medic.medicalTargetId).toBe(patient.id);
    expect(medic.jeepDropoff).toBe(2);

    let rode = false;
    for (let tick = 0; tick < 900 && patient.health < 100; tick++) {
      sim.step();
      if (medic.aboardJeepId === jeep.id) rode = true;
    }
    expect(rode).toBe(true);
    expect(patient.health).toBe(100);
    expect(medic.aboardJeepId).toBeUndefined();
    expect(medic.jeepDropoff).toBeUndefined();
  });

  it('routes an autonomous supply officer over an active Jeep route when that is faster than walking', () => {
    const sim = fixture();
    const left = 180, right = CONFIG.field.width - 180, y = 620;
    const jeep = sim.spawnFriendly('jeep_transport', { x: left, y });
    const officer = sim.spawnFriendly('supply_officer', { x: left, y });
    const recipient = sim.spawnFriendly('rifleman', { x: right, y });
    recipient.grenades = 0;
    const full = getContent().friendly.rifleman.grenades ?? 0;
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: left, y }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: right, y } }).ok).toBe(true);
    expect(sim.command({ type: 'callGrenadeSupplies', unitId: recipient.id }).ok).toBe(true);
    expect(officer.supplyTargetId).toBe(recipient.id);
    expect(officer.jeepDropoff).toBe(2);

    let rode = false;
    for (let tick = 0; tick < 1200 && recipient.grenades < full; tick++) {
      sim.step();
      if (officer.aboardJeepId === jeep.id) rode = true;
    }
    expect(rode).toBe(true);
    expect(recipient.grenades).toBe(full);
    expect(officer.supplyTargetId).toBeUndefined();
    expect(officer.aboardJeepId).toBeUndefined();
    expect(officer.jeepDropoff).toBeUndefined();
  });

  it('leaves autonomous support walking when the Jeep route would be slower', () => {
    const sim = fixture();
    const left = 180, right = CONFIG.field.width - 180, y = 620;
    const jeep = sim.spawnFriendly('jeep_transport', { x: right, y });
    const medic = sim.spawnFriendly('medic', { x: left, y });
    const patient = sim.spawnFriendly('rifleman', { x: left + 70, y });
    const officer = sim.spawnFriendly('supply_officer', { x: left, y: y - 24 });
    const recipient = sim.spawnFriendly('rifleman', { x: left + 70, y: y - 24 });
    patient.health = 40;
    recipient.grenades = 0;
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: left, y }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: right, y } }).ok).toBe(true);
    expect(sim.command({ type: 'callMedic', unitId: patient.id }).ok).toBe(true);
    expect(sim.command({ type: 'callGrenadeSupplies', unitId: recipient.id }).ok).toBe(true);
    expect(medic.jeepDropoff).toBeUndefined();
    expect(officer.jeepDropoff).toBeUndefined();
    expect(medic.aboardJeepId).toBeUndefined();
    expect(officer.aboardJeepId).toBeUndefined();
    for (let tick = 0; tick < 240; tick++) {
      sim.step();
      expect(medic.aboardJeepId).toBeUndefined();
      expect(officer.aboardJeepId).toBeUndefined();
    }
    expect(patient.health).toBeGreaterThan(40);
    expect(recipient.grenades).toBeGreaterThan(0);
  });

  it('boards an autonomous support rider only on the planned Jeep and pickup zone', () => {
    const sim = fixture();
    const left = 180, right = CONFIG.field.width - 260, y = 620;
    const wrongJeep = sim.spawnFriendly('jeep_transport', { x: left, y });
    const rightJeep = sim.spawnFriendly('jeep_transport', { x: left, y });
    const medic = sim.spawnFriendly('medic', { x: left, y });
    const patient = sim.spawnFriendly('rifleman', { x: right, y });
    patient.health = 40;
    expect(sim.command({ type: 'setJeepRouteZone', transportId: wrongJeep.id, pos: { x: left, y }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: wrongJeep.id, pos: { x: left, y: y - 280 } }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: rightJeep.id, pos: { x: left, y }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: rightJeep.id, pos: { x: right, y } }).ok).toBe(true);
    expect(sim.command({ type: 'callMedic', unitId: patient.id }).ok).toBe(true);
    expect(medic.jeepDropoff).toBe(2);
    let rode: number | null = null;
    for (let tick = 0; tick < 1000 && patient.health < 100; tick++) {
      sim.step();
      if (medic.aboardJeepId !== undefined) rode ??= medic.aboardJeepId;
    }
    expect(rode).toBe(rightJeep.id);
    expect(patient.health).toBe(100);
    expect(medic.aboardJeepId).toBeUndefined();
  });

  it('walks autonomous support instead of waiting forever for a full Jeep', () => {
    const sim = fixture();
    const left = 180, right = CONFIG.field.width - 260, y = 620;
    const jeep = sim.spawnFriendly('jeep_transport', { x: left, y });
    const passengers = Array.from({ length: 4 }, (_, index) =>
      sim.spawnFriendly('rifleman', { x: left + (index - 1.5) * 8, y }));
    expect(sim.command({ type: 'boardTransport', transportId: jeep.id, unitIds: passengers.map((unit) => unit.id) }).ok).toBe(true);
    expect(jeep.jeepPassengers).toHaveLength(4);
    const medic = sim.spawnFriendly('medic', { x: left, y });
    const patient = sim.spawnFriendly('rifleman', { x: right, y });
    patient.health = 80;
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: left, y }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: right, y } }).ok).toBe(true);
    expect(sim.command({ type: 'callMedic', unitId: patient.id }).ok).toBe(true);
    expect(medic.jeepDropoff).toBeUndefined();
    let boarded = false;
    for (let tick = 0; tick < 1000 && patient.health < 100; tick++) {
      sim.step();
      if (medic.aboardJeepId === jeep.id) boarded = true;
    }
    expect(boarded).toBe(false);
    expect(patient.health).toBe(100);
  });

  it('clears a restored automatic drop-off after the Jeep ride and treatment', () => {
    const sim = fixture();
    const left = 180, right = CONFIG.field.width - 260, y = 620;
    const jeep = sim.spawnFriendly('jeep_transport', { x: left, y });
    const medic = sim.spawnFriendly('medic', { x: left, y });
    const patient = sim.spawnFriendly('rifleman', { x: right, y });
    patient.health = 80;
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: left, y }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: right, y } }).ok).toBe(true);
    expect(sim.command({ type: 'callMedic', unitId: patient.id }).ok).toBe(true);
    for (let tick = 0; tick < 100 && medic.aboardJeepId !== jeep.id; tick++) sim.step();
    expect(medic.aboardJeepId).toBe(jeep.id);
    const checked = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    expect('snap' in checked).toBe(true);
    if (!('snap' in checked)) return;
    const restored = Simulation.fromSnapshot(checked.snap);
    const restoredMedic = restored.state.units.find((unit) => unit.id === medic.id)!;
    const restoredPatient = restored.state.units.find((unit) => unit.id === patient.id)!;
    expect(restoredMedic.jeepDropoff).toBe(2);
    for (let tick = 0; tick < 1000 && restoredPatient.health < 100; tick++) restored.step();
    expect(restoredPatient.health).toBe(100);
    expect(restoredMedic.aboardJeepId).toBeUndefined();
    expect(restoredMedic.jeepDropoff).toBeUndefined();
  });

  it('preserves manually selected drop-offs when idle support roles dismount', () => {
    const sim = fixture();
    const left = 180, right = CONFIG.field.width - 260, y = 620;
    const jeep = sim.spawnFriendly('jeep_transport', { x: left, y });
    const medic = sim.spawnFriendly('medic', { x: left, y });
    const officer = sim.spawnFriendly('supply_officer', { x: left, y });
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: left, y }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: right, y } }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [medic.id, officer.id], dropoff: 2 }).ok).toBe(true);
    let medicRode = false, officerRode = false;
    for (let tick = 0; tick < 700; tick++) {
      sim.step();
      if (medic.aboardJeepId === jeep.id) medicRode = true;
      if (officer.aboardJeepId === jeep.id) officerRode = true;
      if (medicRode && officerRode && medic.aboardJeepId === undefined && officer.aboardJeepId === undefined) break;
    }
    expect(medicRode).toBe(true);
    expect(officerRode).toBe(true);
    expect(medic.aboardJeepId).toBeUndefined();
    expect(officer.aboardJeepId).toBeUndefined();
    expect(medic.jeepDropoff).toBe(2);
    expect(officer.jeepDropoff).toBe(2);
  });

  it('reassesses autonomous support when another passenger takes the last seat', () => {
    const sim = fixture();
    const left = 180, right = CONFIG.field.width - 260, y = 620;
    const jeep = sim.spawnFriendly('jeep_transport', { x: left, y });
    const seated = Array.from({ length: 3 }, (_, index) =>
      sim.spawnFriendly('rifleman', { x: left + (index - 1) * 8, y }));
    expect(sim.command({ type: 'boardTransport', transportId: jeep.id, unitIds: seated.map((unit) => unit.id) }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: left, y }, reset: true }).ok).toBe(true);
    expect(sim.command({ type: 'setJeepRouteZone', transportId: jeep.id, pos: { x: right, y } }).ok).toBe(true);
    const rival = sim.spawnFriendly('rifleman', { x: left, y });
    const medic = sim.spawnFriendly('medic', { x: left + 10, y });
    const patient = sim.spawnFriendly('rifleman', { x: right, y });
    patient.health = 80;
    expect(sim.command({ type: 'callMedic', unitId: patient.id }).ok).toBe(true);
    expect(medic.jeepDropoff).toBe(2);
    expect(sim.command({ type: 'setJeepDropoff', unitIds: [rival.id], dropoff: 2 }).ok).toBe(true);
    let boarded = false;
    for (let tick = 0; tick < 1000 && patient.health < 100; tick++) {
      sim.step();
      if (medic.aboardJeepId === jeep.id) boarded = true;
    }
    expect(boarded).toBe(false);
    expect(patient.health).toBe(100);
  });
});
