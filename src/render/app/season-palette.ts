import { isNorthAfricanCountry } from '../../content/campaigns';
import type { CampaignCountry, Season } from '../../simulation/types';

export interface SeasonPalette {
  ground: readonly [number, number, number];
  pasture: string;
  wheat: string;
  ploughed: string;
  orchard: string;
  yard: string;
  mud: string;
  bank: string;
  shoulder: string;
  snowCover: number;
  snow: number;
  foliage: readonly number[];
  sky: number;
}

export const SEASON_PALETTES: Record<Season, SeasonPalette> = {
  spring: { ground: [78, 111, 69], pasture: '#698b57', wheat: '#98aa65', ploughed: '#695143', orchard: '#59804b',
    yard: '#83785a', mud: '#65503c', bank: '#83925f', shoulder: '#777b52', snowCover: 0, snow: 0xe4e8e3,
    foliage: [0x719747, 0x8caa53, 0xa6bd68], sky: 0x293528 },
  summer: { ground: [95, 101, 58], pasture: '#798048', wheat: '#b89e53', ploughed: '#71604a', orchard: '#596b41',
    yard: '#7d7357', mud: '#66583f', bank: '#7c7855', shoulder: '#6b6b4a', snowCover: 0, snow: 0xe4e8e3,
    foliage: [0x435c32, 0x61763f, 0x829052], sky: 0x20251b },
  autumn: { ground: [113, 89, 55], pasture: '#a57f46', wheat: '#b49a60', ploughed: '#785640', orchard: '#975936',
    yard: '#887458', mud: '#69503d', bank: '#9a8154', shoulder: '#897447', snowCover: 0, snow: 0xe4e8e3,
    foliage: [0xa85e2e, 0xc58c39, 0xc6aa4a], sky: 0x343025 },
  winter: { ground: [190, 201, 199], pasture: '#c0cac5', wheat: '#b7b5a1', ploughed: '#85878a', orchard: '#bdc5bc',
    yard: '#aaa99b', mud: '#7b7a6d', bank: '#c4d0ca', shoulder: '#c7d1cb', snowCover: .78, snow: 0xdce8ee,
    foliage: [0x655c4d, 0x7c7361, 0x9c9a89], sky: 0x323c42 },
};

const ARID_SEASON_PALETTES: Record<Season, SeasonPalette> = {
  spring: { ground: [166, 146, 101], pasture: '#9b955f', wheat: '#c2aa62', ploughed: '#8c7357', orchard: '#7c8553',
    yard: '#b5a27b', mud: '#8c7453', bank: '#b8a476', shoulder: '#b39f70', snowCover: 0, snow: 0xe4e8e3,
    foliage: [0x6f8050, 0x87915a, 0x9b9a62], sky: 0x3c392d },
  summer: { ground: [184, 158, 102], pasture: '#b29d62', wheat: '#d1b36a', ploughed: '#9a7c56', orchard: '#7d8050',
    yard: '#c0a878', mud: '#967b55', bank: '#c2aa76', shoulder: '#b8a06c', snowCover: 0, snow: 0xe4e8e3,
    foliage: [0x5e6f44, 0x73804d, 0x8c8a55], sky: 0x453a28 },
  autumn: { ground: [174, 143, 91], pasture: '#b59a61', wheat: '#c8a765', ploughed: '#8c6d4d', orchard: '#84804f',
    yard: '#b79d70', mud: '#8d7452', bank: '#b99b68', shoulder: '#b09563', snowCover: 0, snow: 0xe4e8e3,
    foliage: [0x877546, 0x97834d, 0xa39055], sky: 0x3b3023 },
  winter: { ground: [152, 136, 106], pasture: '#988f6b', wheat: '#b4a06f', ploughed: '#84725b', orchard: '#737a54',
    yard: '#a29173', mud: '#7f6f55', bank: '#a99b77', shoulder: '#a39572', snowCover: 0, snow: 0xe4e8e3,
    foliage: [0x646c48, 0x747b4e, 0x868456], sky: 0x35342c },
};

export function seasonPalette(season: Season = 'summer', country?: CampaignCountry): SeasonPalette {
  return isNorthAfricanCountry(country) ? ARID_SEASON_PALETTES[season] : SEASON_PALETTES[season];
}

export function seasonGroundColor(season: Season = 'summer', country?: CampaignCountry): number {
  const [r, g, b] = seasonPalette(season, country).ground;
  return (r << 16) | (g << 8) | b;
}
