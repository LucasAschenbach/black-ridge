import { Vector3, MathUtils } from "three";
import { Motion } from "../movement.js";
import { roster } from "../loadouts.js";
import { advanceFocus, profiles, spread } from "../combat.js";

export const step = 1 / 60;
export const actions = [
  "KeyW",
  "KeyS",
  "KeyA",
  "KeyD",
  "KeyQ",
  "KeyE",
  "KeyC",
  "ShiftLeft",
  "Space",
  "KeyZ",
  "KeyR",
  "Digit1",
  "Digit2",
  "Enter",
];
export const maskOf = (keys) =>
  actions.reduce((mask, key, i) => mask | (keys[key] ? 1 << i : 0), 0);
export const silence = { play() {}, step() {}, skid() {} };
export function validInput(i) {
  return (
    i &&
    Number.isSafeInteger(i.seq) &&
    i.seq > 0 &&
    Number.isSafeInteger(i.tick) &&
    i.tick >= 0 &&
    Number.isInteger(i.mask) &&
    i.mask >= 0 &&
    i.mask < 1 << actions.length &&
    Number.isInteger(i.press) &&
    i.press >= 0 &&
    i.press < 1 << actions.length &&
    Number.isInteger(i.flags) &&
    i.flags >= 0 &&
    i.flags < 8 &&
    Number.isFinite(i.yaw) &&
    Math.abs(i.yaw) < 1e5 &&
    Number.isFinite(i.pitch) &&
    Math.abs(i.pitch) <= 1.41
  );
}
const fields = [
  "slot",
  "swap",
  "loading",
  "cool",
  "zoom",
  "kick",
  "recovery",
  "focus",
  "burst",
  "gap",
  "queued",
];
// The same deterministic step runs on the server and during prediction/replay.
// Audio and effects run only on the first client pass.
export class Player {
  constructor(index, open, motion = new Motion(open)) {
    this.motion = motion;
    this.eye = new Vector3();
    this.kits = [roster[index], roster[index].secondary];
    this.motion.pace = this.kits[0].pace;
    this.reset(0, 0);
  }
  reset(x, z) {
    this.motion.reset(x, z);
    this.eye.set(x, 1.65, z);
    for (const k of fields) this[k] = 0;
    this.ammo = this.kits.map((k) => k.mag);
    this.reserve = this.kits.map((k, i) => k.mag * (i ? 2 : 5));
  }
  save() {
    const m = this.motion;
    return {
      state: fields.map((k) => this[k]),
      ammo: this.ammo.slice(),
      reserve: this.reserve.slice(),
      eye: this.eye.toArray(),
      motion: {
        ...m,
        open: undefined,
        body: m.body.toArray(),
        velocity: m.velocity.toArray(),
        heading: m.heading.toArray(),
        vault: m.vault
          ? {
              ...m.vault,
              from: m.vault.from.toArray(),
              to: m.vault.to.toArray(),
            }
          : null,
      },
    };
  }
  restore(data) {
    fields.forEach((k, i) => (this[k] = data.state[i]));
    this.ammo = data.ammo.slice();
    this.reserve = data.reserve.slice();
    this.eye.fromArray(data.eye);
    const { body, velocity, heading, vault, open, ...values } = data.motion;
    const m = this.motion;
    Object.assign(m, values);
    m.body.fromArray(body);
    m.velocity.fromArray(velocity);
    m.heading.fromArray(heading);
    m.vault = vault
      ? {
          ...vault,
          from: new Vector3().fromArray(vault.from),
          to: new Vector3().fromArray(vault.to),
        }
      : null;
  }
  advance(i, sounds = silence) {
    const m = this.motion,
      keys = {},
      pressed = {};
    for (let j = 0; j < actions.length; j++) {
      if (i.mask & (1 << j)) keys[actions[j]] = true;
      if (i.press & (1 << j)) {
        pressed[actions[j]] = true;
        m.press(actions[j]);
      }
    }
    const aim = !!(i.flags & 1),
      fire = !!(i.flags & 2);
    if (i.flags & 4) this.queued = 0.14;
    if (
      !this.swap &&
      !m.vault &&
      (this.slot ? pressed.Digit1 : pressed.Digit2)
    ) {
      this.swap = 0.48;
      this.loading = this.queued = 0;
    }
    if (this.swap) {
      const before = this.swap;
      this.swap = Math.max(0, before - step);
      if (before > 0.32 && this.swap <= 0.32) {
        this.slot = 1 - this.slot;
        this.kick = this.zoom = this.recovery = this.burst = this.focus = 0;
      }
    }
    const slot = this.slot,
      kit = this.kits[slot],
      p = kit.profile;
    this.gap += step;
    if (this.gap >= 0.225) this.burst = 0;
    this.cool = Math.max(fire ? -0.024 : 0, this.cool - step);
    this.kick = Math.max(0, this.kick - step * 0.42);
    this.recovery *= Math.exp(-step * (p === profiles.assault ? 7 : 4.8));
    if (
      !this.swap &&
      !this.loading &&
      !m.vault &&
      this.reserve[slot] &&
      this.ammo[slot] < kit.mag &&
      (pressed.KeyR || (!this.ammo[slot] && (fire || this.queued)))
    )
      this.loading = 1.85;
    if (
      this.loading &&
      (this.loading = Math.max(0, this.loading - step)) === 0
    ) {
      const n = Math.min(this.reserve[slot], kit.mag - this.ammo[slot]);
      this.ammo[slot] += n;
      this.reserve[slot] -= n;
    }
    const ready = !this.swap && !this.loading && !m.vault;
    this.zoom = MathUtils.damp(
      this.zoom,
      aim && ready ? 1 : 0,
      aim ? p.focus : 21,
      step,
    );
    m.advance(step, keys, i.yaw, aim, fire, this.loading, this.eye, sounds);
    this.focus =
      kit.scoped && aim && ready
        ? advanceFocus(this.focus, step, this.zoom, m)
        : 0;
    const trigger = this.queued > 0 || (fire && kit.mode === "Auto");
    this.queued = Math.max(0, this.queued - step);
    if (!trigger || !ready || m.vault || this.cool > 0 || !this.ammo[slot])
      return;
    const shot = {
      kit,
      focus: this.focus,
      radius: spread(p, this.zoom, m, this.recovery, this.burst),
      pitch: i.pitch + this.recovery + this.kick * 0.19,
      yaw: i.yaw,
    };
    this.queued = this.gap = this.focus = 0;
    this.cool += kit.interval;
    this.ammo[slot]--;
    this.burst++;
    this.kick = Math.min(0.085, 0.032 + p.kick * 1.5);
    this.recovery = Math.min(
      0.054,
      this.recovery + p.kick * (1.35 - 0.45 * this.zoom),
    );
    return shot;
  }
}
