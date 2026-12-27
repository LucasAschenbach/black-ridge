<div align="center">
  <h1><img src="docs/images/black-ridge.svg" width="480" alt="Black Ridge"></h1>
  <p><strong>BROWSER FPS / DESKTOP + MOBILE</strong></p>
  <p>
    <a href="https://black-ridge-sector-07.floralteal256.chatgpt.site/"><strong>Play ↗</strong></a>
    · <a href="#phone">Mobile</a>
    · <a href="#private-matches">Rooms</a>
    · <a href="#controls">Controls</a>
    · <a href="#quick-start">Setup</a>
  </p>
</div>

Play solo against bots or invite up to seven friends to **Sector 07**, a rain-soaked freight yard. Black Ridge requires a browser with WebGL&nbsp;2.

[![Rook and three teammates pushing toward Crane Lane in Hardpoint](docs/images/sector-07.jpg)](https://black-ridge-sector-07.floralteal256.chatgpt.site/)

Choose **Solo**, pick an operator and a mode, then hit **Deploy**. Private rooms support 4v4 team modes and Free For All.

| Mode | Objective |
| --- | --- |
| Elimination (solo only) | Defeat 4, 6 or 8 bots in one life. |
| Team Deathmatch | Score one point per elimination for your team. |
| Domination | Capture flags. Each uncontested flag scores every three seconds. |
| Hardpoint | Hold the zone uncontested to score every second. It moves every minute. |
| Free For All | Reach the kill limit or lead when time runs out. |

**Rook** fires tight bursts, **Flux** stays accurate on the move, **Vale** covers long sightlines and **Flint** carries a pump shotgun. [Compare loadouts](docs/field-guide.md#operators)

<p align="center">
  <a href="docs/images/operators.jpg"><img src="docs/images/operators.jpg" width="49%" alt="Flux selected in the Hardpoint lobby with all five modes visible"></a>
  <a href="docs/images/mobile.jpg"><img src="docs/images/mobile.jpg" width="49%" alt="Vale aiming through the S–12 scope with touch controls in landscape"></a>
</p>

<a name="phone"></a>
<h2><img src="docs/images/play-on-a-phone.svg" height="20" alt="Play on a phone"></h2>

[Open the game](https://black-ridge-sector-07.floralteal256.chatgpt.site/) and turn your phone sideways. Tap **Deploy** while the map loads to start as soon as it’s ready. The game requests full screen where supported.

- Move with your left thumb. Push past the ring to sprint. Drag on the right to look or drag **Fire** to track a target while shooting.
- Tap the crosshair to aim and use the arrows to lean. Tap ammo to swap weapons or hold to inspect. Hold crouch to go prone.
- Tap the minimap for scores or the briefcase for attachments.
- On iPhone, choose **Share → Add to Home Screen** in Safari. Leave **Open as Web App** on and launch from the icon to hide the toolbar.
- Phones default to **30 FPS**. To reduce GPU load, turn off **Volumetric light** in **Settings → Game → Graphics**. [Mobile guide](docs/mobile.md)

<a name="private-matches"></a>
<h2><img src="docs/images/private-matches.svg" height="20" alt="Private matches"></h2>

1. Choose **Multiplayer → Host room**, enter a callsign and select **Create room**.
2. Select **Copy invite** and send the link. Friends can also use **Join with code**.
3. Pick operators and, in team modes, choose a side. The host sets the rules and can fill empty slots with bots.
4. Guests select **Ready**, then the host selects **Start match**.

Switch operators under **Next respawn** in the match menu. If you disconnect, the room holds your seat for 30 seconds. Late arrivals join the next round.

<a name="controls"></a>
<h2><img src="docs/images/controls.svg" height="20" alt="Controls"></h2>

Open **Settings → Controls** for layouts and sensitivity. Press a button to activate a connected controller. Take cover before changing attachments in the [field kit](docs/field-guide.md#weapon-checks). The match keeps running.

<details>
<summary><strong>Keyboard, mouse and controller bindings</strong></summary>

| Action | Keys & mouse | Xbox / PlayStation |
| --- | --- | --- |
| Move / look | WASD / mouse | Left / right stick |
| Sprint | Shift | L3 |
| Jump or vault | Space | A / × |
| Crouch or slide | C or Ctrl | B / ○ |
| Go prone | Z | R3 |
| Aim | Right click | LT / L2 |
| Fire | Left click | RT / R2 |
| Lean | Q / E | LB / RB or L1 / R1 |
| Reload | R | X / □ |
| Swap weapon | 1, 2 or wheel | Y / △ |
| Inspect | I | D-pad down |
| Field kit | B | D-pad up |
| Map and scores | Hold Tab | Hold View / Create |
| Match menu | Esc | Menu / Options |

</details>

<a name="quick-start"></a>
<h2><img src="docs/images/quick-start.svg" height="20" alt="Quick start"></h2>

Use **Node.js 22.12+** and npm. The checkout includes the game assets.

```sh
git clone https://github.com/LucasAschenbach/black-ridge.git
cd black-ridge
npm ci
npm run dev
```

Open [127.0.0.1:5173](http://127.0.0.1:5173). Press **F2** in the solo lobby for the [test range and editor](docs/development.md#test-range-and-editor).

- For local multiplayer, run `npm run server` in a second terminal.
- On trusted Wi-Fi, run `npm run lan` on the host and open the printed **Network lobby** address on each device.
- `npm run verify` runs the unit tests and builds the production client in `dist/`.

<a name="under-the-hood"></a>
<h2><img src="docs/images/under-the-hood.svg" height="20" alt="Under the hood"></h2>

The **Three.js** renderer combines baked lighting, volumetric sunlight and reflections. On mobile, Auto can lower the world resolution while keeping the weapon and sights sharp. The **Colyseus** server runs at 60 Hz and sends 20 snapshots per second.

[Development and hosting](docs/development.md) · [Engine](docs/engine.md) · [Field guide](docs/field-guide.md) · [Recordings](docs/recordings.md) · [Credits](docs/assets.md) · [Black Ridge Vector](docs/assets.md#black-ridge-vector) · [Barlow license](public/fonts/OFL.txt)

**[License](LICENSE.txt)** · You can reuse original code, assets and documentation commercially or noncommercially. When sharing or hosting your work, include a credit like the one below. [Third-party terms](docs/assets.md) still apply.

> Includes work from Black Ridge by Lucas Aschenbach · <https://github.com/LucasAschenbach/black-ridge>
