// Imported by the local workshop only. Use the actual, temporary geometry
// chosen by renderView, including instancing, skinned actors and the lens.
import * as T from "three";
import { renderView } from "./spatial.js";
import { basinProjection, pinePlacement } from "../world/nature/ridgeline.js";

const levels = ["#4df0bb", "#6e91b5", "#51caff", "#ffba55", "#ef637d"];
const scale = ["#0b1120", "#415ac7", "#20cacf", "#ffe072", "#ef5259"];
const gradient = (labels) => labels.map((label, i) => [scale[i], label]);
export const rangeViews = [
  { id: "lit", name: "Lit" },
  {
    id: "triangles",
    name: "Triangles",
    mesh: 0,
    hint: "One colour per triangle · Edges fade below a pixel",
  },
  {
    id: "lod",
    name: "Mesh detail",
    mesh: 1,
    key: ["Close", "Base", "LOD 1", "LOD 2", "LOD 3"].map((label, i) => [
      levels[i],
      label,
    ]),
  },
  {
    id: "normals",
    name: "Face normals",
    mesh: 2,
    hint: "View space · RGB = right, up, toward eye",
  },
  {
    id: "overdraw",
    name: "Overdraw",
    mesh: 3,
    hint: "Opaque layers · Depth test off",
    key: [1, 3, 6, 12, 24].map((n) => [
      "rgb(" + [34, 14, 5].map((c) => Math.min(255, c * n)).join(",") + ")",
      n + "×",
    ]),
  },
  {
    id: "depth",
    name: "Depth",
    mesh: 4,
    key: gradient(["0 m", "2 m", "8 m", "24 m", "64 m+"]),
  },
  {
    id: "focus",
    name: "Blur radius",
    pixel: 0,
    hint: "Aim to see the aperture radius in output pixels",
    key: gradient(["0", "1", "3", "6", "10+ px"]),
  },
  {
    id: "ao",
    name: "Contact shadows",
    pixel: 1,
    hint: "Screen-space occlusion · White is unshaded",
  },
  {
    id: "air",
    name: "Atmosphere",
    pixel: 2,
    key: [
      ["#5acce8", "Volumetric light"],
      ["#ffb355", "Sun glare"],
    ],
  },
];

// Author the scales in display RGB so the ticks match the HTML legend.
const rgb = (hex) =>
  "vec3(" +
  new T.Color(hex)
    .convertLinearToSRGB()
    .toArray()
    .map((x) => x.toFixed(5))
    .join(",") +
  ")";
const palette = `
  vec3 heat(float v,vec4 stops){
    vec4 t=clamp((v-vec4(0.,stops.xyz))/(stops-vec4(0.,stops.xyz)),0.,1.);
    vec3 c=mix(${rgb(scale[0])},${rgb(scale[1])},t.x);
    c=mix(c,${rgb(scale[2])},t.y);
    c=mix(c,${rgb(scale[3])},t.z);
    return mix(c,${rgb(scale[4])},t.w);
  }`;

// WebGL2 has no fragment primitive ID. Hash each vertex index to a point
// in a second 3D space. All interpolated samples on one triangle lie in
// the same plane, whose normal identifies the face, even with shared
// vertices. No mesh expansion, readback or additional edge draw.
const vertex = `
  #include <common>
  #include <morphtarget_pars_vertex>
  #include <skinning_pars_vertex>
  uniform uint seed;
  uniform bool skip;
  uniform int basin;
  attribute vec4 root;
  uniform mat3 cutoutUV;
  varying vec2 vUV;
  varying vec3 key,second,pairs,eyePosition;
  ${basinProjection}
  ${pinePlacement}
  vec3 hash(uint i){
    uvec3 h=i*uvec3(1664525u,22695477u,1103515245u)+uvec3(1013904223u,1u,12345u);
    h=(h^(h>>16u))*2246822519u;
    h=(h^(h>>13u))*3266489917u;
    return vec3(h^(h>>16u))*(2./4294967296.)-1.;
  }
  void main(){
    if(skip){gl_Position=vec4(2.,2.,2.,1.);return;}
    #include <morphinstance_vertex>
    #include <skinbase_vertex>
    #include <begin_vertex>
    #include <morphtarget_vertex>
    #include <skinning_vertex>
    #include <project_vertex>
    eyePosition=mvPosition.xyz;
    vUV=(cutoutUV*vec3(uv,1.)).xy;
    if(basin>0){
      vec3 axis;
      vec3 site=position;
      if(basin==2)site=pineVertex(root,vUV,axis);
      eyePosition=mat3(viewMatrix)*(site-cameraPosition);
      gl_Position=projectBasin(eyePosition);
    }
    key=hash(uint(gl_VertexID)+seed+uint(gl_InstanceID)*104729u);
    second=key*key;
    pairs=key*key.yzx;
  }`;

