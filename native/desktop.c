#include <SDL3/SDL.h>
#include <SDL3_ttf/SDL_ttf.h>
#include <SDL3_mixer/SDL_mixer.h>
#include <stdio.h>
#include <string.h>
#include <windows.h>
#include <psapi.h>

bool scene_open(SDL_Renderer *);
bool scene_draw(SDL_Renderer *, float, float, float, float, const float *, size_t, const float *, size_t);
void scene_close(void);
static bool gpu_ready;
static bool gpu_drawn;

static SDL_Window *window;
static SDL_Renderer *renderer;
static SDL_Texture *title;
static MIX_Mixer *mixer;
static MIX_Audio *clips[2];
static Uint64 start;
static bool smoke;
static int clicks;
static float pointer_x, pointer_y;
static int action;
static float camera_x, camera_y, zoom = 1.0f, drag_x, drag_y;
static bool dragging;
static bool shift_click;
static bool field_test;
static bool gate_test;
static TTF_Font *hud_font;
typedef struct {
    SDL_FRect bounds;
    int key;
    char text[512];
    SDL_Texture *texture;
} Label;
static Label labels[96];
static int label_count;
static void clear_labels(void) {
    for (int i=0; i<SDL_arraysize(labels); ++i) SDL_DestroyTexture(labels[i].texture);
    memset(labels,0,sizeof labels);
    label_count = 0;
}

static int button_at(float x, float y) {
    SDL_FPoint point = {x,y};
    for (int i=label_count-1; i>=0; --i)
        if (labels[i].key > 0 && SDL_PointInRectFloat(&point,&labels[i].bounds)) return labels[i].key;
    return 0;
}
static int frame;
static char hud_text[512];

static int report(const char *stage) {
    fprintf(stderr, "%s: %s\n", stage, SDL_GetError());
    return 0;
}

static bool make_title(void) {
    char path[1024];
    char dir[MAX_PATH];
    UINT length = GetWindowsDirectoryA(dir, MAX_PATH);
    if (!length || length >= MAX_PATH) return false;
    SDL_snprintf(path, sizeof path, "%s/Fonts/segoeuib.ttf", dir);
    TTF_Font *font = TTF_OpenFont(path, 26 * SDL_GetWindowDisplayScale(window));
    if (!font) return false;
    SDL_Surface *text = TTF_RenderText_Blended(font, "LAST LINE    /    FIELD TEST", 0,
                                              (SDL_Color){240,226,184,255});
    if (hud_font) TTF_CloseFont(hud_font);
    hud_font = font;
    hud_text[0] = 0;
    if (!text) return false;
    SDL_DestroyTexture(title);
    title = SDL_CreateTextureFromSurface(renderer, text);
    SDL_DestroySurface(text);
    clear_labels();
    return title != NULL;
}

int ll_open(void) {
    field_test = GetEnvironmentVariableA("LASTLINE_FIELD_TEST", NULL, 0) != 0;
    if (field_test) frame = -2;
    gate_test = GetEnvironmentVariableA("LASTLINE_GATE_TEST", NULL, 0) != 0;
    smoke = GetEnvironmentVariableA("LASTLINE_SMOKE", NULL, 0) != 0;
    if (!SDL_Init(SDL_INIT_VIDEO | SDL_INIT_AUDIO) || !TTF_Init() || !MIX_Init())
        return report("initialize");
    window = SDL_CreateWindow("Last Line", 960, 800, SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY);
    if (!window) return report("window");
    SDL_SetHint(SDL_HINT_GPU_DRIVER, "direct3d12");
    renderer = SDL_CreateGPURenderer(NULL, window);
    if (renderer) {
        gpu_ready = scene_open(renderer);
        if (!gpu_ready) report("3D pipeline");
    } else {
        report("GPU renderer");
        renderer = SDL_CreateRenderer(window, NULL);
    }
    if (!renderer) return report("renderer");
    SDL_SetRenderVSync(renderer, 1);
    SDL_SetRenderLogicalPresentation(renderer,960,800,SDL_LOGICAL_PRESENTATION_LETTERBOX);
    if (!make_title()) return report("font");
    mixer = MIX_CreateMixerDevice(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, NULL);
    if (!mixer) return report("mixer");
    const char *names[] = {"medic-call.wav", "battlecries.ogg"};
    for (int i=0; i<2; ++i) {
        char path[1024];
        SDL_snprintf(path,sizeof path,"%s%s", SDL_GetBasePath(), names[i]);
        clips[i] = MIX_LoadAudio(mixer, path, true);
        if (!clips[i]) return report(names[i]);
    }
    start = SDL_GetTicks();
    if (smoke) {
        SDL_SetWindowSize(window,800,600);
        SDL_Event click = {0};
        click.type = SDL_EVENT_MOUSE_BUTTON_DOWN;
        SDL_PushEvent(&click);
        SDL_PushEvent(&click);
    }
    return 1;
}

