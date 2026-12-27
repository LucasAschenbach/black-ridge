// A controlled geometry experiment for tools/engine-profile.mjs. Take the
// *surviving* draw list after CPU visibility and LOD selection. Compare the
// same resident meshlets in one WebGPU draw, with and without a conservative
// hierarchy of maximum depth. This gives occlusion ideal information (depth
// from this exact fixed camera). It is deliberately an optimistic estimate.
import * as T from "three";
import { MeshoptClusterizer as clusterizer } from "three/addons/libs/meshopt_clusterizer.module.js";

function snapshot() {
  const draws = [];
  let count = 0,
    matrix;
  function push(eye, g, m, o, group) {
    if (
      !o.isMesh ||
      o.isSkinnedMesh ||
      !m.isMeshStandardMaterial ||
      m.transparent ||
      m.alphaTest ||
      !m.depthWrite ||
      !m.depthTest ||
      o.morphTargetInfluences
    )
      return;
    matrix ??= new T.Matrix4().multiplyMatrices(
      eye.projectionMatrix,
      eye.matrixWorldInverse,
    );
    const start = Math.max(g.drawRange.start, group?.start ?? 0);
    const end = Math.min(
      (g.index ?? g.attributes.position).count,
      g.drawRange.start + g.drawRange.count,
      group ? group.start + group.count : Infinity,
    );
    if (end <= start) return;
    for (let i = 0; i < (o.isInstancedMesh ? o.count : 1); i++) {
      const transform = new T.Matrix4();
      if (o.isInstancedMesh) o.getMatrixAt(i, transform);
      transform.premultiply(o.matrixWorld);
      draws.push({ g, start, end, transform });
      count += end - start;
    }
  }

  function build(dense) {
    if (!count) throw Error("No opaque station geometry in this capture");
    // Flatten only referenced vertices of each draw. The stress case
    // subdivides every face into four coplanar faces. It increases geometry
    // pressure without increasing screen area, materials or texture fetches.
    const positions = new Float32Array(count * 3 * (dense ? 2 : 1));
    const indices = new Uint32Array(count * (dense ? 4 : 1));
    let vertices = 0,
      t = 0;
    const point = new T.Vector3(),
      face = [0, 0, 0];
    const midpoint = (a, b) => {
      const v = vertices++;
      for (let j = 0; j < 3; j++)
        positions[3 * v + j] =
          0.5 * (positions[3 * a + j] + positions[3 * b + j]);
      return v;
    };
    for (const { g, start, end, transform } of draws) {
      const ids = new Uint32Array(g.attributes.position.count);
      for (let i = start; i < end; i += 3) {
        for (let j = 0; j < 3; j++) {
          const src = g.index ? g.index.getX(i + j) : i + j;
          if (!ids[src]) {
            point
              .fromBufferAttribute(g.attributes.position, src)
              .applyMatrix4(transform);
            point.toArray(positions, 3 * vertices);
            ids[src] = ++vertices;
          }
          face[j] = ids[src] - 1;
        }
        if (!dense) {
          indices.set(face, t);
          t += 3;
          continue;
        }
        const [a, b, c] = face;
        const ab = midpoint(a, b),
          bc = midpoint(b, c),
          ca = midpoint(c, a);
        indices.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], t);
        t += 12;
      }
    }
    const pos = positions.subarray(0, 3 * vertices);
    const meshlets = clusterizer.buildMeshletsSpatial(
      indices,
      pos,
      3,
      192,
      32,
      128,
      0.15,
    );
    const bounds = new Float32Array(meshlets.meshletCount * 8);
    const offsets = new Uint32Array(bounds.buffer);
    const box = new T.Box3();
    t = 0;
    for (let i = 0; i < meshlets.meshletCount; i++) {
      const { vertices, triangles } = clusterizer.extractMeshlet(meshlets, i);
      box.makeEmpty();
      for (const v of vertices) box.expandByPoint(point.fromArray(pos, 3 * v));
      box.min.toArray(bounds, i * 8);
      box.max.toArray(bounds, i * 8 + 4);
      offsets[i * 8 + 3] = t;
      offsets[i * 8 + 7] = triangles.length;
      for (const v of triangles) indices[t++] = vertices[v];
    }
    if (t !== indices.length) throw Error("Cluster index length mismatch");
    return {
      pos,
      bounds,
      indices,
      projection: Float32Array.from(matrix.elements),
    };
  }
  return { push, build };
}

