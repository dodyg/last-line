#include <SDL3/SDL.h>

// The SDL renderer owns the device and the color target. A submitted GPU
// pass fills the target before SDL composites it with the tactical overlays.
static SDL_GPUDevice *device;
static SDL_Renderer *view_renderer;
static SDL_Texture *image;
static float render_scale = 1.0f;
static bool shadows_enabled = true;
static bool pov_active;
static float pov_eye[3], pov_forward[3];
static SDL_GPUTexture *color, *depth, *shadow;
static SDL_GPUSampler *filter;
static SDL_GPUGraphicsPipeline *terrain_shadow, *unit_shadow;
static SDL_GPUGraphicsPipeline *pipeline, *parts, *effects;
static SDL_GPUBuffer *instances;
static SDL_GPUTransferBuffer *stream;
static Uint32 capacity;
enum { PART_FLOATS = 12, PART_VERTICES = 96 };
static SDL_GPUBuffer *vertices;
static Uint32 count;

static SDL_GPUShader *shader(const char *name, SDL_GPUShaderStage stage) {
    char path[1024];
    SDL_snprintf(path, sizeof path, "%s%s.dxil", SDL_GetBasePath(), name);
    SDL_GPUShaderCreateInfo info = {0};
    void *code = SDL_LoadFile(path, &info.code_size);
    if (!code) return NULL;
    info.code = code;
    info.entrypoint = name;
    info.format = SDL_GPU_SHADERFORMAT_DXIL;
    info.stage = stage;
    info.num_samplers = SDL_strcmp(name, "fragment") == 0;
    info.num_uniform_buffers = stage == SDL_GPU_SHADERSTAGE_VERTEX || info.num_samplers;
    SDL_GPUShader *result = SDL_CreateGPUShader(device, &info);
    SDL_free(code);
    return result;
}

