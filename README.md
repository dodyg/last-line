# Last Line


Farm livestock and wild deer wander suitable ground. Nearby gunfire or explosions send them fleeing; blasts can kill them, and larger animals can set off AP mines. Soldiers do not target animals, and AT mines ignore them.
A tactical defense game with persistent squads, destructible terrain, and country campaigns.

Choose a country and a length when starting a new game:

- **Campaign:** 100 secured sectors, with 15 waves per sector.
- **Operation:** three sectors and 13 waves total. Repel three waves and hold a bridgehead or forward position for ten seconds; repel four and hold the next marked position for eight seconds; then repel six and extract the squad. Capture requires an unpinned soldier inside the gold ring and no enemies in the area. Leaving resets the timer.

The battle strip scouts the next wave and lists its composition. **Call wave now** starts the attack immediately and grants 1 supply point per 10 seconds of preparation skipped (rounded up, maximum 3). Call a wave early and hold it without casualties or breakthroughs to earn a **Clean defense** bonus: +1 point, then +2, then +3 per consecutive early, clean wave. A casualty, breakthrough, or waiting out preparation resets the streak. The streak and active-wave tracking survive saves and sector transitions. During combat, the strip shows enemies on the field and still inbound. Toggle **1× / 2× speed** to fast-forward quiet stretches, combat, or the march north; pause stops either speed. New and restored runs begin at normal speed.

March every survivor through the north exit after completing a sector. Leaving early evacuates the squad without earning sector credit. Both lengths support automatic saves, Continue, and endless play after victory.

Click or tap a soldier to select them. A subtle ring at their feet marks selection; hover for their name, role, health, and pinned status. Full identification stays in the squad roster and selected-unit panel. Right-click a destination to walk, or double right-click to run. Shift-click adds or removes soldiers from the selection. **Cancel** or Escape cancels targeting. Restart asks for confirmation before replacing the current run.

**Plan (P)** freezes the clock for squad orders. Select one squad, give it a route, then repeat with another. **Execute** or P releases their first orders on the same simulation tick. **Discard** restores the earlier queue. Space still opens the inspection pause menu. Resume live play before recruiting, buying supplies or using support.

- Open **Tactics** to choose Compact, Line, Column, Wedge or Spread. Green dots preview reachable formation slots. Dashed lines connect order destinations. Soldiers find their own paths around obstacles when each order starts.
- **Shift + right-click** adds a waypoint. On touchscreens use **+ Waypoint** and tap the field. A plain move replaces the selected soldiers’ remaining route. Click a pending move in the list to relocate it, or × to remove it. A squad waits for its moving members before starting the next waypoint. Queue up to 48 steps across the field.
- Pick a behavior or posture before a route to apply it immediately on execution, or after a route to apply it on arrival. The behavior choices depend on the selected roles.
- **Ctrl + 1–9** assigns the selection to a group. Press its number to recall it. Touch users can tap **Assign** and a group number. Assign an empty selection to clear a group.
- **Set fallback** marks a shared destination for the current selection. **Fall back** sends each selected soldier to their assigned point.
- During a non-compact group move, soldiers gain 4% movement speed within 52 pixels of a teammate and lose 6% when their nearest teammate is over 105 pixels away. Compact and individual moves keep their usual pace.

Plans, pending steps, cohesion groups, control groups and fallback markers are local to the current sector and session. Save/Continue preserves active movement through the existing unit path system.

**Map** opens a clickable overview. Select a blue dot or tap the map to center the camera. Amber contacts fade over eight seconds. The overlay menu estimates visibility from the selected observers, highlights nearby cover, or shows morale and stamina bars. Click a pinned or wounded alert to focus that soldier. While planning or aiming a move, the travel hint estimates the lead soldier’s time and stamina using their current footing. Ground overlays are approximate and routes can change.

