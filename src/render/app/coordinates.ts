import { CONFIG } from '../../content/config';

/** Presentation scale only; simulation values remain logical pixels. */
export const WORLD_UNITS_PER_PIXEL = 1 / 24;
export interface FieldBounds { width: number; height: number }

// Callers without a generated map keep the original small-map origin.
const DEFAULT_FIELD: FieldBounds = CONFIG.field;

export function simulationToWorld(x: number, y: number, height = 0, field: FieldBounds = DEFAULT_FIELD): [number, number, number] {
  return [(x - field.width / 2) * WORLD_UNITS_PER_PIXEL, height, (y - field.height / 2) * WORLD_UNITS_PER_PIXEL];
}

export function worldToSimulation(x: number, z: number, field: FieldBounds = DEFAULT_FIELD): { x: number; y: number } {
  return { x: x / WORLD_UNITS_PER_PIXEL + field.width / 2, y: z / WORLD_UNITS_PER_PIXEL + field.height / 2 };
}

export function insideField(x: number, y: number, field: FieldBounds = DEFAULT_FIELD): boolean {
  return x >= 0 && y >= 0 && x < field.width && y < field.height;
}
