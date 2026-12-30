#include <SDL3/SDL.h>
#include <SDL3_mixer/SDL_mixer.h>
#include <math.h>
#include <stdint.h>

// First four indices are shared with sound.blood.
enum { RIFLE, MG, CANNON, BLAST, HORN, WIND, RAIN, NOTE, WIN, LOSS, CLIPS };
enum { CONTACT, CLEAR, BREAKTHROUGH, AMBIENT, ROGER, RADIO_LINES, MAX_TAKES = 32 };
enum { RATE = 24000, VOICES = 14 };
static struct {
    MIX_Audio *clip[CLIPS], *takes[MAX_TAKES], *lines[RADIO_LINES][2];
    MIX_Track *radio, *result, *preview;
    int count, outcome;
    unsigned take, variation;
    uint64_t chatter_tick, integrity;
    MIX_Track *wind, *rain, *note, *voice[VOICES];
    uint64_t tick, wave, blasts, next_note, next_shot;
    uint32_t seed, melody;
    double pan_sum;
    float effects;
    bool seen, active;
} sound;

static float tone(float hz, float t)
{
    return sinf(6.2831853f * hz * t);
}

// Render mono sources once. The noise stream is independent of battle RNG.
static MIX_Audio *render_clip(MIX_Mixer *mixer, int kind)
{
    static const float lengths[CLIPS] = { .27f, .16f, .35f, .6f, .27f, 7, 7, 4.5f, .7f, .95f };
    SDL_AudioSpec spec = { SDL_AUDIO_F32, 1, RATE };
    int count = (int)(RATE * lengths[kind]);
    float *pcm = SDL_malloc(sizeof(float) * count);
    if (!pcm) return NULL;
    uint32_t rng = 12345 + kind;
    float low = 0, bass = 0;
    for (int i = 0; i < count; ++i) {
        float t = (float)i / RATE;
        rng = rng * 1664525u + 1013904223u;
        float noise = (rng >> 8) / 8388608.0f - 1;
        low += .15f * (noise - low);
        bass += .03f * (noise - bass);
        float sample;
        switch (kind) {
        case WIN:
        case LOSS: {
            const float win[] = {392,523,659}, loss[] = {196,147};
            sample = 0;
            for (int j=0; j<(kind == WIN ? 3 : 2); ++j) {
                float dt = t - j * (kind == WIN ? .15f : .25f);
                float duration = kind == WIN ? (j == 2 ? .4f : .18f) : (j ? .7f : .5f);
                if (dt >= 0 && dt < duration)
                    sample += (kind == WIN ? .15f : .2f) * tone(kind == WIN ? win[j] : loss[j], dt)
                            * fminf(1, dt * 200) * expf(-4 * dt / duration);
            }
            break;
        }
        case WIND:
            sample = low * (.32f + .05f * tone(1.0f / 7, t));
            break;
        case RAIN:
            sample = (noise - low) * .22f;
            break;
        case NOTE:
            sample = (.2f * tone(110, t) - .022f * tone(330, t))
                   * fminf(1, t / .3f) * expf(-1.6f * t);
            break;
        case HORN:
            sample = .12f * (tone(220, t) + (t > .02f ? tone(277, t - .02f) : 0))
                   * expf(-10 * t);
            break;
        case BLAST:
        case CANNON:
            sample = (2.4f * bass + .35f * tone(kind == BLAST ? 60.0f : 125.0f, t))
                   * expf((kind == BLAST ? -9 : -18) * t) + noise * .3f * expf(-55 * t);
            break;
        default:
            sample = noise * .42f * expf(-110 * t)
                   + (low * .75f + .22f * tone(kind == MG ? 180.0f : 115.0f, t))
                   * expf((kind == MG ? -39 : -23) * t);
        }
        pcm[i] = sample * fminf(1, (count - i) / 120.0f);
    }
    MIX_Audio *audio = MIX_LoadRawAudio(mixer, pcm, count * sizeof(float), &spec);
    SDL_free(pcm);
    return audio;
}

