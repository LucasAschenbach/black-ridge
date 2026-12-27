# Sector lighting

The browser runs Three.js on WebGL 2. The native baker traces the static yard and both halls offline. The resulting `public/lighting.bin`, `public/hall.bin`, `public/freight.bin` and four `public/ridge/light-*.webp` reflection atlases are checked in. Rebuild them after changes to the sun, large static surfaces or surrounding blockers. The game loads the baked data and renders moving shadows, puddle reflections and air in real time.

## Yard

Follow [the full rebuild procedure](development.md#rebuild-the-light-volume) whenever the map changes. In yard mode the exporter includes the entire yard and the freight compressor gallery. The `--yard` bake writes a 136 × 24 × 104 RGBA8 volume on a half-metre grid starting at (−35, 0, −26), followed by a 544 × 416 RGBA8 floor chart. The RGB channels hold square-root encoded irradiance from the sky, diffuse bounce and fixed work lights. Alpha holds solar visibility. The shading pass uses the floor chart on horizontal ground surfaces for finer contact shadows. The 2,263,040-byte file is loaded once per session.

## Freight work lights

The three suspended fixtures share a circuit. `public/ridge/freight-light.bin` stores a pair of 40 × 20 × 40 volumes in 256,000 bytes. One field records direct visibility of each fixture. The second stores the color and directional weighting of one diffuse bounce. [The baker](../tools/freight-transfer.h) uses 32 visibility tests per diffuser and 384 rays per cell for the indirect response. Runtime evaluation reuses the unused upper-right part of the floor atlas, leaving the wet paving within the existing sampler limit.

Rebuild after moving the fixtures, their blockers or painted surfaces in Freight. Use a separate export because this one cuts the triangle soup down to the room and its surroundings and includes vertex and instance paint.

```sh
WORKLIGHT=1 EXPORT=1 YARD=1 node tools/hall-study.mjs previews/freight-transfer export-only
clang++ -O3 -std=c++17 -pthread tools/hall-bake.cpp -o previews/freight-transfer/bake
previews/freight-transfer/bake previews/freight-transfer/yard.f32 public/ridge/freight-light.bin --worklights
node --test tests/worklights.test.mjs
```

In the local Vite game, face the service aisle under the tubes. In the console run `const { setFreightPower } = await import("/src/render/worklights.js")`. Compare `setFreightPower(0)`, `setFreightPower(1, 0)` for direct light alone and `setFreightPower(1)` for normal operation. The same input controls the luminous glass, world and first-person lighting. Static reflections and the general sky bake retain their capture lighting. Actors receive light from the field but cannot change the baked occlusion. This works for dimming fixed sources without retracing the hall.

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
- For each hall the C++ baker traces sky visibility and up to two diffuse reflections through a bounding volume hierarchy. It samples direct light at the first hit and traces a cosine-weighted ray from there to the sky or a second surface. Six 40 × 28 × 40 RGBA8 volumes store irradiance toward +X, −X, +Y, −Y, +Z and −Z. RGB is square-root encoded. Alpha holds six offset sun visibility tests per cell for weapon lighting.
- A 160 × 352 RGBA8 atlas follows the volumes. The first 160 rows cover the floor. Four 48-row strips cover the inner north, south, west and east walls. Freight uses the same layout with the grid moved 26 metres west, 10 metres south and floor samples raised 35.5 mm. The runtime stacks the two sets of six lobes in one 40 × 28 × 480 texture. Both room charts fit above the yard contact field in one 544 × 768 texture, keeping the road shader within 16 samplers.
- A 640 × 640 R8 sun depth map closes the file. It encodes the first blocker along each sunlight ray by the Z coordinate in the Turbine grid from −15 to 1 metre. The shaft shader projects points to the plane at Z = −7 in this grid. `src/render/sun-film.js` projects each room’s window transmittance and the two depth fields into a single RGBA texture. The half-resolution lighting pass uses this data to shade the mist.
- `tools/reflection-bake.mjs` captures the two rooms, Dispatch and the loading apron without actors at twice the target face resolution. It filters in linear light and packs all levels of each cube into a log-encoded WebP with four-pixel guards. The game decodes to RGB9_E5. If an atlas is missing it captures just that cube on the GPU. Use `node --test tests/probe-atlas.test.mjs` to check layout and precision.
- The player body shares the other operators’ rig, loadout and pose code. Layer 2 feeds the moving sun shadow, and layer 3 includes the local body in the planar reflection on High. The first-person camera sees the separate weapon and hands. The sun cache restores the old footprints before drawing the current ones.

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

### Exterior HDR and first-person camera

The visible sky uses [Citrus Orchard Road Pure Sky](https://polyhaven.com/a/citrus_orchard_road_puresky). Run `node tools/cloud-field.mjs /path/to/citrus_orchard_road_puresky_8k.hdr` to rebuild the log-encoded cloud field. `node tools/terrain.mjs` builds ridge profiles and slope textures from the three alpine cutouts with ImageMagick. The game uses the rock and forest maps for close detail.

Fetch the [USGS 3DEP elevation tile](https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/n49w122/USGS_13_n49w122.tif) and run `uv run tools/cascade-terrain.py /path/to/USGS_13_n49w122.tif` to rebuild `basin.bin`, `basin.webp` and `firs.webp`. The binary stores elevation as a slope on logarithmically spaced rings. The atlas holds baked light and broad surface colour. The three ranges, forest and valley fog move relative to one another in both the world and the reflected camera. Their light matches the fixed sun.

Muzzle flashes share the surface shader with the baked light. The two strongest nearby sources get short light pulses. Each checks two nearby collision boxes for occlusion, so small objects can still leak light. Use `FLASH=local node tools/optics-study.mjs previews/flash intake-wall bay` and repeat without `FLASH` for the neutral view.

The eight shipping containers sit one level high. Palletized turbine cases and transformers share the container wear and normal maps, with a shorter panel height for the seams. Rebuild both lighting volumes after moving these loads.

The rifle samples the yard light volume at the camera and transitions to signed probes indoors. The view model and map share an HDR target. The weapon projection maps depth into the nearest eighth of the range. On High, the atmospheric and motion passes skip that range. The focus pass reconstructs the distance to the sights with the weapon camera’s near and far planes.

The red-dot glass is transparent and preserves the depth of the yard. During aim the motion pass shortens blur samples near the optical axis so a pan cannot drag the dot across the glass. With the game running locally, `node tools/focus-profile.mjs` compares a fixed view with focus on and off and with a simulated fast pan. It checks the aiming area and the surrounding scene separately at 720p and 1080p.

While the S–12 is raised, a wider camera draws the yard and a second camera draws the magnified field into a square texture. Both cameras share the player’s position and direction. The ocular shader samples the field and projects its reticle from the same origin. The apparent pupil moves with the tube. Ally markers use the projection visible through the glass or the one visible beside the housing. With cached shadows the narrow pass runs first, preserving one full-size multisample resolve.

Above 2.6 million output pixels the colour target and its mipmaps use R11F_G11F_B10F where the device supports the required multisampling. This halves colour storage, with less precision in gradients than RGBA16F. The optical field uses its own linear texture, capped at 1536 pixels on High and 896 on other presets. Depth, exposure and atmospheric data keep their original formats.

Use `MEASURE=1 PORT=1 node tools/hall-study.mjs previews/map-port` to capture first-person views. The fixed benchmarks include the active rifle, with no actors or HUD.

### Freight surface maps

Use the CC0 sources listed in `public/ridge/credits.txt`. Save the 2K JPG sets for Green Metal Rust and Rusty Metal 05 as `<id>.jpg` (diffuse), `<id>-nor_gl.jpg` and `<id>-Rough.jpg` in a temporary directory. Save the Brown Mud Leaves 01 1K diffuse and GL normal there as `silt-diff.jpg` and `silt-nor_gl.jpg`. Run `node tools/steel-maps.mjs /path/to/scans` with FFmpeg and libwebp. The steel mask stores wear, paint variation and roughness in RGB. The soil map stores the horizontal normal components and luminance. These textures contain linear data.

Run `node tools/field-check.mjs freight-final` to capture a local match at player height, including the HUD and bots. The harness pins the player's position and restores health between frames. It checks container bounds against the simulation, graphics errors and camera coordinates. Bot movement and shot timing can vary.
