import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';
import { validateSnapshot } from '../src/persistence';
import { BOND_WAVES, LEADER_WAVES, personality, recordWave, TRAITS } from '../src/simulation/personnel';
import { updatePsychology } from '../src/simulation/psychology';
import { Simulation } from '../src/simulation/simulation';
import type { SimSnapshot } from '../src/simulation/types';

function restore(snapshot: SimSnapshot) {
  const checked = validateSnapshot(JSON.parse(JSON.stringify(snapshot)));
  if ('error' in checked) throw new Error(checked.error);
  return Simulation.fromSnapshot(checked.snap);
}

function cross(sim: Simulation, secured = true) {
  const s = sim.state;
  s.sectorCaptured = secured;
  for (const u of s.units) if (u.team === 'friendly') u.pos.y = CONFIG.crossing.thresholdY;
  const map = s.mapNumber;
  sim.step();
  expect(s.mapNumber).toBe(map + 1);
}

describe('soldier attachment', () => {
  it('assigns every personality deterministically without consuming simulation randomness', () => {
    const sim = new Simulation(7);
    const before = sim.state.rng.s;
    const traits = Array.from({ length: 100 }, (_, id) => personality(7, id));
    expect(new Set(traits)).toEqual(new Set(Object.keys(TRAITS)));
    expect(personality(7, 14)).toBe(traits[14]);
    expect(sim.state.rng.s).toBe(before);
  });

  it('makes a stationary cautious soldier go prone under light pressure when shaken', () => {
    const sim = new Simulation(7);
    const soldier = sim.state.units[0]!;
    expect(personality(sim.state.baseTerrainSeed, soldier.id)).toBe('Cautious');
    soldier.morale = CONFIG.morale.shakenThreshold - 5;
    soldier.suppression = 5;
    sim.step();
    expect(soldier.stance).toBe('prone');
    soldier.morale = 100;
    sim.step();
    expect(soldier.stance).toBe('crouching');
  });

  it('uses personality to change panic and retreat responses', () => {
    const sim = new Simulation(7);
    const [soldier, ally] = sim.state.units;
    sim.state.units = [soldier!, ally!];
    const reaction = (trait: keyof typeof TRAITS, targeting = false) => {
      const u = soldier!;
      while (personality(sim.state.baseTerrainSeed, u.id) !== trait) sim.state.baseTerrainSeed++;
      u.morale = 19; u.suppression = 11; u.panicTicks = 0;
      u.targetId = targeting ? 99 : null;
      ally!.panicTicks = 5;
      updatePsychology(sim.state, sim.orders, () => true);
      return { panicked: !!u.panicTicks, morale: u.morale };
    };
    expect(reaction('Brave').panicked).toBe(false);
    expect(reaction('Aggressive').panicked).toBe(true);
    expect(reaction('Aggressive', true).panicked).toBe(false);
    expect(reaction('Dependable').morale).toBeGreaterThan(reaction('Nervous').morale);
  });

  it('promotes by XP or service without changing role, rank or specialization', () => {
    const sim = new Simulation(7);
    const a = sim.state.units[0]!, b = sim.state.units[1]!;
    const promote = (unitId: number) => sim.command({ type: 'promote', unitId }).ok;
    expect(promote(a.id)).toBe(false);
    a.xp = CONFIG.automaticSupport.unlockXp;
    a.specialization = 'steadyAim';
    expect(promote(a.id)).toBe(true);
    expect(promote(a.id)).toBe(false);
    expect(a).toMatchObject({ role: 'rifleman', xp: 3, specialization: 'steadyAim', squadLeader: true });
    b.wavesServed = LEADER_WAVES;
    expect(promote(b.id)).toBe(true);
    expect(restore(sim.snapshot()).state.units[1]!.squadLeader).toBe(true);
    const truck = sim.spawnFriendly('gun_truck', { x: 300, y: 600 });
    truck.xp = 10;
    expect(promote(truck.id)).toBe(false);
    sim.spawnEnemy('rifle', { x: 360, y: 200 });
    expect(promote(sim.state.units.at(-1)!.id)).toBe(false);
  });

  it('builds bonds only on nearby wave clears and preserves them across maps and saves', () => {
    const sim = new Simulation(7);
    const s = sim.state, a = s.units[0]!, b = s.units[1]!, far = s.units[2]!;
    s.units = [a, b, far];
    for (let i = 0; i < BOND_WAVES; i++) {
      s.scheduler.phase = 'active'; s.scheduler.rewardGranted = false;
      sim.step();
    }
    expect(s.personnel!.bonds).toContainEqual({ first: a.id, second: b.id, waves: BOND_WAVES });
    expect(s.personnel!.bonds.some(pair => pair.first === a.id && pair.second === far.id)).toBe(false);
    expect(a.wavesServed).toBe(BOND_WAVES);
    cross(sim);
    const restored = restore(sim.snapshot());
    expect(restored.state.personnel).toEqual(s.personnel);
    expect(restored.command({ type: 'withdraw', unitId: b.id }).ok).toBe(true);
    expect(restored.state.personnel!.bonds).toEqual([]);
    expect(restored.state.personnel!.memorial).toEqual([]);
  });

  it('friends steady shaken soldiers and a steady leader helps nearby recruits', () => {
    const sim = new Simulation(7);
    const a = sim.state.units[0]!, b = sim.state.units[1]!;
    sim.state.units = [a, b];
    const morale = () => {
      a.morale = 30;
      updatePsychology(sim.state, sim.orders, () => true);
      return a.morale;
    };
    expect(morale()).toBe(30);
    for (let i = 0; i < LEADER_WAVES; i++) recordWave(sim.state);
    const withFriend = morale();
    expect(withFriend).toBeGreaterThan(30);
    sim.command({ type: 'promote', unitId: b.id });
    expect(morale()).toBeGreaterThan(withFriend);
    a.xp = CONFIG.automaticSupport.unlockXp;
    expect(morale()).toBe(withFriend);
    b.pinned = true;
    expect(morale()).toBe(30);
  });

  it('reserves a hospital slot, survives Continue and returns after a secured sector', () => {
    const sim = new Simulation(7);
    const patient = sim.state.units[0]!;
    patient.health = 25; patient.xp = 4;
    sim.command({ type: 'promote', unitId: patient.id });
    cross(sim);
    expect(sim.state.units).not.toContain(patient);
    expect(sim.state.personnel!.recovering).toEqual([patient]);
    expect(sim.claimSectorSupply('points').ok).toBe(true);
    const restored = restore(sim.snapshot());
    cross(restored, false);
    expect(restored.state.personnel!.recovering).toHaveLength(1);
    while (restored.state.units.length < CONFIG.caps.friendly - 1) restored.spawnFriendly('rifleman', { x: 460, y: 600 });
    restored.state.points = 100;
    expect(restored.command({ type: 'recruit', role: 'medic', pos: { x: 400, y: 610 } }).ok).toBe(false);
    cross(restored);
    expect(restored.state.personnel!.recovering).toEqual([]);
    expect(restored.state.units).toHaveLength(CONFIG.caps.friendly);
    expect(restored.state.units.find(u => u.id === patient.id)).toMatchObject({ health: 100, squadLeader: true, xp: 4 });
  });

  it('keeps one defender if all are critical and lets the medical cache return one patient early', () => {
    const sim = new Simulation(7);
    for (const unit of sim.state.units) unit.health = 10;
    cross(sim);
    expect(sim.state.units).toHaveLength(1);
    const patient = sim.state.personnel!.recovering[0]!;
    expect(sim.claimSectorSupply('medical', patient.id).ok).toBe(true);
    expect(sim.state.units).toContain(patient);
    expect(patient.health).toBe(10 + CONFIG.crossing.sectorSupplyHeal);
    expect(sim.state.personnel!.recovering).not.toContain(patient);
    expect(sim.claimSectorSupply('medical', patient.id).ok).toBe(false);
  });

  it('remembers a fallen leader once and removes their bonds', () => {
    const sim = new Simulation(7), s = sim.state;
    const a = s.units[0]!, b = s.units[1]!;
    a.xp = 4; a.kills = 2; a.service.healthRestored = 12;
    sim.command({ type: 'promote', unitId: a.id });
    for (let i = 0; i < BOND_WAVES; i++) recordWave(s);
    const before = b.morale;
    s.strikes.push({ id: s.nextEntityId++, pos: { ...a.pos }, landTick: 1, radius: 15, damage: 1000, suppressionAmount: 0 });
    sim.step(); sim.step();
    expect(b.morale).toBeLessThan(before - CONFIG.morale.nearbyCasualtyLoss);
    const records = restore(sim.snapshot()).state.personnel!;
    expect(records.memorial).toHaveLength(1);
    expect(records.memorial[0]).toMatchObject({ id: a.id, squadLeader: true, kills: 2, xp: 4, service: { healthRestored: 12 } });
    expect(records.bonds.some(pair => pair.first === a.id || pair.second === a.id)).toBe(false);
    const corrupt = sim.snapshot();
    corrupt.personnel!.memorial[0]!.service.healthRestored = -1;
    expect(validateSnapshot(corrupt)).toHaveProperty('error');
  });

  it('migrates old saves and rejects malformed or duplicate records', () => {
    const sim = new Simulation(7);
    const old = sim.snapshot();
    old.schemaVersion = 32;
    delete old.personnel;
    expect(restore(old).state.personnel).toEqual({ recovering: [], bonds: [], memorial: [] });
    recordWave(sim.state);
    const snapshot = sim.snapshot();
    snapshot.personnel!.bonds[0]!.waves = 99;
    expect(sim.state.personnel!.bonds[0]!.waves).toBe(1);
    expect(validateSnapshot(snapshot)).toHaveProperty('error');
    const bad = sim.snapshot();
    bad.personnel!.recovering.push(bad.units[0]!);
    expect(validateSnapshot(bad)).toHaveProperty('error');
    const invalid = sim.snapshot();
    invalid.units[0]!.squadLeader = true;
    expect(validateSnapshot(invalid)).toHaveProperty('error');
  });
});
