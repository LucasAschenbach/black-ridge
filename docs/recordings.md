# Gameplay recordings

Open **Settings → Replays**. The first-run panel describes the active replay destination. Players do not sign in. All builds default to recording locally and preserve saved opt-outs. Shared multiplayer capture defaults on, respecting existing preferences. If any player disables it, a personal archive contains only the local trajectory, controls and match context. New profiles on a configured build upload eligible matches by default unless the browser signals Global Privacy Control. The one-time notice points to Settings → Replays. Dismissal only hides the notice. Prior local-only choices, endpoint changes and under-18 restrictions are respected. Uploads automatically include previously saved solo replays without a receipt. One switch enables solo and multiplayer recording. On configured builds, enabling replays also enables eligible uploads. Existing local-only preferences remain in effect until the player explicitly enables replays again. The local limit defaults to 64 MiB. Turn off **Save replays locally** to remove future uploads locally after a matching receipt. Previous copies remain subject to rotation. Personal archives exclude remote poses, visibility masks and other players’ events and are never queued for upload. Preferences and recordings belong to the browser profile and origin. Use HTTPS or loopback for the worker, compression and Web Crypto APIs. Workshop trials, the range and the loading scene are excluded.

**Inspect** shows a top-down replay of sampled poses. Gold marks the local player. Enable the visibility filter to show the estimated camera cone and the remote poses seen by the client. Seek to review input states. Playback advances one recorded world frame every 50 ms, so timing gaps and pauses are compressed. This is snapshot playback. It cannot reproduce pixels or rerun the original random simulation.

**Export** downloads a self-contained `.brg` file. **Delete** removes the browser copy. The worker writes compressed checkpoints about every ten seconds plus pause and end boundaries. A crash can lose the uncommitted tail. On startup the worker recovers interrupted matches from committed checkpoints. A Web Lock protects live matches in other tabs. Legacy checkpoints use a 24-hour grace period. The default 64 MiB limit covers compressed chunks. Metadata and map storage are additional. The oldest finished replays rotate out first, including pending uploads. Lowering the limit also trims the queue. An active session too large to fit, an exhausted browser quota or an overloaded worker can still stop capture. Browser storage can be evicted. Export important sessions.

## Optional collection

Shared multiplayer capture requires both recording and shared replay settings to be on for every connected human. The server assigns a fresh session UUID when consent becomes unanimous. Clients revert to personal recording if a human is unaccounted for or withdraws. Every participant can save public snapshots plus their own controls. Server-side recording is opt-in for the operator via `RECORDING_DIR` and requires unanimous multiplayer consent. The directory must be private, persistent, outside the web root and managed for capacity and retention. Each server part is independently readable. Match sessions can have gaps at joins, disconnects and consent changes. Turning off capture cannot recall existing exports.

For automatic transfer into a local training folder, start the optional receiver in a separate terminal.

```sh
npm run collect -- "$HOME/BlackRidgeData/client"
```

Set `VITE_RECORDING_URL=http://127.0.0.1:2570` in `.env.local`, restart Vite and enable upload in the replay dialog. The receiver only accepts the two local Vite origins on port 5173. It limits individual files to 64 MiB. It acknowledges identical retries and refuses conflicting content. It is a development utility. Keep the folder outside the checkout. Start the optional authority archive separately with `RECORDING_DIR="$HOME/BlackRidgeData/server" npm run server`.

To use a hosted sink, configure an HTTPS base URL. The worker sends a completed archive via `PUT <base>/<recording-uuid>.brg` without cookies. Allow the game origin and PUT with Content-Type. Store durably and deduplicate by UUID before returning a 2xx JSON receipt with an `id` equal to the recording UUID. Never put credentials in a Vite setting. Eligible completed solo sessions upload automatically, including saved matches. Multiplayer also requires every participant to allow sharing. The browser retains failures and retries while open. Disabling upload suspends the queue. A matching receipt marks a replay as uploaded or removes it when **Save replays locally** is off. In this mode, 64 MiB remains available for capture, retries and personal recordings. Recovered checkpoints retain their original upload eligibility.

## Private Google Drive destination

Only the owner uses Google OAuth. Use a dedicated desktop OAuth client in the Black Ridge project with only `https://www.googleapis.com/auth/drive.file`. Keep the downloaded credentials outside the repository. Testing grants for this scope expire after seven days. For long-lived operation, set the app to production before authorizing. The app can access files it creates and files explicitly shared with it. Keep this folder private.

1. Run `node tools/authorize-replay-drive.mjs /absolute/path/to/desktop-client.json` and open the Google authorization link locally. The loopback callback checks state and PKCE, creates a new private folder and writes the grant to Secret Manager. Repeating this setup creates a new folder.
2. Build only the isolated service with `gcloud builds submit recording/cloud --project=black-ridge-517614 --region=europe-west1 --tag=europe-west1-docker.pkg.dev/black-ridge-517614/ridge/replay-uploader:drive-v1`.
3. Run `sh tools/deploy-replay-uploader.sh`. The service account needs read access to the one secret. Configure the printed public VITE_RECORDING_URL in the production frontend build. No client receives Drive credentials.
4. Verify a synthetic replay reaches the owner folder before rolling out. A successful health check only verifies that the process is up. A receipt requires matching size and checksum. A player can disable future uploads in Settings. Removing a local copy does not recall previously transferred files.

