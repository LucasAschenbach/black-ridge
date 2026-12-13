import * as T from "three";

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
        radius: { value: 3 / (shadow.camera.right - shadow.camera.left) },
      },
      depthFunc: T.AlwaysDepth,
      colorWrite: false,
      vertexShader: `attribute vec2 centerUV;
  uniform float radius;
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

// Static props are batched by material across the entire map. Compact the
// visible instances in-place per pass. Restore full CPU data before raycasts.
export function createCulling(world, pool) {
  const batches = [],
    frustum = new T.Frustum(),
    matrix = new T.Matrix4(),
    sphere = new T.Sphere();
  world.updateMatrixWorld(true);
  world.traverse((o) => {
    if (!o.isInstancedMesh || o.count < 2 || o.instanceColor || o.morphTexture)
      return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    o.computeBoundingSphere();
    const full = o.instanceMatrix.array.slice(),
      bounds = [];
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, matrix);
      bounds.push(
        o.geometry.boundingSphere
          .clone()
          .applyMatrix4(matrix)
          .applyMatrix4(o.matrixWorld),
      );
    }
    o.instanceMatrix.setUsage(T.DynamicDrawUsage);
    batches.push({ o, full, bounds, visible: o.visible });
  });
  const hidden = [];
  function begin(camera) {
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
    for (const batch of batches) {
      const { o, full, bounds } = batch;
      batch.visible = o.visible;
      if (!o.visible) continue;
      let count = 0;
      for (let i = 0; i < bounds.length; i++)
        if (frustum.intersectsSphere(bounds[i])) {
          if (i !== count)
            o.instanceMatrix.array.copyWithin(count * 16, i * 16, i * 16 + 16);
          count++;
        }
      o.count = count;
      o.visible = count > 0;
      if (count) o.instanceMatrix.needsUpdate = true;
    }
  }
  function end() {
    for (const root of hidden) root.visible = true;
    hidden.length = 0;
    for (const { o, full, bounds, visible } of batches) {
      if (o.count !== bounds.length) o.instanceMatrix.array.set(full);
      o.count = bounds.length;
      o.visible = visible;
    }
  }
  return { begin, end };
}