bool scene_open(SDL_Renderer *renderer) {
    view_renderer = renderer;
    render_scale = 1.0f;
    shadows_enabled = true;
    device = SDL_GetGPURendererDevice(renderer);
    if (!device || !(SDL_GetGPUShaderFormats(device) & SDL_GPU_SHADERFORMAT_DXIL)) return false;
    image = SDL_CreateTexture(renderer, SDL_PIXELFORMAT_RGBA32, SDL_TEXTUREACCESS_TARGET, 1120, 720);
    if (!image) return false;
    color = SDL_GetPointerProperty(SDL_GetTextureProperties(image), SDL_PROP_TEXTURE_GPU_TEXTURE_POINTER, NULL);
    if (!color) return false;
    SDL_GPUTextureCreateInfo ds = {0};
    ds.type = SDL_GPU_TEXTURETYPE_2D;
    ds.format = SDL_GPU_TEXTUREFORMAT_D32_FLOAT;
    ds.usage = SDL_GPU_TEXTUREUSAGE_DEPTH_STENCIL_TARGET;
    ds.width = 1120;
    ds.height = 720;
    ds.layer_count_or_depth = ds.num_levels = 1;
    depth = SDL_CreateGPUTexture(device, &ds);
    if (!depth) return false;
    ds.width = ds.height = 2048;
    ds.usage |= SDL_GPU_TEXTUREUSAGE_SAMPLER;
    shadow = SDL_CreateGPUTexture(device, &ds);
    SDL_GPUSamplerCreateInfo sampler = {0};
    sampler.min_filter = sampler.mag_filter = SDL_GPU_FILTER_LINEAR;
    sampler.address_mode_u = sampler.address_mode_v = SDL_GPU_SAMPLERADDRESSMODE_CLAMP_TO_EDGE;
    sampler.enable_compare = true;
    sampler.compare_op = SDL_GPU_COMPAREOP_LESS_OR_EQUAL;
    filter = SDL_CreateGPUSampler(device, &sampler);
    if (!shadow || !filter) return false;

    SDL_GPUVertexBufferDescription layout = { .pitch = 4 * sizeof(float) };
    SDL_GPUVertexAttribute attr = { .format = SDL_GPU_VERTEXELEMENTFORMAT_FLOAT4 };
    SDL_GPUColorTargetDescription target = { .format = SDL_GetGPUTextureFormatFromPixelFormat(image->format) };
    SDL_GPUGraphicsPipelineCreateInfo info = {0};
    info.vertex_shader = shader("vertex", SDL_GPU_SHADERSTAGE_VERTEX);
    SDL_GPUShader *lit = shader("fragment", SDL_GPU_SHADERSTAGE_FRAGMENT);
    SDL_GPUShader *caster = shader("caster", SDL_GPU_SHADERSTAGE_FRAGMENT);
    info.fragment_shader = lit;
    info.vertex_input_state = (SDL_GPUVertexInputState){&layout, 1, &attr, 1};
    info.primitive_type = SDL_GPU_PRIMITIVETYPE_TRIANGLELIST;
    info.rasterizer_state.enable_depth_clip = true;
    info.depth_stencil_state.enable_depth_test = true;
    info.depth_stencil_state.enable_depth_write = true;
    info.depth_stencil_state.compare_op = SDL_GPU_COMPAREOP_LESS;
    info.target_info.num_color_targets = 1;
    info.target_info.color_target_descriptions = &target;
    info.target_info.has_depth_stencil_target = true;
    info.target_info.depth_stencil_format = ds.format;
    if (info.vertex_shader && info.fragment_shader)
        pipeline = SDL_CreateGPUGraphicsPipeline(device, &info);
    info.fragment_shader = caster;
    info.target_info.num_color_targets = 0;
    if (info.vertex_shader && caster)
        terrain_shadow = SDL_CreateGPUGraphicsPipeline(device, &info);
    if (info.vertex_shader) SDL_ReleaseGPUShader(device, info.vertex_shader);
    SDL_GPUVertexAttribute attrs[3] = {attr, attr, attr};
    for (Uint32 i = 0; i < 3; ++i) {
        attrs[i].location = i;
        attrs[i].offset = i * 4 * sizeof(float);
    }
    layout.pitch = PART_FLOATS * sizeof(float);
    layout.input_rate = SDL_GPU_VERTEXINPUTRATE_INSTANCE;
    info.vertex_input_state = (SDL_GPUVertexInputState){&layout, 1, attrs, 3};
    info.vertex_shader = shader("part", SDL_GPU_SHADERSTAGE_VERTEX);
    if (info.vertex_shader && caster)
        unit_shadow = SDL_CreateGPUGraphicsPipeline(device, &info);
    if (caster) SDL_ReleaseGPUShader(device, caster);
    info.fragment_shader = lit;
    info.target_info.num_color_targets = 1;
    if (info.vertex_shader && lit)
        parts = SDL_CreateGPUGraphicsPipeline(device, &info);
    if (info.vertex_shader) SDL_ReleaseGPUShader(device, info.vertex_shader);
    if (info.fragment_shader) SDL_ReleaseGPUShader(device, info.fragment_shader);
    info.vertex_shader = shader("particle", SDL_GPU_SHADERSTAGE_VERTEX);
    info.fragment_shader = shader("plume", SDL_GPU_SHADERSTAGE_FRAGMENT);
    info.depth_stencil_state.enable_depth_write = false;
    target.blend_state = (SDL_GPUColorTargetBlendState){
        .enable_blend = true,
        .src_color_blendfactor = SDL_GPU_BLENDFACTOR_SRC_ALPHA,
        .dst_color_blendfactor = SDL_GPU_BLENDFACTOR_ONE_MINUS_SRC_ALPHA,
        .color_blend_op = SDL_GPU_BLENDOP_ADD,
        .src_alpha_blendfactor = SDL_GPU_BLENDFACTOR_ONE,
        .dst_alpha_blendfactor = SDL_GPU_BLENDFACTOR_ONE_MINUS_SRC_ALPHA,
        .alpha_blend_op = SDL_GPU_BLENDOP_ADD
    };
    if (info.vertex_shader && info.fragment_shader)
        effects = SDL_CreateGPUGraphicsPipeline(device, &info);
    if (info.vertex_shader) SDL_ReleaseGPUShader(device, info.vertex_shader);
    if (info.fragment_shader) SDL_ReleaseGPUShader(device, info.fragment_shader);
    return pipeline && parts && terrain_shadow && unit_shadow && effects;
}

