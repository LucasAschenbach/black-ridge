// All performances share the same simulation reload interval. The keys are
// contacts in normalized time, then screen translation (xyz) and cant (xyz).
import { Euler, Quaternion, MathUtils, Ray, Box3, Vector3 } from "three";
import { shellClock, shellContact, shellPhase } from "../game/combat.js";
const { clamp, smoothstep: ease } = MathUtils;

// Model units to world metres, shared by actor poses and muzzle extensions.
export const worldScale = {
  scarl: 0.565,
  mp5a5: 0.548,
  vss: 0.542,
  shotgun: 0.405,
  kestrel: 0.56,
  onyx: 0.56,
};

// Solve for the rotation of the stock that puts the bore through the
// centre of the view at a fixed zero. Invert yaw, then pitch, until the
// target has the same local X and Y as the rolled muzzle socket. No target
// query, aim assist, or change in the camera-space dispersion of a shot.
export function hipAim(angles, stock, boreX, boreY, distance) {
  const c = Math.cos(angles.z), s = Math.sin(angles.z);
  const x = c * boreX - s * boreY, y = s * boreX + c * boreY;
  const z = distance + stock.z;
  const span = Math.hypot(stock.x, z);
  const depth = Math.sqrt(span * span - x * x);
  angles.y = Math.atan2(stock.x, z) + Math.asin(x / span);
  angles.x = Math.atan2(-stock.y, depth) - Math.asin(y / Math.hypot(stock.y, depth));
}

// Spent brass leaves the weapon at the port, then travels independently
// of the view. Keep the trajectory in metres, including inherited player
// velocity. Project into the short first-person camera only when drawing.
export function caseFlight(debris, prototype, kit, port, pivot) {
  const scale = worldScale[kit.art];
  const pump = kit.art === "shotgun";
  const duration = 0.42;
  const pool = Array.from(
    { length: Math.ceil(duration / kit.interval) + 1 },
    () => {
      const object = prototype.clone();
      if (pump) object.scale.setScalar(0.78);
      object.visible = false;
      debris.add(object);
      return {
        object,
        start: new Vector3(),
        velocity: new Vector3(),
        turn: new Quaternion(),
        age: 0,
        spin: 0,
      };
    },
  );
  const direction = new Quaternion(),
    inverse = new Quaternion();
  const orientation = new Euler(0, 0, 0, "YXZ");
  const spin = new Euler();
  let cursor = 0;
  return {
    reset() {
      for (const p of pool) p.object.visible = false;
    },
    update(dt, yaw, pitch, motion, sinceEject) {
      direction.setFromEuler(orientation.set(pitch, yaw, 0));
      inverse.copy(direction).invert();
      if (sinceEject >= 0) {
        const p = pool[cursor++ % pool.length];
        p.object.visible = true;
        p.age = sinceEject - dt;
        p.spin = 0.8 + Math.random() * 0.43;
        p.turn.multiplyQuaternions(direction, pivot.quaternion);
        port
          .getWorldPosition(p.start)
          .applyQuaternion(direction)
          .multiplyScalar(scale)
          .add(motion.body)
          .addScaledVector(motion.velocity, -sinceEject);
        p.velocity
          .set(
            (pump ? 1.54 : 2) + Math.random() * 0.91,
            0.91 + Math.random() * 0.75,
            0.47 + Math.random() * 0.41,
          )
          .applyQuaternion(p.turn)
          .multiplyScalar(scale)
          .add(motion.velocity);
      }
      for (const p of pool) {
        const o = p.object;
        if (!o.visible) continue;
        const t = (p.age += dt);
        o.position
          .copy(p.start)
          .addScaledVector(p.velocity, t)
          .sub(motion.body);
        o.position.y -= 4.905 * t * t;
        o.position.applyQuaternion(inverse).multiplyScalar(1 / scale);
        // Retire cases before the near plane can slice them.
        if (t > duration || o.position.z > -0.092) {
          o.visible = false;
          continue;
        }
        const phase = t * p.spin;
        o.quaternion
          .setFromEuler(
            spin.set(-Math.PI / 2 + phase * 16, phase * 7, phase * 28),
          )
          .premultiply(p.turn)
          .premultiply(inverse);
      }
    },
  };
}

// The front objective, tube shoulder and ocular live on this bore line.
// The support hand and dial must follow the same rotation on both rigs.
export const opticY = 0.1846;
export const focusRotation = -0.82;

// The combat focus curve is exponential. Its first step can otherwise move
// the whole stock halfway across the screen in a single 30 Hz frame. Limit
// travel in model space without delaying the input or changing shot spread.
export function sightTravel(previous, target, dt, kit) {
  if (previous == null || dt > 0.15) return target;
  if (dt <= 0) return previous;
  const speed = kit.scoped
    ? 6.35
    : kit.sidearm
      ? 10.6
      : kit.art === "mp5a5"
        ? 9.85
        : kit.art === "shotgun"
          ? 7.7
          : 8.55;
  return previous + clamp(target - previous, -speed * dt, speed * dt);
}

// Exact underdamped response for a constant turn rate over this frame.
// A short follow-through on release keeps the stock from sticking to
// the camera. The two axes settle independently without numerical drift.
function shoulderSpring(decay, frequency) {
  let offset = 0,
    speed = 0;
  return {
    get value() {
      return offset;
    },
    clear() {
      offset = speed = 0;
    },
    follow(goal, dt) {
      const damp = Math.exp(-decay * dt);
      const c = damp * Math.cos(frequency * dt);
      const s = (damp * Math.sin(frequency * dt)) / frequency;
      const x = offset - goal;
      offset = goal + c * x + s * (speed + decay * x);
      speed =
        c * speed -
        s * (decay * speed + (decay * decay + frequency * frequency) * x);
    },
  };
}