int ll_frame(void) {
    action = 0;
    drag_x = drag_y = 0;
    shift_click = false;
    SDL_Event e;
    while (SDL_PollEvent(&e)) {
        if (e.type == SDL_EVENT_QUIT)
            return 0;
        if (e.type == SDL_EVENT_WINDOW_DISPLAY_SCALE_CHANGED && !make_title()) {
            report("rescale");
            return -1;
        }
        if (e.type == SDL_EVENT_KEY_DOWN && !e.key.repeat) {
            action = e.key.key == SDLK_F5 ? 1001 : e.key.key == SDLK_F9 ? 1002 : (int)e.key.key;
            break;
        }
        if (e.type == SDL_EVENT_MOUSE_WHEEL) {
            float delta = e.wheel.direction == SDL_MOUSEWHEEL_FLIPPED ? -e.wheel.y : e.wheel.y;
            if (delta) { action = delta > 0 ? 43 : 45; break; }
        }
        if (e.type == SDL_EVENT_MOUSE_BUTTON_UP || e.type == SDL_EVENT_WINDOW_FOCUS_LOST)
            dragging = false;
        if (e.type == SDL_EVENT_MOUSE_MOTION && dragging) {
            SDL_ConvertEventToRenderCoordinates(renderer,&e);
            drag_x += e.motion.xrel;
            drag_y += e.motion.yrel;
        }
        if (e.type == SDL_EVENT_MOUSE_BUTTON_DOWN) {
            if (e.button.button == SDL_BUTTON_LEFT && (SDL_GetModState() & SDL_KMOD_CTRL)) {
                dragging = true;
                continue;
            }
            shift_click = (SDL_GetModState() & SDL_KMOD_SHIFT) != 0;
            SDL_ConvertEventToRenderCoordinates(renderer, &e);
            pointer_x = e.button.x;
            pointer_y = e.button.y;
            action = e.button.button == SDL_BUTTON_RIGHT ? 2 : 1;
            if (!smoke) {
                int key = button_at(pointer_x,pointer_y);
                if (key) action = action == 1 ? key : -1;
                break;
            }
            if (!MIX_PlayAudio(mixer, clips[clicks % 2])) {
                report("playback");
                return -1;
            }
            ++clicks;
        }
    }
    if (action != 1 && action != 2) {
        SDL_GetMouseState(&pointer_x, &pointer_y);
        SDL_RenderCoordinatesFromWindow(renderer,pointer_x,pointer_y,&pointer_x,&pointer_y);
    }
    if (field_test) {

        ++frame;
        if (frame == -1) action = 0;
        if (frame == 0) {
            if (!strstr(hud_text,"SELECT A THEATRE")) return -1;
            action = button_at(465,568);
        }
        if (frame == 1) { action=1; pointer_x=330; pointer_y=600; }
        if (frame == 2) { action=2; pointer_x=330; pointer_y=576; }
        if (frame == 3) { action=114; pointer_x=340; pointer_y=610; }
        if (frame == 4) { action=1001; }
        if (frame == 5) { action=1002; }
        if (frame == 6) { action=1; pointer_x=330; pointer_y=600; }
        if (frame == 7) { action=1; shift_click=true; pointer_x=430; pointer_y=620; }
        if (frame == 9) { action=112; }
        if (frame == 10) {
            if (!strstr(hud_text, "PLANNING") || !strstr(hud_text, "Squad 2")) return -1;
            action=2; pointer_x=330; pointer_y=576;
        }
        if (frame == 11) { action=112; }
        if (frame == 12) { action=112; }
        if (frame == 13) { action=27; }
        if (frame == 14) {
            printf("HUD %s\n",hud_text);
            if (!strstr(hud_text, "17 pts") || !strstr(hud_text, "Squad 2") || strstr(hud_text, "PLANNING")) return -1;
            action=99;
        }
        if (frame == 15) { action=114; pointer_x=340; pointer_y=610; }
        if (frame == 16) { action=1001; }
        if (frame == 17) { action=1002; }
        if (frame == 18) {
            printf("HUD %s\n",hud_text);
            if (!strstr(hud_text, "14 pts") || !strstr(hud_text, "Loaded") || !gpu_drawn) return -1;
            action=118;
        }
        if (frame == 19) {
            if (gpu_drawn) return -1;
            action=118;
        }
        if (frame == 20) {
            if (!gpu_drawn) return -1;
            action = button_at(55,775);
        }
        if (frame == 21) {
            if (!strstr(hud_text,"Squad roster")) return -1;
            action = 0;
            for (int i=0; i<label_count; ++i) {
                if (labels[i].key == 2000)
                    action = button_at(labels[i].bounds.x+10,labels[i].bounds.y+10);
            }
        }
        if (frame == 22) {
            if (!strstr(hud_text,"Squad 1")) return -1;
            action = button_at(776,775);
        }
        if (frame == 23) {
            if (!strstr(hud_text,"Display and camera")) return -1;
            action = button_at(440,245);
        }
        if (frame == 24) {
            if (!strstr(hud_text,"obstructions    Off")) return -1;
            action = 27;
        }
        if (frame == 25) action = button_at(897,775);
        if (frame == 26) {
            if (!strstr(hud_text,"Field manual")) return -1;
            action = 27;
        }
        if (frame == 27) action = 110;
        if (frame == 28) {
            if (!strstr(hud_text,"Start a new run?")) return -1;
            action = 27;
        }
        if (frame == 29) return gpu_drawn ? 0 : -1;
    }
    if (smoke && SDL_GetTicks()-start >= 1100) {
        printf("renderer=%s clicks=%d\n",SDL_GetRendererName(renderer),clicks);
        return clicks == 2 ? 0 : -1;
    }
    label_count = 0;
    hud_text[0] = 0;
    gpu_drawn = false;
    SDL_SetRenderDrawColor(renderer,31,43,39,255);
    SDL_RenderClear(renderer);
    if (smoke) {
        SDL_FRect rect = {32,24, 28*title->w/title->h,28};
        SDL_RenderTexture(renderer,title,NULL,&rect);
    }
    return 1;
}