// Decode once to mono. Apply a 1450 Hz bandpass before handing samples to
// the mixer so the radio does not need a real-time filter or a file handle.
static MIX_Audio *radio_clip(MIX_Mixer *mixer, const float *pcm, int count)
{
    SDL_AudioSpec spec = { SDL_AUDIO_F32, 1, RATE };
    float *filtered = SDL_malloc(count * sizeof(float));
    if (!filtered) return NULL;
    const float w = 6.2831853f * 1450 / RATE, alpha = sinf(w) / (2 * .85f);
    float y1 = 0, y2 = 0;
    for (int i=0; i<count; ++i) {
        float x = pcm[i] - (i >= 2 ? pcm[i-2] : 0);
        float y = (alpha*x + 2*cosf(w)*y1 - (1-alpha)*y2) / (1+alpha);
        filtered[i] = y;
        y2 = y1;
        y1 = y;
    }
    MIX_Audio *clip = MIX_LoadRawAudio(mixer, filtered, count * sizeof(float), &spec);
    SDL_free(filtered);
    return clip;
}

static bool load_radio(MIX_Mixer *mixer, const char *name, MIX_Audio **line)
{
    char path[1024];
    SDL_snprintf(path,sizeof path,"%s%s",SDL_GetBasePath(),name);
    MIX_AudioDecoder *decoder = MIX_CreateAudioDecoder(path,0);
    if (!decoder) return false;
    SDL_AudioSpec spec = { SDL_AUDIO_F32, 1, RATE };
    const int capacity = (line ? 12 : 90) * RATE * sizeof(float);
    float *pcm = SDL_malloc(capacity);
    int bytes = pcm ? MIX_DecodeAudio(decoder,pcm,capacity,&spec) : -1;
    MIX_DestroyAudioDecoder(decoder);
    if (bytes <= 0) { SDL_free(pcm); return false; }
    int n = bytes / sizeof(float);
    if (line) {
        *line = radio_clip(mixer,pcm,n);
    } else {
        // Match audio.ts's 25 ms RMS windows and quarter-second pause.
        const int step = RATE / 40;
        int first = -1, last = 0;
        for (int i=0; i<n + 10*step && sound.count<MAX_TAKES; i+=step) {
            float sum = 0;
            for (int j=i; j<SDL_min(i+step,n); j+=4) sum += pcm[j]*pcm[j];
            if (sum > .012f*.012f * step/4) {
                if (first < 0) first = i;
                last = i+step;
            } else if (first >= 0 && i+step-last >= 10*step) {
                if (last-first >= .32f*RATE && last-first <= 4.6f*RATE) {
                    int a = SDL_max(0,first-RATE*4/100), b = SDL_min(n,last+RATE*7/100);
                    MIX_Audio *take = radio_clip(mixer,pcm+a,b-a);
                    if (take) sound.takes[sound.count++] = take;
                }
                first = -1;
            }
        }
    }
    SDL_free(pcm);
    return line ? *line != NULL : sound.count > 1;
}

void sound_close(void)
{
    for (int i = 0; i < VOICES; ++i)
        if (sound.voice[i]) MIX_DestroyTrack(sound.voice[i]);
    if (sound.radio) MIX_DestroyTrack(sound.radio);
    if (sound.result) MIX_DestroyTrack(sound.result);
    if (sound.preview) MIX_DestroyTrack(sound.preview);
    for (int i=0; i<sound.count; ++i) MIX_DestroyAudio(sound.takes[i]);
    for (int i=0; i<RADIO_LINES; ++i)
        for (int j=0; j<2; ++j)
            if (sound.lines[i][j]) MIX_DestroyAudio(sound.lines[i][j]);
    if (sound.wind) MIX_DestroyTrack(sound.wind);
    if (sound.rain) MIX_DestroyTrack(sound.rain);
    if (sound.note) MIX_DestroyTrack(sound.note);
    for (int i = 0; i < CLIPS; ++i)
        if (sound.clip[i]) MIX_DestroyAudio(sound.clip[i]);
    SDL_zero(sound);
}

static bool loop(MIX_Track *track, int kind, SDL_PropertiesID props)
{
    return track && MIX_SetTrackAudio(track, sound.clip[kind])
        && MIX_SetTrackGain(track, 0) && MIX_PlayTrack(track, props);
}

