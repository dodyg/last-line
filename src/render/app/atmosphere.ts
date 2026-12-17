import * as THREE from 'three';
import { CONFIG } from '../../content/config';
import { deriveRng, rngRange } from '../../simulation/rng';
import { WORLD_UNITS_PER_PIXEL } from './coordinates';

/** Sky glints and expanding raindrop rings in the existing road puddle draw. */
export function puddleMaterial(rain: THREE.Vector2): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: 0x859c9b, roughness: .18, metalness: .15, transparent: true, depthWrite: false,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.puddleRain = { value: rain };
    shader.vertexShader = 'varying vec3 puddle;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      puddle = vec3(position.xz, dot(instanceMatrix[3].xz, vec2(0.73, 2.37)));`);
    shader.fragmentShader = 'varying vec3 puddle; uniform vec2 puddleRain;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float phase = fract(puddleRain.x * 1.65 + puddle.z);
        float r = length(puddle.xy);
        float ring = (1.0 - smoothstep(0.025, 0.15, abs(r - phase))) * (1.0 - phase);
        float sky = smoothstep(-0.75, 0.55, puddle.y + 0.18 * sin(puddle.x * 7.0 + puddle.z));
        diffuseColor.rgb += vec3(0.52, 0.66, 0.82) * (sky + ring * 2.5 * puddleRain.y);
        diffuseColor.a *= 1.0 - smoothstep(0.72, 1.0, r);`);
  };
  return material;
}

const lightLimit = 12;

/** Ground lights share the terrain draw. Positive power is amber, negative is flare light. */
export class GroundLights {
  readonly sources = Array.from({ length: lightLimit }, () => new THREE.Vector4());
  readonly count = { value: 0 };
  readonly mist = { value: 0 };
  private readonly flashes = Array.from({ length: 6 }, () => new THREE.Vector4());
  private cursor = 0;
  private budget = lightLimit;

  flash(x: number, z: number, radius: number): void {
    this.flashes[this.cursor++ % this.flashes.length]!.set(x, z, radius, 1);
  }

  reset(): void {
    this.count.value = this.cursor = 0;
    for (const flash of this.flashes) flash.w = 0;
  }

  begin(budget: number): void {
    this.budget = Math.ceil(lightLimit * budget);
    this.count.value = 0;
  }

  add(x: number, z: number, radius: number, power: number): void {
    if (this.count.value >= this.budget || radius <= 0 || !power) return;
    this.sources[this.count.value++]!.set(x, z, 1 / (radius * radius), power);
  }

  animate(dt: number, enabled: boolean): void {
    for (const flash of this.flashes) {
      if (!flash.w) continue;
      if (enabled) this.add(flash.x, flash.y, flash.z, flash.w ** 2 * 1.5);
      flash.w = enabled ? Math.max(0, flash.w - dt * 2.4) : 0;
    }
  }
}

/** Sample light falloff, low mist and cloud cover on the terrain grid. */
export function applyGroundLighting(material: THREE.MeshStandardMaterial, drift: THREE.Vector2, lights: GroundLights, water?: THREE.Vector4): void {
  material.onBeforeCompile = shader => {
    shader.uniforms.cloudDrift = { value: drift };
    shader.uniforms.groundSources = { value: lights.sources };
    shader.uniforms.groundCount = lights.count;
    shader.uniforms.dawnMist = lights.mist;
    shader.vertexShader = `uniform vec2 cloudDrift;
      uniform vec4 groundSources[${lightLimit}];
      uniform int groundCount;
      uniform float dawnMist;
      varying vec3 groundGlow;
    ` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
      vec2 p = position.xz + vec2(cloudDrift.x, -0.23 * cloudDrift.x);
      float cover = sin(p.x * .42 + sin(p.y * .53)) + cos(p.y * .64 + p.x * .25)
                  + .45 * sin(p.x * .82 - p.y * .93);
      vColor.rgb *= 1.0 - cloudDrift.y * smoothstep(.2, 1.85, cover) * vec3(1., .87, .64);
      float valley = 1.0 - smoothstep(-0.2, 0.65, position.y);
      groundGlow = vec3(0., 0., dawnMist * valley * smoothstep(-1.3, 1.4, cover));
      for (int i = 0; i < ${lightLimit}; i++) {
        if (i >= groundCount) break;
        vec4 source = groundSources[i];
        vec2 delta = position.xz - source.xy;
        float falloff = max(0., 1. - dot(delta, delta) * source.z);
        groundGlow.xy += vec2(max(source.w, 0.), max(-source.w, 0.)) * falloff * falloff;
      }`);
    shader.fragmentShader = 'varying vec3 groundGlow;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 glow = vec3(1., .36, .075) * groundGlow.x + vec3(1., .79, .46) * groundGlow.y;
      outgoingLight += (diffuseColor.rgb + .045) * min(glow, vec3(1.8));
      outgoingLight = mix(outgoingLight, vec3(.53, .58, .65), groundGlow.z);
      #include <opaque_fragment>`);
    if (water) {
      shader.uniforms.riverSky = { value: water };
      shader.fragmentShader = 'uniform vec4 riverSky;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', `
        #ifdef USE_MAP
        if (diffuseColor.a < .999) {
          float mask = min(1., 2. * (1. - diffuseColor.a));
          vec2 uvRiver = vMapUv * vec2(40.,30.);
          float t = riverSky.x;
          vec2 drift = uvRiver + .24 * sin(uvRiver.yx * vec2(1.7, 2.6) - t * .4);
          float wave = sin(drift.y * 19. + t * 2.2 + sin(drift.x * 3.7 - t));
          float crest = smoothstep(.68, 1., wave * sin(drift.x * 8.3 - t * 1.7 + drift.y * 3.9));
          vec3 skyTint = mix(vec3(.23,.43,.85), vec3(.46,.74,.87), riverSky.y);
          skyTint = mix(skyTint, vec3(1.,.57,.28), riverSky.z);
          outgoingLight += skyTint * (.026 + crest * .092) * mask * riverSky.w;
        }
        #endif
        #include <opaque_fragment>`);
    }
  };
  material.customProgramCacheKey = () => water ? 'terrain-river-v1' : 'terrain-lighting-v2';
}

