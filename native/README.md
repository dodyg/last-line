# Last Line for Windows ARM64

This early build plays the first seven waves (First Contact, Patrol, Skirmish Line, Shock Troops, Push, Combined Arms and Armor) on a small French battlefield from seed 11. The first wave matches the captured reference exactly. The second wave uses the original wave table, recon lanes, rally arrival pace, checkpoint routes, cover, suppression, stance, weather and reload rules; its complete combat timeline and all 260 sampled movement records match the captured reference through the tick 9,213 clearance. The third wave uses combined assault squads, a machine-gun team, building occupation, fallen-timber cover, separation, morale and bounding overwatch; its complete combat timeline and all 279 sampled movement records match through the tick 13,592 clearance. The fourth wave uses infiltration pairs and assault infantry; all 109 sampled movement records and the wave clear at tick 15,581 match, including the breakthrough alarm and the final 80 points, 10 integrity and 220 score. The fifth wave uses diversion squads, sapper and field-officer roles, Rally checkpoints and the night speed transition; all 168 sampled movement records match through the defeat at tick 17,999 with 83 points, 0 integrity and 220 score. The sixth wave uses a night assault plan, a gun truck, an anti-tank soldier and a troop transport that unloads six riflemen; with an integrity-boosted fixture to reach it, all 99 sampled movement records and the clear at tick 19,670 match, ending at 113 points, 78 integrity and 250 score. The seventh wave uses the siege plan, six riflemen in triples and an armored vehicle; with the same boosted fixture, all 159 sampled movement records and the clear at tick 22,608 match, ending at 130 points, 69 integrity and 265 score. The battlefield is a captured fixture drawn with temporary overhead graphics. Campaigns, other unit types and later waves are still in development. No web runtime is involved.

## Play

From the project root in PowerShell 7, run

```powershell
./native/build.ps1 -Release
./native/out/arm64/LastLine.exe
```

Keep the executable with its DLLs, audio files and first-sector.json. The build uses Windows Blood 0.0.25, Visual Studio 18 Build Tools with ARM64 C++ runtime libraries, Clang and the Windows SDK. The first build downloads pinned SDL packages into artifacts and checks their SHA-256 digests. The game uses the system Segoe UI font and currently needs an audio output device.

Click a rifleman and right-click open ground to move the selected squad. **Shift-click** adds or removes soldiers. **Double right-click** orders a run; runners spend stamina and recover while walking or resting. Hover over the deployment zone below the gold line and press **R** to recruit. Press **C** to call the current or next wave early; preparation counts down automatically and starts it. Soldiers fire automatically. Prevent enemies crossing the red line. The seventh wave is ported; later waves are still in development. **P** freezes the clock for planning: give routes, then press **P** again to execute them together. **Escape** during planning discards the staged routes; otherwise it exits. **Space** toggles pause, **F** toggles double speed and **N** starts over. Zoom with the wheel or **+** and **−**. Use the arrow keys or Ctrl-drag to pan. Shift speeds up keyboard panning. Press **0** to reset the view.

**F5** saves the current first-wave run and **F9** restores it. The game also autosaves after changes and every second of combat. Saves live under `%LOCALAPPDATA%\LastLine\save.json`; set `LASTLINE_SAVE` to use another path. A validated temporary file replaces the save, and the previous good file stays as `save.json.bak`. Corrupt or foreign saves are rejected and loading falls back to the backup. Saves currently cover this single-sector wave only and are not compatible with the original game's campaign format.

## Verify

```powershell
./native/smoke.ps1 -Release
./native/out/arm64/LastLine.exe --simulate native/first-sector.json
```