The anonymous endpoint accepts BRG1 uploads up to 16 MiB. Origin checks restrict browsers but do not authenticate callers. Treat uploads as untrusted. The per-instance rate limit and 512 MiB daily guard limit exposure but are not a hard billing cap. Monitor Drive usage, set Cloud billing alerts and review retention. The uploader queries app-created file metadata and never downloads Drive file contents. Keep training data separate from account or Drive metadata.

## Dataset conversion

```sh
uv run tools/recordings.py "$HOME"/BlackRidgeData/client/*.brg -o "$HOME/BlackRidgeData/parquet"
```

Each recording UUID gets a manifest and one Zstd-compressed Parquet file per populated stream. Server parts have distinct recording IDs. Group by session and order by tick and part. Split train and evaluation sets by whole session to avoid duplicate perspectives. Use the authoritative world stream once if available. Preserve provenance and missing fields when combining versions.

| Stream | Contents and timing |
| --- | --- |
| inputs | Local controls at actual solo updates or each sent 60 Hz multiplayer input. Decode mask, pressed and released by bit index in manifest actions. Mouse dx and dy are summed between samples. Angles are radians. dt is seconds. seq identifies sent packets. |
| observations | Up to 20 Hz. Local motion, camera, vertical FOV in degrees, HUD state, sensitivity, estimated visibility, interpolated viewTick and active equipment. |
| visible | Client-side remote poses and normalized screen positions passing an approximate eye-point frustum and geometry check. Missing rows can mean nobody was visible. |
| world | Up to 20 Hz. All actors including hidden ones. Keys are tick, actor id and life. Solo uses self ID -1. Bot decisions are present in solo and server archives. World heading is camera yaw plus π for human actors. |
| game | Objective state, owner and scores on world frames. Elimination has no zone stream. |
| events | Life and equipment changes, damage inferred between frames, objective transitions, sounds, actions, pause and termination markers. Sound pan and gain describe playback cues. |

Client us is monotonic microseconds since capture began. Solo tick counts actual simulation updates. Multiplayer tick is the latest authoritative snapshot, view is the integer view tick sent with input, and ack is the last accepted sequence. Multiple input rows can share a tick. Server us is simulation time. Use tick or seq for cross-machine alignment. Keep the latest observation **preceding** the action as input to imitation learning. Avoid future frames, hidden world state, event actor IDs and bot decisions as model features. Visibility is an estimate, especially near edges and partial occlusion. Exclude inactive and respawn intervals when modeling active control.

BRG1 begins with a little-endian uint32 byte count and a UTF-8 JSON header with metadata, geometry and checkpoint sizes. Each gzip checkpoint contains a length-prefixed JSON column directory and typed little-endian data. Nullable columns have one validity byte per row. String columns use per-checkpoint dictionaries. New scalar fields and streams are additive. Bump component versions in `recording/schema.js` for semantic changes and the codec version for incompatible layouts. Set VITE_BUILD_ID and server BUILD_ID to the same release identifier for experiments.

## Objective fields in BRG1

New archives keep `meta.schema = 1` and set `meta.objective = 2`. Treat a missing objective version as version 1. Use `meta.mode` to interpret each `game` row. The `seconds` field measures elapsed match time, even when recording starts mid-match.

| Mode | Fields |
| --- | --- |
| `domination` | `score0`, `score1` and three flag groups. For each prefix `flag0`, `flag1`, `flag2` (A, B, C), append `Zone` for the index in `map.zones`, `Owner` and `Capturing` for team IDs (−1 means none), `Progress` for accumulated capture seconds and `Contested` for 0 or 1. |
| `ffa` | `score0` through `score7`. Look up a player's score with `game["score" + actor.team]`. The solo player has ID −1 and score slot 0. |
| `hardpoint` | `score0`, `score1`, `zone`, `owner` and `remaining` in seconds. |
| `tdm` | `score0` and `score1`. |
| `elimination` | No `game` rows. |

For Domination, divide `flag0Progress` by `meta.captureSeconds` for the fraction captured at A. Progress can decay or freeze. The legacy `flag0` through `flag2` values still encode the owner or 2 during a contest. Older archives with only those values cannot recover the underlying owner during a contest or the capture progress.

The `events` stream records an initial `objective` event per flag and another whenever ownership, capturing team or contest status changes. These events carry `flag`, `zone`, `owner`, `capturing`, `progress` and `contested`. Read continuous progress from `game`. Neither deathmatch mode emits zone events.

## Checks

Run `npm run verify`. With a Vite preview configured with the upload URL on port 4187, `node recording/settings.test.mjs` checks both upload paths using a simulated receiver. With Vite running, `npm run test:recording` checks the worker and the solo browser flow. With the multiplayer server also running, use `node recording/transport.test.mjs` and `TEST_ONLINE=1 node recording/browser.test.mjs`.
