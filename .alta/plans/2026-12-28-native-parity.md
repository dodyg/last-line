---
title: Three.js to native parity
status: done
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
- [x] Compare regional lighting, vegetation and wildlife visually across all seasons and countries. Check unit motion, damage, markers and cutaways at multiple zoom levels.
- [x] Restore personnel, role costs, equipment, orders, abilities, training and persistence against recruitment, armory and simulation fixtures.
- [x] Restore support, construction, resupply, targeting, cooldowns, mines and placement validation. Test save/load and sector reset.
- [x] Cover combat, AI, casualties, morale, wave balance, the recorded wave-three stall and replay parity across sectors and modes.
- [x] Restore effects, ambience, recorded voices, radio, end cues, music and mixing. Exercise mute, pause and missing audio devices. Package credits.
- [x] Add engineer mine queues, reassignment and refunds, radio eligibility, directional cover, mortar pits, four-seat Jeep routes, specialist orders and dispatch. Test native save recovery and legacy construction migration.
- [x] Extend enemy sapper missions to player-built structures and migrate specialist orders, works and occupied Jeeps from browser snapshots.

## Evidence and release
- [x] Capture the Italy chooser, briefing and 27-second deployment at 1600 × 900, 800 × 600 and 1920 × 810. Compare the generated map with TypeScript at the native capture seed.
- [x] Compare rendered frames of both versions at the same seed, camera, time and weather. The original screenshot seed is unknown.
- [x] Run unit, lint, release, migration, campaign, desktop and replay tests. Exercise windowed operations and victory/endless, stress largest maps, profile tick and frame times, and check memory growth.
- [x] Package assets, shaders, notices, dependencies and controls. Extract to a temporary folder with a system-only PATH. Save and restart in a second process with no audio driver.
- [ ] Repeat new game, save, restart and continue offline on a clean Windows ARM64 installation.

## Evidence (2026-12-28)

- `./native/package.ps1` ran the ARM64 release smoke suite with 123 passing Blood tests, two large-copy lint advisories, both terrain fixtures, campaigns, operations, assaults, endless replay, save recovery, import and profile checks. The import check now also converts player works, specialist duty orders, Jeep passengers and sapper teams and charges. The GPU checks exercised the Italy flow, touch gestures, focus, resizing, weather and combat. Audio checks covered 20 selection takes, muting and both result cues. The extracted package (final archive SHA256 2865F146562DABD392F8F7FA6A4BD82B4A29EEFFB9B07FF72640DB680E771B85) resumed combat with audio unavailable.
- `./native/verify-reference.ps1` matched the economy across 86 cases and 394,392 ticks and matched the recorded formation and combat checks through wave 15 at tick 47,840.
- `node scripts/reference/verify-generated.mjs` matched 67 generated grids with TypeScript across 11 countries, three sizes and four seasons, including the Umbria deployment.
- `node scripts/reference/compare-frame.mjs` captured the TypeScript Italy seed 245855 frame at 1600 x 900, 27 seconds of preparation and clear summer daylight to `artifacts/compare/threejs-italy-deployment.png`. Compared with native `artifacts/italy-deployment.png`: the generated terrain, road and river layout, three crossings, building rows and starting soldiers line up, and the sector fills the field within about 1-2 percent of the same scale.
- `./native/gate.ps1`: headless and windowed generated-sector gate agree through wave 15 and the north exit.
- Earlier benchmark before the additional effects and gameplay changes measured a first frame of about 330 ms, tick P95 of 65–88 us, frame P95 of about 17.4 ms and peak working set of about 146 MiB.
- Captures in `artifacts/`: `italy-chooser.png`, `italy-briefing.png`, `italy-deployment.png`, `italy-sources.png`, `army.png`, `support.png`, `roster.png`, `settings.png`, plus combat, weather, building and preview frames.
- `LastLine.exe --visual-matrix native/first-sector.json artifacts/visual` wrote 56 1600 x 900 frames: 44 generated seed 2026 medium frames across all 11 countries and four seasons, plus markers, cutaway, damage and motion at 1x, 2x and 4x. `node scripts/reference/compare-matrix.mjs` captured the matching 44 clean-weather Three.js frames to `artifacts/compare/threejs-<country>-<season>.png`, with pair sheets in `artifacts/visual/pair-*.png` and overview/detail sheets `sheet-regions.png` and `sheet-details.png`.
- The visual sweep found and fixed: seasonal river colours and a blocky rapids tint; Italy's missing three-crop rotation (wheat/ploughed/pasture); stale shader crop colours that left fields flat; winter snow wash missing from fields, roads and the ground; upside-down chimney-smoke drift; and unformatted header season/weather/`Dry` labels. Native and Three.js match on palette, field crops, snow cover and header labels in the paired frames. Remaining differences are stylistic: low-poly tree crowns and props, simpler roof geometry, coarser terrain texture, and simpler ambient sprites.
- Visual-check round verification: 124/124 Blood tests, clean `blood check`, two existing `large_copy_struct` lint advisories; `npm run typecheck`; 67 generated sectors matched by `verify-generated.mjs`; `verify-reference.ps1` matched the economy across 86 cases and 394,392 ticks and all waves through tick 47,840; `gate.ps1` matched headless and windowed runs (tick 54,290, 285 points, 6 integrity, 615 score, 5 collapses, 4 losses, 1 survivor); `package.ps1` passed its smoke suite and extracted ARM64 archive check, SHA256 A0ADDD34F70FF6DFE6D7920FC12A0C83AF3893D7490FD401E8374087F555AF65.