// Measure camera velocity after mouse / stick sensitivity, before camera
// recoil. The shoulder resists the turn in both planes while the hands
// roll the rifle into it. No simulation or projectile direction is changed.
export function sightInertia() {
  let heading, elevation, bank;
  const lagX = shoulderSpring(26, 29),
    lagY = shoulderSpring(29, 32);
  function reset() {
    heading = elevation = undefined;
    bank = 0;
    lagX.clear();
    lagY.clear();
  }
  reset();
  return {
    reset,
    get yaw() {
      return lagX.value;
    },
    get pitch() {
      return lagY.value;
    },
    update(dt, yaw, pitch, zoom) {
      if (dt <= 0) return bank;
      const dx = yaw - heading,
        dy = pitch - elevation;
      heading = yaw;
      elevation = pitch;
      if (
        !Number.isFinite(dx + dy) ||
        Math.abs(dx) + Math.abs(dy) > 0.6 ||
        dt > 0.15 ||
        zoom <= 0.04
      ) {
        bank = 0;
        lagX.clear();
        lagY.clear();
        return 0;
      }
      const pull = ease(zoom, 0.04, 0.83);
      const rate = (dy * 0.18 - dx) / dt;
      lagX.follow(-0.024 * pull * Math.tanh((0.92 * dx) / dt), dt);
      lagY.follow(-0.021 * pull * Math.tanh((1.05 * dy) / dt), dt);
      const target = 0.083 * Math.tanh(rate * 0.8);
      bank = MathUtils.damp(
        bank,
        target,
        Math.abs(target) > Math.abs(bank) ? 18 : 10,
        dt,
      );
      return bank * pull;
    },
  };
}
const home = [0, 0, 0, 0, 0, 0, 0],
  finish = [1, 0, 0, 0, 0, 0, 0];

