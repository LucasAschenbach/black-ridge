# Art, audio and attribution

[Back to Black Ridge](../README.md) · [In-game credits](https://black-ridge-sector-07.floralteal256.chatgpt.site/credits.html)

The [Black Ridge Attribution License](../LICENSE.txt) covers original contributions. For example, an operator combines a Black Ridge uniform with third-party meshes and animations. Credit Black Ridge for the uniform and check the [source terms](../public/actor-credits.txt) before reusing the complete model. An unchanged [CC0 asset from Poly Haven](https://polyhaven.com/license) on its own requires no Black Ridge credit.

Keep the applicable source notices and license files with redistributed assets. The game includes the SIL Open Font License for [Barlow Condensed](../public/fonts/OFL.txt) and [Rajdhani](../public/fonts/rajdhani-OFL.txt). The [Basis Universal transcoder](../public/basis/README.md#license) has its own license.

## Browser variants

The mobile materials in `public/mobile` inherit the credits for their corresponding original paths. Regenerate them from the repository root with `node tools/mobile-assets.mjs` after updating the operator, weapon or environment assets. The script uses ImageMagick 7 and the included Basis transcoder. It writes the variant list to `src/render/mobile-assets.json`. Run `node --test tests/mobile.test.mjs` to compare each GLB's non-image data with the original, including compressed buffer views.

The AAC sound effects in `public/audio/aac` use the same sources and credits as the Ogg clips in `public/audio`. Run `node tools/audio-fallback.mjs` with FFmpeg installed to regenerate them. Web Audio tries the existing Ogg bank first.

## Black Ridge Vector

The [Vector wordmark](wordmarks/vector.svg) supplies the original ten letterforms for the all-caps display face used in the logo and headlines. [Download the desktop font](wordmarks/BlackRidgeVector.ttf) or use the [WOFF2 webfont](../public/fonts/black-ridge-vector.woff2). The face includes A–Z, numerals and common headline punctuation. Lowercase input maps to capitals.

Run `uv run tools/build-vector.py` from the project root to rebuild both formats. The game uses Barlow Condensed for smaller text and gameplay readouts. The match report and live standings use the Latin WOFF2 files for [Rajdhani](https://fonts.google.com/specimen/Rajdhani) Medium and Bold by Indian Type Foundry.

## Assets

The project uses these CC0 environment assets from Poly Haven.

- [Citrus Orchard Road](https://polyhaven.com/a/citrus_orchard_road_puresky) for the photographed sky, plus [Kloofendal](https://polyhaven.com/a/kloofendal_48d_partly_cloudy) and [Lonely Road Afternoon](https://polyhaven.com/a/lonely_road_afternoon_puresky) for environment lighting
- [Asphalt 02](https://polyhaven.com/a/asphalt_02)
- [Concrete Wall 004](https://polyhaven.com/a/concrete_wall_004)
- [Concrete Road Barrier 02](https://polyhaven.com/a/concrete_road_barrier_02) with resident simplified indices, the original 23,822-triangle scan streamed on approach, and 2K WebP color and tangent normal maps. The 1K JPEGs remain as fallbacks. [Rebuild the mesh levels](development.md#site-geometry) after replacement.
- [Wooden Crate 01](https://polyhaven.com/a/wooden_crate_01) with simplified triangle indices for repeated instances
- [Barrel 01](https://polyhaven.com/a/Barrel_01) and [Utility Box 01](https://polyhaven.com/a/utility_box_01)
- [Rusty Metal Sheet](https://polyhaven.com/a/rusty_metal_sheet), [Rusty Metal 03](https://polyhaven.com/a/rusty_metal_03) and [Rough Linen](https://polyhaven.com/a/rough_linen)
- [Overhead Crane](https://polyhaven.com/a/overhead_crane), [Exterior Aircon Unit](https://polyhaven.com/a/exterior_aircon_unit), [Portable Generator](https://polyhaven.com/a/portable_generator) and [Bermuda Grass](https://polyhaven.com/a/grass_bermuda_01)

See [Poly Haven’s CC0 license](https://polyhaven.com/license). The program loads all assets locally.

The [forklift by tevy](https://tevy.dev/models/forklift) is CC0. Its compressed textures use the [Basis Universal transcoder](https://github.com/BinomialLLC/basis_universal) bundled with Three.js.

### First-person art

The gloved arms, first-person props, rig and holographic sight include CC BY 4.0 assets via [cktang88/3d-fps](https://github.com/cktang88/3d-fps/tree/417d708ea2f14a925d830226d11884182d119e60). [Credits, source links and modifications](../public/credits.html) are included with the game. Keep the attribution page with any redistribution. The animation curves, arm solver, camera motion and effects are original to this project.

Flint uses the supplied Model 680 with a moving pump, foregrip, bolt, trigger and shell carrier. The Remington supplies the shotgun hand rig. Vale uses the original VSS with a rebuilt eyepiece, moving focus collar and action. Older models remain in the working tree for comparison. Check redistribution rights for community ports before publishing.

The `FPArms` meshes in `shotgun.glb` and `vss.glb` include fitted glove vertices and normals. Flint’s trigger hand uses the matching AR–7 glove shape to repair collapsed knuckles. Vale’s support fingers fit the [fore-end pose](../src/weapons/grip.js). Preserve those attributes when repacking the weapons. The phone pack uses the same geometry. Run `npm run test:field-kit` to check the animated finger surfaces, joint angles and grip contact.

The AR–7 and VX–9 use the original `HoloOptic` frame from `public/view/optics.glb`. [Open sights](../src/weapons/open-sights.js) fits the glass. The [combiner shader](../src/world/materials/condensation.js) projects the ring, dot and four ticks through the moving window. The B–6 and both pistols use the iron sights built into their own meshes. [The S–12 eyepiece](../src/weapons/eyepiece.js) uses a second camera inside the curved ocular and an etched reticle. The illumination control sits opposite the support hand so the glove can turn the collar. To update the inventory images, run `node tools/part-sheet.mjs holo reflex`.

[Pack the shotgun](../tools/pack-680.py) from the unpacked source with Python, Assimp and cwebp. [Rebuild the VSS surfaces](../tools/vss-surface.mjs) with Node, FFmpeg and cwebp. Start from the original atlas for each bake. The [capture commands](development.md#weapon-and-character-studies) cover poses, shell feeding, inspection and sight alignment.

### Sound

[Weapon sound sources](../public/audio/weapons/credits.txt) cover the three audio banks for gunshots, moving parts and the S–12. Animation events trigger handling sounds at the point of contact.

Wet footsteps use separate takes for gravel, walking through shallow water and running. To rebuild the 24 takes, download the three MP3s in [puddle credits](../public/audio/puddle-credits.txt) in the order listed. Run `python3 tools/puddle-bank.py boots.mp3 shallow.mp3 rock.mp3` from the repository root with FFmpeg on the path.

*Held Under Restraint* plays in the lobby. Two edits of *Countdown to Impact* cover the closing stretch and the final result. Both tracks were created with Suno. The earlier score in `cold-front.mp3` and `overtime.mp3` is retained for comparison. Check music rights separately before reuse. The CC0 notices below apply to the listed effects.

[Wind1](https://opengameart.org/content/wind1), [Footsteps](https://opengameart.org/content/footsteps-0) and [Metal Impact Sounds by Brian MacIntosh](https://opengameart.org/content/metal-impact-sounds) are CC0. Additional CC0 effects from [The Free Firearm Sound Library](https://github.com/buddingmonkey/FreeFirearmsSFXLibrary) via the same collection include Operation Steel Tide edits. Wind is compressed to mono AAC. The game mixes these samples with synthesized effects.

Vale’s S–12 blends a suppressed shot with the [attack of the original rifle](../tools/audio/s12-attacks.flac). The game mixes in the bolt click, a short stereo reverb outdoors and the turbine hall acoustics indoors. Run `uv run tools/sniper-bank.py` from the repository root with Node and FFmpeg on the path to rebuild both the Ogg and AAC files.

### Character and animation

Rook, Flux, Vale and Flint each have their own body built for this project. A cloth solver drapes the uniforms and a parametric kit builds the vests, pouches, belts, packs and armour. The [operator pipeline](../tools/operators/README.md) regenerates the uniform, balaclava, skin, eyes and gear, bakes the maps and packs the GLB files. Their fabric and gear detail comes from the operator reference sheets in [tools/operators/reference](../tools/operators/reference). Check the rights to those images before publishing.

The heads, helmets, optics, gloves and reshaped boot uppers come from the two SWAT models by SpatialNeglect. The uniforms have their own stitched panels, laces, welts and lugged soles. The visible grips and slides in the holsters come from the equipped pistol models. The skeleton is based on the DanlyVostok suit with longer clavicles and forearms and a shorter neck. See [actor credits](../public/actor-credits.txt) for licenses and [the Blender import script](../tools/swat/extract.py) and [packer](../tools/swat/pack.py) for the source conversion. Keep `swat.glb` and `swat-remastered.glb`. The pipeline reads them.

The BAMEN file supplies the idle and upper body clips. The step cycle in [pose.js](../src/characters/pose.js) places the boots with a heel strike and a roll over the toes, drives the pelvis and rifle from the same beat, steps the feet round when a standing operator turns and tucks the legs in the air. Two-link arm and leg solvers place hands on the moving gun and keep the knees facing forward across stances. The lobby uses its own arm poses around the same weapon contacts. Foot placement uses tread profiles from each packed mesh, including the toe joint and the raised heel of the trailing foot. Each actor swaps its own holster draw range when switching weapons.

A match uses 2048-pixel maps. The lobby streams 4096-pixel maps for the selected operator. The match materials stay visible until the detail textures are ready. Switching operators or deploying releases the extra textures.

The [match renderer](../src/render/actor-detail.js) chooses each operator’s mesh detail from their projected size in the active camera. Looking through Vale’s scope can bring a distant operator back to full detail. The three lighter versions in `actor-detail.bin` reuse the original positions, bone weights, UVs and textures. They also cover carried weapons and attachments. Close views, the lobby, the operator viewer and first-person weapons keep their full geometry.

The game loads the nine active animation clips from `actor-motion.glb`. Keep the complete source library in `actor.glb`. See [match rendering](../tools/operators/README.md#match-rendering) to rebuild both derivative files.

Flux uses the gray jacket, goggles and crossed harness in the lobby and matches. The [operator viewer](../tools/operators/view.html) also loads the original navy outfit from `tools/operators/variants`. Both versions share Flux’s face and loadout. The viewer includes kneeling, reload and sidearm studies and a horizontal shotgun pump to match the supplied poses. Run the [fit checks](../tools/operators/README.md#close-up-checks) after changing character geometry, contacts or weapon placement.

### Afternoon lighting and industrial scenery

The [outdoor art list](../public/ridge/credits.txt), [warehouse maps](../public/hall-credits.txt) and [utility cabinet](../public/yard-credits.txt) cover the environment sources. Three ridges use public-domain North Cascades elevation data from USGS. Black Ridge uses original rock, forest, low cloud, hedera and verge artwork made with OpenAI image generation. The game batches curved, normal-mapped leaves separately from the stems. [Sector lighting](turbine-lighting.md) covers the probe grids and rebaking. High quality adds light shafts, bloom and planar reflections.
