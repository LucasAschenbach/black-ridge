# Black Ridge engine

Black Ridge runs a JavaScript simulation and a custom Three.js WebGL 2 renderer. **Keep the playable renderer on WebGL 2 while improving the asset pipeline, visibility and lighting.** The current [measurements](frame-profile.md) favor spending fewer pixels on expensive surfaces. GPU cluster rejection starts to pay for itself only in the densest of the synthetic tests. A full migration would also have to reproduce the materials, shadows, optics and animation paths.

## Where to spend the next millisecond

The current map has a fixed sun and static buildings. In the original 2784 × 1392 camera tests on an M1 Pro (the updated column used scaling, now opt-in as Adaptive), the whole renderer has 16.67 ms to sustain 60 Hz. These are medians, before the match simulation and HUD.

| View | Original | Updated | Time left for everything else |
|---|---:|---:|---:|
| Turbine | 15.79 ms | 10.88 ms | 5.78 ms |
| Yard | 19.16 ms | 13.07 ms | 3.59 ms |
| Freight | 20.71 ms | 14.42 ms | 2.24 ms |
| Magnified scope | 27.81 ms | 16.02 ms | 0.64 ms |

The remaining time uses the unrounded medians. The scope and Freight still exceed the 14 ms render target. Favor detail that can be streamed locally or baked into the surface, and retest those two views before adding a full-screen effect. For a new scan, start with the [import and inspection workflow](development.md). In the current map, the concrete upgrade shares a single extra index list across 26 instances.

## Frame pacing and GPU load

The [frame pacer](../src/render/pacing.js) limits rendering to 60 FPS by default, 30 FPS when selected and the display refresh rate when the limit is disabled. Menu navigation and controller polling continue on each animation callback while the lobby portrait redraws at 20 FPS. During a match, input, simulation, view-model animation, audio and recording continue on browser callbacks. Camera motion blur and visor movement use the time since the last rendered frame. The 30 FPS limit gives Adaptive a longer deadline so scheduled gaps do not count as missed frames.

High computes fog, sun shafts and contact shade on a grid with a target budget of 960 × 540 samples. Its dimensions stay between one third and one half of the shaded world dimensions. The compositor uses full output depth to preserve edges. The world, scope and weapon keep their resolution and detail selection.

## One frame on High

```mermaid
flowchart TD
  I[Input and match state] --> S[Move, shoot and animate]
  S --> A[Spatial audio and replay events]
  S --> V[Prepare camera, transforms and foot contacts]
  V --> D[Update moving sun shadows]
  V --> C[Select visible cells and detail per view]
  C --> R[Refresh puddle mirror if needed]
  C --> L[Capture the prism or marksman lens when visible]
  C --> W[Draw wide world]
  B[Offline light grids, lamp response and probes] --> W
  D --> W
  R --> W
  W --> T[Reconstruct to output color and depth if scaled]
  T --> G[Draw full-size hands and weapon]
  L --> G
  G --> F[Depth-aware fog and shafts]
  F --> P[Exposure, focus and color]
  P --> H[Visor and HUD]
```

