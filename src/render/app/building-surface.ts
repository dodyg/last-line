import * as THREE from 'three';
import { deriveRng, rngRange } from '../../simulation/rng';

export type Surface = 'tile' | 'deck' | 'plaster';

// Four quadrants of one linear modulation map. The last stays white for trim.
export function buildingAtlas(): THREE.DataTexture {
  const size = 256, half = size / 2;
  const pixels = new Uint8Array(size * size * 4).fill(255);
  const rng = deriveRng(0x484f5553, 1);
  const paint = (x: number, y: number, value: number) => {
    const i = (y * size + x) * 4;
    pixels.fill(Math.min(255, value), i, i + 3);
  };
  for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
    const grain = rngRange(rng, -12, 12);
    const row = Math.floor(y / 10), col = (x + row * 6) % 12;
    const tile = (Math.floor((x + row * 6) / 12) * 13 + row * 17) % 37;
    paint(x, y, (y % 10 < 2 ? 120 : col === 0 ? 151 : 210 + tile) + grain);
    const edge = Math.min(x, y, 127 - x, 127 - y);
    const seam = x % 32 === 0 || y % 32 === 0;
    const stain = Math.sin(x * .14 + Math.sin(y * .22)) * Math.cos(y * .17);
    paint(x + half, y, (seam ? 154 : 232) + grain + stain * 14 - Math.max(0, 12 - edge) * 6);
    paint(x, y + half, 239 + grain + stain * 12 - Math.max(0, 34 + stain * 9 - y) * 2);
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** Project after local transforms so hip and gable courses follow the eaves. */
export function finishBuildingPart(part: THREE.BufferGeometry, color: THREE.Color, surface?: Surface, damage = 0): void {
  const positions = part.getAttribute('position'), normals = part.getAttribute('normal');
  const uv = new THREE.BufferAttribute(new Float32Array(positions.count * 2), 2);
  const colors = new THREE.BufferAttribute(new Float32Array(positions.count * 3), 3);
  part.computeBoundingBox();
  const bounds = part.boundingBox!, point = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    colors.setXYZ(i, color.r, color.g, color.b);
    if (!surface) { uv.setXY(i, .75, .75); continue; }
    point.fromBufferAttribute(positions, i);
    bounds.getParameter(point, point);
    const u = surface === 'deck' || Math.abs(normals.getZ(i)) >= Math.abs(normals.getX(i)) ? point.x : point.z;
    const v = surface === 'deck' ? point.z : point.y;
    if (damage) {
      // Soot spreads from the eaves and darkens one side of the roof first.
      const soot = damage * .16 * (surface === 'plaster' ? point.y : .35 + .65 * point.x);
      colors.setXYZ(i, color.r * (1 - soot), color.g * (1 - soot), color.b * (1 - soot));
    }
    // Inset the projection to keep filtering away from adjacent swatches.
    uv.setXY(i, (surface === 'deck' ? .52 : .02) + u * .46, (surface === 'plaster' ? .52 : .02) + v * .46);
  }
  part.setAttribute('color', colors);
  part.setAttribute('uv', uv);
}