void ll_face(float x, float y, float ax, float ay, float bx, float by, float light) {
    SDL_FColor color = {0.78f*light,0.74f*light,0.51f*light,1};
    SDL_Vertex vertices[] = {
        {{x,y}, color}, {{x+ax,y+ay}, color},
        {{x+ax+bx,y+ay+by}, color}, {{x+bx,y+by}, color}
    };
    const int indices[] = {0,1,2,0,2,3};
    SDL_RenderGeometry(renderer,NULL,vertices,4,indices,6);
}

static bool capture_frame(const char *name) {
    SDL_Surface *capture = SDL_RenderReadPixels(renderer,NULL);
    bool ok = capture && SDL_SavePNG(capture,name);
    if (!ok) report("capture");
    SDL_DestroySurface(capture);
    return ok;
}

bool ll_capture_scene(int index) {
    static const char *names[] = {"units.png", "day.png", "dusk.png", "night.png",
        "dawn.png", "fog.png", "rain.png", "lightning.png",
        "gunfire.png", "explosion.png", "smoke.png", "damage.png", "wrecks.png",
        "building-damaged.png", "building-critical.png", "building-ruin.png"};
    return gpu_drawn && index >= 0 && index < (int)SDL_arraysize(names) && capture_frame(names[index]);
}

