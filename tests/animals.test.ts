import { describe, expect, it } from 'vitest';
import { NORTH_AFRICAN_COUNTRIES } from '../src/content/campaigns';
import { Simulation } from '../src/simulation/simulation';
import { validateSnapshot } from '../src/persistence';
import { generateTerrain } from '../src/simulation/terrain';

describe('battlefield animals', () => {
  it('generates deterministically and persists movement and fear', () => {
    const sim = new Simulation(42);
    expect(sim.state.animals).toEqual(new Simulation(42).state.animals);
    expect(sim.state.animals!.length).toBeGreaterThan(0);
    for (let i = 0; i < 30; i++) sim.step();
    const checked = validateSnapshot(sim.snapshot());
    expect('snap' in checked).toBe(true);
    if (!('snap' in checked)) return;
    const restored = Simulation.fromSnapshot(checked.snap);
    for (let i = 0; i < 30; i++) { sim.step(); restored.step(); }
    expect(restored.state.animals).toEqual(sim.state.animals);
  });

  it('gives every North African campaign camels, horses, and goats and saves them', () => {
    for (const country of NORTH_AFRICAN_COUNTRIES) {
      const sim = new Simulation(42, undefined, generateTerrain(42, true, 4, country));
      const species = new Set(sim.state.animals!.map((animal) => animal.species));
      expect(species.has('camel'), `${country} camels`).toBe(true);
      expect(species.has('horse'), `${country} horses`).toBe(true);
      expect(species.has('goat'), `${country} goats`).toBe(true);
      expect(species.has('sheep'), `${country} sheep`).toBe(true);
      const checked = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
      if ('error' in checked) throw new Error(checked.error);
      expect(Simulation.fromSnapshot(checked.snap).state.animals).toEqual(sim.state.animals);
    }
    const invalid = new Simulation(42).snapshot();
    invalid.animals![0]!.species = 'dragon' as never;
    expect(validateSnapshot(JSON.parse(JSON.stringify(invalid)))).toMatchObject({ error: 'Unknown animal species.' });
  });

  it('scatters from gunfire, dies in blasts, and can trip AP but not AT mines', () => {
    const sim = new Simulation(42);
    const internal = sim as unknown as { emit: (event: unknown) => void; updateMines: () => void; explodeAt: (pos: {x: number; y: number}, radius: number, damage: number, armor: number, suppression: number, source: null) => number };
    const animal = { species: 'sheep' as const, pos: { x: 200, y: 200 }, heading: 0, frightenedUntil: 0 };
    sim.state.animals = [animal];
    internal.emit({ type: 'shot', from: { x: 180, y: 200 } });
    expect(animal.frightenedUntil).toBeGreaterThan(sim.state.ticks);
    expect(animal.heading).toBe(0);
    sim.state.mines = [{ id: 9999, kind: 'at', pos: { ...animal.pos }, armed: true }];
    internal.updateMines();
    expect(sim.state.mines).toHaveLength(1);
    sim.state.mines[0]!.kind = 'ap';
    internal.updateMines();
    expect(sim.state.mines).toHaveLength(0);
    expect(sim.state.animals).toHaveLength(0);
    expect(sim.step()).toContainEqual(expect.objectContaining({ type: 'mineTriggered', animalTriggered: true }));
    sim.state.animals = [{ ...animal, pos: { x: 250, y: 250 } }];
    internal.explodeAt({ x: 250, y: 250 }, 30, 100, 1, 0, null);
    expect(sim.state.animals).toHaveLength(0);
  });
});