**Tactics → Squad autonomy** controls automatic medic and supply calls for this sector. Keep the veteran defaults, allow everyone, or request help manually. Lowest HP prioritizes waiting casualties without interrupting treatment. Enable Regroup for idle members of numbered groups. An officer leads, followed by the most experienced survivor. Set a fallback point and choose an HP threshold for automatic withdrawal. Movement, queued routes and assigned duties take precedence.

**Wave styles** appear on the field map. The opening wave uses Classic behavior. Later waves rotate between Rally (group arrivals and village checkpoints), Rush (shorter routes and faster arrivals) and Split (alternating lanes and crossing checkpoints). New paths use the remaining buildings and crossings. Low line integrity gives you more time between arrivals. Wave size, rewards and unit stats stay unchanged.

Each soldier has persistent attributes, visible under **Attributes** in the selected-unit panel: strength improves stamina recovery, agility improves reload speed, speed affects movement, stealth reduces detection range while concealed, marksmanship modifies role aim skill, endurance extends running time, and resolve speeds suppression recovery. Ratings use a 1–100 scale with 50 as average; recruits start between 25 and 75, with each point changing the relevant multiplier by 0.4%. Vehicles keep their equipment stats. Older saves use neutral ratings for soldiers recruited before attributes were added.

Select one soldier and open **Weapon issue** in the Squad panel to inspect and assign equipment. Ten firearms are available across trained roles: M1 Garand, M1 Carbine, M1A1 Thompson, STEN, M3 Grease Gun, unscoped M1903 Springfield, Lee–Enfield No. 4 Mk I, M1918A2 BAR, Bren Mk II, and scoped M1903A4 Springfield. Machine gunners choose BAR or Bren; the scoped Springfield requires a sniper. Medics, heavy-weapon crews, and vehicles retain their specialist equipment. British weapons are optional Allied cross-issue, rather than standard U.S. Army issue.

Weapon cards describe cartridge, action, magazine capacity, strengths, and weaknesses, with historical reference links. Game range is in pixels, and base aim is a combat coefficient modified by soldier skill, distance, posture, morale, and cover. Firing cycles abstract aimed fire and magazine changes; historical magazine capacities are descriptive. Issuing costs 2–8 points, takes three seconds without firing or throwing, preserves personal attributes and upgrades, and is saved with the soldier.

Recruitment now opens a **Prepare soldier** screen when you choose a role in the Army tab. The battle pauses while you choose a compatible firearm, posture, and fire order. The screen shows the role’s included kit, combat stats, and full point cost. Standard weapons are included; alternative weapons add their usual costs. Specialist roles retain their equipment. Confirm to choose a southern deployment position; points and the soldier’s random attributes are committed only on a valid placement. Cancel or Escape leaves points untouched. Recruits arrive with standard upgrade levels; weapon upgrades can be purchased in the field. The complete build survives saves and sector changes.

Run locally with `npm install` and `npm run dev`. Validate with `npm run build`, `npm test`, and `npm run test:e2e`. Install browser test runtimes once with `npx playwright install chromium firefox`. The balance tests exercise complete fifteen-wave sectors; generated-map sweeps have longer time budgets than individual rule tests.

Weapon issue orders require a living Supply Officer to deliver the firearm and its ammunition to the soldier. The soldier keeps their current weapon while waiting; points are spent at handover, followed by a three-second weapon change. A delivery waits if points are no longer available. Giving the assigned supplier a replacement order cancels the delivery without a charge.

Grenadiers cost 9 points and carry six rifle grenades with 340px range and a seven-second base reload. Their rounds arc over cover and explode on arrival; nearby friendly soldiers can be hit. Flamethrower Operators cost 12 points and carry twelve fuel bursts, sweeping a 40-degree cone within 110px every 2.5 seconds. Flames bypass infantry cover protection, suppress survivors, and deal little damage to armor; solid obstacles and smoke block the stream. Both roles switch to an M1 Garand when empty; flamethrower operators also use the rifle for interior fighting. Request rifle grenades or fuel from the roster context menu, or use a Supply Officer’s forward supply position. Their ammunition, upgrades, and posture survive saves; sector transitions restock their kit.
