import * as T from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

// The peak radiance in this panorama is at texel (1229,460). Reproject
// latitude so that the disc clears the crane, leaving the horizon level.
const azimuth = 2 * Math.PI * (1229 / 2048 - 0.5);
const elevation = Math.PI * (0.5 - 460 / 1024);
const bearing = 1.156,
  altitude = 0.405;
export const skyYaw = azimuth + bearing;
export const sunlight = new T.Vector3(
  Math.cos(bearing) * Math.cos(altitude),
  Math.sin(altitude),
  -Math.sin(bearing) * Math.cos(altitude),
);

export async function evening(world, hands) {
  const hdr = await new HDRLoader()
    .setDataType(T.FloatType)
    .loadAsync("/ridge/evening.hdr");
  const { width, height, data } = hdr.image;
  const middle = height / 2,
    row = width * 4;
  const output = new Uint16Array(data.length);
  for (let y = 0; y < height; y++) {
    const lat = ((middle - y) * Math.PI) / height;
    const source =
      lat < 0
        ? lat
        : lat < altitude
          ? (lat * elevation) / altitude
          : elevation +
            ((lat - altitude) * (Math.PI / 2 - elevation)) /
              (Math.PI / 2 - altitude);
    const sy = T.MathUtils.clamp(
      middle - (height * source) / Math.PI,
      0,
      height - 1,
    );
    const a = Math.floor(sy),
      b = Math.min(a + 1, height - 1),
      f = sy - a;
    for (let i = 0; i < row; i++) {
      const value = data[a * row + i] * (1 - f) + data[b * row + i] * f;
      output[y * row + i] = T.DataUtils.toHalfFloat(
        i % 4 === 3 ? 1 : Math.min(24, value),
      );
    }
  }
  hdr.type = T.HalfFloatType;
  hdr.image.data = output;
  hdr.mapping = T.EquirectangularReflectionMapping;
  hdr.needsUpdate = true;
  world.background = world.environment = hands.environment = hdr;
  world.backgroundRotation.y = world.environmentRotation.y = skyYaw;
  world.backgroundIntensity = 0.67;
  world.environmentIntensity = 0.49;
  hands.environmentIntensity = 0.62;
}

// A small mirrored view supplies local reflections, including moving actors.
// Render the world only, reusing the normal view's shadow maps.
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
  return (view, enabled, cull) => {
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
    if (
      now >= stamp &&
      now - stamp < 0.032 &&
      width === target.width &&
      height === target.height &&
      Math.abs(view.fov - mirror.fov) < 1 &&
      origin.distanceToSquared(view.position) < 0.04 &&
      Math.abs(rotation.dot(view.quaternion)) > 0.99985
    )
      return;
    stamp = now;
    origin.copy(view.position);
    rotation.copy(view.quaternion);
    target.setSize(width, height);
    mirror.copy(view, false);
    mirror.position.y *= -1;
    view.getWorldDirection(dir);
    dir.y *= -1;
    mirror.up.set(0, 1, 0).applyQuaternion(view.quaternion);
    mirror.up.y *= -1;
    mirror.lookAt(dir.add(mirror.position));
    mirror.updateMatrixWorld();
    transform.multiplyMatrices(
      mirror.projectionMatrix,
      mirror.matrixWorldInverse,
    );
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    slab.visible = false;
    renderer.setRenderTarget(target);
    renderer.clear();
    cull.begin(mirror);
    renderer.render(world, mirror);
    cull.end();
    renderer.setRenderTarget(null);
    slab.visible = true;
    renderer.shadowMap.autoUpdate = auto;
    uniforms.reflectionMap.value = target.texture;
  };
}
