# FiLM robustness screen

The initial screen uses seed 601. Each candidate inherits FiLM run `20261220-084726-ed4445` at update 3134. The trainer checks both the saved trainer state and the exported actor against pinned SHA-256 digests. Actor, auxiliary heads and critic transfer together. Each job gets a new optimizer and league. There is no automatic restart. W&B uses the existing black-ridge-selfplay project and the robust-film group.

## Comparisons

| Candidate | Reference | Change |
| --- | --- | --- |
| control | frozen FiLM | 8M additional learner decisions with the original curriculum |
| short | control | Make half the fully neural matches 20 seconds long, with ordinary spawns |
| synthetic | short | Reposition one defender and one attacker near the defender's base |
| human | short | Use recorded close rear approaches from the training split |
| memory | control | Immediate and decaying HP loss plus separate decaying stereo shot and footstep cues |
| response | synthetic | Add sensory traces to synthetic practice |
| style | control | Sample lateral and advance preferences per life and reward matching movement near spawn |
| diverse | control | Balance ages of opponents within the league, then prioritize difficult opponents |
| specialists | control | Replace approximately a quarter of neural opponent draws with frozen specialists |
| tracks | control | Restore up to four seconds of previously visible enemy tracks |
| combined | response | Mix human and synthetic geometry, add style, age diversity and specialists |

The combined candidate is an integration check. Compare individual changes against their listed references. Use the difference between response and synthetic alongside memory versus control to assess whether the sensory traces help more during ambush practice. Round length changes the fraction of decisions spent near spawn and the number of terminal rewards. The short control measures this effect.

All actors have eight additional input channels in the dynamic FiLM projection, initialized with zero weights. Unused channels stay zero. This adds 384 parameters. Disabling the visibility mask in tracks can change its initial predictions. Cues have no attacker ID, team or hidden bearing. Style is deterministic for the seed, slot and life. Synthetic starts use collision and line-of-sight checks. Rejected starts fall back to normal spawns and are counted under `starts/fallback`.

The replay file uses dataset `e44204d7544eb28c`. It contains 79 snapshots mined from 33 eligible training archives, with a three-second cooldown per archive. These are examples of a close rear approach, not confirmed kills or necessarily exploits of a neural policy. The 47 Hardpoint examples all have the same defending team. The sampler uses that side when the other is unavailable. The 32 TDM examples cover both sides. Only poses and mode/team information are used. Training samples fresh loadouts and live controllers.

## Opponents and evaluation

Five specialist jobs each use 2M decisions against the same frozen FiLM. Four use reward biases for flanking, infiltration, rushing and camping. The fifth uses asymmetric lateral advance and stays out of the training league. The labels describe incentives. Check their actual behavior before treating them as successful exploiters. This is a fixed generation of exploiters, without continuous retraining against the latest candidate.

Each main job evaluates at its final export. The regular tests include the parent, scripts, v2, novel weapons, static control and their combination. In each mode the robustness suite uses 24 seeds per drill for rear fire, diagonal fire, walking and silent controls. The shooter fires again after 1.25 seconds. The turn threshold is 90 degrees. Death and timeout count as 2 seconds when computing restricted mean response time. A silent turn is a proxy for unnecessary checking. The walking drill also records whether the cue was heard.

The held-out specialist plays 12 side-swapped pairs per mode at 90 seconds per match. Base entry means crossing the defending team's 13 m depth line. An unseen entry means no living defender had camera contact at the instant of crossing. Route spread is the mean of same-seat median pairwise separations three seconds after spawn. Inspect spread alongside game score and survival. Extra movement alone need not help. This diagnostic uses Rook and a fixed drill location. The standard transfer tests cover equipment and rule changes separately.

Prioritize higher rear and diagonal detection, survival, fewer unseen entries and lower response times without a large rise in silent turns or loss of standard and transfer strength. Inspect TDM and Hardpoint separately. Use the paired raw fixtures in `robust-STEP.json` for comparisons. Treat one training seed as screening evidence. Confirm promising variants across seeds before selecting a successor.

## Operation

The planning command `training/.venv/bin/python training/robust_plan.py` only prepares and verifies the local YAML files. The poses are generated once by `node training/ambushes.mjs .bot-lab/experiments/robust-film/poses.json` after creating the parent directory. Existing data is protected against replacement.

Explicit execution requires `--execute`. Seeds run in the supplied order, with all jobs for one seed before the next. Completed jobs have a marker. An unfinished log blocks accidental restarts. The separate `--retrospective --execute` mode requires a completed held-out specialist and only scores the eight frozen historical checkpoints. It writes separate diagnostics and preserves their original training metrics. Bot Lab shows runs from the same diagnostic seed together under Evaluation.

## Focused specialist comparison

The selected queue uses `--focused` and seed 601. It prepares the five opponent jobs, scores frozen FiLM, then trains only `attack` and `attack_tracks` for 8M decisions each from the same parent. The first uses specialists with visible enemy attention. The second restores four seconds of last-observed tracks for the learner. Frozen specialists keep their original visibility mask. With no continuation-only control, gains against the parent can also reflect extra training.

The stationary cover probe shows an opponent for 300 ms, masks its observation for 500 or 1,000 ms, then reveals it in the same location. Only camera actions apply. Scores measure visible contact within 10 degrees horizontally immediately on return, and separately within 500 ms. This isolates aim retention from movement, target prediction and weapon recoil.
