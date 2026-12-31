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

## Test range and editor

Run `npm run dev` and open [127.0.0.1:5173](http://127.0.0.1:5173). Press **F2** in the solo lobby to enter the range. Press **F2** again to pause and tune the game. Weapon and camera changes apply immediately. Select **Playtest** to resume or **Restart** to apply map and mode changes.

Drafts stay in this browser. Use **Export** and **Import** to share JSON presets. Tests award no XP or records. Use `VITE_EDITOR=false npm run dev` to hide the editor locally. Production builds omit it.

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
| `npm run release:check` | Chrome, Node | Unit suite, static build, size limit, desktop and touch game launch |
| `npm run test:mobile` | Vite on 5173 | Chrome touch input, rotation, scope, field kit and WebGL loss recovery |
| `npm run test:mobile:private` | Built game on 2567 | Two touch clients, reconnect, results, rematch and host transfer |
| `npm test` | Vite on 5173 | Movement, interactions, lobby and Hardpoint |
| `npm run test:multiplayer` | Vite and local server | Simulation, transport and browser clients |
| `npm run test:private` | Fresh build served on 2567 | Host permissions, invites, reconnects and rematches |
| `npm run simulate -- 100` | Node | 100 seeded bot matches with one JSON report per match |
| `npm run simulate -- --trace 7 2` | Node | Follow bot 2 in seed 7. Each change in behavior or evidence source prints its match time, life, intent, confidence and movement destination. The last line is the match summary. |

## Static game releases

Run `npm run release:check` for a local rehearsal. It builds into `previews/site/dist` while the unit suite runs. Chrome starts both client profiles against that build and checks the versioned operator assets, settings gear, local-tool exclusion and the transition into gameplay. This leaves the LAN server's `dist/` alone. Neither release command publishes anything.

For a production release, open the existing static Site with the Sites source helper. Set `SITE` to its checkout path and `BUILDER` to the installed Sites `scripts/build-site.mjs` path. From the game repository, generate and review the patch.

```sh
npm run release:patch -- "$SITE"
git apply --stat previews/site/changes.patch
```

This compares the working files with the separate checkout and checks that the binary patch applies. It covers the client, public assets, multiplayer, recording, tests and release tooling. New files are included. Local experiments, training runs, hidden files, host configuration and deletions are excluded. Inspect the diff for unrelated changes. Append specific paths to narrow the selection, for example `npm run release:patch -- "$SITE" src/ui/deployment.css`. Handle intentional deletions or changes outside the selected paths separately.

Apply the reviewed patch to the clean checkout and run the checks there.

```sh
git -C "$SITE" apply "$PWD/previews/site/changes.patch"
(cd "$SITE" && npm run release:check -- "$BUILDER")
```

The static manifest selects the hosted build automatically. Production uses the checkout's `VITE_MULTIPLAYER_URL` and `VITE_RECORDING_URL`. The build skips LAN gzip sidecars and checks the 256 MiB expanded limit. When these checks pass and inputs are unchanged, run the Sites source helper with `COPYFILE_DISABLE=1` on macOS and an empty remaining command list. It handles the source commit and archive. Save and deploy that version through Sites, preserving the existing audience.

## Hosting a separate server

A static deployment serves `dist/`. To enable remote rooms, build the client with `VITE_MULTIPLAYER_URL` set to the public `wss://` endpoint. See [.env.example](../.env.example). Build-time client values are public.

Run `sh multiplayer/stage-server.sh` to create a temporary Docker build context. Build the image from the printed directory. The container starts in cloud mode, requires `GAME_ORIGIN` set to the exact frontend origin, and serves `/health` on `PORT` (default 8080). The [Cloud Run example](../multiplayer/cloud-run.example.yaml) uses a single instance because room state is local. Replace the image, service account and origin before deploying. Keep development servers on trusted networks.

## Art pipeline

### Rebuild the light volume

After structural edits, rebuild the [three light volumes and four reflection probes](turbine-lighting.md). Install Chrome, FFmpeg and Clang, then run these commands from the project root. The exporter starts a local Vite server and requires the checked-in lighting files to launch the game.

If the HDR panorama or Three's PMREM implementation has changed, run `node tools/sky-bake.mjs` first. It filters `public/ridge/port.hdr` into six faces and seven GGX roughness levels in `public/ridge/light-sky.webp`. Keep the source panorama available for older caches and future bakes. A normal geometry edit can reuse the existing sky.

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

For geometry or paint changes near the suspended lamps, also [rebuild the Freight transfer](turbine-lighting.md#freight-work-lights).

### Site geometry

For a new dense instanced prop, [prepare a candidate](../tools/site-scan.mjs) in a fresh directory. This example leaves the current crane and all gameplay data untouched.

```sh
node tools/site-scan.mjs public/assets/overhead_crane/overhead_crane.gltf previews/crane-candidate
```

Use an uncompressed static glTF 2.0 export with one local binary buffer, indexed triangles, normals and local images. Each eligible primitive gets lighter resident indices and a separate glTF accessor for the original faces. The converter shares one optional buffer across the asset. It skips small or shared index lists and reductions below 15%. Vertex data, UVs and textures remain resident. Keep the source for future revisions.

Review the candidate in the game before replacing a prop. The resident triangles are also used for hit tests and sunlight. Check those surfaces and the close transition from several angles. Replacing an existing gameplay surface may be undesirable even if the visible detail is identical. Register new props in the [asset loader](../src/assets.js) and [offline model list](../tools/site-models.mjs) and place them with `placeModels`.

After replacing scanned machinery or yard props, run `node tools/site-detail.mjs` and `node --test tests/site-detail.test.mjs` to refresh and validate their camera-dependent index lists. Pass a filename to the builder to generate a separate candidate for comparison. With Vite running, `node tools/rendering.test.mjs` also tests the actual glTF loader, a near view, a distant copy and restoration of the original hit surface.

The [concrete barrier](../public/assets/concrete_road_barrier_02/concrete_road_barrier_02.gltf) already had the same vertex stream as the detailed source. It keeps its original resident triangles and sets `extras.closeSurface` on its single node. The converter writes this metadata on each primitive of a new scan so multiple materials can stream independently from one file. Both use the accessor number, normalized error, [resident mesh key and index signature](../src/render/mesh-levels.js). Only registered meshes with matching baked levels use the extra surface.

The barrier uses `EXT_texture_webp` for the [2K source](https://polyhaven.com/a/concrete_road_barrier_02) color and OpenGL normal images, encoded with `cwebp -q 85 -m 5 -sharp_yuv`. Keep JPEG alternatives on the original texture entries. The material still uses its 1K combined occlusion, roughness and metallic map.

## Captures

### Weapon and character studies

These commands start their own Vite server and use local Chrome. Each run writes to its own directory in `previews/`. The `feet` and `ground` checks measure the skinned mesh and joint positions at fixed points in each stance. The `gesture` check renders the weapon inspection from several angles.

```sh
node tools/animation-study.mjs stances portraits actors contacts feet ground gesture
ONLY=vale,flint node tools/animation-study.mjs closeups weapons idle short aim charge shells raking
node tools/animation-study.mjs optics sights
node tools/animation-study.mjs reloads magazines cadence
```

The `sights` study equips all 18 weapon and optic combinations, measures front and rear motion against the camera ray, samples the reticle after compositing, then fires and checks recovery with each setup. Each sequence captures the same view at rest, during a turn, under recoil and after recovery.

The `magazines` study compares the first-person and full-body magazine positions with each gun’s bind pose through aiming, shooting, partial and empty reloads, and interrupted swaps. The `cadence` study checks individual B–6 shell contacts and interruptions at several frame rates.

With FFmpeg on the path, the same tool records a film. It steps the game at a fixed frame rate and schedules the real weapon sounds on an offline stereo audio clock. Use `cuts.json` for the first frame of each chapter. Run live performance tests separately.

```sh
WIDTH=1920 FPS=60 node tools/animation-study.mjs first-person film
CAST=1 WIDTH=1920 FPS=60 node tools/animation-study.mjs operators film
SIGHTS=1 WIDTH=1920 FPS=60 node tools/animation-study.mjs sights film
IDLE=1 WIDTH=1920 FPS=60 node tools/animation-study.mjs idles film
node tools/animation-study.mjs shell-timing cadence
CONTACTS=1 WIDTH=1920 FPS=60 node tools/animation-study.mjs contacts film
```

For individual optics, combine `SIGHTS=1` with `ONLY=marksman,aperture,holographic,prism,reflex,notch`. The idle film advances the quiet timer between takes. It checks all six short gestures and verifies that aiming cancels a long inspection without consuming ammunition.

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

See [Mobile web](mobile.md) for phone controls, asset regeneration, measured rendering costs, limitations and the physical device checklist.

Run `node tools/engine-profile.mjs` against Vite for fixed-camera captures, draw counts and moving-camera batches. For full HD, prefix it with `DPR=1 WIDTH=1920 HEIGHT=1080`. Use `MODES=scan` to wait for the full barrier surface and check that it is drawn. Add `--clusters` or `--dense` to run a separate WebGPU visibility experiment on extracted opaque geometry. Each invocation writes to `previews/engine-profile/` unless you set `OUTPUT`. See [the measured costs and limits](frame-profile.md) before comparing different passes.

Use `MODES=yard,scope node tools/engine-profile.mjs --memory` to check the JS heap and count 2D byte texture storage requests by format and mip layout. Keep the camera order fixed because the request totals include earlier views. These measurements omit driver overhead, compressed and floating-point textures, depth buffers and images held by the browser. The memory run forces garbage collection and skips timing batches.

Use `MODES=group,door,scope node tools/engine-profile.mjs --rays` for twelve fixed spreads at each camera, followed by an exact comparison with unaccelerated Three.js intersections. Each timing sums the median costs of those spreads for characters or cover. Use `node tools/shot-profile.mjs` and `node tools/shot-profile.mjs --shotgun` for a separate live test that includes weapon effects.

For private matches, also start `npm run server`. Run `SQUAD_ONLY=1 JITTER=18 node tools/multiplayer-profile.mjs --4v4` for a rendered host, two scripted clients and five bots. Add `--shotgun` for Flint. The first interval has all effects enabled. The second isolates the cost of remote impacts.

With the development server running, use `node tools/profile.mjs` to compare the four projection and movement combinations at 1280×720 in Chrome. The diagnostic repeats a scripted turn with and without scene rendering. It synchronizes the GPU once per batch. The measurements include frame preparation but exclude browser compositing, input and live bot simulation. They are not gameplay FPS.

Use `BENCH=1 RUNS=3 node tools/profile.mjs` to measure scripted turns on the apron and in Freight Hall at High and Balanced. Set `CENSUS=1` to inspect geometry and draw submissions by render pass. Run `node tools/play-profile.mjs` for a separate 12-second live Hardpoint frame timing sample with movement and bots. Set `WIDTH=1920` for 1080p or use `DPR=2 WIDTH=1920 HEIGHT=960` for a large Retina window. The report includes the actual drawing buffer dimensions after the game's pixel ratio cap. Browser scheduling and the display refresh rate affect the live result.

Set `RECORD=1` on the live profile to include local recording with uploads disabled. Add `--scope` to alternate Vale's hip and zoom views during a 16.32-second turn with Recruit bots, firing and a reload input. That mode uses the Vite version to read zoom and shot state. It reports both the entire exercise and the frames at full zoom outside a reload. Mouse positions in the scope test follow elapsed time, so slower frames still cover the same distance.

`STUDY=previews/aim node tools/focus-profile.mjs` compares aiming blur on and off at 1080p and 720p. It holds the camera, lighting and rifle still, checks that the central aiming area is unchanged, and saves both frames. Each timing pair alternates which version runs first. The reported difference includes readback overhead and isolates the final image processing step. Omit `STUDY` to skip the screenshots.

Run `node tools/rendering.test.mjs` to check restoration of the sun depth buffer and instanced props. The check also verifies that the baked probes upload, the local body casts and clears shadows across stance and equipment changes, and the S–12 lens survives a switch to 1440p and back.

Static level geometry and the sun must stay fixed after the lobby capture. Put moving shadow casters under the actor scene and include their bounds in the shadow restoration pass. Only stationary instance batches belong in the visibility cache. Give dynamic effects `frustumCulled = false` if they manage their own transforms. The main and reflected cameras independently compact their visible instances. Base persistent details such as lot numbers on placement or an instance attribute, since `gl_InstanceID` can change with the view.

`node tools/audio.test.mjs` renders isolated effects in a stereo offline context and checks levels, decoding and panning. `node tools/sound-preview.mjs` uses FFmpeg to export a scripted sound walk to `previews/footsteps.m4a`.

See [Gameplay recordings](recordings.md) for consent, replay, export, local collection and the Parquet schema.
