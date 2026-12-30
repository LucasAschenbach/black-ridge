import sector from "../tools/sector07.json" with { type: "json" };
import { Box3, Euler, Ray, Vector3 } from "three";
import {
  createMatch,
  individualSpawn,
  defending,
  spawn,
  orders,
  resetBot,
  runBot,
  footstep,
  gunshot,
  passingShot,
  traversable,
  surfaceHeight,
  spawnShield,
  protectedAt,
} from "../src/game/match.js";
import { resetStats, damage } from "../src/game/standings.js";
import { roster } from "../src/game/loadouts.js";
import { pattern, hitValue } from "../src/game/combat.js";
import { Player, step, validInput, maskOf } from "./player.js";
import { forSlot } from "../src/game/attachments.js";

export const blocks = sector;
export const open = (x, z, r, above) => traversable(blocks, x, z, r, above);
open.surface = (x, z, r, ceiling) => surfaceHeight(blocks, x, z, r, ceiling);
const world = { open, blocks };
const obstacles = blocks.map(
  (b) =>
    new Box3(
      new Vector3(b.x - b.w, b.minY ?? 0, b.z - b.d),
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
export function sceneryOccludes(ray, maxDistance = Infinity) {
  return obstacles.some((box) => distance(ray, box) < maxDistance);
}
export class Simulation {
  constructor(settings = defaults, random = Math.random) {
    this.random = random;
    this.tick = 0;
    this.game = createMatch(settings);
    this.rules = difficulty[settings.difficulty];
    this.events = [];
    this.history = [];
    this.actors = Array.from({ length: 8 }, (_, idx) => ({
      idx,
      team: settings.mode === "ffa" ? idx : idx % 2,
      slot: idx >> 1,
      p: { id: idx },
      life: 0,
    }));
    resetStats(this.actors);
    for (const a of this.actors) this.deploy(a);
  }
  queueOperator(a, index) {
    if (!a.player || !Number.isInteger(index) || !roster[index]) return;
    a.nextOperator = index === a.operator ? undefined : index;
  }
  deploy(a) {
    const p = this.game.mode === "ffa"
      ? individualSpawn(a.idx, a.round ?? 0, this.actors)
      : spawn(a.team, a.slot, a.round ?? 0);
    a.life++;
    a.protectedUntil = this.game.seconds + spawnShield;
    a.plan = null;
    a.inspect = undefined;
    a.pitch = 0;
    a.lastHit = -999;
    a.contributors.clear();
    a.p.eye = 1.65;
    if (!a.player) {
      resetBot(a, p, open, this.random);
      return;
    }
    a.death = a.stagger = 0;
    // Keep the seat, score and input sequence across a loadout change.
    if (a.nextOperator != null) {
      a.operator = a.nextOperator;
      a.nextOperator = undefined;
      a.player.selectOperator(a.operator);
    }
    a.queue = [];
    a.idleTicks = 0;
    a.brain = null;
    a.arsenal = null;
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
    a.arsenal = null;
  }
  replace(a, index) {
    a.vacant = false;
    for (const other of this.actors) {
      other.contributors.delete(a);
      if (other.target === a) other.target = null;
      // Habits belong to the previous occupant, even if the seat ID is reused.
      other.brain?.replaced(a.idx);
    }
    resetStats([a]);
    if (this.game.mode === "ffa") this.game.scores[a.idx] = 0;
    a.nextOperator = undefined;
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
    if (!b.hp || b.team === a.team || protectedAt(b, this.game.seconds)) return;
    b.hp -= damage(a, b, amount, this.game.seconds, this.game);
    b.stagger = 0.15;
    b.lastHit = this.tick;
    b.inspect = undefined;
    if (!b.hp) {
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
    a.protectedUntil = 0;
    a.shots++;
    const event = { kind: "shot", from: a.idx };
    this.events.push(event);
    gunshot(a, this.actors, blocks);
    pattern(
      kit.profile,
      radius,
      (x, y) => {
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
        if (kit.profile.pellets === 1)
          passingShot(a, this.actors, blocks, ray.direction.x, ray.direction.y, ray.direction.z, closest);
        if (!target || sceneryOccludes(ray, closest)) {
          // The server owns dispersion and hit tests. Clients have the actual
          // render meshes, so send just the unobstructed path to scenery.
          // One origin in mm, then up to three signed unit vectors (Q15).
          const rays = (event.rays ??= ray.origin.toArray().map(v => Math.round(v * 1000)));
          if (rays.length < 12)
            for (const v of ray.direction) rays.push(Math.round(v * 32767));
          return;
        }
        if (protectedAt(target, this.game.seconds)) return;
        const t = struck.get(target) ?? { amount: 0, critical: false };
        t.amount += hitValue(kit, closest, critical, focus);
        t.critical ||= critical;
        struck.set(target, t);
      },
      this.random,
    );
    if (struck.size) a.hits++;
    for (const [b, t] of struck) this.hurt(a, b, t.amount, t.critical);
  }
  advance() {
    if (this.game.finished) return;
    this.tick++;
    this.game.tick(step, this.actors);
    orders(this.game, this.actors, open);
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
      if (defending(this.game, a)) a.stats.held += step;
      if (!a.player) {
        const { action, target, amount, plan } = runBot(
          a,
          this.actors,
          world,
          step,
          this.rules,
          this.random,
        );
        a.plan = plan;
        if (action) {
          a.protectedUntil = 0;
          this.events.push({ kind: "shot", from: a.idx });
        }
        if (amount) this.hurt(a, target, amount);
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
      // Cosmetic only. Never feed an inspection into movement, collision,
      // the weapon state or the hit history. Old clients omit this field.
      a.inspect =
        i.inspect &&
        Number.isInteger(i.inspect) &&
        Math.abs(i.inspect) <= 127 &&
        !i.flags &&
        !a.player.swap &&
        !a.player.loading &&
        !motion.vault &&
        a.player.zoom < 0.025 &&
        !shot &&
        motion.run < 0.08 &&
        this.tick - a.lastHit > 18
          ? i.inspect
          : undefined;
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
        mode: game.mode,
        ...(game.points && { points: game.points.map(({owner, capturing, progress, contested}) =>
          ({owner, capturing, progress: Math.round(progress * 100) / 100, contested})) }),
        seconds: game.seconds,
        duration: game.duration,
        limit: game.limit,
        tdm: !!game.tdm,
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
        ...(a.brain && { botOperator: a.arsenal.operator }),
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
        slot: a.player?.slot ?? a.arsenal?.slot ?? 0,
        ...(a.player?.build && {
          fittings: forSlot(a.player.build, a.player.slot),
        }),
        loading: a.player?.loading ?? a.arsenal?.loading ?? 0,
        reloadMotion: a.player?.reloadMotion ?? a.arsenal?.reloadMotion,
        ...(a.inspect && a.hp > 0 && { inspect: a.inspect }),
        ...(a.player?.slot && !a.player.ammo[1] && { slideOpen: true }),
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
      ...(a.nextOperator != null && { nextOperator: a.nextOperator }),
      ...(protectedAt(a, this.game.seconds) && { protectedUntil: a.protectedUntil }),
      ack: a.ack,
      state: a.player.save(),
      shots: a.shots,
      hits: a.hits,
      criticals: a.criticals,
    };
  }
}
