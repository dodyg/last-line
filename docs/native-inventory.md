# Last Line native reference

Baseline `134eaeaef2fff6aadf49e01acf414e488499334a` has 237 TypeScript files. The tables cover 116 under `src/`, 118 under `tests/` and three root configs. Blood names are proposed module boundaries. M numbers refer to the approved native plan. Tests identify behavior to translate or extend, including indirect integration coverage. A browser spec beside a drawing module still needs a native screenshot check.

## Replay corpus

From the repository root in PowerShell with lockfile dependencies installed (captured with Node 26.8.2), run

```powershell
node scripts/reference/capture.mjs
node scripts/reference/capture.mjs --verify
Get-Content artifacts/reference/first-sector.jsonl -Tail 1
Get-FileHash artifacts/reference/manifest.json
```

Capture and independent verification matched across 86 cases and 394,392 ticks. The current manifest SHA-256 is `4cd3502781a19d93cc98e1be37750eaf744c010236ccbae24a624cd2c9e920c5`. First-sector saves at ticks 0, 1, 200 and 1,680 cover prep, spawning, active combat and regroup. The wave ended with 32 points and 20 integrity. `first-sector.approach.json` records all four attackers' positions at ticks 400, 600, 800, 1000, 1030, 1056 and 1105 to expose approach divergence before combat starts. `first-sector-wave2.jsonl`, its saves and `first-sector-wave2.approach.json` cover the regroup and second wave through the wave-three regroup at tick 9,213; the second wave ends at 49 points, 20 integrity and 130 score. Its approach file samples all living units at 27 ticks from 1,942 through 9,213 to compare lanes, checkpoints and combat movement. Native verification matches all 260 formation records through tick 9,213 and all 106 combat milestones through the same tick. `first-sector-wave3.jsonl`, its saves and `first-sector-wave3.approach.json` cover combined-assault squads through the wave-three clear at tick 13,592; the third wave ends at 64 points, 18 integrity and 205 score. Native verification matches all 279 wave-three formation records through tick 13,592 and all 744 simulation milestones through the exact clearance, including all 320 wave-three shots. `first-sector-wave4.jsonl`, its saves and `first-sector-wave4.approach.json` cover the day/night start, infiltration pairs and assault infantry through the wave-four clear at tick 15,581; all eight enemies break through, leaving 80 points, 10 integrity and 220 score. Native verification matches all 109 wave-four formation records and all 745 simulation milestones through the exact clearance. `first-sector-wave5.jsonl`, its saves and `first-sector-wave5.approach.json` cover the Push wave with diversion squads, sapper and field-officer arrivals, Rally checkpoints and the night transition through the defeat at tick 17,999; the run ends with 83 points, 0 integrity, 220 score and four cleared waves. Native verification matches all 168 wave-five formation records and all 745 simulation milestones through the exact defeat. `first-sector-wave6.jsonl`, its saves and `first-sector-wave6.approach.json` cover a night Combined Arms wave with a scenario integrity boost before wave five, a gun truck, anti-tank infantry and a troop transport unloading six rifle passengers; the wave clears at tick 19,670 with 113 points, 78 integrity, 250 score and six cleared waves. Native verification matches all 99 wave-six formation records and all 747 simulation milestones through the exact clearance. `first-sector-wave7.jsonl`, its saves and `first-sector-wave7.approach.json` extend the same boosted fixture through the Armor wave's siege-plan rifle triples and armored vehicle; the wave clears at tick 22,608 with 130 points, 69 integrity, 265 score and seven cleared waves. Native verification matches all 159 wave-seven formation records and all 748 simulation milestones through the exact clearance. `first-sector-wave8.jsonl`, its saves and `first-sector-wave8.approach.json` cover the Spearhead wave's combined-plan arrivals, sapper team with two rifle escorts, mortar team, sharpshooter, assault troops and armored vehicle; the wave clears at tick 25,543 with 148 points, 59 integrity, 280 score and eight cleared waves. Native verification matches all 144 wave-eight formation records and all 749 simulation milestones through the exact clearance. `first-sector-wave9.jsonl`, its saves and `first-sector-wave9.approach.json` cover the Human Wave's diversion-plan riflemen, assault troops, flank infiltrator and troop transport unloading six rifle passengers; the wave clears at tick 27,882 with 166 points, 44 integrity, 295 score and nine cleared waves. Native verification matches all 141 wave-nine formation records and all 750 simulation milestones through the exact clearance. `first-sector-wave10.jsonl`, its saves and `first-sector-wave10.approach.json` cover the Panzers Two-Step night wave with two armored vehicles and eight riflemen; the wave clears at tick 30,617 with 185 points, 30 integrity, 310 score and ten cleared waves. Native verification matches all 203 wave-ten formation records and all 751 simulation milestones through the exact clearance. `first-sector-wave11.jsonl`, its saves and `first-sector-wave11.approach.json` cover the Raiders night wave with a sapper team, sharpshooter, anti-tank infantry, machine-gun team, field officer, assault troops, infiltrator, armored vehicle and mortar team; the wave clears at tick 33,174 with 204 points, 16 integrity, 325 score and eleven cleared waves. Native verification matches all 235 wave-eleven formation records and all 752 simulation milestones through the exact clearance. `first-sector-wave12.jsonl`, its saves and `first-sector-wave12.approach.json` restore integrity before the All Fronts wave, then cover the diversion-plan observers, assault troops, two armored vehicles and troop transport unloading six rifle passengers; the wave clears at tick 36,644 with 224 points, 81 integrity, 340 score and twelve cleared waves. Native verification matches all 181 wave-twelve formation records and all 753 simulation milestones through the exact clearance. `first-sector-wave13.jsonl`, its saves and `first-sector-wave13.approach.json` cover the Grinding Assault siege wave with a twenty-two-unit force and sapper team; the wave clears at tick 40,194 with 244 points, 59 integrity, 355 score and thirteen cleared waves. Native verification matches all 461 wave-thirteen formation records and all 754 simulation milestones through the exact clearance. `first-sector-wave14.jsonl`, its saves and `first-sector-wave14.approach.json` cover the Iron Rain siege wave with three armored vehicles, two mortar teams, assault troops and an observer; the wave clears at tick 43,390 with 265 points, 39 integrity, 370 score and fourteen cleared waves. Native verification matches all 316 wave-fourteen formation records and all 755 simulation milestones through the exact clearance. `first-sector-wave15.jsonl`, its saves and `first-sector-wave15.approach.json` cover The Last Push, the final official wave, with twenty-two units and six transport passengers under the final plan; the wave ends at tick 47,840 in the sector advance state with 286 points, 6 integrity, 505 score and fifteen cleared waves. Native verification matches all 452 wave-fifteen formation records and all 756 simulation milestones through the final advance.

