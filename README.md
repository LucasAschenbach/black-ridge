<div align="center">
  <h1><img src="docs/images/black-ridge.svg" width="480" alt="Black Ridge"></h1>
  <p><strong>4v4 &nbsp; / &nbsp; BROWSER FPS</strong></p>
  <p>
    <a href="https://black-ridge-sector-07.floralteal256.chatgpt.site"><strong>Play Black Ridge ↗</strong></a>
    &nbsp; · &nbsp; <a href="#quick-start">Run locally</a>
    &nbsp; · &nbsp; <a href="#private-matches">Host a match</a>
    &nbsp; · &nbsp; <a href="docs/development.md#project-layout">Project layout</a>
    &nbsp; · &nbsp; <a href="docs/engine.md">Engine</a>
  </p>
</div>

[![Hardpoint from the South Apron, looking through the gate toward Crane Lane](docs/images/sector-07.jpg)](https://black-ridge-sector-07.floralteal256.chatgpt.site)

The first point opens under the crane. A minute later it moves into Freight Hall. Cross the wet yard with your team or take the long way through West Transfer.

**Black Ridge** is a first-person shooter for browsers with WebGL 2. Pick one of four operators, start a solo round against bots or invite up to seven friends to a private match. Play with a keyboard and mouse, a standard controller or [touch controls](#phone).

| Freight Hall | Turbine Hall |
| :---: | :---: |
| [![Sunlight cuts through the rafters above the loading aisle and reflects off the wet floor](docs/images/freight-hall.jpg)](docs/images/freight-hall.jpg) | [![Beams of sunlight through the upper windows beside turbine 04](docs/images/turbine-hall.jpg)](docs/images/turbine-hall.jpg) |

| Mode | Players | Objective |
| :--- | :--- | :--- |
| **Elimination** | Solo | Clear the sector against 4, 6 or 8 bots. Add a time limit for a faster round. |
| **Team Deathmatch** | Solo with bots or private 4v4 | Score one point per elimination for your team. |
| **Domination** | Solo with bots or private 4v4 | Capture a flag in three seconds. Each uncontested flag earns a point every three seconds, even after you leave. |
| **Hardpoint** | Solo with bots or private 4v4 | Hold the rotating zone. Each uncontested second earns a point. |
| **Free For All** | Solo with bots or 2–8 private players | Compete individually. Reach the kill limit or lead when time runs out. |

<a name="phone"></a>
## Play on a phone

On a trusted Wi-Fi network, run `npm run lan` on the host after [installing the dependencies](#quick-start). Open the printed **Network lobby** address on the phone and on the host. Keep the host awake and the server running. Press Ctrl+C in the server terminal when finished.

Hold the phone sideways. The game stays in landscape even when the browser is locked upright. Choose an operator and tap **Deploy** while the map loads. Tap again to cancel. On supported phones the first Deploy, Ready or Start match tap requests full screen. To leave or restore it, pause and tap **Full screen**.

On iPhone, open the link in Safari. Tap **… → Share → Add to Home Screen**. Choose **View More** first if needed. Leave **Open as Web App** enabled and tap **Add**. Launch the new icon to play without the Safari toolbar. The game also works in a tab. On other phones, **Settings → Controls → Touch** offers installation when supported.

Use the same address for return visits. The browser can reuse unchanged models, sounds and textures from its cache. The server still needs to be reachable.

Drag on the left to move and push past the ring to sprint. Drag on the right to look. A swipe can start over a button. Tap the crosshair to aim and drag the fire button to track a target while shooting. The app blocks page zoom throughout, including in menus.

| Tap | Action |
|---|---|
| Ammo panel | Switch weapons. Hold to inspect. |
| Minimap | Show the map and scores. Tap again to return. |
| Crouch | Crouch or slide during a sprint. Hold to go prone. |
| Briefcase | Fit a muzzle, optic or rail. Tap **Ready** to return. |
| Pause | Resume, change settings, choose the next operator or leave. |

Phones start at **Mobile · Auto · 30 FPS** with volumetric light on. To reduce graphics load while keeping the same resolution, switch off **Settings → Game → Graphics → Volumetric light**. For more headroom try 540p or 360p. **Settings → Controls → Touch** adjusts look speed, aim speed and button opacity. Motion aiming and replay recording are unavailable on the local HTTP link. Both can run on a supported HTTPS deployment. See the [mobile test notes](docs/mobile.md).

<a name="private-matches"></a>
<h2><img src="docs/images/private-matches.svg" height="20" alt="Private matches"></h2>

1. [Open the game](https://black-ridge-sector-07.floralteal256.chatgpt.site) and select **Multiplayer → Host room**.
2. Enter a callsign, select **Create room**, then **Copy invite**. Friends can also choose **Join with code**.
3. Pick an operator and, in team modes, choose Alpha or Bravo. The host sets the mode, time, score limit, bot fill and difficulty.
4. Guests select **Ready**. Once everyone is ready, the host selects **Start match** to bring everyone into the game together. Changing the rules resets all guests’ readiness. Switching operator or team resets your own.

Press **Escape** to see the live score and clock. Select an operator under **Next respawn** to switch on your next life. Picking your current operator cancels the change.

Friends who join during a match can choose their team and operator in the lobby for the next game. **Escape → Back to lobby** also means sitting out until the next match. If your connection drops during play, the game tries to restore your place for 30 seconds.

The round ends when time or score runs out, everyone returns to the lobby, or the host selects **End match** in the match menu or lobby. Ready up again for a rematch with the same invite. If the host leaves or disconnects, another connected player takes over. Even after everyone leaves, you can reopen the same invite with default rules.

### Local testing

Run `npm run dev` and open the loopback URL. Press **F2** in the solo lobby to enter the range. The tuning panel and range are excluded from production builds and multiplayer. The range has eight stationary targets that respawn after 1.5 seconds. Reload normally. Reserve ammo stays full.

For the player UI, run `VITE_EDITOR=false npm run dev` or set `VITE_EDITOR=false` in `.env.local` and restart Vite. The editor defaults to on for local development. Production builds always exclude it, even with `VITE_EDITOR=true`.

**F2** pauses the test and releases the pointer for editing. Weapon and camera edits apply immediately. Press **F2** or **Playtest** to continue from the same position. **Restart** applies pending map or mode edits to a new round. Use **Lobby** to exit. Tests award no XP or personal records.

The panel saves drafts in this browser. Use **Export** and **Import** for JSON presets. Drafts do not change the shipped defaults.

<details>
<summary><strong>Operator selection</strong> · Rook, Flux, Vale and Flint</summary>

![Black Ridge operator selection, match rules and deployment controls](docs/images/operators.jpg)

[Compare operators, scoring and camera settings](docs/field-guide.md)

</details>

<a name="controls"></a>
<h2><img src="docs/images/controls.svg" height="20" alt="Controls"></h2>

Open **Settings → Controls** to see either layout and adjust mouse and stick sensitivity separately.

Move toward a car or a single crate and press **Space** to climb. Use a lower crate to reach a double stack. Press **Z** or **R3** on solid ground to go prone. Press again to stand.

Spawn protection lasts **2.5 seconds** and ends on your first shot.

| Movement | Action | Match | Action |
| :--- | :--- | :--- | :--- |
| <kbd>W A S D</kbd> | Move | Mouse | Look |
| <kbd>Shift</kbd> | Sprint forward | Left / right click | Fire / aim |
| <kbd>C</kbd> or <kbd>Ctrl</kbd> | Crouch or slide during a sprint | <kbd>R</kbd> | Reload |
| <kbd>Z</kbd> | Toggle prone | <kbd>1</kbd> / <kbd>2</kbd> or wheel | Switch slots |
| <kbd>Space</kbd> | Jump, vault or climb | <kbd>Tab</kbd> | Hold for map and standings |
| <kbd>Q</kbd> / <kbd>E</kbd> | Lean left / right | <kbd>Esc</kbd> | Pause or release mouse |

Open the **Field kit** with <kbd>B</kbd> to change the muzzle, rail and optic on the weapon in your hands. Cycle the three slots with <kbd>1</kbd>–<kbd>3</kbd>, reset with <kbd>R</kbd> and close with <kbd>B</kbd>. Find cover first. Both solo and online matches keep running while you fit parts.

![Field kit at eye level in the South Apron, showing the AR-7 with a port brake, balance weight and prism sight](docs/images/field-kit.jpg)

Press <kbd>I</kbd> to inspect the equipped weapon. When you stand still with no opponents in view, operators occasionally check the weapon on their own. Move, aim or fire to interrupt the animation.

### Controller

Press a button on a standard Xbox or PlayStation controller while the game tab is focused. Navigate with the D-pad, confirm with A / Cross, and deploy or pause with Menu / Options.

| Control | Action |
| --- | --- |
| Left stick / right stick | Move / look |
| L3 / R3 | Sprint / toggle prone |
| A / Cross · B / Circle | Jump, vault or climb · crouch or slide |
| X / Square · Y / Triangle | Reload · swap slots |
| LT / L2 · RT / R2 | Aim · fire |
| LB / L1 · RB / R1 | Lean left · lean right |
| D-pad down | Inspect weapon |
| D-pad up | Field kit · navigate with the D-pad, reset with Y, return with A |
| View / Share | Hold for map and standings |

Solo movement uses analog speed. Multiplayer uses eight directions.

<a name="quick-start"></a>
<h2><img src="docs/images/quick-start.svg" height="20" alt="Quick start"></h2>

Use **Node.js 22.12+** and npm. The models, textures, baked lighting and music are included in the checkout.

```sh
git clone https://github.com/LucasAschenbach/black-ridge.git
cd black-ridge
npm ci
npm run dev
```

Open [127.0.0.1:5173](http://127.0.0.1:5173). Solo modes work immediately. For multiplayer, run `npm run server` in a second terminal. To play on a trusted local network, use `npm run lan` and open the printed network address before creating an invite.

<a name="under-the-hood"></a>
<h2><img src="docs/images/under-the-hood.svg" height="20" alt="Under the hood"></h2>

The **Three.js** client renders the yard with baked lighting, reflections and an optional curved HUD. The **Colyseus** server advances the match at 60 Hz and sends 20 snapshots per second. Client prediction keeps movement responsive between updates.

**Black Ridge Vector** is the custom all-caps typeface used for the wordmark, headlines and action buttons. [Desktop font](docs/wordmarks/BlackRidgeVector.ttf) · [Webfont](public/fonts/black-ridge-vector.woff2) · [Build instructions](docs/assets.md#black-ridge-vector)

Run `npm run verify` to test the shared simulation and build the production client in `dist/`.

[Architecture, tests and hosting](docs/development.md) · [Field guide](docs/field-guide.md) · [Art and audio credits](docs/assets.md) · [Barlow license](public/fonts/OFL.txt)