void ll_present(void) {
    if (field_test && frame == -1) capture_frame("new-run.png");
    if (field_test && frame == 20 && !capture_frame("roster.png")) gpu_drawn = false;
    if (field_test && frame == 22 && !capture_frame("settings.png")) gpu_drawn = false;
    if (field_test && frame == 8) {
        printf("3D scene=%d\n", (int)gpu_drawn);
        if (!capture_frame("deployment.png")) gpu_drawn = false;
    }
    SDL_RenderPresent(renderer);
}

void ll_close(void) {
    for (int i=0; i<2; ++i) if (clips[i]) MIX_DestroyAudio(clips[i]);
    if (mixer) MIX_DestroyMixer(mixer);
    MIX_Quit();
    SDL_DestroyTexture(title);
    clear_labels();
    if (hud_font) TTF_CloseFont(hud_font);
    scene_close();
    SDL_DestroyRenderer(renderer);
    SDL_DestroyWindow(window);
    TTF_Quit();
    SDL_Quit();
}

int ll_action(void) { return action; }
bool ll_shift(void) { return shift_click; }
double ll_x(void) { return pointer_x; }
double ll_y(void) { return pointer_y; }
double ll_ms(void) {
    // The scripted gate steps five fixed simulation ticks per frame without
    // waiting for wall-clock time to pass.
    static double gate_ms;
    if (gate_test) {
        gate_ms += 250.0;
        return gate_ms;
    }
    return 1000.0 * (double)SDL_GetPerformanceCounter() / (double)SDL_GetPerformanceFrequency();
}

Uint64 ll_peak_bytes(void) {
    PROCESS_MEMORY_COUNTERS counters;
    return K32GetProcessMemoryInfo(GetCurrentProcess(), &counters, sizeof counters)
        ? counters.PeakWorkingSetSize : 0;
}

bool ll_gpu_ready(void) { return gpu_ready; }

bool ll_scene(float tilt, const float *data, size_t length, const float *sky, size_t sky_len, Uint64 opaque) {
    if (sky_len != 8) return false;
    gpu_drawn = scene_draw(renderer, camera_x, camera_y, zoom, tilt, data, length, sky, opaque);
    if (!gpu_drawn) report("3D scene");
    return gpu_drawn;
}

void ll_view(float x, float y, float scale) {
    camera_x = x;
    camera_y = y;
    zoom = scale;
}

static double direction(SDL_Scancode positive, SDL_Scancode negative) {
    const bool *keys = SDL_GetKeyboardState(NULL);
    double speed = (SDL_GetModState() & SDL_KMOD_SHIFT) ? 1.8 : 1;
    return speed * (keys[positive] - keys[negative]);
}

double ll_pan_x(void) { return direction(SDL_SCANCODE_RIGHT, SDL_SCANCODE_LEFT); }
double ll_pan_y(void) { return direction(SDL_SCANCODE_DOWN, SDL_SCANCODE_UP); }
double ll_drag_x(void) { return drag_x; }
double ll_drag_y(void) { return drag_y; }

void ll_rect(float x, float y, float w, float h, unsigned rgb) {
    SDL_FRect r = {(x-camera_x)*zoom,(y-camera_y)*zoom,w*zoom,h*zoom};
    if (r.x >= 960 || r.y >= 720 || r.x+r.w <= 0 || r.y+r.h <= 0) return;
    if (r.y+r.h > 720) r.h = 720-r.y;
    SDL_SetRenderDrawColor(renderer,rgb >> 16,(rgb >> 8) & 255,rgb & 255,255);
    SDL_RenderFillRect(renderer,&r);
}

void ll_panel(int x, int y, int w, int h, unsigned rgb) {
    SDL_FRect r = {(float)x,(float)y,(float)w,(float)h};
    SDL_SetRenderDrawColor(renderer,rgb >> 16,(rgb >> 8) & 255,rgb & 255,255);
    SDL_RenderFillRect(renderer,&r);
}