Capture overwrites named outputs in ignored `artifacts/reference/`. Verify runs the simulation again in a fresh process and compares every generated file byte for byte including the manifest. Use the manifest as the file list. Recreate both runs after gameplay changes and record the new revision and digest. Vite loads the existing TS modules in memory. As in the autosave test, a headless GameController substitutes presentation callbacks. The actual E2E hook steps the controller once per tick and reads Simulation snapshots. No browser storage, player data, frame timing or cosmetic RNG is involved.

### Version 1 files

- `manifest.json` lists tickRate (30 Hz), cases and SHA-256 hashes of UTF-8 LF files. Each case gives id, seed, optional country, mode, size, ticks and final run/scheduler phase. Generate layout v4 with buildings and default season, instantiate Simulation, set runMode and call setupAssault for assault. Absent country means the unqualified seed setup from the balance tests.
- `<id>.jsonl` has one object per tick starting at 1. Submit each commands[].input in order **before** stepping, comparing the returned result including rejections. Then compare events in delivery order (including pending setup and command events), raw rng and battery states, phase, zero-based wave index, points, integrity, score and nextId. The first tick includes constructor spawn events that saves omit. Compare RNG by low 32 bits. Live Mulberry32 draws use signed int32 while snapshot() canonicalizes both streams to unsigned. Preserve integer IDs and event order. See Command and SimEvent in `src/simulation/types.ts` for payloads.
- `<id>.saves.json` is an array of schema 38 SimSnapshot objects at tick zero, after each observed run or scheduler phase change and at the end. Identify by ticks. These capture post-step state including mutable structures and units. A command changing phase is observed after its tick drains pending events. For a reload test compare against the uninterrupted suffix starting on the following tick.
- `first-sector.json` is a self-contained small French campaign start on seed 11. Load initial as the tick-zero save (four riflemen, 22 points), grid as the live terrain with initial.buildings and zones.bridges attached, plus zones and lanes. Typed arrays become number arrays. Cell indices are row-major, 40 columns by 30 rows, 24 pixels per cell with positive y south. blocked marks solids, baseBlocked excludes buildings, kinds uses terrain codes, and elevation has its own vertex dimensions and float32 heights. config and content contain tuning, roles, weapons and waves. Use `first-sector.jsonl` for the opening move, recruitment, early call and wave through regroup. For `breach`, start on the same map, use hook setIntegrity(1) then spawnEnemyAt('rifle',120,719) before tick zero. This stages a real breakthrough and defeat.
- `seed-*` runs each of 11, 777, 2026 and 4242 through the first wave (6,000 tick ceiling). Full fifteen-wave autoplay remains in the baseline suite. The 66 country/mode/size cases cover the first 30 ticks each, including forced footprints independent of campaign progression. These short captures cover openings, not later campaign transitions or performance.

