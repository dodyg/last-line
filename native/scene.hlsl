// Orthographic view. Compensate for foreshortening on the ground plane so
// the same map coordinates, zoom and pan work in both tactical views.
cbuffer View : register(b0, space1) { float4 camera; float4 orbit; float4 map; };
cbuffer Sky : register(b0, space3) { float4 sky; float4 environment; float4 focus; };
Texture2D<float> shadowMap : register(t0, space2);
SamplerComparisonState shadowFilter : register(s0, space2);

float3 lightDirection(float2 sun) {
    float signOfLight = sun.y >= 0 ? 1 : -1;
    float elevation = abs(sun.y);
    float height = sun.y > 0 ? lerp(.75, 1, smoothstep(.28, .8, elevation)) : 1;
    return normalize(float3(signOfLight * float2(sun.x, .34), elevation * height));
}

// Rays parallel to the active light share UV. Limit grazing shadows near
// the horizon and reserve a border around both battlefield sizes.
float3 lightSpace(float3 world, float2 sun, float2 extent) {
    float3 dir = lightDirection(sun);
    float2 ground = world.xy - world.z * dir.xy / max(dir.z, .36);
    return float3((ground + 160) / (extent + 320), (208 - world.z) / 256);
}

void caster() {}
struct Fragment {
    float4 clip : SV_Position;
    float3 world : TEXCOORD0;
    nointerpolation uint pigment : TEXCOORD1;
    float mud : TEXCOORD2;
};

Fragment vertex(float4 data : TEXCOORD0) {
    Fragment f;
    f.world = data.xyz;
    f.pigment = (uint)abs(data.w);
    f.mud = data.w < 0 ? 1 : 0;
    if (camera.z == 0) {
        float3 uv = lightSpace(f.world, orbit.xy, map.zw);
        f.clip = float4(uv.xy * float2(2,-2) + float2(-1,1), uv.z, 1);
        return f;
    }
    float2 pixel = (data.xy - camera.xy - float2(0, data.z * camera.w)) * camera.z;
    float depth = 0.85 - (data.z + camera.w * data.y) / 640;
    f.clip = float4(pixel / float2(480, -360) + float2(-1, 1), depth, 1);
    return f;
}

// Each Blood part is one box or tapered octagon. Generate eight side
// panels and two caps, with degenerate panels at the four box corners.
Fragment part(float4 origin : TEXCOORD0, float4 axes : TEXCOORD1,
              float4 size : TEXCOORD2, uint id : SV_VertexID) {
    static const uint corners[12] = {0,1,2, 2,1,3, 4,0,1, 5,3,2};
    static const float2 ring[8] = {
        float2(1,0),float2(.707,.707),float2(0,1),float2(-.707,.707),
        float2(-1,0),float2(-.707,-.707),float2(0,-1),float2(.707,-.707)
    };
    uint code = corners[id % 12];
    uint i = (id / 12 + (code & 1)) & 7;
    bool upper = code == 2 || code == 3 || code == 5;
    float2 radial = size.w < 0 ? sign(ring[i | 1]) : ring[i] * (upper ? size.w : 1);
    if (code >= 4) radial = 0;
    float3 local = float3(radial, upper ? 1 : -1) * size.xyz * .5;
    float2 yz = float2(local.y * axes.w - local.z * axes.z, dot(local.yz, axes.zw));
    float2 right = float2(-axes.y, axes.x);
    float3 offset = float3(right * local.x + axes.xy * yz.x, yz.y);
    Fragment f = vertex(float4(origin.xyz + offset, origin.w));
    f.pigment |= 0x1000000;
    return f;
}

float noise(float2 p) {
    float3 q = frac(float3(p.xyx) * float3(.1031, .1030, .0973));
    q += dot(q, q.yzx + 33.33);
    return frac((q.x + q.y) * q.z);
}

float paving(float2 p, float2 tile) {
    float2 uv = p / tile;
    uv.x += floor(uv.y) * .5;
    float2 edge = min(frac(uv), 1.0 - frac(uv)) * tile;
    float mortar = smoothstep(0, .75, min(edge.x, edge.y));
    return .86 + .14 * mortar + .12 * (noise(floor(uv)) - .5);
}

float shadowVisibility(float3 p, float3 normal) {
    float3 uv = lightSpace(p + normal * .68, sky.xy, environment.zw);
    float lit = 0;
    [unroll] for (int i = 0; i < 4; ++i) {
        float2 offset = (float2(i & 1, i >> 1) - .5) / 2048;
        lit += shadowMap.SampleCmpLevelZero(shadowFilter, uv.xy + offset, uv.z - .0015);
    }
    return lit * .25;
}

