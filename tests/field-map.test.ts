import { expect, it } from 'vitest';
import { Simulation } from '../src/simulation/simulation';
import { concealed } from '../src/render/app/field-map';

it('estimates movement without changing the game and respects hidden contacts', () => {
  const sim = new Simulation(99), u = sim.state.units[0]!;
  const before = sim.snapshot();
  expect(sim.travelEstimate(u, {x: 510, y: 575})).toContain('s');
  expect(sim.visibleGround(u, u.pos)).toBe(true);
  expect(sim.groundCover(u.pos)).toBeGreaterThanOrEqual(0);
  expect(sim.snapshot()).toEqual(before);
  const hidden = { ...u, team: 'enemy' as const, role: 'infiltrator' as const, detectedUntil: 10 };
  expect(concealed(hidden, 9)).toBe(false);
  expect(concealed(hidden, 11)).toBe(true);
});
