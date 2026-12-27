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

Start with a **1v1** or team up against bots. When the rest of the group arrives, switch to **4v4** or **Free For All** for the next round. The same invite works for every rematch.

- **Hardpoint** — Hold Crane Lane, then race to Freight Hall when the point moves.
- **Domination** — Defend two flags or split up to take all three.
- **Team Deathmatch** — Set the kill limit for a quick race to five or a longer fight to 50.

Cover the yard with Vale’s rifle or rush the halls with Flux’s SMG. Change [attachments](docs/field-guide.md#weapon-checks) mid-match or switch between [four operators](docs/field-guide.md#operators) on respawn.

<p align="center">
  <a href="docs/images/operators.jpg"><img src="docs/images/operators.jpg" width="49%" alt="Flux selected in the Hardpoint lobby with all five modes visible"></a>
  <a href="docs/images/mobile.jpg"><img src="docs/images/mobile.jpg" width="49%" alt="Vale looking across the yard through the S–12 scope on a phone"></a>
</p>

**Playing solo?** Try all four modes against bots, or take on **Elimination**. You get one life to clear Sector 07 of up to eight enemies.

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
