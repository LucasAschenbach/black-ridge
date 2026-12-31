import { Vector3, MathUtils } from "three";
import { Motion } from "../src/game/movement.js";
import { roster } from "../src/game/loadouts.js";
import {
  advanceFocus,
  profiles,
  spread,
  reloadDuration,
  reloadTransfer,
  advanceReload,
} from "../src/game/combat.js";
import { validBuild, fitKit, forSlot } from "../src/game/attachments.js";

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
    (i.build === undefined || validBuild(i.build)) &&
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
  "loadingCount",
  "aimHeld",
];
// The same deterministic step runs on the server and during prediction/replay.
// Audio and effects run only on the first client pass.
export class Player {
  constructor(index, open, motion = new Motion(open)) {
    this.motion = motion;
    this.eye = new Vector3();
    this.selectOperator(index);
    this.reset(0, 0);
  }
  selectOperator(index) {
    this.operator = index;
    this.kits = [roster[index], roster[index].secondary];
    this.build = 0;
    this.motion.pace = this.kits[0].pace;
  }
  reset(x, z) {
    this.motion.reset(x, z);
    this.eye.set(x, 1.65, z);
    for (const k of fields) this[k] = 0;
    this.ammo = this.kits.map((k) => k.mag);
    this.reserve = this.kits.map((k, i) => k.mag * (i ? 2 : 5));
  }
  fit(build) {
    if (build === this.build || !validBuild(build)) return;
    if (!this.build) this.stock = this.kits;
    this.build = build;
    this.kits = build
      ? this.stock.map((kit, slot) => fitKit(kit, forSlot(build, slot)))
      : this.stock;
  }
  save() {
    const m = this.motion;
    return {
      state: fields.map((k) => this[k]),
      build: this.build,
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
  // Only the visible action is public. Stowed ammunition and reserve
  // counts stay private to the player.
  get reloadMotion() {
    if (!this.loading) return;
    const slot = this.slot,
      kit = this.kits[slot];
    if (kit.art === "shotgun")
      return {
        shells:
          this.loadingCount ||
          Math.min(this.reserve[slot], kit.mag - this.ammo[slot]),
      };
    return { chamber: this.ammo[slot] === 0 };
  }
  get loadingDuration() {
    const kit = this.kits[this.slot];
    return reloadDuration(
      kit,
      this.loadingCount ||
        Math.min(this.reserve[this.slot], kit.mag - this.ammo[this.slot]),
    );
  }
  restore(data) {
    this.fit(data.build ?? 0);
    fields.forEach((k, i) => (this[k] = data.state[i]));
    this.ammo = data.ammo.slice();
    this.reserve = data.reserve.slice();
    this.aimHeld ??= 0;
    if (this.loadingCount == null) {
      // Older snapshots moved all rounds at the end. Preserve the fraction
      // of the old reload and credit contacts that are already in the past.
      const slot = this.slot,
        kit = this.kits[slot];
      const count = this.loading
        ? Math.min(this.reserve[slot], kit.mag - this.ammo[slot])
        : 0;
      this.loadingCount = count;
      if (count && kit.art === "shotgun") {
        const oldDuration = (1.85 * count) / kit.mag;
        const total = reloadDuration(kit, count);
        this.loading = total * Math.min(1, this.loading / oldDuration);
        const seated = reloadTransfer(kit, count, total, this.loading);
        this.ammo[slot] += seated;
        this.reserve[slot] -= seated;
      }
    }
    this.eye.fromArray(data.eye);
    const { body, velocity, heading, vault, open, ...values } = data.motion;
    const m = this.motion;
    // Older servers omit step smoothing, ledge grace and sprint recovery.
    // Do not carry those predicted timers into an authoritative correction.
    if (values.recover == null) m.reset(body[0], body[2]);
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
    if (
      i.build !== undefined &&
      i.build !== this.build &&
      validBuild(i.build) &&
      !this.swap &&
      !this.loading &&
      !this.motion.vault &&
      !i.flags
    ) {
      this.fit(i.build);
      this.focus = this.queued = this.zoom = 0;
      this.cool = Math.max(this.cool, 0.22);
    }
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
    const aimPressed = aim && !this.aimHeld;
    this.aimHeld = +aim;
    if (i.flags & 4) this.queued = 0.14;
    if (
      !this.swap &&
      !m.vault &&
      (this.slot ? pressed.Digit1 : pressed.Digit2)
    ) {
      this.swap = 0.48;
      this.loading = this.loadingCount = this.queued = 0;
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
    this.recovery *= Math.exp(
      -step * ((p.base ?? p) === profiles.assault ? 7 : 4.8),
    );
    const stop =
      this.loading && (pressed.KeyR || (aimPressed && this.ammo[slot] > 0));
    // Holding the pump trigger after the last shot is not a second press.
    // Match solo's dry-fire input, including the lockout during the stroke.
    const dry =
      !this.ammo[slot] &&
      (kit.art === "shotgun"
        ? this.queued > 0 && this.cool <= 0
        : fire || this.queued > 0);
    if (
      !this.swap &&
      !this.loading &&
      !m.vault &&
      this.reserve[slot] &&
      this.ammo[slot] < kit.mag &&
      (pressed.KeyR || dry)
    ) {
      this.loadingCount = Math.min(
        this.reserve[slot],
        kit.mag - this.ammo[slot],
      );
      this.loading = reloadDuration(kit, this.loadingCount);
    }
    if (this.loading) {
      const next = advanceReload(
        kit,
        this.loadingCount,
        this.loading,
        step,
        this.ammo[slot],
        this.queued,
        this.cool,
        stop,
      );
      this.loading = next.loading;
      this.cool = next.cool;
      this.queued = next.queued;
      this.ammo[slot] += next.put;
      this.reserve[slot] -= next.put;
      if (!this.loading) this.loadingCount = 0;
    }
    const ready = !this.swap && !this.loading && !m.vault;
    this.zoom = MathUtils.damp(
      this.zoom,
      aim && ready ? 1 : 0,
      aim ? p.focus : 21,
      step,
    );
    m.advance(
      step,
      keys,
      i.yaw,
      aim,
      fire || this.queued > 0,
      this.loading,
      this.eye,
      sounds,
      p.aimMove,
    );
    this.focus =
      kit.scoped && aim && ready
        ? advanceFocus(this.focus, step, this.zoom, m)
        : 0;
    const trigger = this.queued > 0 || (fire && kit.mode === "Auto");
    this.queued = Math.max(0, this.queued - step);
    if (!trigger || !ready || m.vault || m.run || this.cool > 0 || !this.ammo[slot])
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
