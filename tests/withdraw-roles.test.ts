import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';
import { getContent } from '../src/content/validate';
import { validateSnapshot } from '../src/persistence';
import { Simulation } from '../src/simulation/simulation';
import { generateTerrain } from '../src/simulation/terrain';
import type { FriendlyRole, Unit } from '../src/simulation/types';

function fixture() {
  const data = generateTerrain(42, false, 2);
  data.kinds.fill(0); data.terrain.blocked.fill(0);
  data.terrain.baseBlocked = new Uint8Array(data.terrain.blocked.length);
  data.terrain.elevation = undefined; data.buildings = [];
  data.zones = { river: null, bridges: [], rapids: [], mud: [] };
  const sim = new Simulation(42, undefined, data, false);
  sim.state.units = [];
  sim.state.points = 1000;
  sim.state.scheduler.prepTicksLeft = 100_000;
  return sim;
}

function expectValidSave(sim: Simulation): void {
  const checked = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
  if ('error' in checked) throw new Error(checked.error);
  Simulation.fromSnapshot(checked.snap);
}

function withdraw(sim: Simulation, unit: Unit) {
  return sim.command({ type: 'withdraw', unitId: unit.id });
}

describe('soldier withdrawal across roles', () => {
  it.each(Object.keys(getContent().friendly) as FriendlyRole[])('withdraws a %s and keeps a valid save', (role) => {
    const sim = fixture();
    const target = sim.spawnFriendly(role, { x: 300, y: 500 });
    sim.spawnFriendly('rifleman', { x: 340, y: 500 });
    expect(withdraw(sim, target)).toEqual({ ok: true });
    expect(sim.state.units.some((unit) => unit.id === target.id)).toBe(false);
    expectValidSave(sim);
  });

  it('withdraws every role from a mixed squad one by one until the last soldier remains', () => {
    const sim = fixture();
    const roles = Object.keys(getContent().friendly) as FriendlyRole[];
    const units = roles.map((role, index) => sim.spawnFriendly(role, { x: 180 + (index % 6) * 70, y: 420 + Math.floor(index / 6) * 60 }));
    for (const unit of units.slice(0, -1)) {
      expect(withdraw(sim, unit), unit.role).toEqual({ ok: true });
      expectValidSave(sim);
    }
    expect(sim.state.units).toHaveLength(1);
    expect(withdraw(sim, units.at(-1)!)).toEqual({ ok: false, reason: 'Keep at least one soldier in the squad.' });
    expectValidSave(sim);
  });

  it('unloads passengers when the Jeep Transport is withdrawn, and unlinks a withdrawn passenger', () => {
    const sim = fixture();
    const jeep = sim.spawnFriendly('jeep_transport', { x: 300, y: 500 });
    const riders = ['rifleman', 'medic', 'engineer', 'scout'].map((role, index) => sim.spawnFriendly(role as FriendlyRole, { x: 310 + index * 10, y: 500 }));
    sim.spawnFriendly('rifleman', { x: 500, y: 500 });
    expect(sim.command({ type: 'boardTransport', transportId: jeep.id, unitIds: riders.map((unit) => unit.id) })).toEqual({ ok: true });
    expect(riders.every((unit) => unit.aboardJeepId === jeep.id)).toBe(true);

    expect(withdraw(sim, riders[0]!)).toEqual({ ok: true });
    expect(jeep.jeepPassengers).not.toContain(riders[0]!.id);
    expectValidSave(sim);

    expect(withdraw(sim, jeep)).toEqual({ ok: true });
    for (const rider of riders.slice(1)) {
      expect(rider.aboardJeepId).toBeUndefined();
      expect(sim.state.units.some((unit) => unit.id === rider.id)).toBe(true);
    }
    expectValidSave(sim);
    sim.step();
    expectValidSave(sim);
  });

  it('clears queued support requests and active role duty when their soldier is withdrawn', () => {
    const sim = fixture();
    const medic = sim.spawnFriendly('medic', { x: 300, y: 500 });
    const patient = sim.spawnFriendly('rifleman', { x: 320, y: 500 });
    const officer = sim.spawnFriendly('officer', { x: 340, y: 500 });
    const scout = sim.spawnFriendly('scout', { x: 360, y: 500 });
    const supply = sim.spawnFriendly('supply_officer', { x: 380, y: 500 });
    const mg = sim.spawnFriendly('mg', { x: 400, y: 500 });
    const engineer = sim.spawnFriendly('engineer', { x: 420, y: 500 });
    const atGun = sim.spawnFriendly('at_gun', { x: 440, y: 500 });
    sim.spawnFriendly('rifleman', { x: 500, y: 500 });

    patient.health = 40;
    medic.medicalTargetId = patient.id;
    sim.state.medicalQueue = [patient.id];
    patient.grenades = 0;
    supply.supplyTargetId = patient.id;
    patient.comfortItem = 'poncho';
    sim.state.comfortSupplyQueue = [patient.id, officer.id];
    sim.state.grenadeSupplyQueue = [patient.id];
    scout.roleDuty = { kind: 'observe', origin: { ...scout.pos }, ticksRemaining: 0, stock: 0 };
    scout.scoutReports = [{ unitId: 99, role: 'rifle', pos: { x: 300, y: 200 }, tick: 0 }];
    officer.roleDuty = { kind: 'rally', origin: { ...officer.pos }, ticksRemaining: 120, stock: 0 };
    mg.roleDuty = { kind: 'suppress', origin: { ...mg.pos }, ticksRemaining: 120, stock: 0, target: { x: 300, y: 300 } };
    atGun.deployment = { ticks: 10, facing: 0, packingTicks: 0 };

    expect(sim.command({ type: 'sandbag', pos: { x: 480, y: 500 } }).ok).toBe(true);
    expect(sim.state.constructionSites.some((site) => site.builderId === engineer.id)).toBe(true);

    for (const unit of [medic, patient, officer, scout, supply, mg, engineer, atGun]) {
      expect(withdraw(sim, unit), unit.role).toEqual({ ok: true });
      expectValidSave(sim);
      sim.step();
      expectValidSave(sim);
    }
    expect(sim.state.medicalQueue).not.toContain(patient.id);
    expect(sim.state.comfortSupplyQueue).not.toContain(patient.id);
    expect(sim.state.comfortSupplyQueue).not.toContain(officer.id);
    expect(sim.state.grenadeSupplyQueue).not.toContain(patient.id);
    expect(sim.state.constructionSites).toHaveLength(0);
    expect(CONFIG.tickRate).toBeGreaterThan(0);
  });
});
