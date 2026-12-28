import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const exe = process.argv[2] ?? 'native/out/arm64/LastLine.exe';
const temp = mkdtempSync(join(tmpdir(), 'lastline-generated-'));
const server = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});

function nativeGrid(seed, size, country, season) {
  const path = join(temp, 'grid.json');
  execFileSync(exe, ['--generate-grid', String(seed), size, country, season, path], { stdio: 'pipe' });
  return JSON.parse(readFileSync(path, 'utf8'));
}

function nearEqual(actual, expected, path) {
  if (typeof expected === 'number' && typeof actual === 'number') {
    if (Math.abs(actual - expected) > 1e-9) {
      throw new Error(`${path}: expected ${expected}, got ${actual}`);
    }
    return;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) {
      throw new Error(`${path}: expected array length ${expected.length}, got ${actual?.length}`);
    }
    for (let index = 0; index < expected.length; index++) {
      nearEqual(actual[index], expected[index], `${path}[${index}]`);
    }
    return;
  }
  if (expected !== null && typeof expected === 'object') {
    if (actual === null || typeof actual !== 'object') {
      throw new Error(`${path}: expected object, got ${actual}`);
    }
    const expectedKeys = Object.keys(expected).sort();
    const actualKeys = Object.keys(actual).sort();
    if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys)) {
      throw new Error(`${path}: expected keys ${expectedKeys.join(',')}, got ${actualKeys.join(',')}`);
    }
    for (const key of expectedKeys) nearEqual(actual[key], expected[key], `${path}.${key}`);
    return;
  }
  if (actual !== expected) throw new Error(`${path}: expected ${expected}, got ${actual}`);
}

function expectedGrid(data, country) {
  const cell = data.terrain.cell;
  const weather = data.config.weather[data.weather];
  const buildings = data.buildings.map((spec, index) => {
    const pos = { x: spec.col * cell, y: spec.row * cell };
    const building = {
      id: index + 1, kind: spec.kind, pos, cols: spec.cols, rows: spec.rows,
      health: data.config.buildings.health[spec.kind],
      maxHealth: data.config.buildings.health[spec.kind],
      destroyed: false, name: spec.name,
    };
    if (data.campaignCountry !== undefined && ['morocco', 'algeria', 'tunisia', 'libya', 'egypt'].includes(data.campaignCountry)) {
      const variant = Math.abs(Math.floor(pos.x / 24) + Math.floor(pos.y / 24));
      building.roofStyle = 'flat';
      building.floors = spec.kind === 'barn' || spec.kind === 'church' ? 1 : spec.kind === 'castle' ? 2 : 1 + variant % 2;
      building.rooftopAccess = spec.kind !== 'church';
      building.balcony = data.campaignCountry === 'algeria' && building.floors > 1
        && !['barn', 'church', 'castle', 'caravanserai', 'pigeonTower', 'windmill'].includes(spec.kind);
    }
    Object.assign(building, data.buildingArchitecture(building));
    return {
      id: building.id, kind: building.kind, pos: building.pos, cols: building.cols, rows: building.rows,
      floors: building.floors, rooftopAccess: building.rooftopAccess, roofStyle: building.roofStyle,
      health: building.health, maxHealth: building.maxHealth, destroyed: building.destroyed,
      name: building.name, balcony: building.balcony,
    };
  });
  const elevation = data.terrain.elevation;
  return {
    cols: data.terrain.cols,
    rows: data.terrain.rows,
    cell,
    kinds: Array.from(data.kinds),
    blocked: Array.from(data.terrain.blocked),
    elevation: elevation === undefined ? { cols: 0, rows: 0, cell: 12, heights: [] } : {
      cols: elevation.cols, rows: elevation.rows, cell: elevation.cell, heights: Array.from(elevation.heights),
    },
    damage_revision: 0,
    scars: [],
    tracks: [],
    wrecks: [],
    tree_health: [],
    tree_record: [],
    tree_cleared: [],
    works: [],
    buildings,
    roads: data.layout.roads.map((road) => ({
      points: road.points.map((point) => ({ x: point.x, y: point.y })),
      halfWidth: road.halfWidth,
      surface: road.surface,
      roundabout: road.roundabout ?? false,
    })),
    mud: data.zones.mud.map((mud) => ({
      cx: mud.cx, cy: mud.cy, halfWidth: mud.halfWidth, halfLength: mud.halfLength, shapeSeed: mud.shapeSeed,
    })),
    rainIntensity: weather.rainIntensity,
    movementMult: weather.movementMult,
    visibilityMult: weather.visibilityMult,
    day_night_start: 0,
    arrival_tick: 0,
  };
}

try {
  const { generateTerrain } = await server.ssrLoadModule('/src/simulation/terrain.ts');
  const { buildingArchitecture } = await server.ssrLoadModule('/src/simulation/buildings.ts');
  const { CAMPAIGN_COUNTRIES, isNorthAfricanCountry } = await server.ssrLoadModule('/src/content/campaigns.ts');
  const { CONFIG } = await server.ssrLoadModule('/src/content/config.ts');
  const { BATTLEFIELD_SIZE_IDS } = await server.ssrLoadModule('/src/content/map-sizes.ts');
  let checked = 0;
  function check(seed, size, country, season) {
    const data = generateTerrain(seed, true, 4, country, season, size);
    data.config = CONFIG;
    data.buildingArchitecture = buildingArchitecture;
    nearEqual(nativeGrid(seed, size, country, season), expectedGrid(data, country),
      `generated ${seed} ${country} ${size} ${season}`);
    checked++;
  }
  for (const country of CAMPAIGN_COUNTRIES) {
    assert.equal(isNorthAfricanCountry(country), ['morocco', 'algeria', 'tunisia', 'libya', 'egypt'].includes(country));
    for (const size of BATTLEFIELD_SIZE_IDS) check(2026, size, country, 'summer');
    for (const season of ['autumn', 'winter', 'spring']) check(2026, 'medium', country, season);
  }
  // Match the Umbria deployment used by native/smoke.ps1.
  check(245855, 'medium', 'italy', 'summer');
  console.log(`Verified ${checked} generated sectors across countries, sizes and seasons against the reference`);
} finally {
  await server.close();
  rmSync(temp, { recursive: true, force: true });
}
