import { expect, it } from 'vitest';
import { CONFIG } from '../src/content/config';
import { validateSnapshot } from '../src/persistence';
import { Simulation } from '../src/simulation/simulation';
import { adaptationIntel, previewEnemyAdaptation, recordEnemyKillZone, scanEnemyDefenses } from '../src/simulation/enemy-adaptation';
import { afterActionReport, archiveSectorDebrief, beginSectorDebrief, finalizeSectorDebrief, recordDebriefDamage, recordDebriefEvent, recordDebriefMineDetonated, recordDebriefOrder, recordDebriefPoints, recordDebriefRefund, recordDebriefShot, recordDebriefSuppression, recordDebriefWireLost } from '../src/simulation/debrief';
import type { SimEvent } from '../src/simulation/types';
import { buildSpawnQueue } from '../src/simulation/waves';
import { BattlePaceHud } from '../src/ui/battle-pace';

function addDefense(sim: Simulation, kind: 'sandbag' | 'trench' | 'bunker' | 'wire' | 'mine' | 'bridge', x: number, y = 360) {
  const s = sim.state;
  const id = s.nextEntityId++;
  const pos = { x, y };
  if (kind === 'sandbag') s.sandbags.push({ id, pos, health: 100 });
  else if (kind === 'trench') s.trenches.push({ id, pos, health: 100 });
  else if (kind === 'bunker') s.bunkers.push({ id, pos, health: 100 });
  else if (kind === 'wire') s.barbedWire.push({ id, pos, cutTicks: 0 });
  else if (kind === 'mine') s.mines.push({ id, pos, kind: 'ap', armed: true });
  else s.builtBridges.push({ id, pos, axis: 'horizontal', halfWidth: 16, halfLength: 22 });
}

it('leaves the captured reference path untouched when no field works have been observed', () => {
  const sim = new Simulation(7);
  const s = sim.state;
  s.scheduler.waveIndex = 1;
  recordEnemyKillZone(s, { x: 100, y: 300 }, 5);
  expect(s.enemyAdaptation).toBeUndefined();
  expect(previewEnemyAdaptation(s)).toBeUndefined();
  expect(adaptationIntel(s)).toBe('');
  const base = buildSpawnQueue({ s: 7 }, s.scheduler, false, s.mapsCleared).queue;
  expect(sim.command({ type: 'callWave' }).ok).toBe(true);
  expect(s.scheduler.planSize).toBe(base.length);
});

it('moves the next wave to the opposite flank from a fortified or deadly side', () => {
  const sim = new Simulation(7);
  const s = sim.state;
  const width = s.terrain.cols * s.terrain.cell;
  addDefense(sim, 'sandbag', width * 0.12);
  addDefense(sim, 'sandbag', width * 0.18);
  s.scheduler.waveIndex = 1;
  s.scheduler.phase = 'prep';
  s.scheduler.prepTicksLeft = 60;
  expect(previewEnemyAdaptation(s)?.axis).toBe('right');
  expect(adaptationIntel(s)).toContain('right flank');
  expect(sim.command({ type: 'callWave' }).ok).toBe(true);
  const note = s.enemyAdaptation?.history.find((entry) => entry.wave === 2);
  expect(note?.axis).toBe('right');
  expect(s.scheduler.plan).toBe('recon');
  s.scheduler.spawnTimer = 1;
  sim.step();
  const enemy = s.units.find((unit) => unit.team === 'enemy');
  expect(enemy).toBeDefined();
  expect(enemy!.pos.x).toBeGreaterThan(width * 0.7);
});

it('surfaces the scouting reason in the battle pace forecast', () => {
  const sim = new Simulation(7);
  const s = sim.state;
  const width = s.terrain.cols * s.terrain.cell;
  addDefense(sim, 'sandbag', width * 0.12);
  addDefense(sim, 'sandbag', width * 0.18);
  s.scheduler.waveIndex = 1;
  s.scheduler.phase = 'prep';
  s.scheduler.prepTicksLeft = 600;
  const root = document.createElement('div');
  const hud = new BattlePaceHud(root, () => {}, () => {});
  hud.update(s, false);
  const adaptation = root.querySelector('#wave-adaptation') as HTMLElement;
  expect(adaptation.hidden).toBe(false);
  expect(adaptation.textContent).toContain('Axis scouts');
  expect(adaptation.textContent).toContain('right flank');
});