float rainLayer(float2 pixel, float t, float speed, float density) {
    float2 q = pixel;
    q.x += .28 * pixel.y;
    float lane = noise(float2(floor(q.x / 22), speed));
    q.y += 271 * lane - t * speed * (.86 + .27 * lane);
    q /= float2(22, 46);
    float2 cell = floor(q);
    float rnd = noise(cell);
    float2 center = float2(.06 + .88 * noise(cell + 23), .23 + .54 * noise(cell + 71));
    float2 d = abs(frac(q) - center);
    return saturate(1 - d.x * 21) * saturate(1 - d.y * 5) * step(rnd, density);
}

float4 fragment(Fragment f) : SV_Target {
    float3 n = normalize(cross(ddx(f.world), ddy(f.world)));
    float day = smoothstep(-.12, .45, sky.y);
    float dusk = 1 - smoothstep(0, .38, abs(sky.y));
    float dawn = step(0, sky.x) * (1 - smoothstep(.04, .43, abs(sky.y - .06)));
    float rain = sky.z, fog = sky.w, t = max(0, environment.x);
    float cloud = min(.85, fog * .55 + rain * .45);
    float visibility = shadowVisibility(f.world, n);
    float shade = (1 - visibility) * smoothstep(.025, .16, abs(sky.y)) * (1 - cloud * .6);
    float sun = saturate(dot(n, lightDirection(sky.xy)));
    float grain = noise(floor(f.world.xy * 1.35)) - .5;
    float moss = sin(f.world.x * .043 + sin(f.world.y * .11)) * cos(f.world.y * .057);
    float3 ambient = lerp(float3(.35,.44,.62), float3(.60,.66,.72), day);
    ambient += float3(.31,.12,.01) * dusk * (1 - cloud);
    float gold = 1 - smoothstep(.08, .72, abs(sky.y));
    float3 key = sky.y > 0 ? lerp(float3(1,.94,.81), float3(1.38,.76,.36), gold) : float3(.31,.45,.76);
    float direct = smoothstep(0,.14,abs(sky.y)) * (1 - cloud * .65);
    float3 light = ambient * (1 - .19 * shade - cloud * .23)
        + key * direct * (.24 + .26 * sun) * (1 - shade);
    light *= 1 + .10 * grain + .038 * moss;
    uint rgb = f.pigment & 0xffffff;
    float3 albedo = float3(rgb >> 16, (rgb >> 8) & 255, rgb & 255) / 255.0;
    if (rgb == 0xbaac93 || rgb == 0x99886b)
        light *= paving(f.world.xy, float2(5, 3));
    if (rgb == 0x68747b || rgb == 0x505962 || rgb == 0xa6543c || rgb == 0xc07751 || rgb == 0x777777)
        light *= paving(f.world.xy, float2(4, 4));
    if (rgb == 0x819354 || rgb == 0xceaa6c || rgb == 0xcad4cb || rgb == 0xa09458 || rgb == 0xb4a55b) {
        float2 p = f.world.xy;
        float patch = sin(p.x * .025 + 1.8 * cos(.07 * p.y)) * cos(.054 * p.y + sin(.08 * p.x));
        albedo += float3(.068, .044, -.018) * patch;
        light += .08 * (noise(floor(p / 3.0)) - .5);
    }
    // Cut a stippled sight window through opaque scenery above the selected unit.
    if (f.pigment == rgb && focus.w > 0 && f.world.z > focus.z + 3) {
        float2 delta = f.world.xy - focus.xy;
        delta.y -= (f.world.z - focus.z) * (10.8 / 38);
        float fade = 1 - smoothstep(10, 21, length(delta));
        clip(noise(floor(f.clip.xy)) - fade * .88);
    }
    if (rgb == 0x507e87 || rgb == 0x79a7aa) {
        float ripple = sin(f.world.y * .9 + 3 * moss + t * 1.8);
        albedo += float3(.12,.17,.15) * smoothstep(.81,1,ripple) * (.5 + .5 * grain);
    }
    if (rgb == 0xb8ab57 || rgb == 0xa79562)
        albedo *= .94 + .09 * sin(f.world.x * 1.2 + f.world.y * .24);
    float mud = smoothstep(.14,.86,f.mud + .12 * moss + .19 * grain);
    albedo = lerp(albedo,float3(.5,.4,.29),mud);
    float3 color = albedo * light;
    if (rgb == 0x394245 || rgb == 0xffdc92) {
        float glow = rgb == 0x394245 ? (1 - day) * .86 : .9;
        color = lerp(color, float3(1,.76,.38), glow);
    }
    if (rgb == 0xbaac93 || rgb == 0x99886b || mud > 0) {
        float puddles = smoothstep(.25,.75, moss + .3 * grain);
        color = lerp(color, color * .68 + float3(.14,.21,.28) * puddles, rain * (mud > 0 ? mud : 1));
    }
    float mist = .5 + .25 * sin(f.world.x * .018 + t * .32 + sin(f.world.y * .025)) +
        .25 * cos(f.world.y * .034 - t * .17 + f.world.x * .01);
    float haze = (fog + dawn * .24) * (.56 + .68 * mist) * saturate(1 - f.world.z / 90);
    color = lerp(color, lerp(float3(.23,.30,.42), float3(.79,.83,.80), day), saturate(haze));
    if (rain > .001) {
        color = lerp(color, float3(.36,.47,.61), rain * .15);
    }
    if (rain > .001 && environment.x >= 0) {
        float streak = rainLayer(f.clip.xy, t, 246, rain * .80)
            + rainLayer(f.clip.xy * 1.47 + 31, t, 318, rain * .65);
        color += float3(.29,.34,.4) * streak * (.5 + .5 * rain);
    }
    color += environment.y * float3(.19,.22,.27);
    return float4(color, 1);
}

