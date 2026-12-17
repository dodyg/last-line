import { drawGroundTransitions, drawHabitation, drawMeadows, drawRiverMargins } from './environment-surface';
import { fieldHeight, fieldWidth } from '../../content/map-sizes';
import { deriveRng, rngRange, type RngState } from '../../simulation/rng';
import { isDeciduousKind, isRapidsAt, isRiverAt, mudPatchDistance, riverHalfWidthAtPoint, riverPathPoints, TERRAIN_KIND, type TerrainData, type TerrainZone } from '../../simulation/terrain';
import { seasonPalette } from './season-palette';
import { roadBasePasses } from '../../game/road-drawing';
import type { Vec2 } from '../../simulation/types';
import { REGIONAL_STYLE } from './regional-style';
import { isNorthAfricanCountry } from '../../content/campaigns';

/** Follow the simulation's continuous banks rather than its cell-center samples. */
export function riverOutline(data: TerrainData, widthScale = 1, padding = 0): Vec2[] {
  const river = data.zones.river;
  if (river === null) return [];
  const points = riverPathPoints(river, data.seed, 4);
  const normal = river.orientation === 'vertical' ? { x: 1, y: 0 }
    : river.orientation === 'diagonal' ? { x: -(river.diagonalSlope ?? 1) / Math.SQRT2, y: 1 / Math.SQRT2 }
      : { x: 0, y: 1 };
  const side = (sign: number): Vec2[] => points.map((point) => {
    const width = riverHalfWidthAtPoint(river, data.seed, point.x, point.y) * widthScale + padding;
    return { x: point.x + normal.x * width * sign, y: point.y + normal.y * width * sign };
  });
  return [...side(1), ...side(-1).reverse()];
}

/** Read the same irregular mud boundary used by movement and accuracy checks. */
export function mudOutline(patch: TerrainZone): Vec2[] {
  return Array.from({ length: 96 }, (_, i) => {
    const angle = i / 96 * Math.PI * 2;
    let low = 0, high = 1.01;
    for (let step = 0; step < 16; step++) {
      const radius = (low + high) / 2;
      const x = patch.cx + Math.cos(angle) * patch.halfLength * radius;
      const y = patch.cy + Math.sin(angle) * patch.halfWidth * radius;
      if (mudPatchDistance(patch, x, y) <= 1) low = radius;
      else high = radius;
    }
    return { x: patch.cx + Math.cos(angle) * patch.halfLength * low, y: patch.cy + Math.sin(angle) * patch.halfWidth * low };
  });
}

function polygon(points: readonly Vec2[]): Path2D {
  const path = new Path2D();
  points.forEach((point, i) => i === 0 ? path.moveTo(point.x, point.y) : path.lineTo(point.x, point.y));
  path.closePath();
  return path;
}

function polyline(points: readonly Vec2[]): Path2D {
  const path = new Path2D();
  points.forEach((point, i) => i === 0 ? path.moveTo(point.x, point.y) : path.lineTo(point.x, point.y));
  return path;
}

// Keep the corners surveyed, with small deviations along the cultivated edge.
function fieldBoundary(x: number, y: number, w: number, h: number, rng: RngState): Path2D {
  const path = new Path2D();
  path.moveTo(x + 4, y);
  const edge = (sx: number, sy: number, dx: number, dy: number) => {
    const length = Math.hypot(dx, dy);
    for (let d = 8; d < length - 5; d += 6) {
      const drift = rngRange(rng, -2.5, 2.5);
      path.lineTo(sx + (dx * d - dy * drift) / length, sy + (dy * d + dx * drift) / length);
    }
    path.lineTo(sx + dx * (1 - 4 / length), sy + dy * (1 - 4 / length));
  };
  edge(x, y, w, 0); edge(x + w, y, 0, h);
  edge(x + w, y + h, -w, 0); edge(x, y + h, 0, -h);
  path.closePath();
  return path;
}

