# Mobile web

[Play on a phone](https://black-ridge-sector-07.floralteal256.chatgpt.site/) · [Local server](development.md) · [Rendering tests](frame-profile.md)

The browser build serves the same modes, maps, collision and multiplayer protocol to every client. A coarse primary pointer selects the compact interface. A touchscreen laptop with a primary mouse keeps the desktop layout and can start the touch overlay by tapping Deploy. Saved graphics preferences take precedence.

## Opening the game

The phone lobby accepts operator, mode and settings changes while the scene loads. Tap **Deploy** to start as soon as the assets are ready. Tap again or open Settings to cancel. The first Deploy, Ready or Start match tap requests fullscreen on supported browsers. A manual exit through **Full screen** keeps the next deployment in the browser. The menu also offers Home Screen installation where available.

On iPhone, use Safari's **Share → Add to Home Screen**. Tap **View More** if the action is hidden. Keep **Open as Web App** enabled and launch the new icon. This is optional. [Apple's instructions](https://support.apple.com/en-gb/guide/iphone/iphea86e5236/27/ios/27) cover the system controls.

The manifest requests landscape. In fullscreen and installed mode, the app also requests a [native orientation lock](https://www.w3.org/TR/screen-orientation/#interaction-with-fullscreen-api). If the viewport stays upright, the entire layout turns clockwise. Touch, gyro, the render targets, dialog placement, safe areas and attachment markers use the same landscape axes. The browser's own toolbars and the system keyboard remain under OS control.

The entry page fixes the viewport scale before the game bundle loads. It blocks pinch, double-tap and browser zoom shortcuts delivered to the page. Single-finger scrolling and text editing remain available. Weapon optics use game input and have independent magnification.

## What changes on a phone

- The left stick tracks a finger from its starting point. Crossing the forward edge requests sprint. A second finger can pan the camera anywhere, including over the first thumb's movement zone. Fire and Aim engage immediately and track a drag. A drag of six CSS pixels from a tap control cancels the tap and pending long press, then turns the camera. Solo movement accepts analog magnitudes. Multiplayer uses the same eight directions as a controller. Losing focus, changing orientation or opening a menu releases the contacts.
- **Display**. Auto caps the long edge at 1280 pixels, the short edge at 600 and the frame rate at 30 FPS by default. The limits are independent. If the world repeatedly misses its budget, Auto can reduce its resolution while keeping the weapon and optic at the selected output size. The HUD uses CSS pixels and stays clear of safe areas. Explicit heights, Native and higher frame limits remain selectable.
- **Assets**. Startup chooses one texture pack. Selecting Mobile in a running game immediately changes the render path. Reload to also change the textures, static terrain and shadow atlas. Mobile uses smaller material maps, a smaller sun atlas, less distant vegetation, fewer shadow and subpixel weapon details on remote players and a single-sample color target with edge filtering. The fully focused scope keeps its own lens pass and renders its defocused surroundings at half resolution per axis. The first-person model, attachments and rig data are shared with the desktop game.
- **Volumetric light** starts on with the Mobile preset. The switch under **Settings → Game → Graphics** applies immediately and persists between visits. Switch it off to reduce GPU work while keeping the selected resolution and frame cap.
- **Browser capabilities**. WebGL 2 is required. Motion aiming is opt-in. The local HTTP address disables motion aiming and replay capture. Touch and private rooms work over that link. If the graphics context is lost, the game offers to reload with Mobile, 30 FPS and volumetric light off at 540p, retaining 360p if already selected. Reloading ends the current local round.

## Caching and startup

The production server revalidates the HTML, manifest and unversioned resources on each visit. Vite gives bundles content hashes. The build hashes individual public assets and the game requests their exact revisions. Matching versions can stay in the HTTP cache for a year. A changed file gets a new URL. Gzip reduces transfer for geometry and other compressible files. This works over the local HTTP link and requires no installation. A connection to the server is still required. Browsers can evict cached entries, and a Home Screen app can have a separate cache from a regular tab.

Using Chrome on an M1 Pro with a phone viewport, 50 Mbps download and 15 ms added latency, the previous build took 9.8 s to display an interactive lobby on a fresh visit and 3.2 s after closing and reopening Chrome. The table shows medians from three runs of the updated Wi-Fi build. Each time is measured from navigation.

| Visit | Lobby accepts input | Map and characters ready |
|---|---:|---:|
| Fresh profile | 0.58 s | 6.19 s |
| Chrome reopened | 0.47 s | 2.78 s |

The old build already reused most assets in Chrome. Showing the interactive roster during setup accounts for most of the perceived improvement on repeat visits.

The resource timing entries for a fresh lobby fell from 44.7 MB to 28.5 MB transferred. On reopening, 157 of 158 resources were cache hits and the manifest revalidated. These counts exclude the navigation document. The test reopens the same browser profile and uses the same URL each time.

## Measured rendering work

### Mobile lighting

The renderer traces sunlit dust and mist up to the nearest surface using the same light volumes, window shadows and moving clouds as High. It computes the light at one quarter of the world width and height (320 × 150 at 1280 × 600), then filters it and combines it with the scene using full-resolution depth. Auto can reduce the light grid along with the world. The gun stays at output resolution. Vale's lens uses its own projection and a separate grid up to 128 × 128. The reticle is drawn after the light inside the lens. There are two extra full-screen triangles per pass and two passes per view. No additional map geometry or asset downloads are required.

These are median milliseconds per rendered frame in Chrome on an Apple M1 Pro, using Mobile at 1280 × 600. Each scene alternated the order of ten paired batches of 25 frames, with four warmup frames per switch and one initial pair discarded. The measurements include waiting for rendering to complete. They exclude display pacing and the game simulation.

| Scene | Light off | Light on |
|---|---:|---:|
| Yard | 5.14 | 6.73 |
| Freight | 4.98 | 5.55 |
| Doorway | 4.83 | 5.06 |
| Turbine | 3.43 | 3.57 |
| Eight operators | 5.19 | 6.94 |
| Vale, scoped in the yard | 7.58 | 7.67 |
| Vale, scoped in Freight | 4.02 | 4.20 |

With light enabled, the 30 FPS Hardpoint test on the same Mac averaged 30.0 FPS during movement and 30.0 FPS during repeated aiming and firing. The 95th percentile frame intervals were 49.9 ms and 33.5 ms respectively. These short runs use a phone viewport and the Mac's GPU. They cannot establish sustained frame rates or battery use on a phone.

### Original preset comparison

The following measurements predate mobile volumetric lighting. The Mobile column represents the lighter path now available with the effect off. The scene test on the same Mac used a 1920 × 1080 viewport at DPR 1 and fixed the output height for both presets. Numbers are median milliseconds per rendered frame in six batches of 21 frames after warmup. The game loop and browser display pacing are excluded. Both presets include the indexed static batches and the combined smoke draw.

| Scene | Output | Performance | Mobile | Draw calls, Performance → Mobile |
|---|---|---:|---:|---:|
| Eight operators | 1280 × 720 | 8.23 | 5.29 | 460 → 333 |
| Freight | 1280 × 720 | 8.08 | 5.66 | 399 → 296 |
| Vale, scoped | 1280 × 720 | 12.60 | 8.10 | 654 → 510 |
| Eight operators | 960 × 540 | 7.99 | 5.07 | 458 → 331 |
| Freight | 960 × 540 | 6.36 | 4.66 | 399 → 296 |
| Vale, scoped | 960 × 540 | 11.99 | 8.09 | 653 → 506 |

The 103 replacement assets account for 26.5 MB on disk. They replace 92.1 MB of full-size source files. Smaller assets primarily reduce startup time and texture memory. Distant texture detail and fine lines can look softer or shimmer.

At the 30 FPS cap, the live Hardpoint profiles on the same Mac averaged 29.3 FPS during movement and 29.9 FPS during repeated aiming and firing. A 300 ms outlier occurred during movement. Short runs on a Mac cannot predict sustained phone frame rates.

The memory diagnostic adds the requested bytes for two-dimensional RGBA8, sRGB8-alpha8, RG8 and R8 textures, including mip levels. It counted 1,348 MiB in Performance and 242 MiB in Mobile across the camera sequence. It excludes other formats, geometry buffers, decoded browser images and GPU driver overhead. Physical residency and peak process memory require a device measurement.

## Reproduce

Run `npm run dev` on port 5173. Run each profile on its own with other graphics workloads idle. `--mobile` selects the compact pack before the first request. The live test exercises Hardpoint and reads the game's draw clock, so a browser callback between rendered frames does not count as another frame.

```sh
npm run test:mobile
node tools/play-profile.mjs --mobile
node tools/play-profile.mjs --mobile --scope

WIDTH=1280 HEIGHT=600 DPR=1 N=10 FRAMES=25 OUTPUT=previews/mobile-light node tools/engine-profile.mjs --mobile --light
MODES=scopeHall WIDTH=1280 HEIGHT=600 DPR=1 N=10 FRAMES=25 OUTPUT=previews/lens-light node tools/engine-profile.mjs --mobile --light

export MODES=group,freight,scope WIDTH=1920 HEIGHT=1080 DPR=1 N=6 FRAMES=21
OUTPUT=previews/performance node tools/engine-profile.mjs --presets
OUTPUT=previews/mobile-presets node tools/engine-profile.mjs --presets --mobile
OUTPUT=previews/full-memory node tools/engine-profile.mjs --memory --performance
OUTPUT=previews/mobile-memory node tools/engine-profile.mjs --memory --mobile
OUTPUT=previews/mobile-rays node tools/engine-profile.mjs --rays --mobile
```

With a production server running (`npm run build && npm run server` in another terminal), run these separately.

```sh
npm run test:mobile:start
MBPS=50 npm run test:mobile:load
GAME_URL=http://127.0.0.1:2567 npm run test:mobile:private
```

The startup test stalls downloads to exercise early input, queued starts and fallback behavior. The private match uses two Chrome clients in different orientations and covers reconnect, results, rematch and host transfer. To test a phone on Wi-Fi use `npm run lan` and the printed Network lobby address. Keep cloud multiplayer configuration unset for local tests.

When source assets change, regenerate the mobile maps with `node tools/mobile-assets.mjs` (ImageMagick 7), audio fallbacks with `node tools/audio-fallback.mjs` (FFmpeg) and roster portraits with `node tools/mobile-portraits.mjs` (local Vite server and Chrome).

## Release checks

Chrome touch emulation and Safari in the iPhone simulator exercise browser behavior. Both share the Mac's hardware. Before claiming a device performance floor, check a physical iPhone and a lower-end Android phone.

1. Load a fresh session in portrait with rotation locked. Hold the phone sideways. Verify that every control follows the landscape surface. Unlock rotation during loading and turn again during play. Try pinching and double-tapping in the lobby, settings, field kit and match. Check sliders and vertical scrolling separately.
2. Play an eight-player Hardpoint match through several point changes. Move, aim and fire simultaneously. Check the first shot, reload, swap, change optics and zoom repeatedly with Vale. Try foregrounding after a screen lock and confirm the weapon is released and sound returns.
3. Join a desktop host on the same network. Switch sides, queue a different operator, complete a round and rematch. Check both orientations and the keyboard while entering a callsign.
4. Repeat on battery after at least ten minutes. Compare Auto and 540p at the same cap. Record sustained frame times, long stalls, memory pressure, scene or context resets and heat. Check the view down Crane Lane and the wet floor at Freight for clarity.
5. In Freight, pan across the window beams with light on and off, then repeat through Vale's scope. Check for light spilling over the weapon or sight housing. Confirm that the selection persists after reloading and that the recovery option disables the effect.