## Port and test index

Source names are relative to `src/` without `.ts`. Within a row the directory applies to all following names until changed. Test names are relative to `tests/` without `.test.ts`. A name ending in `.spec` takes only `.ts`. Shared core modules expand across milestones.

| M | Blood module and behavior | Source | Reference tests |
|---|---|---|---|
| 3–4 | content, tuning, roster and wave validation | content/config, validate, armory | simulation, weapon-issue, backup-rifles, engineer-sten, grenadier-flamethrower |
| 4–5 | regions, footprints, country bonuses | content/map-sizes, campaigns, country-variations | map-sizes, campaigns, country-variations, north-africa |
| 5 | campaign, narrative, objectives and supply routes | content/campaign-story, campaign-routes, operations | campaign-story, campaign-routes, operations |
| 6 | dialogue, idle lines and monologues | content/lull-banter, lull-monologues | lull-banter, audio-voices |
| 2–5 | simulation, state, commands, RNG, update order and outcomes | simulation/types, rng, simulation | simulation, balance, balance-seeds/11, balance-seeds/777, balance-seeds/2026, balance-seeds/4242, persistence |
| 3–6 | clock, selection, inputs, session lifecycle and renderer interface | game/controller, render-contract | battle-speed, autosave, browser.spec, improvements.spec |
| 3–4 | roster, deployment, recruitment and construction | simulation/soldiers, recruit-build | soldiers, soldier-attributes, recruit-build, duplicate-role-cost, fortification-health |
| 3–4 | pathfinding, movement, pace and stance | simulation/navigation, movement, posture | navigation, movement-pace, pinned-movement, stance-evaluation |
| 3–4 | targeting, shots, damage and visibility | simulation/combat, perception, incoming-fire | target-selection, night-perception, gunfire-order, tracer |
| 3–4 | wave scheduling, telegraph and enemy entry | simulation/waves, wave-plan, wave-style | wave-plan, wave-style, enemy-tactics, balance |
| 4 | map generation, surface, cover, heights and animals | simulation/terrain, landscape-details, landscape-cover, elevation | landscape, landscape-cover, elevation, animals, tree-cover |
| 4 | crossings, structures and demolition | simulation/bridges, buildings, fence-demolition, tree-damage, barbed-wire | bridge-passage, buildings, fence-demolition, tree-damage, barbed-wire, shelter |
| 4 | weather, exposure, visibility and warmth | simulation/environment, seasons, daynight, campfires, comfort | environment, weather, weather-exposure, seasons, night-perception, campfires, comfort-supplies |
| 4 | AI, morale, survival and autonomous support | simulation/autonomy, psychology, self-preservation | autonomy, psychology, self-preservation, automatic-support, enemy-disengagement |
| 4 | formations, queued orders, sectors and patrols | simulation/tactics, defense, patrol, ambush, command-link | tactics, defense-sector, patrol, ambush, command-link, withdraw, withdraw-roles |
| 4 | gear, ammo and logistics | simulation/loadout, role-abilities, specialists | role-abilities, weapon-issue, bazooka-ammunition, mortar-ammunition, grenade-supplies, supply-stock, specialist-roles, specialists/improvements.spec |
| 4–5 | casualties, medics and service records | simulation/personnel | personnel, call-medic, medic-buildings, audio-medic |
| 4 | sabotage, assaults and mission state | simulation/sappers, satchels, workflow-states | enemy-sappers, satchel-charges, enemy-smoke-assaults, workflow-states |
| 4 | vehicles, transport, fire support and persistent tracks | simulation/tank-damage, battle-wear, simulation/simulation | tank-damage, tank-crew, anti-tank, jeep-transport, jeep-improvements.spec, troop-transport, counter-battery, ground-impacts |
| 5 | local files, import, recovery and preferences | persistence | persistence, autosave, preferences |
| 6 | sound, mixing, music, radio and voice choice | game/audio, radio, soldier-voices, soundscape | soundscape, soldier-voices, audio-voices, audio-recordings, audio-medic, voice-preview-settings |
| 3–6 | battle HUD, pacing, roster and hiring | ui/hud, battle-pace, personnel, recruitment, roster-card, squad-role-grouping | battle-pace, battle-speed, personnel, squad-role-grouping, browser.spec |
| 5–6 | briefings, routes, menus and settings | ui/campaign-briefing, campaign-route, menus, preferences | campaign-story, campaign-routes, preferences, improvements.spec |

### Presentation

Names below are relative to `src/render/app/` unless a path starts with `src/`.

