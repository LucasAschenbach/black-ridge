# Black Ridge frame profile

## Graphics preset coverage

See the [mobile comparison](mobile.md) for the lighter texture pack and matched 540p and 720p runs. The following measurements predate that preset and the shared smoke batch.

Run `MODES=group,freight,scope OUTPUT=previews/compat node tools/engine-profile.mjs --presets` with Vite serving the game. The preset comparison defaults to a 1920 × 1080 viewport at device scale 1. It repeats each preset at 720p to separate shading differences from pixel count. Check each scene’s recorded size, since the initial device size only describes the first view.

In the Chrome M1 Pro run, the eight-operator view produced these counts. Draws include the auxiliary passes actually submitted in the sampled frame. High included a mirror refresh, which is not required every frame.

| Preset | Output | Total draws | Main view triangles |
|---|---:|---:|---:|
| High Auto | 1920 × 1080 | 907 | 1,377,660 |
| Balanced Auto | 1920 × 1080 | 508 | 1,377,660 |
| Performance Auto | 1440 × 810 | 507 | 1,330,105 |
| Balanced or Performance at 720p | 1280 × 720 | 508 | 1,269,153 |

The 720p Balanced and Performance captures matched pixel for pixel in the group, Freight and scope views. At Auto the lower output changed projected geometry levels only slightly. Both cheaper presets retain the base sun map, material maps, operators and weapon models. Zoom still draws the lens separately. The lower presets cap it at 896 pixels per side, while High permits 1536. At full focus High also renders a reduced, defocused peripheral view, so a lower preset can still spend substantial time drawing the wide view.

The run had concurrent Chrome GPU activity, heavy swap use and low free disk space. Use the images, output sizes and work counts for comparison. The timings are unsuitable as hardware requirements. Before claiming low-end coverage, test cold startup, an eight-operator match and repeated zooms on the intended machines. Check sustained frame times, memory usage and context loss with the HUD and simulation active.

## GPU load after restoring clarity

The High Auto tests below use the same 2784 × 1392 output on the M1 Pro. The previous build is the full-resolution clarity fix. The current build limits the atmospheric sampling grid and reuses distant reflections longer when camera movement permits.

| Live Hardpoint phase | Previous FPS | Current FPS | With 30 FPS cap | Previous GPU busy | Current GPU busy | Capped GPU busy |
|---|---:|---:|---:|---:|---:|---:|
| Walk and turn | 47.3 | 50.7 | 30.0 | 99% | 99% | 81% |
| Standing still | 51.1 | 54.8 | 30.0 | 99% | 98% | 75% |

One local Chrome run per configuration, recording off, same seed and elapsed-time input path. Each walk lasted 14 seconds, followed by seven seconds standing still. The macOS device utilization counter was sampled every half second across the whole system. Idle utilization varied from 18% to 23% before each run. These figures measure GPU activity, not temperature, fan speed or watts. A busy GPU can run at different frequencies across runs. Lobby submissions dropped from 60 to 20 per second and pause submitted no frames. The game with the 30 FPS limit received 59.2 browser callbacks per second while walking.

| Matched view | Previous ms/frame | Current ms/frame |
|---|---:|---:|
| Eight operators | 20.71 | 19.67 |
| Freight | 22.22 | 20.91 |
| Turbine | 16.34 | 15.34 |
| Magnified scope | 18.43 | 17.00 |

Renderer-only sweeps used four batches of 18 frames after warmup with Subtle motion blur. The table shows median batch times. Across eight still and moving captures, 0.14–0.99% of pixels changed by more than eight levels in any 8-bit RGB channel against the previous clarity fix. Some fine shadow and mist patterns change. Use the matched crops to judge perceived sharpness. Small timing differences need repeated trials.

## Clarity check · 27 December 2026

**High Auto now shades the world at the displayed resolution.** The previous version started at 1877 × 939 for a 2784 × 1392 output. The weapon and scope stayed sharp while operators and surfaces lost detail. The earlier scaling policy is available as **High Adaptive**. Auto, Native and fixed sizes keep a world scale of 1. The intentionally defocused periphery at full magnification is separate.

