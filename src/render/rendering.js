import * as T from "three";
import {
  spatialGeometry,
  spatialInstances,
  sectorVisibility,
} from "./spatial.js";

// On a cold driver both the first texture upload and the first depth copy
// can wait seconds for previous commands. Let the browser paint in between.
const nextPoll = () => new Promise((resolve) => setTimeout(resolve, 16));
export async function finishCapture(renderer) {
  const gl = renderer.getContext();
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return;
  gl.flush();
  try {
    do {
      await nextPoll();
    } while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED);
  } finally {
    gl.deleteSync(fence);
  }
}

// Link all variants together. Compiling while drawing would have the
// driver block on one program at a time, including on the cube faces.
export async function prepareGraphics(renderer, passes, progress) {
  const gl = renderer.getContext(),
    previous = renderer.getRenderTarget();
  const textures = new Set();
  const queue = (t) => {
    if (
      t?.isTexture &&
      t.image &&
      !t.isRenderTargetTexture &&
      !t.isDepthTexture
    )
      textures.add(t);
  };
  try {
    for (const [scene, camera, output] of passes) {
      renderer.setRenderTarget(output);
      for (const m of renderer.compile(scene, camera)) {
        // Built-in maps are copied into uniforms late, on the first draw.
        for (const t of Object.values(m)) queue(t);
        for (const { value } of Object.values(
          renderer.properties.get(m).uniforms || {},
        ))
          queue(value);
      }
    }
  } finally {
    renderer.setRenderTarget(previous);
  }
  // At large program counts even asking for COMPLETION_STATUS_KHR can
  // block on command submission. Keep the loader painting through it.
  await finishCapture(renderer);
  const pending = new Set(renderer.info.programs),
    count = pending.size;
  while (pending.size) {
    if (gl.isContextLost())
      throw new Error("Graphics context lost during loading");
    for (const program of pending) {
      if (program.isReady && !program.isReady()) continue;
      pending.delete(program);
    }
    progress("Preparing materials", 68 + 15 * (1 - pending.size / count));
    if (pending.size) await nextPoll();
  }
  // Reading even one link log while other programs are queued can serialize
  // the entire batch on Metal. Defer reflection until all links are ready.
  await finishCapture(renderer);
  for (const program of renderer.info.programs) {
    program.getUniforms?.();
    program.getAttributes?.();
  }
  let start = performance.now(),
    done = 0;
  for (const tex of textures) {
    renderer.initTexture(tex);
    done++;
    if (performance.now() - start > 12) {
      progress("Loading textures", 83 + (9 * done) / textures.size);
      if (globalThis.scheduler?.yield) await scheduler.yield();
      else await new Promise((resolve) => setTimeout(resolve, 0));
      start = performance.now();
    }
  }
}

// Build the sun depth buffer from the static level at lobby capture time.
// Keep an immutable copy on the GPU. Before adding the next poses, restore
// only the rectangles touched by the previous poses, in a single draw.
export function cacheSun(renderer, sun, cast, pool) {
  const shadow = sun.shadow,
    map = shadow.map;
  if (!map?.depthTexture) return () => {};
  const { width, height } = map;
  const backup = new T.WebGLRenderTarget(width, height, {
    format: T.RedFormat,
    depthTexture: new T.DepthTexture(width, height, T.UnsignedIntType),
  });
  renderer.initRenderTarget(backup);
  renderer.copyTextureToTexture(map.depthTexture, backup.depthTexture);
  shadow.autoUpdate = false;
  const restore = new T.Scene();
  const region = new T.InstancedBufferAttribute(
    new Float32Array(pool.length * 2),
    2,
  ).setUsage(T.DynamicDrawUsage);
  const quad = new T.PlaneGeometry(2, 2);
  quad.setAttribute("centerUV", region);
  const patches = new T.InstancedMesh(
    quad,
    new T.ShaderMaterial({
      uniforms: {
        saved: { value: backup.depthTexture },
        radius: {
          value: new T.Vector2(
            3 / (shadow.camera.right - shadow.camera.left),
            3 / (shadow.camera.top - shadow.camera.bottom),
          ),
        },
      },
      depthFunc: T.AlwaysDepth,
      colorWrite: false,
      vertexShader: `attribute vec2 centerUV;
  uniform vec2 radius;
  void main(){gl_Position=vec4((centerUV+position.xy*radius)*2.-1.,0.,1.);}`,
      fragmentShader: `uniform highp sampler2D saved;
  void main(){gl_FragDepth=texelFetch(saved,ivec2(gl_FragCoord.xy),0).r;gl_FragColor=vec4(0.);}`,
    }),
    pool.length,
  );
  patches.layers.set(2);
  patches.frustumCulled = false;
  patches.count = 0;
  restore.add(patches);
  const depth = new T.MeshDepthMaterial({
    side: T.BackSide,
    colorWrite: false,
  });
  const center = new T.Vector3();
  // Restrict the depth pass to actual casters (exclude sparks and overlays).
  cast.traverse((o) => {
    if (o.castShadow) o.layers.enable(2);
  });
  shadow.camera.layers.set(2);
  return () => {
    renderer.setRenderTarget(map);
    if (patches.count) renderer.render(restore, shadow.camera);
    patches.count = 0;
    for (const f of pool)
      if (f.root.visible) {
        center.copy(f.root.position);
        center.y += 0.95;
        center.applyMatrix4(shadow.matrix);
        region.setXY(patches.count++, center.x, center.y);
      }
    region.needsUpdate = true;
    if (patches.count) {
      cast.overrideMaterial = depth;
      renderer.render(cast, shadow.camera);
      cast.overrideMaterial = null;
    }
    renderer.setRenderTarget(null);
  };
}

// Keep separate lists of visible geometry for the mirror and the eye.
// The original meshes stay available for raycasts and the static sun map.
export function createCulling(world, pool, yard, solids = []) {
  const multipart = [];
  const frustum = new T.Frustum(),
    matrix = new T.Matrix4(),
    sphere = new T.Sphere();
  const visibility = sectorVisibility(frustum, solids);
  world.updateMatrixWorld(true);
  world.traverse((o) => {
    if (!o.isInstancedMesh) {
      if (o.isMesh && (o.parent === yard || o.userData.stationDetail)) {
        const part = spatialGeometry(o);
        if (part) multipart.push(part);
      }
      return;
    }
    // Effects own their transforms and draw counts at runtime.
    if (!o.frustumCulled || o.count === 0 || o.morphTexture) return;
    o.computeBoundingSphere();
    multipart.push(spatialInstances(o));
  });
  const hidden = [];
  function begin(camera, pass = 0) {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(
      matrix.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    );
    for (const f of pool)
      if (f.root.visible) {
        sphere.center.copy(f.root.position);
        sphere.center.y += 0.92;
        sphere.radius = f.hp > 0 ? 1.5 : 2.6;
        if (!frustum.intersectsSphere(sphere)) {
          hidden.push(f.root);
          f.root.visible = false;
        }
      }
    visibility.prepare(camera);
    for (const part of multipart) part.select(visibility, pass);
  }
  function end() {
    for (const root of hidden) root.visible = true;
    hidden.length = 0;
    for (const part of multipart) part.restore();
  }
  return { begin, end };
}
