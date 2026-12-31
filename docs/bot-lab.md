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

## Pre-train the LSTM with damage feedback

The `feedback-v1` experiment starts one 108-unit LSTM from random weights. AdamW uses a constant learning rate of 0.001 for 20 epochs with batches of 64 sequences of 128 steps each. Training weights controls by one plus twice the current damage flash strength. The best export minimizes unweighted validation loss. Keep the final checkpoint separately to inspect overfitting.

Use the prepared dataset below for this run. For a new snapshot, run `npm run bots:sync` and `npm run bots:data -- --feedback` and substitute the printed ID. The data command also changes the dataset shown in Bot Lab. The default pipeline still builds the original 48-input dataset.

```sh
npm run bots:train -- --dataset e974c2ad2ed70c83 --config training/configs/feedback-lstm.yaml
```

The `ridge-2` schema appends HP loss, flash strength, two arrow components relative to the camera, the outgoing hit marker and the sound type. At impact the arrow records a world bearing. Turning changes the displayed angle. The source cannot be tracked through the arrow. For older recordings the converter uses only poses up to 100 ms old at the hit event. Missing direction stays zero. The policy resets each life. Use the strategic preset below for a `ridge-2` LSTM anchor.

Continue from the best constant-rate feedback checkpoint with `npm run bots:train -- --continue-from RUN_ID --epochs 100 --patience 12`. The epoch limit is cumulative. Each continuation creates a separate run, restores the model and optimizer, and preserves the best validation result even if the continuation never improves. Twelve consecutive epochs without a lower validation loss stop this example early.

In **Evaluation → Visible opponents**, a stationary enemy appears 3.5 m away, 18–32° off center, after the bot starts moving. Compare the same seed and relative angle in base and midfield. Require 150 ms of visibility or a confirmed hit. A pass requires approaching within 3 m and moving over 0.5 m beyond the target along the original heading. Count it as ignored only if the bot never hits, fires within 15° of the visible target or holds horizontal aim within 10° for 150 ms during the two-second encounter.

**Response to damage** pairs a 30 HP hit with an identical audible shot that misses after 2.75–4 seconds of policy play. The source starts 4 m away, 105–150° off center. Within one second, check for at least 15° of additional rotation toward the source, 0.5 m of path divergence, newly ducking or breaking line of sight for two samples, acquiring the shooter and dealing damage. A path change alone does not establish a useful response.

These isolated scenarios do not estimate match frequencies. Valid seeds can differ across policies because the bot controls its approach. Run `node training/encounters.mjs .bot-lab/runs/RUN_ID/model.json .bot-lab/runs/RUN_ID/encounters.json 24` to populate both tables for an existing export. Refresh Bot Lab afterward. The older spawn-turn drill remains in the raw diagnostics for historical comparisons.

## Strategic LSTM self-play

[Strategic preset](../training/configs/strategic-lstm.yaml) pins the epoch 45 LSTM export and FiLM opponent by digest. Run `npm run bots:rl -- --config training/configs/strategic-lstm.yaml --check` to validate the anchor, policy conversion, JS parity, batch layout and inference without starting training. Omit `--check` only when ready to launch. The initial weights reproduce imitation logits. PPO samples actions differently from the imitation player. A fresh team critic, optimizer and league start with the run. Resume from its own checkpoint using `npm run bots:rl -- --resume RUN_ID`.

