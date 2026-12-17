import type { Terrain, Vec2 } from '../simulation/types';

/**
 * Battlefield dimensions are chosen per campaign sector. Dimensions are logical
 * simulation pixels; the terrain grid uses a fixed cell so every preset has a
 * whole number of columns and rows.
 */
export type BattlefieldSizeId = 'small' | 'medium' | 'large';

export interface BattlefieldProfile {
  id: BattlefieldSizeId;
  label: string;
  description: string;
  width: number;
  height: number;
  cell: number;
  /** Maximum friendly roster while this footprint is active; larger rosters may carry into smaller sectors. */
  maxSquad: number;
}

export const BATTLEFIELD_CELL = 24;

export const BATTLEFIELD_PROFILES: Record<BattlefieldSizeId, BattlefieldProfile> = {
  small: {
    id: 'small', label: 'Small', description: 'Quick, concentrated battles',
    width: 960, height: 720, cell: BATTLEFIELD_CELL, maxSquad: 14,
  },
  medium: {
    id: 'medium', label: 'Medium', description: 'Standard tactical campaign',
    width: 1440, height: 960, cell: BATTLEFIELD_CELL, maxSquad: 20,
  },
  large: {
    id: 'large', label: 'Large', description: 'Extended battles with multiple squads',
    width: 1920, height: 1440, cell: BATTLEFIELD_CELL, maxSquad: 28,
  },
};

export const BATTLEFIELD_SIZE_IDS: readonly BattlefieldSizeId[] = ['small', 'medium', 'large'];

/** Largest roster any footprint can support, used for carried-over save validation. */
export const MAX_SQUAD_CAP = Math.max(...BATTLEFIELD_SIZE_IDS.map((id) => BATTLEFIELD_PROFILES[id].maxSquad));

export function isBattlefieldSizeId(value: unknown): value is BattlefieldSizeId {
  return value === 'small' || value === 'medium' || value === 'large';
}

export function battlefieldProfile(id: BattlefieldSizeId): BattlefieldProfile {
  return BATTLEFIELD_PROFILES[id];
}

/** Vertical gameplay anchors derived from the current battlefield height. */
export interface BattlefieldMetrics {
  profile: BattlefieldProfile;
  width: number;
  height: number;
  cols: number;
  rows: number;
  cell: number;
  lineY: number;
  breakthroughY: number;
  deploymentZone: { yMin: number; yMax: number };
  thresholdY: number;
  captureZone: Vec2;
  assembly: { startY: number; endY: number };
}

type TerrainLike = Pick<Terrain, 'cols' | 'rows' | 'cell'>;

function profileForDimensions(width: number, height: number): BattlefieldProfile {
  return BATTLEFIELD_SIZE_IDS
    .map((id) => BATTLEFIELD_PROFILES[id])
    .find((profile) => profile.width === width && profile.height === height)
    ?? BATTLEFIELD_PROFILES.small;
}

function metricsFor(cols: number, rows: number, cell: number): BattlefieldMetrics {
  const width = cols * cell;
  const height = rows * cell;
  const deploymentZone = { yMin: height - 160, yMax: height - 12 };
  return {
    profile: profileForDimensions(width, height),
    width, height, cols, rows, cell,
    lineY: height - 80,
    breakthroughY: height - 56,
    deploymentZone,
    thresholdY: 56,
    captureZone: { x: width / 2, y: Math.round(height * 112 / 720) },
    assembly: { startY: deploymentZone.yMin - 188, endY: deploymentZone.yMin - 20 },
  };
}

const terrainMetrics = new WeakMap<TerrainLike, BattlefieldMetrics>();
const sizeMetrics = new Map<BattlefieldSizeId, BattlefieldMetrics>();

export function battlefieldMetrics(terrain: TerrainLike): BattlefieldMetrics {
  const cached = terrainMetrics.get(terrain);
  if (cached) return cached;
  const metrics = metricsFor(terrain.cols, terrain.rows, terrain.cell);
  terrainMetrics.set(terrain, metrics);
  return metrics;
}

export function battlefieldMetricsForSize(id: BattlefieldSizeId): BattlefieldMetrics {
  const cached = sizeMetrics.get(id);
  if (cached) return cached;
  const profile = BATTLEFIELD_PROFILES[id];
  const metrics = metricsFor(Math.floor(profile.width / profile.cell), Math.floor(profile.height / profile.cell), profile.cell);
  sizeMetrics.set(id, metrics);
  return metrics;
}

export function fieldWidth(terrain: TerrainLike): number {
  return terrain.cols * terrain.cell;
}

export function fieldHeight(terrain: TerrainLike): number {
  return terrain.rows * terrain.cell;
}

/** Starting riflemen sit in the southern deployment area, centred on any width. */
export function startingSquadPositions(terrain: TerrainLike, count: number): Vec2[] {
  const metrics = battlefieldMetrics(terrain);
  const spread = metrics.width / 960;
  return Array.from({ length: count }, (_, index) => ({
    x: metrics.width / 2 + (index - (count - 1) / 2) * 100 * spread,
    y: metrics.lineY - (index === 0 || index === count - 1 ? 40 : 20),
  }));
}
