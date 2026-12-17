# Last Line


Farm livestock and wild deer wander suitable ground in Europe; North African maps add camels, horses, and goats alongside sheep. Nearby gunfire or explosions send them fleeing; blasts can kill them, and larger animals can set off AP mines. Soldiers do not target animals, and AT mines ignore them.
A tactical defense game with persistent squads, destructible terrain, and country campaigns.

You start with four riflemen and 22 points, enough to recruit a medic, a Supply Officer and a mortarman before the first wave.

Choose a country and a length when starting a new game. The campaign chooser includes the Western European campaigns and North African campaigns in Morocco, Algeria, Tunisia, Libya, and Egypt:

- **Campaign:** 100 secured sectors, with 15 waves per sector.
- **Operation:** three sectors and 13 waves total. Repel three waves and hold a bridgehead or forward position for ten seconds; repel four and hold the next marked position for eight seconds; then repel six and extract the squad. Capture requires an unpinned soldier inside the gold ring and no enemies in the area. Leaving resets the timer.

Campaign sectors choose their own battlefield footprint from the terrain and mission: **Small** 960 × 720 for concentrated fights, **Medium** 1,440 × 960 for the standard campaign, and **Large** 1,920 × 1,440 for extended battles. The deployment line, assembly area, objectives, camera, and squad capacity scale with the sector (14, 20, and 28 soldiers respectively); the selected size is saved with the run. After securing a sector, choose one of three routes to the next: each previews its terrain, battlefield size, weather, and expected enemy approach.

Each country also has its own visual identity: Normandy hedgerows and stone farmhouses, Flemish brick and stepped gables, Italian terracotta and stone terraces, German half-timbering and dense pine woods, Luxembourg slate and stone, Dutch polders with gabled houses and windmills, Moroccan ochre walls with zellige bands and palm groves, Algerian whitewashed colonial balconies, Tunisian blue-white trim and olive groves, Libyan desert arcades and sparse palms, and Egyptian painted cornices and delta palm groves.

Regional landmarks include Dutch polder windmills, North African caravanserais or fondouks, and pigeon towers; woodland adds cypress, olive, and acacia trees. Topography also follows the country: flat Dutch polders and Egyptian delta banks, Libyan dunes, Mediterranean ridges, forested hills, and Atlas or Djebel foothills.

North African sectors use Arabic, French, or Italian local names and reshape the landscape and architecture for the region: whitewashed and adobe medina houses with flat roofs and shutters, mosques with domes and minarets, crenellated kasbahs, souks and fondouks, palm groves, olive parcels, dry stone walls, rocky ground, and mostly clear desert weather without snowfall.

Timed preparation lasts 30 seconds at the start and on sector arrival. Between waves, you have 45 seconds to regroup, 60 after two or more friendly losses in one wave, 75 after every fifth wave, and 90 before a sector’s final wave. The longest applicable break wins. First-time deployment remains untimed.

The battle strip scouts the next wave and lists its composition. **Call wave now** starts the attack immediately and grants 1 supply point per 10 seconds of preparation skipped (rounded up, maximum 3). Call a wave early and hold it without casualties or breakthroughs to earn a **Clean defense** bonus: +1 point, then +2, then +3 per consecutive early, clean wave. A casualty, breakthrough, or waiting out preparation resets the streak. The streak and active-wave tracking survive saves and sector transitions. During combat, the strip shows enemies on the field and still inbound. Toggle **1× / 2× speed** to fast-forward quiet stretches, combat, or the march north; pause stops either speed. New and restored runs begin at normal speed.

March every survivor through the north exit after completing a sector. Leaving early evacuates the squad without earning sector credit. Both lengths support automatic saves, Continue, and endless play after victory.

Click or tap a soldier to select them. A subtle ring at their feet marks selection; hover for their name, role, health, and pinned status. Full identification stays in the squad roster and selected-unit panel. Right-click a destination to walk, or double right-click to run. Shift-click adds or removes soldiers from the selection. **Cancel** or Escape cancels targeting. Restart asks for confirmation before replacing the current run.

**Plan (P)** freezes the clock for squad orders. Select one squad, give it a route, then repeat with another. **Execute** or P releases their first orders on the same simulation tick. **Discard** restores the earlier queue. Space still opens the inspection pause menu. Resume live play before recruiting, buying supplies or using support.

