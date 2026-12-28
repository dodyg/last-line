import type { TerrainData } from '../../simulation/terrain';
import { distanceToRoad, isRiverAt, isFoliageKind, TERRAIN_KIND } from '../../simulation/terrain';
import { nearestRoadPoint } from '../../simulation/landscape-details';
import { deriveRng, rngRange } from '../../simulation/rng';
import { fieldHeight, fieldWidth } from '../../content/map-sizes';
import { seasonPalette } from './season-palette';
import { isNorthAfricanCountry } from '../../content/campaigns';
import { fenceSegments } from './fences';

/** Map-owned wear and soft contact shading cost no additional runtime passes. */
export function drawGroundTransitions(ctx: CanvasRenderingContext2D, data: TerrainData): void {
  const rng = deriveRng(data.seed, 0x534f494c), { cell, cols } = data.terrain;
  ctx.save();
  const fences = new Path2D();
  const shade = (x: number, y: number, rx: number, ry: number, opacity: number) => {
    ctx.save(); ctx.translate(x, y); ctx.scale(rx, ry);
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, `rgba(32,29,21,${opacity})`); gradient.addColorStop(1, 'rgba(32,29,21,0)');
    ctx.fillStyle = gradient; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
  };
  for (let i = 0; i < data.kinds.length; i++) {
    const kind = data.kinds[i]!, x = (i % cols + .5) * cell, y = (Math.floor(i / cols) + .5) * cell;
    if (isRiverAt(data.zones, data.seed, x, y)) continue;
    if (isFoliageKind(kind)) {
      const low = kind === TERRAIN_KIND.tallGrass || kind === TERRAIN_KIND.shrub;
      shade(x, y, low ? 8 : 19, low ? 6 : 15, low ? .13 : .32);
      if (low) continue;
      shade(x, y, 7, 6, .38);
      for (let n = 0; n < 14; n++) {
        const px = x + rngRange(rng, -12, 12), py = y + rngRange(rng, -10, 10);
        if (isRiverAt(data.zones, data.seed, px, py)) continue;
        ctx.fillStyle = data.season === 'winter' ? 'rgba(83,75,57,.12)' : data.season === 'autumn' ? 'rgba(153,98,39,.32)' : 'rgba(92,78,44,.23)';
        ctx.fillRect(px, py, rngRange(rng, .7, 2), .7);
      }
    } else if (kind === TERRAIN_KIND.stoneFence || kind === TERRAIN_KIND.woodFence) {
      for (const { from, to } of fenceSegments(data.terrain, data.kinds, i % cols, Math.floor(i / cols))) {
        fences.moveTo(from.x, from.y); fences.lineTo(to.x, to.y);
      }
    } else if (kind === TERRAIN_KIND.rocks || kind === TERRAIN_KIND.obstacle) {
      shade(x, y, 9, 7, .22);
    }
  }
  // Stroke all runs together to keep corners even and gate openings clear.
  ctx.save();
  ctx.lineCap = 'butt';
  for (const width of [8, 5, 2]) {
    ctx.lineWidth = width;
    ctx.strokeStyle = width === 2 ? 'rgba(30,26,18,.24)' : 'rgba(71,53,29,.11)';
    ctx.stroke(fences);
  }
  ctx.restore();
  for (const building of data.buildings) {
    const x = building.col * cell, y = building.row * cell, w = building.cols * cell, h = building.rows * cell;
    // A soft narrow perimeter anchors walls without painting a directional shadow.
    ctx.save(); ctx.shadowBlur = 12; ctx.shadowColor = 'rgba(27,25,20,.62)';
    ctx.fillStyle = 'rgba(47,39,25,.68)'; ctx.fillRect(x, y, w, h); ctx.restore();
    ctx.strokeStyle = 'rgba(47,39,25,.22)'; ctx.lineWidth = 3; ctx.strokeRect(x, y, w, h);
    for (let n = 0; n < 18; n++) {
      const px = x + rngRange(rng, -7, w + 7), py = y + rngRange(rng, -7, h + 7);
      if (!isRiverAt(data.zones, data.seed, px, py)) shade(px, py, 4, 2, .07);
    }
  }
  // Patchy soil outside road shoulders connects roads to the surrounding grass.
  for (const road of data.layout?.roads ?? data.zones.roads ?? []) {
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1]!, b = road.points[i]!, dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
      if (length < 1) continue;
      for (let d = 0; d < length; d += 9) for (const side of [-1, 1]) {
        const offset = side * (road.halfWidth + rngRange(rng, 1, 5));
        const x = a.x + dx * d / length - dy / length * offset, y = a.y + dy * d / length + dx / length * offset;
        if (!isRiverAt(data.zones, data.seed, x, y)) shade(x, y, rngRange(rng, 3, 7), 3, .12);
      }
    }
  }
  ctx.restore();
}

