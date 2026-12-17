import * as THREE from 'three';
import { battlefieldMetrics } from '../../content/map-sizes';
import { distanceToRoad, isRiverAt, type TerrainData } from '../../simulation/terrain';
import { deriveRng, rngRange } from '../../simulation/rng';
import { REGIONAL_STYLE } from './regional-style';
import { COUNTRY_VARIATIONS } from '../../content/country-variations';
import { isNorthAfricanCountry } from '../../content/campaigns';
import { insideField } from './coordinates';

type Ground = (x: number, y: number) => [number, number, number];

/** One colored mesh for the whole settlement. None of these props affect pathfinding. */
export function villageDetails(data: TerrainData, ground: Ground, motion: THREE.Vector2, scatter = new THREE.Vector3()): THREE.Mesh {
  const country = data.campaignCountry ?? 'france';
  const palette = REGIONAL_STYLE[country];
  const variation = COUNTRY_VARIATIONS[country];
  const rng = deriveRng(data.seed, 0x56494c4c);
  const roads = data.layout?.roads ?? data.zones.roads ?? [];
  const cell = data.terrain.cell;
  const occupied: { x: number; y: number }[] = [];
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], wind: number[] = [];
  const color = new THREE.Color(), p = new THREE.Vector3(), n = new THREE.Vector3();
  const cube = new THREE.BoxGeometry(), drum = new THREE.CylinderGeometry(.5, .5, 1, 8);
  const wheel = new THREE.CylinderGeometry(.5, .5, 1, 8).rotateZ(Math.PI / 2);
  let origin = ground(0, 0), yaw = 0;

  function site(x: number, y: number, margin: number): boolean {
    const metrics = battlefieldMetrics(data.terrain);
    if (!insideField(x, y, metrics) || y >= metrics.deploymentZone.yMin - margin || y < margin ||
        x < margin || x > metrics.width - margin || occupied.some(a => Math.hypot(a.x - x, a.y - y) < 36)) return false;
    if (roads.some(road => distanceToRoad(road, {x, y}) < road.halfWidth + margin)) return false;
    if (data.buildings.some(b => x > b.col * cell - margin && x < (b.col + b.cols) * cell + margin &&
        y > b.row * cell - margin && y < (b.row + b.rows) * cell + margin)) return false;
    if (data.zones.bridges.some(b => Math.hypot(b.x - x, b.y - y) < b.halfLength + margin)) return false;
    for (const dx of [-margin, 0, margin]) for (const dy of [-margin, 0, margin]) {
      if (isRiverAt(data.zones, data.seed, x + dx, y + dy)) return false;
    }
    occupied.push({ x, y });
    origin = ground(x, y);
    yaw = rngRange(rng, -.35, .35);
    return true;
  }

  function part(x: number, y: number, z: number, w: number, h: number, d: number, tint: number, geometry: THREE.BufferGeometry = cube, fabric = false) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    color.setHex(tint);
    const pos = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
    for (const i of geometry.index!.array) {
      p.fromBufferAttribute(pos, i); n.fromBufferAttribute(normal, i);
      const px = x + p.x * w, pz = z + p.z * d;
      positions.push(origin[0] + c * px - s * pz, origin[1] + p.y * h + y, origin[2] + s * px + c * pz);
      normals.push(c * n.x - s * n.z, n.y, s * n.x + c * n.z);
      colors.push(color.r, color.g, color.b);
      wind.push(fabric ? .5 - p.y : 0);
    }
  }

  const wood = 0x806044, iron = 0x42423a, white = data.season === 'winter' ? 0xe2e7eb : 0xe3d3aa;
  let yards = 0;
  for (const b of data.buildings) {
    if (yards === 10) break;
    const x = (b.col + b.cols / 2) * cell, y = (b.row + b.rows / 2) * cell;
    const dx = b.cols * cell / 2 + 24, dy = b.rows * cell / 2 + 24;
    if (!site(x + dx, y, 18) && !site(x, y + dy, 18) && !site(x - dx, y, 18) && !site(x, y - dy, 18)) continue;
    if (yards++ % 2 === 0) {
      part(0, .24, 0, .5, .09, .69, wood);
      for (const side of [-1, 1]) {
        part(side * .27, .17, 0, .055, .34, .34, iron, wheel);
        part(side * .23, .35, 0, .05, .18, .7, palette.shutter);
        part(side * .14, .19, -.49, .04, .04, .35, wood);
      }
      part(0, .36, .08, .35, .18, .32, data.season === 'autumn' ? 0xd69938 : white);
      part(.48, .16, .15, .23, .32, .23, wood, drum);
      for (const h of [.08, .24]) part(.48, h, .15, .24, .03, .24, iron, drum);
    } else {
      for (const side of [-1, 1]) part(side * .59, .39, 0, .043, .78, .043, wood);
      part(0, .73, 0, 1.2, .018, .018, iron);
      for (const [i, tint] of [white, palette.shutter, 0xac6a52].entries()) {
        const h = i === 1 ? .32 : .44;
        part((i - 1) * .34, .73 - h / 2, 0, .28, h, .035, tint, cube, true);
      }
    }
  }

  // A Dutch polder windmill anchors the low horizon of the Netherlands maps.
  if (variation.architecture === 'dutch' && !data.buildings.some((building) => building.kind === 'windmill')) {
    let built = false;
    for (const road of roads) {
      for (let i = 1; i < road.points.length && !built; i++) {
        const a = road.points[i - 1]!, b = road.points[i]!;
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        const x = (a.x + b.x) / 2 - Math.sin(angle) * (road.halfWidth + 24);
        const y = (a.y + b.y) / 2 + Math.cos(angle) * (road.halfWidth + 24);
        if (!site(x, y, 24)) continue;
        part(0, .82, 0, .62, 1.64, .62, palette.wall, drum);
        part(0, 1.72, 0, .76, .16, .76, palette.roof);
        part(0, 1.45, .38, .12, 1.5, .04, wood);
        part(0, 1.45, .39, 1.5, .12, .04, wood);
        part(0, 1.45, .43, .2, .2, .1, wood);
        built = true;
      }
      if (built) break;
    }
  }
  // North African markets place a striped awning, jars and crates by the road.
  if (isNorthAfricanCountry(country)) {
    let stalls = 0;
    for (const road of roads) {
      for (let i = 1; i < road.points.length && stalls < 2; i++) {
        const a = road.points[i - 1]!, b = road.points[i]!;
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        const offset = road.halfWidth + 22;
        const x = (a.x + b.x) / 2 - Math.sin(angle) * offset;
        const y = (a.y + b.y) / 2 + Math.cos(angle) * offset;
        if (!site(x, y, 18)) continue;
        for (const sx of [-.5, .5]) for (const sz of [-.35, .35])
          part(sx, .42, sz, .045, .84, .045, wood);
        part(0, .86, 0, 1.25, .045, .9, stalls % 2 ? palette.trim : palette.shutter, cube, true);
        for (const sx of [-.36, .22]) {
          part(sx, .15, .28, .22, .3, .22, palette.roof, drum);
          part(sx, .33, .28, .16, .05, .16, white, drum);
        }
        part(.25, .18, -.24, .34, .36, .3, wood);
        stalls++;
      }
    }
  }

  let signs = 0;
  for (const road of roads) {
    for (let i = 1; i < road.points.length && signs < 14; i++) {
      const a = road.points[i - 1]!, b = road.points[i]!;
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const offset = (road.halfWidth + 10) * (i % 2 ? 1 : -1);
      if (!site((a.x + b.x) / 2 - Math.sin(angle) * offset, (a.y + b.y) / 2 + Math.cos(angle) * offset, 7)) continue;
      yaw = angle;
      const kind = signs++ % 3;
      if (kind === 0) {
        part(0, .27, 0, .045, .54, .045, wood);
        part(0, .48, 0, .47, .16, .06, white);
        part(.17, .48, 0, .09, .11, .065, palette.shutter);
      } else if (kind === 1) {
        part(0, .69, 0, .07, 1.38, .07, wood);
        part(0, 1.29, 0, .49, .052, .055, wood);
        for (const side of [-1, 1]) part(.2 * side, 1.35, 0, .05, .08, .05, white);
        part(.18, 1.06, 0, .33, .23, .025, palette.shutter, cube, true);
      } else {
        part(0, .14, 0, .16, .28, .14, white);
        part(0, .27, 0, .17, .08, .15, palette.roof);
      }
    }
  }
  // A small flock shares the settlement draw. Only the outer wing vertices flap.
  for (let bird = 0; bird < 4; bird++) {
    const x = bird * .72, z = Math.abs(bird - 1.5) * .65;
    for (const side of [-1, 1]) {
      positions.push(x, 3, z - side * .06, x, 3, z + side * .06, x + side * .22, 3, z + .05);
      for (let i = 0; i < 3; i++) {
        normals.push(0, 1, 0);
        colors.push(.04, .045, .04);
        wind.push(i === 2 ? -2 : -1);
      }
    }
  }
  cube.dispose(); drum.dispose(); wheel.dispose();
  const geometry = new THREE.BufferGeometry();
  for (const [name, array] of Object.entries({ position: positions, normal: normals, color: colors, flutter: wind })) {
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(array, name === 'flutter' ? 1 : 3));
  }
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  material.onBeforeCompile = shader => {
    shader.uniforms.scatter = { value: scatter };
    shader.uniforms.breeze = { value: motion };
    shader.vertexShader = 'uniform vec3 scatter; uniform vec2 breeze; attribute float flutter;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
       if (flutter < 0.) {
         float t = breeze.x * .16;
         transformed.xz += vec2(14. * sin(t), 9. * cos(t));
         float flight = sin(scatter.z * 3.14159);
         transformed.xz += flight * (scatter.xy * .68 + (position.xz - vec2(1.,.5)) * 1.5);
         transformed.y += flight * (1. + position.x * .4);
         if (flutter < -1.) transformed.y += .14 * sin(t * 65. + position.z * 4.);
         if (breeze.y == 0.) transformed.y = -10.;
       } else {
         transformed.z += flutter * breeze.y * .115 * sin(breeze.x * 3. + position.x * 8.);
       }`);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'village-details';
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.userData.sites = occupied;
  return mesh;
}
