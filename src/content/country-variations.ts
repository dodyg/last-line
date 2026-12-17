import type { CampaignCountry } from '../simulation/types';

export type CountryArchitecture = 'norman' | 'flemish' | 'italian' | 'german' | 'luxembourg' | 'dutch'
  | 'moroccan' | 'algerian' | 'tunisian' | 'libyan' | 'egyptian';
export type CountryCrop = 'corn' | 'wheat' | 'ploughed' | 'pasture' | 'orchard';
export type CountryTree = 'oak' | 'beech' | 'birch' | 'pine' | 'palm' | 'fruitTree' | 'cypress' | 'olive' | 'acacia';
export type CountryTopography = 'bocage' | 'lowRidges' | 'ridges' | 'forestHills' | 'highRidges'
  | 'polder' | 'atlasFoothills' | 'tellRidges' | 'djebel' | 'dunes' | 'delta';

/**
 * Per-country landscape and architecture identity. The terrain generator uses
 * these traits for version 4 maps; the renderer reads the architecture id.
 */
export interface CountryVariation {
  architecture: CountryArchitecture;
  /** Height of the terrain relief relative to the default. */
  relief: number;
  /** Chance a country boundary is dry stone instead of timber. */
  fenceStone: number;
  /** Landform family used to shape the generated hills and ridges. */
  topography: CountryTopography;
  /** Tree species mix for groves and scattered woodland. */
  trees: readonly CountryTree[];
  /** Type of tree planted in orchard parcels. */
  orchardKind: 'fruitTree' | 'palm' | 'olive';
  groves: number;
  undergrowth: number;
  rocks: number;
  wildflowers: number;
  /** Crop rotation for field parcels, before orchard overrides. */
  crops: readonly CountryCrop[];
  /** Tree used in the dense woodland corridor. */
  forestTree: 'pine' | 'beech' | 'palm' | 'cypress' | 'olive' | 'acacia';
  lotFenceStone: boolean;
  terraceEdges: boolean;
}

export const COUNTRY_VARIATIONS: Record<CampaignCountry, CountryVariation> = {
  france: {
    architecture: 'norman', relief: .8, fenceStone: .52, topography: 'bocage', trees: ['oak', 'beech', 'birch'], orchardKind: 'fruitTree',
    groves: 1, undergrowth: 1, rocks: .9, wildflowers: 1,
    crops: ['corn', 'wheat', 'ploughed', 'pasture'], forestTree: 'beech', lotFenceStone: false, terraceEdges: false,
  },
  belgium: {
    architecture: 'flemish', relief: .65, fenceStone: .35, topography: 'lowRidges', trees: ['oak', 'beech', 'pine'], orchardKind: 'fruitTree',
    groves: .9, undergrowth: .9, rocks: .75, wildflowers: .9,
    crops: ['wheat', 'pasture', 'ploughed'], forestTree: 'beech', lotFenceStone: false, terraceEdges: false,
  },
  italy: {
    architecture: 'italian', relief: 1.2, fenceStone: .66, topography: 'ridges', trees: ['pine', 'cypress', 'olive', 'pine', 'cypress'], orchardKind: 'olive',
    groves: 1, undergrowth: 1, rocks: 1.8, wildflowers: 1,
    crops: ['wheat', 'ploughed', 'pasture'], forestTree: 'cypress', lotFenceStone: true, terraceEdges: true,
  },
  germany: {
    architecture: 'german', relief: 1.05, fenceStone: .28, topography: 'forestHills', trees: ['pine', 'beech', 'pine', 'oak'], orchardKind: 'fruitTree',
    groves: 1.15, undergrowth: 1.2, rocks: .7, wildflowers: .85,
    crops: ['wheat', 'ploughed', 'pasture'], forestTree: 'pine', lotFenceStone: false, terraceEdges: false,
  },
  luxembourg: {
    architecture: 'luxembourg', relief: 1.15, fenceStone: .78, topography: 'highRidges', trees: ['beech', 'oak', 'pine'], orchardKind: 'fruitTree',
    groves: 1, undergrowth: 1.05, rocks: 1.2, wildflowers: .85,
    crops: ['pasture', 'wheat', 'ploughed'], forestTree: 'pine', lotFenceStone: true, terraceEdges: false,
  },
  netherlands: {
    architecture: 'dutch', relief: .15, fenceStone: .32, topography: 'polder', trees: ['oak', 'birch', 'beech'], orchardKind: 'fruitTree',
    groves: .7, undergrowth: .75, rocks: .25, wildflowers: .9,
    crops: ['pasture', 'wheat', 'ploughed'], forestTree: 'beech', lotFenceStone: false, terraceEdges: false,
  },
  morocco: {
    architecture: 'moroccan', relief: .9, fenceStone: .82, topography: 'atlasFoothills', trees: ['palm', 'olive', 'acacia', 'pine', 'palm'], orchardKind: 'olive',
    groves: .9, undergrowth: .8, rocks: 1, wildflowers: .25,
    crops: ['wheat', 'ploughed', 'orchard'], forestTree: 'olive', lotFenceStone: true, terraceEdges: true,
  },
  algeria: {
    architecture: 'algerian', relief: 1.05, fenceStone: .78, topography: 'tellRidges', trees: ['olive', 'cypress', 'pine', 'palm', 'olive'], orchardKind: 'olive',
    groves: 1.05, undergrowth: .85, rocks: 1.25, wildflowers: .25,
    crops: ['wheat', 'ploughed', 'orchard', 'pasture'], forestTree: 'cypress', lotFenceStone: true, terraceEdges: true,
  },
  tunisia: {
    architecture: 'tunisian', relief: .7, fenceStone: .8, topography: 'djebel', trees: ['olive', 'cypress', 'palm', 'olive', 'pine'], orchardKind: 'olive',
    groves: 1, undergrowth: .8, rocks: 1.1, wildflowers: .25,
    crops: ['wheat', 'ploughed', 'orchard'], forestTree: 'pine', lotFenceStone: true, terraceEdges: true,
  },
  libya: {
    architecture: 'libyan', relief: .4, fenceStone: .9, topography: 'dunes', trees: ['palm', 'acacia', 'olive', 'palm'], orchardKind: 'palm',
    groves: .55, undergrowth: .55, rocks: 1.7, wildflowers: .1,
    crops: ['ploughed', 'wheat'], forestTree: 'acacia', lotFenceStone: true, terraceEdges: false,
  },
  egypt: {
    architecture: 'egyptian', relief: .3, fenceStone: .7, topography: 'delta', trees: ['palm', 'acacia', 'olive', 'palm'], orchardKind: 'palm',
    groves: .8, undergrowth: .75, rocks: .8, wildflowers: .15,
    crops: ['wheat', 'ploughed', 'orchard'], forestTree: 'acacia', lotFenceStone: true, terraceEdges: false,
  },
};
