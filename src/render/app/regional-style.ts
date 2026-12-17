import type { CampaignCountry } from '../../simulation/types';

export const REGIONAL_STYLE: Record<CampaignCountry, { ground: string; wall: number; roof: number; shutter: number; stone: string }> = {
  france: { ground: '#8b9864', wall: 0xb8ac8c, roof: 0x745952, shutter: 0x526d69, stone: '#b6aa8c' },
  belgium: { ground: '#71836a', wall: 0x997b62, roof: 0x595e65, shutter: 0x526256, stone: '#999b8e' },
  italy: { ground: '#b2a177', wall: 0xc4af89, roof: 0xa46b4b, shutter: 0x627251, stone: '#c2b18b' },
  germany: { ground: '#7d896a', wall: 0xa99883, roof: 0x62666c, shutter: 0x644f43, stone: '#a5a499' },
  luxembourg: { ground: '#81957d', wall: 0xb1a98d, roof: 0x576370, shutter: 0x617479, stone: '#aaa995' },
  netherlands: { ground: '#8b9d70', wall: 0xa2765d, roof: 0x7e5546, shutter: 0x4c665b, stone: '#b0a28b' },
  morocco: { ground: '#b7a36f', wall: 0xd8c7a3, roof: 0xa9744d, shutter: 0x3c7580, stone: '#cbb88f' },
  algeria: { ground: '#b3a170', wall: 0xdcc9a6, roof: 0xa86f49, shutter: 0x386f79, stone: '#c8b48b' },
  tunisia: { ground: '#b09a68', wall: 0xe0cda8, roof: 0xb37b4e, shutter: 0x3b7880, stone: '#c7b088' },
  libya: { ground: '#c3aa74', wall: 0xe2d0ad, roof: 0xb08459, shutter: 0x3a7782, stone: '#cdb78c' },
  egypt: { ground: '#bea56c', wall: 0xd9c39a, roof: 0xa87850, shutter: 0x427a76, stone: '#c6ae82' },
};