const scout = [
  home,
  [0.052, -0.007, -0.041, 0.014, -0.06, -0.035, 0.068],
  [0.162, 0.049, 0.103, -0.041, 0.22, 0.21, -0.57],
  [0.211, 0.074, 0.143, -0.079, 0.311, 0.279, -0.97],
  [0.245, 0.072, 0.126, -0.08, 0.282, 0.289, -0.951],
  [0.31, 0.083, 0.15, -0.103, 0.303, 0.35, -1.03],
  [0.42, 0.067, 0.117, -0.068, 0.26, 0.23, -0.76],
  [0.53, 0.058, 0.1, -0.04, 0.207, 0.218, -0.74],
  [0.626, 0.068, 0.134, -0.084, 0.282, 0.292, -0.991],
  [0.66, 0.059, 0.127, -0.078, 0.246, 0.297, -0.956],
  [0.677, 0.079, 0.153, -0.088, 0.303, 0.28, -1.036],
  [0.706, 0.063, 0.133, -0.067, 0.249, 0.248, -0.97],
  [0.762, 0.031, 0.086, -0.043, 0.13, 0.114, -0.542],
  [0.825, 0.03, 0.039, -0.021, 0.067, 0.062, -0.117],
  [0.935, -0.01, -0.021, 0.024, -0.042, -0.01, 0.058],
  finish,
];
// On an empty rifle roll the receiver out to expose the right-hand action.
// The magazine phase is common to both reloads, including its seating jolt.
const dryScout = [
  ...scout.filter(([t]) => t <= 0.677),
  [0.704, 0.061, 0.123, -0.071, 0.229, 0.211, -0.848],
  [0.743, -0.025, 0.067, -0.063, 0.132, -0.203, 0.258],
  [0.777, -0.079, 0.081, -0.062, 0.097, -0.512, 0.995],
  [0.814, -0.071, 0.074, -0.039, 0.137, -0.446, 0.917],
  [0.837, -0.066, 0.065, -0.028, 0.116, -0.474, 0.965],
  [0.852, -0.083, 0.076, -0.049, 0.139, -0.493, 0.915],
  [0.902, -0.016, 0.005, -0.017, 0.02, -0.159, 0.27],
  [0.949, 0.008, -0.017, 0.019, -0.039, 0.025, -0.054],
  finish,
];
const breach = [
  home,
  [0.047, 0.02, -0.05, -0.036, -0.064, -0.037, 0.126],
  [0.124, 0.024, 0.016, -0.083, 0.083, 0.237, -0.54],
  [0.196, 0.099, 0.042, -0.193, 0.149, 0.565, -1.211],
  [0.285, 0.094, 0.049, -0.224, 0.168, 0.703, -1.538],
  [0.51, 0.088, 0.033, -0.202, 0.157, 0.699, -1.522],
  [0.75, 0.099, 0.048, -0.202, 0.151, 0.748, -1.549],
  [0.809, 0.091, 0.053, -0.171, 0.17, 0.642, -1.407],
  [0.883, 0.052, 0.025, -0.073, 0.117, 0.052, -0.72],
  [0.954, -0.004, -0.027, 0.001, -0.07, -0.04, 0.067],
  finish,
];
// For one shell, tuck the stock against the ribs and expose the port
// with a short wrist roll.
// Only the longer reloads turn the receiver all the way over.
const topUp = [
  home,
  [0.102, 0.008, -0.004, -0.023, 0.026, 0.071, -0.141],
  [0.227, 0.032, 0.027, -0.088, 0.097, 0.241, -0.528],
  [0.351, 0.043, 0.04, -0.145, 0.139, 0.359, -0.793],
  [0.526, 0.045, 0.044, -0.151, 0.147, 0.395, -0.832],
  [0.664, 0.042, 0.041, -0.135, 0.128, 0.373, -0.762],
  [0.811, 0.032, 0.019, -0.06, 0.063, 0.193, -0.363],
  [0.946, 0.004, -0.007, -0.008, -0.009, -0.008, -0.014],
  finish,
];
const handgun = [
  home,
  [0.056, 0.01, -0.033, 0.014, -0.022, -0.07, 0.064],
  [0.153, 0.079, 0.179, -0.011, 0.159, 0.315, -0.755],
  [0.185, 0.082, 0.196, -0.009, 0.203, 0.262, -0.861],
  [0.237, 0.071, 0.157, 0.015, 0.134, 0.251, -0.775],
  [0.343, 0.055, 0.139, 0.047, 0.119, 0.191, -0.652],
  [0.52, 0.074, 0.172, 0.051, 0.136, 0.274, -0.734],
  [0.607, 0.094, 0.214, 0.014, 0.209, 0.312, -0.853],
  [0.635, 0.089, 0.195, -0.002, 0.193, 0.292, -0.86],
  [0.65, 0.115, 0.231, 0.023, 0.245, 0.31, -0.95],
  [0.707, 0.084, 0.184, 0.033, 0.135, 0.21, -0.536],
  [0.774, 0.041, 0.093, 0.05, 0.076, 0.146, -0.316],
  [0.797, 0.051, 0.041, 0.049, 0.055, 0.133, -0.235],
  [0.909, -0.014, -0.009, -0.038, -0.049, -0.03, 0.042],
  finish,
];
const smg = [
  home,
  [0.07, 0.017, -0.022, 0.032, -0.064, -0.071, 0.058],
  [0.142, 0.052, 0.092, -0.021, 0.159, 0.28, -0.483],
  [0.19, 0.044, 0.086, -0.022, 0.136, 0.318, -0.57],
  [0.268, 0.071, 0.134, -0.056, 0.207, 0.334, -0.954],
  [0.336, 0.073, 0.116, -0.053, 0.168, 0.321, -0.845],
  [0.44, 0.066, 0.094, -0.046, 0.156, 0.313, -0.79],
  [0.573, 0.082, 0.124, -0.082, 0.159, 0.301, -0.971],
  [0.627, 0.082, 0.117, -0.072, 0.152, 0.298, -0.964],
  [0.65, 0.111, 0.154, -0.089, 0.192, 0.282, -1.066],
  [0.706, 0.061, 0.092, -0.059, 0.208, 0.216, -0.626],
  [0.788, 0.04, 0.05, -0.014, 0.125, 0.103, -0.299],
  [0.835, 0.031, 0.018, 0.006, 0.056, 0.058, -0.133],
  [0.937, -0.006, -0.022, 0.026, -0.058, -0.014, 0.077],
  finish,
];
const assault = [
  home,
  [0.061, 0.018, -0.042, 0.022, -0.051, -0.069, 0.053],
  [0.171, 0.072, 0.143, -0.041, 0.142, 0.214, -0.68],
  [0.224, 0.092, 0.173, -0.06, 0.178, 0.248, -0.849],
  [0.262, 0.096, 0.155, -0.056, 0.15, 0.265, -0.783],
  [0.321, 0.084, 0.154, -0.076, 0.125, 0.297, -0.851],
  [0.436, 0.063, 0.125, -0.04, 0.124, 0.249, -0.726],
  [0.579, 0.081, 0.152, -0.054, 0.151, 0.303, -0.895],
  [0.659, 0.084, 0.145, -0.064, 0.136, 0.28, -0.885],
  [0.68, 0.103, 0.185, -0.072, 0.19, 0.3, -1.013],
  [0.736, 0.068, 0.128, -0.05, 0.131, 0.218, -0.65],
  [0.824, 0.042, 0.022, -0.024, 0.117, 0.082, -0.334],
  [0.932, -0.007, -0.02, 0.022, -0.05, -0.02, 0.054],
  finish,
];

