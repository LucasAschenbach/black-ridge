# Art, audio and attribution

[Back to Black Ridge](../README.md) · [In-game credits](https://black-ridge-sector-07.floralteal256.chatgpt.site/credits.html)

Keep the source notices and license files with redistributed assets. The [font license](../public/fonts/OFL.txt) covers the bundled Barlow Condensed fonts.

## Black Ridge Vector

The [Vector wordmark](wordmarks/vector.svg) supplies the original ten letterforms for the all-caps display face used in the logo and headlines. [Download the desktop font](wordmarks/BlackRidgeVector.ttf) or use the [WOFF2 webfont](../public/fonts/black-ridge-vector.woff2). The face includes A–Z, numerals and common headline punctuation. Lowercase input maps to capitals.

Run `uv run tools/build-vector.py` from the project root to rebuild both formats. The game uses Barlow Condensed for smaller text and gameplay readouts.

## Assets

The project uses these CC0 environment assets from Poly Haven.

- [Citrus Orchard Road](https://polyhaven.com/a/citrus_orchard_road_puresky) for the photographed sky, plus [Kloofendal](https://polyhaven.com/a/kloofendal_48d_partly_cloudy) and [Lonely Road Afternoon](https://polyhaven.com/a/lonely_road_afternoon_puresky) for environment lighting
- [Asphalt 02](https://polyhaven.com/a/asphalt_02)
- [Concrete Wall 004](https://polyhaven.com/a/concrete_wall_004)
- [Concrete Road Barrier 02](https://polyhaven.com/a/concrete_road_barrier_02) and [Wooden Crate 01](https://polyhaven.com/a/wooden_crate_01), with simplified triangle indices for repeated instances
- [Barrel 01](https://polyhaven.com/a/Barrel_01) and [Utility Box 01](https://polyhaven.com/a/utility_box_01)
- [Rusty Metal Sheet](https://polyhaven.com/a/rusty_metal_sheet), [Rusty Metal 03](https://polyhaven.com/a/rusty_metal_03) and [Rough Linen](https://polyhaven.com/a/rough_linen)
- [Overhead Crane](https://polyhaven.com/a/overhead_crane), [Exterior Aircon Unit](https://polyhaven.com/a/exterior_aircon_unit), [Portable Generator](https://polyhaven.com/a/portable_generator) and [Bermuda Grass](https://polyhaven.com/a/grass_bermuda_01)

See [Poly Haven’s CC0 license](https://polyhaven.com/license). The program loads all assets locally.

The [forklift by tevy](https://tevy.dev/models/forklift) is CC0. Its compressed textures use the [Basis Universal transcoder](https://github.com/BinomialLLC/basis_universal) bundled with Three.js.

### First-person art

The gloved arms, first-person prop, rig and optics are CC BY 4.0 assets via [cktang88/3d-fps](https://github.com/cktang88/3d-fps/tree/417d708ea2f14a925d830226d11884182d119e60). [Credits, source links and modifications](../public/credits.html) are included with the game. The project code license excludes this art. Keep the attribution page with any redistribution. The animation curves, arm solver, camera motion and effects are original to this project.

Flint uses the supplied Model 680 with a moving pump, foregrip, bolt, trigger and shell carrier. The Remington supplies the shotgun hand rig. Vale uses the original VSS with a rebuilt eyepiece, moving focus collar and action. Older models remain in the working tree for comparison. Check redistribution rights for community ports before publishing.

[Pack the shotgun](../tools/pack-680.py) from the unpacked source with Python, Assimp and cwebp. [Rebuild the VSS surfaces](../tools/vss-surface.mjs) with Node, FFmpeg and cwebp. Start from the original atlas for each bake. The [capture commands](development.md#weapon-and-character-studies) cover poses, shell feeding, inspection and sight alignment.

### Sound

[Weapon sound sources](../public/audio/weapons/credits.txt) cover the three audio banks for gunshots, moving parts and the S–12. Animation events trigger handling sounds at the point of contact.

Wet footsteps use separate takes for gravel, walking through shallow water and running. To rebuild the 24 takes, download the three MP3s in [puddle credits](../public/audio/puddle-credits.txt) in the order listed. Run `python3 tools/puddle-bank.py boots.mp3 shallow.mp3 rock.mp3` from the repository root with FFmpeg on the path.

*Held Under Restraint* plays in the lobby. Two edits of *Countdown to Impact* cover the closing stretch and the final result. Both tracks were created with Suno. The earlier score in `cold-front.mp3` and `overtime.mp3` is retained for comparison. The CC0 notices below apply to the listed effects.

[Wind1](https://opengameart.org/content/wind1), [Footsteps](https://opengameart.org/content/footsteps-0) and [Metal Impact Sounds by Brian MacIntosh](https://opengameart.org/content/metal-impact-sounds) are CC0. Additional CC0 effects from [The Free Firearm Sound Library](https://github.com/buddingmonkey/FreeFirearmsSFXLibrary) via the same collection include Operation Steel Tide edits. Wind is compressed to mono AAC. The game mixes these samples with synthesized effects.

The S–12 has four close reports and two independent mountain echoes. Inside, the room response takes over and a quieter, filtered return leaks in from the yard. To rebuild the bank, place the two WAV and three MP3 files listed in the [weapon credits](../public/audio/weapons/credits.txt) in one directory and run `uv run tools/sniper-bank.py /path/to/samples` with FFmpeg on the path.

### Character and animation

The two SWAT models by SpatialNeglect share a skeleton based on the DanlyVostok suit. See [actor credits](../public/actor-credits.txt) for licenses and [the Blender import script](../tools/swat/extract.py) and [packer](../tools/swat/pack.py) for conversion instructions. The BAMEN file supplies retargeted clips. Two-link arm and leg solvers place hands on the moving gun and keep the knees facing forward across stances. The lobby uses its own arm poses around the same weapon contacts.

Both SWAT meshes retain the triangle counts of their source models. The lobby streams 2560-pixel material maps for the selected uniform and refines the jacket using [portrait subdivision](../src/characters/portrait-cloth.js). The match materials stay visible until the detail textures are ready. Switching uniforms or deploying releases the extra textures.

### Afternoon lighting and industrial scenery

The [outdoor art list](../public/ridge/credits.txt), [warehouse maps](../public/hall-credits.txt) and [utility cabinet](../public/yard-credits.txt) cover the environment sources. Three ridges use public-domain North Cascades elevation data from USGS. Black Ridge uses original rock, forest, low cloud, hedera and verge artwork made with OpenAI image generation. The game batches curved, normal-mapped leaves separately from the stems. [Sector lighting](turbine-lighting.md) covers the probe grids and rebaking. High quality adds light shafts, bloom and planar reflections.
