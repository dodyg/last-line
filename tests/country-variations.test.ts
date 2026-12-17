import { describe, expect, it } from 'vitest';
import { CAMPAIGN_COUNTRIES, isNorthAfricanCountry } from '../src/content/campaigns';
import { COUNTRY_VARIATIONS } from '../src/content/country-variations';
import { REGIONAL_STYLE } from '../src/render/app/regional-style';
import { weatherForSeed } from '../src/simulation/terrain';

describe('per-country identity', () => {
  it('gives every campaign a unique architecture and landscape profile', () => {
    const architectures = new Set<string>();
    const signatures = new Set<string>();
    const trims = new Set<number>();
    for (const country of CAMPAIGN_COUNTRIES) {
      const variation = COUNTRY_VARIATIONS[country];
      expect(variation, country).toBeDefined();
      architectures.add(variation.architecture);
      trims.add(REGIONAL_STYLE[country].trim);
      expect(variation.relief).toBeGreaterThan(0);
      expect(variation.relief).toBeLessThan(1.5);
      expect(variation.fenceStone).toBeGreaterThanOrEqual(0);
      expect(variation.fenceStone).toBeLessThanOrEqual(1);
      expect(variation.crops.length).toBeGreaterThan(0);
      signatures.add(JSON.stringify(variation));
    }
    expect(architectures.size).toBe(CAMPAIGN_COUNTRIES.length);
    expect(signatures.size).toBe(CAMPAIGN_COUNTRIES.length);
    expect(trims.size).toBe(CAMPAIGN_COUNTRIES.length);
  });

  it('links North African terrain, building, and crop traits to the right country', () => {
    const northAfricanArchitectures = ['moroccan', 'algerian', 'tunisian', 'libyan', 'egyptian'];
    for (const country of CAMPAIGN_COUNTRIES) {
      const variation = COUNTRY_VARIATIONS[country];
      expect(isNorthAfricanCountry(country)).toBe(northAfricanArchitectures.includes(variation.architecture));
    }
    expect(COUNTRY_VARIATIONS.morocco.orchardKind).toBe('palm');
    expect(COUNTRY_VARIATIONS.algeria.orchardKind).toBe('fruitTree');
    expect(COUNTRY_VARIATIONS.tunisia.orchardKind).toBe('fruitTree');
    expect(COUNTRY_VARIATIONS.libya.orchardKind).toBe('palm');
    expect(COUNTRY_VARIATIONS.egypt.orchardKind).toBe('palm');
    expect(COUNTRY_VARIATIONS.netherlands.relief).toBeLessThan(COUNTRY_VARIATIONS.italy.relief);
    expect(COUNTRY_VARIATIONS.germany.groves).toBeGreaterThan(COUNTRY_VARIATIONS.luxembourg.groves);
    expect(COUNTRY_VARIATIONS.libya.wildflowers).toBeLessThan(COUNTRY_VARIATIONS.tunisia.wildflowers);
  });

  it('gives Morocco and Egypt distinct weather distributions while keeping both snow-free', () => {
    const wet = (country: 'morocco' | 'egypt') => Array.from({ length: 200 }, (_, i) => weatherForSeed(i + 1, country, 'winter'))
      .filter((weather) => weather !== 'clear').length;
    expect(wet('morocco')).toBeGreaterThan(wet('egypt'));
    for (const country of CAMPAIGN_COUNTRIES.filter(isNorthAfricanCountry)) {
      for (let seed = 1; seed <= 40; seed++) expect(weatherForSeed(seed, country, 'winter')).not.toContain('snow');
    }
  });
});
