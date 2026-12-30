import { expect, it, vi } from 'vitest';
import { GameController } from '../src/game/controller';
import { DEFAULT_PREFS } from '../src/persistence';
import type { Simulation } from '../src/simulation/simulation';

function fixture() {
  const sim = {
    paused: false,
    state: { phase: 'running', units: [
      { id: 7, team: 'friendly', role: 'radio_engineer', health: 100, pinned: false, crossed: false },
    ] },
    validateRadioRequest: vi.fn(() => ({ ok: true })),
    command: vi.fn(() => ({ ok: true })),
  } as unknown as Simulation & { paused: boolean };
  let callback: ((confirmed: boolean) => void) | undefined;
  const notice = vi.fn();
  const audio = {
    speakRadioExchange: vi.fn((_request: string, _response: string, _speaker: number, done: (confirmed: boolean) => void) => {
      callback = done;
    }),
  };
  const hud = {
    notice,
    chatter: vi.fn(),
    setFoodSuppliesPending: vi.fn(), setFlareRequestPending: vi.fn(),
    setArtilleryRequestPending: vi.fn(), setAirSupportRequestPending: vi.fn(),
  };
  const controller = Object.assign(Object.create(GameController.prototype), {
    sim, prefs: { ...DEFAULT_PREFS }, radioTransmissionPending: false, hud, audio,
  }) as GameController;
  const begin = () => (controller as unknown as {
    beginRadioSupportRequest: (kind: string, request: string, response: string, commit: () => { ok: boolean }) => boolean;
  }).beginRadioSupportRequest('flare', 'Flare on mark. Over.', 'Roger.', () => ({ ok: true }));
  return { sim, begin, callback: () => callback, notice };
}

it('reports a paused or muted radio request as canceled, not as a missing confirmation', () => {
  const { sim, begin, callback, notice } = fixture();
  expect(begin()).toBe(true);
  sim.paused = true;
  callback()!(false);
  expect(notice).toHaveBeenLastCalledWith('Radio request canceled.', 'info');
});

it('keeps the warning when a radio request ends without confirmation', () => {
  const { begin, callback, notice } = fixture();
  expect(begin()).toBe(true);
  callback()!(false);
  expect(notice).toHaveBeenLastCalledWith('No voice confirmation received. Request canceled.', 'warn');
});
