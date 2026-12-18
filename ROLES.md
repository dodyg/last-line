# Roles and specialist abilities

The recruitment roster contains eighteen friendly roles. Thirteen enemy archetypes appear in waves; specialist archetypes replace ordinary attackers without changing total authored wave sizes.

| Friendly role | Cost | Behavior |
| --- | ---: | --- |
| Rifleman | 4 | M1 Garand rifleman. Carries four fragmentation grenades and smoke grenades. |
| Machine Gunner | 7 | M1918A2 BAR automatic rifle. Slower movement and strong suppression. Can use the area suppression command. |
| Medic | 6 | Unarmed. Heals wounded infantry for 25 health within 42 pixels every 3 seconds and seeks casualties within 190 pixels. Does not treat vehicles. |
| Supply Officer | 6 | M1 Garand and a finite stock of field supply crates. Refills grenades, bazooka rockets, mortar bombs, rifle grenades and flamethrower fuel, and distributes comfort items during lulls. |
| Anti-Tank | 8 | M1A1 Bazooka with four rockets plus an M1 Garand. Automatically saves rockets for vehicles and uses the Garand against infantry. A Supply Officer refill restores rockets. |
| Sniper | 10 | M1903A4 Springfield sniper rifle. Long-range and precise against infantry; more accurate by day and less accurate at night unless the target is illuminated. Prefers Observation Post contacts when acquiring targets. |
| Engineer | 6 | STEN submachine gun. Builds sandbags, trenches, weather shelters, bunkers, mortar pits, barbed wire and pontoon bridges; lays AP and AT mines and plants satchel charges; repairs nearby buildings and fortifications. |
| Radio Engineer | 6 | STEN submachine gun and field radio. The only role that can call artillery strikes and air support, and must be alive and unpinned. |
| Officer | 10 | M1 Garand. Improves morale and suppression recovery for nearby soldiers within 140 pixels and can use Rally. |
| Mortarman | 10 | M2 60 mm mortar with six bombs and an M1 Garand when empty. Fires every 16 seconds while stationary; a mortar pit improves protection and reload time. Automatic fire avoids targets with friendlies in the blast area. |
| Machine Gun Truck | 25 | Open-bed truck with a crew-served M1919 machine gun. Travelling twice as fast on roads and can fire while moving at reduced accuracy, but is vulnerable to all fire. |
| Jeep Transport | 16 | Fast unarmed open-top Jeep that carries up to four friendly infantry. Select the Jeep and choose Set Jeep route to place 2–4 zones, numbered D1–D4 in placement order. Every zone is both a pickup and drop-off stop. Choose a soldier's drop-off from the dropdown—no extra confirmation needed. The Jeep loops continuously through all zones without stopping, letting soldiers with a drop-off selected hop on inside any route zone and unloading riders inside their numbered zone as it passes. Manual Load nearby infantry, Board Jeep, Unload passengers, and Clear Jeep route remain available. Moves faster than infantry on open ground and gains 50% road speed. |
| Scout | 6 | M1 Carbine. Spots concealed enemies within 420 pixels when terrain, weather, light and smoke permit. Observed mortar targets receive half the normal scatter. An Observation Post guides mortar and sniper target selection. |
| Heavy Machine Gun Crew | 12 | Tripod M1919 with sustained suppression. Packs for 2 seconds, deploys for 3 seconds and covers a 70-degree arc. Automatically traverses and redeploys for targets outside that arc. |
| Assault Infantry | 8 | Thompson SMG, six fragmentation grenades and smoke grenades. Can approach, clear and garrison hostile buildings in close combat. Vulnerable in the open. |
| Anti-Tank Gun Crew | 18 | 57 mm gun prioritizing vehicles. Packs for 3 seconds, deploys for 4 seconds and covers a 50-degree arc. Slow traverse; cannot run or garrison. |
| Grenadier | 9 | Six rifle grenades with 340-pixel range that arc over cover. Prefers clustered or sheltered targets and avoids automatic fire with friendlies in the blast area. Uses an M1 Garand when empty; a Supply Officer refills rifle grenades. |
| Flamethrower Operator | 12 | Twelve fuel bursts in a 110-pixel cone that ignores infantry cover and suppresses survivors. Prefers infantry over vehicles. Solid obstacles and smoke block the stream. Uses an M1 Garand indoors or when empty; a Supply Officer refills fuel. |