const fragment = `
  #include <common>
  varying vec2 vUV;
  varying vec3 key,second,pairs,eyePosition;
  uniform sampler2D cutout;
  uniform float threshold;
  uniform int displayMode;
  uniform vec3 band;
  ${palette}
  vec3 triangles(){
    vec3 dx=dFdx(key),dy=dFdy(key);
    vec3 n=cross(dx,dy);
    n*=inversesqrt(max(dot(n,n),1.e-30));
    vec3 face=.07+.9*abs(n);
    // The sum of the three covariance minors is proportional to the
    // product of barycentric weights. It vanishes on all three edges.
    vec3 variance=second-key*key;
    vec3 cov=pairs-key*key.yzx;
    float area=dot(variance,variance.yzx)-dot(cov,cov);
    float edge=abs(area)/max(fwidth(area),1.e-9);
    float fine=smoothstep(.04,.38,max(length(dx),length(dy)));
    return face*(1.-.72*(1.-fine)*(1.-smoothstep(.0,.88,edge)));
  }
  void main(){
    if(threshold>0. && texture2D(cutout,vUV).a<threshold)discard;
    vec3 c;
    if(displayMode==0)c=triangles();
    else if(displayMode==1 || displayMode==2){
      vec3 n=normalize(cross(dFdx(eyePosition),dFdy(eyePosition)));
      if(displayMode==1)c=band*(.68+.32*max(0.,dot(n,vec3(-.32,.68,.66))));
      else c=.5+.5*(gl_FrontFacing?n:-n);
    }else if(displayMode==3)c=vec3(34.,14.,5.)/255.;
    else c=heat(-eyePosition.z,vec4(2.,8.,24.,64.));
    // Both eyes use display units so overdraw accumulates identically.
    gl_FragColor=vec4(c,1.);
  }`;

function geometryMaterial() {
  const values = {
    seed: { value: 0 },
    skip: { value: false },
    band: { value: null },
    displayMode: { value: 0 },
    cutout: { value: null },
    cutoutUV: { value: new T.Matrix3() },
    threshold: { value: 0 },
    basin: { value: 0 },
  };
  const bands = levels.map((color) => new T.Color(color).convertLinearToSRGB());
  const material = new T.ShaderMaterial({
    uniforms: values,
    vertexShader: vertex,
    fragmentShader: fragment,
    forceSinglePass: true,
  });
  material.defaultAttributeValues.root = [0, 0, 0, 0];
  material.onBeforeRender = (
    renderer,
    scene,
    camera,
    geometry,
    object,
    group,
  ) => {
    const source = Array.isArray(object.material)
      ? object.material[group.materialIndex]
      : object.material;
    const crown = source.uniforms?.crown?.value;
    values.basin.value = crown ? 2 : source.uniforms?.rock ? 1 : 0;
    values.skip.value =
      !object.isMesh || !source.depthWrite || !source.colorWrite;
    values.seed.value = Math.imul(geometry.id, 16777619) >>> 0;
    values.band.value = bands[1 + (geometry.userData.detailLevel ?? 0)];
    values.threshold.value = crown ? 0.24 : source.map ? source.alphaTest : 0;
    values.cutout.value = crown || (values.threshold.value ? source.map : null);
    if (values.cutout.value)
      values.cutoutUV.value.copy(values.cutout.value.matrix);
    material.side = source.side;
    material.uniformsNeedUpdate = true;
  };
  return material;
}

