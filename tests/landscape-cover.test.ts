import { describe, expect, it } from 'vitest';
import { validateSnapshot } from '../src/persistence';
import { landscapeAt, sightFactor, vegetationLine } from '../src/simulation/landscape-cover';
import { Simulation } from '../src/simulation/simulation';
import { generateTerrain, TERRAIN_KIND as K } from '../src/simulation/terrain';
import { treeCellPosition } from '../src/simulation/tree-damage';

function fixture() {
  const data = generateTerrain(2026, false, 2);
  data.kinds.fill(0);
  data.terrain.blocked.fill(0);
  data.terrain.elevation?.heights.fill(0);
  const sim = new Simulation(2026, undefined, data, false);
  const s = sim.state, t = s.terrain, cell = 14 * t.cols + 14;
  const pos = treeCellPosition(t, cell);
  return { sim, s, t, pos, cell, kinds: data.kinds };
}

describe('landscape protection and concealment', () => {
  it('separates grass, shrubs, hedge and mature canopy protection', () => {
    const { sim, pos, cell, kinds } = fixture();
    const values = [K.tallGrass, K.shrub, K.trees, K.oak].map(kind => {
      kinds[cell] = kind;
      expect(sim.groundConcealment(pos)).toBeGreaterThan(.1);
      return sim.groundCover(pos);
    });
    expect(values).toEqual([.02, .08, .28, .37]);
  });

  it('weights intervening growth separately and counts each cell once', () => {
    const { s, cell, kinds, t } = fixture();
    const from = treeCellPosition(t, cell - 2), to = treeCellPosition(t, cell + 2);
    kinds[cell] = K.tallGrass;
    expect(vegetationLine(s, kinds, from, to, 'obstruction')).toBe(.05);
    const sight = sightFactor(s, kinds, from, to);
    kinds[cell] = K.trees;
    expect(sightFactor(s, kinds, from, to)).toBeLessThan(sight);
    expect(vegetationLine(s, kinds, from, to, 'sight')).toBe(1.3);
  });

  it('distinguishes seasonal corn from adjacent bare farmland', () => {
    const { s, t, pos, cell, kinds, sim } = fixture();
    kinds[cell] = K.crops;
    t.corn = new Uint8Array(kinds.length);
    s.season = 'summer';
    expect(sim.groundConcealment(pos)).toBe(0);
    t.corn[cell] = 1;
    expect(sim.groundConcealment(pos)).toBe(.27);
    s.season = 'winter';
    expect(sim.groundConcealment(pos)).toBe(0);
  });

  it('regenerates the same planted fields on resume', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const sim = new Simulation(seed);
      if (!sim.state.terrain.corn?.includes(1)) continue;
      const resumed = Simulation.fromSnapshot(sim.snapshot());
      expect(resumed.state.terrain.corn).toEqual(sim.state.terrain.corn);
      expect(resumed.terrainData().layout?.fields.some(f => f.crop === 'corn')).toBe(true);
      return;
    }
    throw Error('Missing generated cornfields');
  });

  it('accounts for terrain direction and crater eviction', () => {
    const { s, t, pos, cell, kinds } = fixture();
    kinds[cell + 1] = K.rocks;
    expect(landscapeAt(s, pos, treeCellPosition(t, cell + 2)).cover).toBe(.6);
    expect(landscapeAt(s, pos, treeCellPosition(t, cell - 2)).cover).toBe(0);
    kinds[cell + 1] = K.open;
    s.groundImpacts = [{ id: 1, pos, kind: 'artillery', tick: 0 }];
    expect(landscapeAt(s, pos).feature).toBe('Crater');
    s.groundImpacts[0] = { id: 2, pos: treeCellPosition(t, cell - 2), kind: 'mortar', tick: 1 };
    expect(landscapeAt(s, pos).cover).toBe(0);
  });

  it('keeps timber after a tree falls and persists clearing by a later impact', () => {
    const { sim, s, pos, cell } = fixture();
    s.treeDamage = [{ cell, health: 0, kind: K.oak }];
    expect(landscapeAt(s, pos)).toMatchObject({ feature: 'Fallen timber', concealment: 0 });
    s.strikes.push({ id: s.nextEntityId++, pos, landTick: 1, radius: 60, damage: 100, suppressionAmount: 0, source: 'friendly' });
    sim.step();
    expect(s.treeDamage[0]?.cleared).toBe(true);
    const saved = validateSnapshot(sim.snapshot());
    if ('error' in saved) throw Error(saved.error);
    expect(Simulation.fromSnapshot(saved.snap).state.treeDamage?.[0]?.cleared).toBe(true);
  });
});