// Retain one glyph texture per layout slot until its text changes.
void ll_label(int x, int y, int w, int h, int key, const unsigned char *bytes, size_t len) {
    if (!len || len >= sizeof labels[0].text || label_count >= SDL_arraysize(labels)) return;
    Label *item = &labels[label_count++];
    item->bounds = (SDL_FRect){(float)x,(float)y,(float)w,(float)h};
    item->key = key;
    SDL_FPoint mouse = {pointer_x,pointer_y};
    bool hot = key > 0 && SDL_PointInRectFloat(&mouse,&item->bounds);
    if (key > 0) {
        ll_panel(x,y,w,h,hot ? 0xe7bc76 : 0x324840);
        ll_panel(x,y+h-2,w,2,hot ? 0xffdf9c : 0x537062);
    }
    if (!item->texture || strlen(item->text)!=len || memcmp(item->text,bytes,len)) {
        SDL_Surface *surface = TTF_RenderText_Blended(hud_font,(const char *)bytes,len,
            (SDL_Color){255,255,255,255});
        if (!surface) return;
        SDL_DestroyTexture(item->texture);
        item->texture = SDL_CreateTextureFromSurface(renderer,surface);
        SDL_DestroySurface(surface);
        if (!item->texture) return;
        memcpy(item->text,bytes,len);
        item->text[len]=0;
    }
    if (field_test) SDL_strlcat(hud_text,item->text,sizeof hud_text);
    SDL_Texture *tex = item->texture;
    if (hot) SDL_SetTextureColorMod(tex,20,34,31);
    else if (key < 0) SDL_SetTextureColorMod(tex,241,198,124);
    else SDL_SetTextureColorMod(tex,235,240,221);
    float scale = SDL_min((float)(w-10)/tex->w,(float)(key>0 ? h-9 : h)/tex->h);
    SDL_FRect r = {x+(w-scale*tex->w)/2,y+(h-scale*tex->h)/2,scale*tex->w,scale*tex->h};
    SDL_RenderTexture(renderer,tex,NULL,&r);
}

size_t ll_load_sector(int number, unsigned char *dest, size_t capacity) {
    char path[1024];
    SDL_snprintf(path,sizeof path,"%s%s",SDL_GetBasePath(),number == 2 ? "second-sector.json" : "first-sector.json");
    size_t size = 0;
    void *data = SDL_LoadFile(path, &size);
    if (!data) return 0;
    if (size <= capacity) memcpy(dest,data,size);
    SDL_free(data);
    return size <= capacity ? size : 0;
}

static int ll_wide_path(const unsigned char *path, size_t len, wchar_t *out, int capacity) {
    if (!path || !len || len >= (size_t)capacity) return 0;
    int count = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS,
                                   (const char *)path, (int)len, out, capacity - 1);
    if (count <= 0) return 0;
    out[count] = 0;
    return 1;
}

// Replace a save in one move on its own volume. Copy the previous file first
// so a failed write, interruption or corrupt replacement leaves a fallback.
int ll_commit_file(const unsigned char *from, size_t from_len,
                   const unsigned char *to, size_t to_len) {
    wchar_t source[1024], destination[1024], backup[1024];
    if (!ll_wide_path(from,from_len,source,1024) ||
        !ll_wide_path(to,to_len,destination,1024)) return 0;
    if (wcslen(destination) > 1014) return 0;
    wcscpy(backup,destination);
    wcscat(backup,L".bak");
    if (GetFileAttributesW(destination) != INVALID_FILE_ATTRIBUTES)
        CopyFileW(destination,backup,FALSE);
    return MoveFileExW(source,destination,
        MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) ? 1 : 0;
}

int ll_remove_file(const unsigned char *path, size_t len) {
    wchar_t wide[1024];
    if (!ll_wide_path(path,len,wide,1024)) return 0;
    return DeleteFileW(wide) ? 1 : 0;
}