const project = `
@group(0) @binding(0) var<uniform> transform:mat4x4f;
fn project(p:vec3f)->vec4f {
  let h=transform*vec4f(p,1.);
  return vec4f(h.xy,(h.z+h.w)*.5,h.w);
}`;
const draw =
  project +
  `
struct Vertex { @builtin(position) clip:vec4f, @location(0) p:vec3f };
@vertex fn vertex(@location(0) p:vec3f) -> Vertex {return Vertex(project(p),p);}
@fragment fn shade(v:Vertex)->@location(0) vec4f{
  let n=normalize(cross(dpdx(v.p),dpdy(v.p)));
  return vec4f(.5+.48*n,1.);
}`;

// Hardware depth ranges from 0 to 1. Propagate the farthest value, so a
// single uncovered pixel in a coarse tile keeps overlapping geometry.
function reduce(first) {
  const read = (x, y) =>
    "textureLoad(src,k+vec2i(" + x + "," + y + "),0)" + (first ? "" : ".x");
  return `
    @group(0) @binding(0) var src:${first ? "texture_depth_2d" : "texture_2d<f32>"};
    @group(0) @binding(1) var dst:texture_storage_2d<r32float, write>;
    @compute @workgroup_size(8,8)
    fn main(@builtin(global_invocation_id) id:vec3u){
      if(any(id.xy>=textureDimensions(dst))){return;}
      let k=vec2i(id.xy*2u);
      let nearest=max(max(${read(0, 0)},${read(1, 0)}),max(${read(0, 1)},${read(1, 1)}));
      textureStore(dst,vec2i(id.xy),vec4f(nearest));
    }`;
}

const filter =
  project +
  `
struct Cluster {lo:vec3f, first:u32, hi:vec3f, count:u32};
@group(0) @binding(1) var pyramid:texture_2d<f32>;
@group(0) @binding(2) var<storage,read> clusters:array<Cluster>;
@group(0) @binding(3) var<storage,read> indices:array<u32>;
@group(0) @binding(4) var<storage,read_write> compact:array<u32>;
@group(0) @binding(5) var<storage,read_write> counters:array<atomic<u32>>;
fn visible(b:Cluster)->bool {
  var lo=vec3f(1e20);
  var hi=vec3f(-1e20);
  for(var i=0u;i<8u;i++){
    let p=select(b.lo,b.hi,(vec3u(i)&vec3u(1,2,4))!=vec3u(0));
    let h=project(p);
    if(h.w<=0.){return true;}
    let v=h.xyz/h.w;
    lo=min(lo,v); hi=max(hi,v);
  }
  if(any(lo>vec3f(1.))||any(hi<vec3f(-1.,-1.,0.))){return false;}
  if(lo.z<=0.){return true;}
  let size=vec2f(textureDimensions(pyramid));
  let a=clamp(vec2f(lo.x,-hi.y)*.5+.5,vec2f(0.),vec2f(1.));
  let z=clamp(vec2f(hi.x,-lo.y)*.5+.5,vec2f(0.),vec2f(1.));
  let span=(z-a)*size;
  let mip=i32(ceil(log2(max(1.,max(span.x,span.y)))));
  let dims=vec2i(textureDimensions(pyramid,mip));
  let tl=min(vec2i(a*vec2f(dims)),dims-1);
  let br=min(vec2i(z*vec2f(dims)),dims-1);
  let d=max(max(textureLoad(pyramid,tl,mip).x,textureLoad(pyramid,br,mip).x),
            max(textureLoad(pyramid,vec2i(tl.x,br.y),mip).x,textureLoad(pyramid,vec2i(br.x,tl.y),mip).x));
  return lo.z <= d+.000002;
}
var<workgroup> address:u32;
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) g:vec3u, @builtin(local_invocation_index) tid:u32) {
  let mesh=clusters[g.x];
  if(tid==0u){
    address=0xffffffffu;
    if(visible(mesh)){address=atomicAdd(&counters[0],mesh.count);}
  }
  workgroupBarrier();
  if(address==0xffffffffu){return;}
  for(var j=tid;j<mesh.count;j+=64u){
    compact[address+j]=indices[mesh.first+j];
  }
}`;

