import {
  equipment,
  configureRules,
  context,
  validRules,
} from "./adaptation.js";
import { inCamera, listen, extras } from "./perception.js";
import { Simulation, blocks } from "../multiplayer/simulation.js";
import { defaults } from "../multiplayer/rules.js";
import { clearPath, zones } from "../src/game/match.js";
import { body } from "../recording/schema.js";
import { observe, bearing, range, packet, buttons } from "./interface.js";
import { cues, style, placePair } from "./robustness.js";
import { roster } from "../src/game/loadouts.js";
import { liveFeedback, feedbackVersion } from "./feedback.js";
import { policy } from "./policy.js";
import {
  remember,
  strategyWidth,
  memoryWidth,
  modeFeatures,
} from "./strategy.js";
import { profile, perceive, execute } from "./mechanics.js";
import { prepare } from "./scenarios.js";

function seeded(seed) {
  let n = seed >>> 0;
  return () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296;
}
export const scenarios = {
  match: null,
  duel: [
    [0, 5, 0],
    [0, -3, Math.PI],
  ],
  behind: [
    [0, 0, 0],
    [0, 3, 0],
  ],
  cover: [
    [-8.5, -1, 0],
    [-8.5, -6, Math.PI],
  ],
  reload: [
    [0, 5, 0],
    [0, -3, Math.PI],
  ],
  crossfire: [
    [0, 5, 0],
    [-3, -2, Math.PI],
    [4, -1, Math.PI],
  ],
};
export function sense(
  sim,
  a,
  state,
  sound,
  modern = false,
  controller,
  events,
) {
  const { game: g } = sim;
  const pl = a.player;
  const p = {
    ...a.p,
    team: a.team,
    hp: a.hp,
    yaw: a.yaw,
    pitch: a.pitch,
    ...body(pl.motion),
    slot: pl.slot,
    ammo: pl.ammo[pl.slot],
    reserve: pl.reserve[pl.slot],
    loading: pl.loading,
    zoom: pl.zoom,
    cool: pl.cool,
  };
  let visible = [];
  for (const b of sim.actors) {
    if (b === a || b.hp <= 0) continue;
    const d = range(p, b.p),
      angle = bearing(p, b.p);
    const pitch = Math.atan2(b.p.eye - p.eye, d);
    if (
      modern
        ? !inCamera(p, b.p, pl, blocks)
        : Math.abs(angle) > 1.04 ||
          Math.abs(pitch - p.pitch) > 0.64 ||
          !clearPath(p, b.p, blocks)
    )
      continue;
    visible.push({ ...b.p, team: b.team, life: b.life });
  }
  function closest(actors) {
    let best,
      error = Infinity;
    for (const v of actors)
      if (v.team !== p.team) {
        const offset = Math.abs(bearing(p, v));
        if (offset < error) {
          best = v;
          error = offset;
        }
      }
    return best;
  }
  if (controller) {
    // Diagnostic camera truth stays outside the policy tensor.
    const nearest = closest(visible);
    controller.raw = {
      visible: visible.map((v) => v.id),
      yaw: nearest ? bearing(p, nearest) : null,
      sound,
      damage: events.some((e) => e.kind === "hit" && e.to === a.idx),
    };
    if (controller.profile) {
      const view = (controller.view = perceive(
        sim,
        a,
        p,
        visible,
        sound,
        state,
        events,
        blocks,
        controller.profile,
      ));
      if (controller.raw.damage)
        controller.raw.right = Math.sin(state.angle + a.yaw);
      visible = view.visible;
      sound = view.sound;
    }
  }
  if (controller) controller.target = closest(visible);
  const view = controller?.view;
  const game =
    g.tdm || g.mode === "ffa" || g.mode === "domination"
      ? null
      : {
          zone: zones.indexOf(g.zone),
          remaining: g.remaining,
          owner: view?.owner ?? g.owner,
        };
  return {
    x: observe(p, visible, game, state, sim.tick / 60, sound),
    extra: modern
      ? extras(
          p,
          visible,
          state,
          view ? { ...g, scores: view.scores } : g,
          sim.tick / 60,
          sound,
        )
      : undefined,
    visible: visible.map((v) => v.id),
    memory: state.last ? { ...state.last } : null,
  };
}
// Own loadout and player-visible state only. The final four entries also
// initialize the policy's trainable switch preferences in weapons.py.
export function weaponState(pl, visible, reserves = pl.reserve) {
  const [a, b] = pl.kits;
  return [
    ...roster.map((kit) => +(kit === a)),
    pl.ammo[0] / a.mag,
    pl.ammo[1] / b.mag,
    reserves[0] / (5 * a.mag),
    reserves[1] / (2 * b.mag),
    pl.swap / 0.48,
    pl.loading ? pl.loading / pl.loadingDuration : 0,
    pl.focus,
    +(pl.kits[pl.slot].mode !== "Auto"),
    +!pl.ammo[0],
    +!pl.ammo[1],
    visible,
    pl.slot,
  ];
}
export class Environment {
  constructor(config = {}, model = null) {
    const {
      seed = 7,
      modern = false,
      scenario = "match",
      mode = "hardpoint",
      duration = 300,
      rotation = zones.map((_, i) => i),
      difficulty = 1,
      seats = [0],
      human = null,
      robust = null,
      openings = null,
      operator = 0,
      operators = null,
      weapons = false,
      adaptive = false,
      domain = null,
      rules = null,
      strategic = false,
      multimode = false,
      mechanics,
      active,
      start,
      pair,
      limit = mode === "elimination"
        ? 4
        : mode === "tdm"
          ? 30
          : mode === "ffa"
            ? 20
            : 150,
    } = config;
    if (
      (rules !== null && (!validRules(rules) || mode !== "hardpoint")) ||
      (active &&
        (new Set(active).size !== active.length ||
          active.some((i) => !Number.isInteger(i) || i < 0 || i > 7) ||
          seats.some((i) => !active.includes(i)))) ||
      (start && !["stock", "random", "contact", "flank"].includes(start)) ||
      ![null, "train", "novel"].includes(domain) ||
      (operators !== null &&
        (!Array.isArray(operators) ||
          operators.length !== 8 ||
          operators.some((i) => !Number.isInteger(i) || !roster[i]))) ||
      !Array.isArray(rotation) ||
      rotation.length !== zones.length ||
      new Set(rotation).size !== zones.length ||
      rotation.some((i) => !Number.isInteger(i) || !zones[i]) ||
      !Object.hasOwn(scenarios, scenario) ||
      !["tdm", "hardpoint", "elimination", "ffa", "domination"].includes(
        mode,
      ) ||
      !Number.isInteger(difficulty) ||
      difficulty < 0 ||
      difficulty > 2 ||
      !(duration > 0 && duration <= 600) ||
      new Set(seats).size !== seats.length ||
      seats.includes(human)
    )
      throw Error("Invalid environment");
    this.config = {
      modern,
      seed,
      scenario,
      mode,
      duration,
      rotation,
      difficulty,
      seats,
      human,
      operator,
      ...(strategic && { strategic }),
      ...(multimode && { multimode }),
      ...(mechanics && { mechanics }),
      ...(active && { active }),
      ...(start && { start }),
      ...(pair && { pair }),
      ...(robust && { robust }),
      ...(openings && { openings }),
      ...(operators && { operators }),
      ...(weapons && { weapons }),
      ...(adaptive && { adaptive }),
      ...(domain && { domain }),
      ...(rules && { rules }),
      limit,
    };
    this.model = model;
    this.sim = new Simulation(
      {
        ...defaults,
        mode: mode === "elimination" ? "tdm" : mode,
        duration,
        difficulty,
        limit,
        period: rules?.period ?? 60,
        rotation: rotation.map((i) => zones[i]),
      },
      seeded(seed),
    );
    configureRules(this.sim, rules);
    this.controllers = new Map();
    this.events = [];
    this.tape = [];
    this.frame = null;
    const actors = this.sim.actors;
    for (const id of seats) {
      this.sim.replace(actors[id], operators?.[id] ?? operator);
      if (domain) {
        const a = actors[id];
        a.player.kits = equipment(a.operator, domain, seed);
        a.player.motion.pace = a.player.kits[0].pace;
        a.player.reset(a.p.x, a.p.z);
        a.hp = a.player.kits[0].hp;
      }
      const settings = (
        Array.isArray(model) ? model[actors[id].team % model.length] : model
      )?.selfplay;
      this.controllers.set(id, {
        profile: profile(model ? settings?.mechanics : mechanics, seed, id),
      });
    }
    if (human !== null) this.sim.replace(actors[human], operator);
    this.scenario = prepare(this.sim, this.config, seeded(seed ^ 0x71b9));
    if (openings)
      this.openingApplied = openings.some((pair) => placePair(this.sim, pair));
    const layout = scenarios[scenario];
    if (layout) {
      const ids = [0, 1, 3];
      for (const a of actors) {
        const spot = layout[ids.indexOf(a.idx)];
        if (!spot) {
          this.sim.vacant(a);
          continue;
        }
        const [x, z, yaw] = spot;
        Object.assign(a.p, { x, z });
        a.yaw = a.player ? yaw : yaw + Math.PI;
        if (a.player) a.player.reset(x, z);
      }
      if (scenario === "reload" && actors[0].player)
        actors[0].player.ammo[0] = 0;
    }
    this.observe();
  }
  observe() {
    for (const [id, c] of this.controllers) {
      const a = this.sim.actors[id];
      if (c.life !== a.life)
        Object.assign(c, {
          life: a.life,
          view: null,
          motorRandom: seeded(
            (this.config.seed ^ 0xc13fa9a9) + 39019 * id + 701 * a.life,
          ),
          state: {},
          previous: {},
          net: this.model
            ? policy(
                Array.isArray(this.model)
                  ? this.model[a.team % this.model.length]
                  : this.model,
                seeded(this.config.seed + 7919 * id + 101 * a.life),
              )
            : null,
          action: null,
        });
      c.obs = null;
      const activeModel = Array.isArray(this.model)
        ? this.model[a.team % this.model.length]
        : this.model;
      const policySettings = activeModel?.selfplay;
      const strategic =
        policySettings?.strategic || (!this.model && this.config.strategic);
      if (strategic) c.history ??= { events: [] };
      if (a.hp <= 0) {
        if (strategic) remember(c.history, a, this.sim.tick);
        continue;
      }
      const hud = strategic || activeModel?.schema?.version === feedbackVersion;
      const modern =
        hud ||
        this.config.adaptive ||
        this.config.weapons ||
        this.config.modern ||
        (Array.isArray(this.model)
          ? this.model[a.team % this.model.length]
          : this.model
        )?.selfplay?.modern;
      let sound;
      if (modern) sound = listen(this.sim, a, c.state, this.events, blocks);
      else
        for (const e of this.events) {
          const b = this.sim.actors[e.from];
          if (e.kind !== "shot" || !b || b.team === a.team) continue;
          const d = range(a.p, b.p);
          if (d < (clearPath(a.p, b.p, blocks) ? 22 : 12))
            sound = {
              pan: -Math.sin(bearing({ ...a.p, yaw: a.yaw }, b.p)),
              gain: 1 - d / 22,
            };
        }
      c.obs = sense(
        this.sim,
        a,
        c.state,
        sound,
        modern,
        strategic ? c : null,
        this.events,
      );
      if (hud)
        c.obs.x.push(
          ...(c.view?.feedback ??
            liveFeedback(this.sim, a, c.state, this.events, sound)),
        );
      if (strategic || this.config.adaptive || policySettings?.adaptive)
        c.obs.extra.push(
          ...context(
            a.player,
            c.view
              ? { ...this.sim.game, scores: c.view.scores }
              : this.sim.game,
            a.team,
            this.config.rules,
            weaponState(a.player, c.obs.x[25], c.view?.reserves),
          ),
        );
      else if (this.config.weapons || policySettings?.weapons)
        c.obs.extra.push(...weaponState(a.player, c.obs.x[25]));
      if (strategic)
        c.obs.extra.push(
          ...remember(
            c.history,
            a,
            this.sim.tick,
            c.obs,
            c.view ? c.view.angle : c.state.angle,
          ),
          ...(c.view
            ? [
                ...c.view.extra,
                ...(c.target?.pose ?? [0, 0, 0, 0]),
                ...c.view.handling,
                ...c.profile.features,
              ]
            : Array(strategyWidth - memoryWidth - 3).fill(0)),
          +(this.config.mode === "elimination"),
          this.scenario.sizes[this.config.mode === "ffa" ? 0 : a.team] / 4,
          this.scenario.sizes[this.config.mode === "ffa" ? 1 : 1 - a.team] / 4,
        );
      if (policySettings?.multimode || (!this.model && this.config.multimode))
        c.obs.extra.push(...modeFeatures(this.sim.game, a, c.view));
      const options =
        policySettings?.robust ?? (!this.model && this.config.robust);
      if (options)
        c.obs.extra.push(
          ...cues(
            c.state,
            a.hp,
            sound,
            options,
            (c.state.style ??= style(this.config.seed, id, a.life)),
          ),
        );
    }
  }
  // Interactive game calls tick at 60 Hz. Each policy decides only every third tick.
  tick(actions = {}) {
    const sim = this.sim;
    if (sim.game.finished) return;
    if (sim.tick % 3 === 0) {
      if (!this.model && this.tape) this.tape.push(structuredClone(actions));
      this.events = [];
      for (const [id, c] of this.controllers) {
        c.action = c.obs
          ? (c.net?.act(c.obs.x, c.obs.extra) ?? {
              values: actions[id] ?? Array(buttons.length + 2).fill(0),
            })
          : null;
        if (
          c.action &&
          (c.action.values.length !== buttons.length + 2 ||
            !c.action.values.every(Number.isFinite))
        )
          throw Error("Invalid action");
        if (c.action && c.profile)
          c.action.values = execute(
            c.action.values,
            c.profile,
            c.state,
            c.motorRandom,
          );
      }
    }
    for (const [id, c] of this.controllers) {
      const a = sim.actors[id];
      if (!c.action || a.hp <= 0 || c.life !== a.life) continue;
      const i = packet(a, c.action.values, sim.tick, c.previous);
      if (!sim.input(a, i)) throw Error("Invalid packet");
      c.previous = i;
    }
    sim.advance();
    this.events.push(...sim.events.splice(0));
    if (sim.tick % 3 === 0 || sim.game.finished) this.observe();
  }
  step(actions = {}) {
    for (let i = 0; i < 3; i++) this.tick(actions);
    return this.result();
  }
  result() {
    return {
      tick: this.sim.tick,
      done: this.sim.game.finished,
      scores: [...this.sim.game.scores],
      agents: Object.fromEntries(
        [...this.controllers].map(([i, c]) => [
          i,
          {
            observation: c.obs?.x ?? null,
            life: c.life,
            stats: { ...this.sim.actors[i].stats },
          },
        ]),
      ),
      events: [...this.events],
    };
  }
  frameData() {
    const frame = this.sim.snapshot();
    frame.events = [...this.events];
    for (const a of frame.actors) {
      const c = this.controllers.get(a.idx),
        b = this.sim.actors[a.idx];
      if (c)
        Object.assign(a, {
          agent: true,
          obs: c.obs,
          action: c.action,
          ...(c.profile && {
            mechanics: {
              name: c.profile.name,
              vision: c.profile.vision * 50,
              cue: c.profile.cue * 50,
            },
          }),
        });
      else if (b.brain) {
        // Local inspector only. Keep plans out of game snapshots and policy inputs.
        const plan = b.hp > 0 ? b.plan : null;
        a.intent = plan?.intent;
        a.scripted = {
          style: b.brain.personality.style,
          ammo: b.arsenal.ammo[b.arsenal.slot],
          swap: b.arsenal.swap,
          focus: b.arsenal.focus,
          alerted: plan?.alerted,
          phase: plan?.mode,
          source: plan?.source,
          elapsed: plan?.planTime,
          read: plan?.read,
          outcome: plan?.planTime == null ? b.brain.outcome() : undefined,
          goal: plan?.destination,
          watch: plan?.watch,
          target: plan?.seen ? b.target?.idx : undefined,
        };
      }
    }
    return frame;
  }
  // Replaying inputs also restores closure-held scripted memories and RNG state.
  save() {
    if (this.config.human !== null || this.sim.tick % 3)
      throw Error("Save only at offline decision boundaries");
    return structuredClone({
      config: this.config,
      tick: this.sim.tick,
      tape: this.tape,
    });
  }
  static restore(s, model) {
    const env = new Environment(s.config, model);
    if (!Number.isInteger(s.tick) || s.tick < 0 || s.tick % 3 || s.tick > 36000)
      throw Error("Invalid snapshot");
    for (let i = 0; i < s.tick; i += 3) env.step(s.tape[i / 3]);
    return env;
  }
}