We compared fixed cameras and matched turns on an M1 Pro in Chrome via ANGLE Metal. The scene and animated operators ran with the HUD and simulation paused, Subtle blur enabled and the initial world scale held steady. Each number is the median in milliseconds per frame of five synchronized 16-frame batches after warmup. One run per version in column order. Small differences can be noise.

| View | Before refactor | Scaled build | Revised Auto | Revised Adaptive |
|---|---:|---:|---:|---:|
| Yard | 21.15 | 16.96 | 20.71 | 15.72 |
| Eight operators | 22.53 | 16.63 | 22.12 | 16.69 |
| Freight | 23.12 | 15.95 | 22.54 | 16.26 |
| Turbine | 17.54 | 12.66 | 16.94 | 12.07 |
| Barrier loop | 16.64 | 13.01 | 17.42 | 13.00 |
| Concrete face | 21.20 | 15.00 | 20.98 | 16.50 |
| Container lane | 21.47 | 13.90 | 19.98 | 13.54 |
| Magnified scope | 31.12 | 17.65 | 19.16 | 17.05 |

At the same camera, restoring full shading resolution recovered eyes, lettering and concrete scratches. Forcing the densest prop meshes as well made little visible difference. The revised renderer keeps the close scan and uses output size for level selection even in Adaptive. The scope was already sharp and retains most of its performance improvement. At this output, full-size unscoped views still often exceed the 16.67 ms frame budget for 60 Hz.

## Original engine study

The results below predate the clarity change. In these historical measurements, “High Auto” on the updated engine used the scaling policy now offered under Adaptive.

Keep the WebGL 2 renderer. Apply the savings from the [per-view renderer, reconstruction and shot queries](engine.md) first. Full-scene pixels and repeated views cost more here than the raw triangle count suggests. Revisit GPU-driven geometry when a real content set saturates the resident geometry path. A dynamic global illumination port would also replace the material and lighting pipeline.

### Moving-camera throughput

Chrome on an M1 Pro via ANGLE Metal. Each pair uses a saved copy of the pre-refactor source and the working renderer, with the original and upgraded versions of the same barriers. The seeded scene, camera turn, stance, weapon and output size are shared. The High preset includes the animated cast, reflections, atmosphere, weapon and optics. The HUD and match simulation are inactive for this test. One discarded batch, then six alternating 22-frame batches with one GPU synchronization at each boundary. Times are medians of batch averages, in milliseconds per frame. A readback is never inserted in a live match.

| View | 1920 × 1080 before | After | 2784 × 1392 before | High Auto after | Triangles at larger output, millions |
|---|---:|---:|---:|---:|---:|
| Yard | 16.10 | 13.21 | 19.16 | 13.07 | 3.00 → 2.27 |
| Freight | 16.06 | 15.11 | 20.71 | 14.42 | 2.66 → 2.31 |
| Turbine | 11.47 | 9.85 | 15.79 | 10.88 | 1.56 → 1.38 |
| Vale scoped | 21.89 | 12.84 | 27.81 | 16.02 | 4.70 → 2.71 |
| Freight doorway | 15.77 | 14.96 | 20.14 | 14.06 | 2.26 → 1.94 |
| Group | 16.46 | 14.44 | 20.18 | 13.74 | 3.21 → 2.37 |

The larger output comes from a 1920 × 960 viewport at device scale 2 and High's 1.45 cap. The test freezes Auto at its initial world scale (about 67.4% per dimension at that size), then reconstructs to the full output. The 1080p test starts at full world resolution. In both tests Vale retains a separate magnified field, with a reduced peripheral pass only at full focus. Triangle totals count all passes including mirror updates, averaged across each batch. Multiple detail bands can add draws. The improvement includes lighting changes, spatial detail, shadow filtering, fog and target formats. Small differences in a single view can be measurement noise.

### What fits in a frame

The early 1080p trials help separate the sources of the gain. Each trial compared a development build with the original code and used the original barrier. Treat the results as directional. They cannot be added to predict the final frame time.

