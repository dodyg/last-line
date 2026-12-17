import type { CampaignCountry } from '../../simulation/types';

export interface RegionalStyle {
  ground: string;
  wall: number;
  roof: number;
  shutter: number;
  stone: string;
  /** Painted trim, tile bands, shutters, and architectural accents. */
  trim: number;
}

export const REGIONAL_STYLE: Record<CampaignCountry, RegionalStyle> = {
  france: { ground: '#8b9864', wall: 0xb8ac8c, roof: 0x745952, shutter: 0x526d69, stone: '#b6aa8c', trim: 0x9b8e74 },
  belgium: { ground: '#71836a', wall: 0x997b62, roof: 0x595e65, shutter: 0x526256, stone: '#999b8e', trim: 0xc4b392 },
  italy: { ground: '#b2a177', wall: 0xc4af89, roof: 0xa46b4b, shutter: 0x627251, stone: '#c2b18b', trim: 0xc08152 },
  germany: { ground: '#7d896a', wall: 0xa99883, roof: 0x62666c, shutter: 0x644f43, stone: '#a5a499', trim: 0x5a4b3e },
  luxembourg: { ground: '#81957d', wall: 0xb1a98d, roof: 0x576370, shutter: 0x617479, stone: '#aaa995', trim: 0x6c7072 },
  netherlands: { ground: '#8b9d70', wall: 0xa2765d, roof: 0x7e5546, shutter: 0x4c665b, stone: '#b0a28b', trim: 0xe0d8c0 },
  morocco: { ground: '#b7a36f', wall: 0xd8c7a3, roof: 0xa9744d, shutter: 0x3c7580, stone: '#cbb88f', trim: 0x2f7c83 },
  algeria: { ground: '#b3a170', wall: 0xdcc9a6, roof: 0xa86f49, shutter: 0x386f79, stone: '#c8b48b', trim: 0x3d6f9a },
  tunisia: { ground: '#b09a68', wall: 0xe0cda8, roof: 0xb37b4e, shutter: 0x3b7880, stone: '#c7b088', trim: 0x2b7f9d },
  libya: { ground: '#c3aa74', wall: 0xe2d0ad, roof: 0xb08459, shutter: 0x3a7782, stone: '#cdb78c', trim: 0x6f7c58 },
  egypt: { ground: '#bea56c', wall: 0xd9c39a, roof: 0xa87850, shutter: 0x427a76, stone: '#c6ae82', trim: 0x3b8b8a },
};