The smoke script runs Blood tests, checks and lint, verifies ARM64 binaries and exercises audio, file I/O, deployment, interactive save/load, Shift-click multi-selection and planning commit/discard. It writes a frame to `artifacts/deployment.png`. The simulation command issues the same opening orders as the captured first sector. It runs the native movement and combat loop without a window. `LastLine.exe --simulate-two native/first-sector.json` runs both waves headlessly. All 260 sampled wave-two formation and movement records match the reference; all 44 shots (tick, shooter and hit/miss), both second-wave grenade throws, both score changes and the wave clear at tick 9,213 match. The run ends with 49 points, 20 integrity, 130 score and two cleared waves. `LastLine.exe --simulate-three native/first-sector.json` runs all three waves headlessly. All 279 sampled wave-three formation records match; all 320 wave-three shots, the third-wave grenade, every score change and the wave clear at tick 13,592 match. The run ends with 64 points, 18 integrity, 205 score and three cleared waves. `LastLine.exe --simulate-four native/first-sector.json` runs all four waves headlessly. All 109 sampled wave-four formation records and 745 simulation milestones match, including the eight assault/rifle breakthroughs, first at tick 14,785 and the last at tick 15,580, with the wave clear at tick 15,581. The run ends with 80 points, 10 integrity, 220 score and four cleared waves. `LastLine.exe --simulate-six native/first-sector.json` runs all six waves headlessly with the wave-six fixture integrity boost. All 99 sampled wave-six formation records and 747 simulation milestones match, including the transport unload and six passengers, night vehicle speed, weather change to clear and the gun-truck breakthrough. The run ends with 113 points, 78 integrity, 250 score and six cleared waves. `LastLine.exe --simulate-seven native/first-sector.json` runs all seven waves headlessly with the shared fixture boost. All 159 sampled wave-seven formation records and 748 simulation milestones match, including siege squad entry, the armored vehicle's three-integrity breakthrough and the dawn/night boundary. The run ends with 130 points, 69 integrity, 265 score and seven cleared waves. `LastLine.exe --simulate-five native/first-sector.json` runs all five waves headlessly. All 168 sampled wave-five formation records and 745 simulation milestones match, including the sapper and field-officer arrivals, Rally routes, night movement and all ten breakthroughs, ending in defeat at tick 17,999 with 83 points, 0 integrity, 220 score and four cleared waves. `LastLine.exe --save-check native/first-sector.json <temporary path>` verifies the save format, backup recovery and cleanup without opening a window.

To regenerate the comparison data with the development dependencies installed, run

```powershell
node scripts/reference/capture.mjs
node scripts/reference/capture.mjs --verify
node scripts/reference/export-sector.mjs
./native/verify-reference.ps1
```

The verification script checks 15 complete unit records at ticks 1 and 200, plus four attackers at seven approach checkpoints through tick 1,105, with an absolute tolerance of 0.000000001. It checks the opening economy replay across all captured cases, then requires both recorded rifle shots, all five grenade throws, both score changes and the wave clear at exactly tick 1,680. The native run ends with 32 points, 20 integrity and 55 score, matching the seed 11 reference. It also checks all 260 wave-two formation records through tick 9,213 and 106 wave-two combat milestones through the exact clearance, including every shot's tick, shooter and hit/miss. It checks all 279 wave-three formation records through tick 13,592 and all 744 wave-three simulation milestones through the exact clearance, including every wave-three shot. It also checks all 109 wave-four formation records through tick 15,581 and all 745 wave-four simulation milestones through the exact clearance, including every breakthrough. It checks all 168 wave-five formation records through tick 17,999 and all 745 wave-five simulation milestones through the defeat, including the night transition and ten breakthroughs. It checks all 99 wave-six formation records through tick 19,670 and all 747 wave-six simulation milestones through the exact clearance, including the transport unload. It checks all 159 wave-seven formation records through tick 22,608 and all 748 wave-seven simulation milestones through the exact clearance, including the siege entry and armored vehicle. First-wave through seventh-wave parity is exact; later waves, other unit types, sectors and modes are not yet ported.

## Native benchmark

Build a release, then run `./native/benchmark.ps1` from the project root. Each run starts a fresh process. It plays the first-sector script at five ticks per rendered frame with vertical synchronization enabled. Raw data goes to `artifacts/native-benchmark/`. First-frame timing starts just before SDL initialization after parsing the fixture. Frame timing includes processing input, drawing and presentation. Tick timing measures the simulation step separately.

On 2026-12-27, three Windows ARM64 runs on the Snapdragon X Elite used Direct3D 11 with the exact first wave. Each measured 1,680 ticks and 336 frames. Median results were 317.02 ms to the first frame, 22.2 microseconds per tick at p95, 17.28 ms per frame at p95 and 125.2 MiB peak working set. Use these as the first-wave baseline. Investigate regressions over 20 percent across equivalent runs, including frame p95 above 20.74 ms and tick p95 above 26.64 microseconds. Rebaseline on feature or fixture changes. The [original benchmark](../docs/native-inventory.md#frame-time-baseline) uses software rendering and different scenes.