- **Scene preparation.** [The frame loop](../src/main.js) updates local play or consumes [network state](../multiplayer/client.js). The [shot index](../src/render/shot-trace.js) splits the original triangle sets along the widest extent of their centers. A synchronous volley reuses joint transforms, posed bounds and skinned vertices. The [comparison test](../tools/shot-study.mjs) checks the ordered intersections against the original faces, independent of render detail and camera visibility.
- **Visibility and assets.** [Spatial cells](../src/render/spatial.js) reject hidden groups. Each camera separately selects [site detail](../src/render/site-detail.js) and [operator detail](../src/render/actor-detail.js) using projected size. Site meshes use estimated simplification error, a 15% dead band and separate histories. The main view targets 0.72 pixels, the magnified lens 0.52 and the mirror 1.15. The projected errors are estimates. Silhouette and seam checks still matter. The [builder](../tools/site-detail.mjs) remaps existing attributes and writes compact index data for 19 source meshes. Missing or unmatched levels leave the original indices intact.
- **Streaming and memory.** Nearby barriers request the original high-detail triangle list from a separate buffer. All copies share the download and the resident vertex attributes. Geometry changes are confined to color passes. Bullets and sun depth use the same fallback form as before. [Asset loading](../src/assets.js) shares image sources across repeated materials, with independent UV transforms. It releases glTF parsers after setup except where they supply a late accessor. Two-channel tangent-space normals let the shader reconstruct the third component on many props and garments. Skin, eyes and first-person weapons keep all three components. Standard roughness samples green. On nonmetallic props, the packed occlusion and roughness channels fit together in RG8.
- **Light and shade.** The [baker](../tools/hall-bake.cpp) traces indirect light and sunlight visibility. A [prefiltered sky](../tools/sky-bake.mjs) supplies roughness-dependent radiance without a runtime float render pass. Four [local probes](../src/render/probe-atlas.js) capture the halls, Dispatch and apron. The [Freight transfer grid](../tools/freight-transfer.h) holds fixed-geometry shadowing and single-bounce response to its three lamps. [Power](../src/render/worklights.js) can vary at runtime. The [material hook](../src/render/irradiance.js) applies room lights and probes before cavity occlusion, including on packed operator atlases. The [sun](../src/render/rendering.js) reuses static depth with [filtered moving shadows](../src/render/sun-filter.js). [Ground contacts](../src/render/ground-contacts.js) follow animated soles, knees and torso in one instanced draw. Moving walls, the sun or lamps can require a [rebake](turbine-lighting.md).
- **First-person lighting.** The [arms and gun](../src/render/weapon-sun.js) sample the static sun atlas at their projected world positions. Their independent shadow map handles self-shadowing. High also samples the yard and hall irradiance grids at the surface. The atmospheric pass excludes weapon depth when estimating occlusion on nearby walls.
- **Wet ground.** The [paving generator](../tools/setts.mjs) packs geometric height into blue and slopes into red and green. [Loose stones](../src/world/materials/ground-relief.js) use the same height field as the joints. High traces short view rays on nearby exposed paving. The effect fades with distance and standing water.
- **Optics.** The [mirror](../src/render/daylight.js) crops the reflected view and reuses recent frames. Distant puddles can reuse a reflection for 48 ms, or up to 64 ms with a steady camera or a fully settled scope. The limit returns to 32 ms when aiming at nearby ground. Quick turns and cuts force a fresh capture. All weapons converge on a 52° vertical field of view. The [magnified view](../src/weapons/eyepiece.js) crops a second camera to the visible glass with padding for distortion. Only Vale’s fully settled scope can use half width and height outside the glass. The 2× prism keeps the surrounding scene at its normal resolution. The [compositor](../src/render/cinema.js) restores world depth before reserving its nearest eighth for the weapon. On High, a two-channel buffer capped at 320 rows carries the near blur radius and silhouette coverage. The [aperture filter](../src/render/focus.js) integrates the linear HDR frame at a radius that varies with inverse depth. The sharpness pass falls away as the footprint grows. Run `node tools/focus-profile.mjs` against port 5173 to check edge width, fine-line contrast, aim clarity and cost at 720p and 1080p. It prepares the blur, depth copy and Adaptive reconstruction in the [lobby shader batch](../src/ui/lobby.js) to avoid waiting for a shader at first zoom. Scope glass, irons, HUD and the first-person model retain their own resolution. Fog sampling follows the length of the ray through the halls. Balanced and Performance skip the planar mirror and use a simpler finish.
- **High with Auto resolution.** Auto renders the world at the displayed output size, capped at 1.45 times the CSS dimensions on high-density screens. Subtle motion blur preserves part of the current pixel and limits trails to six pixels. Strong still allows twenty.
- **High with Adaptive resolution.** The [budget controller](../src/render/resolution.js) starts large outputs above 2.6 MP near 1.76 MP of world rendering. It can adjust after sustained misses or sustained headroom while playing. It consults nonblocking GPU queries where available. World scale has a 62.5% linear floor, with a higher floor at smaller sizes. [Reconstruction](../src/render/reconstruct.js) combines two alternating color and depth samples, reprojects the preceding raw frame and checks surface agreement. Geometry selection for operators and props uses the reconstructed output height, so a change in shading resolution alone cannot demote their meshes. There is no recursive accumulation. Thin edges and fast reveals remain the sensitive cases. An explicit resolution, including Native, locks world scale at 1 for that output. The defocused area around Vale’s scope still uses its separate pass.