| View | Original (ms) | First per-camera detail pass (ms) | Original in a second trial (ms) | Detail, HDR target and peripheral focus changes (ms) |
|---|---:|---:|---:|---:|
| Yard | 16.07 | 15.32 | 16.34 | 13.89 |
| Freight | 16.20 | 16.69 | 16.33 | 14.97 |
| Turbine | 11.29 | 11.38 | 11.63 | 10.39 |
| Vale scoped | 22.37 | 20.76 | 22.40 | 13.43 |

The first trial removed 663,290 submitted triangles from the yard and 1,306,144 from the scoped view. In Freight, removing 249,929 triangles also added eight draws and failed to improve time. This is why the next changes focused on sample count, render-target bandwidth and work repeated outside the lens. Another 1080p comparison in Freight went from 16.70 to 15.44 ms by skipping sky and outdoor lighting where indoor probes fully replace them.

At 60 Hz each frame has 16.67 ms. In the 2784 × 1392 High Auto sweeps, the difference between that budget and the measured median is 2.24 ms in Freight and only 0.64 ms under full magnification. That leaves little room for a new full-scene lighting pass, particularly once live bots and presentation are included. [Epic’s Lumen performance guide](https://dev.epicgames.com/documentation/en-us/unreal-engine/lumen-performance-guide-for-unreal-engine) budgets around 4 ms at 1080p internal resolution for global illumination, reflections and volumetric fog at 60 FPS on consoles. This illustrates the scale and includes work we already do. It cannot predict cost on this browser.

### Streaming an actual scan

The [Poly Haven barrier](https://polyhaven.com/a/concrete_road_barrier_02) has 12,499 vertices. The old 4,048-triangle mesh and the 23,822-triangle scan can use exactly the same vertex data. A separate 142,932-byte index list restores chipped edges and steel loops near the camera. All 26 copies share one request. The main view requests it a detail band before use. The magnified lens can trigger a request too. Reflections alone cannot. A missing or corrupt list leaves the original surface in place. The same draw sequence can now show 23,822, 2,538, 886 and 360 triangles per copy depending on projected error. Hit tests and sunlight continue to use 4,048.

With the 2K WebP maps, trimming unused index data in the resident buffer saves about 37 KiB on the initial asset download. After the optional request, the net increase for the entire set of barriers is about 102 KiB before HTTP compression. On the new renderer, adding the scan and maps changed the closest 1600 × 900 High view from 10.19 to 10.22 ms per frame. The five paired views ranged from 0.49 ms faster to 0.43 ms slower in three 15-frame batches per version. These differences are small. A new asset with unique vertices per level could cost much more.

The [scan converter](../tools/site-scan.mjs) also ran on the existing crane and generator in temporary builds. The crane shared a single late request across four detailed sections. The index lists, UVs and normals matched the originals. The generator already drew its full 26,245 triangles up close. Both requested extra data on the test route, so the existing machinery remains resident. A malformed or mismatched late list leaves the base mesh in use.

### Production bundles with local replay recording

Chrome loaded local production bundles of the original and updated game with the corresponding concrete assets. Two fresh browser launches per version and output, lights and reflections set to High, resolution on Auto. The same 12-second Hardpoint walk ran after a 1.5-second settle in ABBA order for 1080p and BAAB for the larger view. The camera script moves the mouse once per callback, so its travel varies with frame rate. The render tests and scoped exercise below use controlled camera motion.

| Output | Build | FPS | p95 frame interval | Frames over 20 ms | Worst interval | Mean time to Play |
|---|---|---:|---:|---:|---:|---:|
| 1920 × 1080 | Original | 59.8–60.0 | 16.7–16.8 ms | 2 / 1,440 | 33.4 ms | 5.37 s |
| 1920 × 1080 | Updated | 59.5–59.8 | 16.8 ms | 4 / 1,434 | 99.9 ms | 4.82 s |
| 2784 × 1392 | Original | 46.7–48.5 | 33.4 ms | 296 / 1,144 | 50.0 ms | 5.80 s |
| 2784 × 1392 | Updated | 59.7–59.9 | 16.7 ms | 4 / 1,437 | 50.0 ms | 5.35 s |

At 1080p, the walking test had no FPS gain. The 99.9 ms outlier on the updated build matters even though the typical interval remained close to one refresh. The larger output demonstrates the benefit of scaling the world separately. These small samples on one device cannot isolate every hitch or predict other hardware. The most useful next platform check is a second GPU.

### Live development builds

Four fresh 12-second local Hardpoint samples per version with default bots and recording disabled. Versions alternated in ABBA, then BAAB order. Chrome ran the same walk and turn sequence after a 1.5 s settle. The 2784 × 1392 High Auto output used a 60 Hz display. The updated renderer held its initial world scale in all four runs. Animation callback intervals include gameplay, driver scheduling and presentation. Values in the first three rows are medians across the four runs.

| Local gameplay | Before | Updated |
|---|---:|---:|
| Frames per second | 47.6 | 60.0 |
| 95th percentile frame interval | 33.4 ms | 16.7 ms |
| Navigation to enabled Play button | 6.56 s | 5.22 s |
| Frames above 20 ms | 584 / 2,290 | 4 / 2,879 |
| Frames above 33.5 ms | 10 | 1 |
| Slowest frame | 66.8 ms | 50.1 ms |

The eight alternating runs above include the updated barrier asset. An earlier set of eight runs, before streaming the barrier and packing normal maps, went from 48.9 to 59.9 FPS. Four of those earlier updated runs had 10 intervals over 20 ms, including two above 33.5 ms.

With **local recording enabled**, the four additional runs at 1920 × 1080 were already near the 60 Hz cap. The two original runs had 2 / 1,440 frames over 20 ms, the two revised runs 1 / 1,441. At 2784 × 1392 the original frame rates were 48.3 and 48.5, the revised rates 58.3 and 59.9. Intervals above 20 ms fell from 279 / 1,163 to 10 / 1,421. All five updated intervals longer than 33.5 ms came in the first half second of one run, peaking at **116.7 ms**.

These walking trials preceded the final texture, parser and shader preload changes. The next exercise includes them and covers firing and reloads.

### Turning, zoom and fire

Two 16.32-second Hardpoint runs per version, in ABBA order. Vale alternated four times between the wide and magnified views with Recruit bots at 2784 × 1392 High Auto. A time-based mouse path covered the same distance at both frame rates. Each run recorded locally and included seven shots and a reload. The focused subset counts frames with zoom greater than 0.98 outside reloads and respawns.

| Scenario | Before | Updated |
|---|---:|---:|
| Entire exercise, FPS | 41.9, 41.1 | 59.9, 59.3 |
| Entire exercise, frames above 20 ms | 592 / 1,357 | 12 / 1,947 |
| Fully scoped, FPS | 37.7, 37.4 | 59.9, 59.2 |
| Fully scoped, frames above 20 ms | 393 / 665 | 8 / 1,052 |
| Frames with a shot above 20 ms | 9 / 14 | 0 / 14 |
| Worst interval in the exercise | 116.7 ms | 50.1 ms |

The 50.1 ms frame occurred while lowering the scope, outside firing. These are short samples. A separate batch before the preload change gave 40.9–41.7 FPS on the original code and 57.7–59.3 on the revised renderer. One first zoom took 100 ms. Another earlier batch measured 41.5–41.7 and 58.9–59.1 FPS, with a 66.6 ms worst interval on the revision. Before releasing the glTF parsers, one attempt saw three 133–200 ms frames when firing. Its repeat saw none. Some slow intervals coincided with bursts of system-wide memory compression. Those counters cannot attribute a stall to this game.

In six trials the first zoom added a program at the same point about 0.2 seconds into the transition. Intervals at that frame were 33.3–100 ms. Tracing the new program identified the depth and color copy for the defocused periphery. It and the Auto reconstruction shader now join the existing linear material preparation batch. In four fresh launches the program count stayed at 153 through the first zoom. The longest CPU submission for the scene during each first transition ranged from 7.7 to 12.9 ms. Two runs had other intervals around 33 ms. The two full-length trials in the table then had no interval above 20 ms during the first raise. [The rendering test](../tools/rendering.test.mjs) checks the identity of both programs before and after the first zoom and automatic scaling.

In a separate alternating test of mirror frequency alone, moving from 32 to 48 ms when fully scoped cut slow focused frames from 55 / 1,004 to 30 / 1,032. This is now limited to scaled Auto, steady turns and sight lines that reach the ground beyond 12 m. Reflections can show a moving object one refresh later at 60 Hz. The lens, animated water surface and weapon still update each frame.

### Respawn and storage

An intermediate build switched to a full-size target when hiding the weapon during respawn. A forced-death test saw a 400 ms stall. Keeping the same target reduced the worst respawn interval to 50.1 ms in 12 forced deaths. One earlier match also had a multi-second stall around a death. Its root cause is unconfirmed. These samples are short. Cache state, bot movement, recording, browser scheduling and thermal load can all affect timing.

Sharing image sources removed 26 duplicate 1024² RGBA8 or sRGB8-alpha allocations with full mip chains in a WebGL allocation trace. That is about **139 MiB** before driver overhead, with the original UV transforms and texture resolution. Storing two tangent-normal channels on selected material maps saved a further **116 MiB**. The first-person rigs, faces and eyes retain RGB normals. At two fixed views, isolating that change shifted mean absolute luminance by at most 0.024 out of 255. Tangent normals on architectural materials and retaining only red and green on eligible roughness maps freed another **48 MiB**. Reinvesting **24 MiB** in 2K barrier textures and 140 KiB in its full index buffer leaves about **279 MiB** saved across those resource changes. These are WebGL storage requests and estimates of their mip sizes. The measurement does not capture physical residency, JavaScript objects or the browser's image cache.

Separately, dropping completed glTF parsers after scene setup reduced retained JavaScript memory by **69 MiB**. Two runs each at 2784 × 1392 reported 289.2 vs 221.6 MiB of backing storage and 62.6–62.7 vs 60.9–61.0 MiB of heap objects through Chrome's Runtime API after a forced collection. This is a separate diagnostic and is excluded from all timings. The barrier keeps the accessor loader it needs for the late request.

The prefiltered sky uses 738 KiB transferred instead of 4.78 MiB of HDR panorama. Across four fixed views, mean absolute luminance difference for that change alone was below 0.04 out of 255.

### Combat

Each High test at 2784 × 1392 used the same spawn and weapon, with Recruit bots. The table measures the local CPU time inside shooting. It includes effects and audio. Actual bot poses, browser scheduling and memory pressure vary.

| Local fire | Original median | Updated median | Updated worst CPU | Worst frame while firing, updated |
|---|---:|---:|---:|---:|
| AR–7, 27 then 30 shots | 7.1 ms | 1.1 ms | 8.6 ms | 16.8 ms |
| B–6, six blasts per run | 42.7 ms | 5.4 and 3.3 ms | 11.3 and 12.6 ms | 16.7 ms both runs |

The last revision split the widest span of triangle centers twice per branch and reused a full-precision joint palette during each volley. In the fixed group view, 12 spreads of nine rays went from 31.6 to 17.3 ms for actors and from 17.7 to 10.8 ms for cover. Those numbers sum the medians of 13 repetitions per spread. The number of candidate cover triangles fell from 42,286 to 5,233. The [full comparison](../tools/shot-study.mjs) checked 108 queries per category in each of the group, doorway and scope views. All **688 character and 332 cover intersections** matched Three.js in order, including distances, face and instance IDs, normals and UVs. Rendering simpler geometry does not change hit registration.

Before the last revision a first blast once took 112.5 ms inside a 133.4 ms frame. An extra startup rehearsal of nine rays cost 16–17 ms upfront and gave inconsistent benefits in four seeded tests, so it is omitted. Two clean shotgun runs do not establish an upper bound on stalls. The matched walking, scope and multiplayer profiles predate the final change to offline hit testing. One extra recorded scope verification with that change enabled ran at 59.3 FPS through seven shots and a reload. Its worst interval was 33.4 ms.

### Local multiplayer

Chrome hosted a private 4v4 match at 2784 × 1392 High Auto with recording off, two additional scripted socket clients and five bots. Each incoming snapshot was delayed by 30 ± 18 ms. During about five seconds of strafing, fire and a reload input, the host recorded 24 rifle shots in one match and three shotgun shots in another. With all impact effects enabled, both ran at 60.0 FPS with 16.7 ms at the 95th percentile and a 16.8 ms maximum. The corresponding 95th percentile client CPU times were 13.6 and 12.9 ms. These are short local smoke tests on the updated renderer. They exclude real network conditions and the full local hit test performed by offline play.
### What GPU clusters buy

[The isolated WebGPU study](../tools/cluster-study.mjs) includes the updated barriers. Two copies of the full 23,822-triangle surface appear in the close-up and in the magnified lens. It extracts opaque static geometry visible to the main WebGL camera (the optic camera in the scoped case). It groups up to 128 triangles, builds a maximum-depth pyramid, tests bounds in compute, compacts indices and submits an indirect draw. One untextured, double-sided surface-normal pass at 2048 × 1024. The comparison uses the preceding **identical** camera, a best case for rejection. The time includes rebuilding the pyramid and compaction. All twelve depth images matched the complete draw pixel for pixel.

| View | Reference, all → visible | Direct → culled (ms) | Fourfold density, all → visible | Direct → culled (ms) |
|---|---:|---:|---:|---:|
| Yard | 706,276 → 317,420 | 0.445 → 0.552 | 2,825,104 → 1,042,991 | 1.176 → 1.112 |
| Freight | 590,736 → 276,381 | 0.443 → 0.586 | 2,362,944 → 902,996 | 1.047 → 1.032 |
| Freight doorway | 415,646 → 218,065 | 0.304 → 0.455 | 1,662,584 → 745,474 | 0.785 → 0.871 |
| Turbine | 301,390 → 133,764 | 0.220 → 0.355 | 1,205,560 → 468,285 | 0.582 → 0.609 |
| Vale scoped | 209,207 → 63,853 | 0.146 → 0.261 | 836,828 → 220,700 | 0.329 → 0.368 |
| Concrete close-up | 440,546 → 113,220 | 0.254 → 0.339 | 1,762,184 → 371,076 | 0.724 → 0.574 |

The synthetic dense workload subdivides triangles on exactly the same surfaces. At four times the density, the yard gained **0.064 ms** and the concrete close-up gained **0.150 ms**. Rejecting 55% of the reference yard triangles still cost **0.107 ms extra**. On this GPU, even knowing the surviving indices for free would only reduce this particular yard pass from 0.445 to 0.282 ms. For the actual close-up, culling rejected 74% of submitted triangles yet cost an extra 0.085 ms. The test excludes material and texture cost, dynamic objects, transparency, camera disocclusion, streaming, hierarchical detail selection and preprocessing. Those limitations rule out using this as an estimate for a full Nanite implementation or a cross-API FPS prediction.

### Visual checks and limits

- At High Auto the full-size image still has less microdetail on the most distant railings. Use a fixed output size for maximum static detail. With the clock stopped, 0.010–0.044% of pixels in four views changed by more than 12 luma codes between adjacent jitter phases. After hiding an operator, a single frame had up to 0.179% of pixels above that threshold compared with the settled view. Only the previous raw image can contribute.
- At full focus we kept half resolution per dimension for the blurred surroundings. Dropping to one third saved a further 1.86 ms in the scoped yard view at 2784 × 1392. Cables and window edges looked rougher. Against full-resolution surroundings, the fraction of frame pixels that differed by more than five luma codes rose from 4.41% to 7.53% (Rec. 709 coefficients on 8-bit RGB). A two-frame alternative gave 6.70%. All four views tested favored half resolution on that metric. The magnified lens used its own full-detail capture throughout.
- Turning the three Freight lamps off and on restored the same pixels. The adjacent Turbine control stayed identical. At the forklift, adding single-bounce light to the direct lamps shifted average luminance by only 0.15 out of 255 in daylight. A more costly screen-space bounce experiment had little visible benefit over the existing bake.
- Remaining risks include the first shotgun blast, the native-resolution Freight view, dynamic resolution changes on other drivers and the memory cost of render targets at large output sizes. A second GPU is still needed for a hardware-independent decision.


## Repeat locally

With Vite on port 5173 and Chrome installed, capture the same camera sweeps, run a live sample and instrument local fire in separate tabs. Use a different output folder per variant. Switch to the corresponding source revision for the comparison. The cluster experiments require WebGPU. The game has no WebGPU dependency.

```sh
N=6 FRAMES=22 WIDTH=1920 HEIGHT=1080 DPR=1 OUTPUT=previews/engine-hd node tools/engine-profile.mjs
N=6 FRAMES=22 OUTPUT=previews/engine-large node tools/engine-profile.mjs
N=6 FRAMES=22 OUTPUT=previews/engine-adaptive node tools/engine-profile.mjs --adaptive
MODES=irons,holo,prism,scope WIDTH=1920 HEIGHT=962 DPR=1 OUTPUT=previews/engine-optics node tools/engine-profile.mjs
MODES=yard,scope OUTPUT=previews/engine-memory node tools/engine-profile.mjs --memory
MODES=yard,freight,door,turbine,scope,scan FRAMES=56 OUTPUT=previews/engine-clusters node tools/engine-profile.mjs --clusters
MODES=yard,freight,door,turbine,scope,scan FRAMES=34 OUTPUT=previews/engine-dense node tools/engine-profile.mjs --dense
WIDTH=1920 HEIGHT=960 DPR=2 node tools/play-profile.mjs
WIDTH=1920 HEIGHT=960 DPR=2 node tools/play-profile.mjs --quiet
RECORD=1 WIDTH=1920 HEIGHT=960 DPR=2 node tools/play-profile.mjs
RECORD=1 WIDTH=1920 HEIGHT=960 DPR=2 node tools/play-profile.mjs --scope
WIDTH=1024 HEIGHT=576 DPR=1 MODES=group,door,scope OUTPUT=previews/engine-rays node tools/engine-profile.mjs --rays
node tools/shot-profile.mjs
node tools/shot-profile.mjs --shotgun
node tools/rendering.test.mjs
```

For a private room, start `npm run server` separately. The first interval includes all impact effects. The second skips remote marks for comparison.

```sh
SQUAD_ONLY=1 JITTER=18 node tools/multiplayer-profile.mjs --4v4
SQUAD_ONLY=1 JITTER=18 node tools/multiplayer-profile.mjs --4v4 --shotgun
```

## Historical measurements

These earlier experiments used different assets, camera arrangements and render paths. Treat them as context for the individual changes.

### Steady rendering

Chrome on an M1 Pro, ANGLE Metal. Median ms/frame for moving cameras in the same two scenes, with three posed operators outdoors and two indoors. Six batches of 12 frames, synchronizing via readback once per batch. These timings exclude live simulation and HUD. They measure render throughput, not displayed fps.

| Preset and internal pixels | Yard | Freight |
| --- | ---: | ---: |
| High, 2784 × 1392 | 18.83 | 20.95 |
| High, 1920 × 960 | 15.51 | 15.63 |
| Balanced, 1920 × 960 | 10.55 | 10.23 |
| Performance, 1080 × 540 | 8.24 | 5.50 |

In a separate High run, suppressing main-camera draws saved **11.8–12.6 ms** of 18.7–19.5 ms. The full frame submitted 2.1–3.2 million triangles across 386–525 draws including secondary views. Suppressing volumetric lighting saved 1.1–2.3 ms, skinned characters 1.2–2.0 ms, reflections 1.4–1.8 ms, weapon draws 0.7–0.9 ms and the final composite about 0.5 ms. The original muzzle illumination cost about 0.3–0.6 ms during flashes. These tests overlap and include driver overhead. Do not sum them.

### Firing hitch

Solo Hardpoint 4v4, Recruit, Rook at spawn, High, 1920 × 960 viewport at device scale 2, recording off. One 30-round AR-7 burst per run. Frame intervals measure the time to the next animation callback. Shot handling includes CPU hit queries, sound and effects.

| Metric, ms | Before | After |
| --- | ---: | ---: |
| Median non-firing interval | 16.7 | 16.7 |
| Median firing interval | 49.9 | 16.7 |
| 95th percentile firing interval | 50.1 | 33.4 |
| First firing interval | 116.6 | 33.4 |
| Median shot handling | 30.8 | 2.6 |
| Scenery queries | 24.8 | 1.1 |
| Character queries | 5.7 | 0.6 |
| Local flash setup, 95th percentile | 0.2 | 0.2 |

Large merged meshes forced exhaustive triangle checks. The new index rejects unreachable groups before running Three's original face tests. All 171 reference rays agreed on intersections, face IDs and distances. Index construction trades startup work and memory for cheaper shots. The old warmup also prepared the wrong light count. Matching gameplay eliminated observed first-shot shader compilation for the flash and casing. The HUD now uploads a smaller instrument texture. Brighter spill uses the existing lighting pass.

A repeat after the changes measured 2.0 ms median shot handling and the same 16.7/33.4 ms firing intervals. The B–6 still fires nine rays. Two six-shot runs measured 13.9 and 11.0 ms median handling. The first shotgun frame still reached 66.6 ms in the repeat run, with 37.5 ms spent querying actors. Caching posed bounds across pellets did not improve that run and was removed. Bot positions, browser scheduling and temperature affect results. No online, neural Bot Lab or recording-enabled session was measured. These measurements identify current costs, without isolating the regression to a specific prior commit.

### Multiplayer movement

The client used each packet arrival to reposition its playback clock. A late packet could freeze a moving opponent and the next burst could skip several poses. Meanwhile the local camera showed whole 60 Hz prediction steps, so a 120 Hz display repeated positions. The new clock follows animation frame time and adjusts its rate by up to 8% toward a 50–100 ms target buffer. It stops at the last confirmed snapshot and resynchronizes after long stalls. The camera interpolates predicted steps and eases small reconciliation corrections. Respawns and large corrections snap immediately. Local position presentation can trail prediction by one tick (16.7 ms). Aim, firing and the server's rewind limit are unchanged.

| Test | Before | After |
| --- | ---: | ---: |
| Private 2v2, 95th percentile remote playback timing error | 25.6 ms | 2.2 ms |
| Private 2v2, median / 95th percentile browser frame interval | 16.7 / 33.4 ms | 16.7 / 33.4 ms |
| Same arrival trace replayed at 60 Hz, frozen clock frames | 57 / 954 | 14 / 954 |
| Same trace, median playback delay relative to first arrival | 52 ms | 79 ms |
| Constant strafe at 120 Hz, repeated camera positions in 60 steady frames | 30 | 0 |

With Vite on port 5173 and the game server on 2567, run `JITTER=18 node tools/multiplayer-profile.mjs`. Chrome renders one host at 1920 × 960, device scale 2, with recording off. Two scripted clients strafe and fire alongside one bot. The harness delays incoming snapshots by 30 ± 18 ms. Timing error measures the absolute difference between elapsed frame time and the amount the remote world advanced. Solo had the same median and 95th percentile frame intervals. These short runs include browser scheduling noise.

The separate replay used only arrival timestamps from a new live private room. It assumed 20 Hz snapshots and simulated evenly spaced renders. In 16 seconds the median observed interval was 50.1 ms, the 95th percentile was 92.9 ms and the longest gap was 166.8 ms. This includes browser scheduling and cannot isolate network transit or reconstruct a previous match.

**Keep shared impacts.** In successive all-marks and own-only windows, remote marks added about 0.2 ms of CPU work per frame on average. Individual impact frames can still cost several milliseconds. Run `node multiplayer/bandwidth.mjs --marks` for the separate 60-second three-rifle, one-bot simulation. Encoding the same snapshots with and without other players' impact rays added 143 bytes/s per recipient, about 124 bytes/s with deflate, excluding transport headers.

For the earlier optics test, set the device scale to one and run this sweep.

```sh
export ACTORS='{"rear":[[-1,14,0],[1,11,0],[-4,13,0]],"freight-in":[[-13,3,0],[-14,1,0]]}'
for setting in 2784/1.45 1920/1.45 1920/1 1440/0.75
do
  WIDTH=${setting%/*} QUALITY=${setting#*/} BENCH=6 KIT=0 node tools/optics-study.mjs previews/frame-profile rear freight-in
done
```
