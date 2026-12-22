import { Vector3, MathUtils } from "three";
const { damp, smoothstep } = MathUtils;
const up = new Vector3(0, 1, 0);
const crouching = (k) => !!(k.KeyC || k.ControlLeft || k.ControlRight);
const running = (k) => !!(k.ShiftLeft || k.ShiftRight);
const forward = new Vector3(),
  right = new Vector3(),
  wish = new Vector3(),
  old = new Vector3();

// Body movement lives on the collision plane. The eye can bob and peek independently.
export class Motion {
  constructor(open) {
    this.open = open;
    this.body = new Vector3();
    this.velocity = new Vector3();
    this.heading = new Vector3();
    this.reset(0, 19);
  }
  reset(x, z) {
    this.body.set(x, 0, z);
    this.velocity.setScalar(0);
    this.ground = this.height =
      this.vy =
      this.crouch =
      this.run =
      this.slide =
      this.skid =
      this.slideImpact =
      this.slideGlide =
      this.lean =
      this.land =
      this.stride =
      this.air =
      this.strafe =
        0;
    this.jumpBuffer =
      this.slideBuffer =
      this.cooldown =
      this.roll =
      this.slideSign =
      this.vaultWeight =
        0;
    this.vault = null;
    this.prone = false;
    this.proneWeight = 0;
    this.step = 0;
    this.nextStep = Math.PI * 0.55;
    this.fov = 0;
  }
  get grounded() {
    return !this.vault && !this.vy && this.height === this.ground;
  }
  press(key) {
    if (key === "KeyZ" && this.grounded && !this.slide) {
      this.prone = !this.prone;
      this.slideBuffer = this.jumpBuffer = 0;
      return;
    }
    if (
      this.prone &&
      [
        "Space",
        "KeyC",
        "ControlLeft",
        "ControlRight",
        "ShiftLeft",
        "ShiftRight",
      ].includes(key)
    ) {
      this.prone = false;
      return;
    }
    if (this.proneWeight > 0.25) return;
    if (key === "Space") this.jumpBuffer = 0.145;
    if (["KeyC", "ControlLeft", "ControlRight"].includes(key))
      this.slideBuffer = 0.15;
  }
  release() {
    this.jumpBuffer = this.slideBuffer = 0;
  }
  // Walk the approach in short increments. Require a full landing footprint
  // on broad cover and clear the entire sweep, including the overhead guard.
  tryClimb() {
    if (!this.open.surface) return false;
    const { x, z } = this.body;
    const max = this.height + 1.62;
    for (let i = 1; i <= 18; i++) {
      const d = i * 0.09, u = x + forward.x * d, v = z + forward.z * d;
      if (!this.open(u, v, 0.37, max)) return false;
      const top = this.open.surface(u, v, 0, max);
      if (top <= this.height + 1.32) continue;
      if (i > 14) return false;
      const tx = u + forward.x * 0.43, tz = v + forward.z * 0.43;
      for (const dx of [-0.31, 0.31])
        for (const dz of [-0.31, 0.31])
          if (this.open.surface(tx + dx, tz + dz, 0, max) !== top) return false;
      for (let j = 0; j <= 16; j++) {
        const a = j / 16;
        if (!this.open(x + (tx-x)*a, z + (tz-z)*a, 0.37, top)) return false;
      }
      this.vault = {
        time: 0, from: this.body.clone(), to: new Vector3(tx, 0, tz),
        base: this.height, top, duration: 0.38 + 0.12 * (top - this.height),
      };
      this.velocity.setScalar(0);
      return true;
    }
    return false;
  }
  // Narrow low barriers still use the original through-vault.
  tryVault() {
    if (this.tryClimb()) return true;
    if (this.height) return false;
    let entered = false;
    for (let i = 1; i <= 32; i++) {
      const d = i * 0.095;
      const x = this.body.x + forward.x * d,
        z = this.body.z + forward.z * d;
      if (!this.open(x, z, 0.38, 1.32)) return false;
      if (!this.open(x, z, 0.38)) {
        if (!entered && d > 0.98) return false;
        entered = true;
      } else if (entered && this.open(x, z, 0.49)) {
        this.vault = {
          time: 0,
          from: this.body.clone(),
          to: new Vector3(x, 0, z),
          duration: 0.48 + 0.052 * d,
        };
        this.velocity.setScalar(0);
        return true;
      }
    }
    return false;
  }
  advance(dt, keys, yaw, aim, firing, loading, eye, sounds) {
    right.set(1, 0, 0).applyAxisAngle(up, yaw);
    forward.set(0, 0, -1).applyAxisAngle(up, yaw);
    const analog = keys.stickX || keys.stickZ;
    const x = analog ? keys.stickX : +!!keys.KeyD - !!keys.KeyA,
      z = analog ? keys.stickZ : +!!keys.KeyW - !!keys.KeyS;
    wish
      .copy(right)
      .multiplyScalar(x)
      .addScaledVector(forward, z)
      .clampLength(0, 1);
    const low = !this.prone && crouching(keys),
      peek = +!!keys.KeyE - !!keys.KeyQ;
    const sprint =
      !this.prone &&
      this.proneWeight < 0.15 &&
      running(keys) &&
      z > 0 &&
      !aim &&
      !firing &&
      !loading &&
      !peek;
    const steps = Math.ceil(dt * 120);
    for (let j = 0; j < steps; j++) {
      const h = dt / steps;
      this.proneWeight = damp(this.proneWeight, this.prone ? 1 : 0, 8, h);
      this.cooldown = Math.max(0, this.cooldown - h);
      if (
        this.slideBuffer > 0 &&
        this.cooldown === 0 &&
        this.grounded &&
        this.velocity.length() > 4.75 &&
        this.run > 0.32
      ) {
        this.heading.copy(this.velocity).normalize();
        this.slide = 0.79;
        this.slideSign = x || 1;
        this.slideBuffer = 0;
        this.cooldown = 1.07;
        sounds.skid(this.body);
      }
      if (
        this.jumpBuffer > 0 &&
        this.grounded &&
        !this.slide &&
        z > 0 &&
        !loading &&
        !this.vault &&
        this.tryVault()
      ) {
        this.jumpBuffer = 0;
        sounds.play(6, 0.25, 1.27);
      }
      if (this.vault) {
        const a = this.vault;
        a.time = Math.min(a.duration, a.time + h);
        const t = a.time / a.duration;
        this.body.lerpVectors(a.from, a.to, smoothstep(t, a.top ? 0.4 : 0.07, 0.93));
        this.vaultWeight = Math.sin(t * Math.PI);
        this.height = a.top
          ? a.base + (a.top - a.base) * smoothstep(t, 0, 0.48) + this.vaultWeight * 0.12
          : this.vaultWeight * 1.02;
        this.crouch =
          this.skid =
          this.run =
          this.lean =
          this.stride =
          this.air =
            0;
        this.slideBuffer = this.jumpBuffer = 0;
        if (t >= 1) {
          this.vault = null;
          this.vaultWeight = 0;
          this.ground = this.height = a.top ?? 0;
          this.land = 1;
          this.velocity
            .subVectors(a.to, a.from)
            .normalize()
            .multiplyScalar(a.top ? 0 : 3.6);
          sounds.play(6, 0.31, 0.87);
          sounds.step(false, this.body, 0, true);
        }
        continue;
      }
      if (this.jumpBuffer > 0 && this.grounded) {
        this.vy = this.slide ? 4.55 : 4.95;
        this.slide = this.jumpBuffer = 0;
        sounds.play(2, 0.18, 0.82);
      }
      this.slideBuffer -= h;
      this.jumpBuffer -= h;
      if (!this.grounded) {
        this.height += this.vy * h - 7.45 * h * h;
        this.vy -= 14.9 * h;
        if (this.height <= this.ground) {
          this.vy = 0;
          this.height = this.ground;
          this.land = 1;
          sounds.play(6, 0.42, 0.78);
          sounds.step(false, this.body, 0, true);
        }
      }
      const activeRun = sprint && !low && !this.slide && this.grounded;
      this.run = damp(this.run, activeRun ? 1 : 0, 13, h);
      if (this.slide > 0) {
        this.slide = Math.max(0, this.slide - h);
        if (z < 0) this.slide = 0;
        this.heading.addScaledVector(right, x * h * 0.82).normalize();
        this.velocity
          .copy(this.heading)
          .multiplyScalar(2.1 + 7.1 * (this.slide / 0.79) ** 1.13);
      } else {
        const speed = this.prone
          ? 0.96
          : low
            ? 2.12
            : aim
              ? 2.68
              : activeRun
                ? 7.45
                : z < 0
                  ? 3.62
                  : 4.65;
        const blend =
          1 -
          Math.exp(
            -h * (!this.grounded ? (x || z ? 3.35 : 0.62) : x || z ? 17 : 22),
          );
        this.velocity.x +=
          (wish.x * speed * (this.pace ?? 1) - this.velocity.x) * blend;
        this.velocity.z +=
          (wish.z * speed * (this.pace ?? 1) - this.velocity.z) * blend;
      }
      old.copy(this.body);
      for (const axis of ["x", "z"]) {
        const start = this.body[axis];
        this.body[axis] += this.velocity[axis] * h;
        if (!this.open(this.body.x, this.body.z, 0.37, this.height)) {
          this.body[axis] = start;
          this.velocity[axis] = 0;
        }
      }
      if (this.height > 0 && this.open.surface)
        this.ground = this.open.surface(this.body.x, this.body.z, 0.37, this.height);
      const distance = old.distanceTo(this.body);
      if (this.slide && distance < h * 1.3) this.slide = 0;
      this.stride = damp(
        this.stride,
        !this.grounded || this.slide ? 0 : Math.min(1, distance / (h * 4.5)),
        14,
        h,
      );
      if (this.grounded && !this.slide) {
        this.step +=
          distance * (this.prone ? 4.1 : low ? 2.47 : 2.08 - 0.39 * this.run);
        if (this.step > this.nextStep) {
          this.nextStep += Math.PI;
          if (this.prone) sounds.foley?.("cloth", 0.45);
          else sounds.step(low, this.body, this.run);
        }
      }
      this.crouch = damp(
        this.crouch,
        (low || this.prone) && this.grounded ? 1 : 0,
        12,
        h,
      );
      const progress = 1 - this.slide / 0.79;
      const compression = this.slide
        ? Math.sin(Math.PI * Math.min(1, progress * 2.95))
        : 0;
      this.slideImpact = damp(this.slideImpact, compression, 23, h);
      this.slideGlide = damp(
        this.slideGlide,
        this.slide ? Math.sin(progress * Math.PI) : 0,
        11,
        h,
      );
      // Let the body settle into the slide and recover with a little follow-through.
      // The collision/movement state still switches immediately; only the visual
      // weight transfer is eased so the pose doesn't snap into a fixed skid.
      this.skid = damp(this.skid, this.slide ? 1 : 0, this.slide ? 15 : 7.5, h);
      this.air = damp(this.air, this.vy / 5, 15, h);
      this.land *= Math.exp(-h * 13);
      this.strafe = damp(this.strafe, this.velocity.dot(right) / 5, 9, h);
      this.fov = damp(
        this.fov,
        this.slide ? 8 : activeRun && distance / h > 3 ? 5 : 0,
        8,
        h,
      );
    }
    // Sweep the eye, even while returning to center, so a wall can never cut across it.
    const desired = damp(
      this.lean,
      !this.slide && this.grounded ? peek * (1 - 0.72 * this.proneWeight) : 0,
      17,
      dt,
    );
    let allowed = 0;
    for (let i = 1; i <= 12; i++) {
      const amount = (desired * i) / 12;
      if (
        !this.open(
          this.body.x + right.x * amount * 0.54,
          this.body.z + right.z * amount * 0.54,
          0.15, this.height,
        )
      )
        break;
      allowed = amount;
    }
    this.lean = allowed;
    this.roll =
      -0.074 * this.vaultWeight -
      allowed * 0.16 -
      (this.skid * 0.048 + this.slideImpact * 0.048 + this.slideGlide * 0.018) *
        this.slideSign -
      this.strafe * 0.017;
    eye.copy(this.body).addScaledVector(right, allowed * 0.54);
    eye.y =
      1.65 +
      this.height -
      Math.max(
        0.62 * (this.crouch + this.proneWeight),
        this.skid * 0.78 + this.slideImpact * 0.14 + this.slideGlide * 0.043,
      ) -
      this.land * 0.13 -
      0.058 * Math.abs(allowed) +
      Math.cos(this.step * 2) * 0.019 * this.stride * (aim ? 0.27 : 1);
  }
}
