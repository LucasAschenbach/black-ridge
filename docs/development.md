# Developing Black Ridge

[Back to Black Ridge](../README.md) · [Asset notes](assets.md)

## Run the client and server

Use Node 22.12 or later. Run `npm ci` once. For hot reload, run `npm run dev` on port 5173 and `npm run server` in another terminal on port 2567. Leave `VITE_MULTIPLAYER_URL` unset for local tests.

| Session | How to start | Where to connect |
| --- | --- | --- |
| Solo | `npm run dev` | [Vite](http://127.0.0.1:5173) |
| Private room on one machine | `npm run build && npm run server` | [Local game](http://127.0.0.1:2567) in two browser profiles |
| Private room on a trusted LAN | `npm run lan` | Open the printed **Network lobby** address on the host before copying an invite. The host serves the build and WebSockets on port 2568. |
| Development matchmaking | Both development terminals above | Choose **Local 4v4** under Solo on port 5173. Unused seats go to bots. |

Rooms live in memory. Closing the server ends them. The private room host can change settings between rounds. A disconnected player has a short window to rejoin from the same tab.

## What runs where

- `multiplayer/player.js` runs the same 60 Hz input step on both sides using Motion, the operator roster and the combat profiles. Each authoritative frame acknowledges processed commands. The client restores that state, then replays pending input without replaying presentation effects.
- `multiplayer/simulation.js` runs the shared match rules and bot logic against the collision boxes in `tools/sector07.json`. Server hit tests use stance-adjusted boxes and up to 12 ticks of history. The offline renderer uses mesh intersections, so small edge differences are possible.
- `multiplayer/server.ts` publishes snapshots every third tick (20 Hz). `multiplayer/client.js` buffers remote poses about five ticks behind, interpolates angles and keeps local movement immediate. Do not expose the development server to the internet.

The browser entry point is [main.js](../main.js). [party.js](../multiplayer/party.js) handles invitations and teams. [soundtrack.js](../soundtrack.js) switches between the lobby, closing stretch and results. [menu-sound.js](../menu-sound.js) renders short UI sounds on demand.

## Verification

Run `npm run verify` for the headless unit tests and production build. The browser suites use installed Google Chrome through Playwright. Run them sequentially with the expected ports free of other players.

| Command | Requires | Coverage |
| --- | --- | --- |
| `npm run test:unit` | Node | Gameplay, match rules, audio cues and multiplayer simulation |
| `npm test` | Vite on 5173 | Movement, interactions, lobby and Hardpoint |
| `npm run test:multiplayer` | Vite and local server | Simulation, transport and browser clients |
| `npm run test:private` | Fresh build served on 2567 | Host permissions, invites, reconnects and rematches |
| `npm run simulate -- 100` | Node | 100 seeded bot matches with one JSON report per match |
| `npm run simulate -- --trace 7 2` | Node | Follow bot 2 in seed 7. Each change in behavior or evidence source prints its match time, life, intent, confidence and movement destination. The last line is the match summary. |

## Hosting a separate server

A static deployment serves `dist/`. To enable remote rooms, build the client with `VITE_MULTIPLAYER_URL` set to the public `wss://` endpoint. See [.env.example](../.env.example). Build-time client values are public.

Run `sh multiplayer/stage-server.sh` to create a temporary Docker build context. Build the image from the printed directory. The container starts in cloud mode, requires `GAME_ORIGIN` set to the exact frontend origin, and serves `/health` on `PORT` (default 8080). The [Cloud Run example](../multiplayer/cloud-run.example.yaml) uses a single instance because room state is local. Replace the image, service account and origin before deploying. Keep development servers on trusted networks.

## Art pipeline

### Rebuild the light volume

After structural edits, rebuild both [lighting assets](turbine-lighting.md) using the native baker. Install Chrome and Clang, then run these commands from the project root. The exporter starts a local Vite server and requires the checked-in lighting files to launch the game.

```sh
clang++ -O3 -std=c++17 -pthread tools/hall-bake.cpp -o /tmp/bake-ridge
EXPORT=1 YARD=1 node tools/hall-study.mjs previews/map-bake export-only
/tmp/bake-ridge previews/map-bake/yard.f32 public/lighting.bin --yard
/tmp/bake-ridge previews/map-bake/yard.f32 public/hall.bin
YARD=1 node tools/hall-study.mjs previews/map-after
```

The previous Blender script outputs the legacy volume layout. The current renderer needs the full yard volume and floor chart in one file. Rebuild the fixture samples in `setupLights` when moving the corresponding lights in `site-works.js`.

## Captures

Run `node tools/portrait.mjs` for operator captures. Use `OUT=previews node tools/survey.mjs` for fixed camera views. Add `CLEAN=1` to hide the HUD, operator and bots. With FFmpeg installed, `TOUR=1 node tools/survey.mjs` exports a flythrough and `node preview.mjs` builds a scripted gameplay clip. Files under `previews/` are local outputs.

## Performance and audio checks

With the development server running, use `node tools/profile.mjs` to compare the four projection and movement combinations at 1280×720 in Chrome. The diagnostic repeats a scripted turn with and without scene rendering. It synchronizes the GPU once per batch. The measurements include frame preparation but exclude browser compositing, input and live bot simulation. They are not gameplay FPS.

Use `BENCH=1 RUNS=3 node tools/profile.mjs` to measure scripted turns on the apron and in Freight Hall at High and Balanced. Set `CENSUS=1` to inspect geometry and draw submissions by render pass. Run `node tools/play-profile.mjs` for a separate 12-second live Hardpoint frame timing sample with movement and bots. Browser scheduling and the display refresh rate affect the live result.

Run `node tools/rendering.test.mjs` to check restoration of the sun depth buffer and instanced props. Static level geometry and the sun must stay fixed after the lobby capture. Put moving shadow casters under the actor scene and include their bounds in the shadow restoration pass. Only stationary instance batches belong in the visibility cache.

`node tools/audio.test.mjs` renders isolated effects in a stereo offline context and checks levels, decoding and panning. `node tools/sound-preview.mjs` uses FFmpeg to export a scripted sound walk to `previews/footsteps.m4a`.

See [Gameplay recordings](recordings.md) for consent, replay, export, local collection and the Parquet schema.
