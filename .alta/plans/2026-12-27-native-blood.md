---
title: Last Line as a native Blood game
status: in-progress
created: 2026-12-27
summary: Ship a standalone Windows game with native 3D rendering, deterministic combat, campaign continuity and import of existing saves.
---

# Last Line as a native Blood game

## Decision for review

Target the current Windows ARM64 desktop first. Ship a windowed executable with its assets and licensed dependencies. No browser, WebView, Node, WSL or network connection is required to play. Keep the TypeScript game intact as a reference during development. Maintaining a web build is outside scope.

Use Blood for game logic, procedural meshes, scene composition, interface layout and interaction, audio scheduling and storage. Start with SDL3 for the window, events, GPU rendering and audio output, SDL_ttf for text and a native decoder for Ogg and WAV. Keep device calls behind a small C ABI with opaque handles and explicit buffer lifetimes. Use native shaders, depth testing, instancing and batched UI draws. Verify library availability and redistribution terms before committing to this stack. Avoid a second game implementation in C.

The full port includes all modes, controls, content and accessibility settings. Milestones below are cumulative. Keep each playable build runnable while extending it. Record baseline revision, build commands, test results and remaining differences alongside each milestone.

## 1. Prove the native target

- [x] Verify the installed Windows compiler in PowerShell. Blood 0.0.25 (#02fef4fd) passed the generated package test. The default build produced an x64 executable (PE 8664) that ran successfully on this ARM64 desktop. Use PowerShell for all builds and tests and the matching skill at `%LOCALAPPDATA%\Programs\Blood\share\blood\skill\SKILL.md`.
- [x] Installed the Visual Studio ARM64 C++ component. Both development and release builds ran on the desktop. The PE machine code was AA64. Blood 0.0.25 links directly from PowerShell. SDL 3.4.22, SDL_ttf 3.2.2 and SDL_mixer 3.2.6 are pinned by digest. The SDL renderer uses built-in Direct3D 11 shaders.
- [x] Run `./native/smoke.ps1 -Release` for the native probe. It checks ARM64 binaries, renders shaded isometric faces and text, requests a resize, injects two clicks, starts WAV and Ogg playback and verifies the file round trip. Manual checks for monitor DPI transitions and audible mix quality remain with desktop QA. The projected faces are a probe. Depth-tested battlefield rendering remains in milestone 4.

**Gate** — Windows ARM64 is an experimental cross target. If it fails, test Windows x64 under emulation on this machine, report the failing step and measured performance, and get approval before changing the shipping architecture. A successful compile alone cannot close this milestone.

## 2. Establish the reference and testing tools

- [x] Inventory the reference at `134eaea` in `docs/native-inventory.md`. The mapping covers 116 source files, 118 test files and three configurations.
- [ ] Run the original unit, production build and browser suites once as a baseline. Use `src/e2e-hook.ts` and the controller's tick stepping to capture deterministic commands, seeds, ordered events, RNG state and snapshots. Include `tests/balance-seeds`, all countries, both modes, all map sizes and saves at phase boundaries. Keep synthetic fixtures free of personal data.
- [x] Capture and independently verify 86 deterministic traces, 394,392 ticks and phase saves using `scripts/reference/capture.mjs`, including the regroup and the second through fifteenth waves. The ARM64 event replay checks points, integrity, score, wave count and defeat against all recorded ticks. Combat events are inputs here.
- [ ] Build a headless Blood replay runner using the same simulation as the executable. Compare exact IDs, integer state, RNG bits, event order and outcomes. Report the first differing tick and field. Require exact gameplay decisions even when a documented floating-point tolerance is needed for positions. Compare screenshots independently for camera, geometry, lighting, tactical markers and UI readability. The first rifle wave now matches the reference through all 43 sampled movement records and 11 combat milestones in `native/verify-reference.ps1`; extend this to the remaining corpus, units and modes.
- [x] Record the four original SwiftShader workloads in `docs/native-inventory.md` and native ARM64 first-wave timing and peak memory in `native/README.md`. Use a 20 percent regression threshold for equivalent scenes.
- [ ] Repeat with matched scenes, startup, simulation, stress and memory measurements once native combat and rendering reach parity.

## 3. Playable first defense

- [ ] The clock and first six RNG draws pass Blood tests in isolation. Port config, content identifiers, state types, command validation and the fixed clock. Preserve 30 ticks per second, the 250 ms frame clamp, five-step cap and backlog handling from `src/game/controller.ts`. Test pause, planning and both speeds. Reproduce Mulberry32 wrapping, signed snapshot representation, shuffle and draw order from `src/simulation/rng.ts`. Isolate cosmetic randomness.
- [x] Load the compact seed 11 map exported with `scripts/reference/export-sector.mjs`. The native app and `--simulate` share the Blood step function. The four opening spawns match the original tick numbers and horizontal positions exactly.
- [x] Run the first rifle wave end to end on ARM64. Native and reference both clear at tick 1,680 with 32 points, 20 integrity and 55 score. Reproduce both recorded rifle shots, five grenade throws, both score changes and the clear tick, plus the tick 1 defeat fixture in Blood tests.
- [x] Compare the live Blood simulation with 43 sampled records in `native/verify-reference.ps1`: 15 unit records at ticks 1 and 200 and four attackers at seven approach checkpoints through tick 1,105. The absolute tolerance for position, morale and approach lanes is 0.000000001.
- [x] Port first-wave squad controls: Shift-click toggles selection, right-click routes every selected soldier, double right-click sets a run order with stamina recovery, and P freezes the clock to stage routes. P commits them together and Escape discards them. The smoke test exercises selection, planning commit/discard and the HUD; Blood tests cover selection toggling and double-click thresholds.
- [x] Port the wave table, timed preparation, early calls and next-wave scheduling. Reproduce second-wave recon lanes, Rally arrival pacing, checkpoint routes and the duplicate goal waypoint in `native/simulation`. Native spawns at ticks 1,681, 1,713, 1,774, 1,830, 1,906 and 1,942 match; all 260 sampled positions match through tick 9,213.
- [x] Port enemy cover-seeking, suppression, stance, fire timing, reload, weather exposure and friendly psychology for second-wave parity. All 44 shots (tick, shooter and hit/miss), all four second-wave grenade throws, every score change and the wave clear at tick 9,213 match; the run ends with 49 points, 20 integrity and 130 score. All 260 sampled formation records through tick 9,213 match exactly.
- [x] Close the remaining second-wave movement residuals. Bullet suppression, enemy suppression-decay order, bounding route clearing, enemy stamina recovery and the tick-9,000 weather boundary now reproduce all 260 approach records exactly.
- [x] Port the third wave (Skirmish Line) through exact clearance. Combined-assault squads, a machine-gun team with deployment and a 70-degree arc, bullet and blast tree damage, fallen-timber cover, unit separation, building occupation with floor eye heights, morale/psychology, bounding-overwatch pairing and enemy run pacing now match all 279 sampled formation records and all 744 combat milestones through tick 13,592. All 320 wave-three shots, the grenade throw, every score change and the wave clear match; the run ends with 64 points, 18 integrity and 205 score.
- [x] Port the fourth wave (Shock Troops) through exact clearance. Infiltration pair lanes, assault infantry stats, infiltrator-wide approach scoring, breakthrough casualty alarms and per-enemy morale timing now match all 109 sampled formation records and all 745 simulation milestones through tick 15,581. All eight breakthroughs, the wave clear, day/night start and the final 80 points, 10 integrity and 220 score match.
- [x] Port the fifth wave (Push) through exact defeat. Diversion squads and decoy spacing, sapper and field-officer roles, Rally checkpoints, officer morale recovery, diversion approach lanes and the night movement transition now match all 168 sampled formation records and all 745 simulation milestones through tick 17,999. All ten breakthroughs and the defeat with 83 points, 0 integrity, 220 score and four cleared waves match.
- [x] Port the sixth wave (Combined Arms) through exact clearance. Night attack lanes and spacing, night vehicle headlights, clear-weather movement, anti-tank infantry, gun-truck breakthrough damage, troop-transport routing, vehicle pathing/separation and six passenger dismounts now match all 99 sampled formation records and all 747 simulation milestones through tick 19,670. The fixture uses an integrity boost before wave five so the line reaches wave six; the wave ends with 113 points, 78 integrity, 250 score and six cleared waves.
- [x] Port the seventh wave (Armor) through exact clearance. Siege-plan rifle triples, steady siege arrival timing, the armored vehicle role with its three-integrity breakthrough, vehicle pathing and the dawn/night speed boundary now match all 159 sampled formation records and all 748 simulation milestones through tick 22,608. The same boosted fixture reaches it; the wave ends with 130 points, 69 integrity, 265 score and seven cleared waves.
- [x] Port the eighth wave (Spearhead) through exact clearance. Combined-plan queue ordering, the sapper team with two rifle escorts and its dead-sapper escort detachment, steady combined arrivals, mortar team and sharpshooter roles, vehicle pathing and eight breakthroughs now match all 144 sampled formation records and all 749 simulation milestones through tick 25,543. The same boosted fixture reaches it; the wave ends with 148 points, 59 integrity, 280 score and eight cleared waves.
- [x] Port the ninth wave (Human Wave) through exact clearance. Diversion-plan arrivals, the infiltrator's flank lane and foliage-preferring route cost, troop-transport unload of six passengers, the light-rain weather transition and fifteen breakthroughs now match all 141 sampled formation records and all 750 simulation milestones through tick 27,882. The same boosted fixture reaches it; the wave ends with 166 points, 44 integrity, 295 score and nine cleared waves.
- [x] Port the tenth wave (Panzers Two-Step) through exact clearance. Night-plan arrivals, two armored vehicles and eight riflemen, wet-mud vehicle slowdown under light rain, night movement and ten breakthroughs now match all 203 sampled formation records and all 751 simulation milestones through tick 30,617. The same boosted fixture reaches it; the wave ends with 185 points, 30 integrity, 310 score and ten cleared waves.
- [x] Port the eleventh wave (Raiders) through exact clearance. Night-plan formation for a twelve-unit raid, right-flank sapper team with two rifle escorts, mixed specialist roles, vehicle pathing, night movement and twelve breakthroughs now match all 235 sampled formation records and all 752 simulation milestones through tick 33,174. The same boosted fixture reaches it; the wave ends with 204 points, 16 integrity, 325 score and eleven cleared waves.
- [x] Port the twelfth wave (All Fronts) through exact clearance. Diversion-plan arrivals, the observer role, two armored vehicles, six assault troops, a troop transport unloading six passengers, the steady-rain transition at tick 36,000, the integrity restore before the wave and fifteen breakthroughs now match all 181 sampled formation records and all 753 simulation milestones through tick 36,644. The wave ends with 224 points, 81 integrity, 340 score and twelve cleared waves.
- [x] Port the thirteenth wave (Grinding Assault) through exact clearance. Sapper ordering ahead of the spawn queue, removal of the first two rifles as escorts, siege-plan formation for a twenty-two-unit mixed assault, specialist and support roles, night movement and twenty-two breakthroughs now match all 461 sampled formation records and all 754 simulation milestones through tick 40,194. The wave ends with 244 points, 59 integrity, 355 score and thirteen cleared waves.
- [x] Port the fourteenth wave (Iron Rain) through exact clearance. Siege-plan formations for three armored vehicles, two mortar teams, eight assault troops and an observer, wet-mud vehicle movement, final-wave preparation timing and fourteen breakthroughs now match all 316 sampled formation records and all 755 simulation milestones through tick 43,390. The wave ends with 265 points, 39 integrity, 370 score and fourteen cleared waves.
- [x] Port the fifteenth wave (The Last Push) through the final sector advance. Final-plan formation for a twenty-two-unit force plus six transport passengers, live-enemy cap blocking and release, transport unload, heavy-rain transition at tick 45,000 and the integrity score bonus now match all 452 sampled formation records and all 756 simulation milestones through tick 47,840. The run ends with 286 points, 6 integrity, 505 score and fifteen cleared waves.
- [ ] Start from a captured sector, with four riflemen and 22 points. Port deployment, recruitment, selection, movement, cover, sight, firing, damage, enemy entry, breaches, rewards and defeat. Preserve update order from `src/simulation/simulation.ts`. Separate simulation state from interpolated render data and one-shot sound events. All fifteen first-sector waves are verified; remaining weapons, campaign systems, sectors and modes are still required.
- [ ] Separate the first-wave simulation from the desktop loop so input, rendering interpolation and sound events are independent of game state.
- [ ] Draw terrain and units with the real native renderer. Provide camera movement, picking, orders, squad status, wave call, pause and restart. Play from deployment through one complete wave and regroup or defeat. Compare both outcomes with reference replays and exercise mouse and keyboard without a debugger.

## 4. Playable generated sectors

- [ ] Replace fixture terrain with seeded generation, elevation, roads, water, bridges, navigation, regional structures, vegetation, animals and destructible cover. Compare map inventories, spawn points, reachability, line of sight and post-destruction paths across regions and sizes.
- [ ] Port all roles, weapons, vehicles, AI, morale, suppression, casualties, formations, queued orders, building, mines, resupply, support, environment, weather, time of day, wave styles and scoring. Translate the corresponding tests as each subsystem lands. Verify interactions with multi-wave replays and the balance seed suite.
- [ ] Complete procedural 3D presentation using `src/render/BattleRenderer3D.ts` and `ASSETS.md` as references. Recreate architecture, animation, shadows, damage, particles, camera tools and tactical overlays. Preserve the source artwork and credits. Verify regional scenes, selection under occlusion and the largest battlefield under load.

**Gate** — Play a full generated sector through the final wave and north exit, including a planned squad action, building destruction and a casualty. Reproduce the same results headlessly.

## 5. Persistent campaigns and migration

- [x] Add versioned JSON save and load for the first-wave state under `%LOCALAPPDATA%\LastLine`. F5/F9 and autosave use a same-volume temporary file, keep `save.json.bak`, reject corrupt or foreign data and fall back to the backup. `--save-check` and the deployment smoke test cover round trip, backup recovery and invalid files.
- [ ] Extend versioned local files to preferences, best scores, deployment unlocks, campaign state and recovery matching `src/persistence.ts`. Test interrupted writes, unavailable storage and visible failures.
- [ ] Provide a one-time export procedure for the original game's origin and a native file importer. Support raw snapshot JSON and a bundle containing `lastline/save/v1`, `lastline/prefs/v1`, `lastline/best/v1` and `lastline/deployed/v1`. Validate before replacement, preview conflicts and keep originals intact. Do not require browser access for ordinary play.
- [ ] Port campaign stories, country selection, sector transitions, route and supply choices, survivor progression, operation objectives, extraction, victory, defeat and endless continuation. Test save and reload during preparation, combat and transitions against uninterrupted runs. Cover legacy and corrupt fixtures from the persistence and autosave suites.

**Gate** — Complete a three-sector operation interactively. Replay a 100-sector campaign headlessly, check the final transition interactively and continue into endless play. Import an old save, advance, quit and resume with matching squad, progress and RNG.

## 6. Finish desktop presentation and release

- [ ] Rebuild menus, HUD, roster, help, planning, targeting, map review, settings and confirmations from `src/ui` and `src/game/controller.ts`. Test hotkeys, pointer gestures, touch where available, focus loss, scaling, small windows, reduced motion and screen shake. Translate browser acceptance cases into native input scripts and screenshot checks.
- [ ] Port soundscape, synthesized effects, radio, voice selection, banter, mixing and preferences. Audit asset manifests and notices. Check simultaneous effects, pause, device changes, disabled audio and missing clips. Confirm audio cannot affect gameplay RNG.
- [ ] Run `blood test`, `blood check`, `blood lint` and a release build with the pinned compiler. Run replay, migration, native interaction and performance suites. Check long sessions for resource growth. Resolve every unexplained gameplay mismatch and record any accepted visual differences.
- [ ] Package a portable Windows release with assets, shaders, dependencies, notices, controls, import instructions and build documentation. Launch offline from a clean directory with no developer tools on PATH. Verify new game, save, restart and Continue. Keep rollback available through the reference revision and backed-up saves.

**Done** — Every inventory entry has a verified native equivalent or a documented browser-only reason for retirement. The standalone executable passes the release checks. Update the main README to lead with native play. Leave removal of the original project for separate review.