/** Bake a detailed surface once per map; dynamic effects and units remain 3D. */
export function terrainSurfaceCanvas(data: TerrainData): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  const width = fieldWidth(data.terrain), height = fieldHeight(data.terrain);
  canvas.height = Math.round(canvas.width * height / width);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const scale = canvas.width / width;
  ctx.scale(scale, scale);
  const rng = deriveRng(data.seed, 0x53555246);
  const arid = isNorthAfricanCountry(data.campaignCountry);
  const palette = seasonPalette(data.season, data.campaignCountry);
  const color = (value: number): string => `#${value.toString(16).padStart(6, '0')}`;

  // Broad, filtered color variation avoids both a flat fill and a visible grid.
  const grass = document.createElement('canvas');
  grass.width = 40; grass.height = 30;
  const grassCtx = grass.getContext('2d')!;
  for (let y = 0; y < grass.height; y++) for (let x = 0; x < grass.width; x++) {
    const shade = Math.floor(rngRange(rng, -7, 7));
    grassCtx.fillStyle = `rgb(${palette.ground[0] + shade},${palette.ground[1] + shade},${palette.ground[2] + shade})`;
    grassCtx.fillRect(x, y, 1, 1);
  }
  ctx.drawImage(grass, 0, 0, width, height);
  const region = REGIONAL_STYLE[data.campaignCountry ?? 'france'];
  ctx.save(); ctx.globalAlpha = arid ? .3 : data.season === 'winter' ? .035 : .11;
  ctx.fillStyle = region.ground; ctx.fillRect(0, 0, width, height); ctx.restore();
  // Break up vegetation boundaries without changing the movement footprint.
  const boundaryKinds = new Set<number>([TERRAIN_KIND.trees, TERRAIN_KIND.oak, TERRAIN_KIND.beech, TERRAIN_KIND.pine,
    TERRAIN_KIND.palm, TERRAIN_KIND.cypress, TERRAIN_KIND.olive, TERRAIN_KIND.acacia, TERRAIN_KIND.shrub]);
  for (let index = 0; index < data.kinds.length; index++) {
    const kind = data.kinds[index]!;
    if (!boundaryKinds.has(kind)) continue;
    const x = (index % data.terrain.cols + .5) * data.terrain.cell, y = (Math.floor(index / data.terrain.cols) + .5) * data.terrain.cell;
    for (let fleck = 0; fleck < 9; fleck++) {
      ctx.fillStyle = fleck % 2 ? 'rgba(44,56,28,.08)' : 'rgba(135,145,80,.09)';
      ctx.beginPath(); ctx.ellipse(x + rngRange(rng, -14, 14), y + rngRange(rng, -14, 14), rngRange(rng, 2, 7), rngRange(rng, 1, 3), rngRange(rng, 0, Math.PI), 0, Math.PI * 2); ctx.fill();
    }
  }

  drawMeadows(ctx, data);

  // Agricultural parcels stay orderly, with fine crop rows and softened edges.
  const fieldRng = deriveRng(data.seed, 0x4649454c);
  for (const field of data.layout?.fields ?? []) {
    const x = field.col * data.terrain.cell, y = field.row * data.terrain.cell;
    const w = field.cols * data.terrain.cell, h = field.rows * data.terrain.cell;
    const shape = fieldBoundary(x, y, w, h, fieldRng);
    ctx.save();
    const corn = field.crop === 'corn' && data.season !== 'winter' && !arid;
    ctx.fillStyle = corn ? (data.season === 'summer' ? '#7e883e' : data.season === 'autumn' ? '#b99851' : '#8d995b')
      : field.crop === 'ploughed' ? palette.ploughed : field.crop === 'wheat' ? palette.wheat : field.crop === 'orchard' ? palette.orchard : palette.pasture;
    ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 5 * scale;
    ctx.fill(shape); ctx.shadowBlur = 0;
    ctx.clip(shape);
    ctx.strokeStyle = 'rgba(201,171,104,.17)';
    ctx.lineWidth = 9; ctx.stroke(shape);
    ctx.strokeStyle = field.crop === 'ploughed' ? 'rgba(40,32,24,.24)' : 'rgba(49,57,29,.16)';
    ctx.lineWidth = corn ? 2.4 : .8;
    if (corn) ctx.strokeStyle = 'rgba(48,65,22,.38)';
    for (let row = 4; row < (field.vertical ? w : h); row += field.crop === 'orchard' ? 18 : 5) {
      ctx.globalAlpha = rngRange(fieldRng, .72, 1);
      ctx.beginPath();
      if (field.vertical) { ctx.moveTo(x + row, y); ctx.lineTo(x + row, y + h); }
      else { ctx.moveTo(x, y + row); ctx.lineTo(x + w, y + row); }
      ctx.stroke();
      if (corn) {
        ctx.save();
        ctx.translate(field.vertical ? 1.5 : 0, field.vertical ? 0 : 1.5);
        ctx.strokeStyle = 'rgba(255,227,126,.46)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2.5]);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // Feather the small farmyards and retain legacy field/road markings on old maps.
  for (const kind of [TERRAIN_KIND.farmyard, ...(data.layout ? [] : [TERRAIN_KIND.crops, TERRAIN_KIND.orchard, TERRAIN_KIND.road])]) {
    const mask = document.createElement('canvas'); mask.width = canvas.width; mask.height = canvas.height;
    const maskCtx = mask.getContext('2d')!;
    maskCtx.scale(scale, scale);
    maskCtx.fillStyle = kind === TERRAIN_KIND.farmyard ? palette.yard : kind === TERRAIN_KIND.road ? '#8d7f62' : palette.wheat;
    for (let i = 0; i < data.kinds.length; i++) if (data.kinds[i] === kind) {
      maskCtx.fillRect((i % data.terrain.cols) * data.terrain.cell, Math.floor(i / data.terrain.cols) * data.terrain.cell, data.terrain.cell, data.terrain.cell);
    }
    ctx.save(); ctx.filter = 'blur(4px)'; ctx.drawImage(mask, 0, 0, width, height); ctx.restore();
  }

  for (const patch of data.zones.mud) {
    const shape = polygon(mudOutline(patch));
    ctx.save();
    ctx.fillStyle = palette.mud; ctx.shadowColor = palette.mud; ctx.shadowBlur = 5 * scale;
    ctx.fill(shape); ctx.shadowBlur = 0; ctx.clip(shape);
    for (let dot = 0; dot < 160; dot++) {
      ctx.fillStyle = dot % 3 === 0 ? 'rgba(148,134,99,.14)' : 'rgba(40,38,31,.12)';
      ctx.beginPath();
      ctx.ellipse(rngRange(rng, patch.cx - patch.halfLength, patch.cx + patch.halfLength), rngRange(rng, patch.cy - patch.halfWidth, patch.cy + patch.halfWidth), rngRange(rng, 1, 6), rngRange(rng, .3, 1.6), -.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Reuse the grass scratch canvas for two scales of mottling across fields
  // and soil. Roads, snow and water are painted over it.
  const soil = deriveRng(data.seed, 0x47524149);
  for (const size of [128, 512]) {
    grass.width = size; grass.height = size * .75;
    const pixels = grassCtx.createImageData(grass.width, grass.height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const value = rngRange(soil, -1, 1);
      pixels.data[i] = value > 0 ? 218 : 31;
      pixels.data[i + 1] = value > 0 ? 190 : 35;
      pixels.data[i + 2] = value > 0 ? 130 : 23;
      pixels.data[i + 3] = Math.abs(value) * 20;
    }
    grassCtx.putImageData(pixels, 0, 0);
    ctx.drawImage(grass, 0, 0, width, height);
  }
  const roads = data.layout?.roads ?? data.zones.roads ?? [];
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const pass of roadBasePasses(roads)) {
    ctx.strokeStyle = pass.layer === 'shoulder' ? palette.shoulder : color(pass.color);
    ctx.lineWidth = pass.width;
    ctx.save();
    if (pass.layer === 'shoulder') { ctx.shadowColor = palette.shoulder; ctx.shadowBlur = 3 * scale; }
    ctx.stroke(polyline(pass.road.points)); ctx.restore();
  }
  const roadRng = deriveRng(data.seed, 0x52555453);
  // One path for both wheel ruts so junctions don't accumulate opacity.
  const ruts = new Path2D();
  for (const road of roads) {
    const path = polyline(road.points);
    ctx.save();
    ctx.strokeStyle = road.surface === 'cobble' ? 'rgba(59,57,48,.1)' : 'rgba(191,174,134,.15)';
    ctx.lineWidth = road.halfWidth * .85;
    ctx.stroke(path); ctx.restore();
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1]!, b = road.points[i]!;
      const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
      if (length < 1) continue;
      for (const side of [-1, 1]) {
        const offset = side * road.halfWidth * .42 / length;
        if (road.surface === 'dirt') {
          ruts.moveTo(a.x - dy * offset, a.y + dx * offset);
          ruts.lineTo(b.x - dy * offset, b.y + dx * offset);
        }
        for (let d = 0; d < length; d += rngRange(roadRng, 1, 4)) {
          const margin = side * (road.halfWidth + rngRange(roadRng, -3, 2));
          ctx.fillStyle = margin * side > road.halfWidth ? 'rgba(117,91,59,.35)' : 'rgba(230,205,157,.32)';
          ctx.fillRect(a.x + (dx * d - dy * margin) / length, a.y + (dy * d + dx * margin) / length, 1.6, 1);
        }
      }
    }
  }
  ctx.strokeStyle = 'rgba(67,46,28,.23)'; ctx.lineWidth = 1.6; ctx.stroke(ruts);

  drawHabitation(ctx, data);

  if (palette.snowCover > 0) {
    // Ground snow survives clear weather; exposed tracks keep roads readable.
    ctx.save(); ctx.fillStyle = color(palette.snow); ctx.globalAlpha = palette.snowCover;
    ctx.fillRect(0, 0, width, height); ctx.globalAlpha = 1;
    const snowRng = deriveRng(data.seed, 0x534e4f47);
    for (let patch = 0; patch < 700; patch++) {
      ctx.fillStyle = patch % 3 ? 'rgba(255,255,255,.12)' : 'rgba(112,132,139,.08)';
      ctx.beginPath(); ctx.ellipse(rngRange(snowRng, 0, width), rngRange(snowRng, 0, height), rngRange(snowRng, 4, 22), rngRange(snowRng, 2, 7), -.3, 0, Math.PI * 2); ctx.fill();
    }
    for (const road of roads) {
      ctx.strokeStyle = 'rgba(119,117,103,.48)'; ctx.lineWidth = road.halfWidth * .85;
      ctx.stroke(polyline(road.points));
    }
    ctx.restore();
  }

  if (data.season === 'autumn') {
    const leaves = deriveRng(data.seed, 0x4c454146);
    for (let i = 0; i < data.kinds.length; i++) {
      if (!isDeciduousKind(data.kinds[i]!)) continue;
      for (let leaf = 0; leaf < 12; leaf++) {
        ctx.fillStyle = ['#b67c39', '#976035', '#c69b48'][leaf % 3]!;
        ctx.globalAlpha = .42;
        ctx.fillRect((i % data.terrain.cols + .5) * data.terrain.cell + rngRange(leaves, -14, 14), (Math.floor(i / data.terrain.cols) + .5) * data.terrain.cell + rngRange(leaves, -14, 14), 1.3, .8);
      }
    }
    ctx.globalAlpha = 1;
  }

  if (data.zones.river) {
    const bank = polygon(riverOutline(data, 1, 2.5));
    const water = polygon(riverOutline(data));
    ctx.save();
    ctx.fillStyle = palette.bank; ctx.shadowColor = palette.bank; ctx.shadowBlur = 5 * scale;
    ctx.fill(bank); ctx.shadowBlur = 0;
    // Tributary caps are round and merge into the main channel.
    for (const branch of data.zones.river.branches ?? []) {
      ctx.lineWidth = branch.halfWidth * 2 + 10; ctx.strokeStyle = palette.bank;
      ctx.stroke(polyline(branch.points));
    }
    const [shallow, deep] = WATER_COLORS[data.season ?? 'summer'];
    ctx.fillStyle = shallow; ctx.fill(water);
    for (const branch of data.zones.river.branches ?? []) {
      ctx.lineWidth = branch.halfWidth * 2; ctx.strokeStyle = shallow; ctx.stroke(polyline(branch.points));
    }
    ctx.fillStyle = deep;
    for (let band = 0; band < 8; band++) {
      ctx.globalAlpha = .2;
      ctx.fill(polygon(riverOutline(data, .94 - band * .083)));
    }
    ctx.globalAlpha = 1;
    for (const branch of data.zones.river.branches ?? []) {
      ctx.lineWidth = branch.halfWidth * 1.5; ctx.strokeStyle = deep; ctx.stroke(polyline(branch.points));
    }
    ctx.fillStyle = 'rgba(41,75,87,.16)'; ctx.fill(polygon(riverOutline(data, .42)));
    // Fine ripples and pale rapid streaks follow the real water footprint.
    for (let dot = 0; dot < 2800; dot++) {
      const x = rngRange(rng, 0, width), y = rngRange(rng, 0, height);
      if (!isRiverAt(data.zones, data.seed, x, y)) continue;
      const rapid = isRapidsAt(data.zones, data.seed, x, y);
      ctx.strokeStyle = rapid ? 'rgba(201,218,200,.65)' : 'rgba(158,188,179,.2)';
      ctx.lineWidth = rapid ? .9 : .45;
      ctx.beginPath(); ctx.moveTo(x, y);
      const vertical = data.zones.river.orientation === 'vertical';
      ctx.lineTo(x + (vertical ? .6 : rngRange(rng, 1, 5)), y + (vertical ? rngRange(rng, 1, 5) : .4)); ctx.stroke();
    }
    ctx.restore();
  }

  if (data.zones.river) drawRiverMargins(ctx, data, riverOutline(data, 1, 3));

  // Subtle contour edges distinguish terraces from ordinary changes in grass.
  // Loose pebbles and driftwood follow the banks, never blocking a crossing.
  if (data.zones.river) {
    for (const point of riverOutline(data, 1, 3).filter((_, index) => index % 4 === 0)) {
      ctx.fillStyle = region.stone; ctx.globalAlpha = .35;
      ctx.beginPath(); ctx.ellipse(point.x + rngRange(rng, -2, 2), point.y + rngRange(rng, -2, 2), rngRange(rng, .6, 1.8), .6, rngRange(rng, 0, Math.PI), 0, Math.PI * 2); ctx.fill();
      if (rngRange(rng, 0, 1) < .14) { ctx.strokeStyle = '#75634d'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(point.x, point.y); ctx.lineTo(point.x + 4, point.y + 1.2); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
  }
  const elevation = data.terrain.elevation;
  if (elevation) {
    ctx.strokeStyle = 'rgba(64,53,36,.19)'; ctx.lineWidth = .6;
    for (const level of [18, 38, 58]) {
      ctx.beginPath();
      for (let row = 0; row + 1 < elevation.rows; row++) for (let col = 0; col + 1 < elevation.cols; col++) {
        const i = row * elevation.cols + col;
        const corners = [
          { x: col * elevation.cell, y: row * elevation.cell, h: elevation.heights[i]! },
          { x: (col + 1) * elevation.cell, y: row * elevation.cell, h: elevation.heights[i + 1]! },
          { x: col * elevation.cell, y: (row + 1) * elevation.cell, h: elevation.heights[i + elevation.cols]! },
          { x: (col + 1) * elevation.cell, y: (row + 1) * elevation.cell, h: elevation.heights[i + elevation.cols + 1]! },
        ];
        for (const triangle of [[0, 2, 1], [1, 2, 3]]) {
          const intersections: Vec2[] = [];
          for (let edge = 0; edge < 3; edge++) {
            const a = corners[triangle[edge]!]!, b = corners[triangle[(edge + 1) % 3]!]!;
            if ((a.h < level) === (b.h < level)) continue;
            const t = (level - a.h) / (b.h - a.h);
            intersections.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
          }
          if (intersections.length === 2) { ctx.moveTo(intersections[0]!.x, intersections[0]!.y); ctx.lineTo(intersections[1]!.x, intersections[1]!.y); }
        }
      }
      ctx.stroke();
    }
  }
  drawGroundTransitions(ctx, data);
  if (data.zones.river) finishRiver(ctx, data);
  return canvas;
}


export const WATER_COLORS = {
  spring: ['#698f7d', '#275669'], summer: ['#7b9b7e', '#215963'],
  autumn: ['#948961', '#39595c'], winter: ['#9cb3b5', '#405d75'],
} as const;

function finishRiver(ctx: CanvasRenderingContext2D, data: TerrainData): void {
  const river = data.zones.river!;
  const water = polygon(riverOutline(data));
  const rng = deriveRng(data.seed, 0x42414e4b);
  ctx.save();
  ctx.strokeStyle = 'rgba(55,42,27,.38)';
  ctx.lineWidth = 3;
  ctx.stroke(water);
  ctx.save();
  ctx.clip(water);
  ctx.strokeStyle = 'rgba(220,236,206,.58)';
  ctx.lineWidth = 2;
  ctx.setLineDash([3, 5, 7, 12]);
  ctx.stroke(water);
  ctx.setLineDash([]);
  for (const bridge of data.zones.bridges) {
    ctx.save();
    ctx.translate(bridge.x, bridge.y);
    if (bridge.axis === 'vertical') ctx.rotate(Math.PI / 2);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 24; i++) {
        const distance = rngRange(rng, 0, 14);
        ctx.fillStyle = 'rgba(222,241,229,.55)';
        ctx.beginPath();
        ctx.ellipse(rngRange(rng, -10, 10), side * (bridge.halfWidth + distance), 1.5, .8, 0, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
    ctx.restore();
  }
  if (data.season === 'winter') {
    ctx.fillStyle = 'rgba(220,237,240,.76)';
    for (const p of riverOutline(data, .96)) {
      if (rngRange(rng, 0, 1) > .24) continue;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rngRange(rng, 3, 13), rngRange(rng, 2, 6), rngRange(rng, 0, Math.PI), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  // The opaque terrain shader uses the texture's spare alpha channel as a water mask.
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = .5;
  ctx.fillStyle = ctx.strokeStyle = '#000';
  ctx.fill(water);
  ctx.lineCap = 'round';
  for (const branch of river.branches ?? []) {
    ctx.lineWidth = branch.halfWidth * 2;
    ctx.stroke(polyline(branch.points));
  }
  ctx.restore();
}
