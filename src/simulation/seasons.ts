import { deriveRng, rngNext } from './rng';
import { isNorthAfricanCountry } from '../content/campaigns';
import type { CampaignCountry, Season, WeatherKind } from './types';

export const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const SEASON_NAMES: Record<Season, string> = { spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter' };

/** Independent of layout and combat randomness; a map keeps its season forever. */
export function seasonForSeed(seed: number): Season {
  return SEASONS[Math.floor(rngNext(deriveRng(seed, 0x53454153)) * SEASONS.length)]!;
}

export function isSeason(value: unknown): value is Season {
  return typeof value === 'string' && SEASONS.includes(value as Season);
}

export const SEASON_WEATHER: Record<Season, readonly WeatherKind[]> = {
  spring: ['clear', 'lightRain', 'rain', 'heavyRain', 'lightFog', 'fog', 'heavyFog'],
  summer: ['clear', 'lightRain', 'rain', 'heavyRain', 'lightFog'],
  autumn: ['clear', 'lightFog', 'fog', 'lightRain', 'rain', 'heavyRain', 'heavyFog'],
  winter: ['clear', 'lightFog', 'fog', 'heavyFog', 'lightSnow', 'snow', 'heavySnow'],
};

/**
 * North African sectors share the game's seasons but not its snow. Every entry
 * remains valid in SEASON_WEATHER so older generic seasonal checks still hold.
 */
export const NORTH_AFRICA_SEASON_WEATHER: Record<Season, readonly WeatherKind[]> = {
  spring: ['clear', 'lightRain', 'lightFog', 'fog'],
  summer: ['clear', 'lightRain', 'lightFog'],
  autumn: ['clear', 'lightRain', 'rain', 'lightFog', 'fog'],
  winter: ['clear', 'lightFog', 'fog', 'heavyFog'],
};

export function seasonWeatherFor(country: CampaignCountry | undefined, season: Season): readonly WeatherKind[] {
  return isNorthAfricanCountry(country) ? NORTH_AFRICA_SEASON_WEATHER[season] : SEASON_WEATHER[season];
}

export function nextSeasonalWeather(season: Season, weather: WeatherKind, country?: CampaignCountry): WeatherKind {
  const cycle = seasonWeatherFor(country, season);
  return cycle[(cycle.indexOf(weather) + 1) % cycle.length]!;
}
