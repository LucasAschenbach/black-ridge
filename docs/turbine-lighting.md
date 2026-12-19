# Sector lighting

The map uses the existing Three.js WebGL renderer. The static bake is checked in as `public/hall.bin`. It must be rebuilt after changing the hall's position, surrounding blockers, sun direction or large static surfaces. The browser only needs the binary. The compiler and capture tool are for development.

## Yard

Follow [the full rebuild procedure](development.md#rebuild-the-light-volume) whenever the map changes. In yard mode the exporter includes the entire yard and the freight compressor gallery. The `--yard` bake writes a 136 × 24 × 104 RGBA8 volume on a half-metre grid starting at (−35, 0, −26), followed by a 544 × 416 RGBA8 floor chart. The RGB channels hold square-root encoded irradiance from the sky, diffuse bounce and fixed work lights. Alpha holds solar visibility. The shading pass uses the floor chart on horizontal ground surfaces for finer contact shadows. The 2,263,040-byte file is loaded once per session.

## Turbine-only preview

From the repository root with dependencies installed, Chrome available to Playwright and Clang on PATH, run

```sh
clang++ -O3 -std=c++17 -pthread tools/hall-bake.cpp -o /tmp/hall-bake
EXPORT=1 node tools/hall-study.mjs previews/hall-bake turbine
/tmp/hall-bake previews/hall-bake/hall.f32 public/hall.bin
node tools/hall-study.mjs previews/hall-after
npm run verify
```

The first Chrome run loads the existing bake to initialize the game. It exports triangles from the static yard and instanced props before gameplay starts. The image taken during export still shows the previous lighting. The second Chrome run captures the updated scene at eight fixed cameras, including the first-person view and an exterior control. Pass camera names after the directory to select a subset.

## Data layout

- Each triangle in the temporary export has twelve float32 values, three world-space positions followed by an approximate linear RGB albedo. Compressed maps use a neutral fallback. Glass transmits sunlight. Actor poses and effects are excluded.
- The C++ baker traces sky visibility and a single diffuse bounce using a bounding volume hierarchy. Six 40 × 28 × 40 RGBA8 volumes store irradiance toward +X, −X, +Y, −Y, +Z and −Z. RGB is square-root encoded. Alpha holds six offset sun visibility tests per cell for weapon lighting.
- A 160 × 352 RGBA8 atlas follows the volumes. The first 160 rows cover the floor. Four 48-row strips cover the inner north, south, west and east walls. The atlas and volume must stay in sync with the shader in `hall-light.js`.
- A 640 × 640 R8 sun depth map closes the file. It encodes the first blocker along each sunlight ray by its world Z coordinate in the range [−15, 1] metres. The shaft shader projects each point to the same plane at Z = −7.
- One static reflection cube is captured at startup with the actors hidden. Box projection approximates depth for metal highlights. The separate planar reflection supplies moving reflections on the wet floor at high quality.

The bake assumes a fixed sun and static surroundings. Moving characters cast direct shadows. Their indirect bounce is omitted. Check the door thresholds, the turbine shaft, the gallery valves and the reflected windows when tuning the result.

## Surface paint

Use `paintLine(x, z, width, depth, rotation, white)` during level assembly for horizontal road and warehouse paint. Call it before `serviceMarkings()` finalizes the world-space mask. The slab shaders apply paint before wet reflections. Vertical hazard bands still use the post material. The `paint` view in the capture script puts the camera 18 cm above the turbine floor for inspection.

### Parked vehicle shading

Rebuild the vertex exposure data whenever the forklift mesh or vertex order changes. The lift and hall bakers share the ray intersection code in `tools/scene-rays.h`. The two unsigned bytes per vertex encode sky visibility and exposed edges. All four lifts share the buffer.

```sh
node tools/lift-study.mjs /tmp/lift.mesh
clang++ -O3 -std=c++17 tools/lift-bake.cpp -o /tmp/lift-bake
/tmp/lift-bake /tmp/lift.mesh public/lift.bin
MEASURE=1 LIFT=1 node tools/hall-study.mjs previews/map-lift-final
```

The timing test reports the median of 13 six-frame batches in the side, apron and turbine views, with a GPU readback per batch. These are stationary scene measurements without combat or HUD.