// Feathered edges and a brighter crown without a texture or a postprocessing pass.
export function puffGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.RingGeometry(0, 1, 16, 4).rotateX(-Math.PI / 2);
  const points = geometry.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(points.count * 4), 4);
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), z = points.getZ(i), r = Math.hypot(x, z);
    const shade = .86 - z * .22 - r * .13;
    colors.setXYZW(i, shade, shade, shade, 1 - THREE.MathUtils.smoothstep(r, .25, 1));
    points.setY(i, (1 - r * r) * .22);
  }
  geometry.setAttribute('color', colors);
  return geometry;
}

/** The central haze stays anchored. Outer lobes roll within the smoke's actual radius. */
export class SmokeCloud extends THREE.InstancedMesh {
  private readonly transform = new THREE.Object3D();
  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, readonly radius: number, readonly smokeId: number) {
    super(geometry, material, 9);
    this.name = 'smoke-cloud';
    this.userData.smokeId = smokeId;
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius * 1.25);
    const tint = new THREE.Color();
    for (let i = 0; i < this.count; i++) {
      const light = .76 + .24 * Math.cos(i * Math.PI / 4 + 1);
      this.setColorAt(i, tint.setScalar(light));
    }
  }

  animate(time: number): void {
    const part = this.transform;
    for (let i = 0; i < this.count; i++) {
      const phase = this.smokeId + i * 2.4 + time * .85;
      const angle = (i - 1) * Math.PI / 4 + Math.sin(phase) * .08;
      const size = i === 0 ? .9 : .46 + .11 * Math.sin(phase);
      const offset = i === 0 ? 0 : 1 - size;
      part.position.set(Math.cos(angle) * offset, .13 + .085 * Math.cos(phase), Math.sin(angle) * offset);
      part.position.multiplyScalar(this.radius);
      part.scale.setScalar(this.radius * size);
      part.updateMatrix();
      this.setMatrixAt(i, part.matrix);
    }
    this.instanceMatrix.needsUpdate = true;
  }
}

const capacity = 16, lobes = 6;

/** One fixed-size batch for the rolling dust that outlasts each flash. */
export class BlastClouds {
  readonly mesh: THREE.InstancedMesh;
  private readonly active: { x: number; y: number; z: number; radius: number; age: number }[] = [];
  private readonly part = new THREE.Object3D();
  private readonly tint = new THREE.Color();

