#include <SDL3/SDL.h>
#include <SDL3_ttf/SDL_ttf.h>
#include <SDL3_mixer/SDL_mixer.h>
#include <stdio.h>
#include <string.h>
#include <windows.h>
#include <psapi.h>

bool sound_init(MIX_Mixer *mixer);
void sound_close(void);
bool sound_check(void);
bool scene_open(SDL_Renderer *);
bool scene_draw(SDL_Renderer *, float, float, float, const float *, size_t, const float *, size_t, size_t);
bool scene_quality(float, bool);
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
// The GPU, mouse picking and overhead renderer share a 1120 x 720 play area.
enum { FIELD_X = 140, FIELD_Y = 126, FIELD_W = 1120, FIELD_H = 720 };
static bool dragging, selecting;
static float start_x, start_y;
static TTF_Font *body_font, *display_font;
static int modal_start, focus_start;
// Panel backgrounds consume pointer clicks but aren't keyboard actions.
enum { PANEL_BACKGROUND = 1599 };
static bool modal;
static bool shift_click;
static bool field_test, italy_test;
static bool gate_test, resume_test;
static int focus = -1;
static int focus_key;
static bool touching;
static SDL_FingerID finger;
static Uint64 down_ns;
static int touch_key;
void announce(SDL_Window *, const char *);
static TTF_Font *hud_font;
typedef struct {
    SDL_FRect bounds;
    int key;
    char text[1024];
    int font_size, wrap;
    bool hit;
    SDL_Texture *texture;
} Label;
static Label labels[256];
static int label_count;
static void clear_labels(void) {
    for (int i=0; i<SDL_arraysize(labels); ++i) SDL_DestroyTexture(labels[i].texture);
    memset(labels,0,sizeof labels);
    label_count = 0;
}

static int button_at(float x, float y) {
    SDL_FPoint point = {x,y};
    for (int i=label_count-1; i>=modal_start; --i)
        if (labels[i].key > 0 && SDL_PointInRectFloat(&point,&labels[i].bounds)) return labels[i].key;
    return 0;
}
// Roster actions use the underlying unit index even when cards are grouped.
static int soldier_menu(int key) {
    if (key >= 2000 && key < 2028) return key + 300;
    return key >= 2300 && key < 2328 ? key : -1;
}

static void read_labels(int first, int end, const SDL_FRect *within) {
    char message[8192] = "";
    for (int i=first; i<end; ++i) {
        const Label *l = &labels[i];
        if (l->hit || !l->text[0]) continue;
        SDL_FPoint origin = { l->bounds.x, l->bounds.y };
        if (within && !SDL_PointInRectFloat(&origin,within)) continue;
        if (*message) SDL_strlcat(message,". ",sizeof message);
        SDL_strlcat(message,l->text,sizeof message);
    }
    announce(window,message);
}

// Walk only controls on the active layer. Custom cards consist of a hit
// rectangle and the preceding text fragments drawn inside that rectangle.
static void cycle_focus(bool reverse) {
    int n = label_count-focus_start;
    int i = focus < focus_start ? (reverse ? label_count : focus_start-1) : focus;
    for (int j=0; j<n; ++j) {
        i = focus_start + (i-focus_start+n+(reverse ? -1 : 1))%n;
        Label *l = &labels[i];
        if (l->key <= 0 || l->key == PANEL_BACKGROUND) continue;
        focus = i;
        focus_key = l->key;
        if (l->key >= 2300 && l->key < 2328) announce(window,"Soldier options");
        else if (l->hit) read_labels(focus_start,i,&l->bounds);
        else announce(window,l->text);
        return;
    }
}

static int touch_input(const SDL_TouchFingerEvent *event) {
    int w,h;
    float x,y;
    if (!SDL_GetWindowSize(window,&w,&h) ||
        !SDL_RenderCoordinatesFromWindow(renderer,event->x*w,event->y*h,&x,&y)) return 0;
    if (event->type == SDL_EVENT_FINGER_DOWN) {
        if (touching) return 0;
        touch_key = button_at(x,y);
        if (!touch_key && (modal || x<FIELD_X || x>=FIELD_X+FIELD_W || y<FIELD_Y || y>=FIELD_Y+FIELD_H)) return 0;
        focus = -1;
        touching = true;
        finger = event->fingerID;
        down_ns = event->timestamp;
        start_x = x;
        start_y = y;
        selecting = !touch_key;
    }
    if (!touching || finger != event->fingerID) return 0;
    pointer_x = x;
    pointer_y = y;
    if (event->type == SDL_EVENT_FINGER_MOTION || event->type == SDL_EVENT_FINGER_DOWN) return 0;
    touching = selecting = false;
    if (event->type == SDL_EVENT_FINGER_CANCELED) return 0;
    if (touch_key) {
        if (button_at(x,y) != touch_key) return 0;
        if (event->timestamp >= down_ns + 450000000ULL && soldier_menu(touch_key) > 0)
            return soldier_menu(touch_key);
        return touch_key;
    }
    if (modal) return 0;
    if (SDL_fabsf(x-start_x)>12 || SDL_fabsf(y-start_y)>12) return 1803;
    return event->timestamp >= down_ns + 450000000ULL ? 2 : 1;
}

