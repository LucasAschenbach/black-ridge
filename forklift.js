import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// This model is parked. Collapse its articulated parts into one instanced
// draw per material. Expand quantized coordinates before applying transforms.
export function parkLift(source, data) {
  let expected = 0;
  source.traverse((o) => {
    if (o.isMesh) expected += 2 * o.geometry.attributes.position.count;
  });
  if (data?.byteLength !== expected) {
    console.warn("Missing or outdated forklift bake, using original materials");
    return source;
  }
  const groups = new Map();
  let offset = 0;
  source.updateMatrixWorld(true);
  source.traverse((o) => {
    if (!o.isMesh) return;
    const g = new T.BufferGeometry();
    const n = o.geometry.attributes.position.count;
    for (const name of ["position", "normal", "uv"]) {
      const attr = o.geometry.getAttribute(name);
      if (!attr) continue;
      const dest = new T.BufferAttribute(
        new Float32Array(attr.itemSize * n),
        attr.itemSize,
      );
      for (let i = 0; i < n; i++)
        for (let j = 0; j < attr.itemSize; j++)
          dest.setComponent(i, j, attr.getComponent(i, j));
      g.setAttribute(name, dest);
    }
    g.setIndex(o.geometry.index);
    g.setAttribute(
      "exposurePair",
      new T.BufferAttribute(new Uint8Array(data, offset, n * 2), 2, true),
    );
    offset += n * 2;
    g.applyMatrix4(o.matrixWorld);
    if (!groups.has(o.material)) groups.set(o.material, []);
    groups.get(o.material).push(g);
  });

  const parked = new T.Group();
  for (const [m, gs] of groups) {
    const merged = gs.length === 1 ? gs[0] : mergeGeometries(gs);
    parked.add(new T.Mesh(merged, m));
  }
  return parked;
}

// Project the fleet stencil onto both counterweight panels. Use the parked
// position for identity since visibility culling repacks the instance buffer.
function fleetSheet() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  for (const [i, id] of ["18", "32", "07", "24"].entries()) {
    ctx.save();
    ctx.translate((i % 2) * 512, Math.floor(i / 2) * 256);
    ctx.fillStyle = "#ede6cd";
    ctx.font = "900 201px Arial";
    ctx.fillText(id, 185, 201);
    ctx.font = "bold 44px Arial";
    ctx.fillText("BR", 44, 108);
    ctx.fillRect(46, 125, 120, 6);
    ctx.font = "bold 27px Arial";
    ctx.fillText("2.5 TON", 44, 167);
    ctx.fillStyle = "#ffae32";
    for (let j = 0; j < 3; j++) {
      ctx.fillRect(45 + j * 37, 181, 31, 16);
    }
    ctx.clearRect(245, 30, 5, 200);
    ctx.clearRect(360, 30, 5, 200);
    ctx.restore();
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
export function liftFinish(material, oxide, bounds) {
  const body = material.name === "forklift_body0";
  const rubber = material.name === "tyre";
  const rim = material.name === "rim";
  if (!(body || rubber || rim)) return;
  if (rim) {
    material.color.setHex(0x484742);
    material.metalness = 0.53;
  }
  const sheet = body ? fleetSheet() : null;
  const origin = bounds.getCenter(new T.Vector3());
  origin.y = bounds.min.y;
  const fit = new T.Vector3(1.48, 2.52, 4.15).divide(
    bounds.getSize(new T.Vector3()),
  );
  material.customProgramCacheKey = () => "lift-" + material.name;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.oxideLift = { value: oxide };
    shader.vertexShader =
      "attribute vec2 exposurePair; varying vec2 liftAO;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n liftAO=exposurePair;",
      );
    if (body) {
      shader.uniforms.liftOrigin = { value: origin };
      shader.uniforms.liftFit = { value: fit };
      shader.uniforms.fleet = { value: sheet };
      shader.vertexShader =
        "uniform vec3 liftOrigin,liftFit;varying vec3 localLift;varying float unitIndex;\n" +
        shader.vertexShader.replace(
          "liftAO=exposurePair;",
          `
      liftAO=exposurePair;
      localLift=(position-liftOrigin)*liftFit;
      unitIndex=dot(step(vec3(-20.,0.,12.),vec3(instanceMatrix[3].x)),vec3(1.));
    `,
        );
      shader.fragmentShader =
        "uniform sampler2D fleet;varying vec3 localLift;varying float unitIndex;\n" +
        shader.fragmentShader;
    }
    shader.fragmentShader =
      "uniform sampler2D oxideLift; varying vec2 liftAO;\n" +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
      #include <map_fragment>
      vec3 lp=lightPosition;
      vec2 plane=vec2(lp.x+lp.z,lp.y-.24*lp.z+.18*lp.x);
      float stain=texture2D(oxideLift,plane*vec2(1.48,.63)).r;
      float fleck=texture2D(oxideLift,plane*3.86).g;
      float dust=(1.-smoothstep(.08,.81,lp.y+.33*(stain-.24)));
      float recess=1.-liftAO.x;
      float scratch=smoothstep(.33,.51,fleck+.17*liftAO.y+.09*stain);
      float polish=0.;
      ${
        body
          ? `
      float yellow=smoothstep(.12,.48,diffuseColor.r-diffuseColor.b);
      vec3 painted=diffuseColor.rgb;
      painted=mix(painted,painted*vec3(1.,.72,.44),yellow*.83);
      float chip=smoothstep(.33,.53,fleck+.24*liftAO.y+.06*stain);
      polish=scratch*chip;
      vec2 labelUV=.5+vec2(-sign(localLift.x)*(localLift.z+1.49)/.72,(localLift.y-.946)/.36);
      vec2 tile=vec2(mod(unitIndex,2.),floor(unitIndex*.5));
      vec4 ink=texture2D(fleet,(tile+clamp(labelUV,.01,.99))*.5);
      painted=mix(painted,ink.rgb,step(.56,abs(localLift.x))*ink.a*(.66-.45*scratch));
      painted*=mix(.65,1.14,smoothstep(.02,.31,stain));
      painted=mix(painted,vec3(.118,.054,.023),chip*(.4+.58*yellow));
      diffuseColor.rgb=mix(painted,vec3(.33,.31,.26),polish*.76);
      `
          : `diffuseColor.rgb+=vec3(.018,.017,.016)*stain;`
      }
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.132,.103,.071),dust*(.08+.51*stain));
      diffuseColor.rgb*=1.-.53*recess;
    `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
     #include <roughnessmap_fragment>
     roughnessFactor=clamp(${body ? "roughnessFactor*.55+.155" : "roughnessFactor*.91"}+.16*stain+.15*dust+.12*recess-.18*polish,.22,.93);
    `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
     #include <metalnessmap_fragment>
     metalnessFactor=mix(metalnessFactor,.77,polish);
    `,
        );
  };
}
