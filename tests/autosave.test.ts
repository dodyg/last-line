import { expect, it, vi } from 'vitest';
import { CONFIG } from '../src/content/config';
import { GameController } from '../src/game/controller';
import { Simulation } from '../src/simulation/simulation';

it('paces autosave after a failed write instead of retrying every frame', () => {
  const sim = new Simulation(2026);
  sim.state.ticks = CONFIG.autosaveSeconds * CONFIG.tickRate;
  const storage = {
    set: vi.fn((_key: string, _value: string) => false),
    consumeMemoryNotice: vi.fn(() => false),
  };
  const controller = Object.assign(Object.create(GameController.prototype), {
    sim, storage,
    renderer: { frame: vi.fn(), handleEvents: vi.fn() },
    audio: { setAtmosphere: vi.fn() },
    hud: { update: vi.fn(), setPlacementFeedback: vi.fn(), notice: vi.fn() },
    terrainData: { seed: sim.state.seed },
    selectionIds: [], accumulator: 0, alpha: 0, lastSaveTick: 0,
    battleSpeed: 1, overlayOpen: false, mapReviewActive: false,
    pruneSelection: vi.fn(), currentPreview: () => null, selectedUnits: () => [],
    dragRect: () => null, processEvents: vi.fn(), updateChatter: vi.fn(),
  }) as GameController;

  controller.frame(50);
  controller.frame(50);
  expect(storage.set).toHaveBeenCalledTimes(1);
  const lastSaveTick = (controller as unknown as { lastSaveTick: number }).lastSaveTick;
  expect(sim.state.ticks - lastSaveTick).toBeLessThan(CONFIG.autosaveSeconds * CONFIG.tickRate);

  controller.saveRun();
  expect(storage.set).toHaveBeenCalledTimes(2);
  expect((controller as unknown as { lastSaveTick: number }).lastSaveTick).toBe(sim.state.ticks);
});
