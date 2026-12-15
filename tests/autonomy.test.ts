import { it, expect } from 'vitest';
import { Simulation } from '../src/simulation/simulation';
import { actingLeader } from '../src/simulation/autonomy';

it('prefers the officer and promotes a surviving veteran', () => {
  const { state } = new Simulation(99);
  const [first, second] = state.units;
  first!.role = 'officer'; second!.xp = 30;
  expect(actingLeader(state.units)).toBe(first);
  first!.dead = true;
  expect(actingLeader(state.units)).toBe(second);
});

it('uses designated fallback before regrouping without redirecting a moving soldier', () => {
  const { state, orders } = new Simulation(99);
  const [a,b] = state.units;
  const dest = { x: 460, y: 340 };
  orders.fallback.set(a!.id, dest);
  orders.groups.set(1, [a!.id,b!.id]);
  a!.health = 18;
  const points: unknown[] = [];
  const update = () => orders.autonomy.update(state, orders, (_, p) => { points.push(p); return true; });
  update();
  expect(points).toHaveLength(0);
  orders.autonomy.retreat = 35;
  orders.autonomy.regroup = true;
  a!.path = [dest]; update();
  expect(points).toHaveLength(0);
  a!.path = []; update();
  expect(points).toEqual([dest]);
});

it('lets low experience soldiers request help and prioritizes the most wounded', () => {
  const sim = new Simulation(99);
  const [medic,a,b] = sim.state.units;
  medic!.role = 'medic';
  a!.health = 42; b!.health = 22;
  a!.xp = b!.xp = 0;
  sim.orders.autonomy.care = 'everyone';
  sim.orders.autonomy.urgentFirst = true;
  sim.step();
  expect(medic!.medicalTargetId).toBe(b!.id);
});
