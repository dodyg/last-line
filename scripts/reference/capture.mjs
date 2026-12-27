import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const root = 'artifacts/reference';
const verify = process.argv.includes('--verify');
const files = {};
function emit(name, value) {
  const data = typeof value === 'string' ? value : JSON.stringify(value) + '\n';
  const path = root + '/' + name;
  if (verify) {
    const expected = readFileSync(path, 'utf8');
    if (expected !== data) {
      const lines = expected.split('\n');
      const row = data.split('\n').findIndex((line, i) => lines[i] !== line);
      throw Error('Mismatch in ' + path + (row >= 0 ? ' line ' + (row + 1) : ' length'));
    }
  } else writeFileSync(path, data);
  files[name] = createHash('sha256').update(data).digest('hex');
}

const server = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
const load = path => server.ssrLoadModule('/src/' + path + '.ts');
try {
  const { Simulation } = await load('simulation/simulation');
  const { generateTerrain } = await load('simulation/terrain');
  const { GameController } = await load('game/controller');
  const { installE2EHooks } = await load('e2e-hook');
  const { CAMPAIGN_COUNTRIES } = await load('content/campaigns');
  const { BATTLEFIELD_PROFILES } = await load('content/map-sizes');
  const { CONFIG } = await load('content/config');
  const { getContent } = await load('content/validate');
  globalThis.window = {};
  if (!verify) mkdirSync(root, { recursive: true });

  function capture(id, seed, country, mode, size, limit) {
    const terrainData = generateTerrain(seed, true, 4, country, undefined, size);
    const sim = new Simulation(seed, undefined, terrainData);
    const s = sim.state;
    s.runMode = mode;
    if (mode === 'assault') sim.setupAssault();

    // Same controller seam as tests/autosave.test.ts. Keep the event stream
    // before presentation, without a canvas, audio device or user storage.
    const noop = () => {};
    let events;
    const controller = Object.assign(Object.create(GameController.prototype), {
      sim, terrainData, selectionIds: [],
      renderer: { frame: noop, handleEvents: (_, batch) => { events = batch; } },
      hud: { update: noop }, pruneSelection: noop, processEvents: noop,
      currentPreview: noop, dragRect: noop, selectedUnits: noop, updateChatter: noop,
    });
    installE2EHooks(controller);
    const api = window.__lastlineTest;
    if (id === 'breach') {
      api.setIntegrity(1);
      api.spawnEnemyAt('rifle', 120, 719);
    }
    const initial = api.getState();
    if (id === 'first-sector') {
      assert.equal(s.points, 22);
      assert.deepEqual(s.units.map(u => u.role), Array(4).fill('rifleman'));
      const { buildings, bridges, ...grid } = s.terrain;
      emit('first-sector.json', JSON.stringify({
        version: 1, initial, grid, zones: terrainData.zones, lanes: terrainData.lanes,
        config: CONFIG, content: getContent(),
      }, (_, v) => ArrayBuffer.isView(v) ? Array.from(v) : v) + '\n');
    }

    const snapshots = [initial];
    const approach = [];
    const wave2Positions = [];
    const wave3Positions = [];
    const wave4Positions = [];
    const wave5Positions = [];
    const wave6Positions = [];
    const wave7Positions = [];
    const wave8Positions = [];
    const wave9Positions = [];
    const wave10Positions = [];
    const wave11Positions = [];
    const wave12Positions = [];
    const wave13Positions = [];
    const wave14Positions = [];
    const wave15Positions = [];
    let wave12BoostTick = 0;
    const wave2Ticks = [1942,2000,2100,2200,2300,2400,2500,2600,2700,2800,2900,3000,3050,3100,3150,3200,3300,3400,3500,4000,4500,5000,6000,7000,8000,9000,9213];
    const lines = [];
    const stopWave = id === 'first-sector-wave2' ? 2 : id === 'first-sector-wave3' ? 3 : id === 'first-sector-wave4' ? 4 : id === 'first-sector-wave5' ? 5 : id === 'first-sector-wave6' ? 6 : id === 'first-sector-wave7' ? 7 : id === 'first-sector-wave8' ? 8 : id === 'first-sector-wave9' ? 9 : id === 'first-sector-wave10' ? 10 : id === 'first-sector-wave11' ? 11 : id === 'first-sector-wave12' ? 12 : id === 'first-sector-wave13' ? 13 : id === 'first-sector-wave14' ? 14 : id === 'first-sector-wave15' ? 15 : 1;
    let calledSecond = false;
    let calledThird = false;
    let calledFourth = false;
    let calledFifth = false;
    let calledSixth = false;
    let calledSeventh = false;
    let calledEighth = false;
    let calledNinth = false;
    let calledTenth = false;
    let calledEleventh = false;
    let calledTwelfth = false;
    let calledThirteenth = false;
    let calledFourteenth = false;
    let calledFifteenth = false;
    const phase = () => s.phase + '/' + s.scheduler.phase;
    for (let tick = 1; tick <= limit; tick++) {
      const before = phase();
      const commands = [];
      function issue(input) {
        const result = sim.command(input);
        commands.push({ input, result });
        return result.ok;
      }
      if (tick === 1 && id !== 'breach') {
        const unit = s.units.find(u => u.team === 'friendly');
        const pos = { x: unit.pos.x, y: unit.pos.y - 24 };
        const moved = issue({ type: 'move', unitId: unit.id, pos });
        if (id === 'first-sector' || id === 'first-sector-wave2' || id === 'first-sector-wave3' || id === 'first-sector-wave4' || id === 'first-sector-wave5' || id === 'first-sector-wave6' || id === 'first-sector-wave7' || id === 'first-sector-wave8' || id === 'first-sector-wave9' || id === 'first-sector-wave10' || id === 'first-sector-wave11' || id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') {
          assert(moved);
          assert(issue({ type: 'recruit', role: 'rifleman', pos: { x: 340, y: 610 } }));
        }
        if (mode === 'campaign') assert(issue({ type: 'callWave' }));
      }
      if ((id === 'first-sector-wave2' || id === 'first-sector-wave3' || id === 'first-sector-wave4' || id === 'first-sector-wave5' || id === 'first-sector-wave6' || id === 'first-sector-wave7' || id === 'first-sector-wave8' || id === 'first-sector-wave9' || id === 'first-sector-wave10' || id === 'first-sector-wave11' || id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') && !calledSecond && s.scheduler.phase === 'prep' && s.scheduler.waveIndex === 1) {
        assert(issue({ type: 'callWave' }));
        calledSecond = true;
      }
      if ((id === 'first-sector-wave3' || id === 'first-sector-wave4' || id === 'first-sector-wave5' || id === 'first-sector-wave6' || id === 'first-sector-wave7' || id === 'first-sector-wave8' || id === 'first-sector-wave9' || id === 'first-sector-wave10' || id === 'first-sector-wave11' || id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') && !calledThird && s.scheduler.phase === 'prep' && s.scheduler.waveIndex === 2) {
        assert(issue({ type: 'callWave' }));
        calledThird = true;
      }
      if ((id === 'first-sector-wave4' || id === 'first-sector-wave5' || id === 'first-sector-wave6' || id === 'first-sector-wave7' || id === 'first-sector-wave8' || id === 'first-sector-wave9' || id === 'first-sector-wave10' || id === 'first-sector-wave11' || id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') && !calledFourth && s.scheduler.phase === 'prep' && s.scheduler.waveIndex === 3) {
        assert(issue({ type: 'callWave' }));
        calledFourth = true;
      }
      if ((id === 'first-sector-wave5' || id === 'first-sector-wave6' || id === 'first-sector-wave7' || id === 'first-sector-wave8' || id === 'first-sector-wave9' || id === 'first-sector-wave10' || id === 'first-sector-wave11' || id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') && !calledFifth && s.scheduler.phase === 'prep' && s.scheduler.waveIndex === 4) {
        if (id === 'first-sector-wave6' || id === 'first-sector-wave7' || id === 'first-sector-wave8' || id === 'first-sector-wave9' || id === 'first-sector-wave10' || id === 'first-sector-wave11' || id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') api.setIntegrity(100);
        assert(issue({ type: 'callWave' }));
        calledFifth = true;
      }
      if ((id === 'first-sector-wave6' || id === 'first-sector-wave7' || id === 'first-sector-wave8' || id === 'first-sector-wave9' || id === 'first-sector-wave10' || id === 'first-sector-wave11' || id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') && !calledSixth && s.scheduler.phase === 'prep' && s.scheduler.waveIndex === 5) {
        assert(issue({ type: 'callWave' }));
        calledSixth = true;
      }
      if ((id === 'first-sector-wave7' || id === 'first-sector-wave8' || id === 'first-sector-wave9' || id === 'first-sector-wave10' || id === 'first-sector-wave11' || id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') && !calledSeventh && s.scheduler.phase === 'prep' && s.scheduler.waveIndex === 6) {
        assert(issue({ type: 'callWave' }));
        calledSeventh = true;
      }
      if ((id === 'first-sector-wave8' || id === 'first-sector-wave9' || id === 'first-sector-wave10' || id === 'first-sector-wave11' || id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') && !calledEighth && s.scheduler.phase === 'prep' && s.scheduler.waveIndex === 7) {
        assert(issue({ type: 'callWave' }));
        calledEighth = true;
      }
      if ((id === 'first-sector-wave9' || id === 'first-sector-wave10' || id === 'first-sector-wave11' || id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') && !calledNinth && s.scheduler.phase === 'prep' && s.scheduler.waveIndex === 8) {
        assert(issue({ type: 'callWave' }));
        calledNinth = true;
      }
      if ((id === 'first-sector-wave10' || id === 'first-sector-wave11' || id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') && !calledTenth && s.scheduler.phase === 'prep' && s.scheduler.waveIndex === 9) {
        assert(issue({ type: 'callWave' }));
        calledTenth = true;
      }
      if ((id === 'first-sector-wave11' || id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') && !calledEleventh && s.scheduler.phase === 'prep' && s.scheduler.waveIndex === 10) {
        assert(issue({ type: 'callWave' }));
        calledEleventh = true;
      }
      if ((id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') && !calledTwelfth && s.scheduler.phase === 'prep' && s.scheduler.waveIndex === 11) {
        api.setIntegrity(100);
        wave12BoostTick = tick;
        assert(issue({ type: 'callWave' }));
        calledTwelfth = true;
      }
      if ((id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') && !calledThirteenth && s.scheduler.phase === 'prep' && s.scheduler.waveIndex === 12) {
        assert(issue({ type: 'callWave' }));
        calledThirteenth = true;
      }
      if ((id === 'first-sector-wave14' || id === 'first-sector-wave15') && !calledFourteenth && s.scheduler.phase === 'prep' && s.scheduler.waveIndex === 13) {
        assert(issue({ type: 'callWave' }));
        calledFourteenth = true;
      }
      if (id === 'first-sector-wave15' && !calledFifteenth && s.scheduler.phase === 'prep' && s.scheduler.waveIndex === 14) {
        assert(issue({ type: 'callWave' }));
        calledFifteenth = true;
      }
      events = [];
      api.step(1);
      assert.equal(s.ticks, tick);
      if ((id === 'first-sector-wave6' || id === 'first-sector-wave7' || id === 'first-sector-wave8' || id === 'first-sector-wave9' || id === 'first-sector-wave10' || id === 'first-sector-wave11' || id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') && tick === 15582) events.push({ type: 'fixtureIntegrity', value: 100 });
      if ((id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14' || id === 'first-sector-wave15') && tick === wave12BoostTick) events.push({ type: 'fixtureIntegrity', value: 100 });
      if (id === "first-sector" && [400, 600, 800, 1000, 1030, 1056, 1105].includes(tick)) {
        for (const u of s.units.filter(u => u.team === "enemy")) {
          approach.push({tick, id: u.id, x: u.pos.x, y: u.pos.y});
        }
      }
      if (id === 'first-sector-wave2' && wave2Ticks.includes(tick)) {
        for (const u of s.units) wave2Positions.push({tick, id: u.id, team: u.team, x: u.pos.x, y: u.pos.y});
      }
      const end = tick === limit || s.phase !== 'running' ||
        (mode === 'campaign' && before !== phase() && s.scheduler.phase === 'advance') ||
        (mode === 'campaign' && before !== phase() && s.scheduler.phase === 'prep' && s.scheduler.waveIndex >= stopWave);
      if (id === 'first-sector-wave3' && tick > 9213 && (tick % 100 === 0 || end)) {
        for (const u of s.units) wave3Positions.push({ tick, id: u.id, team: u.team, x: u.pos.x, y: u.pos.y });
      }
      if (id === 'first-sector-wave4' && tick > 13592 && (tick % 100 === 0 || end)) {
        for (const u of s.units) wave4Positions.push({ tick, id: u.id, team: u.team, x: u.pos.x, y: u.pos.y });
      }
      if (id === 'first-sector-wave5' && tick > 15581 && (tick % 100 === 0 || end)) {
        for (const u of s.units) wave5Positions.push({ tick, id: u.id, team: u.team, x: u.pos.x, y: u.pos.y });
      }
      if (id === 'first-sector-wave6' && s.scheduler.waveIndex >= 5 && (tick % 100 === 0 || end)) {
        for (const u of s.units) wave6Positions.push({ tick, id: u.id, team: u.team, x: u.pos.x, y: u.pos.y });
      }
      if (id === 'first-sector-wave7' && s.scheduler.waveIndex >= 6 && (tick % 100 === 0 || end)) {
        for (const u of s.units) wave7Positions.push({ tick, id: u.id, team: u.team, x: u.pos.x, y: u.pos.y });
      }
      if (id === 'first-sector-wave8' && s.scheduler.waveIndex >= 7 && (tick % 100 === 0 || end)) {
        for (const u of s.units) wave8Positions.push({ tick, id: u.id, team: u.team, x: u.pos.x, y: u.pos.y });
      }
      if (id === 'first-sector-wave9' && s.scheduler.waveIndex >= 8 && (tick % 100 === 0 || end)) {
        for (const u of s.units) wave9Positions.push({ tick, id: u.id, team: u.team, x: u.pos.x, y: u.pos.y });
      }
      if (id === 'first-sector-wave10' && s.scheduler.waveIndex >= 9 && (tick % 100 === 0 || end)) {
        for (const u of s.units) wave10Positions.push({ tick, id: u.id, team: u.team, x: u.pos.x, y: u.pos.y });
      }
      if (id === 'first-sector-wave11' && s.scheduler.waveIndex >= 10 && (tick % 100 === 0 || end)) {
        for (const u of s.units) wave11Positions.push({ tick, id: u.id, team: u.team, x: u.pos.x, y: u.pos.y });
      }
      if (id === 'first-sector-wave12' && s.scheduler.waveIndex >= 11 && (tick % 100 === 0 || end)) {
        for (const u of s.units) wave12Positions.push({ tick, id: u.id, team: u.team, x: u.pos.x, y: u.pos.y });
      }
      if (id === 'first-sector-wave13' && s.scheduler.waveIndex >= 12 && (tick % 100 === 0 || end)) {
        for (const u of s.units) wave13Positions.push({ tick, id: u.id, team: u.team, x: u.pos.x, y: u.pos.y });
      }
      if (id === 'first-sector-wave14' && s.scheduler.waveIndex >= 13 && (tick % 100 === 0 || end)) {
        for (const u of s.units) wave14Positions.push({ tick, id: u.id, team: u.team, x: u.pos.x, y: u.pos.y });
      }
      if (id === 'first-sector-wave15' && s.scheduler.waveIndex >= 14 && (tick % 100 === 0 || end)) {
        for (const u of s.units) wave15Positions.push({ tick, id: u.id, team: u.team, x: u.pos.x, y: u.pos.y });
      }
      lines.push(JSON.stringify({
        tick, commands, events, rng: s.rng.s, battery: s.enemyArtilleryRng.s,
        phase: phase(), wave: s.scheduler.waveIndex, points: s.points,
        integrity: s.integrity, score: s.score, nextId: s.nextEntityId,
      }));
      if (before !== phase() || end) snapshots.push(api.getState());
      if (end) break;
    }
    if (id === 'first-sector' || id === 'first-sector-wave2' || id === 'first-sector-wave3' || id === 'first-sector-wave4' || id === 'first-sector-wave6' || id === 'first-sector-wave7' || id === 'first-sector-wave8' || id === 'first-sector-wave9' || id === 'first-sector-wave10' || id === 'first-sector-wave11' || id === 'first-sector-wave12' || id === 'first-sector-wave13' || id === 'first-sector-wave14') assert.equal(phase(), 'running/prep');
    if (id === 'first-sector-wave5') assert(phase() === 'running/prep' || s.phase === 'defeat');
    if (id === 'first-sector-wave2') assert.equal(s.scheduler.waveIndex, 2);
    if (id === 'first-sector-wave3') assert.equal(s.scheduler.waveIndex, 3);
    if (id === 'first-sector-wave4') assert.equal(s.scheduler.waveIndex, 4);
    if (id === 'first-sector-wave6') assert.equal(s.scheduler.waveIndex, 6);
    if (id === 'first-sector-wave7') assert.equal(s.scheduler.waveIndex, 7);
    if (id === 'first-sector-wave8') assert.equal(s.scheduler.waveIndex, 8);
    if (id === 'first-sector-wave9') assert.equal(s.scheduler.waveIndex, 9);
    if (id === 'first-sector-wave10') assert.equal(s.scheduler.waveIndex, 10);
    if (id === 'first-sector-wave11') assert.equal(s.scheduler.waveIndex, 11);
    if (id === 'first-sector-wave12') assert.equal(s.scheduler.waveIndex, 12);
    if (id === 'first-sector-wave13') assert.equal(s.scheduler.waveIndex, 13);
    if (id === 'first-sector-wave14') assert.equal(s.scheduler.waveIndex, 14);
    if (id === 'first-sector-wave15') assert.equal(s.scheduler.waveIndex, 14);
    if (id === 'first-sector-wave15') assert.equal(s.scheduler.phase, 'advance');
    if (id === 'breach') assert.equal(s.phase, 'defeat');
    if (approach.length) emit('first-sector.approach.json', approach);
    if (wave2Positions.length) emit('first-sector-wave2.approach.json', wave2Positions);
    if (wave3Positions.length) emit('first-sector-wave3.approach.json', wave3Positions);
    if (wave4Positions.length) emit('first-sector-wave4.approach.json', wave4Positions);
    if (wave5Positions.length) emit('first-sector-wave5.approach.json', wave5Positions);
    if (wave6Positions.length) emit('first-sector-wave6.approach.json', wave6Positions);
    if (wave7Positions.length) emit('first-sector-wave7.approach.json', wave7Positions);
    if (wave8Positions.length) emit('first-sector-wave8.approach.json', wave8Positions);
    if (wave9Positions.length) emit('first-sector-wave9.approach.json', wave9Positions);
    if (wave10Positions.length) emit('first-sector-wave10.approach.json', wave10Positions);
    if (wave11Positions.length) emit('first-sector-wave11.approach.json', wave11Positions);
    if (wave12Positions.length) emit('first-sector-wave12.approach.json', wave12Positions);
    if (wave13Positions.length) emit('first-sector-wave13.approach.json', wave13Positions);
    if (wave14Positions.length) emit('first-sector-wave14.approach.json', wave14Positions);
    if (wave15Positions.length) emit('first-sector-wave15.approach.json', wave15Positions);
    emit(id + '.jsonl', lines.join('\n') + '\n');
    emit(id + '.saves.json', snapshots);
    return { id, seed, country, mode, size, ticks: s.ticks, outcome: phase() };
  }

  const cases = [
    capture('first-sector', 11, 'france', 'campaign', 'small', 6000),
    capture('first-sector-wave2', 11, 'france', 'campaign', 'small', 12000),
    capture('first-sector-wave3', 11, 'france', 'campaign', 'small', 30000),
    capture('first-sector-wave4', 11, 'france', 'campaign', 'small', 30000),
    capture('first-sector-wave5', 11, 'france', 'campaign', 'small', 30000),
    capture('first-sector-wave6', 11, 'france', 'campaign', 'small', 30000),
    capture('first-sector-wave7', 11, 'france', 'campaign', 'small', 30000),
    capture('first-sector-wave8', 11, 'france', 'campaign', 'small', 40000),
    capture('first-sector-wave9', 11, 'france', 'campaign', 'small', 60000),
    capture('first-sector-wave10', 11, 'france', 'campaign', 'small', 70000),
    capture('first-sector-wave11', 11, 'france', 'campaign', 'small', 90000),
    capture('first-sector-wave12', 11, 'france', 'campaign', 'small', 120000),
    capture('first-sector-wave13', 11, 'france', 'campaign', 'small', 150000),
    capture('first-sector-wave14', 11, 'france', 'campaign', 'small', 180000),
    capture('first-sector-wave15', 11, 'france', 'campaign', 'small', 200000),
    capture('breach', 11, 'france', 'campaign', 'small', 5),
  ];
  for (const file of readdirSync('tests/balance-seeds').sort()) {
    if (!/^\d+\.test\.ts$/.test(file)) continue;
    const seed = parseInt(file, 10);
    cases.push(capture('seed-' + seed, seed, undefined, 'campaign', 'small', 6000));
  }
  for (const country of CAMPAIGN_COUNTRIES) {
    for (const mode of ['campaign', 'assault']) {
      for (const size of Object.keys(BATTLEFIELD_PROFILES)) {
        cases.push(capture([country, mode, size].join('-'), 2026, country, mode, size, 30));
      }
    }
  }
  emit('manifest.json', JSON.stringify({ version: 1, tickRate: CONFIG.tickRate, cases, files }, null, 2) + '\n');
  console.log(verify ? 'Verified' : 'Captured', cases.length, 'cases', cases.reduce((n,c) => n+c.ticks, 0), 'ticks', files['manifest.json']);
} finally {
  await server.close();
}






