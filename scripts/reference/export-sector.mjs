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




