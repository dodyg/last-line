---
title: Three.js to native parity
status: in-progress
created: 2026-12-28
summary: Restore the original desktop experience, validate gameplay and compare matched frames.
---

# Native parity

Use the three supplied screenshots in order (campaign, Italy briefing, Italy preparation), the original source and docs/native-inventory.md as acceptance references. Preserve offline ARM64 play and deterministic replays. Record differences explicitly. A passing simulation test alone cannot establish presentation parity.

## Desktop flow
- [x] Match src/styles.css and src/ui/menus.ts. Dim the live map. Present all 11 country cards in two columns with scrolling, mode selection, descriptions, premise, selection border and start/cancel controls.
- [x] Restore src/ui/campaign-briefing.ts with period, chapter, sector, story, handover, orders, progress, next chapter, expandable ground and sources, deploy, scout, restart, settings and menu. Verify frozen time and resume.
- [x] Restore the two-row HUD in src/ui/hud.ts and battle-pace.ts with objective, wave timer and progress, points, integrity, score, secured sectors, map context, forecast, composition, bonus and controls.
- [x] Restore persistent Squad, Army and Support tabs, grouped roster, names, rank, status, morale, health and selection. Test scrolling at capacity, service details, recruitment and placement.
- [x] Exercise commands, planning, drag selection, tactics, map review, camera, overlays, keyboard focus, touch events, scaling and preference recovery. Add Windows UI Automation announcements.
- [ ] Check touch controls on a physical touchscreen and verify focused controls and panel announcements with a screen reader.
- [x] Verify route and supply decisions, end screens, pause, save, restart and campaign continuation against original flows.

## World and mechanics
- [x] Compare terrain-surface, road-drawing, bridges and environment-dressing. Match ground, elevation, river edges, crossings, roads, tracks, gardens and props across regions.
- [x] Implement wind, wildlife, river mist, seasonal debris, snow, headlights and damaged lamps. Verify previews for weather, vehicles and building damage and switching to the overhead view.
- [ ] Compare regional lighting, vegetation and wildlife visually across all seasons and countries. Check unit motion, damage, markers and cutaways at multiple zoom levels.
- [x] Restore personnel, role costs, equipment, orders, abilities, training and persistence against recruitment, armory and simulation fixtures.
- [x] Restore support, construction, resupply, targeting, cooldowns, mines and placement validation. Test save/load and sector reset.
- [x] Cover combat, AI, casualties, morale, wave balance, the recorded wave-three stall and replay parity across sectors and modes.
- [x] Restore effects, ambience, recorded voices, radio, end cues, music and mixing. Exercise mute, pause and missing audio devices. Package credits.
- [x] Add engineer mine queues, reassignment and refunds, radio eligibility, directional cover, mortar pits, four-seat Jeep routes, specialist orders and dispatch. Test native save recovery and legacy construction migration.
- [ ] Extend enemy sapper missions to player-built structures and migrate specialist orders, works and occupied Jeeps from browser snapshots.

## Evidence and release
- [x] Capture the Italy chooser, briefing and 27-second deployment at 1600 × 900, 800 × 600 and 1920 × 810. Compare the generated map with TypeScript at the native capture seed.
- [ ] Compare rendered frames of both versions at the same seed, camera, time and weather. The original screenshot seed is unknown.
- [x] Run unit, lint, release, migration, campaign, desktop and replay tests. Exercise windowed operations and victory/endless, stress largest maps, profile tick and frame times, and check memory growth.
- [x] Package assets, shaders, notices, dependencies and controls. Extract to a temporary folder with a system-only PATH. Save and restart in a second process with no audio driver.
- [ ] Repeat new game, save, restart and continue offline on a clean Windows ARM64 installation.

## Evidence (2026-12-28)

- `./native/package.ps1` ran the ARM64 release smoke suite with 115 passing Blood tests, two large-copy lint advisories, both terrain fixtures, campaigns, operations, assaults, endless replay, save recovery, import and profile checks. The GPU checks exercised the Italy flow, touch gestures, focus, resizing, weather and combat. Audio checks covered 20 selection takes, muting and both result cues. The extracted package resumed combat with audio unavailable.
- `./native/verify-reference.ps1` matched the economy across 86 cases and 394,392 ticks and matched the recorded formation and combat checks through wave 15 at tick 47,840.
- `node scripts/reference/verify-generated.mjs` matched 67 generated grids with TypeScript across 11 countries, three sizes and four seasons, including the Umbria deployment.
- `./native/gate.ps1`: headless and windowed generated-sector gate agree through wave 15 and the north exit.
- Earlier benchmark before the additional effects and gameplay changes measured a first frame of about 330 ms, tick P95 of 65–88 us, frame P95 of about 17.4 ms and peak working set of about 146 MiB.
- Captures in `artifacts/`: `italy-chooser.png`, `italy-briefing.png`, `italy-deployment.png`, `italy-sources.png`, `army.png`, `support.png`, `roster.png`, `settings.png`, plus combat, weather, building and preview frames.

## Recorded differences

- Field viewport: the Three.js page sizes its canvas with the window (about 1.56:1 at 1863 x 977). Native renders a fixed 1120 x 720 orthographic target at (140, 126) that fills the 1600 x 900 window height and centres narrower sectors; sector scale and HUD proportions now match the reference capture within a few percent.
- Chooser: native dims the rendered field behind the dialog (visible left and right of the panel) rather than a full-window live map, and adds Quit, Up and Down buttons for keyboard-free navigation.
- Regional dressing: walls, trim, roof and flat-deck colours follow REGIONAL_STYLE; vegetation canopy colours and silhouettes follow vegetation.ts at 24 simulation pixels per world unit. Garden placement approximates generated lot cells, and buildings, fences and props remain boxes, crowns and quads rather than Three.js geometries.
- The native medium Umbria map uses seed 245855, summer, clear weather, daylight and 27 seconds of preparation remaining. The supplied image has different building, river and bridge positions. The small and wide versions retain the logical HUD with letterboxing. At 800 × 600, text is very small.
- SDL3_mixer combines recorded selection and radio lines with synthesized battle sounds, weather, music and end cues. The package includes a subset of the voice library.
- Engineer pontoons follow grid cells. Three.js calculates the span from continuous river width. Native construction orders, duties and passengers persist between sessions. The browser importer does not reconstruct those states.
- F6 and Shift+F6 traverse visible controls. Enter activates the focused button and F7 requests the active panel text. The Windows integration sends notifications without exposing a full accessible control tree. Touch tests inject normalized events.