// Inspection uses a long settle, a second look, then a firm return to ready.
// Slow rotation shows the light travelling over the glass and stamped steel.
const survey = [
  home,
  [0.064, 0.016, -0.016, -0.018, -0.036, -0.02, 0.082],
  [0.214, 0.076, 0.089, -0.155, 0.207, 0.575, -0.143],
  [0.285, 0.092, 0.117, -0.21, 0.23, 0.801, -0.253],
  [0.394, 0.101, 0.124, -0.227, 0.195, 0.837, -0.296],
  [0.49, 0.084, 0.119, -0.197, 0.209, 0.763, -0.19],
  [0.571, 0.032, 0.099, -0.169, 0.259, 0.628, 0.226],
  [0.665, 0.012, 0.097, -0.19, 0.259, 0.558, 0.53],
  [0.776, 0.025, 0.077, -0.16, 0.22, 0.447, 0.42],
  [0.847, 0.032, 0.081, -0.093, 0.165, 0.247, 0.297],
  [0.947, -0.012, -0.031, 0.02, -0.046, -0.036, -0.051],
  finish,
];
const checkPistol = [
  home,
  [0.079, 0.014, -0.03, 0.022, -0.034, -0.04, 0.059],
  [0.243, 0.022, 0.132, 0.066, 0.284, 0.729, -0.18],
  [0.341, 0.016, 0.136, 0.079, 0.283, 0.912, -0.235],
  [0.464, 0.023, 0.131, 0.072, 0.312, 0.928, -0.29],
  [0.546, 0.046, 0.128, 0.057, 0.342, 0.488, -0.117],
  [0.658, -0.006, 0.082, 0.086, 0.146, 0.11, 0.828],
  [0.799, 0.018, 0.062, 0.078, 0.131, 0.153, 0.741],
  [0.935, -0.008, -0.024, -0.031, -0.059, -0.027, -0.123],
  finish,
];
// Heavier slide. Turn the breech into view, take up spring tension, then
// let the slide run forward before the off hand recovers its grip.
const checkHeavy = [
  home,
  [0.063, 0.008, -0.021, 0.008, -0.063, 0.008, -0.048],
  [0.204, -0.016, 0.125, 0.043, 0.236, 0.368, 0.319],
  [0.302, -0.058, 0.151, 0.02, 0.231, 0.278, 0.647],
  [0.397, -0.111, 0.108, -0.038, 0.269, -0.541, 0.931],
  [0.465, -0.127, 0.106, -0.054, 0.256, -0.738, 1.076],
  [0.516, -0.12, 0.117, -0.026, 0.317, -0.746, 1.094],
  [0.588, -0.126, 0.12, -0.028, 0.304, -0.725, 1.08],
  [0.607, -0.136, 0.109, -0.041, 0.263, -0.74, 1.046],
  [0.633, -0.126, 0.118, -0.031, 0.286, -0.722, 1.077],
  [0.728, -0.042, 0.118, 0.043, 0.303, -0.038, 0.32],
  [0.821, 0.033, 0.081, 0.099, 0.242, 0.679, -0.321],
  [0.945, -0.004, -0.026, -0.013, -0.064, -0.048, 0.038],
  finish,
];
const checkCompact = [
  home,
  [0.067, -0.007, -0.021, -0.006, -0.065, 0.044, 0.061],
  [0.207, -0.041, 0.124, -0.112, 0.257, 0.284, 0.68],
  [0.321, -0.074, 0.12, -0.14, 0.239, 0.21, 0.952],
  [0.409, -0.057, 0.106, -0.172, 0.22, 0.331, 0.737],
  [0.496, 0.018, 0.115, -0.183, 0.296, 0.624, 0.29],
  [0.624, 0.057, 0.118, -0.156, 0.267, 0.868, -0.351],
  [0.707, 0.061, 0.116, -0.162, 0.289, 0.883, -0.38],
  [0.753, 0.05, 0.101, -0.148, 0.237, 0.811, -0.307],
  [0.864, 0.024, 0.044, -0.068, 0.134, 0.268, -0.033],
  [0.941, -0.012, -0.018, 0.013, -0.052, -0.014, 0.059],
  finish,
];
const checkBreach = [
  home,
  [0.076, 0.012, -0.015, 0.009, -0.058, -0.009, -0.064],
  [0.237, 0.036, 0.145, -0.212, 0.189, 0.647, -0.469],
  [0.363, 0.069, 0.17, -0.244, 0.196, 0.772, -0.514],
  [0.461, 0.079, 0.137, -0.221, 0.173, 0.791, -0.442],
  [0.603, -0.067, 0.028, -0.145, 0.233, 0.405, 0.693],
  [0.703, -0.104, 0.011, -0.103, 0.237, 0.34, 0.961],
  [0.789, -0.097, 0.004, -0.141, 0.163, 0.391, 0.832],
  [0.936, -0.003, -0.039, 0.012, -0.077, -0.024, -0.051],
  finish,
];
const inspectScout = [
  home,
  [0.064, 0.003, -0.023, -0.01, -0.057, 0.002, 0.058],
  [0.19, 0.039, 0.055, -0.18, 0.19, 0.48, -0.069],
  [0.292, 0.088, 0.121, -0.267, 0.237, 0.843, -0.264],
  [0.42, 0.081, 0.122, -0.255, 0.198, 0.91, -0.317],
  [0.51, 0.075, 0.096, -0.211, 0.162, 0.797, -0.125],
  [0.612, 0.032, 0.03, -0.103, 0.104, 0.391, 0.291],
  [0.696, 0.005, 0.03, -0.046, 0.084, 0.217, 0.34],
  [0.789, 0.015, 0.05, -0.026, 0.061, 0.164, 0.21],
  [0.837, 0.028, 0.045, -0.012, 0.084, 0.119, 0.132],
  [0.94, -0.008, -0.02, 0.013, -0.04, -0.026, -0.086],
  finish,
];
const checkMagazine = [
  home,
  [0.089, 0.015, -0.029, 0.031, -0.073, -0.03, 0.042],
  [0.248, 0.049, 0.086, -0.088, 0.158, 0.24, -0.519],
  [0.372, 0.061, 0.117, -0.119, 0.22, 0.312, -0.729],
  [0.523, 0.062, 0.106, -0.108, 0.215, 0.312, -0.721],
  [0.566, 0.085, 0.139, -0.121, 0.259, 0.367, -0.838],
  [0.64, 0.072, 0.114, -0.103, 0.207, 0.315, -0.717],
  [0.805, 0.02, 0.028, -0.064, 0.071, 0.154, -0.28],
  [0.913, -0.011, -0.016, 0.01, -0.041, -0.028, 0.084],
  finish,
];
// Short, unprompted handling beats. The hand makes contact at .548 in each
// take. The stock and sights catch up a few frames later, depending on mass.
const shortChecks = {
  scarl: [1.68, checkMagazine],
  vss: [
    1.91,
    [
      home,
      [0.09, -0.012, -0.021, 0.022, -0.052, 0.065, 0.064],
      [0.26, 0.019, 0.064, -0.082, 0.113, 0.315, -0.173],
      [0.41, 0.061, 0.096, -0.144, 0.168, 0.518, -0.399],
      [0.514, 0.066, 0.073, -0.123, 0.143, 0.488, -0.472],
      [0.579, 0.074, 0.103, -0.13, 0.186, 0.507, -0.434],
      [0.675, 0.057, 0.086, -0.111, 0.148, 0.423, -0.31],
      [0.808, 0.029, 0.013, -0.057, 0.021, 0.122, -0.074],
      [0.933, 0.001, -0.009, 0.007, -0.016, -0.019, 0.034],
      finish,
    ],
  ],
  shotgun: [
    1.52,
    [
      home,
      [0.128, 0.01, -0.031, 0.008, -0.064, -0.052, -0.084],
      [0.284, -0.032, 0.006, -0.072, 0.093, 0.058, 0.245],
      [0.452, -0.061, 0.035, -0.083, 0.131, 0.117, 0.528],
      [0.513, -0.056, 0.028, -0.055, 0.098, 0.123, 0.511],
      [0.58, -0.044, 0.042, -0.102, 0.141, 0.086, 0.452],
      [0.702, -0.031, 0.011, -0.042, 0.053, 0.026, 0.261],
      [0.894, 0.009, -0.011, 0.006, -0.028, -0.01, -0.044],
      finish,
    ],
  ],
  mp5a5: [
    1.46,
    [
      home,
      [0.099, -0.01, -0.018, 0.025, -0.048, 0.02, -0.069],
      [0.297, -0.059, 0.093, -0.13, 0.21, 0.137, 0.339],
      [0.476, -0.086, 0.11, -0.153, 0.253, 0.112, 0.424],
      [0.539, -0.083, 0.098, -0.143, 0.234, 0.088, 0.444],
      [0.572, -0.088, 0.13, -0.164, 0.28, 0.11, 0.479],
      [0.696, -0.04, 0.091, -0.154, 0.173, 0.16, 0.114],
      [0.865, 0.012, -0.013, -0.003, -0.032, -0.026, -0.078],
      finish,
    ],
  ],
  kestrel: [
    1.29,
    [
      home,
      [0.133, 0.035, -0.015, 0.062, -0.012, 0.187, -0.067],
      [0.328, 0.014, 0.117, 0.016, 0.073, 0.474, -0.31],
      [0.475, 0.011, 0.152, 0.025, 0.045, 0.502, -0.421],
      [0.564, 0.038, 0.189, 0.018, 0.117, 0.441, -0.401],
      [0.65, 0.025, 0.132, 0.024, 0.033, 0.335, -0.21],
      [0.858, -0.007, -0.015, -0.023, -0.031, -0.03, 0.064],
      finish,
    ],
  ],
  onyx: [
    1.61,
    [
      home,
      [0.093, 0.013, -0.024, 0.03, -0.1, 0.04, -0.086],
      [0.293, -0.052, 0.054, 0.069, 0.147, -0.286, 0.237],
      [0.44, -0.098, 0.087, 0.114, 0.191, -0.519, 0.63],
      [0.524, -0.089, 0.077, 0.107, 0.146, -0.486, 0.616],
      [0.572, -0.108, 0.109, 0.094, 0.226, -0.461, 0.688],
      [0.678, -0.072, 0.067, 0.074, 0.158, -0.252, 0.407],
      [0.91, 0.012, -0.017, -0.01, -0.034, 0.05, -0.062],
      finish,
    ],
  ],
};
function sample(keys, t, out) {
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1][0] < t) i++;
  const a = keys[Math.max(0, i - 1)],
    b = keys[i],
    c = keys[i + 1],
    d = keys[Math.min(keys.length - 1, i + 2)];
  const u = clamp((t - b[0]) / (c[0] - b[0]), 0, 1);
  for (let j = 1; j < b.length; j++) {
    const m0 = ((c[j] - a[j]) * (c[0] - b[0])) / (c[0] - a[0]);
    const m1 = ((d[j] - b[j]) * (c[0] - b[0])) / (d[0] - b[0]);
    out[j - 1] =
      b[j] +
      u *
        (m0 +
          u *
            (3 * (c[j] - b[j]) -
              2 * m0 -
              m1 +
              u * (2 * (b[j] - c[j]) + m0 + m1)));
  }
}