bool sound_init(MIX_Mixer *mixer)
{
    sound_close();
    if (!mixer) return false;
    for (int i = 0; i < CLIPS; ++i) {
        sound.clip[i] = render_clip(mixer, i);
        if (!sound.clip[i]) goto fail;
    }
    for (int i = 0; i < VOICES; ++i) {
        sound.voice[i] = MIX_CreateTrack(mixer);
        if (!sound.voice[i]) goto fail;
    }
    sound.radio = MIX_CreateTrack(mixer);
    sound.result = MIX_CreateTrack(mixer);
    sound.preview = MIX_CreateTrack(mixer);
    if (!sound.radio || !sound.result || !sound.preview) goto fail;
    const char *names[RADIO_LINES][2] = {
        {"michael-contact-1.wav","puck-contact-2.wav"},
        {"michael-clear-1.wav","puck-clear-2.wav"},
        {"michael-breakthrough-1.wav","puck-breakthrough-2.wav"},
        {"michael-ambient-1.wav","puck-ambient-2.wav"},
        {"control-roger.wav","control-fire-away.wav"}
    };
    bool complete = load_radio(mixer,"unitselection.ogg",NULL);
    for (int i=0; i<RADIO_LINES; ++i)
        for (int j=0; j<2; ++j)
            if (!load_radio(mixer,names[i][j],&sound.lines[i][j])) complete = false;
    if (!complete) SDL_Log("Some radio recordings are unavailable");
    if (!complete && SDL_getenv("LASTLINE_SMOKE")) goto fail;
    sound.wind = MIX_CreateTrack(mixer);
    sound.rain = MIX_CreateTrack(mixer);
    sound.note = MIX_CreateTrack(mixer);
    SDL_PropertiesID props = SDL_CreateProperties();
    if (!props) goto fail;
    bool ok = SDL_SetNumberProperty(props, MIX_PROP_PLAY_LOOPS_NUMBER, -1)
        && loop(sound.wind, WIND, props) && loop(sound.rain, RAIN, props)
        && sound.note && MIX_SetTrackAudio(sound.note, sound.clip[NOTE]);
    SDL_DestroyProperties(props);
    if (ok) return true;
fail:
    sound_close();
    return false;
}

static float gain(double value)
{
    return (float)SDL_clamp(value, 0.0, 1.0);
}

void ll_sound_play(int32_t kind, double pan)
{
    if (sound.effects <= 0 || kind < RIFLE || kind > HORN) return;
    Uint64 now = SDL_GetTicks();
    if (kind <= MG && now < sound.next_shot) return;
    MIX_StereoGains stereo = { gain(1 - pan), gain(1 + pan) };
    for (int i = 0; i < VOICES; ++i) {
        MIX_Track *track = sound.voice[i];
        if (MIX_TrackPlaying(track)) continue;
        if (!MIX_SetTrackAudio(track, sound.clip[kind]) ||
            !MIX_SetTrackStereo(track, &stereo) || !MIX_PlayTrack(track, 0)) return;
        if (kind <= MG) sound.next_shot = now + 32;
        return;
    }
}

static void atmosphere(float ambient, float music, float rain, float pressure)
{
    static const float calm[] = { 73.42f, 110, 130.81f, 146.83f, 164.81f, 110 };
    static const float tense[] = { 73.42f, 77.78f, 110, 146.83f };
    MIX_SetTrackGain(sound.wind, ambient);
    MIX_SetTrackGain(sound.rain, ambient * rain);
    MIX_SetTrackGain(sound.note, music * (.13f + pressure * .13f));
    Uint64 now = SDL_GetTicks();
    if (!music) {
        if (sound.next_note) MIX_StopTrack(sound.note, 0);
        sound.next_note = 0;
    } else if (now >= sound.next_note) {
        bool urgent = pressure > .5f;
        float hz = urgent ? tense[sound.melody % 4] : calm[sound.melody % 6];
        ++sound.melody;
        MIX_SetTrackFrequencyRatio(sound.note, hz / 110);
        MIX_PlayTrack(sound.note, 0);
        sound.next_note = now + (urgent ? 1400 : 3800);
    }
}

static void transmit(MIX_Audio *clip, double pan, float rate)
{
    if (!clip) return;
    MIX_StereoGains stereo = { gain(1-pan), gain(1+pan) };
    MIX_StopTrack(sound.radio,0);
    if (MIX_SetTrackAudio(sound.radio,clip) && MIX_SetTrackStereo(sound.radio,&stereo)
        && MIX_SetTrackFrequencyRatio(sound.radio,rate)) MIX_PlayTrack(sound.radio,0);
}

