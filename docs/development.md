# Developing Black Ridge

[Back to Black Ridge](../README.md) · [Engine overview and roadmap](engine.md) · [Asset notes](assets.md)

## Run the client and server

Use Node 22.12 or later. Run `npm ci` once. For hot reload, run `npm run dev` on port 5173 and `npm run server` in another terminal on port 2567. Leave `VITE_MULTIPLAYER_URL` unset for local tests.

| Session | How to start | Where to connect |
| --- | --- | --- |
| Solo | `npm run dev` | [Vite](http://127.0.0.1:5173) |
| Private room on one machine | `npm run build && npm run server` | [Local game](http://127.0.0.1:2567) in two browser profiles |
| Private room on a trusted LAN | `npm run lan` | Open the printed **Network lobby** address on the host before copying an invite. The host serves the build and WebSockets on port 2568. |
| Development matchmaking | Both development terminals above | Choose **Local 4v4** under Solo on port 5173. Unused seats go to bots. |

The multiplayer server indexes `dist` at startup. After a rebuild, restart it between matches so private-room links can load the new JavaScript filenames. A 404 for `/assets/index-*.js` on port 2567 usually means the server is still using the previous index.

Private rooms hold up to eight members, including 30-second reconnect reservations. Rules and membership live in memory. An invite can reopen the same ID with default rules after the room empties or the server restarts. The first player to reopen it hosts. While occupied, host control passes to an online member on disconnect.

The server checks all connected guests are ready, assigns the entire roster, then announces the new round. Only active players receive snapshots. A lost connection can resume a reserved seat in the same round. Late arrivals and players who voluntarily return can choose their next team and operator, but must wait for the next round. The last voluntary return ends play immediately. If the last player loses their connection, the simulation pauses for up to 30 seconds. Normal completion and host-initiated ends also reopen configuration and reset readiness.

## Project layout

Start at [src/main.js](../src/main.js) for the frame loop and [src/assets.js](../src/assets.js) for model loading.

| Directory | Contents |
| --- | --- |
| [src/game](../src/game) | Shared movement, combat, loadouts, bots and match rules. The multiplayer package includes this directory. |
| [src/render](../src/render) | Lighting, shadows, reflections, visibility, hit effects and post-processing. See [the rendering pipeline](engine.md). |
| [src/world](../src/world) | Sector 07 buildings, props, surface materials, terrain and vegetation |
| [src/characters](../src/characters) and [src/weapons](../src/weapons) | Operator rigs, poses, first-person motion and attachment models |
| [src/ui](../src/ui) and [src/audio](../src/audio) | Lobby, HUD, field kit, controls, sound effects and music |
| [multiplayer](../multiplayer) and [recording](../recording) | Network sessions, server simulation and replay capture |
| [training](../training) and [bot-lab](../bot-lab) | Bot training, evaluation and the local [Bot Lab](bot-lab.md) |
| [public](../public) and [tools](../tools) | Shipped assets and the tools that bake, capture and profile them |
| [tests](../tests) | Game tests and browser checks. Multiplayer, recording and training also keep tests alongside their code. |

## What runs where

- `multiplayer/player.js` runs the same 60 Hz input step on both sides using Motion, the operator roster and the combat profiles. Each authoritative frame acknowledges processed commands. The client restores that state, then replays pending input without replaying presentation effects.
- `multiplayer/simulation.js` runs the shared match rules and bot logic against the collision boxes in `tools/sector07.json`. Server hit tests use stance-adjusted boxes and up to 12 ticks of history. The offline renderer uses mesh intersections, so small edge differences are possible.
- `multiplayer/server.ts` publishes snapshots every third tick (20 Hz). `multiplayer/client.js` targets a 50–100 ms remote buffer based on arrival jitter. It interpolates camera positions between predicted 60 Hz steps and applies aim and firing immediately. See the [movement profile](frame-profile.md#multiplayer-movement). Do not expose the development server to the internet.

The browser entry point is [main.js](../src/main.js). [party.js](../multiplayer/party.js) handles invitations and teams. [soundtrack.js](../src/audio/soundtrack.js) switches between the lobby, closing stretch and results. [menu-sound.js](../src/audio/menu-sound.js) renders short UI sounds on demand.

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

After structural edits, rebuild the [three light volumes and four reflection probes](turbine-lighting.md). Install Chrome, FFmpeg and Clang, then run these commands from the project root. The exporter starts a local Vite server and requires the checked-in lighting files to launch the game.

```sh
clang++ -O3 -std=c++17 -pthread tools/hall-bake.cpp -o /tmp/bake-ridge
EXPORT=1 YARD=1 node tools/hall-study.mjs previews/map-bake export-only
/tmp/bake-ridge previews/map-bake/yard.f32 public/lighting.bin --yard
/tmp/bake-ridge previews/map-bake/yard.f32 public/hall.bin
/tmp/bake-ridge previews/map-bake/yard.f32 public/freight.bin --freight
node tools/reflection-bake.mjs
YARD=1 node tools/hall-study.mjs previews/map-after
```

The yard volume and its floor chart share a file. Bake the two halls from the same world export so buildings outside their bounds can cast shadows into them. Run the reflection bake last, after all three volumes are in place. Rebuild the fixture samples in `setupLights` when moving the corresponding lights in `src/world/site-works.js`.

## Captures

### Weapon and character studies

These commands start their own Vite server and use local Chrome. Each run writes to its own directory in `previews/`. The `feet` and `ground` checks measure the skinned mesh and joint positions at fixed points in each stance. The `gesture` check renders the weapon inspection from several angles.

```sh
node tools/animation-study.mjs stances portraits actors contacts feet ground gesture
ONLY=vale,flint node tools/animation-study.mjs closeups weapons idle short aim charge shells raking
```

With FFmpeg on the path, the same tool records a film. It steps the game at a fixed frame rate and schedules the real weapon sounds on an offline stereo audio clock. Use `cuts.json` for the first frame of each chapter. Run live performance tests separately.

```sh
WIDTH=1920 FPS=60 node tools/animation-study.mjs first-person film
CAST=1 WIDTH=1920 FPS=60 node tools/animation-study.mjs operators film
IDLE=1 WIDTH=1920 FPS=60 node tools/animation-study.mjs idles film
node tools/animation-study.mjs shell-timing cadence
CONTACTS=1 WIDTH=1920 FPS=60 node tools/animation-study.mjs contacts film
```

The idle film advances the quiet timer between takes. It checks all six short gestures and verifies that aiming cancels a long inspection without consuming ammunition.

### Map and lobby

For first-person comparisons at fixed camera positions, run the following from the project root. The camera script uses the current game without the HUD. The film steps real controls and stages the other operators on repeatable paths. The film's nominal 60 fps is an export setting. Measure live frame pacing separately.

```sh
KIT=0 WIDTH=1920 HEIGHT=1080 node tools/optics-study.mjs previews/freight freight-in freight-out dispatch shadow
KIT=0 node tools/optics-study.mjs previews/yard intake-wall pylon verge
VISTAS=1 WIDTH=1920 FPS=60 node tools/animation-study.mjs sector film
```

Add `ONLY=freight,reverse,dispatch,shade` to capture just those takes. Use `BENCH=12` on the optics command for frame timing, triangle counts and draw calls. Set `COMPARE_SOURCE` to a directory of saved top-level JavaScript files and matching lighting binaries to repeat a view against earlier scene code. Other assets and dependencies come from the current checkout.

Run `node tools/portrait.mjs` for operator captures. Use `OUT=previews node tools/survey.mjs` for fixed camera views. Add `CLEAN=1` to hide the HUD, operator and bots. With FFmpeg installed, `TOUR=1 node tools/survey.mjs` exports a flythrough and `node tools/preview.mjs` builds a scripted gameplay clip. Files under `previews/` are local outputs.

## Performance and audio checks

With the development server running, use `node tools/profile.mjs` to compare the four projection and movement combinations at 1280×720 in Chrome. The diagnostic repeats a scripted turn with and without scene rendering. It synchronizes the GPU once per batch. The measurements include frame preparation but exclude browser compositing, input and live bot simulation. They are not gameplay FPS.

Use `BENCH=1 RUNS=3 node tools/profile.mjs` to measure scripted turns on the apron and in Freight Hall at High and Balanced. Set `CENSUS=1` to inspect geometry and draw submissions by render pass. Run `node tools/play-profile.mjs` for a separate 12-second live Hardpoint frame timing sample with movement and bots. Set `WIDTH=1920` for 1080p or use `DPR=2 WIDTH=1920 HEIGHT=960` for a large Retina window. The report includes the actual drawing buffer dimensions after the game's pixel ratio cap. Browser scheduling and the display refresh rate affect the live result.

`STUDY=previews/aim node tools/focus-profile.mjs` compares aiming blur on and off at 1080p and 720p. It holds the camera, lighting and rifle still, checks that the central aiming area is unchanged, and saves both frames. Each timing pair alternates which version runs first. The reported difference includes readback overhead and isolates the final image processing step. Omit `STUDY` to skip the screenshots.

Run `node tools/rendering.test.mjs` to check restoration of the sun depth buffer and instanced props. The check also verifies that the baked probes upload, the local body casts and clears shadows across stance and equipment changes, and the S–12 lens survives a switch to 1440p and back.

Static level geometry and the sun must stay fixed after the lobby capture. Put moving shadow casters under the actor scene and include their bounds in the shadow restoration pass. Only stationary instance batches belong in the visibility cache. Give dynamic effects `frustumCulled = false` if they manage their own transforms. The main and reflected cameras independently compact their visible instances. Base persistent details such as lot numbers on placement or an instance attribute, since `gl_InstanceID` can change with the view.

`node tools/audio.test.mjs` renders isolated effects in a stereo offline context and checks levels, decoding and panning. `node tools/sound-preview.mjs` uses FFmpeg to export a scripted sound walk to `previews/footsteps.m4a`.

See [Gameplay recordings](recordings.md) for consent, replay, export, local collection and the Parquet schema.
