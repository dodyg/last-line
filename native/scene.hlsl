cbuffer View : register(b0, space1) { float4 camera; float4 orbit; float4 map; float4 basis; float4 eye; float4 forward; };
cbuffer Sky : register(b0, space3) { float4 sky; float4 environment; float4 focus; float4 fadeBasis; float4 quality; float4 localLight; };

// Match projected() in scene.blood for geometry, trails and occlusion.
float2 screenDelta(float3 d, float4 b) {
    return float2(b.x*d.x - b.y*d.y, (b.y*d.x + b.x*d.y)*b.z - d.z*b.w);
}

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
    f.pigment = (uint)abs(data.w);
    if (f.pigment >= 0x1000000) {
        f.pigment &= 0xffffff;
        if (map.x >= 0) {
            float phase = dot(data.xy,float2(.018,.021));
            float gust = 1 + .38*sin(map.x*.83) + .22*sin(map.x*.31);
            data.xy += float2(.9,.32) * sin(phase + map.x*2.1) * gust;
        }
    }
    f.world = data.xyz;
    f.mud = data.w < 0 ? 1 : 0;
    if (camera.z == 0) {
        float3 uv = lightSpace(f.world, orbit.xy, map.zw);
        f.clip = float4(uv.xy * float2(2,-2) + float2(-1,1), uv.z, 1);
        return f;
    }
    if (camera.w > .5) {
        float3 fwd = normalize(forward.xyz);
        float3 right = normalize(cross(float3(0,0,1), fwd));
        float3 up = cross(fwd, right);
        float3 rel = f.world - eye.xyz;
        float camZ = dot(rel, fwd);
        float focal = 1.55;
        float aspect = 1120.0 / 720.0;
        float nz = saturate((camZ - 0.5) / 4000.0);
        f.clip = float4(dot(rel, right) * focal / aspect, dot(rel, up) * focal, nz * camZ, camZ);
        return f;
    }
    float2 center = map.zw * .5;
    float3 delta = float3(data.xy - center, data.z);
    float2 pixel = (center + screenDelta(delta, basis) - camera.xy) * camera.z;
    float depth = .5 - (delta.z*basis.z + dot(delta.xy, basis.yx)*basis.w) / (length(map.zw) + 512);
    f.clip = float4(pixel / float2(560, -360) + float2(-1, 1), depth, 1);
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

float snowLayer(float2 pixel, float t, float speed, float density) {
    float2 q = (pixel - float2(19*t + 7*sin(t + pixel.y*.013),speed*t))/22;
    float2 cell = floor(q);
    float2 center = .1 + .8*float2(noise(cell+5),noise(cell+39));
    return (1-smoothstep(.01,.085,length(frac(q)-center))) * step(noise(cell),density);
}

float cloudNoise(float2 p);