- Open **Tactics** to choose Compact, Line, Column, Wedge or Spread. Green dots preview reachable formation slots. Dashed lines connect order destinations. Soldiers find their own paths around obstacles when each order starts.
- **Shift + right-click** adds a waypoint. On touchscreens use **+ Waypoint** and tap the field. A plain move replaces the selected soldiers’ remaining route. Click a pending move in the list to relocate it, or × to remove it. A squad waits for its moving members before starting the next waypoint. Queue up to 48 steps across the field.
- Pick a behavior or posture before a route to apply it immediately on execution, or after a route to apply it on arrival. The behavior choices depend on the selected roles. Infantry automatically stand while moving on normal ground and take cover when under fire; the chosen posture is their resting stance, and an explicit crawl order still keeps them prone.
- **Ctrl + 1–9** assigns the selection to a group. Press its number to recall it. Touch users can tap **Assign** and a group number. Assign an empty selection to clear a group.
- **Set fallback** marks a shared destination for the current selection. **Fall back** sends each selected soldier to their assigned point.
- **Defend area** assigns any infantry to a marked defensive sector. They take fighting positions inside its boundaries, pause to fight or treat wounded, and shift within the area as the nearest threat changes. **Stop defense**, a move order, or a building order ends the assignment.
- During a non-compact group move, soldiers gain 4% movement speed within 52 pixels of a teammate and lose 6% when their nearest teammate is over 105 pixels away. Compact and individual moves keep their usual pace.

Plans, pending steps, cohesion groups, control groups and fallback markers are local to the current sector and session. Save/Continue preserves active movement through the existing unit path system.

**Camera:** zoom with the mouse wheel or **+** / **−**. Hold **Ctrl** (or **⌘** on macOS) and drag with the left mouse button to pan, or use the **arrow keys** (hold **Shift** for faster panning). Press **0** to restore the full-field view; double-click a squad card to focus it.

**Map** opens a clickable overview. Select a blue dot or tap the map to center the camera. Amber contacts fade over eight seconds. The overlay menu estimates visibility from the selected observers, shows physical cover or concealment, or displays squad condition bars. Click a pinned or wounded alert to focus that soldier. While planning or aiming a move, the travel hint estimates the lead soldier’s time and stamina using their current footing. Ground overlays are approximate and routes can change.

**Terrain, cover and concealment** are shown separately on the field map. Green estimates physical protection and gold shows how much vegetation reduces spotting range. Inspect a tile for its terrain values. The cover estimate includes nearby structures and potential shelter from any direction. Actual protection depends on the direction of contact. The strongest local cover applies once.

Trees, hedges, shrubs and grass have distinct ratings. Cornfields change with the season, peaking in summer and losing concealment in winter. Stone walls, boulders and steep banks can shelter adjacent ground. Craters provide cover while they remain in the sector’s impact history. Fallen timber loses its canopy and stays as low cover until another heavy impact clears it. These changes persist through Continue.

Vehicles ignore vegetation on their own tile but can still be obscured by intervening foliage. If the last enemy in a wave is an immobilized vehicle and there is no contact for 90 seconds, it leaves play without kill credit. This prevents an isolated unit from blocking the wave indefinitely.

**Tactics → Squad autonomy** controls automatic medic and supply calls for this sector. Keep the veteran defaults, allow everyone, or request help manually. Lowest HP prioritizes waiting casualties without interrupting treatment. Enable Regroup for idle members of numbered groups. Officers lead first, followed by appointed squad leaders, then other survivors. Experience breaks ties. Set a fallback point and choose an HP threshold for automatic withdrawal. Movement, queued routes and assigned duties take precedence.

**Soldier service** appears when you select an infantry soldier and expand Service. Check their personality, waves survived and friendships. Promote a soldier at 3 XP or after 5 waves without spending XP or changing their specialty. A steady squad leader helps nearby recruits recover morale.

Soldiers who finish 3 waves within 128 pixels of each other form a lasting bond. Nearby friends help shaken soldiers regain morale. Losing a friend costs an active soldier 5 additional morale. Open In memoriam on the pause or results screen to see the fallen and their service records.