// The timing path has no GPU readback between draws and uses the same
// shader and layout in all variants. Read depth back separately to check
// visibility, including any cracks at cluster boundaries.
export async function clusterStudy() {
  const adapter = await navigator.gpu?.requestAdapter({
    powerPreference: "high-performance",
  });
  if (!adapter) throw Error("No WebGPU adapter on this device");
  const dev = await adapter.requestDevice();
  const shader = (code) => dev.createShaderModule({ code });
  const compute = (code) =>
    dev.createComputePipelineAsync({
      layout: "auto",
      compute: { module: shader(code), entryPoint: "main" },
    });
  const module = shader(draw);
  const raster = await dev.createRenderPipelineAsync({
    layout: "auto",
    vertex: {
      module,
      entryPoint: "vertex",
      buffers: [
        {
          arrayStride: 12,
          attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }],
        },
      ],
    },
    fragment: {
      module,
      entryPoint: "shade",
      targets: [{ format: "rgba8unorm" }],
    },
    depthStencil: {
      depthWriteEnabled: true,
      depthCompare: "less",
      format: "depth32float",
    },
  });
  const visibility = await compute(filter),
    first = await compute(reduce(true)),
    down = await compute(reduce(false));
  const group = (pipeline, ...args) =>
    dev.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: args.map((resource, binding) => ({
        binding,
        resource:
          resource instanceof GPUBuffer ? { buffer: resource } : resource,
      })),
    });

  async function replay({ pos, bounds, indices, projection }, n) {
    const U = GPUBufferUsage,
      TEX = GPUTextureUsage;
    const allocations = [];
    const keep = (resource) => {
      allocations.push(resource);
      return resource;
    };
    function buffer(data, usage) {
      const size = data.byteLength ?? data;
      if (usage & U.STORAGE && size > dev.limits.maxStorageBufferBindingSize)
        throw Error("Scene exceeds storage binding limit");
      const b = keep(dev.createBuffer({ size, usage: usage | U.COPY_DST }));
      if (data.byteLength) dev.queue.writeBuffer(b, 0, data);
      return b;
    }
    const width = 2048,
      height = 1024,
      levels = Math.log2(width);
    const texture = (format) =>
      keep(
        dev.createTexture({
          size: [width, height],
          format,
          usage: TEX.RENDER_ATTACHMENT | TEX.COPY_SRC | TEX.TEXTURE_BINDING,
        }),
      );
    const depth = texture("depth32float"),
      depth2 = texture("depth32float"),
      color = texture("rgba8unorm");
    const pyramid = keep(
      dev.createTexture({
        size: [width / 2, height / 2],
        mipLevelCount: levels,
        format: "r32float",
        usage: TEX.STORAGE_BINDING | TEX.TEXTURE_BINDING,
      }),
    );
    const coord = buffer(pos, U.VERTEX),
      ref = buffer(indices, U.STORAGE | U.INDEX);
    const vp = buffer(projection, U.UNIFORM);
    const trimmed = buffer(indices.byteLength, U.STORAGE | U.INDEX);
    const cmd = buffer(
      new Uint32Array([0, 1, 0, 0, 0]),
      U.INDIRECT | U.STORAGE | U.COPY_SRC,
    );
    const g = group(raster, vp);
    const chunks = bounds.length / 8;
    if (chunks > dev.limits.maxComputeWorkgroupsPerDimension)
      throw Error("Scene exceeds single dispatch limit");
    const cull = group(
      visibility,
      vp,
      pyramid.createView(),
      buffer(bounds, U.STORAGE),
      ref,
      trimmed,
      cmd,
    );
    const chain = [];
    let src = depth.createView();
    for (let i = 0; i < levels; i++) {
      const target = pyramid.createView({ baseMipLevel: i, mipLevelCount: 1 });
      const pipeline = i === 0 ? first : down;
      chain.push([
        pipeline,
        group(pipeline, src, target),
        Math.ceil(width / (16 << i)),
        Math.ceil(height / (16 << i)),
      ]);
      src = target;
    }
    const pass = (d) => ({
      colorAttachments: [
        {
          view: color.createView(),
          clearValue: [0.02, 0.02, 0.02, 1],
          loadOp: "clear",
          storeOp: "store",
        },
      ],
      depthStencilAttachment: {
        view: d.createView(),
        depthClearValue: 1,
        depthLoadOp: "clear",
        depthStoreOp: "store",
      },
    });
    const direct = pass(depth),
      stream = pass(depth2);
    function encode(encoder, mode) {
      if (mode === "culled") {
        encoder.clearBuffer(cmd, 0, 4);
        const cs = encoder.beginComputePass();
        for (const [pipeline, bind, x, y] of chain) {
          cs.setPipeline(pipeline);
          cs.setBindGroup(0, bind);
          cs.dispatchWorkgroups(x, y);
        }
        cs.setPipeline(visibility);
        cs.setBindGroup(0, cull);
        cs.dispatchWorkgroups(chunks);
        cs.end();
      }
      const all = mode === "all";
      const r = encoder.beginRenderPass(all ? direct : stream);
      r.setPipeline(raster);
      r.setBindGroup(0, g);
      r.setVertexBuffer(0, coord);
      r.setIndexBuffer(all ? ref : trimmed, "uint32");
      if (all) r.drawIndexed(indices.length);
      else r.drawIndexedIndirect(cmd, 0);
      r.end();
    }
    async function batch(mode, frames) {
      const start = performance.now();
      const encoder = dev.createCommandEncoder();
      for (let i = 0; i < frames; i++) encode(encoder, mode);
      dev.queue.submit([encoder.finish()]);
      await dev.queue.onSubmittedWorkDone();
      return (performance.now() - start) / frames;
    }
    try {
      const data = { all: [], culled: [], survivors: [] };
      const order = Object.keys(data);
      for (const mode of order) await batch(mode, 3);
      const test = dev.createCommandEncoder();
      const size = width * height * 4;
      const read = keep(
        dev.createBuffer({
          size: size * 3 + 4,
          usage: U.COPY_DST | U.MAP_READ,
        }),
      );
      for (const [i, t] of [depth, depth2, color].entries()) {
        test.copyTextureToBuffer(
          { texture: t },
          { buffer: read, offset: i * size, bytesPerRow: width * 4 },
          [width, height],
        );
      }
      test.copyBufferToBuffer(cmd, 0, read, 3 * size, 4);
      dev.queue.submit([test.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const mapping = read.getMappedRange(),
        words = new Uint32Array(mapping);
      const visible = words.at(-1) / 3;
      let mismatches = 0;
      for (let i = 0; i < width * height; i++)
        if (words[i] !== words[i + width * height]) mismatches++;
      if (mismatches || !visible)
        throw Error(
          "Invalid compacted draw: " +
            mismatches +
            " depth mismatches, " +
            visible +
            " triangles",
        );
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const pixels = new Uint8ClampedArray(mapping.slice(2 * size, 3 * size));
      canvas
        .getContext("2d")
        .putImageData(new ImageData(pixels, width, height), 0, 0);
      read.unmap();
      const geometry = canvas.toDataURL("image/png").split(",")[1];
      for (let i = 0; i < 5; i++) {
        for (const mode of order) data[mode].push(await batch(mode, n));
        order.reverse();
      }
      const times = Object.fromEntries(
        Object.entries(data).map(([k, v]) => [
          k,
          +v.sort((a, b) => a - b)[2].toFixed(3),
        ]),
      );
      return {
        geometry,
        clusters: {
          size: [width, height],
          chunks,
          triangles: indices.length / 3,
          visible,
          mismatches,
          ms: times,
        },
      };
    } finally {
      for (const item of allocations) item.destroy();
    }
  }
  return {
    adapter: adapter.info.vendor + " " + adapter.info.architecture,
    capture() {
      const scene = snapshot();
      return {
        push: scene.push,
        async compare(dense, n) {
          const start = performance.now();
          await clusterizer.ready;
          const built = scene.build(dense);
          const bake = Math.round(performance.now() - start);
          const result = await replay(built, n);
          result.clusters.buildMs = bake;
          return result;
        },
      };
    },
  };
}
