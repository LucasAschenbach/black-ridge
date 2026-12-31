import * as T from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { renderView } from "./spatial.js";
import { loadSky } from "./probe-atlas.js";

// The baked panorama shares the yard shadow bearing.
const azimuth = 2 * Math.PI * (1229 / 2048 - 0.5);

const bearing = 1.316,
  altitude = 0.405;
export const skyYaw = azimuth + bearing;
export const sunlight = new T.Vector3(
  Math.cos(bearing) * Math.cos(altitude),
  Math.sin(altitude),
  -Math.sin(bearing) * Math.cos(altitude),
);

// Project the edge of the storm onto the station along the same vector as
// the sun. The direct light falls away first on the southern tank farm.
const run = sunlight.x / sunlight.y,
  fall = sunlight.z / sunlight.y;
export const cloudLight = `
 float stormShadow(vec3 at){
   vec2 bed=at.xz-at.y*vec2(${run},${fall});
   float line=bed.y+.36*bed.x+1.64*sin(.4*bed.x+.17*bed.y);
   return smoothstep(6.7,11.8,line)*smoothstep(-21.,-1.,bed.x);
 }
`;
export function cloudCover(pos) {
  const x = pos.x - run * pos.y,
    z = pos.z - fall * pos.y;
  return (
    T.MathUtils.smoothstep(
      z + 0.36 * x + 1.64 * Math.sin(0.4 * x + 0.17 * z),
      6.7,
      11.8,
    ) * T.MathUtils.smoothstep(x, -21, -1)
  );
}

export async function evening(world, hands, renderer) {
  let sky = null;
  try {
    sky = await loadSky();
  } catch {
    // A client with a stale asset cache can still prefilter the panorama.
    // On devices without float render targets, retain the ambient lights.
    if (renderer.extensions.has("EXT_color_buffer_float")) {
      sky = await new HDRLoader().loadAsync("/ridge/port.hdr");
      sky.mapping = T.EquirectangularReflectionMapping;
      sky.needsUpdate = true;
    }
  }
  world.environment = hands.environment = sky;
  world.environmentRotation.y = skyYaw;
  // The cloud plate is bright in the upper hemisphere. Keep its
  // reflection in rough surfaces below the direct sun contribution.
  world.environmentIntensity = 0.31;
  hands.environmentIntensity = 0.62;
}

// A small mirrored view supplies local reflections, including moving actors.
// Render the world only, reusing the normal view's shadow maps.
export const mirrorScale = [0.95, 0.92];
export function puddles(world, renderer, road, uniforms) {
  const mirror = new T.PerspectiveCamera(),
    dir = new T.Vector3(),
    size = new T.Vector2();
  const target = new T.WebGLRenderTarget(2, 2, {
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
    type: renderer.extensions.has("EXT_color_buffer_float")
      ? T.HalfFloatType
      : T.UnsignedByteType,
  });
  const slab = world.getObjectByProperty("material", road);
  const transform = uniforms.reflectedVP.value;
  // The stored projection belongs to the stored reflection. Reproject it
  // between captures, refreshing immediately on quick turns, zooms or cuts.
  let stamp = -Infinity;
  const origin = new T.Vector3(),
    rotation = new T.Quaternion();
  return (view, enabled, cull, focused = false) => {
    uniforms.mirrorOn.value = enabled;
    if (!enabled) {
      stamp = -Infinity;
      return;
    }
    renderer.getDrawingBufferSize(size);
    const ratio = Math.min(0.48, 900 / size.x);
    const width = Math.ceil(size.x * ratio),
      height = Math.ceil(size.y * ratio);
    const now = uniforms.waterTime.value;
    // The projected mirror is stable between draws. A quiet distant view
    // can reuse three refreshes, but nearby puddles still need frequent
    // actor updates. Water ripples run in the road shader every frame.
    const distant = view.matrixWorld.elements[9] * 12 < view.position.y - 0.04;
    const travel = origin.distanceToSquared(view.position);
    const alignment = Math.abs(rotation.dot(view.quaternion));
    const steady = travel < 0.0009 && alignment > 0.99998;
    const interval = !distant ? 0.032 : focused || steady ? 0.064 : 0.048;
    if (
      now >= stamp &&
      now - stamp < interval &&
      width === target.width &&
      height === target.height &&
      Math.abs(view.fov - mirror.fov) < 1 &&
      travel < 0.04 &&
      alignment > 0.99985
    )
      return;
    stamp = now;
    origin.copy(view.position);
    rotation.copy(view.quaternion);
    target.setSize(width, height);
    mirror.copy(view, false);
    mirror.layers.enable(3);
    mirror.position.y *= -1;
    view.getWorldDirection(dir);
    // Only the portion of the reflected frustum below the real horizon
    // can land on the paving. Account for the player's roll and leave a
    // guard band for water distortion and the reprojection between frames.
    const basis = view.matrixWorld.elements,
      lens = mirror.projectionMatrix.elements;
    // Keep the edge of the reflection off the screen, including when
    // ADS removes the barrel distortion. Budget the extra rays inside
    // the existing texture. Use the padded projection for culling too.
    lens[0] *= mirrorScale[0];
    lens[5] *= mirrorScale[1];
    const horizon =
      ((Math.abs(basis[1]) / lens[0] - dir.y) * lens[5]) /
      Math.max(0.0001, basis[5]);
    const rows = Math.min(
      height,
      Math.max(1, Math.ceil(height * (0.5 * horizon + 0.563))),
    );
    if (rows <= 1) {
      uniforms.mirrorOn.value = false;
      stamp = -Infinity;
      return;
    }
    dir.y *= -1;
    mirror.up.set(0, 1, 0).applyQuaternion(view.quaternion);
    mirror.up.y *= -1;
    mirror.lookAt(dir.add(mirror.position));
    mirror.updateMatrixWorld();
    transform.multiplyMatrices(
      mirror.projectionMatrix,
      mirror.matrixWorldInverse,
    );
    // Restrict both culling and rasterisation. Keeping the original
    // projective transform for the shader gives identical texture coordinates
    // even as the lens tilts. No render-target allocation on camera motion.
    target.viewport.set(0, 0, width, rows);
    const fraction = rows / height;
    lens[5] /= fraction;
    lens[9] = (lens[9] + fraction - 1) / fraction;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    slab.visible = false;
    renderer.setRenderTarget(target);
    renderer.clear();
    try {
      renderView(renderer, world, mirror, cull, 1);
    } finally {
      renderer.setRenderTarget(null);
      slab.visible = true;
      renderer.shadowMap.autoUpdate = auto;
    }
    uniforms.reflectionMap.value = target.texture;
  };
}
