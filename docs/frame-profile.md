# Black Ridge frame profile

**Recommendation:** Test adaptive 3D resolution first. Keep High materials, lighting and sharp HUD text. At 1920 × 960, High effects alone nearly consume the 16.7 ms budget for 60 fps. Balanced is the quickest option for more headroom today. Presets and defaults are unchanged.

## Steady rendering

Chrome on an M1 Pro, ANGLE Metal. Median ms/frame for moving cameras in the same two scenes, with three posed operators outdoors and two indoors. Six batches of 12 frames, synchronizing via readback once per batch. These timings exclude live simulation and HUD. They measure render throughput, not displayed fps.

| Preset and internal pixels | Yard | Freight |
| --- | ---: | ---: |
| High, 2784 × 1392 | 18.83 | 20.95 |
| High, 1920 × 960 | 15.51 | 15.63 |
| Balanced, 1920 × 960 | 10.55 | 10.23 |
| Performance, 1080 × 540 | 8.24 | 5.50 |

In a separate High run, suppressing main-camera draws saved **11.8–12.6 ms** of 18.7–19.5 ms. The full frame submitted 2.1–3.2 million triangles across 386–525 draws including secondary views. Suppressing volumetric lighting saved 1.1–2.3 ms, skinned characters 1.2–2.0 ms, reflections 1.4–1.8 ms, weapon draws 0.7–0.9 ms and the final composite about 0.5 ms. The original muzzle illumination cost about 0.3–0.6 ms during flashes. These tests overlap and include driver overhead. Do not sum them.

## Firing hitch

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

## Multiplayer movement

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

## Options in priority order

1. **Adaptive resolution.** Scale the world toward native resolution under load. Keep the HUD separate. Watch for shimmer and avoid rapid resizes.
2. **Reduce geometry and overdraw.** Cull smaller spatial chunks and use distant character and prop LODs. Preserve nearby quality and collision geometry. Measure the extra draw calls.
3. **Scale secondary passes.** Update reflections less often on slow turns and lower volumetric resolution with depth-aware upsampling. Check water trails, silhouettes and shaft flicker.
4. **Reduce firing outliers.** Benchmark a spatial BVH for cover and tighter per-limb rejection for actors. Keep exact triangle confirmation. Simplified hitboxes are cheaper but would change gameplay.
5. **Larger changes.** Profile recording, workers, memory pressure and neural bots separately. Try texture compression or streaming for memory stalls, workers or WASM for measured CPU work, and a WebGPU prototype for GPU culling or tiled lighting. A language port alone leaves the pixel workload intact.

## Repeat locally

With Vite on port 5173, run `node tools/shot-profile.mjs` and `node tools/shot-profile.mjs --shotgun`. The timing probes run only in the test tab. For the render sweep, use the existing optics harness with a device scale of one.

```sh
export ACTORS='{"rear":[[-1,14,0],[1,11,0],[-4,13,0]],"freight-in":[[-13,3,0],[-14,1,0]]}'
for setting in 2784/1.45 1920/1.45 1920/1 1440/0.75
do
  WIDTH=${setting%/*} QUALITY=${setting#*/} BENCH=6 KIT=0 node tools/optics-study.mjs previews/frame-profile rear freight-in
done
```
