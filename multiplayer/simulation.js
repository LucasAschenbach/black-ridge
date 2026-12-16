import { readFileSync } from "node:fs";
import { Box3, Euler, Ray, Vector3 } from "three";
import {
  hardpoint,
  spawn,
  orders,
  resetBot,
  runBot,
  footstep,
} from "../match.js";
import { resetStats, damage } from "../standings.js";
import { roster } from "../loadouts.js";
import { pattern, hitValue } from "../combat.js";
import { Player, step, validInput, maskOf } from "./player.js";

export const blocks = JSON.parse(
  readFileSync(new URL("../tools/sector07.json", import.meta.url)),
);
export const open = (x, z, r, above = 0) =>
  !blocks.some(
    (b) =>
      b.h > above && Math.abs(x - b.x) < r + b.w && Math.abs(z - b.z) < r + b.d,
  );
const world = { open, blocks };
const obstacles = blocks.map(
  (b) =>
    new Box3(
      new Vector3(b.x - b.w, 0, b.z - b.d),
      new Vector3(b.x + b.w, b.h, b.z + b.d),
    ),
);
import { defaults, difficulty } from "./rules.js";
const point = new Vector3();
function bounds(a) {
  const { x, z } = a.p,
    y = a.player?.motion.height ?? 0;
  const top = Math.max(y + 0.4, (a.p.eye ?? 1.65) + 0.16);
  return {
    life: a.life,
    alive: a.hp > 0,
    box: new Box3(
      new Vector3(x - 0.28, y, z - 0.28),
      new Vector3(x + 0.28, top, z + 0.28),
    ),
  };
}
function distance(ray, box) {
  return ray.intersectBox(box, point) ? ray.origin.distanceTo(point) : Infinity;
}
export class Simulation {
  constructor(settings = defaults) {
    this.tick = 0;
    this.game = hardpoint(settings);
    this.rules = difficulty[settings.difficulty];
    this.game.tdm = settings.mode === "tdm";
    if (this.game.tdm) this.game.inside = () => false;
    this.events = [];
    this.history = [];
    this.actors = Array.from({ length: 8 }, (_, idx) => ({
      idx,
      team: idx % 2,
      slot: idx >> 1,
      p: { id: idx },
      life: 0,
    }));
    resetStats(this.actors);
    for (const a of this.actors) this.deploy(a);
  }
  deploy(a) {
    const p = spawn(a.team, a.slot, a.round ?? 0);
    a.life++;
    a.plan = null;
    a.death = a.stagger = a.pitch = 0;
    a.lastHit = -999;
    a.contributors.clear();
    a.p.eye = 1.65;
    if (!a.player) {
      resetBot(a, p, open);
      return;
    }
    a.queue = [];
    a.idleTicks = 0;
    a.brain = null;
    a.hp = a.player.kits[0].hp;
    a.player.reset(p.x, p.z);
    Object.assign(a.p, p);
    a.yaw = Math.atan2(p.x, p.z);
    a.pitch = -0.025;
  }
  join(index) {
    if (!Number.isInteger(index) || !roster[index] || this.game.finished)
      throw Error("Invalid seat");
    const a = this.actors.find((a) => !a.player);
    if (!a) throw Error("Match full");
    this.replace(a, index);
    return a;
  }
  vacant(a) {
    this.replace(a, null);
    a.vacant = true;
    a.hp = 0;
    a.brain = null;
  }
  replace(a, index) {
    a.vacant = false;
    for (const other of this.actors) {
      other.contributors.delete(a);
      if (other.target === a) other.target = null;
    }
    resetStats([a]);
    a.operator = index;
    a.player = index == null ? null : new Player(index, open);
    a.ack = a.lastSeq = a.round = a.shots = a.hits = a.criticals = 0;
    if (a.player) a.stats.name = roster[index].name + " " + (a.idx + 1);
    this.deploy(a);
  }
  input(a, i) {
    if (
      !a.player ||
      !validInput(i) ||
      i.seq <= a.lastSeq ||
      i.tick > this.tick ||
      i.life !== a.life ||
      a.hp <= 0
    )
      return false;
    // Bursts must not leave movement stuck behind a permanent FIFO backlog.
    // Carry one-shot buttons forward, never simulate more than one step per tick.
    if (a.queue.length >= 6) {
      while (a.queue.length > 2) {
        const stale = a.queue.shift();
        a.queue[0].press |= stale.press;
        a.queue[0].flags |= stale.flags & 4;
      }
    }
    a.lastSeq = i.seq;
    a.queue.push(i);
    return true;
  }
  hurt(a, b, amount, critical = false) {
    if (!b.hp || b.team === a.team) return;
    b.hp -= damage(a, b, amount, this.game.seconds);
    b.stagger = 0.15;
    b.lastHit = this.tick;
    if (!b.hp) {
      if (this.game.tdm) {
        this.game.scores[a.team]++;
        if (this.game.scores[a.team] >= this.game.limit)
          this.game.finished = true;
      }
      if (critical) a.criticals++;
      if (a.player) {
        const p = a.player;
        p.reserve[p.slot] += Math.ceil(p.kits[p.slot].mag / 2);
      }
    }
    this.events.push({
      kind: "hit",
      from: a.idx,
      to: b.idx,
      critical,
      dead: !b.hp,
    });
  }
  shoot(a, shot, viewTick) {
    const { kit, radius, focus, pitch, yaw } = shot;
    // Rewind remote volumes only. Never rewind the shooter's position, health
    // or inventory, and never apply a late hit to a different life.
    const past = this.history.find(
      (h) => h.tick === Math.max(viewTick, this.tick - 12),
    );
    const targets = this.actors
      .filter((b) => b.hp > 0 && a.team !== b.team)
      .map((b) => [b, past?.boxes[b.idx] ?? bounds(b)]);
    const ray = new Ray(a.player.eye),
      rot = new Euler(pitch, yaw, 0, "YXZ"),
      struck = new Map();
    a.shots++;
    this.events.push({ kind: "shot", from: a.idx });
    for (const b of this.actors)
      if (b.team !== a.team && b.brain && b.hp)
        b.brain.hear(a.p.x, a.p.z, Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z));
    pattern(kit.profile, radius, (x, y) => {
      ray.direction.set(x, y, -1).normalize().applyEuler(rot);
      let closest = Infinity,
        target,
        critical;
      for (const [b, v] of targets) {
        if (!v.alive || v.life !== b.life) continue;
        const d = distance(ray, v.box);
        if (d < closest) {
          closest = d;
          target = b;
          critical = point.y > v.box.max.y - 0.28;
        }
      }
      if (!target || obstacles.some((box) => distance(ray, box) < closest))
        return;
      const t = struck.get(target) ?? { amount: 0, critical: false };
      t.amount += hitValue(kit, closest, critical, focus);
      t.critical ||= critical;
      struck.set(target, t);
    });
    if (struck.size) a.hits++;
    for (const [b, t] of struck) this.hurt(a, b, t.amount, t.critical);
  }
  advance() {
    if (this.game.finished) return;
    this.tick++;
    this.game.tick(step, this.actors);
    if (this.game.tdm) this.game.owner = -1;
    if (!this.game.tdm) orders(this.game, this.actors, open);
    for (const a of this.actors) {
      if (this.game.finished) break;
      if (a.vacant) continue;
      if (a.hp <= 0) {
        a.death += step;
        if (a.death >= 3 - 1e-8) {
          a.round = (a.round ?? 0) + 1;
          this.deploy(a);
        }
        continue;
      }
      if (this.game.owner === a.team && this.game.inside(a.p))
        a.stats.held += step;
      if (!a.player) {
        const { action, target, hit, plan } = runBot(
          a,
          this.actors,
          world,
          step,
          this.rules,
        );
        a.plan = plan;
        if (action) this.events.push({ kind: "shot", from: a.idx });
        if (hit) this.hurt(a, target, target.player ? this.rules.impact : 22);
        continue;
      }
      if (this.tick - a.lastHit > 240)
        a.hp = Math.min(a.player.kits[0].hp, a.hp + 18 * step);
      let i = a.queue.shift();
      if (i) {
        a.idleTicks = 0;
        a.ack = i.seq;
        if (
          i.press & maskOf({ Enter: true }) &&
          !a.player.ammo.some(Boolean) &&
          !a.player.reserve.some(Boolean)
        ) {
          a.hp = 0;
          a.stats.deaths++;
          a.stats.streak = 0;
          a.contributors.clear();
          continue;
        }
      } else {
        // Absorb short packet jitter. A paused or stalled client cannot
        // stay suspended in the air, continue firing, or freeze a reload.
        if (++a.idleTicks <= 3) continue;
        i = {
          yaw: a.yaw,
          pitch: a.pitch,
          press: 0,
          mask: 0,
          flags: 0,
          tick: this.tick,
        };
        a.player.queued = 0;
      }
      a.pitch = i.pitch;
      a.yaw = i.yaw;
      const { motion } = a.player;
      const nextStep = motion.nextStep;
      const shot = a.player.advance(i);
      const eye = a.player.eye;
      Object.assign(a.p, { x: eye.x, z: eye.z, eye: eye.y });
      if (!motion.prone && motion.nextStep !== nextStep)
        footstep(a, this.actors, blocks, motion.run, motion.crouch > 0.5);
      if (shot) this.shoot(a, shot, i.tick);
    }
    this.history.push({ tick: this.tick, boxes: this.actors.map(bounds) });
    if (this.history.length > 13) this.history.shift();
  }
  snapshot() {
    const game = this.game;
    return {
      tick: this.tick,
      events: this.events.splice(0),
      game: {
        seconds: game.seconds,
        duration: game.duration,
        limit: game.limit,
        tdm: game.tdm,
        scores: game.scores.slice(),
        index: game.index,
        owner: game.owner,
        remaining: game.remaining,
        finished: game.finished,
      },
      actors: this.actors.map((a) => ({
        idx: a.idx,
        vacant: !!a.vacant,
        team: a.team,
        life: a.life,
        operator: a.operator ?? -1,
        x: a.p.x,
        z: a.p.z,
        y: a.player?.motion.height ?? 0,
        eye: a.p.eye,
        yaw: a.player ? a.yaw + Math.PI : a.yaw,
        pitch: a.pitch,
        lean: a.player?.motion.lean ?? 0,
        prone: a.player?.motion.proneWeight ?? 0,
        low: a.player
          ? Math.max(a.player.motion.crouch, a.player.motion.skid)
          : 0,
        slot: a.player?.slot ?? 0,
        loading: a.player?.loading ?? 0,
        hp: a.hp,
        death: a.death,
        stats: {
          ...a.stats,
          points: a.stats.kills * 100 + Math.floor(a.stats.held) * 10,
        },
      })),
    };
  }
  personal(a) {
    return {
      id: a.idx,
      ack: a.ack,
      state: a.player.save(),
      shots: a.shots,
      hits: a.hits,
      criticals: a.criticals,
    };
  }
}