- **Per life** the 108-unit LSTM tracks immediate action history, visible opponents and HUD cues. Both hidden and cell states reset together. Cached FiLM modulates the 48 original sensory inputs using weapon, rule, team size, mode and mechanical profile features. Previous-action, memory, switch, attention and conditioning contributions start at zero. The critic and auxiliary training labels are excluded from the exported policy.
- **Across lives** each player retains a private, decaying record of their own sightings, damage locations, deaths and observed hit bearings. Three sets of eight relative direction bins summarize those observations. Damage direction supplies no shooter distance. Evidence halves every 30 seconds, expires at 90 seconds and clears at a new match. The policy learns how much to use each summary. The match history is reconstructed from the action tape on resume.
- **Distribution** samples 40% Hardpoint, 35% TDM and 25% one-life team Elimination by game. A wipe ends Elimination, with fraction of the opposing team eliminated as the score at timeout. Play ranges from 1v1 to 4v4, including asymmetric teams. Stock openings keep 4v4 and standard rules. The other openings vary configurations, including randomized reachable spawns and respawns, team sizes, operators, weapon properties, rotations, scoring, duration and control radius. Contact and flank starts last up to 30 seconds and allow immediate combat. Ordinary matches retain normal spawn protection. Monitor `starts/` and `decisions/` separately because short games contribute fewer decisions.
- **Opponents** use historical league snapshots, frozen FiLM and scripted bots. In 30% of eligible games with neural opponents, a switch between FiLM and a league snapshot is scheduled for 30–65% of the time limit. Short games can end before the switch. Learner memory continues. The opponent recurrent state resets and switched games do not affect snapshot win rates.
- **Hardpoint** multiplies the old combat reward by 2.5 and distance progress reward by 0.4. Keep scoring, holding and winning rewards. There is no direct bonus for spinning, taking damage or firing.
- **Evaluation** runs encounter tests at update 4, every 128 updates and at the end. At 512-update intervals and the end, four paired seeds per mode compare against scripts, the actual epoch 45 imitation policy, fixed FiLM, and FiLM with held-out weapons, randomized spawns and static Hardpoint rules. Bot Lab shows checkpoint scores and response metrics. The paired route probe changes only two remembered deaths in one lane. A path deviation of at least one metre counts as a change. Check clearance from the lane alongside forward progress to distinguish useful detours from stalling.
- **Budget** stops after 30 million valid learner decisions or 4,096 updates, whichever comes first. Snapshot every 32 updates, save resumable state every 64 and retain evaluated actors. The preset does not install a scheduler or automatic restart. W&B uses `lucas-aschenbach-hq/black-ridge-selfplay`, group `strategic-v1`.

### Categorical camera experiment

The [strategic-v2 preset](../training/configs/strategic-camera.yaml) starts a new league with a 60M decision budget. It keeps the strategic-v1 observation limits, objectives and scenario distribution. The mechanics ramp runs over the first 10% of the budget, or 6M decisions. The 100M strategic-v1 LSTM is the fixed evaluation opponent in standard and held-out matches. FiLM remains a training opponent.

The version 5 export has 65 logits in order, 25 for yaw, 25 for pitch and 15 for buttons. Each axis uses a categorical distribution over signed radians per second with more resolution near zero. The sampled action still has 17 values. Each controller remembers its own sampled action before motor filtering. Positive yaw points left. The policy converts the HUD arrow, audio pan, lean and memory sectors to this convention while preserving the original recording format.

The camera fit starts at the epoch 45 human LSTM. It predicts recorded camera bins and keys with the preceding camera action as context. The validation split selects the checkpoint. To reproduce it, copy the preset with a fresh camera path, run `training/.venv/bin/python training/aim.py --config PATH`, then pin the printed digest in the copy. Keep the prior file for resumes. Check with `training/.venv/bin/python training/selfplay.py --config PATH --check`. The RL run saves the initial export in `actor-0.json` and the fit history in `camera-fit.json`.

Compare requested yaw speed during training with executed turns in evaluation. The metric `yaw_45_in_500ms` counts the fraction of half-second windows with at least 45° of net horizontal rotation. Overlapping windows are correlated. Interpret this alongside the paired damage versus sound-only checks and match scores. None of these diagnostics affect rewards.

### Five-mode continuation

The [five-mode preset](../training/configs/strategic-multimode.yaml) checks the SHA-256 digest of the 60M parent’s `resume.pt` at update 3,455. Validate with `npm run bots:rl -- --config training/configs/strategic-multimode.yaml --check`. The check creates no training run. Omit `--check` to launch a separate W&B run with up to 60M additional learner decisions or 6,144 updates. Resume that stage with its own run ID.