  constructor(geometry: THREE.BufferGeometry) {
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, transparent: true, opacity: .53 });
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity * lobes);
    this.mesh.name = 'blast-clouds';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  start(x: number, y: number, z: number, radius: number): void {
    if (this.active.length === capacity) this.active.shift();
    this.active.push({ x, y, z, radius, age: 0 });
  }

  update(dt: number, enabled: boolean): void {
    if (!enabled) this.active.length = 0;
    let count = 0;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const blast = this.active[i]!;
      blast.age += dt;
      if (blast.age >= 2.4) { this.active.splice(i, 1); continue; }
      const t = blast.age / 2.4, spread = 1 - (1 - t) ** 4;
      for (let j = 0; j < lobes; j++) {
        const angle = j * 2.4 + blast.x;
        const reach = blast.radius * spread * (.28 + j * .095);
        const rise = t * (1.1 + .18 * j);
        const size = blast.radius * (.15 + .47 * spread) * (1 - THREE.MathUtils.smoothstep(t, .35, 1));
        this.part.position.set(blast.x + reach * Math.cos(angle) - t * .65, blast.y + .18 + rise, blast.z + reach * Math.sin(angle));
        this.part.scale.setScalar(size);
        this.part.updateMatrix();
        this.mesh.setMatrixAt(count, this.part.matrix);
        const heat = Math.max(0, 1 - blast.age * 3);
        this.tint.setRGB(.22 + heat * 1.6, .17 + heat * .48, .12 + heat * .035).multiplyScalar(1 - .08 * j);
        this.mesh.setColorAt(count++, this.tint);
      }
    }
    this.mesh.visible = count > 0;
    this.mesh.count = count;
    if (count) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
    }
  }
}

/** Wrap drifting particles at field boundaries, including after long-running waves. */
function wrap(value: number, width: number): number {
  return value - width * Math.floor(value / width + .5);
}

export class Precipitation {
  readonly rain = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({
    color: 0xc4d9e5, transparent: true, opacity: .4, depthWrite: false,
  }));
  readonly snow = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({
    color: 0xf2f6ff, size: 1.8, sizeAttenuation: false, transparent: true, opacity: .8, depthWrite: false,
  }));
  private readonly drops = new Float32Array(160 * 4);
  private readonly flakes = new Float32Array(480 * 4);
  private readonly fieldWidth: number;

  constructor(
    seed: number,
    fieldWidth = CONFIG.field.width * WORLD_UNITS_PER_PIXEL,
    fieldDepth = CONFIG.field.height * WORLD_UNITS_PER_PIXEL,
  ) {
    this.fieldWidth = fieldWidth;
    const rng = deriveRng(seed, 0x54485244);
    for (const data of [this.drops, this.flakes]) {
      for (let i = 0; i < data.length; i += 4) {
        data[i] = rngRange(rng, -fieldWidth / 2, fieldWidth / 2);
        data[i + 1] = rngRange(rng, 0, 8);
        data[i + 2] = rngRange(rng, -fieldDepth / 2, fieldDepth / 2);
        data[i + 3] = rngRange(rng, .72, 1.28);
      }
    }
    this.rain.name = 'rain-streaks'; this.snow.name = 'snow-flurries';
    for (const [mesh, count] of [[this.rain, this.drops.length / 2], [this.snow, this.flakes.length / 4]] as const) {
      mesh.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
      mesh.frustumCulled = false;
      mesh.visible = false;
    }
  }

  update(time: number, rain: number, snow: number, budget: number): void {
    this.rain.visible = rain > 0; this.snow.visible = snow > 0;
    if (!rain && !snow) return;
    const gust = Math.sin(time * .83) * .38 + Math.sin(time * .31) * .52;
    for (const wet of [true, false]) {
      const mesh = wet ? this.rain : this.snow;
      if (!mesh.visible) continue;
      const data = wet ? this.drops : this.flakes;
      const count = Math.ceil(data.length / 4 * (wet ? rain : snow) * budget);
      const positions = mesh.geometry.getAttribute('position');
      for (let i = 0; i < count; i++) {
        const j = i * 4, speed = data[j + 3]!;
        const fall = time * speed * (wet ? 8 : .85);
        const y = wrap(data[j + 1]! - fall, 8) + 4;
        const flutter = wet ? 0 : Math.sin(time * speed + i) * .32;
        const x = wrap(data[j]! - fall * .27 + gust * speed + flutter, this.fieldWidth);
        const z = data[j + 2]!;
        if (wet) {
          const length = Math.min(y, speed * (.44 + rain * .38));
          positions.setXYZ(i * 2, x, y, z);
          positions.setXYZ(i * 2 + 1, x - length * .27, y - length, z);
        } else positions.setXYZ(i, x, y, z + flutter * .6);
      }
      mesh.geometry.setDrawRange(0, count * (wet ? 2 : 1));
      positions.needsUpdate = true;
    }
  }
}