export function timing(kit) {
  if (kit.sidearm)
    return {
      release: 0.151,
      out: 0.191,
      seat: 0.647,
      close: 0.784,
      end: 0.892,
    };
  if (kit.art === "mp5a5")
    return {
      release: 0.213,
      out: 0.278,
      seat: 0.647,
      close: 0.807,
      end: 0.908,
    };
  if (kit.scoped)
    return {
      release: 0.211,
      out: 0.261,
      seat: 0.673,
      close: 0.793,
      end: 0.921,
    };
  return { release: 0.222, out: 0.269, seat: 0.675, close: 0.772, end: 0.91 };
}
export function pumpStroke(age) {
  return ease(age, 0.115, 0.265) - ease(age, 0.29, 0.48);
}
export function triggerPressure(age) {
  return ease(age, 0, 0.012) - ease(age, 0.036, 0.087);
}
// Cache the moving parts once per instance. The VSS trigger is part of a
// larger receiver mesh, so each clone drives its own relative shape key.
export function smallParts(rig) {
  const carrier = rig.getObjectByName("Carrier");
  const trigger = carrier && rig.getObjectByName("Trigger");
  const body = rig.getObjectByName("Body_5");
  const squeeze = body?.morphTargetDictionary?.Squeeze;
  return (age, cycle, feed) => {
    if (trigger) trigger.rotation.x = -0.19 * triggerPressure(age);
    if (squeeze !== undefined)
      body.morphTargetInfluences[squeeze] = triggerPressure(age);
    if (carrier) {
      const lift = Math.max(
        cycle,
        ease(feed, 0.281, 0.41) - ease(feed, shellClock.seat, 0.603),
      );
      carrier.rotation.x = -0.092 + 0.197 * lift;
    }
  };
}
// The thumb follows the rim of a single shell from the pocket to the port.
// World and view models share this path, as well as the actual seat time.
export function feedTravel(feed) {
  return 0.211 * ease(feed, 0.321, shellClock.seat);
}
function shellCentre(out, feed) {
  const lift = ease(feed, 0.277, 0.488);
  out.set(0, -0.048 + 0.08 * lift, 0.206 - feedTravel(feed));
  return 0.215 * (1 - lift);
}
export function feedRim(out, feed) {
  const angle = shellCentre(out, feed);
  out.y -= 0.0784 * Math.sin(angle);
  out.z += 0.0784 * Math.cos(angle);
  return angle;
}
export function seatShell(round, feed, carry = false) {
  round.visible = feed > 0.045 && feed < shellClock.seat;
  if (!round.visible && !carry) return;
  const a = shellCentre(round.position, feed);
  round.rotation.set(-Math.PI / 2 + a, 0, 0);
}
// Hold the receiver between shells. The initial roll and final recovery
// always occupy the same part of the first and last trip, respectively.
export function shellPoseTime(t, count) {
  t = shellPhase(t, count);
  if (count < 2) return t;
  const cycles = t * count;
  if (cycles < 0.57) return cycles * 0.5;
  if (cycles > count - 0.5) return 1 - (count - cycles) * 0.5;
  return 0.285 + (0.465 * (cycles - 0.57)) / (count - 1.07);
}
export function shellFeed(state, t, rounds) {
  const count = Math.max(1, rounds);
  state.shells = count;
  const u = clamp(shellPhase(t, count), 0, 1) * count;
  state.pass = Math.min(Math.floor(u), count - 1);
  state.feed = clamp(
    (u - state.pass - shellClock.start) / shellClock.span,
    0,
    1,
  );
  return state.feed;
}
// A late join or rewind must never dump the whole action into one frame.
export function reloadCues(kit, previous, t, shells, chamber, cue) {
  if (previous >= t) return;
  const { release, out, seat, close, end } = timing(kit);
  const pump = kit.art === "shotgun";
  const count = pump ? Math.max(1, shells) : 1;
  if (pump) {
    previous = shellPhase(previous, count);
    t = shellPhase(t, count);
  }
  // Give a slow frame one beat to deliver a contact, without replaying
  // stale rounds on join. The carrier runs at one pass per period.
  const grace = pump ? 0.065 / (shellClock.period * count) : 0.12;
  const sound = (when, name, strength = 1) => {
    if (previous < when && t >= when && t - when < grace) cue(name, strength);
  };
  sound(0.031 / count, "reloadRaise");
  if (pump) {
    for (let i = 0; i < count; i++) {
      sound((i + shellClock.start) / count, "shellRetrieve", 0.78);
      sound((i + shellContact) / count, "shellIn");
    }
  } else {
    sound(release, "magRelease");
    sound(out, "magOut");
    sound(0.438, "easeGrip", 0.86);
    sound(seat, "magIn");
    if (chamber) sound(close, "chamber", kit.sidearm ? 0.78 : 0.97);
  }
  sound(1 - (1 - end) / count, "reloadClose");
}
export function chargingReach(art, t) {
  // Give the thumb time to clear the scope mount and rotate back under
  // the fore-end after the bolt closes, before the next shot is available.
  if (art === "vss") return ease(t, 0.688, 0.777) - ease(t, 0.829, 0.967);
  if (art === "mp5a5")
    return (
      ease(t, 0.068, 0.126) -
      ease(t, 0.186, 0.235) +
      ease(t, 0.704, 0.769) -
      ease(t, 0.82, 0.914)
    );
  return ease(t, 0.684, 0.753) - ease(t, 0.792, 0.911);
}
export function inspectionTime(kit) {
  return kit.sidearm
    ? 2.54
    : kit.art === "shotgun"
      ? 3.11
      : kit.scoped
        ? 3.94
        : 3.27;
}
export function actionStroke(art, shot, t, empty) {
  if (art === "shotgun") return pumpStroke(shot);
  if (art === "mp5a5")
    return empty ? ease(t, 0.121, 0.192) - ease(t, 0.793, 0.822) : 0;
  const pistol = art === "onyx" || art === "kestrel";
  const cycling =
    ease(shot, 0.004, 0.027) - ease(shot, 0.034, pistol ? 0.095 : 0.08);
  if (!empty) return cycling;
  if (pistol)
    return Math.max(cycling, ease(shot, 0, 0.027) * (1 - ease(t, 0.78, 0.799)));
  if (art === "vss")
    return Math.max(cycling, ease(t, 0.77, 0.819) - ease(t, 0.837, 0.858));
  return Math.max(cycling, ease(t, 0.703, 0.77) - ease(t, 0.786, 0.823));
}