// Called before updating sound.tick so transitions are consumed even on mute.
void ll_radio(uint64_t tick, uint32_t seed, bool active, uint64_t integrity, int32_t outcome,
              uint64_t selected, double pan, bool support, double voice, double effects)
{
    if (!sound.radio) return;
    bool same = sound.seen && seed == sound.seed && tick >= sound.tick;
    MIX_SetTrackGain(sound.radio,gain(voice));
    MIX_SetTrackGain(sound.result,gain(effects));
    if (!effects || !outcome) MIX_StopTrack(sound.result,0);
    if (effects && outcome && outcome != sound.outcome && sound.seen) {
        if (MIX_SetTrackAudio(sound.result,sound.clip[outcome > 0 ? WIN : LOSS]))
            MIX_PlayTrack(sound.result,0);
    }
    sound.outcome = outcome;
    int cue = -1;
    if (!same || !voice || outcome) MIX_StopTrack(sound.radio,0);
    if (!same || active || !voice || outcome) sound.chatter_tick = tick + 600;
    if (voice && !outcome) {
        if (selected && sound.count) {
            static const float rates[] = {.847f,.98f,.997f,1.136f,.859f,1.073f};
            transmit(sound.takes[(selected*7 + sound.take++) % sound.count],pan,rates[selected%6]);
        } else if (support) cue = ROGER;
        else if (same && integrity < sound.integrity) cue = BREAKTHROUGH;
        else if (same && active != sound.active) cue = active ? CONTACT : CLEAR;
        else if (tick >= sound.chatter_tick) {
            sound.chatter_tick = tick + 900;
            if (!MIX_TrackPlaying(sound.radio)) cue = AMBIENT;
        }
        if (cue >= 0) transmit(sound.lines[cue][sound.variation++ % 2],0,1);
    }
    sound.integrity = integrity;
}

// Play the bundled American radio check on its own track so the settings
// preview does not disturb active battle radio or fight the mixer gains.
bool ll_voice_preview(double volume)
{
    if (!sound.preview || !sound.lines[ROGER][0] || gain(volume) <= 0.0f) return false;
    MIX_StopTrack(sound.preview, 0);
    if (!MIX_SetTrackAudio(sound.preview, sound.lines[ROGER][0])) return false;
    if (!MIX_SetTrackGain(sound.preview, gain(volume))) return false;
    return MIX_PlayTrack(sound.preview, 0);
}

// Consume the snapshot even at zero volume so resuming never replays events.
uint64_t ll_sound_mix(uint64_t tick, uint32_t seed, uint64_t wave, bool active,
                      double effects, double ambient, double music, double rain,
                      double pressure, uint64_t blasts, double pan)
{
    if (!sound.note) return 0;
    bool same = sound.seen && seed == sound.seed && tick >= sound.tick;
    bool start = active && (!same || !sound.active || wave != sound.wave);
    uint64_t elapsed = same ? tick - sound.tick : 0;
    if (gain(effects) != sound.effects) {
        sound.effects = gain(effects);
        for (int i = 0; i < VOICES; ++i) {
            MIX_SetTrackGain(sound.voice[i], .65f * sound.effects);
            if (!sound.effects) MIX_StopTrack(sound.voice[i], 0);
        }
    }
    atmosphere(gain(ambient), gain(music), gain(rain), gain(pressure));
    if (start) ll_sound_play(HORN, 0);
    if (same && !start && blasts > sound.blasts)
        ll_sound_play(BLAST, (pan - sound.pan_sum) / (double)(blasts - sound.blasts));
    sound.seen = true;
    sound.active = active;
    sound.seed = seed;
    sound.wave = wave;
    sound.tick = tick;
    sound.blasts = blasts;
    sound.pan_sum = pan;
    return sound.effects ? elapsed : 0;
}

bool sound_check(void)
{
    ll_sound_mix(1,11,0,false,0,0,0,0,0,0,0);
    ll_radio(1,11,false,20,0,3,.4,false,.3,.3);
    if (!MIX_TrackPlaying(sound.radio)) return false;
    ll_radio(1,11,false,20,0,0,0,false,0,0);
    if (MIX_TrackPlaying(sound.radio)) return false;
    for (int outcome=-1; outcome<=1; outcome+=2) {
        ll_radio(2,11,false,20,outcome,0,0,false,.3,.3);
        if (!MIX_TrackPlaying(sound.result)) return false;
        ll_radio(2,11,false,20,outcome,0,0,false,0,0);
        ll_radio(2,11,false,20,outcome,0,0,false,.3,.3);
        if (MIX_TrackPlaying(sound.result)) return false;
    }
    if (!ll_voice_preview(.5) || !MIX_TrackPlaying(sound.preview)) return false;
    if (ll_voice_preview(0)) return false;
    MIX_StopTrack(sound.preview, 0);
    SDL_Log("Verified %d selection takes, mute, preview and both result cues",sound.count);
    return true;
}
