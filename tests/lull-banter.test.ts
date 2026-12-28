import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../src/content/config';
import { LULL_BANTER } from '../src/content/lull-banter';
import { LULL_MONOLOGUES } from '../src/content/lull-monologues';
import { RadioDirector } from '../src/game/radio';
import { Simulation } from '../src/simulation/simulation';
import type { SimEvent, WavePhase } from '../src/simulation/types';

afterEach(() => vi.restoreAllMocks());

function fixture() {
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const sim = new Simulation(2026);
  sim.state.units = sim.state.units.filter((unit) => unit.team === 'friendly').slice(0, 2);
  sim.state.units.forEach((unit, index) => {
    unit.pos = { x: 492 + index * 40, y: 612 };
    unit.pinned = false; unit.suppression = 0; unit.targetId = null; unit.health = 100;
  });
  const radio = new RadioDirector();
  const consider = (seconds: number, events: SimEvent[] = [], phase: WavePhase = 'prep') => radio.consider(events, sim.state.units, seconds * CONFIG.tickRate, 'clear', undefined, phase);
  return { sim, radio, consider };
}

describe('lull soldier banter', () => {
  it('starts only after a quiet interval and pairs two nearby living soldiers off the radio', () => {
    const { consider } = fixture();
    expect(consider(0)).toBeNull(); expect(consider(5)).toBeNull();
    const chatter = consider(6)!;
    const joke = LULL_BANTER.find((entry) => entry.line === chatter.text)!;
    expect(joke).toBeDefined(); expect(chatter.reply?.text).toBe(joke.reply);
    expect(chatter.reply?.speakerId).not.toBe(chatter.speakerId);
    expect(chatter.channel).toBe('field'); expect(chatter.delivery).toBe('tense');
  });

  it('spaces exchanges and avoids repeating recent jokes', () => {
    const { consider } = fixture(); consider(0);
    const lines: string[] = [];
    for (let i = 0; i < 8; i++) {
      const chatter = consider(6 + i * 40)!;
      expect(chatter.reply).toBeDefined(); lines.push(chatter.text);
      expect(consider(7 + i * 40)).toBeNull();
    }
    expect(new Set(lines).size).toBe(8);
  });

  it('does not joke while enemies are alive, the wave is active, or soldiers are under pressure', () => {
    const { sim, consider } = fixture(); consider(0);
    expect(consider(20, [], 'active')).toBeNull();
    sim.state.units[0]!.pinned = true;
    expect(consider(40)).toBeNull(); sim.state.units[0]!.pinned = false;
    sim.spawnEnemy('rifle', { x: 500, y: 200 });
    expect(consider(60)).toBeNull();
    sim.state.units.pop(); consider(70);
    expect(consider(75)).toBeNull(); expect(consider(76)?.reply).toBeDefined();
  });

  it('does not invent a conversation partner for distant soldiers or men on different floors', () => {
    const { sim, consider } = fixture();
    sim.state.units[1]!.pos.x = 900;
    consider(0); expect(consider(6)?.reply).toBeUndefined();
    sim.state.units[1]!.pos.x = 520;
    sim.state.units[0]!.buildingPosition = { buildingId: 1, level: 0, slot: 0 };
    sim.state.units[1]!.buildingPosition = { buildingId: 1, level: 1, slot: 0 };
    expect(consider(46)?.reply).toBeUndefined();
  });

  it('interrupts the joke and its pending reply immediately when shooting resumes', () => {
    const { sim, radio, consider } = fixture(); consider(0); expect(consider(6)?.reply).toBeDefined();
    const shooter = sim.state.units[0]!;
    const warning = consider(6.1, [{ type: 'shot', shooterId: shooter.id, shooterTeam: 'friendly', from: shooter.pos, to: { x: 100, y: 100 }, hit: false, weapon: 'M1 Garand', targetId: null }]);
    expect(radio.takeBanterInterruption()).toBe(true);
    expect(radio.takeBanterInterruption()).toBe(false);
    expect(warning?.text).toContain('eyes up!'); expect(warning?.reply).toBeUndefined();
    expect(consider(7)).toBeNull();
  });

  it('allows a solo monologue only during preparation after a wave and interrupts it when the next wave starts', () => {
    const { sim, radio } = fixture();
    sim.state.units = sim.state.units.slice(0, 1);
    const say = (seconds: number, phase: WavePhase, wave: number, events: SimEvent[] = []) =>
      radio.consider(events, sim.state.units, seconds * CONFIG.tickRate, 'clear', undefined, phase, wave);
    say(0, 'prep', 0);
    expect(LULL_MONOLOGUES).not.toContain(say(6, 'prep', 0)?.text);
    say(50, 'active', 1); say(60, 'prep', 1);
    const story = say(66, 'prep', 1)!;
    expect(LULL_MONOLOGUES).toContain(story.text);
    expect(story.reply).toBeUndefined();
    say(67, 'spawning', 1);
    expect(radio.takeBanterInterruption()).toBe(true);
  });
});