**Field hospital** takes soldiers at or below 25% health when you move to the next sector. They keep their roster slots and return at full health when you leave the next secured sector. A medical cache can bring one patient back early. If everyone would be hospitalized, the healthiest stays on duty.

**Self-preservation** in Tactics → Squad autonomy applies to the sector. Each eligible infantry soldier decides independently twice a second. Adaptive (default) allows a short move to cover or foliage within 30 pixels under pressure. Autonomous can react on first contact and search up to 60 pixels. Hold position disables voluntary cover moves, panic movement and shell dodging. It still allows explicit orders and separately enabled fallback or regrouping.

Soldiers consider nearby foliage, trenches, bunkers, stone fences and sandbags. They stay put if already protected. Fatigue limits how far they move, shaken soldiers avoid moving closer to a contact, and veterans give stronger protection more weight. Cover moves use a clear direct path and yield to player routes, patrols, ambushes, construction and specialist duties. Vehicles and deployed crews do not seek cover.

**Wave plans** appear beside the wave name. The forecast assumes you wait out preparation. Calling early can change a night raid into a daylight attack. Weather also shapes the plan: heavy rain, fog, or snow turns a combined assault into infiltration along the edges, while clear visibility turns infiltration back into a combined assault. A mid-wave weather change updates the active plan and remaining spawn order. Once the wave starts, the plan and squad assignments persist across saves.

| Plan | What to watch for |
| --- | --- |
| Reconnaissance | After first contact, pairs probe different lanes and favor less defended routes. |
| Infiltration | Groups enter along alternating edges. Watch for a member moving around your position while a squadmate holds contact. |
| Combined assault | Mixed groups arrive close together, with a longer gap between groups. |
| Diversion | A small group arrives first. The HUD identifies the main push on the opposite side when it appears. |
| Night raid | Groups enter near the map edges in darkness. |
| Siege | Arrivals keep a steady pace, slowing when line integrity drops. |
| Desperate assault | The last third of the wave arrives in quick succession. |

**Wave styles** appear on the field map. The opening wave uses Classic behavior. Later waves rotate between Rally (group arrivals and village checkpoints), Rush (shorter routes and faster arrivals) and Split (alternating lanes and crossing checkpoints). New paths use the remaining buildings and crossings. Low line integrity gives you more time between arrivals. Wave size, rewards and unit stats stay unchanged.

**Squad morale** is available under Map. The four bars show morale, stamina, fatigue and cohesion from top to bottom. Amber rings mark shaken or tired soldiers and red rings mark panic. Select a soldier for exact percentages. Nearby members of the same numbered group build cohesion over 20 seconds. Cohesion and nearby steady veterans help morale recover. Casualties, panic and movement to a fallback point can shake nearby soldiers. Combat fatigue gradually slows movement. Above 70% fatigue, walking and running slow more sharply, reaching a 25% penalty at full fatigue. Crawling retains its original pace and 15% maximum fatigue penalty. Resting away from combat clears it fastest.

Under pressure, rattled infantry can panic for two seconds. They pause their orders and stay low. Idle soldiers can edge into nearby cover. Veterans have a lower panic threshold and recover in one second. An officer’s Rally ends nearby panic immediately. Recovery grants 12 seconds of protection against another panic episode. Condition persists across saves and resets in the next sector.

**Advanced command** is optional under Tactics and resets each sector. Squad orders use the current command link when each step becomes ready. The panel estimates the delay and counts down in simulation time. The map circles available officers. Local command is fastest, a radio engineer can relay orders, and a runner is always available. Pinned leaders or radio engineers can disrupt communication. Separate squads may receive a synchronized plan at different times. Veteran groups receive orders faster, and nearby leadership and veteran cohesion improve morale recovery. Recruitment and support purchases retain their existing timing.

Each soldier has persistent attributes, visible under **Attributes** in the selected-unit panel: strength improves stamina recovery, agility improves reload speed, speed affects movement, stealth reduces detection range while concealed, marksmanship modifies role aim skill, endurance extends running time, and resolve speeds suppression recovery. Ratings use a 1–100 scale with 50 as average; recruits start between 25 and 75, with each point changing the relevant multiplier by 0.4%. Vehicles keep their equipment stats. Older saves use neutral ratings for soldiers recruited before attributes were added.

