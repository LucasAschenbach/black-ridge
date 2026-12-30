# Bot Lab

[Open Bot Lab](http://127.0.0.1:5190/bot-lab/) after starting the local server. Use the repository root for all commands. The project targets Node 22.12 or newer, Python 3.12 and uv.

## Run a training experiment

Install dependencies once with `npm ci` and `uv sync --project training --python 3.12`. For the connected pipeline, use the existing gcloud account with access to the replay app secret and log in to W&B. The imitation learning W&B destination is [lucas-aschenbach-hq/black-ridge-bots](https://forge.coreweave.com/wandb/lucas-aschenbach-hq/black-ridge-bots).

```sh
npm run bots:pipeline
npm run lab
```

The pipeline runs sync, preparation, training, export parity checks and evaluation in order. It runs on demand. To repeat just one stage, use the following commands.

| Command | Result |
| --- | --- |
| `npm run bots:sync` | Download new or changed BRG files from the dedicated Drive folder and verify their checksums. |
| `npm run bots:data` | Build a versioned Parquet dataset and coverage report from the cache. |
| `npm run bots:train` | Train the GRU, select the best validation checkpoint, run the held-out test, verify JS inference and run paired simulations. |
| `npm run bots:train -- --mode offline --epochs 2` | Record metrics locally with W&B. Use `--mode disabled` to keep just the Lab files. |
| `npm run bots:train -- --dataset KEY --config training/default.yaml` | Pin a prepared dataset and experiment configuration. |
| `npm run bots:eval -- RUN_ID` | Repeat the local evaluation for a checkpoint. Defaults to the newest export. This refreshes local evaluation.json only. |
| `npm run verify` | Check game logic and production build. |
| `npm run bots:test` | Test physics, perception, action translation, PyTorch dataset grouping and parallel worker replay. |
| `npm run bots:browser` | Exercise Lab and 3D play in Chrome with the server running and a trained model and TDM samples available. |

To work entirely locally, place eligible player archives in `.bot-lab/raw/`, run the data command and train with `--mode disabled`. The Drive script reads the existing drive.file app configuration from Secret Manager in memory. It only lists its configured folder and downloads replay files. It never deletes files. The local cache is additive, so removing a recording from Drive does not purge the local copy or a previous dataset.

Raw archives, prepared shards, logs and trained models stay under the ignored `.bot-lab/` directory. Keep this directory private. Online runs send aggregate dataset statistics, metrics, training configuration, an evaluation report and model checkpoints to W&B. Raw BRG files, individual sequences, Drive credentials and the full manifest are excluded. Vite serves the inspector API only in lab mode. Keep the server on loopback. Neither the public build nor the production multiplayer service loads a trained policy.

## Train with 4v4 self-play

Run `npm run bots:rl` for 500 updates. The defaults in [selfplay.yaml](../training/configs/selfplay.yaml) point to sweep A, epoch 50, the lowest validation loss on the original dataset. On another machine, supply an existing local imitation export with `--init RUN_ID`. No download or raw recording access is needed once the export exists.

```sh
npm run bots:rl -- --mode disabled --updates 4 --duration 10 --eval-pairs 1 --eval-duration 10
npm run bots:rl -- --updates 64 --envs 4
npm run bots:rl -- --resume RUN_ID --updates 500
```

For the long local preset, use `npm run bots:rl -- --config training/configs/selfplay-long.yaml`. It starts 24 arenas from the imitation export, runs 8,192 updates and saves a resumable checkpoint every 32 updates. Every 512 updates, eight evaluation workers split the seed pairs across the two reference teams. The run directory keeps each evaluated actor as `actor-STEP.json` alongside its two score files. These snapshots contain inference weights only. Use `--resume RUN_ID` for the latest full training state. A resumed job retains its original arena count.

New online runs log to [black-ridge-selfplay](https://forge.coreweave.com/wandb/lucas-aschenbach-hq/black-ridge-selfplay). Resuming preserves the original project. The update count is a total. Each save replaces the local model and resume checkpoint under `.bot-lab/runs/RUN_ID/`. The latter contains optimizer and critic state, league weights, active games, recurrent state and RNGs. Keep the original BC export unchanged. The final actor, configuration and benchmark scores go to W&B. Simulation tapes and resume state stay local.

Four parallel games use the shared player simulation. Each match randomizes mode and side. All four teammates share a recurrent actor with independent memories. The training critic sees pooled player observations from both teams, score margin, time and mode. Only the actor runs in the game. It receives the original 48 features and its 17 previous sampled controls. New input weights start at zero. The actor samples Gaussian yaw and pitch deltas in the existing 20× head units and chooses one key or neither for opposing directions, lean and weapon selection. Remaining keys are Bernoulli draws.

Training uses [multi-agent PPO](https://arxiv.org/abs/2103.01955) with clipped updates, advantage normalization, truncated backpropagation, a KL penalty toward the frozen starting distribution and an early stop on excessive update KL. Death and round boundaries cut advantage traces and reset memory. Combat, movement toward the active point, score margin changes and match results contribute separate reward terms in `training/league.py`. Watch for reward exploitation, repeated routes and erratic aim in the inspector.

A match keeps one frozen opponent throughout. Selection mixes the latest snapshot (45%), starting policy (20%) and opponents weighted toward lower historical learner win rates (35%). Active snapshots survive eviction. Training scores depend on the sampled opponent mix.

**Training** shows side-swapped matches against both the original BC controller and the starting weights with the RL sampler. Step 0 isolates learning from the change in controls. Each pair reuses a seed on both sides. Increase `--eval-pairs` for stronger evidence and reserve fresh seeds for final comparisons. Default evaluation covers only the opening minute. In **Simulation**, select **4v4 vs. BC** to inspect the learned Alpha team against its imitation baseline. With only one export available, **4v4 mirror** uses the same policy on both sides.

## RL v3

See the [controlled experiment plan](rl-v3.md) for v2 transfer, the ablation matrix, costs and evaluation protocol. Run `npm run bots:v3` to preview the jobs.

## RL v2

The [v2 configuration](../training/configs/selfplay-v2.yaml) pins the original BC export for compatibility and checks the SHA-256 digest of the v1 update 8,192 actor before loading its weights. That actor also serves as the frozen prior and opponent zero. The critic, optimizer, RNG streams, arena states and update counter start fresh. Use `npm run bots:rl -- --config training/configs/selfplay-v2.yaml` for a foreground run, or `training/.venv/bin/python training/launch_once.py` for a single background job on macOS. Each invocation starts a new job. The launcher writes its plist and logs under the printed job directory. KeepAlive is disabled and a per-job start marker prevents relaunch. Resume an interrupted run explicitly with `npm run bots:rl -- --resume RUN_ID`.

The simulator draws 75% Hardpoint and 25% TDM. Round durations are 90, 180 or 300 seconds with twice the weight on 300. Half the rotations are shuffled, 30% start at a random point in the usual cycle, and 20% keep the standard order. Each match draws a pure neural league game (55%), mixed teams (20%) or a fully scripted opponent (25%). Mixed teams include one scripted ally and two scripted opponents. Scripted seats generate no actor gradients. In Hardpoint the rewards emphasize score differential, holding, contesting and approaching the active point. Frequent movement key changes carry a small penalty. The action format is unchanged.

Eight local Node workers advance 56 games in batches. The binary bridge sends all eight seats in learner-first order and retains the exact controls for deterministic checkpoint replay. The critic and frozen prior run while the simulations step. Performance metrics exclude checkpoint and evaluation time.

Every 512 updates, 64 games use eight seed pairs per mode and opponent, both sides, the standard rotation and a five-minute limit. W&B `eval/` measures regular scripts and `initial/` measures the frozen v1 actor. The Evaluation tab shows points scored and conceded, fraction of games entering each active zone and arrival time conditional on entry. Games ending before a zone activates are excluded for that zone. Contact-to-fire measures continuous visible contacts where firing started after detection. Grid coverage measures unique two-meter cells reached across the team. Reserve fresh seeds for final model selection.

## Checkpoint changelog

Open **Leaderboard → Changelog** to search the local run archive. Each entry groups the current model and any saved actor or epoch exports under their shared run config. The Training link opens the current export. Tournament scores only appear for participating run IDs. Config comparisons work without a tournament.

Use **Compare settings with** for an arbitrary comparison. The original experiment description stays fixed. The table shows differing saved settings, with bookkeeping fields under Metadata. An absent value is marked as unrecorded unless the v3 implementation has a known disabled default. Expand **Full run config** for the unmodified saved values.

New experiments can set `change_note` for a short explanation, `comparison_run` for an exact local run ID or `comparison_variant` for a control in the same experiment, architecture and seed. Historical sweep controls are matched only when unique. Initialization alone does not establish an ablation.

## Inspect a checkpoint

Bot Lab opens on **Leaderboard**. Choose a variant or a specific seed to inspect its latest export. **All runs** also lists older runs, specialist policies and pending exports. Search by variant, group, seed or run ID. Detail links preserve the run ID across reloads. For a running job the exported weights may lag behind the latest training update. Refresh loads the latest export.

**Leaderboard → All runs** refreshes every minute while visible. Sweep rankings automatically include completed, paired evaluations against the frozen v2 actor, grouped by experiment, decision budget, evaluation duration and pair count. Tournament scores use complete rounds only.

For a smaller comparison, choose **Leaderboard → Tournament → New tournament**. Name the lineup, choose a run and checkpoint, then click **Add** for each entrant. Two to 32 checkpoints can enter, including distinct exports of the same run. Each pair plays 80 games. The preview shows the number of new games, compatible results reused and estimated time before confirmation. Identical exports, matched by SHA-256, cannot compete against themselves.

Every tournament has its own URL and standings. The picker opens the last selection in the tab or the most recently started tournament. **Add checkpoints** expands the selected tournament under the same name and URL. Existing entries stay pinned. **New from this** copies the lineup to a new tournament where you can remove or add models. **Run or tournament** also lets you import individual frozen entries from other lineups.

The preview shows sources and counts for compatible completed matchups across all tournaments. Reuse requires matching export hashes, protocol version, duration, perception settings and a complete balanced set of 80 games. The lab recalculates standings against only the chosen opponents. **Save standings** requires no simulation when every pairing is available. The lab allows one simulation job at a time with eight workers.

**All runs** and **Changelog** follow the selected tournament. Use **Add to tournament** in All runs to preselect an export. Training links open the latest export. If several checkpoints share a run, the tournament matrix distinguishes entries and Changelog omits the ambiguous score. Extensions preserve the previous snapshot on disk. For recovery use the active revision under the tournament’s `versions/` directory specified in `active.json` if present, otherwise the tournament directory itself.

- **Simulation** runs the selected policy on Alpha. Select a marker or use the inspector to switch seats. The tactical view shows motion trails and the 12 depth probes. Agent view hides other actors outside the selected policy's visual observations. The orange question mark shows the remembered position. The 3D orbit and first-person views show simplified collision geometry. The timeline shows ten seconds of health, absolute turn size and shots.
- Pause and step by 50 ms, scrub or bookmark a moment. Bookmarks store the seed, configuration, model and frame in this browser. Forward seeks simulate missing ticks and can take a few seconds. Replaying a bookmark assumes the same game code and model.
- **Take seat** recreates a full-match simulation at the selected tick and hands over a live neural seat with its existing loadout.
- **Play against model** opens a local match setup. Choose Hardpoint or Team Deathmatch, a match seed and 1–7 neural seats. By default all four opponents and three teammates use the selected checkpoint. Lower counts fill opponents first. Difficulty applies to the remaining scripted bots. Select **Start match**, then **Deploy**. Both play options follow Settings → Replays. With recording enabled, the local lab saves the human controls, visible observations and full match state to the browser and copies finalized matches to `.bot-lab/raw/` for the next dataset build. An explicitly configured upload destination takes precedence. The checkpoint metadata identifies the run, epoch, neural seats, operators, seed and takeover tick. Passive simulations are excluded.
- **Neural bot loadout** defaults to your operator. Choose a fixed operator kit or **Random per bot** to roll each neural bot's kit independently at launch. Kits include operator health, speed, primary and sidearm. They persist across respawns. Reopening the game URL repeats the lineup.
- **Evaluation** compares seat 0 against the scripted baseline on seeds 7, 17 and 47. The two full-team modes run for up to 60 seconds each. The duel, rear contact, cover, empty magazine and crossfire drills run for 12 seconds each. Rerunning in the browser uses a worker and keeps results in the tab. Checkpoint comparisons use saved CLI results. Scripted bots have their original hit model, so their accuracy has different mechanics.
- **Dataset** lists the current dataset, splits, late starts and endings. Inspect a clip to compare actual controls against the selected model given the human's sequence. This is a reconstruction of the policy inputs. The assumed facing of a target marker is illustrative. The scrubber counts aligned decisions, skipping gaps.
- **Training** shows the selected run’s settings, progress, metrics and W&B link. For self-play, hover a graph to read the same raw update across all six plots. The smoothing control changes the trailing average. Fixed-opponent scores appear under **Evaluation**.

## Inspect scripted opponents

In **Simulation**, select **0 · All scripted** or choose a scripted seat in a mixed match. **Next tactic** advances to the next plan or phase for that seat. Pause, step back or use **Stop search** at any time. **Follow map** keeps the area ahead of the selected player in view. A dashed line shows the destination, a crosshair marks the spot being watched and a solid ray shows current visual contact. **Agent view** hides everyone except the scripted bot and its current visible target. These diagnostics stay in Bot Lab.

| Callsign | Operator | Style | Behavior to look for |
| --- | --- | --- | --- |
| Kestrel | Flint | Hunter | Rushes a distracted opponent with the B–6, draws the K–15 for a longer exchange and looks for cover against a held angle. |
| Knox | Flux | Hunter | Closes quickly, follows the last sighting and checks a plausible exit with the VX–9. A nearer threat can interrupt the chase. |
| Haze, Atlas | Rook | Trickster | Fires a burst with the AR–7, slips behind cover and peeks again if nobody follows. |
| Sable | Flux | Flanker | Uses a sighting or a delayed teammate report to move wide, then cuts back toward a second firing angle. |
| Lynx | Flint | Flanker | Takes a side route to get within shotgun range. |
| Reed, Echo | Vale | Sentry | Stops to focus the S–12, watches busy approaches and draws the K–15 at close range. |

For a quick example, use **Full match**, **Regular**, **0 · All scripted**. In Team Deathmatch with seed 7, watch Haze in seat 1 withdraw around 15 seconds. Timing depends on the game revision.

The inspector shows the operator, held weapon, magazine and any reload, switch or full focus. The two magazines are independent. Scripted bots use the operator's health, pace, weapon intervals, spread, falloff and reload rules. After four seconds without damage they recover 18 HP per second up to the operator's maximum. Veteran uses stock weapon damage. Regular and Recruit scale damage by 18/22 and 10/22 respectively. A scripted shot checks a simplified torso with aim error and weapon spread. It cannot score a headshot. Interpret accuracy separately from the player and neural hit tests.

Beyond 34 m, acquiring an opponent requires an unobstructed view near the center of the bot's gaze, up to 56 m. When a visible opponent holds an angle, an approaching bot can cross behind nearby cover and reappear from another direction. A hit or a passing round supplies a bearing. A near miss has a short delay and angular uncertainty. The bot must see a target to fire. Solo replays include the operator, weapon slot, magazine, reload, switch and shot target. Older recordings retain their original data.

The callsigns keep their styles. Pace, handedness, range and patience vary each match. Two separate encounters showing an opponent advancing or retreating can change how a bot responds. These tendencies and a few approximate lane locations fade over time. They survive respawns within the match. Exact sightings and unfinished plans reset on death. A replacement player starts with a clean slate for that seat.

The inspector shows the plan, its current action and age, relevant tendencies and a short explanation when the plan ends. Objective duties, incoming fire and blocked routes can interrupt a plan. Hardpoint keeps a defender on the hill. In Domination, Sentries favor holding secure flags when assignments are otherwise close. For a headless Hardpoint trace, run `npm run simulate -- --trace 7 1` with the seed and seat number of interest. That diagnostic runs at 20 Hz and uses a different lineup from Bot Lab.

## Data and policy contract

`training/interface.js` defines the ordered 48-feature observation and 17 outputs. The feature builder uses own state, relative objective information, visible actors, a four-second sighting memory, an audio cue and static geometry. Model inputs exclude the omniscient debugging frame. Live vision uses a bounded field of view and collision checks, while historical examples use the recorded camera visibility. The live sound approximation covers gunfire. Recorded sound cues can also include footsteps.

The decoder validates the BRG schema, action order and share flag, bounds chunk expansion and aligns each observation with the subsequent input window. It breaks sequences on deaths and timing gaps. It drops clips shorter than 20 aligned examples. Online perspectives are grouped by session and fragments with similar inferred round starts are merged within a mode. This is a heuristic because the source does not store a stable cross-session match ID. The split is deterministic per dataset, stratified by mode, and can change when new data arrives. Pin the same dataset for model comparisons. Test results are particularly noisy for multiplayer given the small number of independent rounds.

The default imitation GRU is trained on masked 32-step sequences using smooth L1 for turn deltas and weighted binary cross-entropy for controls. Validation loss chooses the checkpoint. F1 uses a 50% threshold on held-out inputs. In simulation, seeded thresholds held for four decisions sample movement, sprint, aim and fire. This lets the policy choose between alternatives when no single key exceeds 50%. Rollout quality must be checked separately from F1.

The deployed format is a local JSON export of PyTorch's reset, update and candidate weights. `training/parity.mjs` checks raw logits against a PyTorch sequence to within 0.0001. Hidden state resets on respawn. Neural controllers send inputs through the same player physics, weapon handling and hit detection as human players. Policy decisions run at 20 Hz, with each turn spread over three 60 Hz simulation ticks.

## Python environment

Run from the repository root with the training interpreter. Each Arena owns one long-lived Node worker. Pool provides parallel workers. The bridge exposes observations, score, events, life and statistics. The Python league computes rewards and the trainer applies policy updates.

```python
from training.environment import Arena

with Arena() as arena:
    initial = arena.reset(seed=7, seats=[0], mode="hardpoint")
    controls = [0.0, 0.0] + [float(k == "KeyW") for k in initial["buttons"]]
    state = arena.save()
    result = arena.step({0: controls})
    arena.restore(state)
    assert arena.step({0: controls}) == result
```

Actions start with yaw and pitch increments in radians followed by binary controls in the returned button order. Dead seats have null observations. Pass only each seat's observation to a policy. State restoration replays the deterministic input tape, including the scripted bots' private memories. Its cost grows with the number of elapsed decisions.

The [FiLM robustness screen](robust-film.md) documents the ablations, archived approach data, held-out tests and launch controls.