describe('relevant field chatter', () => {
  it('uses role and team ambient chatter during a quiet lull', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const sim = new Simulation(2026);
    sim.state.units = sim.state.units.filter((unit) => unit.team === 'friendly').slice(0, 1);
    const unit = sim.state.units[0]!;
    unit.role = 'rifleman'; unit.pos = { x: 492, y: 612 };
    unit.pinned = false; unit.suppression = 0; unit.targetId = null; unit.health = 100;
    const radio = new RadioDirector();
    radio.consider([], sim.state.units, 0, undefined, undefined, 'prep', 0);
    const chatter = radio.consider([], sim.state.units, 6 * CONFIG.tickRate, undefined, undefined, 'prep', 0);
    expect(chatter?.text).toBe('Clean your sights and check the bolt.');
    expect(chatter?.reply).toBeUndefined();
  });

  it('uses weather complaint lines when the weather changes', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const sim = new Simulation(2026);
    sim.state.units = sim.state.units.filter((unit) => unit.team === 'friendly').slice(0, 1);
    const unit = sim.state.units[0]!;
    unit.pos = { x: 492, y: 612 };
    unit.pinned = false; unit.suppression = 0; unit.targetId = null; unit.health = 100;
    const radio = new RadioDirector();
    const chatter = radio.consider([{ type: 'weatherChanged', weather: 'heavyRain' }], sim.state.units, 100, 'heavyRain', undefined, 'prep', 0);
    expect(chatter?.text).toMatch(/rain|hedge|coat|biscuit/i);
    expect(chatter?.cue).toBe('ambient');
  });
});

describe('chatter context and pools', () => {

  it('draws combat chatter from authored pools instead of one fixed line', () => {
    const { sim, radio } = fixture();
    sim.spawnEnemy('rifle', { x: 500, y: 200 });
    const enemy = sim.state.units.find((unit) => unit.team === 'enemy')!;
    const chatter = radio.consider([{ type: 'unitDied', unitId: enemy.id, team: 'enemy', role: 'rifle',
      pos: enemy.pos, killerId: sim.state.units[0]!.id }], sim.state.units, 100, 'clear', undefined, 'active');
    expect(chatter?.cue).toBe('kill');
    expect(chatter?.text.length).toBeGreaterThan(0);
    expect(chatter?.text).not.toBe('Ziel ausgeschaltet. Weiter beobachten.');
  });

  it('keeps weather, time and pre-combat chatter in context', () => {
    const sim = new Simulation(2026);
    sim.state.units = sim.state.units.filter((unit) => unit.team === 'friendly').slice(0, 1);
    const unit = sim.state.units[0]!;
    unit.pinned = false; unit.suppression = 0; unit.targetId = null; unit.health = 100;
    unit.running = false; unit.pos = { x: 492, y: 612 };
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const night = new RadioDirector().consider([{ type: 'weatherChanged', weather: 'clear' }],
      sim.state.units, 100, 'clear', undefined, 'prep', 0, CONFIG.field, true);
    expect(night?.text).not.toMatch(/sun|sunshine|good light|beautiful day/i);
    const prep = new RadioDirector();
    prep.consider([], sim.state.units, 0, undefined, undefined, 'prep', 0);
    const early = prep.consider([], sim.state.units, 6 * CONFIG.tickRate, undefined, undefined, 'prep', 0);
    expect(early?.text).not.toMatch(/barrage|smoke/i);
    const dry = new RadioDirector();
    dry.consider([], sim.state.units, 0, 'clear', undefined, 'prep', 0);
    const dryLine = dry.consider([], sim.state.units, 6 * CONFIG.tickRate, 'clear', undefined, 'prep', 0);
    expect(dryLine?.text).not.toMatch(/\brain\b|drizzle/i);
  });

  it('keeps American banter free of British usage', () => {
    expect(LULL_BANTER.flatMap((entry) => [entry.line, entry.reply]).join(' ')).not.toMatch(/\b(bloody|trousers)\b|proper breakfast/i);
  });
});
