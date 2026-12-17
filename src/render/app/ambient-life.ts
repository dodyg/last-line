import * as THREE from 'three';
import { CONFIG } from '../../content/config';
import { deriveRng, rngRange } from '../../simulation/rng';
import { TERRAIN_KIND, type TerrainData } from '../../simulation/terrain';
import type { WeatherKind } from '../../simulation/types';
import type { CelestialState } from './lighting';

/** Visual interpolation only. Simulation weather still changes on its original tick. */
export class WeatherBlend {
  rainIntensity = 0;
  snowIntensity = 0;
  fogIntensity = 0;
  riverFlowMult = 1;
  drift = 0;
  gust = 1;
  private initialized = false;

  update(kind: WeatherKind, dt: number, time: number, animate: boolean): void {
    const target = CONFIG.weather[kind];
    const weight = animate && this.initialized ? 1 - Math.exp(-dt * .9) : 1;
    this.initialized = true;
    const blend = (a: number, b: number) => Math.abs(a - b) < .001 ? b : a + (b - a) * weight;
    this.rainIntensity = blend(this.rainIntensity, target.rainIntensity);
    this.snowIntensity = blend(this.snowIntensity, target.snowIntensity ?? 0);
    this.fogIntensity = blend(this.fogIntensity, target.fogIntensity);
    this.riverFlowMult = blend(this.riverFlowMult, target.riverFlowMult);
    this.gust = 1 + .38 * Math.sin(time * .83) + .22 * Math.sin(time * .31);
    if (animate) this.drift += dt * (.31 + .2 * Math.max(this.rainIntensity, this.snowIntensity)) * this.gust;
  }
}

type Ground = (x: number, y: number) => [number, number, number];
const enum Sprite { Smoke, Mist, Leaf, Dust, Insect }

/** One static set of world anchors, expanded into camera-facing quads on the GPU. */
export class AmbientLife {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly air = new THREE.Vector4();
  private readonly light = new THREE.Vector4();
  private readonly chimneys: { id: number; start: number }[] = [];

  constructor(data: TerrainData, buildings: Map<number, THREE.Group>, ground: Ground) {
    const rng = deriveRng(data.seed, 0x414952);
    const anchors: number[] = [], params: number[] = [];
    const add = (kind: Sprite, pos: number[], phase = rngRange(rng, 0, 1)) => {
      anchors.push(...pos);
      params.push(kind, phase, rngRange(rng, 0, 1));
    };
    for (const [id, root] of buildings) {
      const chimney = root.userData.chimney as THREE.Vector3 | undefined;
      if (!chimney || this.chimneys.length >= 10) continue;
      const pos = chimney.clone().add(root.position).toArray();
      this.chimneys.push({ id, start: anchors.length / 3 });
      const phase = rngRange(rng, 0, 1);
      for (let j = 0; j < 6; j++) add(Sprite.Smoke, pos, phase + j / 6);
    }

    const { terrain, kinds } = data;
    const trees: number[] = [], water: number[] = [], meadow: number[] = [];
    const deciduous = new Set<number>([TERRAIN_KIND.trees, TERRAIN_KIND.oak, TERRAIN_KIND.birch, TERRAIN_KIND.beech,
      TERRAIN_KIND.fruitTree, TERRAIN_KIND.cypress, TERRAIN_KIND.olive, TERRAIN_KIND.acacia]);
    const palms = new Set<number>([TERRAIN_KIND.palm]);
    kinds.forEach((kind, i) => {
      if (deciduous.has(kind)) trees.push(i);
      else if (palms.has(kind)) meadow.push(i);
      else if (kind === TERRAIN_KIND.river) water.push(i);
      else if (kind === TERRAIN_KIND.tallGrass || kind === TERRAIN_KIND.shrub) meadow.push(i);
    });
    const scatter = (kind: Sprite, cells: number[], count: number) => {
      for (let j = 0; j < count && cells.length; j++) {
        const i = cells[Math.floor(rngRange(rng, 0, cells.length))]!;
        add(kind, ground((i % terrain.cols + .5) * terrain.cell, (Math.floor(i / terrain.cols) + .5) * terrain.cell));
      }
    };
    scatter(Sprite.Mist, water, 22);
    if (data.season !== 'winter') {
      scatter(Sprite.Leaf, trees, data.season === 'autumn' ? 66 : 15);
      scatter(Sprite.Dust, meadow, 32);
      scatter(Sprite.Insect, water, 36);
      scatter(Sprite.Insect, meadow, 28);
    }
    const quad = new THREE.PlaneGeometry();
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(quad.index);
    geometry.setAttribute('position', quad.getAttribute('position'));
    geometry.setAttribute('anchor', new THREE.InstancedBufferAttribute(new Float32Array(anchors), 3));
    geometry.setAttribute('sprite', new THREE.InstancedBufferAttribute(new Float32Array(params), 3));
    geometry.instanceCount = anchors.length / 3;
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { air: { value: this.air }, lightCycle: { value: this.light },
        autumn: { value: data.season === 'autumn' ? 1 : 0 } },
      vertexShader, fragmentShader,
    }));
    this.mesh.name = 'ambient-life';
    this.mesh.frustumCulled = false;
  }

  stopChimney(id: number): void {
    const source = this.chimneys.find(c => c.id === id);
    if (!source) return;
    const sprites = this.mesh.geometry.getAttribute('sprite');
    for (let j = 0; j < 6; j++) sprites.setX(source.start + j, -1);
    sprites.needsUpdate = true;
  }

  update(time: number, weather: WeatherBlend, sky: CelestialState, detail: number): void {
    this.mesh.visible = detail > 0 && this.mesh.geometry.instanceCount > 0;
    const wet = Math.max(weather.rainIntensity, weather.snowIntensity);
    this.air.set(time, weather.gust, wet, detail);
    this.light.set(sky.daylight, sky.twilight, sky.dawnMist, weather.fogIntensity);
  }
}

