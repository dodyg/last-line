import * as THREE from 'three';

const parts = ['jacket', 'sleeve', 'trousers', 'face', 'helmet'] as const;
export type Part = typeof parts[number];
type Ring = [height: number, widthRadius: number, depthRadius: number, forwardOffset?: number];

// One continuous surface per animated joint, including cuffs, gloves and boots.
// The front faces -Z. Keep the texture seam on the back.
export function infantryGeometry(part: Part, crouched = false) {
  const profiles: Record<Part, Ring[]> = {
    jacket: [[-.16,.121,.094],[-.105,.115,.09],[-.065,.102,.078],[.083,.134,.093],[.128,.13,.077],[.18,.066,.06,.015]],
    sleeve: [[-.17,.026,.028,.067],[-.13,.037,.038,.057],[-.09,.032,.032,.02],[-.03,.047,.046,-.014],[.095,.053,.054,.017],[.143,.032,.034,.027]],
    trousers: [[-.16,.044,.082,.031],[-.12,.046,.08,.03],[-.095,.041,.044],[.005,.054,.052,crouched ? .09 : .021],[.14,.034,.034,.016]],
    face: [[-.079,.046,.054,.023],[-.04,.069,.077,.009],[.023,.078,.088],[.077,.061,.065]],
    helmet: [[-.008,.112,.118],[0,.135,.147],[.014,.132,.143],[.023,.111,.121],[.073,.098,.104],[.099,.063,.068],[.105,.024,.027]],
  };
  const rings = profiles[part];
  // At field scale omit intermediate rings, keeping the same silhouette extremities.
  const distant: Record<Part, number[]> = {
    jacket: [0,3,5], sleeve: [0,3,5], trousers: [0,1,3,4],
    face: [0,2,3], helmet: [0,1,4,6],
  };
  // Spend the close-up budget on the waist, shoulders and helmet brim.
  const closeUp: Record<Part, number[]> = {
    jacket: [0,2,3,5], sleeve: [0,3,4,5], trousers: distant.trousers,
    face: distant.face, helmet: [0,1,3,4,5,6],
  };
  const segments = part === 'helmet' || part === 'jacket' ? 8 : 6;
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  const row = segments + 1;
  const tile = parts.indexOf(part);
  for (const [y, rx, rz, offset = 0] of rings) {
    const v = (y - rings[0]![0]) / (rings[rings.length - 1]![0] - rings[0]![0]);
    for (let j = 0; j <= segments; j++) {
      const u = j / segments, angle = (u - .5) * Math.PI * 2;
      positions.push(rx * Math.sin(angle), y, -rz * Math.cos(angle) - offset);
      uv.push(u, (tile + .035 + v * .93) / parts.length);
    }
  }
  function connect(levels: number[]) {
    for (let i = 1; i < levels.length; i++) {
      for (let j = 0; j < segments; j++) {
        const a = levels[i - 1]! * row + j, b = levels[i]! * row + j;
        indices.push(a,b,b+1, a,b+1,a+1);
      }
    }
    const end = (rings.length - 1) * row;
    for (let j = 1; j < segments - 1; j++) {
      indices.push(0,j,j+1, end,end+j+1,end+j);
    }
  }
  connect(rings.map((_, i) => i));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  // Smooth both views from the same profile before simplifying the surface.
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  indices.length = 0;
  connect(closeUp[part]);
  const fullCount = indices.length;
  connect(distant[part]);
  geometry.setIndex(indices);
  // All instances share an orthographic camera. Switch once per part on zoom,
  // without replacing meshes, uploading new buffers or rebuilding batches.
  function setDetail(close: boolean) {
    geometry.setDrawRange(close ? 0 : fullCount, close ? fullCount : indices.length - fullCount);
  }
  setDetail(false);
  return { geometry, setDetail };
}

// Bake scale-independent fabric shading and markings once per renderer.
export function infantryAtlas(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * parts.length * 4);
  let index = 0;
  for (const part of parts) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = ((y + .5) / size - .035) / .93;
    const u = Math.abs((x + .5) / size - .5);
    const center = Math.min(u, .5 - u);
    let color = 0xffffff;
    let shade = .91 + .09 * v;
    if (part === 'jacket') {
      if (u < .009) shade *= .7;
      if (v > .25 && center < .19 && Math.abs(center - (.08 + .045 * v)) < .022)
        color = 0xb5a989;
      if (v > .19 && v < .31) color = u < .035 ? 0xe8d195 : 0x685949;
      if (u > .025 && u < .104 && v > .45 && v < .68)
        shade *= v > .61 ? 1.07 : v > .58 ? .54 : .85;
      if (v > .86 && center < .12) shade *= .68;
    } else if (part === 'sleeve') {
      if (v < .24) color = 0x645443;
      else if (v < .31 || v > .9) shade *= .7;
      else if (v > .44 && v < .53) shade *= .82;
    } else if (part === 'trousers') {
      color = v < .13 ? 0x211f1b : v < .32 ? 0x44382e : v < .4 ? 0x716854 : 0x525747;
    } else if (part === 'face') {
      if (u > .24 || v > .73) color = 0x594436;
      else if (v > .56) shade *= .72;
      else if (Math.abs(u - .071) < .029 && Math.abs(v - .49) < .026) shade *= .36;
      else if (u < .024 && v > .29 && v < .48) shade *= 1.12;
      else if (v < .25) shade *= v > .19 && u < .048 ? .52 : .81;
    } else if (v < .12 || (v > .29 && v < .37)) shade *= .62;
    // Deterministic weave, filtered out at battlefield zoom by mipmapping.
    shade += (((x * 73 + y * 131 + x * y * 7) % 31) - 15) * .003;
    for (const shift of [16, 8, 0]) data[index++] = Math.min(255, ((color >> shift) & 255) * shade);
    data[index++] = 255;
  }
  const atlas = new THREE.DataTexture(data, size, size * parts.length);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.magFilter = THREE.LinearFilter;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.generateMipmaps = true;
  atlas.needsUpdate = true;
  return atlas;
}
