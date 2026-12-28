import { CAMPAIGNS, campaignSectorForSeed, type CampaignSector } from './campaigns';
import type { CampaignCountry } from '../simulation/types';
import { deriveRng } from '../simulation/rng';

export interface CampaignRouteChoice {
  seed: number;
  sector: CampaignSector;
}

/** Deterministic terrain seed for campaign map N of a run. */
export function mapTerrainSeed(baseSeed: number, mapNumber: number): number {
  if (mapNumber <= 1) return baseSeed >>> 0;
  return (Math.imul(mapNumber, 0x9e3779b1) + (baseSeed >>> 0)) >>> 0;
}

function candidateSeed(baseSeed: number, nextSectorIndex: number, slot: number): number {
  const salt = (baseSeed ^ Math.imul(nextSectorIndex + 1, 0x7f4a7c15) ^ Math.imul(slot, 0x9e3779b1)) >>> 0;
  return deriveRng(salt, 0x524f5554).s >>> 0;
}

/**
 * Three deterministic routes for the next campaign sector. The first route
 * keeps the pre-branching map seed so older saves and the default progression
 * reproduce the same terrain.
 */
export function campaignRouteChoices(
  country: CampaignCountry,
  baseSeed: number,
  nextMapNumber: number,
  nextSectorIndex: number,
  count = 3,
): CampaignRouteChoice[] {
  const available = CAMPAIGNS[country].sectors.length;
  const wanted = Math.max(1, Math.min(count, available));
  const choices: CampaignRouteChoice[] = [];
  const labels = new Set<string>();
  const seeds = new Set<number>();
  const consider = (seed: number): void => {
    if (seeds.has(seed)) return;
    const sector = campaignSectorForSeed(country, seed);
    if (labels.has(sector.label)) return;
    seeds.add(seed);
    labels.add(sector.label);
    choices.push({ seed, sector });
  };
  consider(mapTerrainSeed(baseSeed, nextMapNumber));
  for (let slot = 1; choices.length < wanted && slot <= 128; slot++) {
    consider(candidateSeed(baseSeed, nextSectorIndex, slot));
  }
  return choices;
}