// Exercise real normalized finger coordinates including the letterbox bars.
static int test_touch(float x, float y, float dx, Uint64 duration) {
    int w,h;
    float wx,wy;
    SDL_GetWindowSize(window,&w,&h);
    SDL_RenderCoordinatesToWindow(renderer,x,y,&wx,&wy);
    SDL_TouchFingerEvent event = { .type=SDL_EVENT_FINGER_DOWN, .fingerID=1, .x=wx/w, .y=wy/h };
    touch_input(&event);
    event.type=SDL_EVENT_FINGER_UP;
    event.timestamp=duration;
    SDL_RenderCoordinatesToWindow(renderer,x+dx,y,&wx,&wy);
    event.x=wx/w;
    return touch_input(&event);
}

static int frame;
// Capture the reference countdown after three seconds of live preparation.
enum { ITALY_PREP_FRAMES = 3 * 30 / 5 };
static int prep_frames;
static char hud_text[8192];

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
    if (body_font) TTF_CloseFont(body_font);
    if (display_font) TTF_CloseFont(display_font);
    SDL_snprintf(path, sizeof path, "%s/Fonts/segoeui.ttf", dir);
    body_font = TTF_OpenFont(path, 26);
    SDL_snprintf(path, sizeof path, "%s/Fonts/bahnschrift.ttf", dir);
    display_font = TTF_OpenFont(path, 32);
    hud_font = font;
    if (!body_font) return false;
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
    italy_test = field_test && GetEnvironmentVariableA("LASTLINE_ITALY_TEST", NULL, 0) != 0;
    if (field_test) frame = italy_test ? -4 : -3;
    gate_test = GetEnvironmentVariableA("LASTLINE_GATE_TEST", NULL, 0) != 0;
    smoke = GetEnvironmentVariableA("LASTLINE_SMOKE", NULL, 0) != 0;
    resume_test = field_test && SDL_getenv("LASTLINE_RESUME_TEST");
    SDL_SetHint(SDL_HINT_TOUCH_MOUSE_EVENTS,"0");
    if (!SDL_Init(SDL_INIT_VIDEO) || !TTF_Init()) return report("initialize");
    bool audio = SDL_InitSubSystem(SDL_INIT_AUDIO) && MIX_Init();
    const char *size = field_test ? SDL_getenv("LASTLINE_TEST_SIZE") : NULL;
    int w = 1600, h = 900;
    if (size && (!SDL_strcmp(size,"800x600") || !SDL_strcmp(size,"1920x810")))
        SDL_sscanf(size,"%dx%d",&w,&h);
    window = SDL_CreateWindow("Last Line", w, h, SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY);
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
    SDL_SetRenderLogicalPresentation(renderer,1600,900,SDL_LOGICAL_PRESENTATION_LETTERBOX);
    if (!make_title()) return report("font");
    if (audio) mixer = MIX_CreateMixerDevice(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, NULL);
    if (!mixer && smoke) return report("mixer");
    if (mixer && !sound_init(mixer)) {
        report("sound");
        if (smoke) return 0;
    }
    const char *names[] = {"medic-call.wav", "battlecries.ogg"};
    for (int i=0; smoke && i<2; ++i) {
        char path[1024];
        SDL_snprintf(path,sizeof path,"%s%s", SDL_GetBasePath(), names[i]);
        clips[i] = MIX_LoadAudio(mixer, path, true);
        if (!clips[i]) return report(names[i]);
    }
    start = SDL_GetTicks();
    if (smoke) {
        if (!sound_check()) return report("radio and result playback");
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
        if (e.type >= SDL_EVENT_FINGER_DOWN && e.type <= SDL_EVENT_FINGER_CANCELED) {
            action = touch_input(&e.tfinger);
            if (action) break;
            continue;
        }
        if (e.type == SDL_EVENT_KEY_DOWN && !e.key.repeat) {
            if (e.key.key == SDLK_F6) { cycle_focus((e.key.mod & SDL_KMOD_SHIFT) != 0); break; }
            if (e.key.key == SDLK_F7) { read_labels(focus_start,label_count,NULL); break; }
            if (focus >= modal_start && (e.key.key == SDLK_APPLICATION || e.key.key == SDLK_MENU ||
                (e.key.key == SDLK_F10 && (e.key.mod & SDL_KMOD_SHIFT)))) {
                action = soldier_menu(focus_key);
                break;
            }
            if (focus >= modal_start && e.key.key == SDLK_RETURN) {
                shift_click = (e.key.mod & SDL_KMOD_SHIFT) != 0;
                action = focus_key;
                focus = -1;
                break;
            }
            focus = -1;
            action = e.key.key == SDLK_F5 ? 1001 : e.key.key == SDLK_F9 ? 1002 : (int)e.key.key;
            break;
        }
        if (e.type == SDL_EVENT_MOUSE_WHEEL) {
            float delta = e.wheel.direction == SDL_MOUSEWHEEL_FLIPPED ? -e.wheel.y : e.wheel.y;
            if (delta) {
                SDL_ConvertEventToRenderCoordinates(renderer,&e);
                bool scroll = modal || e.wheel.mouse_x >= 1344;
                action = scroll ? (delta > 0 ? 1800 : 1801) : (delta > 0 ? 43 : 45);
                break;
            }
        }
        if (e.type == SDL_EVENT_WINDOW_FOCUS_LOST) {
            touching = dragging = selecting = false;
            focus = -1;
            if (!field_test && !gate_test && !smoke) { action=1802; break; }
        }
        if (e.type == SDL_EVENT_MOUSE_BUTTON_UP) {
            dragging = false;
            if (selecting && e.button.button == SDL_BUTTON_LEFT) {
                selecting = false;
                SDL_ConvertEventToRenderCoordinates(renderer,&e);
                pointer_x=e.button.x;
                pointer_y=e.button.y;
                shift_click = (SDL_GetModState() & SDL_KMOD_SHIFT) != 0;
                action = SDL_fabsf(start_x-pointer_x)>5 || SDL_fabsf(start_y-pointer_y)>5 ? 1803 : 1;
                break;
            }
        }
        if (e.type == SDL_EVENT_MOUSE_MOTION && dragging) {
            SDL_ConvertEventToRenderCoordinates(renderer,&e);
            drag_x += e.motion.xrel;
            drag_y += e.motion.yrel;
        }
        if (e.type == SDL_EVENT_MOUSE_BUTTON_DOWN) {
            focus = -1;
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
                if (key) action = action == 1 ? key : soldier_menu(key);
                else if (!modal && action == 1 && pointer_x>=FIELD_X && pointer_x<FIELD_X+FIELD_W &&
                         pointer_y>=FIELD_Y && pointer_y<FIELD_Y+FIELD_H) {
                    start_x=pointer_x; start_y=pointer_y;
                    selecting=true; action=0;
                }
                break;
            }
            if (!MIX_PlayAudio(mixer, clips[clicks % 2])) {
                report("playback");
                return -1;
            }
            ++clicks;
        }
    }
    if (!touching && action != 1 && action != 2 && action != 1803) {
        SDL_GetMouseState(&pointer_x, &pointer_y);
        SDL_RenderCoordinatesFromWindow(renderer,pointer_x,pointer_y,&pointer_x,&pointer_y);
    }
    if (resume_test) {
        if (++frame == -1)
            return gpu_drawn && strstr(hud_text,"Run resumed") && strstr(hud_text,"14 pts") ? 0 : -1;
    } else if (italy_test && frame == 0 && prep_frames < ITALY_PREP_FRAMES) {
        ++prep_frames;
        action = 0;
    } else if (field_test) {
        ++frame;
        if (frame == -3) action = 0;
        if (frame == -2) action = italy_test ? test_touch(580,385,0,100000000) : 0;
        if (frame == -1) {
            if (!strstr(hud_text,"Choose your campaign")) return -1;
            cycle_focus(true);
            if (focus < modal_start || focus_key != button_at(1010,825) || focus_key != 13) return -1;
            action = focus_key;
            focus = -1;
        }
        if (frame == 0) {
            if (!strstr(hud_text,"Field briefing")) return -1;
            if (italy_test && (!strstr(hud_text,"Umbria") || !strstr(hud_text,"Beyond Rome") ||
                !strstr(hud_text,"Walter Brown") || !strstr(hud_text,"river"))) return -1;
            action = 13;
        }
        if (italy_test && frame >= 1) {
            if (!gpu_drawn || !strstr(hud_text,"Italy")) return -1;
            if (frame == 1) {
                if (!strstr(hud_text,"Prep 27s")) return -1;
                if (test_touch(550,350,0,100000000) != 1 || test_touch(550,350,0,500000000) != 2 ||
                    test_touch(550,350,90,200000000) != 1803 || test_touch(2,300,0,500000000)) return -1;
                action=test_touch(1450,125,0,100000000);
            }
            if (frame == 2) {
                if (!strstr(hud_text,"REINFORCEMENTS") || button_at(1370,190)!=2100 || button_at(1510,780)!=2117) return -1;
                action=button_at(1550,125);
            }
            if (frame == 3) {
                if (!strstr(hud_text,"FIELD SUPPORT") || button_at(1370,190)!=2200 || button_at(1370,650)!=2212) return -1;
                action=button_at(1380,125);
            }
            if (frame == 4) action=32;
            if (frame == 5) action=1451;
            if (frame == 6) {
                if (!strstr(hud_text,"Wet mud")) return -1;
                action=1452;
            }
            if (frame == 7) {
                if (!strstr(hud_text,"Historical campaign")) return -1;
                action=1453;
            }
            if (frame == 8) {
                if (!strstr(hud_text,"Return to briefing") || button_at(1380,125) || button_at(65,865)) return -1;
                action = 112;
            }
            if (frame == 9) {
                if (!strstr(hud_text,"Return to briefing") || strstr(hud_text,"PLANNING")) return -1;
                action = test_touch(1420,45,0,100000000);
            }
            if (frame == 10) return strstr(hud_text,"Field briefing") ? 0 : -1;
        } else {
        if (frame == 1) { action=1; pointer_x=404; pointer_y=588; }
        if (frame == 2) { action=2; pointer_x=410; pointer_y=576; }
        if (frame == 3) { action=114; pointer_x=420; pointer_y=610; }
        if (frame == 4) { action=1001; }
        if (frame == 5) { action=1002; }
        if (frame == 6) { action=1; pointer_x=404; pointer_y=588; }
        if (frame == 7) { action=1; shift_click=true; pointer_x=510; pointer_y=620; }
        if (frame == 9) { action=112; }
        if (frame == 10) {
            if (!strstr(hud_text, "PLANNING") || !strstr(hud_text, "Squad 2")) return -1;
            action=2; pointer_x=410; pointer_y=576;
        }
        if (frame == 11) { action=112; }
        if (frame == 12) { action=112; }
        if (frame == 13) { action=27; }
        if (frame == 14) {
            printf("HUD %s\n",hud_text);
            if (!strstr(hud_text, "17 pts") || !strstr(hud_text, "Squad 2") || strstr(hud_text, "PLANNING")) return -1;
            action=99;
        }
        if (frame == 15) { action=114; pointer_x=420; pointer_y=610; }
        if (frame == 16) { action=1001; }
        if (frame == 17) { action=1002; }
        if (frame == 18) {
            printf("HUD %s\n",hud_text);
            if (!strstr(hud_text, "14 pts") || !strstr(hud_text, "Loaded") || !gpu_drawn) return -1;
            action=118;
        }
        if (frame == 19) {
            if (!gpu_drawn) return -1;
            action=109;
        }
        if (frame == 20) {
            if (!gpu_drawn) return -1;
            action = button_at(1380,125);
        }
        if (frame == 21) {
            if (!strstr(hud_text,"SQUAD")) return -1;
            action = 0;
            for (int i=0; i<label_count; ++i) {
                if (labels[i].key == 2000)
                    action = button_at(labels[i].bounds.x+10,labels[i].bounds.y+10);
            }
        }
        if (frame == 22) {
            if (!strstr(hud_text,"Squad 1")) return -1;
            action = button_at(1480,30);
        }
        if (frame == 23) {
            if (!strstr(hud_text,"Settings") || !strstr(hud_text,"Master volume") ||
                !strstr(hud_text,"Effects volume") || !strstr(hud_text,"Preview American voice")) return -1;
            action = button_at(916,206);
        }
        if (frame == 24) {
            if (!strstr(hud_text,"Reduced motion") || !strstr(hud_text,"Fade obstructions    On")) return -1;
            action = button_at(700,406);
        }
        if (frame == 25) {
            if (!strstr(hud_text,"Fade obstructions    Off")) return -1;
            action = 27;
        }
        if (frame == 26) action = button_at(1405,30);
        if (frame == 27) {
            if (!strstr(hud_text,"Field manual")) return -1;
            action = 27;
        }
        if (frame == 28) action = 110;
        if (frame == 29) {
            if (!strstr(hud_text,"Start a new run?")) return -1;
            action = 27;
        }
        if (frame == 30) action = button_at(1280,865);
        if (frame >= 31 && frame <= 36) action = button_at(1310,660);
        if (frame == 37) action = button_at(1310,698);
        if (frame == 38) {
            if (!gpu_drawn || !strstr(hud_text,"Tilt 46") || !strstr(hud_text,"Rotate 15")) return -1;
            action = button_at(1220,810);
        }
        if (frame == 39) {
            if (!gpu_drawn || !strstr(hud_text,"Tilt 16") || !strstr(hud_text,"Rotate 0")) return -1;
            action = soldier_menu(button_at(1390,200));
        }
        if (frame == 40) {
            if (!strstr(hud_text,"Call medic") || !strstr(hud_text,"Grenade supplies")) return -1;
            action = 27;
        }
        if (frame == 41) {
            if (strstr(hud_text,"Withdraw soldier")) return -1;
            action = test_touch(1390,200,0,500000000);
        }
        if (frame == 42) {
            if (!gpu_drawn || !strstr(hud_text,"Withdraw soldier")) return -1;
            action = button_at(1140,615);
        }
        if (frame == 43) {
            if (!strstr(hud_text,"WEAPON DELIVERY")) return -1;
            action = 27;
        }
        if (frame == 44) action = button_at(1390,200);
        if (frame == 45) action = button_at(1390,200);
        if (frame == 46) {
            if (!gpu_drawn || !strstr(hud_text,"Call medic") || button_at(1080,255)!=PANEL_BACKGROUND) return -1;
            cycle_focus(false);
            if (focus_key != 1560) return -1;
            action = 27;
        }
        if (frame == 47) action=button_at(1300,30);
        if (frame == 48) {
            if (button_at(1095,150)!=PANEL_BACKGROUND || button_at(1150,150)!=1001) return -1;
            action=27;
        }
        if (frame == 49) action=112;
        if (frame == 50) action=button_at(1450,125);
        if (frame == 51) {
            if (!strstr(hud_text,"Finish planning") || button_at(1370,190)) return -1;
            action=27;
        }
        if (frame == 52) {
            if (!gpu_drawn || button_at(1370,190)!=2100) return -1;
            action = button_at(1480,30);
        }
        if (frame == 53) {
            if (!strstr(hud_text,"Settings") || !strstr(hud_text,"Master volume")) return -1;
            if (button_at(802,354)!=1610) return -1;
            action = button_at(802,354);
        }
        if (frame == 54) {
            if (!strstr(hud_text,"Effects volume") || !strstr(hud_text,"95%")) return -1;
            if (button_at(650,544)!=1606) return -1;
            action = button_at(650,544);
        }
        if (frame == 55) {
            if (!strstr(hud_text,"Played the bundled American radio voice.")) return -1;
            if (button_at(682,206)!=1601) return -1;
            action = button_at(682,206);
        }
        if (frame == 56) {
            if (!strstr(hud_text,"Quality preset    Auto") || !strstr(hud_text,"Render resolution") ||
                !strstr(hud_text,"100%")) return -1;
            action = button_at(700,262);
        }
        if (frame == 57) {
            if (!strstr(hud_text,"Quality preset    Low") || !strstr(hud_text,"Shadows    Off") ||
                !strstr(hud_text,"Render resolution") || !strstr(hud_text,"60%")) return -1;
            if (button_at(1040,452)!=1635) return -1;
            action = button_at(1040,452);
        }
        if (frame == 58) {
            if (!gpu_drawn || !strstr(hud_text,"Render resolution") || !strstr(hud_text,"70%")) return -1;
            action = button_at(799,206);
        }
        if (frame == 59) {
            if (!strstr(hud_text,"Zoom sensitivity") || !strstr(hud_text,"Pan speed") ||
                !strstr(hud_text,"100%")) return -1;
            action = button_at(1040,310);
        }
        if (frame == 60) {
            if (!strstr(hud_text,"Pan speed") || !strstr(hud_text,"125%")) return -1;
            action = button_at(916,206);
        }
        if (frame == 61) {
            if (!strstr(hud_text,"Friendly color    #7fa8d8")) return -1;
            action = button_at(700,454);
        }
        if (frame == 62) {
            if (!strstr(hud_text,"Friendly color    #63c7b2")) return -1;
            action = button_at(1033,206);
        }
        if (frame == 63) {
            if (!strstr(hud_text,"Pause / resume    Space") || !strstr(hud_text,"Cycle panels    Tab")) return -1;
            action = button_at(700,262);
        }
        if (frame == 64) {
            if (!strstr(hud_text,"Pause / resume    Press a key...")) return -1;
            action = 80;
        }
        if (frame == 65) {
            if (!strstr(hud_text,"Pause / resume    P") || !strstr(hud_text,"Shortcut saved.")) return -1;
            action = button_at(700,310);
        }
        if (frame == 66) {
            if (!strstr(hud_text,"Cycle panels    Press a key...")) return -1;
            action = 99;
        }
        if (frame == 67) {
            if (!strstr(hud_text,"C calls the next wave. Choose another key.") ||
                !strstr(hud_text,"Cycle panels    Press a key...")) return -1;
            action = 27;
        }
        if (frame == 68) {
            if (!strstr(hud_text,"Shortcut change cancelled") ||
                !strstr(hud_text,"Cycle panels    Tab")) return -1;
            action = 1655;
        }
        if (frame == 69) {
            if (!strstr(hud_text,"Settings reset to defaults.") ||
                !strstr(hud_text,"Pause / resume    Space")) return -1;
            action = 27;
        }
        if (frame == 70) {
            if (!gpu_drawn || strstr(hud_text,"Reset defaults") || button_at(1370,190)!=2100) return -1;
            action = 2000;
        }
        if (frame == 71) {
            if (!gpu_drawn || strstr(hud_text,"No unit selected") || button_at(1106,867)!=1513) return -1;
            action = button_at(1106,867);
        }
        if (frame == 72) {
            if (!gpu_drawn || !strstr(hud_text,"Exit POV") || !strstr(hud_text,"POV ·") ||
                !strstr(hud_text,"V or Esc returns")) return -1;
            action = 27;
        }
        if (frame == 73) {
            if (!gpu_drawn || strstr(hud_text,"Exit POV") || button_at(1370,190)!=2100) return -1;
            action = 2; pointer_x = 350; pointer_y = 185;
        }
        if (frame == 74) {
            if (!strstr(hud_text,"Moving to Floor")) return -1;
            action = 1500;
        }
        if (frame == 75) {
            if (!strstr(hud_text,"Position") || button_at(1450,700)!=2400) return -1;
            action = button_at(1450,700);
        }
        if (frame == 76) {
            if (!strstr(hud_text,"FIGHTING POSITION") || button_at(850,480)!=1900) return -1;
            action = button_at(850,480);
        }
        if (frame == 77) {
            if (!gpu_drawn || strstr(hud_text,"FIGHTING POSITION") || !strstr(hud_text,"Moving to Floor")) return -1;
            action = 27;
        }
        if (frame == 78) return 0;
        }
    }
    if (field_test && (action==1 || action==2 || action==114)) {
        pointer_x+=FIELD_X; pointer_y+=FIELD_Y;
    }
    modal_start=focus_start=0;
    modal=false;
    if (smoke && SDL_GetTicks()-start >= 1100) {
        printf("renderer=%s clicks=%d\n",SDL_GetRendererName(renderer),clicks);
        return clicks == 2 ? 0 : -1;
    }
    label_count = 0;
    hud_text[0] = 0;
    gpu_drawn = false;
    SDL_SetRenderDrawColor(renderer,38,42,34,255);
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
    // SDL clips readback to the logical viewport. Include the physical
    // letterbox bars so resize checks see the entire client area.
    if (!SDL_SetRenderLogicalPresentation(renderer,0,0,SDL_LOGICAL_PRESENTATION_DISABLED)) return false;
    SDL_Surface *capture = SDL_RenderReadPixels(renderer,NULL);
    SDL_SetRenderLogicalPresentation(renderer,1600,900,SDL_LOGICAL_PRESENTATION_LETTERBOX);
    bool ok = capture && SDL_SavePNG(capture,name);
    if (!ok) report("capture");
    SDL_DestroySurface(capture);
    return ok;
}