The stage records the parent step, decision count and checkpoint digest. It keeps both networks, Adam moments, imitation anchor and recent league opponents. Games, matchup statistics and counters restart. The frozen `actor-0.json` uses the transferred parent weights with the same controls as the learner. New input weights and their optimizer moments start at zero. Version 6 adds 20 inputs after the existing 259 and keeps all 65 output logits unchanged.

- The five-mode stage starts without a ramp. It removes camera smoothing and halves the motor noise amplitude to 2.4%, 4.795% and 7.195% for exceptional, skilled and average seats. Error persistence, acceleration limits, speed caps and sensory delays stay unchanged. These controls are embedded in exports. Older checkpoints retain their original settings.
- The sampler draws 25% Hardpoint, 20% TDM, 15% Elimination, 25% Free-for-All and 15% Domination per new game. Use `decisions/` to check actual exposure.
- Free-for-All uses 3–8 players with individual scores, native spawns and no allies. Each player sees their score and the best rival score. Rewards use combat, own kills relative to mean rival kills and final pairwise placement. The critic masks vacant seats and compares each player with their strongest rival. Training labels can track any visible rival, including another learner. Target IDs never enter either network.
- The extension holds two mode flags followed by three ordered Domination points. Each point has right and forward displacement in units of 32 metres, relative owner and capturing side, capture fraction and contested status. Dynamic point state arrives with the visual delay. The objective reward follows actual team scoring and the match result. There is no prescribed target point or turning bonus.
- Fixed evaluations swap seats against the frozen parent, scripts and imitation, plus held-out scenarios against the parent. FFA scores average the 16 cross-policy individual comparisons per game, with half credit for ties. Compare each mode separately in Bot Lab. The aggregate now averages five modes and uses a different reference opponent.

### Player mechanics and calibration

The [calibration report](../training/configs/human-calibration.json) is embedded in the run configuration. Each export includes the full-strength mechanics so local play, tournaments and evaluation use the same controls. Legacy exports remain unchanged. The trainer checks the dataset matches the imitation checkpoint. Recompute locally with `training/.venv/bin/python training/calibrate.py --dataset e974c2ad2ed70c83`. The script reads only usable training segments. No raw gameplay is included in the exported model or W&B report.

| Seat profile | Share | Vision and radar | Audio and damage | Speed limit | Acceleration limit | Relative motor noise |
|---|---:|---:|---:|---:|---:|---:|
| Exceptional | 15% | 100 ms | 50 ms | 642°/s | 7,406°/s² | 4.8% |
| Skilled | 55% | 150 ms | 50 ms | 477°/s | 4,648°/s² | 9.6% |
| Average | 30% | 250 ms | 100 ms | 293°/s | 2,972°/s² | 14.4% |

Profiles are design choices drawn from pooled behavior, not inferred player skill labels. A match seed and seat select the profile, which persists through respawns. The original strategic LSTM ramps up constraints over the first 3M valid learner decisions. Monitor the mean over live games via `train/mechanics_ramp`. The same limits apply to both neural teams except 5% of neural-opponent starts, which face unrestricted frozen FiLM without mid-game switching. Scripted bots retain their own controls. Historical reference opponents retain their original settings in evaluations.

**Calibration.** Samples are nominal 50 ms bins. A fresh contact requires ten preceding bins with no visible opponent or trigger, five visible bins from onset, ammunition, no reload at onset and one second of valid follow-up. Trigger latency is conditional on pressing fire within one second. For onsets 10–40° off centre, measure the time to cover half the initial yaw offset. For calibration only, also require yaw below 0.3° per bin for the previous three bins and find two consecutive turns over 1.5° toward the target in twelve bins. Vision delays use the 25th, 50th and 60th percentiles among responders, bounded to 2–5 bins. Earlier sound and hit cues use half this delay rounded down to at least one bin. These are control response proxies and include anticipation, choice and recording jitter.