| M | Blood module and behavior | Source | Reference tests |
|---|---|---|---|
| 3–6 | scene lifecycle, frame budgets and scaling | src/render/BattleRenderer3D, BattleRuntime, adaptive-resolution | adaptive-resolution, stress.spec, browser.spec |
| 3–4 | projection, picking, camera and aiming | camera, camera-controls, coordinates, aiming | camera, browser.spec |
| 4–6 | tactical commands, map, occlusion and markers | tactical-controls, tactical-foliage, field-map, unit-markers | tactics, field-map, unit-markers, improvements.spec |
| 4 | terrain, road passes, materials and mesh heights | heightfield, terrain-surface, environment-surface, src/game/road-drawing | elevation, terrain-surface, environment-rendering, road-intersections |
| 4 | scenery, regional buildings and village details | environment-dressing, regional-style, building-surface, village-details, fences | village-details, fences, environment-rendering, north-africa |
| 4 | vegetation, wildlife, seasonal colors and wind | vegetation, damaged-trees, foliage-wind, ambient-life, season-palette | ambient-life, tree-damage, seasons, environment-rendering |
| 4 | fortifications, structural damage and rubble | field-fortifications, building-damage, building-rubble | building-damage, fortification-health, browser.spec |
| 4 | lighting, atmosphere and vehicle lamps | lighting, atmosphere, headlights | lighting, atmosphere, environment-rendering |
| 3–4 | models, instancing, animation and movement effects | infantry, unit-batches, unit-motion, movement-effects | unit-batches, unit-motion, stress.spec |
| 4 | fire, impacts, smoke, tracks and wrecks | tracer, ground-impacts, aftermath-smoke, battle-wear, wreckage | tracer-renderer, ground-impacts, stress.spec |

### Host and test tooling

| M | Source | Disposition and checks |
|---|---|---|
| 1, 6 | src/main.ts, src/vite-env.d.ts, vite.config.ts | Replace DOM startup with desktop lifecycle and asset loading. Retire Vite declarations, bundling and preview server after production build and browser.spec parity. |
| 2, 6 | src/e2e-hook.ts, playwright.config.ts | Keep TS capture and browser.spec, improvements.spec and stress.spec as oracles. Replace window hooks with headless stepping and desktop input scripts. |
| 2, 4 | vitest.config.ts, tests/setup.ts, tests/helpers/autoplay.ts | Replace happy-dom storage with isolated files. Translate autoplay for balance and balance-seeds. |
| 2, 6 | scripts/*.mjs | Keep typecheck, benchmark, benchmark-metrics, benchmark.test, profile, stress, verify-banter and verify-recorded-voices as development tools. Compare native metrics on the same scenes. |

### Input and settings acceptance

- M3 and M6, controller and HUD, browser.spec and battle-speed. Click or tap, Shift toggle, drag box, right-click move, double right-click run, Escape cancel, Space pause, C command panel, wave call, speed toggle, focus loss and restart confirmation.
- M4 and M6, tactical controls and tactics. P plans or executes, Discard restores orders, Shift adds waypoints, Ctrl plus 1–9 assigns groups and digits recall them. Cover touch equivalents, route edits, formations, posture, behavior, fallback, defense, targeting and support policies.
- M3 and M6, camera and field-map. Wheel or plus/minus zoom, Ctrl/Command drag or arrows pan, Shift accelerates, 0 resets, roster double-click focuses, map taps center and overlays show sight, cover and squad status.
- M5 and M6, persistence and preferences. Preserve master volume, mute, effects, voices, ambient, music, shake, graphics preset, shadows, particles, weather, render scale, zoom sensitivity, pan speed, edge scrolling, UI scale, captions, reduced motion, outlines, obstruction fading, team colors and pause/panel/reset/zoom bindings. Use DEFAULT_PREFS for defaults. Exercise keyboard focus, small windows and voice preview.

## Frame time baseline

The original game used headless Chromium 153 with ANGLE SwiftShader software rendering on Windows 11, Snapdragon X Elite. The renderer chose a different pixel ratio for each workload. These timings measure the software renderer and the full original scene. They cannot establish a speedup for the simplified native Direct3D scene.

Reproduce with `node scripts/benchmark.mjs --skip-build --output artifacts/blood-original-benchmark.json` after building the original project. Seed 99, 1280 × 720 viewport, three seconds of warmup and five seconds of measurement per run. Each column reports the median of three runs on 2026-12-27.

| Scene | FPS | Average frame (ms) | p95 frame (ms) | Pixel ratio |
|---|---:|---:|---:|---:|
| Normal | 15.1 | 66.2 | 83.3 | 0.5 |
| Combat | 1.5 | 668.7 | 966.7 | 0.8 |
| Effects | 4.6 | 219.6 | 466.6 | 0.5 |
| Worn | 3.4 | 296.1 | 616.7 | 0.6 |

Combat produced only 6 to 10 frame samples per run. Repeat with longer measurement windows before drawing conclusions about tail latency. Use identical fixture, renderer, device, resolution and warmup settings for regression comparisons.






