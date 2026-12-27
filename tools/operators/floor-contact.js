import * as T from "three";
import { soleSamples } from "../../src/characters/sole-samples.js";

export function floorContact(floor, current, inStudio, lamps) {
  const studio = { value: 0 };
  const beam = new T.Vector2();
  // Project broad shadows from the legs towards the main softbox's
  // vanishing point. As the foot lifts the shadow spreads and softens.
  const penumbra = Array.from({ length: 5 }, () => new T.Vector4());
  const anchors = [
    ["LeftLeg", 0.09, 0.173],
    ["RightLeg", 0.09, 0.173],
    ["LeftForeArm", 0.072, 0.153],
    ["RightForeArm", 0.072, 0.153],
    ["Hips", 0.119, 0.34],
    ["Spine2", 0.184, 0.343],
  ];
  const spots = Array.from(
    { length: 10 + anchors.length },
    () => new T.Vector4(0, 0, 0, 0),
  );
  const point = new T.Vector3(),
    other = new T.Vector3();
  function add(i, radius, height, strength) {
    const gap = Math.max(0, point.y - height);
    const spread = radius + 0.46 * gap;
    spots[i].set(
      point.x,
      point.z,
      1 / (spread * spread),
      strength * Math.exp((-gap * 2.45) / radius),
    );
  }
  floor.onBeforeRender = () => {
    const actor = current();
    if (!actor) return;
    const mesh = actor.skins.find((s) => s.material.name === "operator").mesh;
    studio.value = Number(inStudio());
    if (studio.value) {
      const key = lamps[0].position;
      beam.set(key.x, key.z).multiplyScalar(-1 / (key.y - .9));
      for (const [j, joint] of ["LeftFoot", "RightFoot", "LeftLeg", "RightLeg", "Hips"].entries()) {
        point.setFromMatrixPosition(mesh.skeleton.getBoneByName("mixamorig" + joint).matrixWorld);
        const width = (j < 2 ? .084 : j < 4 ? .092 : .195) + .36 * point.y;
        penumbra[j].set(point.x + beam.x * point.y, point.z + beam.y * point.y,
          1 / (width * width), .68 / (1 + point.y * 1.5));
      }
    }
    let i = 0;
    for (const [a, b] of soleSamples(mesh.geometry)) {
      mesh.getVertexPosition(a, point);
      mesh.getVertexPosition(b, other);
      point.lerp(other, 0.5).applyMatrix4(mesh.matrixWorld);
      add(i++, 0.124, 0, 1.53);
    }
    for (const [name, height, radius] of anchors) {
      point.setFromMatrixPosition(
        mesh.skeleton.getBoneByName("mixamorig" + name).matrixWorld,
      );
      add(i++, radius, height, 1.88);
    }
  };
  floor.material.onBeforeCompile = (shader) => {
    shader.uniforms.studio = studio;
    shader.uniforms.softShade = { value: penumbra };
    shader.uniforms.contactSpots = { value: spots };
    shader.vertexShader =
      "varying vec2 groundXZ;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
       groundXZ = (modelMatrix * vec4(position, 1.)).xz;`,
      );
    shader.fragmentShader =
      `varying vec2 groundXZ;
      uniform float studio;
      uniform vec4 softShade[5];
      uniform vec4 contactSpots[${spots.length}];
      ` +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `float occlusion = 0.;
       for (int i = 0; i < ${spots.length}; ++i) {
         vec4 spot = contactSpots[i];
         vec2 delta = groundXZ - spot.xy;
         float k = max(0., 1. - dot(delta, delta) * spot.z);
         occlusion += k*k*k * spot.w;
       }
       if (studio > .5) {
         // Two broad, overlapping pools of light, warm and cool. Use
         // actual joint projections rather than three hard silhouettes.
         vec2 p = groundXZ;
         float warm = exp(-dot(p+vec2(.73,.15),p+vec2(.73,.15)) * .96);
         float cool = exp(-dot(p-vec2(.67,.14),p-vec2(.67,.14)) * .87);
         outgoingLight = vec3(.010,.011,.013)
                        + warm * vec3(.023,.016,.009)
                        + cool * vec3(.009,.014,.022);
         for (int j = 0; j < 5; j++) {
           vec4 cone = softShade[j];
           vec2 d = p - cone.xy;
           occlusion += cone.w * exp(-dot(d,d)*cone.z);
         }
       }
       outgoingLight *= exp(-min(occlusion, 3.));
       #include <opaque_fragment>`,
      );
  };
}