bool ll_capture_scene(int index) {
    static const char *names[] = {"units.png", "day.png", "dusk.png", "night.png",
        "dawn.png", "fog.png", "rain.png", "lightning.png",
        "gunfire.png", "explosion.png", "smoke.png", "damage.png", "wrecks.png",
        "building-damaged.png", "building-critical.png", "building-ruin.png", "headlights.png", "snow.png",
        "field-works.png"};
    return gpu_drawn && index >= 0 && index < (int)SDL_arraysize(names) && capture_frame(names[index]);
}

bool ll_capture_named(const unsigned char *path, size_t len) {
    char name[1024];
    if (len == 0 || len >= sizeof name) return false;
    memcpy(name, path, len);
    name[len] = 0;
    return gpu_drawn && capture_frame(name);
}

void ll_present(void) {
    if (focus < focus_start || focus >= label_count || labels[focus].key != focus_key) focus = -1;
    if (focus >= 0) {
        SDL_FRect box = labels[focus].bounds;
        SDL_FRect halo = {box.x-3,box.y-3,box.w+6,box.h+6};
        SDL_SetRenderDrawColor(renderer,12,17,12,255);
        SDL_RenderRect(renderer,&halo);
        SDL_FRect outer = {box.x-2,box.y-2,box.w+4,box.h+4};
        SDL_SetRenderDrawColor(renderer,255,231,179,255);
        SDL_RenderRect(renderer,&outer);
        SDL_FRect inner = {box.x-1,box.y-1,box.w+2,box.h+2};
        SDL_RenderRect(renderer,&inner);
    }
    if (selecting) {
        SDL_FRect sel = {SDL_min(start_x,pointer_x),SDL_min(start_y,pointer_y),
                         SDL_fabsf(start_x-pointer_x),SDL_fabsf(start_y-pointer_y)};
        SDL_SetRenderDrawColor(renderer,239,188,98,255);
        SDL_RenderRect(renderer,&sel);
    }
    if (field_test && frame == -2) capture_frame(italy_test ? "italy-chooser.png" : "new-run.png");
    if (field_test && frame == -1) capture_frame(italy_test ? "italy-briefing.png" : "briefing.png");
    if (italy_test && frame == 0 && prep_frames == ITALY_PREP_FRAMES) capture_frame("italy-deployment.png");
    if (italy_test && frame == 1) capture_frame("army.png");
    if (italy_test && frame == 2) capture_frame("support.png");
    if (italy_test && frame == 7) capture_frame("scout.png");
    if (field_test && !italy_test && frame == 26) capture_frame("manual.png");
    if (field_test && !italy_test && frame == 47) capture_frame("commands.png");
    if (italy_test && frame == 6) capture_frame("italy-sources.png");
    if (field_test && frame == 39 && !capture_frame("soldier-options.png")) gpu_drawn = false;
    if (field_test && frame == 37 && !capture_frame("orbit.png")) gpu_drawn = false;
    if (field_test && frame == 20 && !capture_frame("roster.png")) gpu_drawn = false;
    if (field_test && frame == 22 && !capture_frame("settings.png")) gpu_drawn = false;
    if (field_test && !italy_test && frame == 23 && !capture_frame("settings-accessibility.png")) gpu_drawn = false;
    if (field_test && !italy_test && frame == 57 && !capture_frame("settings-graphics.png")) gpu_drawn = false;
    if (field_test && !italy_test && frame == 64 && !capture_frame("settings-controls.png")) gpu_drawn = false;
    if (field_test && !italy_test && frame == 71 && !capture_frame("pov.png")) gpu_drawn = false;
    if (field_test && frame == 8) {
        printf("3D scene=%d\n", (int)gpu_drawn);
        if (!capture_frame("deployment.png")) gpu_drawn = false;
    }
    SDL_RenderPresent(renderer);
}

