#include <SDL3/SDL.h>
#include <SDL3_mixer/SDL_mixer.h>
#include <math.h>
#include <stdint.h>

// First four indices are shared with sound.blood.
enum { RIFLE, MG, CANNON, BLAST, HORN, WIND, RAIN, NOTE, CLIPS };
enum { RATE = 24000, VOICES = 14 };
static struct {
    MIX_Audio *clip[CLIPS];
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
    static const float lengths[CLIPS] = { .27f, .16f, .35f, .6f, .27f, 7, 7, 4.5f };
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

void sound_close(void)
{
    for (int i = 0; i < VOICES; ++i)
        if (sound.voice[i]) MIX_DestroyTrack(sound.voice[i]);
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
