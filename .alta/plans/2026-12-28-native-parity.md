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
- [ ] Match commands, planning, drag selection, tactics, map review, camera and overlays. Test letterboxing, mouse, keyboard, focus, scaling, small windows, touch, accessibility and preference recovery.
- [x] Verify route and supply decisions, end screens, pause, save, restart and campaign continuation against original flows.

## World and mechanics
- [x] Compare terrain-surface, road-drawing, bridges and environment-dressing. Match ground, elevation, river edges, crossings, roads, tracks, gardens and props across regions.
- [ ] Compare regional-style, buildings, vegetation, wind, weather, wildlife and lighting across all seasons and countries. Verify damage, obstruction selection and overhead view.
- [ ] Compare infantry, posture, aiming, unit motion, vehicle damage, headlights, particles and tactical markers at multiple zoom levels.
- [x] Restore personnel, role costs, equipment, orders, abilities, training and persistence against recruitment, armory and simulation fixtures.
- [x] Restore support, construction, resupply, targeting, cooldowns, mines and placement validation. Test save/load and sector reset.
- [x] Cover combat, AI, casualties, morale, wave balance, the recorded wave-three stall and replay parity across sectors and modes.
- [ ] Restore effects, ambience, voices, radio, music and mixing. Exercise mute, pause, missing devices and asset notices.

## Evidence and release
- [ ] Capture native menu, Italy briefing and deployment. Compare matched seed, map size, camera, time and weather against Three.js. Record differences and repeat at small and widescreen sizes.
- [x] Run unit, lint, release, migration, campaign, desktop and replay tests. Exercise windowed operations and victory/endless, stress largest maps, profile tick and frame times, and check memory growth.
- [ ] Package assets, shaders, notices, dependencies and controls. Verify offline new game, save, restart and continue on clean Windows. Document accepted differences and remaining inventory before declaring parity.

## Evidence (2026-12-28)

- `./native/smoke.ps1 -Release`: 99/99 Blood tests, check, lint (two advice notices only), ARM64 release build, second-sector formation, seeded terrain for both fixtures, 11 regions and 3 sizes, generated-sector gate, save/load round trip, 100-sector campaign, three-sector operation, assault and endless replays, GPU smoke, windowed deployment and Italy interface checks, preview frames, save and profile checks all pass.
- `./native/gate.ps1`: headless and windowed generated-sector gate agree through wave 15 and the north exit.
- `./native/package.ps1` + benchmark: package SHA256 produced; first frame about 330 ms, tick P95 65-88 us, frame P95 about 17.4 ms, peak working set about 146 MiB.
- Captures in `artifacts/`: `italy-chooser.png`, `italy-briefing.png`, `italy-deployment.png`, `italy-sources.png`, `army.png`, `support.png`, `roster.png`, `settings.png`, plus combat, weather, building and preview frames.

## Recorded differences

- Field viewport: the Three.js page sizes its canvas with the window (about 1.56:1 at 1863 x 977). Native renders a fixed 1120 x 720 orthographic target at (140, 126) that fills the 1600 x 900 window height and centres narrower sectors; sector scale and HUD proportions now match the reference capture within a few percent.
- Chooser: native dims the rendered field behind the dialog (visible left and right of the panel) rather than a full-window live map, and adds Quit, Up and Down buttons for keyboard-free navigation.
- Regional dressing: walls, trim, roof and flat-deck colours follow REGIONAL_STYLE; vegetation canopy colours and silhouettes follow vegetation.ts at 24 simulation pixels per world unit. Garden placement approximates generated lot cells, and buildings, fences and props remain boxes, crowns and quads rather than Three.js geometries.
- Not ported: ambient wildlife sprites (insects, dust, birds), vehicle headlights, recorded voice chatter/selection barks and victory/defeat cues. Audio is procedural SDL3_mixer (gunfire, vehicles, explosions, horns, wind, rain, pressure music).
- Support actions use available unpinned infantry as engineer/radio substitutes, allow eight construction sites, approximate fortification and mortar reload bonuses, and require nearby builders for mines. Jeep passenger transport and some command-driven specialist abilities are not implemented.
- Input and accessibility: mouse, keyboard, box selection, wheel scrolling, focus-loss pause, 1600 x 900 letterboxed scaling and preference recovery are supported. Touch input and a screen-reader accessibility layer are not.
- Verification gap: matched captures were compared at 1600 x 900 against the 1863 x 977 reference; small-window and widescreen captures and a clean Windows offline install were not repeated.
