# Art, audio and attribution

[Back to Black Ridge](../README.md) · [In-game credits](https://black-ridge-sector-07.floralteal256.chatgpt.site/credits.html)

Keep the source notices and license files with redistributed assets. The [font license](../public/fonts/OFL.txt) covers the bundled Barlow Condensed fonts.

## Black Ridge Vector

The [Vector wordmark](wordmarks/vector.svg) supplies the original ten letterforms for the all-caps display face used in the logo and headlines. [Download the desktop font](wordmarks/BlackRidgeVector.ttf) or use the [WOFF2 webfont](../public/fonts/black-ridge-vector.woff2). The face includes A–Z, numerals and common headline punctuation. Lowercase input maps to capitals.

Run `uv run tools/build-vector.py` from the project root to rebuild both formats. The game uses Barlow Condensed for smaller text and gameplay readouts.

## Assets

The sky, props and surface maps are CC0 assets from Poly Haven.

- [Lonely Road Afternoon sky](https://polyhaven.com/a/lonely_road_afternoon_puresky)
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

The Flint model is from [tevy](https://tevy.dev/models/pump-shotgun) (CC0).

### Sound

*Held Under Restraint* plays in the lobby. Two edits of *Countdown to Impact* cover the closing stretch and the final result. Both tracks were created with Suno. The earlier score in `cold-front.mp3` and `overtime.mp3` is retained for comparison. The CC0 notices below apply to the listed effects.

[Wind1](https://opengameart.org/content/wind1), [Footsteps](https://opengameart.org/content/footsteps-0) and [Metal Impact Sounds by Brian MacIntosh](https://opengameart.org/content/metal-impact-sounds) are CC0. Additional CC0 effects from [The Free Firearm Sound Library](https://github.com/buddingmonkey/FreeFirearmsSFXLibrary) via the same collection include Operation Steel Tide edits. Wind is compressed to mono AAC. The game mixes these samples with synthesized effects.

### Character and animation

Characters share the detailed DanlyVostok suit with original headgear and clothing variations. The BAMEN file provides the source rig and clips for retargeting. Animation blends Quaternius poses with lateral and reverse movement from 100STYLE, head turns, breathing and procedural hit reactions. A two-link arm solve fits each lobby pose. Credit and license details are in [actor-credits.txt](../public/actor-credits.txt). Keep the CC BY 4.0 notices with redistributions. Run `node actor-review.mjs` against the development server for staged front, moving and fall poses in the system temporary directory.

### Afternoon lighting and industrial scenery

The [outdoor art list](../public/ridge/credits.txt), [warehouse maps](../public/hall-credits.txt) and [utility cabinet](../public/yard-credits.txt) cover the new CC0 assets. All presets sample a 100 × 24 × 100 light volume baked from the level with Blender. Each cell records sky visibility, a single diffuse sunlight bounce, proximity occlusion and direct sun visibility. Structural surfaces use actual triangles and selected props use collision proxies. Dynamic characters sample the field as they move. High quality also traces light shafts through that volume and adds bloom and planar reflections in the yard and Turbine Hall. Ripples are cosmetic.
