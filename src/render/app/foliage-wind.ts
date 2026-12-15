import * as THREE from 'three';

/** Short-lived local impulses shared by the visible and shadow passes. */
export class FoliageWind {
  readonly time = { value: 0 };
  readonly strength = { value: 0 };
  readonly blast = new THREE.Vector4();
  readonly contacts = Array.from({ length: 4 }, () => new THREE.Vector4());
  private next = 0;

  brush(x: number, z: number): void {
    const slot = this.contacts.find(p => p.w > 0 && (p.x - x) ** 2 + (p.y - z) ** 2 < .16)
      ?? this.contacts[this.next++ % this.contacts.length]!;
    slot.set(x, z, 0, 1);
  }

  advance(dt: number, enabled: boolean): void {
    this.blast.w = enabled ? Math.max(0, this.blast.w - dt * 1.6) : 0;
    for (const p of this.contacts) p.w = enabled ? Math.max(0, p.w - dt * 2.5) : 0;
  }
}

/** Keep crown displacement identical in the color and shadow passes. */
export function applyFoliageWind(shader: Parameters<THREE.Material['onBeforeCompile']>[0], wind: FoliageWind): void {
  shader.uniforms.foliageTime = wind.time;
  shader.uniforms.foliageStrength = wind.strength;
  shader.uniforms.foliageBlast = { value: wind.blast };
  shader.uniforms.foliageContacts = { value: wind.contacts };
  shader.vertexShader = `uniform float foliageTime;
    uniform float foliageStrength;
    uniform vec4 foliageBlast;
    uniform vec4 foliageContacts[4];
  ` + shader.vertexShader;
  shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    vec3 windOrigin = vec3(0.0);
    #ifdef USE_INSTANCING
      windOrigin = instanceMatrix[3].xyz;
    #endif
    float windPhase = foliageTime * 1.4 + dot(windOrigin.xz, vec2(0.73, 0.49));
    float windWeight = clamp(position.y, 0.0, 1.6);
    transformed.xz += vec2(sin(windPhase), cos(windPhase * 0.83) * 0.45)
      * windWeight * foliageStrength;
    #ifdef USE_INSTANCING
    // Instances have a random yaw and uniform scale. Convert world pushes back to local space.
    mat2 basis = mat2(instanceMatrix[0].xz, instanceMatrix[2].xz);
    transformed.xz += (vec2(1., -.23) * basis) * windWeight * foliageStrength * 1.35;
    if (foliageBlast.w > 0.0) {
      vec2 offset = windOrigin.xz - foliageBlast.xy;
      float r = length(offset);
      float wave = (1.0 - foliageBlast.w) * 1.7 - r / foliageBlast.z;
      float push = sin(clamp(wave * 6.0, 0.0, 6.28318)) * foliageBlast.w;
      transformed.xz += (offset * basis) / max(r, 0.2) * push * windWeight * 0.32;
    }
    if (position.y < 0.55) {
      for (int i = 0; i < 4; i++) {
        vec4 contactPoint = foliageContacts[i];
        if (contactPoint.w <= 0.0) continue;
        vec2 away = windOrigin.xz + basis * position.xz - contactPoint.xy;
        float bend = (1.0 - smoothstep(0.05, 0.72, length(away))) * contactPoint.w;
        transformed.xz += (away * basis) * bend * windWeight * 2.0;
        transformed.y *= 1.0 - 0.58 * bend;
      }
    }
    #endif`);
}

export function foliageDepthMaterial(wind: FoliageWind): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  material.onBeforeCompile = (shader) => applyFoliageWind(shader, wind);
  material.customProgramCacheKey = () => 'foliage-wind-depth-v1';
  return material;
}