## Recorded differences

- Field viewport: the Three.js page sizes its canvas with the window (about 1.56:1 at 1863 x 977). Native renders a fixed 1120 x 720 orthographic target at (140, 126) that fills the 1600 x 900 window height and centres narrower sectors; sector scale and HUD proportions now match the reference capture within a few percent.
- Chooser: native dims the rendered field behind the dialog (visible left and right of the panel) rather than a full-window live map, and adds Quit, Up and Down buttons for keyboard-free navigation.
- Regional dressing: walls, trim, roof and flat-deck colours follow REGIONAL_STYLE; vegetation canopy colours and silhouettes follow vegetation.ts at 24 simulation pixels per world unit. Garden placement approximates generated lot cells, and buildings, fences and props remain boxes, crowns and quads rather than Three.js geometries.
- The native medium Umbria map uses seed 245855, summer, clear weather, daylight and 27 seconds of preparation remaining. The supplied image has different building, river and bridge positions. The small and wide versions retain the logical HUD with letterboxing. At 800 × 600, text is very small.
- SDL3_mixer combines recorded selection and radio lines with synthesized battle sounds, weather, music and end cues. The package includes a subset of the voice library.
- Engineer pontoons follow grid cells. Three.js calculates the span from continuous river width. Native construction orders, duties and passengers persist between sessions. The browser importer reconstructs player works, specialist duties, medic and supply assignments, Jeep routes and passengers, troop transports and sapper teams and charges; Jeep stop radius is fixed at 48 map units and route dwell ticks are not restored.
- Enemy sapper bridge demolition clears any connected kind-10 deck component to wadeable river. Native has no separate bridge-position layer, so deck occupants do not take the original 35 damage. Target rings, sapper markers and fuse countdowns are 2D overlays; searching sappers cut wire with the same 6-second timer as the reference.
- F6 and Shift+F6 traverse visible controls. Enter activates the focused button and F7 requests the active panel text. The Windows integration sends notifications without exposing a full accessible control tree. Touch tests inject normalized events.
- Seed 245855 frame comparison: both captures show 27 seconds of preparation, clear summer daylight and the same map layout at 1600 x 900. Native positions the field at x 160..1239 against x 103..1170 in Three.js and draws simpler roofs, bridges, foliage and flower dots; the native HUD shows 4/20 squad capacity and the same four starting riflemen.
- Seed 2026 regional matrix: both generators place the same roads, fields, buildings, river and tree cells. Native terrain is drawn as interpolated vertex-coloured quads with flat prop geometry rather than Three.js canvas textures and detailed meshes, so close inspection still shows simpler trees, roofs, fences and ground speckle. Weather was cleared in both matrices to isolate season palettes; `--weather-preview` covers rain, fog, lightning and snow. Detail captures use staged units (selected range/health markers, a soldier behind a building, damaged building plus wreck, and a squad/vehicle walk step), not a pixel-matched Three.js scenario, and the preview header uses the selected preview season while leaving the live campaign header on campaign progression.
