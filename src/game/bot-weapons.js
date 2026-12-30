import { roster } from "./loadouts.js";
import {
  advanceFocus,
  advanceReload,
  hitValue,
  pattern,
  profiles,
  reloadDuration,
  spread,
} from "./combat.js";

// Separate from the formation slot and from Player (which owns network input).
// This is private simulation state. Only the held weapon and reload pose go
// over the wire. The two magazines never refill on a switch.
export class BotWeapons {
  constructor(operator) {
    this.operator = operator;
    const primary = roster[operator];
    this.kits = [primary, primary.secondary];
    this.slot = 0;
    this.ammo = this.kits.map((k) => k.mag);
    this.reserve = this.kits.map((k, i) => k.mag * (i ? 2 : 5));
    this.swap = this.loading = this.lock = this.quiet = this.recover = 0;
    this.zoom = this.focus = this.burst = this.recovery = this.gap = 0;
    this.motion = { stride: 0, skid: 0, height: 0, crouch: 0, proneWeight: 0 };
  }

  get held() {
    return this.kits[this.slot];
  }

  // Use hysteresis so backing across the preferred range doesn't cause
  // repeated draws. A pump with shells left can interrupt its own top-up.
  desired(distance, rush) {
    const slot = this.slot;
    const other = 1 - slot;
    if (!this.ammo[slot] && !this.reserve[slot])
      return this.ammo[other] || this.reserve[other] ? other : slot;
    if (distance != null && !this.ammo[slot] && this.ammo[other]) return other;
    if (this.lock > 0) return slot;
    if (rush && this.kits[0].art === "shotgun" && this.ammo[0]) return 0;
    if (distance == null)
      return this.quiet > 1 && (this.ammo[0] || this.reserve[0]) ? 0 : slot;
    let wanted = 0;
    if (this.kits[0].scoped) wanted = +(distance < (slot ? 10 : 6.5));
    if (this.kits[0].art === "shotgun")
      wanted = +(!rush && distance > (slot ? 9 : 11));
    return this.ammo[wanted] ? wanted : slot;
  }

  advance(dt, distance, speed, rush = false) {
    this.quiet = distance == null ? this.quiet + dt : 0;
    this.lock -= dt;
    this.gap += dt;
    if (this.gap >= 0.225) this.burst = 0;
    if (!this.swap && this.desired(distance, rush) !== this.slot) {
      this.swap = 0.48;
      this.lock = 1.15;
      this.loading = 0;
      this.reloadMotion = undefined;
    }
    if (this.swap) {
      const before = this.swap;
      this.swap = Math.max(0, before - dt);
      if (before > 0.32 && this.swap <= 0.32) {
        this.slot = 1 - this.slot;
        this.burst = this.recovery = this.zoom = this.focus = 0;
      }
    }
    const { held: kit, slot, ammo, reserve } = this;
    const pump = kit.art === "shotgun";
    if (
      !this.swap &&
      !this.loading &&
      reserve[slot] &&
      (!ammo[slot] ||
        (this.quiet > 0.85 && ammo[slot] <= kit.mag * (pump ? 0.85 : 0.55)))
    ) {
      const shells = Math.min(kit.mag - ammo[slot], reserve[slot]);
      this.reloadMotion = { shells, chamber: !ammo[slot] };
      this.loading = reloadDuration(kit, shells);
    }
    if (this.loading) {
      const next = advanceReload(
        kit,
        this.reloadMotion.shells,
        this.loading,
        dt,
        ammo[slot],
        +(pump && distance != null),
        0,
      );
      this.loading = next.loading;
      ammo[slot] += next.put;
      reserve[slot] -= next.put;
      if (!this.loading) this.reloadMotion = undefined;
      if (next.cool) this.recover = next.cool;
    } else if (this.recover) this.recover = Math.max(0, this.recover - dt);
    if (speed > 4.7 * this.kits[0].pace)
      this.recover = Math.max(this.recover, 0.09);
    const aim =
      !this.loading &&
      !this.swap &&
      distance != null &&
      !rush &&
      speed <= 2.85 * this.kits[0].pace;
    this.zoom +=
      (+aim - this.zoom) * (1 - Math.exp(-dt * (aim ? kit.profile.focus : 21)));
    this.motion.stride +=
      (Math.min(1, speed / 4.5) - this.motion.stride) *
      (1 - Math.exp(-14 * dt));
    this.focus =
      kit.scoped && aim
        ? advanceFocus(this.focus, dt, this.zoom, this.motion)
        : 0;
    this.recovery *= Math.exp(
      -dt * (kit.profile === profiles.assault ? 7 : 4.8),
    );
  }

  ready(distance, error) {
    if (this.swap || this.loading || this.recover || !this.ammo[this.slot])
      return false;
    // A rifle may take a moving shot on the way to a point. A planted
    // scout with time to focus waits for the lethal charge.
    if (
      this.held.scoped &&
      distance > 8 &&
      this.motion.stride <= 0.15 &&
      this.focus < 1
    )
      return false;
    if (
      this.held.art === "shotgun" &&
      distance > 5 &&
      distance < 10 &&
      this.zoom < 0.8 &&
      this.motion.stride < 0.63
    )
      return false;
    return Math.abs(error) < 0.042 + 0.72 / Math.max(2, distance);
  }

  fire(distance, error, rules, random) {
    const kit = this.held,
      p = kit.profile;
    const cone = spread(p, this.zoom, this.motion, this.recovery, this.burst);
    // Shared weapon spread on top of motor error. All pellets share one
    // aiming mistake. Project onto a torso, so a wild turn can't hit by luck.
    const precision = (kit.scoped ? 0.011 : 0.017) * distance;
    const radius =
      (((0.31 +
        precision +
        this.motion.stride * (p === profiles.runner ? 0.06 : 0.14)) *
        1.25) /
        (rules.accuracy ?? 1)) *
      Math.sqrt(random());
    const angle = random() * 2 * Math.PI;
    const x = Math.sin(error) * distance + radius * Math.cos(angle);
    const y = radius * Math.sin(angle);
    let amount = 0,
      missX = x,
      missY = y;
    pattern(
      p,
      cone,
      (dx, dy) => {
        if (p.pellets === 1) {
          missX += dx * distance;
          missY += dy * distance;
        }
        if (
          Math.abs(x + dx * distance) < 0.3 &&
          Math.abs(y + dy * distance) < 0.62
        )
          amount += hitValue(kit, distance, false, this.focus);
      },
      random,
    );
    this.ammo[this.slot]--;
    this.gap = this.focus = 0;
    this.burst++;
    this.recovery = Math.min(
      0.054,
      this.recovery + p.kick * (1.35 - 0.45 * this.zoom),
    );
    // Disciplined bursts at range, longer strings up close. Never bypass
    // the weapon's mechanical interval, even on Veteran.
    const length =
      p === profiles.runner ? (distance < 10 ? 8 : 5) : distance < 9 ? 5 : 3;
    let delay = kit.interval;
    const rate = rules.rate ?? 1;
    if (kit.mode !== "Auto") delay += (0.05 + random() * 0.14) * rate;
    else if (this.burst >= length) delay += (0.28 + random() * 0.34) * rate;
    return {
      amount: Math.round(amount * (rules.damageScale ?? 1)),
      delay,
      x: missX,
      y: missY,
    };
  }
}
