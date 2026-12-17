import { describe, expect, it } from 'vitest';
import { CAMPAIGN_COUNTRIES } from '../src/content/campaigns';
import { campaignRouteChoices, mapTerrainSeed } from '../src/content/campaign-routes';
import { BATTLEFIELD_PROFILES } from '../src/content/map-sizes';
import { validateSnapshot } from '../src/persistence';
import { battlefieldMetrics } from '../src/content/map-sizes';
import { Simulation } from '../src/simulation/simulation';
import { generateTerrain } from '../src/simulation/terrain';
import { describeCampaignRoute } from '../src/ui/campaign-route';

describe('branching campaign routes', () => {
  it('offers three distinct deterministic routes and keeps the default route seed', () => {
    for (const country of CAMPAIGN_COUNTRIES) {
      for (const seed of [1, 2026, 4242]) {
        const first = campaignRouteChoices(country, seed, 2, 1);
        const second = campaignRouteChoices(country, seed, 2, 1);
        expect(first).toEqual(second);
        expect(first).toHaveLength(3);
        expect(new Set(first.map((choice) => choice.sector.label)).size).toBe(3);
        expect(new Set(first.map((choice) => choice.seed)).size).toBe(3);
        expect(first[0]!.seed).toBe(mapTerrainSeed(seed, 2));
      }
    }
  });

  it('previews real terrain, size, weather, and wave-style opposition', () => {
    const choice = campaignRouteChoices('france', 2026, 2, 1)[1]!;
    const preview = describeCampaignRoute('france', choice, 1, 100);
    expect(preview.seed).toBe(choice.seed);
    expect(preview.title).toBe(choice.sector.label);
    expect(preview.terrain).toContain(BATTLEFIELD_PROFILES[choice.sector.size].label);
    expect(preview.opposition).toContain('15 waves');
    expect(preview.opposition).toContain('desperate final assault');
  });

  it('locks a valid route choice and rejects unavailable seeds', () => {
    const sim = new Simulation(2026, undefined, generateTerrain(2026, true, 4, 'france'));
    sim.state.sectorCaptured = true;
    sim.state.routePending = true;
    const choices = campaignRouteChoices('france', sim.state.baseTerrainSeed, sim.state.mapNumber + 1, sim.state.mapsCleared + 1);
    expect(sim.selectNextRoute(-1).ok).toBe(false);
    expect(sim.selectNextRoute(0xffffffff).ok).toBe(false);
    expect(sim.selectNextRoute(choices[1]!.seed).ok).toBe(true);
    expect(sim.state.nextRouteSeed).toBe(choices[1]!.seed);
    expect(sim.state.routePending).toBe(false);
  });

  it('moves the squad onto the chosen sector, keeps it in saves, and clears the chosen seed on arrival', () => {
    const country = 'france' as const;
    const sim = new Simulation(2026, undefined, generateTerrain(2026, true, 4, country));
    sim.state.sectorCaptured = true;
    sim.state.routePending = true;
    const choices = campaignRouteChoices(country, sim.state.baseTerrainSeed, sim.state.mapNumber + 1, sim.state.mapsCleared + 1);
    const chosen = choices[1]!;
    expect(sim.selectNextRoute(chosen.seed).ok).toBe(true);
    const savedBefore = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    if ('error' in savedBefore) throw new Error(savedBefore.error);
    const restoredBefore = Simulation.fromSnapshot(savedBefore.snap);
    expect(restoredBefore.state.nextRouteSeed).toBe(chosen.seed);
    expect(restoredBefore.state.routePending).toBe(false);

    const thresholdY = battlefieldMetrics(sim.state.terrain).thresholdY;
    for (const unit of sim.state.units) {
      unit.pos.y = thresholdY;
      unit.prevPos = { ...unit.pos };
      unit.path = [];
      unit.moveGoal = null;
    }
    for (let tick = 0; tick < 200 && sim.state.mapNumber === 1; tick++) sim.step();
    expect(sim.state.mapNumber).toBe(2);
    expect(sim.state.mapsCleared).toBe(1);
    expect(sim.state.seed).toBe(chosen.seed);
    expect(sim.state.nextRouteSeed).toBeUndefined();
    expect(sim.terrainData().layout?.label).toBe(chosen.sector.label);
    expect(sim.state.battlefieldSize).toBe(chosen.sector.size);

    const savedAfter = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    if ('error' in savedAfter) throw new Error(savedAfter.error);
    const restoredAfter = Simulation.fromSnapshot(savedAfter.snap);
    expect(restoredAfter.state.seed).toBe(chosen.seed);
    expect(restoredAfter.terrainData().layout?.label).toBe(chosen.sector.label);
    expect(restoredAfter.terrainData()).toEqual(sim.terrainData());
  });

  it('rejects corrupt route state in saves', () => {
    const sim = new Simulation(2026, undefined, generateTerrain(2026, true, 4, 'france'));
    sim.state.sectorCaptured = true;
    sim.state.routePending = true;
    const choices = campaignRouteChoices('france', sim.state.baseTerrainSeed, sim.state.mapNumber + 1, sim.state.mapsCleared + 1);
    expect(sim.selectNextRoute(choices[2]!.seed).ok).toBe(true);
    const save = JSON.parse(JSON.stringify(sim.snapshot()));
    save.nextRouteSeed = 0xffffffff;
    expect(validateSnapshot(save)).toHaveProperty('error');
  });

  it('rejects pending route saves that could lock the campaign', () => {
    const sim = new Simulation(2026, undefined, generateTerrain(2026, true, 4, 'france'));
    sim.state.sectorCaptured = true;
    sim.state.routePending = true;
    const pending = JSON.parse(JSON.stringify(sim.snapshot()));
    expect(validateSnapshot(pending)).not.toHaveProperty('error');
    expect(validateSnapshot({ ...pending, sectorCaptured: false })).toHaveProperty('error');
    expect(validateSnapshot({ ...pending, campaignCountry: undefined })).toHaveProperty('error');
    expect(validateSnapshot({ ...pending, endless: true })).toHaveProperty('error');
  });
});