it('brings one tailored counter per wave after observing the works', () => {
  const sim = new Simulation(7);
  const s = sim.state;
  for (const x of [120, 180, 240, 300]) addDefense(sim, 'sandbag', x);
  s.scheduler.waveIndex = 7;
  s.scheduler.phase = 'prep';
  s.scheduler.prepTicksLeft = 60;
  const base = buildSpawnQueue({ s: 7 }, s.scheduler, false, s.mapsCleared).queue.length;
  expect(sim.command({ type: 'callWave' }).ok).toBe(true);
  expect(s.enemyAdaptation?.used.engineers).toBe(true);
  expect(s.enemyAdaptation?.history.at(-1)?.counter).toBe('engineers');
  expect(s.scheduler.planSize).toBe(base + 3);
  expect(s.scheduler.spawnQueue).toContain('sapper');

  s.scheduler.waveIndex = 8;
  s.scheduler.phase = 'prep';
  s.scheduler.prepTicksLeft = 60;
  expect(sim.command({ type: 'callWave' }).ok).toBe(true);
  expect(s.enemyAdaptation?.used.smoke).toBe(true);
  expect(s.enemyAdaptation?.history.at(-1)?.counter).toBe('smoke');
  expect(s.scheduler.spawnQueue).toContain('assault');

  s.scheduler.waveIndex = 9;
  s.scheduler.phase = 'prep';
  s.scheduler.prepTicksLeft = 60;
  expect(sim.command({ type: 'callWave' }).ok).toBe(true);
  expect(s.enemyAdaptation?.used.artillery).toBe(true);
  expect(s.enemyAdaptation?.history.at(-1)?.counter).toBe('artillery');
  expect(s.enemyAdaptation?.artilleryWave).toBe(9);
  expect(s.scheduler.spawnQueue).toContain('observer');
});

it('counts armed mine belts and engineer bridges among the observed defenses', () => {
  const sim = new Simulation(7);
  const s = sim.state;
  addDefense(sim, 'mine', 200);
  addDefense(sim, 'bridge', 300);
  expect(scanEnemyDefenses(s)).toMatchObject({ mines: 1, bridges: 1 });
  s.scheduler.waveIndex = 1;
  expect(previewEnemyAdaptation(s)?.counter).toBe('artillery');
  s.mines[0]!.armed = false;
  expect(scanEnemyDefenses(s).mines).toBe(0);
  expect(scanEnemyDefenses(s).bridges).toBe(1);
});

it('persists scouting memory and rejects corrupt adaptation data', () => {
  const sim = new Simulation(7);
  const s = sim.state;
  const width = s.terrain.cols * s.terrain.cell;
  addDefense(sim, 'wire', width * 0.8);
  recordEnemyKillZone(s, { x: width * 0.85, y: 360 }, 3);
  expect(s.enemyAdaptation?.killZones.right).toBe(3);
  expect(previewEnemyAdaptation(s, 2)?.axis).toBe('left');
  const snap = sim.snapshot();
  const validated = validateSnapshot(JSON.parse(JSON.stringify(snap)));
  if ('error' in validated) throw new Error(validated.error);
  const restored = Simulation.fromSnapshot(validated.snap);
  expect(restored.state.enemyAdaptation?.killZones.right).toBe(3);
  expect(previewEnemyAdaptation(restored.state, 2)?.axis).toBe('left');
  expect(validateSnapshot({ ...snap, enemyAdaptation: { ...snap.enemyAdaptation!, killZones: { left: -1, center: 0, right: 0 } } })).toHaveProperty('error');
  expect(validateSnapshot({ ...snap, enemyAdaptation: { ...snap.enemyAdaptation!, used: { engineers: 'yes' } } })).toHaveProperty('error');
});