Costs are base prices. The first three living soldiers in a role cost its base price; each further living copy adds 10% of the base cost, up to 1.5×.

Weapon crews deploy automatically when stationary and unpinned. Selected crews show their firing arcs, packing and deployment status. They cannot run or use Run to Gunfire. Smoke and flanking remain effective counters to machine guns. Vehicles and the anti-tank gun crew cannot garrison buildings; heavy machine gun crews can.

| Enemy archetype | Behavior and counter |
| --- | --- |
| Rifle | Standard rifle infantry. Suppress, cover and kill with ordinary fire. |
| Assault | Close-range SMG infantry that can use smoke to close the distance. Keep them at range and suppress them before they reach the line. |
| Machine Gun Team | Halts to deploy an MG 42 and suppress the line. Use smoke, mortars or flank its firing arc. |
| Mortar Team | Fires indirect mortar strikes after setup when a living enemy has visual contact. Disperse after the warning marker and eliminate spotters or the crew. |
| Observer | Enables German artillery observation. Eliminate observers to remove the battery's spotting. |
| Sharpshooter | Prefers support troops, holds at long range and is harder to detect until firing. Shots expose it for 4 seconds. Scouts, flares and close patrols reveal it. |
| Anti-Tank Infantry | Hunts friendly vehicles and spends 2 seconds aiming before launching a Panzerschreck rocket. Movement, pinning or a new target interrupts aiming. Screen trucks with infantry. |
| Field Officer | Boosts nearby enemy morale recovery and helps them recover from pinning. Eliminate the officer to remove that support. |
| Infiltrator | Chooses a flank, favors foliage and avoids defenders and flare light. Bypasses distant troops without firing; fights when intercepted nearby. Use scouts and patrols to detect gaps being exploited. |
| Sapper | Approaches a fortification or building and plants a demolition charge with a timed fuse. Pin or eliminate the sapper before planting finishes; once armed, the charge detonates independently. |
| Troop Transport | Fast road vehicle that unloads up to six troops near the defensive line. Intercept it before it drops its passengers. |
| Armored Vehicle | Tank cannon and machine gun, immune to suppression. Use anti-tank rockets, anti-tank guns and mines; disabled crews can bail out. |
| Machine Gun Truck | Fast road vehicle with a mounted MG 42. Dangerous to infantry, but vulnerable to all fire. |

New roles retain existing morale, terrain, personal weapon upgrades, experience and casualty systems. Their deployment, detection, aiming and building-clearing state is included in validated saves. Enemy specialist archetypes remain in the final wave and endless-wave composition.

## Field abilities

Select one specialist in the Squad panel to use its field command. Movement cancels an established duty. Duties, cooldowns, remaining stock, and scout reports survive saving and reloading; positional duties are cleared when soldiers leave the sector.

| Role | Command | Tradeoff |
| --- | --- | --- |
| Officer | Rally within 160px for 12 seconds; 45-second cooldown | Must remain stationary and unpinned. Improves morale and suppression recovery without guaranteeing recovery under overwhelming fire. |
| Scout | Observation post: 540px, or 620px from a building position, before visibility modifiers | Holds fire. Friendly mortars prefer observed contacts and rank them by cluster and support value; friendly snipers prefer observed targets when acquiring a new target. Last observed locations fade over 12 seconds and never provide live targeting information. |
| Supply officer | Forward supply: 3 points buy 12 individual grenades, rockets, mortar bombs, rifle grenades, or flamethrower fuel | Supplies one item every 2 seconds within 90px. Cannot run delivery errands while posted; moving abandons the remaining stock. |
| Engineer | Nearby repair queue: damaged standing buildings, sandbags, trenches and bunkers within 160px, most damaged first | 1 point buys 40 health over 4 seconds. Pauses while engaged, suppressed, or constructing. Destroyed buildings cannot be restored. |
| MG / heavy MG | Suppress a marked 55px area for 10 seconds; 20-second cooldown | Suppression-only fire requires visibility, range, and a clear firing arc. Heavy crews must deploy. Smoke, pinning, and movement interrupt fire. |

Wet mud and water impose extra movement and reload penalties; vehicles suffer more than infantry. Ruined building footprints provide ordinary small-arms cover to infantry and slow infantry by 20% and vehicles by 35%. Hover buildings for landmark-specific advice; campaign briefings explain the ground and support options.
