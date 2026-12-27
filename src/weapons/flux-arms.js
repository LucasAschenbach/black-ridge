import { BufferAttribute, Vector3 } from "three";

// The view rigs share a mirrored glove atlas. Use their skin weights to
// uncover the same two phalanges as the gray jacket's third-person mesh.
// The thumb and three fingers on the firing hand keep their leather.
function panels({ skeleton, geometry, bindMatrix }) {
  const { position, skinIndex, skinWeight } = geometry.attributes;
  const panel = new BufferAttribute(new Float32Array(4 * position.count), 4);
  const digits = new Map(),
    sleeves = new Set();
  skeleton.bones.forEach(({ name }, i) => {
    if (/^(UpArm_|Forearm_|BoneTwist_)/.test(name)) sleeves.add(i);
    if (!/^Bone_(L0(07|11|15|19)|R007)$/.test(name)) return;
    // Measure the nail in the last joint's space at bind time. The two
    // hands have opposite dorsal axes and different poses on each gun.
    const tip = skeleton.bones.findIndex((b) => b.name === name + "_end");
    const mid = skeleton.bones.indexOf(skeleton.bones[i].parent);
    if (tip < 0 || mid < 0) return;
    const frame = skeleton.boneInverses[i].clone();
    const end = new Vector3()
      .setFromMatrixPosition(skeleton.boneInverses[tip].clone().invert())
      .applyMatrix4(frame);
    frame.multiply(bindMatrix);
    const digit = {
      frame,
      length: end.length(),
      sign: name.startsWith("Bone_L") ? 1 : -1,
    };
    digits.set(i, digit);
    digits.set(mid, digit);
  });
  const local = new Vector3();
  for (let i = 0; i < position.count; i++) {
    let sleeve = 0,
      bare = 0,
      digit;
    for (let j = 0; j < skinWeight.itemSize; j++) {
      const joint = skinIndex.getComponent(i, j);
      const w = skinWeight.getComponent(i, j);
      if (!w) continue;
      if (sleeves.has(joint)) sleeve += w;
      if (digits.has(joint)) {
        digit = digits.get(joint);
        bare += w;
      }
    }
    if (digit) {
      local
        .fromBufferAttribute(position, i)
        .applyMatrix4(digit.frame)
        .divideScalar(digit.length);
      panel.setXYZW(i, bare, digit.sign * local.x, local.y, local.z);
    } else panel.setX(i, -sleeve);
  }
  geometry.setAttribute("armPanel", panel);
}

// Keep the existing cloth relief, wrist closures, lighting and rain.
// A uniform lets the shared K–15 switch owners without a material swap.
export function fluxArms(mesh, gray) {
  panels(mesh);
  const m = mesh.material;
  const shade = m.onBeforeCompile,
    key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => key + "-flux";
  m.onBeforeCompile = function (shader, renderer) {
    shade.call(this, shader, renderer);
    shader.uniforms.grayJacket = gray;
    shader.vertexShader =
      "attribute vec4 armPanel; varying vec4 panel;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
        #include <begin_vertex>
        panel = armPanel;`,
      );
    shader.fragmentShader =
      "uniform float grayJacket; varying vec4 panel;\n" +
      shader.fragmentShader.replace(
        "#include <normal_fragment_maps>",
        `
        #include <normal_fragment_maps>
        if (grayJacket > .5) {
          float jacket = smoothstep(.72, .93, -panel.x);
          float grain = dot(diffuseColor.rgb, vec3(.21, .72, .07));
          vec3 cloth = vec3(.325, .335, .344) * clamp(.17 + grain * 28., .23, 1.65);
          diffuseColor.rgb = mix(diffuseColor.rgb, cloth, jacket);
          roughnessFactor = mix(roughnessFactor, .84, jacket);
          if (panel.x > .25) {
            float skin = smoothstep(.38, .48, panel.x);
            vec2 at = abs(vec2(panel.w, panel.z - .53)) / vec2(.218, .277);
            float bed = dot(at * at, at * at);
            float nail = smoothstep(.02, .115, panel.y) * (1. - smoothstep(.78, 1.3, bed));
            float crease = abs(panel.z + .08 * panel.w);
            float folds = 1. - .27 * exp(-800. * crease * crease)
              - .12 * exp(-900. * pow(abs(crease - .09), 2.));
            vec3 flesh = vec3(.38, .154, .098) * folds * (.92 + 2.8 * grain);
            vec3 ivory = vec3(.47, .233, .168) + .114 * smoothstep(.61, .78, panel.z);
            float hem = 1. - .39 * (1. - smoothstep(.01, .115, abs(panel.x - .413)));
            diffuseColor.rgb = hem * mix(diffuseColor.rgb, mix(flesh, ivory, nail), skin);
            roughnessFactor = mix(roughnessFactor, .56 - .17 * nail, skin);
            metalnessFactor *= 1. - skin;
            normal = normalize(mix(normal, nonPerturbedNormal, .91 * skin));
          }
        }`,
      );
  };
}
