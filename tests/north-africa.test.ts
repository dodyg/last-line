import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_COUNTRIES, CAMPAIGNS, LOCAL_BUILDING_NAMES, NORTH_AFRICAN_COUNTRIES,
  isNorthAfricanCountry,
} from '../src/content/campaigns';
import { BATTLEFIELD_SIZE_IDS } from '../src/content/map-sizes';
import { validateSnapshot } from '../src/persistence';
import { nextSeasonalWeather, SEASONS, SEASON_WEATHER, seasonForSeed } from '../src/simulation/seasons';
import { Simulation } from '../src/simulation/simulation';
import { generateTerrain, TERRAIN_KIND, weatherForSeed } from '../src/simulation/terrain';
import { REGIONAL_STYLE } from '../src/render/app/regional-style';
import { seasonPalette } from '../src/render/app/season-palette';
import { vegetationParts } from '../src/render/app/vegetation';

describe('North African campaigns', () => {
  it('registers Morocco, Algeria, Tunisia, Libya, and Egypt with all sector sizes and local languages', () => {
    expect(NORTH_AFRICAN_COUNTRIES).toEqual(['morocco', 'algeria', 'tunisia', 'libya', 'egypt']);
    for (const country of NORTH_AFRICAN_COUNTRIES) {
      expect(CAMPAIGN_COUNTRIES).toContain(country);
      expect(isNorthAfricanCountry(country)).toBe(true);
      const campaign = CAMPAIGNS[country];
      expect(campaign.sectors).toHaveLength(6);
      expect(new Set(campaign.sectors.map((sector) => sector.size))).toEqual(new Set(BATTLEFIELD_SIZE_IDS));
      for (const sector of campaign.sectors) {
        expect(['arabic', 'northAfricanFrench', 'northAfricanItalian']).toContain(sector.language);
        expect(LOCAL_BUILDING_NAMES[sector.language].church.length).toBeGreaterThan(0);
      }
      expect(REGIONAL_STYLE[country]).toBeDefined();
      expect(seasonPalette('summer', country).ground).not.toEqual(seasonPalette('summer').ground);
    }
    expect(isNorthAfricanCountry('france')).toBe(false);
  });

  it('generates palm-lined dry terrain, flat-roofed regional towns, and no snow', () => {
    for (const country of NORTH_AFRICAN_COUNTRIES) {
      let palms = 0;
      let buildings = 0;
      for (const seed of [1, 2, 3, 6, 11, 2026]) {
        const data = generateTerrain(seed, true, 4, country);
        expect(data.campaignCountry).toBe(country);
        expect(data.season).not.toBe('winter');
        expect(data.weather.toLowerCase()).not.toContain('snow');
        palms += Array.from(data.kinds).filter((kind) => kind === TERRAIN_KIND.palm).length;
        const sim = new Simulation(seed, undefined, data);
        expect(sim.state.buildings.every((building) => building.roofStyle === 'flat')).toBe(true);
        buildings += sim.state.buildings.length;
      }
      expect(palms, `${country} palms`).toBeGreaterThan(0);
      expect(buildings, `${country} buildings`).toBeGreaterThan(0);
    }
  });

  it('keeps North African weather cycles dry and snow-free in every season', () => {
    for (const country of NORTH_AFRICAN_COUNTRIES) {
      for (const season of SEASONS) {
        for (let seed = 1; seed <= 40; seed++) {
          const weather = weatherForSeed(seed, country, season);
          expect(SEASON_WEATHER[season]).toContain(weather);
          expect(weather.toLowerCase()).not.toContain('snow');
        }
        let weather = weatherForSeed(1, country, season);
        for (let step = 0; step < 12; step++) {
          weather = nextSeasonalWeather(season, weather, country);
          expect(weather.toLowerCase()).not.toContain('snow');
        }
      }
    }
    const genericSeasons = new Set(Array.from({ length: 120 }, (_, i) => seasonForSeed(i + 1)));
    expect(genericSeasons.size).toBe(4);
  });

  it('builds flat-roofed North African landmarks and saves them with the campaign', () => {
    for (const country of NORTH_AFRICAN_COUNTRIES) {
      const data = generateTerrain(2026, true, 4, country);
      const sim = new Simulation(2026, undefined, data);
      expect(sim.state.buildings.length).toBeGreaterThan(0);
      expect(sim.state.buildings.every((building) => building.roofStyle === 'flat')).toBe(true);
      if (sim.state.buildings.some((building) => building.balcony)) expect(country).toBe('algeria');
      const saved = validateSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
      if ('error' in saved) throw new Error(saved.error);
      const restored = Simulation.fromSnapshot(saved.snap);
      expect(restored.snapshot()).toEqual(sim.snapshot());
      expect(restored.terrainData()).toEqual(sim.terrainData());
    }
  });

  it('gives palms a distinct evergreen crown in every season', () => {
    for (const season of SEASONS) {
      const parts = vegetationParts(TERRAIN_KIND.palm, season);
      expect(parts.length).toBeGreaterThan(5);
      expect(parts.some((part) => part.color === 0x806643)).toBe(true);
      parts.forEach(({ geometry }) => geometry.dispose());
    }
  });
});