// Keep the first-person hand and the world prop on one contact clock.
export function inspectionPose(state, art, clock, quick, loaded, weight) {
  state.check = quick ? 0 : clock;
  state.tap =
    quick || art === "kestrel"
      ? (ease(clock, quick ? 0.19 : 0.316, quick ? 0.408 : 0.511) -
          ease(clock, 0.6, quick ? 0.837 : 0.743)) *
        weight
      : 0;
  state.focus = (ease(clock, 0, 0.16) - ease(clock, 0.861, 0.998)) * weight;
  // Give the palm room to accelerate into the base plate. On the 680 the
  // same pressure takes up a little play in the moving grip.
  state.windup = quick
    ? (ease(clock, 0.226, 0.439) - ease(clock, 0.462, 0.548)) * weight
    : 0;
  state.press = state.reach = 0;
  if (!quick && loaded) {
    if (art === "onyx") {
      state.reach =
        (ease(clock, 0.235, 0.427) - ease(clock, 0.625, 0.822)) * weight;
      state.press =
        (ease(clock, 0.444, 0.512) - ease(clock, 0.587, 0.607)) * weight;
    } else if (art === "mp5a5") {
      state.reach =
        (ease(clock, 0.501, 0.615) - ease(clock, 0.726, 0.856)) * weight;
      state.press =
        (ease(clock, 0.632, 0.685) - ease(clock, 0.695, 0.713)) * weight;
    }
  }
  state.collar =
    art === "vss" && !quick
      ? (ease(clock, 0.566, 0.661) - ease(clock, 0.706, 0.781)) * weight
      : 0;
  const f = state.check;
  state.dial =
    art === "vss"
      ? (ease(f, 0.433, 0.552) - ease(f, 0.785, 0.904)) * weight
      : 0;
  state.test =
    art === "shotgun"
      ? (ease(f, 0.37, 0.474) - ease(f, 0.596, 0.706)) * weight
      : 0;
}
// Never retrigger a cue if a multiplayer reconciliation moves time backwards.
export function performanceFor(kit, cue) {
  const pump = kit.art === "shotgun",
    sidearm = kit.sidearm,
    scoutGun = kit.scoped;
  const reload = sidearm
    ? handgun
    : pump
      ? breach
      : scoutGun
        ? scout
        : kit.art === "mp5a5"
          ? smg
          : assault;
  const heavy = kit.art === "onyx",
    compact = kit.art === "mp5a5";
  const inspection = heavy
    ? checkHeavy
    : sidearm
      ? checkPistol
      : pump
        ? checkBreach
        : scoutGun
          ? inspectScout
          : compact
            ? checkCompact
            : survey;
  const duration = inspectionTime(kit);
  const [shortTime, shortPose] = shortChecks[kit.art];
  const curve = new Float32Array(6);
  const pose = new Float32Array(6);
  const lowered = new Float32Array(6);
  const state = {
    curve,
    handOff: 0,
    check: 0,
    weight: 0,
    tap: 0,
    feed: 0,
    shells: 0,
    pass: 0,
    collar: 0,
    press: 0,
    reach: 0,
    focus: 0,
  };
  let quiet = 0,
    returning = 0,
    stoppedFeed = 0,
    handOff = 0,
    lastAmmo = 0,
    clock = 0,
    blend = 0,
    previous = -1,
    ads = false,
    quick = false,
    automatic = false,
    turn = 0,
    interrupted = false;
  function reset() {
    quiet = clock = blend = turn = returning = state.handOff = 0;
    previous = -1;
    quick = automatic = ads = interrupted = false;
  }
  function inspect(manual = true) {
    if (clock > 0) return;
    automatic = !manual;
    quick = automatic && turn % 2 === 1;
    quiet = 0;
    clock = 0.001;
    turn++;
    interrupted = false;
  }
  function update(
    dt,
    t,
    loading,
    ammo,
    reserve,
    zoom,
    shot,
    busy,
    inSight = false,
    inserting = Math.min(kit.mag - ammo, reserve),
  ) {
    if (dt > 0) {
      if (!ads && zoom > 0.36) {
        ads = true;
        cue("aimIn");
      } else if (ads && zoom < 0.15) {
        ads = false;
        cue("aimOut");
      }
    }
    const busyNow = loading || busy || zoom > 0.025 || shot < 0.68;
    if (busyNow || inSight) quiet = 0;
    else if (!clock && !blend) quiet += dt;
    if (quiet > 8.7 + ((turn * 5.77) % 9.1)) inspect(false);
    const previousCheck = clock;
    // Latch the interruption. A single-frame tap must not let the hand
    // spring back to the sight or move the muzzle off the next shot.
    if (clock && (busyNow || (automatic && inSight))) interrupted = true;
    if (clock && !interrupted) clock += dt / (quick ? shortTime : duration);
    blend =
      shot < 0.15
        ? 0
        : interrupted
          ? Math.max(0, blend - dt * (zoom > 0 ? 16 : 10))
          : clock
            ? 1
            : 0;
    if (clock >= 1 || !blend) clock = blend = 0;
    const weight = (state.weight = blend * blend * (3 - 2 * blend));
    if (!interrupted && dt > 0 && clock) {
      if (previousCheck < 0.064 && clock >= 0.064)
        cue("stow", quick ? 0.33 : 0.48);
      if (previousCheck < 0.244 && clock >= 0.244) cue("easeGrip", 0.57);
      if (!quick && heavy && ammo > 0) {
        if (previousCheck < 0.449 && clock >= 0.449) cue("slideCheck", 0.88);
        if (previousCheck < 0.605 && clock >= 0.605) cue("slideHome", 0.86);
      } else if (!quick && compact && ammo > 0) {
        if (previousCheck < 0.632 && clock >= 0.632) cue("slideCheck", 0.85);
        if (previousCheck < 0.709 && clock >= 0.709) cue("slideHome", 0.74);
      } else if (previousCheck < 0.548 && clock >= 0.548)
        cue(
          quick ? "checkGrip" : sidearm ? "magIn" : "ready",
          quick ? 0.79 : sidearm ? 0.38 : 0.58,
        );
      if (!quick && scoutGun && previousCheck < 0.651 && clock >= 0.651)
        cue("dial", 0.78);
      if (!quick && scoutGun && previousCheck < 0.733 && clock >= 0.733)
        cue("dial", 0.63);
      if (previousCheck < 0.85 && clock >= 0.85)
        cue("aimOut", quick ? 0.55 : 0.8);
    }
    inspectionPose(state, kit.art, clock, quick, ammo > 0, weight);
    // A signed animation phase is enough for other players to reproduce
    // the gesture. Negative phases are the short, automatic checks.
    const phase = interrupted ? 0 : Math.round(clock * 127);
    state.inspect = quick && phase ? -phase : phase;
    if (
      pump &&
      !loading &&
      previous >= 0 &&
      (1 - previous) * state.shells > 0.15
    ) {
      // Capture the exact interrupted pose. An unseated shell stays with
      // the retreating hand. A last-moment transfer leaves it in the gun.
      lowered.set(curve);
      returning = shellClock.recover;
      handOff = state.handOff;
      stoppedFeed = ammo > lastAmmo ? shellClock.seat : state.feed;
      if (ammo > lastAmmo) cue("shellIn");
    }
    if (loading) {
      returning = 0;
      lastAmmo = ammo;
      const keys =
        pump && inserting === 1
          ? topUp
          : scoutGun && ammo === 0
            ? dryScout
            : reload;
      sample(keys, pump ? shellPoseTime(t, inserting) : t, curve);
    } else curve.fill(0);
    if (clock) {
      sample(quick ? shortPose : inspection, clock, pose);
      for (let j = 0; j < curve.length; j++)
        curve[j] += (pose[j] - curve[j]) * weight;
    }
    if (!loading) {
      state.shells = state.pass = state.feed = 0;
      state.handOff = 0;
      if (returning) {
        returning = Math.max(0, returning - dt);
        const u = 1 - returning / shellClock.recover;
        const held = 1 - ease(u, 0, 1);
        for (let j = 0; j < curve.length; j++) curve[j] += lowered[j] * held;
        state.handOff = handOff * (1 - ease(u, 0.15, 1));
        const end = stoppedFeed < shellClock.seat ? 0 : 1;
        state.feed = stoppedFeed + (end - stoppedFeed) * ease(u, 0, 0.58);
        if (!returning) cue("reloadClose", 0.74);
      }
      previous = -1;
      return state;
    }
    if (dt > 0) reloadCues(kit, previous, t, inserting, ammo === 0, cue);
    if (pump) {
      const progress = shellPoseTime(t, inserting);
      state.handOff =
        ease(progress, 0.018, 0.18) - ease(progress, 0.786, 0.978);
      const f = shellFeed(state, t, inserting);
      const hit = Math.exp(-((f - shellClock.seat) ** 2) * 307);
      curve[0] += 0.012 * hit;
      curve[1] += 0.008 * hit;
      curve[5] -= 0.045 * hit;
    }
    previous = Math.max(previous, t);
    return state;
  }
  return { reset, inspect, update };
}

// Test the bore against nearby collision volumes, without traversing or
// raycasting the render scene. This affects the pose only.
const bore = new Ray(),
  volume = new Box3(),
  contact = new Vector3();
export function wallRaise(blocks, eye, yaw, pitch, kit) {
  const reach = kit.sidearm ? 0.67 : kit.art === "vss" ? 1.19 : 1.02;
  bore.origin.copy(eye);
  bore.origin.y -= 0.12;
  bore.direction.set(
    -Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch),
  );
  let distance = reach;
  for (const b of blocks) {
    if (
      Math.abs(b.x - eye.x) > b.w + distance ||
      Math.abs(b.z - eye.z) > b.d + distance
    )
      continue;
    volume.min.set(b.x - b.w, b.minY ?? 0, b.z - b.d);
    volume.max.set(b.x + b.w, b.h, b.z + b.d);
    if (bore.intersectBox(volume, contact))
      distance = Math.min(distance, bore.origin.distanceTo(contact));
  }
  return 1 - ease(distance, 0.33, reach);
}
