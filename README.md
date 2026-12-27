<div align="center">
  <h1><img src="docs/images/black-ridge.svg" width="480" alt="Black Ridge"></h1>
  <p><strong>BROWSER FPS / DESKTOP + MOBILE</strong></p>
  <p>
    <a href="https://black-ridge-sector-07.floralteal256.chatgpt.site/"><strong>Play now ↗</strong></a>
    · <a href="#private-matches">Matches</a>
    · <a href="#quick-start">Run locally</a>
  </p>
</div>

**From group chat to a private match in about 30 seconds.** Create a room in **Multiplayer** and share the invite link with up to seven friends. Everyone can play together from a phone or computer. No install or sign-up. The first load can take longer.

[![Rook and three teammates pushing toward Crane Lane in Hardpoint](docs/images/sector-07.jpg)](https://black-ridge-sector-07.floralteal256.chatgpt.site/)

<a name="private-matches"></a>
<h2><img src="docs/images/private-matches.svg" height="20" alt="Private matches"></h2>

Start with a **1v1** or team up and let bots fill the remaining spots. The host sets the clock, score limit and bot difficulty. When the rest of the group arrives, split into **4v4** for the next round. The same invite works for every rematch.

<p align="center">
  <a href="docs/images/operators.jpg"><img src="docs/images/operators.jpg" width="49%" alt="Flux selected in the Hardpoint lobby with all five modes visible"></a>
  <a href="docs/images/mobile.jpg"><img src="docs/images/mobile.jpg" width="49%" alt="Vale looking across the yard through the S–12 scope on a phone"></a>
</p>

**Sector 07** is a rain-soaked freight yard. Cross Crane Lane between the two warehouses, or slip out through Turbine Hall and follow the spillway around the fight.

- **Hardpoint** — Hold Crane Lane, then race to Freight Hall. The point moves every minute.
- **Domination** — Defend two flags or split up to take all three.
- **Team Deathmatch** — Set the kill limit for a quick race to five or a longer fight to 50.
- **Free For All** — Go up against everyone in the room. First to the kill limit wins.

<p align="center">
  <a href="docs/images/turbine-hall.jpg"><img src="docs/images/turbine-hall.jpg" width="49%" alt="Sunlight on the wet floor beside the generator in Turbine Hall"></a>
  <a href="docs/images/rook-field-kit.jpg"><img src="docs/images/rook-field-kit.jpg" width="49%" alt="Rook’s field kit with muzzle, rail and optic choices for the AR–7"></a>
</p>

**Pick your [operator](docs/field-guide.md#operators).** Cover the yard with Vale’s scoped rifle, rush the halls with Flux’s SMG, hold a doorway with Flint’s shotgun or fire short bursts with Rook’s rifle. Switch operators on respawn or duck behind cover to change [attachments](docs/field-guide.md#weapon-checks) while the match continues.

**Playing solo?** Try all four modes against bots, or take on **Elimination**. You get one life to clear Sector 07 of four, six or eight enemies. Chase your personal best, then watch a [top-down replay](docs/recordings.md) to see how that last bot got behind you.

<a name="quick-start"></a>
<h2><img src="docs/images/quick-start.svg" height="20" alt="Quick start"></h2>

Run locally with Node.js 22.12+ and npm. The repo includes the game assets.

```sh
npm ci
npm run dev
```

Open [127.0.0.1:5173](http://127.0.0.1:5173) in a WebGL 2 browser. For local multiplayer, run `npm run server` in a second terminal.

[Field guide](docs/field-guide.md) · [Mobile](docs/mobile.md) · [Replays](docs/recordings.md) · [Engine](docs/engine.md) · [Development and hosting](docs/development.md)

**[License](LICENSE.txt)** · You can reuse original code, assets and documentation in commercial and noncommercial projects. Credit Black Ridge when you share or host your work. [Credits and third-party terms](docs/assets.md)

> Includes work from [Black Ridge](https://github.com/LucasAschenbach/black-ridge) by Lucas Aschenbach.