Speed limits use the 99th, 98th and 95th percentiles of active turn magnitudes over 0.1° per bin. Acceleration uses the 98th, 95th and 90th percentiles of changes in that two-axis motion. The prior yaw correlation sets motor error persistence and half that coefficient sets smoothing. The short-term yaw residual relative to adjacent samples includes intentional corrections. Use one eighth, one quarter and three eighths of the median residual-to-speed ratio across four speed bands as noise scales, alongside standard PPO sampling. Quantize visible angles to the lower quartile of absolute aiming errors while firing and range to 0.25–1 m. These are approximation choices, not direct measurements of visual acuity or involuntary motor error. The actuator transforms sampled actions outside PPO and never changes weapon spread.

**Observations.** The policy receives buffered camera sightings, coarse facing and posture, visible reloads and muzzle flashes. The network HUD supplies coarse radar sectors for teammates and spotted enemies within map bounds, including the 1.15 s reveal after a shot. Radar never creates a visual track. Audio includes anonymous shot, stride and nearby reload cues. Damage arrows retain their impact bearing as the camera turns. Marker type, elimination, HP and reserve rewards arrive with cue delay. Score and ownership arrive with visual delay. Own movement, recoil, reticle bloom, protection and stance remain responsive. Match history uses only delivered sightings and damage cues plus the player's own deaths. The training-only target association field supports motion prediction despite delayed, quantized positions. It is excluded from both actor and critic.

**Evaluation.** Bot Lab's Evaluation tab compares the latest full evaluation against recordings. W&B logs `human/` and `mechanics_{eval,initial,baseline,novel}/`. The benchmark clock starts at actual camera visibility or impact. Tracking reports horizontal error to the closest-to-crosshair opponent after 250 ms of continuous enemy visibility. Hit response requires a fresh off-screen hit with a usable lateral cue and measures a 15° turn toward it within one second. This observational measure complements the paired hit/miss probe. Bot first-shot accuracy counts actual shot events causing damage, split by initial yaw below or above 10°. The imitation shards contain trigger labels without matching per-shot damage, so the human accuracy cells stay empty. Compare counts alongside latencies. A small or missing sample cannot establish realism.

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
- **Take seat** recreates a full-match simulation at the selected tick and hands over a live neural seat with its existing loadout. Its opening settings stay fixed so the simulation can reproduce that moment. Use **Set up a new match** for editable rules.
- **Play against model** opens a local match setup. Choose Hardpoint, Team Deathmatch, Free for All or Domination, a match seed and 1–7 neural seats. By default all four opponents and three teammates use the selected checkpoint. Lower counts fill opponents first. Difficulty applies to the remaining scripted bots. Select **Start match** to open the game lobby. Adjust the setup there, including time and score limits, then select **Deploy**. Use **Back to lobby** to change the rules for the next match while keeping the checkpoint. Both play options follow Settings → Replays. With recording enabled, the local lab saves the human controls, visible observations and full match state to the browser and copies finalized matches to `.bot-lab/raw/` for the next dataset build. An explicitly configured upload destination takes precedence. The checkpoint metadata identifies the run, epoch, neural seats, operators, seed and takeover tick. Passive simulations are excluded.
- **Neural bot loadout** defaults to your operator. Choose a fixed operator kit or **Random per bot** to roll each neural bot's kit independently at launch. Kits include operator health, speed, primary and sidearm. They persist across respawns. Reopening the game URL repeats the lineup. During a match, press **Esc** and choose an operator under **Next respawn**. Only your operator changes. Select your current operator again to cancel the change.
- **Evaluation** compares seat 0 against the scripted baseline on seeds 7, 17 and 47. The two full-team modes run for up to 60 seconds each. The duel, rear contact, cover, empty magazine and crossfire drills run for 12 seconds each. Rerunning in the browser uses a worker and keeps results in the tab. Checkpoint comparisons use saved CLI results. Repeat the baseline on the same game revision when comparing policies. Scripted opponents changed substantially with `classical-v4`.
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

For a quick example, use **Full match**, **Regular**, **0 · All scripted**. In Team Deathmatch with seed 7, watch Haze in seat 1 withdraw around 15 seconds. In Free-for-All with seed 14, Kestrel in seat 0 begins a hunt around 4 seconds. Timing depends on the game revision.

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