## Inspect a frame in the local range

Open **F2 → Render view** on localhost. Use **←** and **→** to cycle views during play or click the arrows beside the selector. The **[** and **]** keys also work. **F4** alternates between Lit and the last selection. **H** hides the weapon and lens. The [inspector](../src/render/range-views.js) stays out of the public build. Run `npm run test:views` to exercise the cameras, presets and return to normal play.

| View | What to look for |
| --- | --- |
| Triangles | Each visible face gets a colour from its three vertex indices. The edges fade on subpixel triangles. |
| Mesh detail | Walk toward cover or use the scope. Green is the close scan, slate the base mesh, blue through red progressively simpler index buffers. |
| Face normals | View-space geometric normals reveal discontinuities in the mesh. |
| Overdraw | Opaque and cutout layers add together with the depth test off. Bright areas indicate potential overlap. Use a GPU timer for actual cost. |
| Depth | Axial distance in metres from the eye for that pass. |
| Blur radius · High | The aperture radius in output pixels. Aim to check where the foreground and periphery soften. |
| Contact shadows · High | The resolved screen-space occlusion factor. White means no attenuation. |
| Atmosphere · High | Cyan traces volumetric light and amber traces sun glare. |

The five geometry views replace the normal material and finishing passes. The range reports submitted triangles separately for the world, magnifier and weapon. **World ½** uses the settled scope's half-size detail selection, drawn at full size for inspection. The three High views use the compositor's live inputs. Switch back to **Lit** before comparing frame times.

The focus pass filters contact shading, fog distance and scattered light over the colour aperture. Reconstructing them from a single sharp depth sample would trace silhouettes back onto the blurred image. The wet road uses a wider reflected projection inside the existing texture so the camera edges stay within the local reflection during small movements.

## When to move to a new backend

1. **Start from an asset requirement.** [Nanite](https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-virtualized-geometry-in-unreal-engine) uses a hierarchy of geometry clusters selected by projected error and streamed on demand. Our [WebGPU experiment](../tools/cluster-study.mjs) tests only resident opaque cluster visibility and compaction. The fourfold density test splits triangles on the same surfaces. It says little about quality, cracks, bandwidth for unique assets or cache misses. Test a real high-detail turbine, pipes and gantry set with conventional LODs first. Add hierarchical selection and streaming if this actually runs into a geometry or residency limit.
2. **Require a matched render before replacing WebGL.** Use the Freight doorway looking into the yard. Reuse scene data, animation and gameplay. Port concrete, glass, wet ground, probes and sun shadows first. Three's [WebGPU renderer](https://threejs.org/manual/pages/webgpurenderer) requires replacing the GLSL material hooks with node materials and TSL, or writing custom WGSL passes. Compare identical pixels, effects, CPU submission time, allocations and startup on a second GPU. Include camera turns and hidden surfaces becoming visible.
3. **Invest in dynamic light when the level calls for it.** A fixed sun, stable geometry and dimmable lamps are good fits for precomputed transport. The current lamp grid cannot handle a moving source, a new opening in a wall or arbitrary emissive geometry. If those become gameplay requirements, test a dynamic irradiance grid or surface cache with visibility and probes for offscreen surfaces. [Epic's published Lumen budgets](https://dev.epicgames.com/documentation/en-us/unreal-engine/lumen-performance-guide-for-unreal-engine) are a useful scale reference for GI, reflections and volumetric fog on consoles. They cannot forecast browser cost.

**Performance targets for subsequent changes.** Aim for ≤14 ms median throughput per rendered frame and a 60 Hz live 95th percentile on the reference Mac. Keep separate numbers for the magnified lens, worst shots, cold starts, memory, recording and online play. Test turning, stale reprojection, recent deaths, reflection-only geometry and muzzle flashes as well as still frames. Repeat on a second GPU before making a backend switch.