Select one soldier and open **Weapon issue** in the Squad panel to inspect and assign equipment. Ten firearms are available across trained roles: M1 Garand, M1 Carbine, M1A1 Thompson, STEN, M3 Grease Gun, unscoped M1903 Springfield, Lee–Enfield No. 4 Mk I, M1918A2 BAR, Bren Mk II, and scoped M1903A4 Springfield. Machine gunners choose BAR or Bren; the scoped Springfield requires a sniper. Medics, heavy-weapon crews, and vehicles retain their specialist equipment. British weapons are optional Allied cross-issue, rather than standard U.S. Army issue.

Weapon cards describe cartridge, action, magazine capacity, strengths, and weaknesses, with historical reference links. Game range is in pixels, and base aim is a combat coefficient modified by soldier skill, distance, posture, morale, and cover. Firing cycles abstract aimed fire and magazine changes; historical magazine capacities are descriptive. Issuing costs 2–8 points, takes three seconds without firing or throwing, preserves personal attributes and upgrades, and is saved with the soldier.

Recruitment now opens a **Prepare soldier** screen when you choose a role in the Army tab. The battle pauses while you choose a compatible firearm, posture, and fire order. The screen shows the role’s included kit, combat stats, and full point cost. Standard weapons are included; alternative weapons add their usual costs. Specialist roles retain their equipment. Confirm to choose a southern deployment position; points and the soldier’s random attributes are committed only on a valid placement. Cancel or Escape leaves points untouched. Recruits arrive with standard upgrade levels; weapon upgrades can be purchased in the field. The complete build survives saves and sector changes. The first three living soldiers in a role cost its base recruit price; each further living copy adds 10% of the base cost, up to 1.5×. The Army tab and Prepare soldier screen show the current price and any duplicate-role surcharge.

Run locally with `npm install` and `npm run dev`. Validate with `npm run build`, `npm test`, and `npm run test:e2e`. Install browser test runtimes once with `npx playwright install chromium firefox`. The balance tests exercise complete fifteen-wave sectors; generated-map sweeps have longer time budgets than individual rule tests.

Weapon issue orders require a living Supply Officer to deliver the firearm and its ammunition to the soldier. The soldier keeps their current weapon while waiting; points are spent at handover, followed by a three-second weapon change. A delivery waits if points are no longer available. Giving the assigned supplier a replacement order cancels the delivery without a charge.

During lulls between waves, every friendly infantry soldier whose morale or stamina is low automatically asks the Supply Officer for one of five comforts: cigarettes, coffee, a poncho, food or chocolate. The officer walks to the soldier and hands it over, raising morale and stamina. These errands share the Supply Officer's queue with ammunition deliveries, survive save/Continue, and are disabled when Resupply is set to Manual. Each Supply Officer carries a finite stock of field crates (20 at map start, maximum 30): each handover and forward supply setup spends one, wave clears add 5, and radioed rations add 5. In rain or snow, soldiers without a poncho ask for one immediately, including during active combat, even when their morale and stamina are full; the Supply Officer still dispatches comfort errands only during lulls, so the request waits until the fighting stops.

Weather exposure builds while infantry stay unsheltered in rain, snow or fog. High exposure drains morale and stamina; weather shelters, buildings, trenches, bunkers, mortar pits, campfires and ponchos shelter soldiers and restore exposure. Shelters can be placed over sandbags or a trench to combine weather protection with fighting cover. Sandbags and trenches now have health, taking damage from blasts, enemy vehicles and sapper charges; engineers can repair damaged fortifications alongside buildings. Player artillery and mortar fire exposes the battery for 12 seconds, doubling the Axis barrage chance and tightening its scatter.

Grenadiers cost 9 points and carry six rifle grenades with 340px range and a seven-second base reload. Their rounds arc over cover and explode on arrival; nearby friendly soldiers can be hit. Flamethrower Operators cost 12 points and carry twelve fuel bursts, sweeping a 40-degree cone within 110px every 2.5 seconds. Flames bypass infantry cover protection, suppress survivors, and deal little damage to armor; solid obstacles and smoke block the stream. Both roles switch to an M1 Garand when empty; flamethrower operators also use the rifle for interior fighting. Request rifle grenades or fuel from the roster context menu, or use a Supply Officer’s forward supply position. Their ammunition, upgrades, and posture survive saves; sector transitions restock their kit.