bool scene_quality(float scale, bool shadows) {
    shadows_enabled = shadows;
    if (!view_renderer || !device) return false;
    if (scale < .5f) scale = .5f;
    if (scale > 1.5f) scale = 1.5f;
    if (SDL_fabsf(scale - render_scale) < .0001f) return true;
    Uint32 w = (Uint32)(1120.0f * scale + .5f), h = (Uint32)(720.0f * scale + .5f);
    if (!w) w = 1;
    if (!h) h = 1;
    SDL_WaitForGPUIdle(device);
    SDL_Texture *next = SDL_CreateTexture(view_renderer, SDL_PIXELFORMAT_RGBA32, SDL_TEXTUREACCESS_TARGET, w, h);
    if (!next) return false;
    SDL_GPUTexture *next_color = SDL_GetPointerProperty(SDL_GetTextureProperties(next),
        SDL_PROP_TEXTURE_GPU_TEXTURE_POINTER, NULL);
    SDL_GPUTextureCreateInfo ds = {0};
    ds.type = SDL_GPU_TEXTURETYPE_2D;
    ds.format = SDL_GPU_TEXTUREFORMAT_D32_FLOAT;
    ds.usage = SDL_GPU_TEXTUREUSAGE_DEPTH_STENCIL_TARGET;
    ds.width = w;
    ds.height = h;
    ds.layer_count_or_depth = ds.num_levels = 1;
    SDL_GPUTexture *next_depth = SDL_CreateGPUTexture(device, &ds);
    if (!next_color || !next_depth) {
        if (next_depth) SDL_ReleaseGPUTexture(device, next_depth);
        SDL_DestroyTexture(next);
        return false;
    }
    if (depth) SDL_ReleaseGPUTexture(device, depth);
    SDL_DestroyTexture(image);
    image = next;
    color = next_color;
    depth = next_depth;
    render_scale = scale;
    return true;
}

void scene_close(void) {
    if (device) {
        SDL_WaitForGPUIdle(device);
        if (vertices) SDL_ReleaseGPUBuffer(device, vertices);
        if (instances) SDL_ReleaseGPUBuffer(device, instances);
        if (stream) SDL_ReleaseGPUTransferBuffer(device, stream);
        if (effects) SDL_ReleaseGPUGraphicsPipeline(device, effects);
        if (parts) SDL_ReleaseGPUGraphicsPipeline(device, parts);
        if (pipeline) SDL_ReleaseGPUGraphicsPipeline(device, pipeline);
        if (terrain_shadow) SDL_ReleaseGPUGraphicsPipeline(device, terrain_shadow);
        if (unit_shadow) SDL_ReleaseGPUGraphicsPipeline(device, unit_shadow);
        if (filter) SDL_ReleaseGPUSampler(device, filter);
        if (shadow) SDL_ReleaseGPUTexture(device, shadow);
        if (depth) SDL_ReleaseGPUTexture(device, depth);
    }
    SDL_DestroyTexture(image);
    vertices = instances = NULL;
    stream = NULL;
    effects = parts = terrain_shadow = unit_shadow = NULL;
    filter = NULL;
    shadow = NULL;
    capacity = 0;
    image = NULL;
    pipeline = NULL;
    depth = NULL;
    device = NULL;
    view_renderer = NULL;
    render_scale = 1.0f;
    shadows_enabled = true;
    pov_active = false;
    SDL_zero(pov_eye);
    SDL_zero(pov_forward);
}