function drawMeshes(
  material,
  view,
  report,
  renderer,
  world,
  camera,
  hands,
  optic,
  scope,
  high,
  cull,
  half,
) {
  const count = view.id === "overdraw";
  material.uniforms.displayMode.value = view.mesh;
  material.transparent = count;
  material.blending = count ? T.AdditiveBlending : T.NoBlending;
  material.depthTest = material.depthWrite = !count;
  const { background, overrideMaterial } = world;
  const previousHands = hands?.overrideMaterial;
  const { autoUpdate, needsUpdate } = renderer.shadowMap;
  const clear = renderer.getClearColor(new T.Color());
  const alpha = renderer.getClearAlpha();
  const height = camera.userData.detailHeight;
  // F3 accumulates across passes. Otherwise Three resets at each render.
  const { info } = renderer;
  let base = info.autoReset ? 0 : info.render.triangles;
  function submitted() {
    const n = info.render.triangles - base;
    if (!info.autoReset) base = info.render.triangles;
    return n;
  }
  try {
    world.overrideMaterial = material;
    world.background = null;
    renderer.setClearColor(0, 1);
    renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(null);
    renderer.clear();
    let lens = 0;
    if (hands && scope?.bell.w) {
      scope.capture(renderer, null, world, high, cull);
      lens = submitted();
    }
    if (half)
      camera.userData.detailHeight = Math.ceil(renderer.domElement.height / 2);
    renderView(renderer, world, camera, cull);
    const wide = submitted();
    if (hands) {
      hands.overrideMaterial = material;
      renderer.clearDepth();
      renderer.render(hands, optic);
    }
    report(wide, lens, hands ? submitted() : 0, half);
  } finally {
    if (half) camera.userData.detailHeight = height;
    renderer.shadowMap.autoUpdate = autoUpdate;
    renderer.shadowMap.needsUpdate = needsUpdate;
    renderer.setClearColor(clear, alpha);
    world.overrideMaterial = overrideMaterial;
    world.background = background;
    if (hands) hands.overrideMaterial = previousHands;
  }
}

// Compile a separate diagnostic variant of the real finishing pass. It
// shares every live uniform, including the two cameras and focus meter.
// The compiler can discard the unused grading and colour sampling.
function pixelView(quad, source) {
  const mode = { value: 0 };
  const material = new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    defines: { RANGE_VIEW: 1 },
    uniforms: { ...source.uniforms, viewMode: mode },
    vertexShader: source.vertexShader,
    fragmentShader:
      `
      uniform int viewMode;
      ${palette}
      vec3 inspectPixel(float radius,vec3 light){
        if(viewMode==0)return heat(radius,vec4(1.,3.,6.,10.));
        if(viewMode==1)return vec3(light.y);
        return (1.-exp2(-light.x*32.))*${rgb("#5acce8")}
          +(1.-exp2(-light.z*32.))*${rgb("#ffb355")};
      }
    ` + source.fragmentShader,
  });
  const panel = new T.Mesh(quad, material);
  panel.frustumCulled = false;
  return (view, renderer, camera) => {
    mode.value = view.pixel;
    renderer.render(panel, camera);
  };
}

export function rangeRenderer(report) {
  let meshes, pixels;
  return {
    select(view) {
      this.view = view;
      this.geometry = view.mesh != null;
    },
    draw(...args) {
      meshes ??= geometryMaterial();
      drawMeshes(meshes, this.view, report, ...args);
    },
    finish(renderer, camera, quad, material) {
      pixels ??= pixelView(quad, material);
      pixels(this.view, renderer, camera);
    },
  };
}
