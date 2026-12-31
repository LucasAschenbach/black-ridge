import { Vector3, MathUtils } from "three";
import { radius, stepHeight, traversal, traverse, traversalEye } from "./traversal.js";
const { damp } = MathUtils;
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
      this.impact =
      this.stepOffset =
      this.stepSpeed =
      this.grace =
      this.takeoff =
      this.catchTime =
      this.probe =
      this.recover =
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
    this.jumpBuffer = this.slideBuffer = this.catchTime = 0;
  }
  stepTo(height) {
    // Transfer support immediately, ease the view independently of physics.
    this.stepOffset += this.height - height;
    this.ground = this.height = height;
  }
  advance(dt, keys, yaw, aim, firing, loading, eye, sounds, aimMove = 1) {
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
      this.grace = Math.max(0, this.grace - h);
      this.catchTime = Math.max(0, this.catchTime - h);
      this.probe = Math.max(0, this.probe - h);
      this.recover = firing ? .14 : Math.max(0, this.recover - h);
      this.land = damp(this.land, this.impact, 38, h);
      this.impact *= Math.exp(-h * 15);
      if (this.stepOffset || this.stepSpeed) {
        const spring = this.stepSpeed + 24 * this.stepOffset;
        const decay = Math.exp(-24 * h);
        this.stepOffset = (this.stepOffset + spring * h) * decay;
        this.stepSpeed = (this.stepSpeed - 24 * spring * h) * decay;
        if (Math.abs(this.stepOffset) + Math.abs(this.stepSpeed) < .0001)
          this.stepOffset = this.stepSpeed = 0;
      }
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
      const takeoff = this.grounded && this.jumpBuffer > 0;
      const catching = this.catchTime > 0 && this.probe <= 0 && z > 0;
      if ((takeoff || catching) && !this.slide && !loading && !this.vault) {
        this.vault = traversal(this, wish, forward);
        this.probe = .04;
        if (this.vault) {
          this.vy = this.catchTime = this.jumpBuffer = this.grace = 0;
          sounds.play(6, .25, 1.27);
        }
      }
      if (this.vault) {
        traverse(this, h, wish);
        this.crouch = damp(this.crouch, 0, 9, h);
        this.run = damp(this.run, 0, 16, h);
        this.lean = damp(this.lean, 0, 17, h);
        this.stride = damp(this.stride, 0, 16, h);
        this.air = damp(this.air, 0, 15, h);
        this.fov = damp(this.fov, 0, 7, h);
        this.slideBuffer = 0;
        this.jumpBuffer -= h;
        if (!this.vault) {
          this.impact = .5;
          sounds.play(6, .31, .87);
          sounds.step(false, this.body, 0, true);
        }
        continue;
      }
      if (this.jumpBuffer > 0 && (this.grounded || this.grace > 0)) {
        this.takeoff = this.height;
        this.catchTime = this.slide || loading || z < 0 ? 0 : .42;
        this.grace = 0;
        // Jump and forward often arrive on the same tick, especially on
        // touch. Include the push-off from the planted foot before switching
        // to air control. Never add speed to an existing run or slide.
        if (z > 0 && !this.slide && this.grounded) {
          const launch = low || aim ? 1.45 : sprint ? 4.35 : 2.7;
          this.velocity.addScaledVector(wish,
            Math.max(0, launch * (this.pace ?? 1) - this.velocity.length()));
        }
        this.vy = this.slide ? 4.55 : 4.95;
        this.slide = this.jumpBuffer = 0;
        sounds.play(2, 0.18, 0.82);
      }
      this.slideBuffer -= h;
      this.jumpBuffer -= h;
      if (!this.grounded) {
        const next = this.height + this.vy * h - 7.45 * h * h;
        if (next > this.height && !this.open(this.body.x, this.body.z, radius, next))
          this.vy = this.catchTime = 0;
        else this.height = next;
        this.vy -= 14.9 * h;
        if (this.height <= this.ground) {
          this.impact = Math.min(1.25, -this.vy / 5);
          this.vy = this.catchTime = 0;
          this.height = this.ground;
          sounds.play(6, 0.42, 0.78);
          sounds.step(false, this.body, 0, true);
        }
      }
      const activeRun = sprint && !this.recover && !low && !this.slide && this.grounded;
      // Bring the barrel out of sprint in at most 90 ms. Both game paths
      // retain the trigger edge until the weapon has finished this motion.
      this.run = firing ? Math.max(0, this.run - h / .09)
        : damp(this.run, activeRun ? 1 : 0, 13, h);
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
        const pace = (this.pace ?? 1) * (aim ? aimMove : 1);
        this.velocity.x += (wish.x * speed * pace - this.velocity.x) * blend;
        this.velocity.z += (wish.z * speed * pace - this.velocity.z) * blend;
      }
      old.copy(this.body);
      for (const axis of ["x", "z"]) {
        const start = this.body[axis];
        this.body[axis] += this.velocity[axis] * h;
        if (!this.open(this.body.x, this.body.z, radius, this.height)) {
          if (this.grounded && !this.slide && !this.prone && this.open.surface) {
            const { x, z } = this.body;
            const top = this.open.surface(x, z, radius, this.height + (low ? .25 : stepHeight));
            if (top > this.height && this.open(x, z, radius, top)) {
              this.stepTo(top);
              continue;
            }
          }
          this.body[axis] = start;
          this.velocity[axis] = 0;
        }
      }
      if (this.height > 0 && this.open.surface) {
        const floor = this.open.surface(this.body.x, this.body.z, radius, this.height);
        if (this.grounded && floor < this.ground) {
          if (this.ground - floor <= stepHeight) this.stepTo(floor);
          else this.grace = .09;
        }
        this.ground = floor;
      }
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
      this.stepOffset +
      (this.vault?.distance ? traversalEye(this.vault) : this.height) -
      Math.max(
        0.62 * (this.crouch + this.proneWeight),
        this.skid * 0.78 + this.slideImpact * 0.14 + this.slideGlide * 0.043,
      ) -
      this.land * 0.13 -
      0.058 * Math.abs(allowed) +
      Math.cos(this.step * 2) * 0.019 * this.stride * (aim ? 0.27 : 1);
  }
}