void ll_close(void) {
    for (int i=0; i<2; ++i) if (clips[i]) MIX_DestroyAudio(clips[i]);
    sound_close();
    if (mixer) MIX_DestroyMixer(mixer);
    MIX_Quit();
    SDL_DestroyTexture(title);
    clear_labels();
    if (hud_font) TTF_CloseFont(hud_font);
    if (body_font) TTF_CloseFont(body_font);
    if (display_font) TTF_CloseFont(display_font);
    scene_close();
    SDL_DestroyRenderer(renderer);
    SDL_DestroyWindow(window);
    TTF_Quit();
    SDL_Quit();
}

Uint32 ll_campaign_seed(void) {
    const char *pinned = SDL_getenv("LASTLINE_SEED");
    if (pinned && *pinned) {
        char *end;
        Uint64 seed = SDL_strtoull(pinned,&end,10);
        if (!*end && seed && seed <= SDL_MAX_UINT32) return (Uint32)seed;
    }
    if (field_test) return 11;
    Uint32 seed = SDL_rand_bits();
    return seed ? seed : 1;
}

int ll_action(void) { return action; }
bool ll_shift(void) { return shift_click; }
double ll_box_x(void) { return start_x-FIELD_X; }
double ll_box_y(void) { return start_y-FIELD_Y; }
double ll_x(void) { return pointer_x-FIELD_X; }
double ll_y(void) { return pointer_y-FIELD_Y; }
double ll_ms(void) {
    // Both scripts use the controller's five-tick cap per frame.
    static double scripted_ms;
    if (gate_test || italy_test) {
        scripted_ms += 250.0;
        return scripted_ms;
    }
    return 1000.0 * (double)SDL_GetPerformanceCounter() / (double)SDL_GetPerformanceFrequency();
}

