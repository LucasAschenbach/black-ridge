# Sector 07 field guide

[Back to Black Ridge](../README.md)

## Solo matches

Choose a fixed operator and a mode. In Elimination, choose enemy count (4, 6 or 8), difficulty and optional two- or five-minute clock. Clear the sector before the clock runs out. Match choices persist locally and each combination has its own best score. Escape pauses a match. Resume continues it and Back to lobby ends the run.

In **Hardpoint**, you and three bots face four opponents. Hold the marked circle without opponents inside to earn one team point per second. The zone moves every minute. Reach 150 points first or lead after five minutes. Equal displayed scores at time are a draw. Everyone returns after three seconds. Cyan chevrons identify teammates. Hold Tab for a live leaderboard and sector map. The clock keeps running. On Regular and Veteran, opponents appear on the map when spotted or briefly after firing. Recruit keeps all enemies visible. Every second of personal uncontested control adds 10 points. Completed matches add your personal score to local XP, with a rank every 2,000 XP.

## Operators

| Operator | Primary | Secondary | Health | Speed |
| --- | --- | --- | --- | --- |
| Rook | AR–7 automatic, 30 rounds | Onyx–8, 8 rounds | 100 | 100% |
| Flux | VX–9 automatic, 36 rounds | K–15, 15 rounds | 85 | 116% |
| Vale | S–12 semi-automatic, 12 rounds, magnified view | K–15, 15 rounds | 110 | 94% |
| Flint | B–6 pump shotgun, 6 rounds | K–15, 15 rounds | 105 | 98% |

Each loadout has its own accuracy, focus speed, recoil and distance curve. Rook’s first three shots stay grouped. Automatic spread resets after a 225 ms gap. Flux loses less accuracy while moving but loses damage sooner. Vale builds focus while stationary in scope. A closed green ring means a hit will clear a full-health bot. Moving or firing resets focus. Flint can clear a nearby bot with five of nine pellets, with a steep damage drop outside close quarters.

A tap during a sprint brings the weapon up and fires as it reaches the aim line. From a full sprint that takes about a tenth of a second. You can keep moving, with the usual movement spread.

The B–6 loads one shell at a time. The first reach adds 0.18 seconds to the regular 0.36-second cycle. A single-shell top-up takes 0.54 seconds and all six take 2.34 seconds. The counter updates as each shell seats.

Press reload again or switch weapons to stop. If you have a shell loaded, you can also aim or fire to interrupt. If you tap fire while loading from empty, Flint seats one shell and fires once. You keep every shell already seated.

## Weapon checks

Press **B** or **D-pad up** for the **Field kit**. Choose a part by clicking its picture or cycle the muzzle, rail and optic with **1**, **2** and **3**. On a controller, move up or down to switch slots and left or right to try parts. Use **R** or **Y** to restore the current weapon's stock parts. **B** on the keyboard or **A** on the controller brings the gun back up. You can keep moving with **WASD** or the left stick. Take cover before making changes. Both the match clock and the bots stay active. Pistols have their own rail choices, including a ballast and a laser.

With iron sights, place the **top of the front post** on the target and let the rear sight settle. Irons keep the most movement speed while aiming. A 1× holographic or reflex sight comes up slightly faster and gives you a bright dot, at a small cost to movement. The 2× prism takes longer to raise and shows more detail at distance.

All weapons share the same view of the yard while aiming. Only the image inside the lens gets magnified. Vale’s S–12 starts at 3×, with a faster 2× converter and a slower 4.5× extender. A dark crescent moves across the glass on quick turns and clears as the weapon settles.

Press **I** or **D-pad down** to inspect your weapon. Vale turns the scope collar, Flint checks the foregrip and Onyx has a short slide check. When you stand still, a longer inspection alternates with a quick grip or magazine check. Automatic checks stop when an opponent comes into view. Moving, aiming, firing, reloading or taking a hit interrupts any check. These gestures cost no ammunition and add no delay to firing.

## Sound and camera

Below 55% health, a heartbeat and synchronized screen edges intensify as health drops. Nearby actors have directional exertion, injury and fall sounds. Listen for reloads and the change in echoes between the open yard and the turbine hall. Run `node tools/audio.test.mjs` with the game server running to check the mix in Chrome.

The [model credits](../public/credits.html) cover both new sidearms. Run `node tools/sidearms.mjs` with Vite on port 5173 to test every operator and save first-person captures in `/tmp`.