const vertexShader = `
attribute vec3 anchor, sprite;
uniform vec4 air, lightCycle;
uniform float autumn;
varying vec4 tint;
varying vec2 corner;
void main() {
  float kind = sprite.x, seed = sprite.z, t = air.x, gust = air.y;
  float day = lightCycle.x, dry = 1. - air.z;
  if (kind < 0. || seed > air.w) { gl_Position = vec4(2.,2.,2.,1.); return; }
  float a = fract(sprite.y + t * .24);
  float f = t * 1.6 + seed * 42.;
  vec3 p = anchor;
  vec2 size;
  float angle = 0.;
  if (kind < .5) {
    p += vec3(a * a * (.7 + .45 * gust), a * 1.35, -.22 * a + .06 * sin(f));
    size = vec2(.18 + a * .57);
    tint = vec4(.58,.56,.51, .32 * (1.-a) * smoothstep(0.,.1,a));
  } else if (kind < 1.5) {
    p += vec3(sin(f * .16) * 1.4,.14,.3 * cos(f * .24));
    size = vec2(3.7,1.1);
    tint = vec4(.64,.72,.78, (.18 * lightCycle.z + .1 * lightCycle.w) * dry);
  } else if (kind < 3.5) {
    bool leaf = kind < 2.5;
    p.xz += vec2(a * (1.4 + gust) + .25 * sin(f), -.47 * a + .28 * cos(f));
    p.y += leaf ? 1.65 * (1.-a) : .08 + .32 * sin(a * 3.14) * gust;
    angle = f * 2.;
    size = vec2(.16,.055 + .05 * abs(sin(f)));
    vec3 gold = mix(vec3(.24,.31,.06), vec3(.85,.32,.035), autumn);
    tint = vec4(leaf ? gold : vec3(.72,.59,.37), sin(a * 3.14) * dry * (leaf ? .9 : .45));
  } else {
    p += vec3(.5*sin(f),.32+.19*cos(f*1.7),.41*cos(f*.87));
    float glow = (1.-day) * .65 + lightCycle.y * .35;
    size = vec2(.095 + glow * .14);
    tint = vec4(.96,.95,.28, dry * (.25 + glow) * (.5+.5*sin(f*2.3)));
  }
  if (kind < 3.5) tint.rgb *= .17 + .83 * day;
  if (tint.a < .004) { gl_Position = vec4(2.,2.,2.,1.); return; }
  corner = position.xy * 2.;
  vec4 view = modelViewMatrix * vec4(p,1.);
  view.xy += mat2(cos(angle),sin(angle),-sin(angle),cos(angle)) * (position.xy * size);
  gl_Position = projectionMatrix * view;
}`;

const fragmentShader = `
varying vec4 tint;
varying vec2 corner;
void main() {
  float fade = max(0., 1. - dot(corner,corner));
  gl_FragColor = vec4(tint.rgb, tint.a * fade * fade);
  #include <colorspace_fragment>
}`;
