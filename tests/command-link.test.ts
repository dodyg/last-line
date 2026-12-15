import { expect, it } from 'vitest';
import { commandLink } from '../src/simulation/command-link';
import { Simulation } from '../src/simulation/simulation';

it('reports local, relayed, disrupted and veteran command delays', () => {
  const sim = new Simulation(99);
  const [soldier, leader, radio] = sim.state.units;
  const status = () => commandLink(sim.state.units, [soldier!]);
  const normal = status();
  expect(normal.label).toBe('Runner');
  leader!.role = 'officer';
  leader!.pos = { ...soldier!.pos };
  const local = status();
  expect(local.covered).toBe(1);
  leader!.pinned = true;
  radio!.role = 'radio_engineer';
  const relayed = status();
  expect(relayed.label).toBe('Radio');
  expect(relayed.delay).toBeGreaterThan(local.delay);
  radio!.pinned = true;
  const disrupted = status();
  expect(disrupted.label).toBe('Disrupted');
  expect(disrupted.delay).toBeGreaterThan(normal.delay);
  soldier!.xp = 15;
  expect(status().delay).toBeLessThan(disrupted.delay);
});

it('transmits only on live ticks and dispatches a delayed order once', () => {
  const sim = new Simulation(99), u = sim.state.units[0]!;
  sim.orders.advanced = true;
  sim.command({ type: 'move', unitId: u.id, pos: { x: 425, y: 550 } });
  expect(u.path.length).toBe(0);
  sim.step();
  const ready = sim.orders.list[0]!.readyAt!;
  sim.orders.begin();
  for (let i = 0; i < 100; i++) sim.step();
  expect(sim.state.ticks).toBe(1);
  sim.orders.finish(true);
  while (sim.state.ticks < ready) sim.step();
  expect(u.path.length).toBe(0);
  expect(sim.step().filter(e => e.type === 'moveOrdered')).toHaveLength(1);
  expect(sim.orders.list).toHaveLength(0);
  expect(sim.step().filter(e => e.type === 'moveOrdered')).toHaveLength(0);
});

it('replaces orders in flight and restores immediate dispatch when disabled', () => {
  const sim = new Simulation(99), u = sim.state.units[0]!;
  sim.orders.advanced = true;
  for (const x of [460, 520]) sim.command({ type:'move', unitId:u.id, pos:{x,y:560} });
  expect(sim.orders.list).toHaveLength(1);
  sim.orders.advanced = false;
  sim.step();
  expect(sim.orders.list).toHaveLength(0);
  expect(u.moveGoal!.x).toBeGreaterThan(500);
});