Bots follow individual patrol routes, respond to nearby noise, react after sustained visual contact and investigate remembered locations. Difficulty changes reaction delay, accuracy and action frequency. The HUD always shows the same square map, match progress, compass, health and ammunition. In Settings, Spherical projection wraps it around an eye-centered sphere and Independent HUD movement adds inertia and stride motion. Both switches default to off and are independent of Body camera. Subtle camera roll and a wider view are on by default. Select Immersive for a stronger effect, or Off to disable it. High graphics adds optical distortion, peripheral color separation and optional motion blur. Aiming fades out the lens effect. The visor projects two instrument strips in WebGL and leaves the reticle fixed at the optical center.

Footsteps vary with pace and the road wetness sampled at contact. The raised Freight floor stays dry. Indoor surfaces have short stereo reflections, and distant or obstructed footfalls are attenuated. The mix includes six boot takes, six water recordings, gear movement and exertion after running or taking damage. The player has 24 complete breath cycles across four exertion levels and a recorded cough. Nearby actors draw from 11 separate clips. The [recording credits](../public/credits.html) identify the CC0 sources. The [Barlow Condensed font license](../public/fonts/OFL.txt) accompanies the bundled fonts.

## Preferences and map

The Settings menu saves mouse sensitivity, aim sensitivity, vertical field of view, volume and graphics preferences locally. Each elimination restores half a magazine to reserves. Health recovers after four seconds without damage.

To reduce heat while keeping the same picture detail, choose **Settings → Graphics → Frame limit → 30 FPS**. The game still processes inputs on every browser frame. Motion looks less smooth and a new input can take longer to appear. The default limit is 60 FPS on desktop and 30 FPS on phones. **Display refresh** follows the screen on faster displays.

**F3** toggles the performance overlay for the current session. Save a preference under **Settings → Graphics → Performance overlay**. The local range starts with the overlay on and music muted.

- FPS, average frame time and the 95th percentile (P95) cover the last second of rendered frames. The graph shows three seconds, with guides for 60 and 30 FPS.
- **Submit** measures time spent preparing and submitting the render. **GPU** shows a recent hardware timer sample when available. Otherwise **Peak** gives the longest frame interval on the graph.
- Draw calls and triangles include all render passes. **World** shows the scene resolution relative to the output dimensions. **Periphery 50%** applies only to the scene outside Vale’s lens.

In the local range, **F2 → Render view** opens the [renderer diagnostics](engine.md#inspect-a-frame-in-the-local-range). Use **←** and **→** to cycle views. **F4** toggles between normal lighting and the last view, starting with Triangles. **H** hides or shows the weapon while inspecting.

**Mobile → Auto** limits the output to 1280 pixels on the long edge and 600 on the short edge. When frames repeatedly run late, it can reduce the world resolution independently of the weapon, scope and HUD. Mobile also works on laptops. Reload once after changing to or from Mobile to switch the texture pack and shadow atlas. [Touch controls](mobile.md#what-changes-on-a-phone) stay aligned with the map and ammo counter, so the two visor effects are unavailable on phones.

For maximum clarity at the displayed size, use **High → Auto**. On a high-density screen, **Native** can raise that size further, up to the 4K pixel budget. If turns feel slow, try **High → Adaptive**. It can reduce world resolution while keeping your weapon, scope and HUD sharp. Choose **Motion blur → Off** for crisp camera turns.

High graphics adds contact shadows, reflections on wet surfaces, light shafts, bloom and film grain. When aiming, the sight and centre of the target stay sharp while nearby metal and the edge of the view soften. Opening the Field kit shifts focus onto the weapon. Balanced and Performance skip this depth-of-field effect. Personal best scores are saved for completed missions in the current browser.

Jump while moving toward low, narrow cover to vault it when the far side is clear. To climb onto it, stop against the edge and jump. You can start a jump a little early and catch a ledge on approach. Wide crates and taller ledges need room for your feet and clearance overhead.

West Transfer extends the western boundary by 12 m. Follow the north or south route around Freight Hall to reach the pipe gantry. It hosts the fourth Hardpoint. The central crane lane connects to Freight Hall on the west and Turbine Hall on the east. Both warehouses have north and south doors plus a side opening onto the yard. The east gate in Turbine Hall opens onto a 24 m spillway with exits to the north and south. The overhead maintenance bridges are scenery. Crouching behind low cover obstructs enemy sight lines. You can step across the low forks of parked lifts. Shots can pass through their open cabs.
