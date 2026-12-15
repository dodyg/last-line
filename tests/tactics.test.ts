import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/simulation/simulation';
import { formations } from '../src/simulation/tactics';

describe('field orders', () => {
  function fixture() {
    const sim = new Simulation(2026);
    const units = sim.state.units.filter(u => u.team === 'friendly');
    return { sim, units, ids: units.map(u => u.id) };
  }

  it.each(formations)('previews %s without issuing orders and uses those destinations', shape => {
    const { sim, units, ids } = fixture();
    const before = sim.snapshot(), pos = { x: 480, y: 580 };
    const slots = sim.previewFormation(ids, pos, shape);
    expect(slots).toHaveLength(ids.length);
    expect(sim.snapshot()).toEqual(before);
    expect(sim.command({ type: 'moveGroup', unitIds: ids, pos, formation: shape }).ok).toBe(true);
    expect(units.map(u => u.moveGoal)).toEqual(expect.arrayContaining(slots));
    expect(new Set(slots.map(p => p.x + '/' + p.y)).size).toBe(ids.length);
  });

  it('freezes time and releases independent moves on the same tick, then waits for arrival', () => {
    const { sim, units, ids } = fixture();
    sim.orders.begin();
    const before = sim.snapshot();
    sim.command({ type: 'move', unitId: ids[0]!, pos: { x: 370, y: 555 } });
    sim.command({ type: 'moveGroup', unitIds: [ids[0]!], pos: { x: 420, y: 560 }, append: true });
    sim.command({ type: 'move', unitId: ids[1]!, pos: { x: 580, y: 565 } });
    sim.command({ type: 'posture', unitIds: [ids[0]!], stance: 'prone', crawling: false });
    sim.step();
    expect(sim.snapshot()).toEqual(before);
    sim.orders.finish(true);
    const events = sim.step().filter(e => e.type === 'moveOrdered');
    expect(events.map(e => e.unitId)).toEqual(ids.slice(0, 2));
    expect(sim.orders.list).toHaveLength(2);
    for (let i = 0; sim.orders.list.length && i < 600; i++) sim.step();
    expect(sim.orders.list).toHaveLength(0);
    expect(units[0]!.stance).toBe('prone');
  });

  it('keeps a pre-move behavior order and adjusts cohesion only for formation members', () => {
    const { sim, units, ids } = fixture();
    const pair = ids.slice(0, 2);
    sim.orders.begin();
    sim.command({ type: 'fireOrder', unitIds: pair, order: 'returnFire' });
    sim.command({ type: 'moveGroup', unitIds: pair, pos: { x: 455, y: 480 }, formation: 'line' });
    expect(sim.orders.list).toHaveLength(2);
    sim.orders.finish(true);
    units[1]!.pos = { x: units[0]!.pos.x + 26, y: units[0]!.pos.y };
    sim.step();
    expect(units[0]!.fireOrder).toBe('returnFire');
    expect(sim.orders.speed(pair[0]!)).toBe(1.04);
    expect(sim.orders.speed(ids[2]!)).toBe(1);
    units[1]!.pos.x += 160;
    for (let i = 0; i < 6; i++) sim.step();
    expect(sim.orders.speed(pair[0]!)).toBe(.94);
  });

  it('restores a live route after discard and preserves unselected members on replacement', () => {
    const { sim, ids } = fixture();
    sim.command({ type: 'moveGroup', unitIds: ids, pos: { x: 430, y: 550 }, append: true });
    sim.orders.begin();
    sim.orders.remove(0);
    sim.orders.finish(false);
    expect(sim.orders.list).toHaveLength(1);
    sim.command({ type: 'move', unitId: ids[0]!, pos: { x: 480, y: 580 } });
    expect(sim.orders.list[0]?.command.unitIds).toEqual(ids.slice(1));
    expect(sim.orders.speed(ids[0]!)).toBe(1);
  });

  it('ignores fallen members and reports a rejected queued move without retrying forever', () => {
    const { sim, ids, units } = fixture();
    sim.orders.begin();
    sim.command({ type: 'moveGroup', unitIds: ids, pos: { x: -20, y: 550 } });
    units[0]!.dead = true;
    sim.orders.finish(true);
    sim.step();
    expect(sim.orders.warning).toMatch(/outside/);
    expect(sim.orders.list).toHaveLength(0);
  });
});