/** Low-contrast, bounded patches read as land use rather than a noise filter. */
export function drawMeadows(ctx: CanvasRenderingContext2D, data: TerrainData): void {
  const rng = deriveRng(data.seed, 0x4d454144);
  const winter = data.season === 'winter';
  const arid = isNorthAfricanCountry(data.campaignCountry);
  const width = fieldWidth(data.terrain), height = fieldHeight(data.terrain);
  ctx.save(); ctx.filter = 'blur(3px)';
  for (let patch = 0; patch < 150; patch++) {
    const x = rngRange(rng, 0, width), y = rngRange(rng, 0, height);
    const radius = rngRange(rng, 9, 48);
    ctx.fillStyle = arid ? (patch % 3 === 0 ? 'rgba(201,170,105,.16)' : 'rgba(114,108,66,.1)')
      : winter ? 'rgba(140,145,128,.06)' : patch % 3 === 0 ? 'rgba(179,153,89,.14)' : 'rgba(40,65,38,.12)';
    ctx.beginPath();
    for (let i = 0; i < 14; i++) {
      const angle = i / 14 * Math.PI * 2, r = radius * rngRange(rng, .65, 1.1);
      const px = x + Math.cos(angle) * r, py = y + Math.sin(angle) * r * .58;
      if (!i) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // Short blades remain below unit contrast at the normal tactical zoom.
  ctx.strokeStyle = arid ? 'rgba(110,104,66,.09)' : winter ? 'rgba(94,100,85,.06)' : 'rgba(53,70,33,.10)'; ctx.lineWidth = .45;
  ctx.beginPath();
  for (let blade = 0; blade < 6500; blade++) {
    const x = rngRange(rng, 0, width), y = rngRange(rng, 0, height);
    ctx.moveTo(x, y); ctx.lineTo(x + .7, y - rngRange(rng, .7, 2));
  }
  ctx.stroke();
}

export function drawHabitation(ctx: CanvasRenderingContext2D, data: TerrainData): void {
  if (!data.layout) return;
  const rng = deriveRng(data.seed, 0x59415244), cell = data.terrain.cell;
  const palette = seasonPalette(data.season, data.campaignCountry);
  const arid = isNorthAfricanCountry(data.campaignCountry);
  for (const lot of data.layout.lots ?? []) {
    const x = lot.col * cell, y = lot.row * cell, w = lot.cols * cell, h = lot.rows * cell;
    ctx.fillStyle = lot.use === 'farmyard' ? palette.yard : lot.use === 'churchyard' ? (arid ? palette.yard : '#7f8660') : arid ? palette.pasture : '#7a8051';
    ctx.globalAlpha = .6; ctx.fillRect(x + 3, y + 3, w - 6, h - 6); ctx.globalAlpha = 1;
    if (lot.use === 'garden') {
      for (let row = 12; row < h - 8; row += 7) {
        ctx.fillStyle = '#726548'; ctx.globalAlpha = .48; ctx.fillRect(x + 12, y + row, w - 24, 3);
        ctx.fillStyle = '#4d6438'; ctx.fillRect(x + 14, y + row, w - 28, 1.5);
      }
      ctx.globalAlpha = 1;
      // Low garden borders and seasonal rows are painted into the terrain once.
      ctx.fillStyle = '#6a5238';
      ctx.fillRect(x + 6, y + 6, w - 12, 1.4);
      ctx.fillRect(x + 6, y + 6, 1.4, h - 12);
      for (let u = 7; u < w - 6; u += 9) ctx.fillRect(x + u, y + 5, 2.4, 3.4);
      for (let u = 14; u < w - 12; u += 5) {
        for (let v = 12; v < h - 8; v += 7) {
          ctx.fillStyle = data.season === 'winter' ? '#d6dcd7' : v % 2 ? '#799252' : '#485e38';
          ctx.beginPath(); ctx.arc(x + u, y + v, 1.85, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = data.season === 'winter' ? '#c9cfc7' : data.season === 'autumn' ? '#d78239' : u % 2 ? '#e1bb65' : '#bd6451';
        ctx.fillRect(x + u, y + h - 7, 3, 2.5);
      }
    } else if (lot.use === 'churchyard') {
      if (arid) {
        // A mosque or zaouia courtyard: pale paving with a few palms and a basin.
        ctx.fillStyle = 'rgba(204,188,152,.5)'; ctx.fillRect(x + 10, y + 10, w - 20, h - 20);
        ctx.strokeStyle = 'rgba(128,112,82,.4)'; ctx.lineWidth = 1.3; ctx.strokeRect(x + 10, y + 10, w - 20, h - 20);
        for (let u = 16; u < w - 12; u += 18) for (let v = 16; v < h - 12; v += 18) {
          ctx.fillStyle = 'rgba(76,104,63,.65)'; ctx.beginPath(); ctx.arc(x + u, y + v, 2.2, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        for (let row = 16; row < h - 10; row += 14) for (let col = 15; col < w - 10; col += 15) {
          ctx.fillStyle = 'rgba(63,65,48,.3)'; ctx.fillRect(x + col + 1, y + row + 1, 4, 7);
          ctx.fillStyle = '#aca78d'; ctx.fillRect(x + col, y + row, 3, 5);
        }
      }
    } else {
      ctx.strokeStyle = 'rgba(73,59,40,.24)'; ctx.lineWidth = 1.3;
      for (const offset of [-3, 3]) {
        ctx.beginPath(); ctx.moveTo(x + w / 2 + offset, y + 5); ctx.lineTo(x + w / 2 + offset + 3, y + h - 6); ctx.stroke();
      }
    }
    for (let dot = 0; dot < 65; dot++) {
      ctx.fillStyle = dot % 2 ? 'rgba(206,192,151,.14)' : 'rgba(62,54,35,.12)';
      ctx.fillRect(x + rngRange(rng, 4, w - 4), y + rngRange(rng, 4, h - 4), 1, .7);
    }
  }
  // Frontage wear connects the nearest actual door to a projected street point.
  for (const building of data.buildings) {
    const center = { x: (building.col + building.cols / 2) * cell, y: (building.row + building.rows / 2) * cell };
    const to = nearestRoadPoint(data.layout, center);
    const dx = to.x - center.x, dy = to.y - center.y;
    const horizontal = Math.abs(dx) > Math.abs(dy);
    const from = horizontal ? { x: center.x + Math.sign(dx) * building.cols * cell / 2, y: center.y }
      : { x: center.x, y: center.y + Math.sign(dy) * building.rows * cell / 2 };
    if (Math.hypot(to.x - from.x, to.y - from.y) > 120) continue;
    if (Array.from({ length: 16 }, (_, i) => i / 15).some((t) => isRiverAt(data.zones, data.seed, from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t))) continue;
    const heavy = building.kind === 'barn' || building.kind === 'windmill' || building.kind === 'caravanserai';
    ctx.strokeStyle = heavy ? 'rgba(103,83,53,.4)' : 'rgba(175,157,112,.6)';
    ctx.lineWidth = heavy ? 9 : 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
  }
  // Narrow silt drainage margins follow Dutch parcels; road crossings stay dry.
  if (data.campaignCountry === 'netherlands') {
    for (const field of data.layout.fields) {
      const x = (field.col + field.cols) * cell + 4;
      ctx.strokeStyle = 'rgba(66,74,55,.6)'; ctx.lineWidth = 2.3;
      for (let y = field.row * cell; y < (field.row + field.rows) * cell; y += 4) {
        const point = { x, y };
        if (isRiverAt(data.zones, data.seed, x, y) || data.layout.roads.some((road) => distanceToRoad(road, point) < road.halfWidth + 7)) continue;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 3); ctx.stroke();
      }
    }
  }
}

/** Ragged land-side margins preserve the exact simulation water contour. */
export function drawRiverMargins(ctx: CanvasRenderingContext2D, data: TerrainData, outline: readonly { x: number; y: number }[]): void {
  const rng = deriveRng(data.seed, 0x42414e4b);
  for (let i = 0; i < outline.length; i += 2) {
    const point = outline[i]!;
    if (data.zones.bridges.some((bridge) => Math.hypot(point.x - bridge.x, point.y - bridge.y) < bridge.halfLength + 12)) continue;
    const x = point.x + rngRange(rng, -3, 3), y = point.y + rngRange(rng, -3, 3);
    if (isRiverAt(data.zones, data.seed, x, y)) continue;
    ctx.fillStyle = i % 4 === 0 ? 'rgba(77,79,47,.48)' : 'rgba(119,103,70,.42)';
    ctx.beginPath(); ctx.ellipse(x, y, rngRange(rng, 2, 6), rngRange(rng, 1, 3), rngRange(rng, 0, Math.PI), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(57,78,43,.48)'; ctx.lineWidth = .65;
    ctx.beginPath();
    for (let reed = 0; reed < 3; reed++) { ctx.moveTo(x + reed, y); ctx.lineTo(x + reed - .6, y - rngRange(rng, 2, 4)); }
    ctx.stroke();
  }
  for (const bridge of data.zones.bridges) {
    for (const sign of [-1, 1]) {
      const x = bridge.x + (bridge.axis === 'horizontal' ? sign * (bridge.halfLength + 9) : 0);
      const y = bridge.y + (bridge.axis === 'vertical' ? sign * (bridge.halfLength + 9) : 0);
      ctx.fillStyle = 'rgba(108,91,61,.2)'; ctx.beginPath();
      ctx.ellipse(x, y, bridge.axis === 'horizontal' ? 14 : 8, bridge.axis === 'vertical' ? 14 : 8, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
}