// Camera-facing effects share the opaque depth buffer but never write it.
// A streak carries a world-space endpoint, so its depth changes along the ray.
struct Particle {
    float4 clip : SV_Position;
    float2 uv : TEXCOORD0;
    nointerpolation float4 tint : TEXCOORD1;
    nointerpolation float3 style : TEXCOORD2;
};

Particle particle(float4 start : TEXCOORD0, float4 end : TEXCOORD1,
                  float4 shape : TEXCOORD2, uint id : SV_VertexID) {
    static const float2 corners[6] = {
        float2(-1,-1), float2(1,-1), float2(-1,1),
        float2(-1,1), float2(1,-1), float2(1,1)
    };
    Particle p;
    p.uv = corners[id];
    p.style = shape.yzw;
    uint rgb = (uint)start.w;
    p.tint = float4(float3(rgb >> 16, (rgb >> 8) & 255, rgb & 255) / 255, end.w);
    float3 world = start.xyz;
    float2 offset = p.uv * shape.x;
    if (shape.y == 0) {
        float3 d = end.xyz - start.xyz;
        float2 axis = float2(d.x, d.y - camera.w * d.z);
        world += d * (.5 + .5 * p.uv.x);
        offset = float2(-axis.y, axis.x) * (p.uv.y * shape.x / max(.01, length(axis)));
    }
    p.clip = vertex(float4(world, 0)).clip;
    p.clip.xy += offset * camera.z / float2(480, -360);
    return p;
}

float cloudNoise(float2 p) {
    float2 cell = floor(p), t = smoothstep(0, 1, frac(p));
    return lerp(lerp(noise(cell), noise(cell + float2(1,0)), t.x),
                lerp(noise(cell + float2(0,1)), noise(cell + 1), t.x), t.y);
}

float4 plume(Particle p) : SV_Target {
    float kind = p.style.x;
    float r = length(p.uv);
    float4 color = p.tint;
    if (kind == 0) {
        color.a *= (1 - abs(p.uv.y)) * (.68 + .32 * p.uv.x);
    } else if (kind == 1) {
        color.a *= pow(saturate(1 - r), 2);
    } else if (kind == 4) {
        color.a *= 1 - smoothstep(.01,.12,abs(r - .87));
    } else {
        float2 q = p.uv * 2.7 + p.style.y + float2(0, p.style.z * 1.8);
        float billow = .58 * cloudNoise(q) + .29 * cloudNoise(q * 2.5) + .13 * cloudNoise(q * 6);
        float density = saturate(1.15 - r * 1.55 + (billow - .5) * .98);
        if (kind == 3) {
            float heat = saturate(density * 1.3 - p.style.z * .5);
            color.rgb = lerp(float3(.83,.19,.025), float3(1,.72,.12), saturate(heat * 2));
            color.rgb = lerp(color.rgb, float3(1,.99,.79), smoothstep(.55,1,heat));
            color.a *= smoothstep(0,.37,density);
        } else {
            color.rgb *= .54 + .8 * billow - .21 * p.uv.y;
            color.a *= smoothstep(0, .85, density);
        }
    }
    return color;
}
