import { CONFIG } from '../content/config';
import type { CampaignCountry } from '../simulation/types';
import type { CampaignRouteChoice } from '../content/campaign-routes';
import { BATTLEFIELD_PROFILES } from '../content/map-sizes';
import { campaignSeason } from '../content/campaign-story';
import { weatherForSeed } from '../simulation/terrain';
import { waveStyleFor } from '../simulation/wave-style';

export interface CampaignRouteOption {
  seed: number;
  title: string;
  terrain: string;
  opposition: string;
}

/** Human-readable preview of a route's real terrain, weather, and wave styles. */
export function describeCampaignRoute(
  country: CampaignCountry,
  choice: CampaignRouteChoice,
  nextMapsCleared: number,
  goal = CONFIG.crossing.campaignMaps,
): CampaignRouteOption {
  const season = campaignSeason(country, nextMapsCleared, goal);
  const weather = CONFIG.weather[weatherForSeed(choice.seed, country, season)].name;
  const profile = BATTLEFIELD_PROFILES[choice.sector.size];
  const waves = CONFIG.crossing.captureAfterWaves;
  const styles = new Map<string, number>();
  for (let waveIndex = 1; waveIndex < waves; waveIndex++) {
    const style = waveStyleFor(choice.seed, nextMapsCleared, waveIndex);
    styles.set(style, (styles.get(style) ?? 0) + 1);
  }
  const approach = [...styles.entries()].map(([style, count]) => `${count} ${style}`).join(' · ');
  return {
    seed: choice.seed,
    title: choice.sector.label,
    terrain: `${profile.label} battlefield · ${weather}`,
    opposition: `${waves} waves · ${approach} · desperate final assault`,
  };
}