float4 fragment(Fragment f) : SV_Target {
    float3 n = normalize(cross(ddx(f.world), ddy(f.world)));
    float day = smoothstep(-.12, .45, sky.y);
    float dusk = 1 - smoothstep(0, .38, abs(sky.y));
    float dawn = step(0, sky.x) * (1 - smoothstep(.04, .43, abs(sky.y - .06)));
    float rain = max(0,sky.z), snow = max(0,-sky.z), fog = sky.w, t = max(0, environment.x);
    float cloud = min(.85, fog * .55 + rain * .45);
    float visibility = quality.x > .5 ? shadowVisibility(f.world, n) : 1.0;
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
    float2 flareDelta = f.world.xy - localLight.xy;
    float flareRadius = max(localLight.z, 1.0);
    float flare = saturate(1.0 - dot(flareDelta, flareDelta) / (flareRadius * flareRadius));
    light += float3(1.0, .79, .46) * localLight.w * flare * flare * (1.0 - .85 * day) * .8;
    light *= 1 + .055 * grain + .022 * moss;
    uint rgb = f.pigment & 0xffffff;
    float3 albedo = float3(rgb >> 16, (rgb >> 8) & 255, rgb & 255) / 255.0;
    if (rgb == 0xbaac93)
        light *= paving(f.world.xy, float2(5, 3));
    if (rgb == 0x999482 || rgb == 0x745952 || rgb == 0x5c4741 || rgb == 0x595e65 || rgb == 0x474b50
        || rgb == 0xa46b4b || rgb == 0x83553c || rgb == 0x62666c || rgb == 0x4e5156
        || rgb == 0x576370 || rgb == 0x454f59 || rgb == 0x7e5546 || rgb == 0x644438
        || rgb == 0xa9744d || rgb == 0x875c3d || rgb == 0xa86f49 || rgb == 0x86583a
        || rgb == 0xb37b4e || rgb == 0x8f623e || rgb == 0xb08459 || rgb == 0x8c6947
        || rgb == 0xa87850 || rgb == 0x866040)
        light *= paving(f.world.xy, float2(4, 4));
    if (rgb == 0x819354 || rgb == 0xceaa6c || rgb == 0xcad4cb || rgb == 0xa09458 || rgb == 0xb4a55b) {
        float2 p = f.world.xy;
        float meadow = cloudNoise(p * .014);
        float clumps = cloudNoise(p * .085 + meadow * 3);
        float flecks = noise(floor(p * float2(.63,.95)));
        float patch = .68 * meadow + .32 * clumps - .5;
        if (rgb == 0xb4a55b) albedo = float3(.47,.46,.285);
        float3 variation = rgb == 0xcad4cb ? float3(.10,.09,.07) : float3(.14,.13,.07);
        albedo += variation * patch + .025 * (clumps - .5);
        albedo *= 1 + .046 * (flecks - .5) + .035 * (smoothstep(.64,.83,clumps) - .25);
        if (rgb == 0xa09458 && flecks > .965)
            albedo = lerp(albedo, float3(.74,.37,.13),.5);
    }
    // Cut a stippled sight window through opaque scenery above the selected unit.
    if (f.pigment == rgb && focus.w > 0 && f.world.z > focus.z + 3) {
        float2 delta = screenDelta(f.world - focus.xyz, fadeBasis);
        float fade = 1 - smoothstep(10, 21, length(delta));
        clip(noise(floor(f.clip.xy)) - fade * .88);
    }
    bool water = rgb == 0x275669 || rgb == 0x37646e || rgb == 0x4d7775
        || rgb == 0x215963 || rgb == 0x376969 || rgb == 0x557f73
        || rgb == 0x39595c || rgb == 0x4f655d || rgb == 0x6e755f
        || rgb == 0x405d75 || rgb == 0x567284 || rgb == 0x758f9a;
    if (water || rgb == 0x8e7954) {
        float2 border = min(f.world.xy, environment.zw - f.world.xy);
        clip(min(border.x, border.y));
    }
    if (water) {
        float2 p = f.world.xy;
        float current = cloudNoise(p * float2(.08,.24) + float2(t * .36, t * .17));
        float ripple = sin(p.y * 1.21 + p.x * .24 + 5 * current + t * 1.8);
        float foam = smoothstep(.73,1,ripple) * smoothstep(.28,.76,current);
        albedo += .05 * (current - .5);
        albedo = lerp(albedo, float3(.81,.9,.83), foam * .31);
    }
    uint crop = rgb & 0xfffffe;
    bool field = crop == 0xb8ab56 || crop == 0x87684a || crop == 0x7e883e || crop == 0xb99850
        || crop == 0x98aa64 || crop == 0xb89e52 || crop == 0xb49a60 || crop == 0xb7b5a0
        || crop == 0x695142 || crop == 0x71604a || crop == 0x785640 || crop == 0x85878a
        || crop == 0x59804a || crop == 0x596b40 || crop == 0x975936 || crop == 0xbdc5bc
        || crop == 0x698b56 || crop == 0x798048 || crop == 0xa57f46 || crop == 0xc0cac4
        || crop == 0xc2aa62 || crop == 0xd1b36a || crop == 0xc8a764 || crop == 0xb4a06e
        || crop == 0x8c7356 || crop == 0x9a7c56 || crop == 0x8c6d4c || crop == 0x84725a
        || crop == 0x7c8552 || crop == 0x7d8050 || crop == 0x84804e || crop == 0x737a54
        || crop == 0x9b955e || crop == 0xb29d62 || crop == 0xb59a60 || crop == 0x988f6a;
    if (field) {
        float winter = crop == 0xb7b5a0 || crop == 0x85878a || crop == 0xbdc5bc || crop == 0xc0cac4
            || crop == 0xb4a06e || crop == 0x84725a || crop == 0x737a54 || crop == 0x988f6a;
        float u = (rgb & 1) ? f.world.x : f.world.y;
        float furrow = cos(u * 1.19 + .27 * moss);
        albedo *= .98 + .055 * furrow * (winter ? .35 : 1) + .07 * grain;
        bool sown = crop == 0x7e883e || crop == 0xb99850 || crop == 0xb89e52 || crop == 0x98aa64
            || crop == 0xc2aa62 || crop == 0xd1b36a || crop == 0x798048 || crop == 0x698b56;
        if (sown) albedo += float3(.08,.075,.02) * smoothstep(.6,1,furrow) * (.5 + grain) * (winter ? .3 : 1);
    }
    bool dirt = rgb == 0x99886b || rgb == 0x97805c || rgb == 0xbca177 || rgb == 0xa79562 || rgb == 0x8e7954;
    if (dirt) {
        float grit = cloudNoise(f.world.xy * .23);
        albedo *= .88 + .08 * grit + .06 * grain;
        if (grain > .43) albedo += .05;
    }
    float mottle = cloudNoise(f.world.xy * .09);
    float mud = smoothstep(.32,.72, f.mud + .20 * (mottle - .5) + .10 * grain + .08 * moss);
    albedo = lerp(albedo,float3(.37,.30,.20),mud * .78);
    float3 color = albedo * light;
    if (rgb == 0x394245 || rgb == 0xffdc92) {
        float glow = rgb == 0x394245 ? (1 - day) * .86 : .9;
        color = lerp(color, float3(1,.76,.38), glow);
    }
    if (rgb == 0xbaac93 || dirt || mud > 0) {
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
    if (snow > 0 && environment.x >= 0) {
        float flakes = snowLayer(f.clip.xy,t,53,snow) + snowLayer(f.clip.xy*1.55+47,t,69,snow*.7);
        color = lerp(color,float3(.88,.92,1),saturate(flakes)*(.32+.44*day));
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

float2 povPlane(float3 world) {
    float3 fwd = normalize(forward.xyz);
    float3 right = normalize(cross(float3(0,0,1), fwd));
    float3 up = cross(fwd, right);
    float3 rel = world - eye.xyz;
    float d = max(dot(rel, fwd), .1);
    return float2(dot(rel, right) / (d * (1120.0 / 720.0)), dot(rel, up) / d);
}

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
    float2 povOffset = float2(0, 0);
    bool streak = shape.y == 0 || shape.y == 5;
    if (streak) {
        float3 d = end.xyz - start.xyz;
        if (camera.w > .5) {
            float2 a = povPlane(start.xyz);
            float2 b = povPlane(end.xyz);
            float2 dir = b - a;
            float len = length(dir);
            float2 perp = len > .0001 ? float2(-dir.y, dir.x) / len : float2(0, 1);
            world += d * (.5 + .5 * p.uv.x);
            float aspect = 1120.0 / 720.0;
            povOffset = float2(perp.x * p.uv.y * shape.x * 1.55 / aspect,
                               perp.y * p.uv.y * shape.x * 1.55);
        } else {
            float2 axis = screenDelta(d, basis);
            world += d * (.5 + .5 * p.uv.x);
            offset = float2(-axis.y, axis.x) * (p.uv.y * shape.x / max(.01, length(axis)));
        }
    }
    p.clip = vertex(float4(world, 0)).clip;
    if (camera.w > .5) {
        if (streak) {
            p.clip.xy += povOffset;
        } else {
            p.clip.xy += float2(p.uv.x * shape.x * 1.55 / (1120.0 / 720.0),
                                -p.uv.y * shape.x * 1.55);
        }
    } else {
        p.clip.xy += offset * camera.z / float2(560, -360);
    }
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
    } else if (kind == 5) {
        float distance = .5 + .5 * p.uv.x;
        float lateral = .95 * p.uv.y / (.12 + .83 * distance);
        float radial = lateral * lateral;
        float core = exp(-9 * radial);
        color.rgb = lerp(color.rgb, float3(1,.95,.81), core);
        color.a *= smoothstep(0,.045,distance) * pow(saturate(1-distance),1.25)
                 * (.65 * pow(saturate(1-radial),2) + .35 * core);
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
