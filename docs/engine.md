# Black Ridge engine

Black Ridge runs a JavaScript simulation and a custom Three.js **WebGL 2** renderer. Its strongest shortcut is the fixed sun. We trace the site offline, then spend live rendering time on what changes as you move.

## One frame on High

```mermaid
flowchart TD
  I[Input and match state] --> S[Move, shoot and animate]
  S --> A[Spatial audio and replay events]
  S --> V[Prepare camera and scene transforms]
  V --> D[Update moving sun shadows]
  V --> R[Refresh puddle mirror when needed]
  V --> C[Cull hidden geometry]
  B[Offline light grids and reflection probes] --> W[Draw visible world]
  D --> W
  R --> W
  C --> W
  W --> G[Draw hands and weapon with a second lens]
  G --> F[Half-resolution fog and shafts]
  F --> P[Exposure, focus and color]
  P --> H[Visor and HUD]
```

- **Before play.** The [C++ baker](../tools/hall-bake.cpp) traces indirect light and sunlight visibility. Four [reflection probes](../src/render/probe-atlas.js) capture the halls, Dispatch and apron. Moving a wall or changing the sun can require a [rebake](turbine-lighting.md).
- **At runtime.** [The frame loop](../src/main.js) updates local play or consumes [network state](../multiplayer/client.js). Bullet queries test [indexed geometry](../src/render/shot-trace.js) independently of the visible draw list. [CPU culling](../src/render/spatial.js) already skips packets outside the camera or fully behind solid cover.
- **At the lens.** [Sun shadows](../src/render/rendering.js) reuse static depth. The [puddle mirror](../src/render/daylight.js) crops the reflected view and reuses recent frames. The [compositor](../src/render/cinema.js) reserves the nearest eighth of depth for the weapon and draws the [visor](../src/ui/visor.js) last via the frame loop. Balanced and Performance skip the planar mirror and use a simpler finish.

## Where to spend the next millisecond

Median render time on the M1 Pro. A 60 fps frame has **16.67 ms** for the game. These [camera tests](frame-profile.md) exclude live gameplay and HUD.

| Internal image | Yard | Freight |
|---|---:|---:|
| High · 2784 × 1392 | 18.83 ms | 20.95 ms |
| High · 1920 × 960 | 15.51 ms | 15.63 ms |
| Balanced · 1920 × 960 | 10.55 ms | 10.23 ms |

Lowering resolution alone saved **3.32–5.32 ms**. Removing main-camera draws saved about **12 ms** in a separate test, which includes pixel shading as well as geometry. That is the upper bound for eliminating that work, not a forecast for GPU culling.

## Proposed sequence

1. **Recover headroom on WebGL 2.** Scale world resolution slowly under load. Keep the HUD sharp and test a separate full-resolution weapon pass against the current shared depth buffer. Compare foliage shimmer, sight clarity and doorway edges while turning. Test simpler distant geometry and cheaper mirror materials independently. Keep the shotgun's CPU spikes on a separate track.
2. **Build one matched WebGPU scene.** Use the Freight doorway looking into the yard. Reuse scene data, animation and gameplay. Port concrete, glass, wet ground, probes and sun shadows first. Three's [WebGPU renderer](https://threejs.org/manual/pages/webgpurenderer) requires replacing our GLSL material hooks with node materials and TSL, or writing custom WGSL passes. Keep WebGL 2 playable throughout. Compare identical pixels and effects before crediting any speedup.
3. **Test [Nanite-style geometry](https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-virtualized-geometry-in-unreal-engine).** Build a hierarchy of small triangle groups offline for turbine housings, pipes and gantries. Select by projected error, reject hidden groups against a depth pyramid, then compact indices for [indirect draws](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/drawIndexedIndirect) per material. Start resident in memory. Add streaming only under memory pressure. Compare against conventional LODs, including preprocessing, cracks and fast turns. Keep glass, foliage and characters on their existing paths initially.
4. **Test [Lumen-style bounce](https://dev.epicgames.com/documentation/en-us/unreal-engine/lumen-technical-details-in-unreal-engine).** Keep the bake for stable lighting. Add only the change in indirect light from a switchable Freight work lamp. Trace visible surfaces at reduced resolution, fall back to local probes for offscreen surfaces and reject stale history on motion. Check for light through walls and trails on moving operators. Only investigate distance fields or a surface cache if offscreen errors justify them.

**Proposed release gate.** Repeat the same player-height route across Yard, Freight and Turbine, then run live 4v4 with rifle and shotgun bursts. Target ≤14 ms median render time and ≤16.7 ms at the 95th percentile for live frame intervals on the reference Mac. Record cold start, memory and worst shots separately. Ship each experiment only if it improves quality at equal cost or reduces time at equal quality. Test a second GPU and the WebGL fallback before switching defaults.