it('records shots, damage, suppression, orders, points and events into a sector debrief', () => {
  const sim = new Simulation(7);
  const s = sim.state;
  const friendly = s.units.find((unit) => unit.team === 'friendly')!;
  sim.spawnEnemy('rifle', { x: friendly.pos.x, y: friendly.pos.y - 100 });
  const enemy = s.units.find((unit) => unit.team === 'enemy')!;
  sim.command({ type: 'callWave' });
  expect(sim.fireShot(friendly, enemy, sim.content.weapons.rifle!)).toBe(true);
  expect(s.debrief!.current.shotsFired).toBeGreaterThanOrEqual(1);
  expect(s.debrief!.current.soldiers[friendly.id]?.shots).toBe(s.debrief!.current.shotsFired);
  const base = structuredClone(s.debrief!.current);
  recordDebriefShot(s, friendly.id, 'friendly', true);
  recordDebriefDamage(s, friendly.id, 'friendly', 'enemy', 25);
  recordDebriefDamage(s, friendly.id, 'friendly', 'friendly', 7);
  recordDebriefSuppression(s, friendly.id, 'friendly', 'enemy', 12);
  recordDebriefOrder(s);
  recordDebriefPoints(s, -5);
  recordDebriefPoints(s, 8);
  recordDebriefRefund(s, 2);
  recordDebriefWireLost(s);
  recordDebriefMineDetonated(s);
  const events: SimEvent[] = [
    { type: 'constructionCompleted', kind: 'sandbag', pos: { x: 100, y: 100 } },
    { type: 'structureDemolished', kind: 'sandbag', pos: { x: 100, y: 100 } },
    { type: 'buildingDestroyed', buildingId: 1, name: 'House', kind: 'house', pos: { x: 100, y: 100 } },
    { type: 'enemySmokeAssaultDeployed', unitId: enemy.id, pos: { x: 100, y: 100 }, ticks: 90 },
    { type: 'waveCleared', wave: 2, reward: 12 },
  ];
  for (const event of events) recordDebriefEvent(s, event);
  s.battleRecord.enemyKills += 3;
  s.battleRecord.casualties += 1;
  s.battleRecord.breakthroughs += 1;
  const report = sim.debriefReport();
  expect(report.current).toMatchObject({
    waves: 2, enemyKills: 3, casualties: 1, breakthroughs: 1,
    damageDealt: base.damageDealt + 25, suppressionApplied: base.suppressionApplied + 12,
    friendlyFireIncidents: 1, friendlyFireDamage: 7,
    pointsEarned: base.pointsEarned + 8, pointsSpent: 3, fieldWorksBuilt: 1, fieldWorksLost: 2,
    minesDetonated: 1, buildingsDestroyed: 1, enemySmokeAssaults: 1,
  });
  expect(report.current.ordersIssued).toBeGreaterThanOrEqual(base.ordersIssued + 1);
  expect(report.current.soldiers[friendly.id]).toMatchObject({ shots: base.soldiers[friendly.id]!.shots + 1, damageDealt: 25, suppression: base.soldiers[friendly.id]!.suppression + 12 });
});

it('archives sector summaries and exposes earlier sectors separately from the current one', () => {
  const sim = new Simulation(7);
  const s = sim.state;
  recordDebriefShot(s, 1, 'friendly', true);
  const finished = archiveSectorDebrief(s, true);
  expect(finished.secured).toBe(true);
  beginSectorDebrief(s);
  recordDebriefShot(s, 1, 'friendly', false);
  const report = afterActionReport(s, false);
  expect(report.history).toHaveLength(1);
  expect(report.history[0]!.secured).toBe(true);
  expect(report.current.shotsFired).toBe(1);
  expect(report.current.secured).toBe(false);
  const snap = sim.snapshot();
  const validated = validateSnapshot(JSON.parse(JSON.stringify(snap)));
  if ('error' in validated) throw new Error(validated.error);
  expect(validated.snap.debrief?.history).toHaveLength(1);
  expect(validateSnapshot({ ...snap, debrief: { ...snap.debrief!, current: { ...snap.debrief!.current, shotsFired: -1 } } })).toHaveProperty('error');
  expect(validateSnapshot({ ...snap, debrief: { ...snap.debrief!, current: { ...snap.debrief!.current, soldiers: { 1: { shots: 1, hits: 2, damageDealt: 0, suppression: 0 } } } } })).toHaveProperty('error');
});

it('presents the finalized final sector when the campaign ends on the next map', () => {
  const sim = new Simulation(7);
  const s = sim.state;
  recordDebriefShot(s, 1, 'friendly', true);
  s.debrief!.current = finalizeSectorDebrief(s, true);
  s.mapNumber += 1;
  const report = afterActionReport(s, true);
  expect(report.current.mapNumber).toBe(1);
  expect(report.current.secured).toBe(true);
  expect(report.current.shotsFired).toBe(1);
});

it('keeps the cleanup label for the sector supply and wave rewards out of the payment total', () => {
  const sim = new Simulation(7);
  const s = sim.state;
  s.points = 100;
  recordDebriefPoints(s, -10);
  recordDebriefRefund(s, 4);
  expect(sim.debriefReport().current.pointsSpent).toBe(6);
  expect(CONFIG.costs.sandbag).toBeGreaterThan(0);
});