Uint64 ll_peak_bytes(void) {
    PROCESS_MEMORY_COUNTERS counters;
    return K32GetProcessMemoryInfo(GetCurrentProcess(), &counters, sizeof counters)
        ? counters.PeakWorkingSetSize : 0;
}

bool ll_gpu_ready(void) { return gpu_ready; }

bool ll_quality(float scale, bool shadows) {
    if (!gpu_ready) return false;
    return scene_quality(scale, shadows);
}

bool ll_scene(const float *data, size_t length, const float *sky, size_t sky_len, Uint64 opaque) {
    if (sky_len != 12 && sky_len != 16) return false;
    gpu_drawn = scene_draw(renderer, camera_x, camera_y, zoom, data, length, sky, sky_len, opaque);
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
    if (r.x >= FIELD_W || r.y >= FIELD_H || r.x+r.w <= 0 || r.y+r.h <= 0) return;
    if (r.x<0) { r.w+=r.x; r.x=0; }
    if (r.y<0) { r.h+=r.y; r.y=0; }
    r.w=SDL_min(r.w,FIELD_W-r.x); r.h=SDL_min(r.h,FIELD_H-r.y);
    r.x+=FIELD_X; r.y+=FIELD_Y;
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
    item->hit = false;
    SDL_FPoint mouse = {pointer_x,pointer_y};
    bool hot = key > 0 && SDL_PointInRectFloat(&mouse,&item->bounds);
    if (key > 0) {
        ll_panel(x,y,w,h,hot ? 0xefbc62 : 0x3f4c3b);
        ll_panel(x+1,y+1,w-2,h-2,hot ? 0x2f3928 : 0x1e261f);
        ll_panel(x+1,y+1,w-2,1,hot ? 0x45543a : 0x2a3427);
        if (hot && w > 44) ll_panel(x+1,y+1,2,h-2,0xefbc62);
    }
    if (!item->texture || item->font_size || strlen(item->text)!=len || memcmp(item->text,bytes,len)) {
        item->font_size = 0;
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
    if (hot) SDL_SetTextureColorMod(tex,255,246,221);
    else if (key == -2) SDL_SetTextureColorMod(tex,18,25,18);
    else if (key < 0) SDL_SetTextureColorMod(tex,241,198,124);
    else SDL_SetTextureColorMod(tex,238,240,224);
    float cap = key > 0 || key == -2 ? SDL_min(17,h-7) : h;
    float scale = SDL_min((float)(w-10)/tex->w,cap/tex->h);
    SDL_FRect r = {x+(w-scale*tex->w)/2,y+(h-scale*tex->h)/2,scale*tex->w,scale*tex->h};
    SDL_RenderTexture(renderer,tex,NULL,&r);
}

void ll_shade(void) {
    modal=true;
    modal_start=focus_start=label_count;
    selecting=false;
    SDL_SetRenderDrawBlendMode(renderer,SDL_BLENDMODE_BLEND);
    SDL_SetRenderDrawColor(renderer,0,0,0,182);
    SDL_RenderFillRect(renderer,NULL);
    SDL_SetRenderDrawBlendMode(renderer,SDL_BLENDMODE_NONE);
}

void ll_hit(int x,int y,int w,int h,int key) {
    if (label_count >= SDL_arraysize(labels)) return;
    if (key == PANEL_BACKGROUND) focus_start=label_count;
    Label *item=&labels[label_count++];
    item->bounds=(SDL_FRect){(float)x,(float)y,(float)w,(float)h};
    item->key=key;
    item->hit=true;
    SDL_FPoint mouse = {pointer_x,pointer_y};
    if (key > 0 && key != PANEL_BACKGROUND && SDL_PointInRectFloat(&mouse,&item->bounds)) {
        SDL_SetRenderDrawColor(renderer,255,231,179,255);
        SDL_RenderRect(renderer,&item->bounds);
    }
}

// Negative sizes select the display face. Wrap at the measured logical width.
static int render_text(int x,int y,int w,int size,unsigned rgb,const unsigned char *bytes,size_t len,bool single) {
    int wrap = single ? 0 : w;
    if (!len || len >= sizeof labels[0].text || label_count>=SDL_arraysize(labels)) return 0;
    Label *item=&labels[label_count++];
    item->key=0;
    item->hit=false;
    TTF_Font *font=size<0 ? (display_font ? display_font : hud_font) : body_font;
    int px=size<0 ? -size : size;
    if (!item->texture || item->wrap!=wrap || item->font_size!=size ||
        strlen(item->text)!=len || memcmp(item->text,bytes,len)) {
        if (!TTF_SetFontSize(font,(float)px*2)) return 0;
        SDL_Surface *surface=TTF_RenderText_Blended_Wrapped(font,(const char *)bytes,len,
            (SDL_Color){255,255,255,255},wrap*2);
        if (!surface) return 0;
        SDL_DestroyTexture(item->texture);
        item->texture=SDL_CreateTextureFromSurface(renderer,surface);
        SDL_DestroySurface(surface);
        if (!item->texture) return 0;
        item->wrap=wrap; item->font_size=size;
        memcpy(item->text,bytes,len); item->text[len]=0;
    }
    if (field_test) SDL_strlcat(hud_text,item->text,sizeof hud_text);
    SDL_Texture *t=item->texture;
    SDL_SetTextureColorMod(t,rgb>>16,(rgb>>8)&255,rgb&255);
    SDL_FRect r={(float)x,(float)y,t->w*.5f,t->h*.5f};
    if (single && r.w > w) {
        float height = r.h * w / r.w;
        r.y += (r.h - height) * .5f;
        r.w = (float)w;
        r.h = height;
    }
    item->bounds=r;
    SDL_RenderTexture(renderer,t,NULL,&r);
    return (t->h+1)/2;
}

int ll_text(int x,int y,int w,int size,unsigned rgb,const unsigned char *bytes,size_t len) {
    return render_text(x,y,w,size,rgb,bytes,len,false);
}

void ll_line(int x,int y,int w,int size,unsigned rgb,const unsigned char *bytes,size_t len) {
    render_text(x,y,w,size,rgb,bytes,len,true);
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



