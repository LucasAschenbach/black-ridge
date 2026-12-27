# Operator art

The four game kits live in `public/ridge/`. Flux wears the [gray windbreaker and crossed harness](http://127.0.0.1:5173/tools/operators/view.html?op=gray) in the lobby and in matches. The [original navy kit](http://127.0.0.1:5173/tools/operators/view.html?op=flux) stays available in `tools/operators/variants/` without adding a match download. Both outfits share Flux’s face, animation and SMG.

The asset build uses uv, a C compiler and the project’s Node dependencies (including Three’s Meshopt decoder for the stowed pistols). Allow several GB of temporary space. Intermediates go to `previews/operators/` unless you set `OPERATOR_WORK`. A partial build overwrites the selected GLBs, including their lobby maps.

```sh
uv run tools/operators/build.py                    # four game kits and Flux · Navy
uv run tools/operators/build.py gray               # game Flux only (use flux for navy)
uv run tools/operators/build.py --res 2048 rook    # quicker proof of one kit
uv run tools/operators/build.py rook               # restore full-size maps
uv run tools/operators/check_fit.py                # test all five packed meshes
npm run dev                                        # start the viewer
# In another terminal, with Chrome installed
node tools/operators/check-view.mjs
node tools/operators/motion-review.mjs             # 45 shoulder stills
node tools/operators/motion-review.mjs --film      # 35-second orbit with FFmpeg
```

The motion study writes to `previews/operators/motion/` or the `motion` directory under `OPERATOR_WORK`. Each outfit gets the same three shots. The camera moves from the front to one side during the raise and returns along the other shoulder for Ready. Both capture modes advance the live rig at 60 Hz. The film includes a frame index in `cuts.json`.

Set `BASE_URL` for the browser checks if Vite is on a different host or port. In the viewer, choose a suit, pose, view and lighting rig or open a view directly, e.g. [Gray kneeling from the side](http://127.0.0.1:5173/tools/operators/view.html?op=gray&pose=kneel&view=side). Choose Clay to distinguish a projection error from a fold in the mesh. [Raise in profile](http://127.0.0.1:5173/tools/operators/view.html?op=flint&pose=raise&view=shoulder) repeats the game’s patrol-to-aim transition so you can follow the armhole and pack straps through the entire movement. Stride holds a single step from the walk or sprint cycle. Navy Flux changes magazines with the left knee down. Gray Flux stands and reaches for the charging handle. Flint holds a single red shell, Rook lowers the rifle and Vale tips the muzzle up. The static Reload views use the same positions and grip transforms as the game. Rook carries his primary on a sling in Sidearm.

| File | Job |
| --- | --- |
| `body.py` | Body volume and proportions on the shared bind skeleton. `OUTW`, `DROP` and `PROTRACTION` locate the shoulder pivots. `SCALE` and `HEAD` control limb lengths and head size. `TA`, `TB`, the limb profiles and the ellipsoids set muscle. The uniform is modelled with the arms raised by `LIFT`, so sleeves and ribs are separate cloth. |
| `hood.py` | The balaclava with its opening, hem and neck folds. `dist` holds the outline of the opening. |
| `face.py` | Skin, brows, lids, lashes and irises for each operator on the scanned face. `RELIEF` sets the brow, lids, bridge and eye sockets. `LOOK` holds skin, brow and iris colours, how far the eyes open and the brow line in millimetres from the iris. The inner and outer corners sit below the pupil. The fold above the nose and the fine creases under the lower lids are shaded from a height field. The lashes and skin use the same lid falloff in `follow`, with more vertical motion on the upper lid. The runtime fades both gaze offsets as the lids close. |
| `garment.py`, `cloth.c` | Drapes the shirt and trousers with a small cloth solver. `sa` is slack along the limb and controls how many folds form. |
| `tailor.py` | Seams in garment pattern space, elbow patches and the zip collar |
| `prim.py`, `kit.py` | Pads, webbing, tubes and boxes, then each operator's collar, vest, pouches, belt, pack and armour. The vest follows the drape. Rigid items attach on tangent planes, and arm pockets follow the upper arm. |
| `fit.py` | Run after a change to `body.py` or `garment.py`. It moves the pouch row in `LAY` back onto the measurements of the sheets. |
| `skin.py`, `poses.json` | Solves the joint weights so cloth keeps its size across 25 recorded poses. A second fit limits extreme edge stretch after pruning the cloth weights. On sewn panels it also limits separation from three local points on the shirt. |
| `check_fit.py` | Measures the 99th percentile and maximum stretch separately at the sleeve, armhole, seat and knees in the packed GLBs. Anchor drift tracks the distance to the original shirt vertex. Panel lift measures distance to the nearest point on the posed shirt surface. Both subtract the rest distance to account for padding. Pass individual GLB paths to check a subset. |
| `footwear.py` | Laced uppers, panels, welt, heel and flexible lug soles. Stitching and wear use local shoe coordinates. |
| `sidearm.py` | Reuses the game’s pistol meshes. Their visible geometry goes last in the uniform index buffer so drawing the pistol clears the holster independently on each actor. |
| `assemble.py` | Game mesh, joint weights and texture packing. `sleeve_crown` applies the operator’s shoulder slope to the garment, pockets and straps. `sleeve_weights` transfers the local shirt weights to each panel before fitting the edges. |
| `reference/` | Front and back of each sheet at twice its size, a silhouette mask and a relief map. The sheets were enlarged with [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) (general x4 v3) and the relief comes from [Depth Anything V2](https://github.com/DepthAnything/Depth-Anything-V2) Small. The bake reads these files, not the models. |
| `project.py`, `rastz.c` | Poses the model like its sheet, lines the two up and reads the surface detail across. `FRONT` and `BACK` hold the pixel positions of pouches, pads, cuffs and hems on each sheet. Run it with an operator's name to write a picture of the alignment to the work folder. |
| `bake.py`, `rast.c` | Colour, normal, roughness and occlusion maps. `PAL` holds each operator's colours and `TONE` the final balance. `lift` removes the studio light from the sheets. |
| `knee-poses.json` | Vertical skin transforms of the thigh, shin and knee helper sampled at six pivot heights. The packer solves for floor contact on the actual mesh for each side. If the leg rig or kneeling stance changes, run `node tools/operators/check-view.mjs --record-knees` against the viewer, rebuild the models, then rerun the checks. The first run tests the previously packed heights. |
| `pack.py` | Writes the GLB files and derives foot and knee contact data from the mesh. `_TAILOR` separates fabric, glove, exposed finger and lens shading. Each file carries its own skin and eyes. Only `rook.glb` carries the shared helmet textures. |
| `view.html` | With `npm run dev`, open `/tools/operators/view.html` to orbit the operators under light like the sheets, studio, daylight, night or even light, in any pose, textured, clay or wireframe. |
| `floor-contact.js`, `pump-preview.js` | Viewer contact shadows follow the skin bones. Flint’s viewer shotgun uses a horizontal pump and a matching support grip. |
| `viewer.html` | With `npm run dev`, open `/tools/operators/viewer.html` and call `show(index, options)` and `shot(width, height, azimuth, eyeY, targetY, distance)` in the console. |

The shared skeleton has elbow and knee helpers. The packer adds shoulder and hip helpers. `jointHelpers` in `src/characters/pose.js` turns these through half the bend. `sleeveRoll` keeps the arm pocket on the outside and counter-rotates the forearm to preserve the grip. At full aim, `shoulderFit` places the stock against the firing shoulder using the mounted sight axis. `combClearance` allows room for the head during the raise. The belt holsters pivot on a separate lateral joint. Animating the pistol or switching skins must leave other instances of the shared geometry alone.

Edit `LAY` in `kit.py` to change a layout. If a sheet changes, update the landmarks in `project.py` to keep the surface detail aligned. The gray rig uses the game’s SMG kit as a base and has its own garment cuts, crossed webbing, pouches, goggles and gloves.

## Match rendering

The build refreshes both match files under `public/ridge/` after packing a game outfit. Run these steps from the project root to update them independently.

```sh
node tools/operators/lod.mjs       # after changing match models, weapon parts or batching
node tools/operators/motion.mjs    # after changing the source animation library or active clips
node --test tests/actor-detail.test.mjs
node tools/rendering.test.mjs      # with the development server running
```

`match-models.mjs` assembles the suits, weapons and field parts as the game does. `lod.mjs` bakes three alternate index buffers per large mesh into `actor-detail.bin`. It accounts for normals, UVs and joint weights, protects radio leads and simplifies the holstered pistol separately. A missing file, unavailable gzip decoder or mismatched mesh leaves the original geometry in use.

Each perspective camera estimates the pixel height of a standing operator at the current depth. This keeps stance changes from switching levels. The thresholds are 395, 173 and 77 target pixels. Moving away takes an extra 10% drop in size to change levels. Water reflections start at the first reduced level. The sun uses the smallest level with a single skinned body draw per operator. The renderer restores every mesh and visibility flag after each pass. The simulation, lobby, first-person weapon and art viewer retain the original geometry.

`motion.mjs` copies the active animation curves from `actor.glb` into `actor-motion.glb`. When adding a clip to `createActor`, include its name in the bake and update the clip coverage test.

## Close-up checks

- `check-view.mjs` measures the width on both sides at 1.49, 1.45 and 1.365 m in Neutral. It also checks the position of each glove in profile and the clearance between the right glove and the sidearm. Check the slope against the front turnarounds when adjusting the shoulder or adding layers.
- Compare the shoulder through a full Raise. Check the right pupil against the mounted optic in Aim, Kneel and Prone. The browser check measures the eye in weapon space, samples the firing and support arms throughout the raise and checks synchronization of the eyes, eyelids and lash strips.
- In Reload, check the hand against each magazine, shell or handle. `reloadGrips` and `chargingGrips` in `src/weapons/support-grips.js` give palm offsets in metres, wrist orientation and the finger poses. The browser check measures the left wrist against the moving part and checks for abrupt turns of the forearm or wrist throughout a reload.
- Orbit both shoulders in Neutral, Hold and Aim, then check the inside seam from the rear in Kneel and Sprint. Look for an open armhole, folds pinned to equipment, floating webbing or a rifle stock passing through a cheek.
- Rook and gray Flux have a right thigh mount connected to the belt. Navy Flux and Flint wear their holsters at the right hip. Vale has utility pouches. Compare the filled and empty carriers in Hold and Sidearm. On Flint check the four belt cartridges, five chest cartridges and open rear dump pouch.
- Compare ankle cuffs, laces and both heel and forefoot contacts in Neutral. Check the back toe and knee in Kneel. Use the rear view to inspect tread, pocket flaps, thigh webbing and knee retainers through a stride.
- Check the eyes in different lighting rigs and at oblique angles. `node tools/rendering.test.mjs` also checks the HDR buffer for invalid eye highlights when four actors are far enough away for subpixel sampling. Keep the source head's vertex colour off the new corneas. Their colour and occlusion are already in the eye maps.
- The full bake supplies 4K uniform color and normal maps, 2K uniform occlusion/roughness/metalness and 2K face detail to the viewer and lobby. Match actors use smaller maps.

The offline check welds UV seams by position and measures the ratio of posed to rest length on edges longer than 4 mm. The browser check measures deformed vertices on the live rig over both stationary poses and two gait cycles. It also checks equipment switching, high-resolution material binding and cleanup on rapid outfit changes. These tests complement visual inspection. They cannot establish that every seam and contact is correct in every intermediate pose.