bool ll_mesh(const float *data, size_t length) {
    if (!pipeline || !length || length % 12 || length > SDL_MAX_UINT32 / sizeof(float)) return false;
    Uint32 size = (Uint32)(length * sizeof(float));
    SDL_GPUBufferCreateInfo buf = { .usage = SDL_GPU_BUFFERUSAGE_VERTEX, .size = size };
    SDL_GPUTransferBufferCreateInfo upload = { .usage = SDL_GPU_TRANSFERBUFFERUSAGE_UPLOAD, .size = size };
    SDL_GPUTransferBuffer *staging = SDL_CreateGPUTransferBuffer(device, &upload);
    if (!staging) return false;
    void *mapped = SDL_MapGPUTransferBuffer(device, staging, false);
    if (!mapped) { SDL_ReleaseGPUTransferBuffer(device, staging); return false; }
    SDL_memcpy(mapped, data, size);
    SDL_UnmapGPUTransferBuffer(device, staging);
    if (vertices) SDL_ReleaseGPUBuffer(device, vertices);
    vertices = SDL_CreateGPUBuffer(device, &buf);
    SDL_GPUCommandBuffer *cmd = vertices ? SDL_AcquireGPUCommandBuffer(device) : NULL;
    if (!cmd) { SDL_ReleaseGPUTransferBuffer(device, staging); return false; }
    SDL_GPUCopyPass *copy = SDL_BeginGPUCopyPass(cmd);
    SDL_GPUTransferBufferLocation from = { .transfer_buffer = staging };
    SDL_GPUBufferRegion to = { .buffer = vertices, .size = size };
    SDL_UploadToGPUBuffer(copy, &from, &to, false);
    SDL_EndGPUCopyPass(copy);
    SDL_ReleaseGPUTransferBuffer(device, staging);
    count = (Uint32)(length / 4);
    return SDL_SubmitGPUCommandBuffer(cmd);
}

// Cycle both resources so a new frame never writes over in-flight draws.
static bool upload_parts(SDL_GPUCommandBuffer *cmd, const float *data, Uint32 size) {
    if (size > capacity) {
        SDL_GPUBufferCreateInfo buf = { .usage = SDL_GPU_BUFFERUSAGE_VERTEX, .size = SDL_max(65536u, size) };
        SDL_GPUTransferBufferCreateInfo src = { .usage = SDL_GPU_TRANSFERBUFFERUSAGE_UPLOAD, .size = buf.size };
        if (instances) SDL_ReleaseGPUBuffer(device, instances);
        if (stream) SDL_ReleaseGPUTransferBuffer(device, stream);
        instances = SDL_CreateGPUBuffer(device, &buf);
        stream = SDL_CreateGPUTransferBuffer(device, &src);
        capacity = instances && stream ? buf.size : 0;
        if (!capacity) return false;
    }
    void *mapped = SDL_MapGPUTransferBuffer(device, stream, true);
    if (!mapped) return false;
    SDL_memcpy(mapped, data, size);
    SDL_UnmapGPUTransferBuffer(device, stream);
    SDL_GPUCopyPass *copy = SDL_BeginGPUCopyPass(cmd);
    SDL_GPUTransferBufferLocation from = { .transfer_buffer = stream };
    SDL_GPUBufferRegion to = { .buffer = instances, .size = size };
    SDL_UploadToGPUBuffer(copy, &from, &to, true);
    SDL_EndGPUCopyPass(copy);
    return true;
}

static float smooth_range(float low, float high, float value) {
    float t = (value - low) / (high - low);
    if (t < 0) t = 0;
    if (t > 1) t = 1;
    return t * t * (3 - 2 * t);
}

static SDL_FColor sky_clear_color(const float *sky) {
    float sun = sky[1];
    float day = smooth_range(-.12f, .45f, sun);
    float absSun = sun < 0 ? -sun : sun;
    float dusk = 1.0f - smooth_range(0.0f, .38f, absSun);
    float rain = sky[2] > 0 ? sky[2] : 0;
    float cloud = sky[3] * .55f + rain * .45f;
    if (cloud > .85f) cloud = .85f;
    float r = .09f + .42f * day + .30f * dusk;
    float g = .13f + .50f * day + .14f * dusk;
    float b = .22f + .52f * day + .02f * dusk;
    float gray = .34f + .24f * day;
    r = r * (1 - cloud) + gray * cloud;
    g = g * (1 - cloud) + (gray + .03f) * cloud;
    b = b * (1 - cloud) + (gray + .05f) * cloud;
    return (SDL_FColor){r, g, b, 1};
}

static float focus[4];
void ll_focus(float x, float y, float z) {
    focus[0]=x;
    focus[1]=y;
    focus[2]=z;
    focus[3]=1;
}
void ll_focus_clear(void) {
    focus[3]=0;
}
void ll_pov(bool active, float x, float y, float z, float fx, float fy, float fz) {
    pov_active = active;
    pov_eye[0]=x; pov_eye[1]=y; pov_eye[2]=z;
    pov_forward[0]=fx; pov_forward[1]=fy; pov_forward[2]=fz;
}

