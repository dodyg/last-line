// Orthographic view. Compensate for foreshortening on the ground plane so
// the same map coordinates, zoom and pan work in both tactical views.
cbuffer View : register(b0, space1) { float4 camera; };
struct Fragment {
    float4 clip : SV_Position;
    float3 world : TEXCOORD0;
    nointerpolation uint pigment : TEXCOORD1;
};

Fragment vertex(float4 data : TEXCOORD0) {
    Fragment f;
    f.world = data.xyz;
    f.pigment = (uint)data.w;
    float2 pixel = (data.xy - camera.xy - float2(0, data.z * camera.w)) * camera.z;
    float depth = 0.85 - (data.z + camera.w * data.y) / 640;
    f.clip = float4(pixel / float2(480, -360) + float2(-1, 1), depth, 1);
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

float4 fragment(Fragment f) : SV_Target {
    float3 n = normalize(cross(ddx(f.world), ddy(f.world)));
    float sun = saturate(dot(n, normalize(float3(-.65, -.35, .86))));
    float grain = noise(floor(f.world.xy * 1.35)) - .5;
    float moss = sin(f.world.x * .043 + sin(f.world.y * .11)) * cos(f.world.y * .057);
    float light = .61 + .53 * sun + .10 * grain + .038 * moss;
    uint rgb = f.pigment;
    float3 albedo = float3(rgb >> 16, (rgb >> 8) & 255, rgb & 255) / 255.0;
    if (rgb == 0xbaac93 || rgb == 0x99886b)
        light *= paving(f.world.xy, float2(5, 3));
    if (rgb == 0xa6543c || rgb == 0xc07751 || rgb == 0x777777)
        light *= paving(f.world.xy, float2(4, 4));
    if (rgb == 0x819354) {
        float2 p = f.world.xy;
        float patch = sin(p.x * .025 + 1.8 * cos(.07 * p.y)) * cos(.054 * p.y + sin(.08 * p.x));
        albedo += float3(.068, .044, -.018) * patch;
        light += .08 * (noise(floor(p / 3.0)) - .5);
    }
    return float4(albedo * light, 1);
}
