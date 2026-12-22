# RL v3 experiments

Every learner starts from the same frozen [v2 run](https://forge.coreweave.com/wandb/lucas-aschenbach-hq/black-ridge-selfplay/runs/5gpcok61), update 8,192. The [base configuration](../training/configs/selfplay-v3.yaml) pins the actor digest. Keep that actor and the original BC export available locally. Each arm gets a fresh optimizer, value function and league. The v2 network stays intact inside the new policy. A zero-initialized projection adds the new features, and a startup assertion checks that the original logits are unchanged before optimization. A different sensor stream can still change actions.

## Running the suite

Run from the repository root with the [Bot Lab environment](bot-lab.md).

| Command | Purpose |
|---|---|
| `npm run bots:v3` | Print the experiment order and decision budgets |
| `npm run bots:v3 -- smoke` | Run one short pass through every branch, with W&B disabled |
| `npm run bots:v3 -- run --through v31 --seeds 601 --budget 2000000` | Screen the perception and critic controls on one seed |
| `npm run bots:v3 -- run` | Run the complete comparison sequentially with W&B logging |
| `npm run bots:test` | Test simulation, training, privacy of critic features and policy transfer |

A full sweep has 13 main arms × 20 million valid decisions plus three specialists × 4 million decisions, repeated for seeds 601, 602 and 603. That is 48 training jobs and 816 million training decisions. The sampler completes its final rollout and masks excess actions during optimization. Compare `train/budget_used` for the training budget and `train/decisions` for the collected volume. Three PPO passes reuse each rollout, subject to KL early stopping. Wall time and optimizer step counts can differ. The runner is a foreground process with no automatic relaunch. Use `--mode disabled` for local runs.

The output directory under `.bot-lab/experiments/` contains a report, resolved YAML files, individual logs, run paths and head-to-head matches. Full runs also appear in Bot Lab. W&B groups the training and fixed-opponent evaluation by sweep. Head-to-head results and bootstrap intervals stay local. Keep each run directory and any specialist exports when resuming an individual training job via `npm run bots:rl -- --resume RUN_ID`. A new sweep command creates a new group.

To limit a running sweep, place a whitespace-separated list of permitted seed folders in `allowed-seeds.txt` inside that experiment directory. Include the current seed to finish its remaining jobs, including specialists. The launcher stops at the next excluded seed. A launcher started before this feature was added will report a subprocess exit at that boundary, before training or W&B initialization. This does not schedule a restart.

## Comparisons

| Arm | Compare with | Variable |
|---|---|---|
| legacy | Frozen v2 | Extra training on the old sensors |
| v30 | legacy | Updated perception |
| critic | v30 | Attention critic with recurrent context |
| horizon | v30 | Temporal credit assignment |
| v31 | critic and horizon | Combination of the two training changes |
| v32 | v31 | Entity encoder, extra depth rays and HUD features |
| v32_mean | v32 | Replace learned attention with the mean of valid track embeddings, retaining all observations |
| v32_visible | v32 | Hide stale enemy tracks while retaining teammate history, visible velocity, v2 last sighting and recurrent memory |
| v33 | v32 | Auxiliary prediction loss |
| mix | v33 | 85% neural matches, 10% mixed, 5% scripted |
| anneal | mix | Reward and KL schedule |
| exploit | mix | Specialist opponents and prioritized historical sampling |
| v34 | exploit and anneal | Combined league and schedule |

The direct head-to-head comparator appears in the report. Use the common opponents to inspect the other contrasts. Interpret an arm as a bundle where multiple settings change together. For example, horizon doubles rollout length to 256 and backpropagation length to 64, preserves 3,072 decision slots per minibatch, and changes gamma and GAE lambda to 0.998 and 0.985. It cannot isolate gamma alone.

**Perception.** The simulator uses a reference 16:9 camera with 66° vertical FOV, movement and zoom adjustments, recoil, and eye-height cover checks. It reconstructs the strongest anonymous gunshot or footstep cue at 20 Hz. This approximates the game, including its gain curves. It does not render pixels, reproduce all visual effects or mix a full audio stream. The actor retains v2's own coordinates and static map probes. Recent player tracks use observations made in view, expire after four seconds and estimate velocity only across consecutive sightings. Seven eight-feature tracks share a 16-unit encoder and attention pool. The actor also receives 12 interleaved depth samples, score differential, time, mode and cue type. Historical BC clips lack those extra observations and the clip reader substitutes zeros.

**Training-only features.** The critic uses four attention heads, a GRU cell conditioned on detached actor memory and a 256-unit value layer. Its privileged player fields are separate from the actor stream. Auxiliary targets cover movement of the visible target at 250 ms and one second, health loss, enemy contact, point ownership and next-step self-motion and health. Masks exclude unavailable future windows and life boundaries. The exported runtime excludes both critic and prediction heads.

**League.** Three independent defender, rusher and objective-runner policies train against the frozen v33 arm from the same seed. The runner and defender receive stronger point rewards. The rusher favors movement and combat. Specialists remain frozen while testing the two league arms. They are training objectives, not verified behavioral classifications. Scheduled runs reduce combat, approach, occupancy and KL weights and increase outcome weight as the decision budget is consumed.

**Evaluation.** Each main arm faces v2 and regular scripts for up to 300 seconds on both sides of 12 seeds per mode. A separate seed bank measures head-to-head play against its comparator. The suite varies starting zones and all four operators. Training uses the default operator. Seeds and sides are paired across arms. Reported 95% bootstrap intervals resample training seeds and paired evaluation seeds. With three training seeds they are exploratory. Use independent matches and human playtests before promoting a winner. Inference timing measures seven policies in Node, excluding perception, physics and graphics.

## Separate weapons experiment

Run `npm run bots:rl -- --config training/configs/weapons.yaml --mode online` for one 20M-decision seed matching the v32 settings. This experiment starts from the same frozen v2 actor. It stays outside the main sweep. Compare against v32 on seed 601 to measure the combined changes.

Full neural teams get one randomly assigned Rook, Flux, Vale and Flint per side per match. In mixed matches only neural seats use their assigned kits. The actor receives its own operator, both magazines and reserves, swap and reload progress, focus, trigger type and combat context. A zero-initialized projection feeds the existing GRU. Only the two weapon selection rows are reset. A trainable linear layer initially favors drawing under pressure with a dry primary and switching back after contact. PPO can adjust those preferences. There is no reward for pressing a switch key.

Evaluation keeps the same operator on both teams per match and rotates across all four. Inspect operator margins, primary and secondary shots per team per game, and draws and returns per live player minute. More switches alone need not mean better play. Compare against the initialized policy before attributing any improvement to learning. Historical replay clips without the additional inputs use zeros.

## Seed 601 tournament

Open **Leaderboard → Tournament** in Bot Lab. The original round robin included frozen v2 and the 13 main policies. The expanded field adds v33_visible as the 15th policy. Use **Show previous field** to compare the original field separately. The three shorter specialist jobs were opponents during training and are excluded. Both v2 controls run with updated perception at evaluation time. This measures the exported policies under common sensory constraints, including any cost of switching sensors after training.

Each of the 105 pairings plays 20 fresh seeds per mode on both sides. Each mode covers all four operators and all five rotation offsets in a full factorial schedule. All eight seats use the same operator within a game. Every team has four copies of its policy. Games use the normal score limits and a 300-second cap. Each side-swapped pair gets its own deterministic seed. Results are saved to `.bot-lab/experiments/round-robin-601/fixtures` along with a roster manifest containing the checkpoint hashes in the parent directory.

The board updates every minute and counts only full rounds in the standings. Each expanded round counts 420 matches, including 364 original games and 56 new ones. The full tournament contains 8,400 games. The extension preserves original fixture IDs and seeds. The original manifest and status are archived in `original.json`. Balanced score averages both modes and every opponent equally. A win is 1, a draw ½. The table shows a normal approximation using variance among side-pair means within each opponent and mode. Intervals describe match sampling for these checkpoints, with no adjustment for multiple comparisons or training randomness. Treat small rank differences as provisional. An individual matchup has just 40 pairs even when the full tournament is complete.

If the process has stopped early, resume from the repo root with the same files and simulation version using the following command. No automatic restart is configured.

```sh
node training/tournament.mjs .bot-lab/experiments/v3-20261219-064716/601 .bot-lab/experiments/round-robin-601 8 --resume
```

## Current baseline and longer training

The baseline is `v33_visible`, seed 601, update 1,060 of `20261219-202215-a636d9`. Its tournament score was 61.7% across 1,120 games. The [continuation config](../training/configs/selfplay-baseline.yaml) pins both the full trainer checkpoint and the exported actor. The new run keeps the optimizer moments, critic, RNG state, league and live matches. The actor is checked against the pinned export before training. The original v2 KL anchor stays fixed so the training objective remains comparable.

The first continuation targets 200M cumulative decisions, including the original 20M. Every 1,060 updates and at completion, it saves an actor and plays 48 games each against the frozen winner, frozen v2 and scripts. Compare W&B `baseline/score`, `baseline/tdm_points` and `baseline/hardpoint_points` across checkpoints. The repeated test seeds are useful for selection. Verify the selected checkpoint with fresh games before promoting it.

The macOS one-shot command is `training/.venv/bin/python training/launch_once.py --config training/configs/selfplay-baseline.yaml --mode online`. This creates a fresh continuation each time. For interrupted runs with a saved checkpoint use `--resume RUN_ID --mode online` instead of the config argument.

## Adaptive v1 · proposed transfer experiment

[Adaptive config](../training/configs/adaptive.yaml) pins the 200M actor at update 10,576 and its matching full training state. It transfers the GRU, attention, action head, auxiliary predictor and team critic. The two weapon selection rows are reinitialized. A zero-initialized 56-to-48 projection leaves all other logits unchanged at transfer. The new league and KL reference start with this adapted policy. Adam starts fresh. The learning rate is 0.000025 for the actor. Training targets 60M new decisions with 70% league matches, 15% mixed teams and 15% scripts.

- Each full team gets a shuffled copy of the four operators. In 65% of arenas, replace stock equipment with seeded variants of both weapons. Sample damage, cadence, magazine size, falloff distances, secondary pairing and some trigger types. The same operator gets the same kit on either team. The actor sees own weapon characteristics and state, including cooldown, reload, swap, focus, ammo and reserves. It receives no opponent inventory.
- Keep 25% TDM. In 70% of Hardpoint arenas, vary zone radius, rotation interval (30, 45 or 75 seconds), score cap, kill value and extra credit for killing from the zone. Team rewards use the actual change in score. The policy sees public scoring rules, time, scores and the current objective. Future mechanics outside these features require extending the simulator and observation contract.
- Every 528 updates and at completion, test stock play against scripts, v2 and the frozen 200M parent. Test four unseen primary configurations paired with an automatic secondary against the parent. Separately test a single fixed zone awarding one point per second, one per kill and three extra per kill by an attacker in the zone. Repeat with the unseen kits. Both teams play the same rules and kits, swapping sides. All challenge variants are excluded from training.
- W&B logs `baseline/score`, `transfer/weapons`, `transfer/rules` and `transfer/joint`. Bot Lab’s Playing strength selector exposes the individual tests. Each evaluation has 32 games per two-mode suite and 16 per single-mode suite. The repeated validation seeds make small differences noisy. Use fresh seeds and additional held-out designs before promotion. Strong scores show performance on these cases, without isolating the effect of conditioning from extra practice.

After deciding to launch, use `training/.venv/bin/python training/launch_once.py --config training/configs/adaptive.yaml --mode online`. No automatic restart or tournament registration.

### Cached FiLM and linear ablation

Both [adaptive_film](../training/configs/adaptive-film.yaml) and [adaptive_linear](../training/configs/adaptive.yaml) use the same parent, seed, optimizer settings, switching head, task sampling, evaluation seeds and 60M decision budget. Both critics add the same zero-initialized projection from the 56 configuration and live features into the 64-dimensional team attention input. This projection stays in training. Each config is a separate manual launch. Neither queues the other.

The linear control projects the full 56-vector into 48 sensory inputs every decision. The FiLM variant splits the vector as follows using zero-based, half-open slices.

| Fields | Meaning | Use |
|---|---|---|
| 0–1 | Pace and max health | Static |
| 2–15 | Cooldown, recoil recovery, ammo, swap, focus, visibility and active slot | Live |
| 16–47 | Two sets of weapon attributes | Static |
| 48–53 | Scoring rules, radius, rotation time and cap | Static |
| 54–55 | Public team scores | Live |

The shared weapon encoder (16 → 64 → 64) runs once per weapon. The rules encoder (6 → 64 → 64) and the two weapon embeddings join pace and health in a 194 → 256 → 256 network. Its zero-initialized output produces bounded gain adjustments and offsets for 48 sensory features and the 384 input-side GRU gate values. The 16 live features have a separate linear projection. Both arms keep the switch head on the full observation. No hidden state is shared between players.

Browser inference shares a bounded cache per immutable model across seats and lives. Changing either weapon or the rules changes the key. During CPU rollouts, optimizer updates invalidate the strategy cache. PPO recomputes the embedding once per constant span in each sampled sequence with gradients enabled. Changing arena, life or equipment within a sequence is supported.

Compare joint transfer, weapons-only and rules-only at matched decision counts with stock play as a regression check. Report wall time, model size and warm browser latency alongside scores. This contrast tests the full nonlinear FiLM design against linear conditioning. It does not isolate cache efficiency or added capacity individually. With one seed, repeat promising comparisons before attributing a general advantage.

To compare exported models locally, run `node training/film.browser.mjs LINEAR_DIR FILM_DIR` with Bot Lab on port 5190. Each directory must include model.json and probe.json. The benchmark checks Python parity, warms the cache, alternates the order of the variants and measures batches of ten decisions for seven bots in headless Chrome. Rendering, simulation, model parsing and cold setup are excluded.