bool scene_draw(SDL_Renderer *renderer, float x, float y, float zoom, const float *data, size_t length, const float *sky, size_t sky_len, size_t opaque) {
    if (opaque > length || opaque % PART_FLOATS) return false;
    if (length % PART_FLOATS || length > SDL_MAX_UINT32 / sizeof(float)) return false;
    if (!pipeline || !vertices) return false;
    SDL_GPUCommandBuffer *cmd = SDL_AcquireGPUCommandBuffer(device);
    if (!cmd) return false;
    if (length && !upload_parts(cmd, data, (Uint32)(length * sizeof(float)))) {
        SDL_CancelGPUCommandBuffer(cmd);
        return false;
    }
    float view[24] = {x, y};
    SDL_memcpy(view + 4, sky, 12 * sizeof(float));
    SDL_memcpy(view + 16, pov_eye, sizeof pov_eye);
    SDL_memcpy(view + 20, pov_forward, sizeof pov_forward);
    SDL_GPUColorTargetInfo out = { .texture = color, .clear_color = sky_clear_color(sky),
        .load_op = SDL_GPU_LOADOP_CLEAR, .store_op = SDL_GPU_STOREOP_STORE };
    SDL_GPUTextureSamplerBinding shadows = { .texture = shadow, .sampler = filter };
    for (int camera = shadows_enabled ? 0 : 1; camera <= 1; ++camera) {
        SDL_GPUDepthStencilTargetInfo z = { .texture = camera ? depth : shadow, .clear_depth = 1,
            .load_op = SDL_GPU_LOADOP_CLEAR, .store_op = camera ? SDL_GPU_STOREOP_DONT_CARE : SDL_GPU_STOREOP_STORE };
        SDL_GPURenderPass *pass = SDL_BeginGPURenderPass(cmd, camera ? &out : NULL, camera, &z);
        SDL_BindGPUGraphicsPipeline(pass, camera ? pipeline : terrain_shadow);
        if (camera) {
            view[2] = zoom;
            view[3] = pov_active ? 1.0f : 0.0f;
            SDL_BindGPUFragmentSamplers(pass, 0, &shadows, 1);
            float light[24];
            SDL_memcpy(light,sky,8*sizeof(float));
            SDL_memcpy(light+8,focus,sizeof focus);
            SDL_memcpy(light+12,sky+8,4*sizeof(float));
            float quality[4] = { shadows_enabled ? 1.0f : 0.0f, render_scale, 0, 0 };
            SDL_memcpy(light+16,quality,sizeof quality);
            float local[4] = { 0.0f, 0.0f, 180.0f, 0.0f };
            if (sky_len >= 16) SDL_memcpy(local,sky+12,4*sizeof(float));
            SDL_memcpy(light+20,local,sizeof local);
            focus[3]=0;
            SDL_PushGPUFragmentUniformData(cmd, 0, light, sizeof light);
        }
        SDL_PushGPUVertexUniformData(cmd, 0, view, sizeof view);
        SDL_GPUBufferBinding binding = { .buffer = vertices };
        SDL_BindGPUVertexBuffers(pass, 0, &binding, 1);
        SDL_DrawGPUPrimitives(pass, count, 1, 0, 0);
        if (opaque) {
            binding.buffer = instances;
            SDL_BindGPUGraphicsPipeline(pass, camera ? parts : unit_shadow);
            SDL_BindGPUVertexBuffers(pass, 0, &binding, 1);
            SDL_DrawGPUPrimitives(pass, PART_VERTICES, (Uint32)(opaque / PART_FLOATS), 0, 0);
        }
        if (camera && length > opaque) {
            binding.buffer = instances;
            binding.offset = (Uint32)(opaque * sizeof(float));
            SDL_BindGPUGraphicsPipeline(pass, effects);
            SDL_BindGPUVertexBuffers(pass, 0, &binding, 1);
            SDL_DrawGPUPrimitives(pass, 6, (Uint32)((length - opaque) / PART_FLOATS), 0, 0);
        }
        SDL_EndGPURenderPass(pass);
    }
    if (!SDL_SubmitGPUCommandBuffer(cmd)) return false;
    SDL_FRect dest = {140,126,1120,720};
    return SDL_RenderTexture(renderer, image, NULL, &dest);
}
