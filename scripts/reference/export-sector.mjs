import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {readFileSync, writeFileSync} from 'node:fs';

// Run after capture.mjs. Only package the fields the desktop build consumes.
const fixture = JSON.parse(readFileSync('artifacts/reference/first-sector.json', 'utf8'));
const {cols, rows, cell, kinds, blocked, elevation} = fixture.grid;
const {units, points, integrity, nextEntityId, seed, weather} = fixture.initial;
const {movementMult, visibilityMult, rainIntensity} = fixture.config.weather[weather];
const sector = {
  grid: {cols, rows, cell, kinds, blocked, elevation, movementMult, visibilityMult, rainIntensity,
    roads: fixture.zones.roads, mud: fixture.zones.mud, buildings: fixture.initial.buildings},
  initial: {units: units.map(({id, pos, health}) => ({id, pos, health})), points, integrity, nextEntityId, seed},
  waves: fixture.content.waves.map(({label, composition, spawnIntervalSeconds}) => ({label, composition, spawnIntervalSeconds})),
};
writeFileSync('native/first-sector.json', JSON.stringify(sector) + '\n');

// Drive the original crossing on the default route. Blood supplies the live
// roster, economy, building IDs and wave table when the squad arrives.
const server = await createServer({
  configFile: false, server: {middlewareMode: true, hmr: false, watch: null},
  optimizeDeps: {noDiscovery: true},
});
try {
  const {Simulation} = await server.ssrLoadModule('/src/simulation/simulation.ts');
  const {generateTerrain} = await server.ssrLoadModule('/src/simulation/terrain.ts');
  const sim = new Simulation(seed, undefined, generateTerrain(seed, true, 4, 'france', undefined, 'small'));
  const state = sim.state;
  state.runMode = 'campaign';
  state.sectorCaptured = true;
  state.scheduler.phase = 'advance';
  for (const unit of state.units) unit.pos.y = 36;
  sim.step();
  assert.equal(state.mapNumber, 2);
  assert.equal(state.mapsCleared, 1);
  const {cols, rows, cell, kinds, blocked, elevation} = state.terrain;
  const {movementMult, visibilityMult, rainIntensity} = fixture.config.weather[state.weather];
  const next = {
    seed: state.seed,
    grid: {cols, rows, cell, kinds, blocked, elevation, movementMult, visibilityMult, rainIntensity,
      roads: sim.zones.roads, mud: sim.zones.mud, buildings: state.buildings},
  };
  assert.deepEqual(state.units.map(u => [u.pos.x, u.pos.y]), [[636, 780], [684, 780], [732, 780], [756, 780]]);
  writeFileSync('native/second-sector.json', JSON.stringify(next,
    (_, value) => ArrayBuffer.isView(value) ? Array.from(value) : value) + '\n');
} finally {
  await server.close();
}
