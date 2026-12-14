import * as THREE from 'three';

export const HEADLIGHT_BEAM = { width: 1.9, length: 3.6 } as const;

/** Ground light: narrow at the lamp, widening and fading into the distance. */
export function headlightMaterial(): THREE.MeshBasicMaterial {
  const width = 64, height = 128;
  const pixels = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    // DataTexture's bottom row maps to the near end of the ground plane.
    const distance = row / (height - 1);
    const halfWidth = .12 + distance * .83;
    const reach = THREE.MathUtils.smoothstep(distance, 0, .045) * (1 - distance) ** 1.25;
    for (let col = 0; col < width; col++) {
      const across = (col / (width - 1) - .5) * HEADLIGHT_BEAM.width;
      const radial = (across / halfWidth) ** 2;
      const spill = Math.max(0, 1 - radial) ** 2;
      const core = Math.exp(-radial * 9);
      const index = (row * width + col) * 4;
      pixels[index] = 255;
      pixels[index + 1] = 218 + 37 * core;
      pixels[index + 2] = 156 + 99 * core;
      pixels[index + 3] = Math.round(255 * reach * (.65 * spill + .35 * core));
    }
  }
  const texture = new THREE.DataTexture(pixels, width, height);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return new THREE.MeshBasicMaterial({
    color: 0xffe5b0, map: texture, transparent: true, opacity: .36,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
}
