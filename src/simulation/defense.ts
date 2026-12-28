import { insidePatrolArea } from './patrol';
import { nearestOpenCell } from './terrain';
import type { PatrolArea, Terrain, Vec2 } from './types';

/**
 * Candidate fighting positions inside a defensive sector. A 3x3 grid gives
 * soldiers room to shift toward a changing threat without leaving the area;
 * blocked points snap to nearby open ground and stay inside the marked bounds.
 */
export function defenseStations(terrain: Terrain, area: PatrolArea): Vec2[] {
  const points: Vec2[] = [];
  const add = (point: Vec2): void => {
    if (points.some((other) => Math.hypot(other.x - point.x, other.y - point.y) < 16)) return;
    points.push(point);
  };
  for (const fy of [0.15, 0.5, 0.85]) {
    for (const fx of [0.15, 0.5, 0.85]) {
      const desired = {
        x: area.min.x + (area.max.x - area.min.x) * fx,
        y: area.min.y + (area.max.y - area.min.y) * fy,
      };
      const open = nearestOpenCell(terrain, desired, 3);
      if (open && insidePatrolArea(area, open)) add(open);
    }
  }
  if (points.length >= 2) return points;
  for (let row = 0; row < terrain.rows && points.length < 9; row++) {
    for (let col = 0; col < terrain.cols && points.length < 9; col++) {
      const pos = { x: (col + 0.5) * terrain.cell, y: (row + 0.5) * terrain.cell };
      if (!insidePatrolArea(area, pos) || terrain.blocked[row * terrain.cols + col] === 1) continue;
      add(pos);
    }
  }
  return points;
}
