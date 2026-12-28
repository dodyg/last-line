# Prerecorded soldier voices

American soldier dialogue plays ordinary bundled WAV files. There is no model,
inference worker, GPU requirement, API key, or third-party speech request in the
game. Audio files load from the same host as the game. Soldier chatter clips load
on first use and stay cached; banter replies prefetch while the opening line
plays. Downloaded clips play offline.
The first interaction also removes this game's obsolete voice-model cache,
preserving unrelated cached data.

The combat and ambient phrase pack contains 214 clips: two American soldier voices,
two variations for each of the 13 chatter cues, exact common event reports and
support requests, a preview for each soldier voice, two Control acknowledgments,
and 60 weather, food and role complaint lines recorded in both soldier voices. The
manifest at `src/assets/ww2/voices/soldiers/manifest.json` lists every transcript and file.
Speaker IDs select a consistent soldier voice; Control has its own voice.

All 102 lull conversations have prerecorded openings and replies in both voice slots,
and 18 soldier recollections are recorded in both slots, for 444 clips listed in
`soldiers/banter-manifest.json`. Recollections can start during quiet preparation
after a wave has been cleared. Exchanges play off the
radio, with a 250 ms pause between turns. A reply uses the other voice when two
soldiers share a default voice assignment. Combat, pause, and mute cancel the
active exchange and prevent its pending reply from playing later.

Exact event lines take priority. Contextual combat captions without an exact
recording use a short matching combat bark. Other unrecorded ambient lines
and weather reports stay caption-only. Captions retain precise directions and
other details; short prerecorded callouts need not repeat every caption word.

Support requests play the operator's recorded request followed by Control's
recorded reply. Completion fires once, after the reply ends. Mute, pause, and
cancellation stop active clips and suppress pending playback. Field lines play
unfiltered; radio lines receive filtering, compression, and static through the
existing voice volume control. German chatter uses an installed German system
voice; bundled German recordings are the fallback when no such voice exists.

To hear the pack, open Settings > Audio > Preview American voice. It loads and
plays a local file; the resulting status says "Played bundled American voice".

The original pack was synthesized once during asset authoring with Kokoro-82M and
Kokoro.js, then trimmed, normalized, and exported as mono 24 kHz 16-bit PCM.
Additional conversations, recollections, added weather/field chatter, and four
revised early exchanges were synthesized offline with Windows System.Speech
using Microsoft David and Microsoft Mark, respectively.
These recordings sound different from the original voices in the same slots.
Those authoring dependencies and their model are not included in the project
runtime or package dependencies. See the voice assets' SOURCES.md for provenance.

Run `node scripts/verify-recorded-voices.mjs` after building and starting a
preview server to check local-file playback with all external requests blocked.
Run `node scripts/verify-banter.mjs` against the same server to verify a complete
two-voice conversation, reply timing, and combat interruption in the game.
