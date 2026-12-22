// These atlases pack the recessed optical surfaces next to the barrel and
// mounting hardware. Coordinates are measured in a 1024-square reference
// atlas so the same apertures work with the streamed lobby textures.
const classic = `
  vec2 rear = (atlasUV - vec2(191.16, 214.44)) / 37.7;
  vec2 front = (atlasUV - vec2(87.11, 311.26)) / 35.99;
  return nearerAperture(roundAperture(rear), roundAperture(front));
`;

const remastered = `
  if (atlasUV.x < 300.) {
    // Four small objective lenses at the other ends of the tubes.
    vec3 outer = nearerAperture(
      roundAperture((atlasUV - vec2(201.16, 136.13)) / 11.85),
      roundAperture((atlasUV - vec2(259.03, 151.03)) / 11.85)
    );
    vec3 inner = nearerAperture(
      roundAperture((atlasUV - vec2(206.32, 110.33)) / 11.85),
      roundAperture((atlasUV - vec2(232.11, 141.28)) / 11.85)
    );
    return nearerAperture(outer, inner);
  }
  // The two wide eyepieces have oblong UV islands tilted 15 degrees.
  mat2 align = mat2(.965926, .258819, -.258819, .965926);
  vec2 left = align * (atlasUV - vec2(373.22, 204.69)) / vec2(24.43, 16.31);
  vec2 right = align * (atlasUV - vec2(370.65, 240.80)) / vec2(24.43, 16.31);
  vec3 eyepiece = nearerAperture(wideAperture(left), wideAperture(right));
  eyepiece.xy = transpose(align) * eyepiece.xy;
  return eyepiece;
`;

export function finishHelmetGlass(material) {
  const isClassic = material.name === "night vis goggles";
  if (!isClassic && material.name !== "HeadGear.001") return;
  if (!material.map || !material.normalMap) return;

  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () =>
    key + (isClassic ? "-nvg-classic" : "-nvg-remastered");
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    shader.fragmentShader =
      `vec3 nearerAperture(vec3 a, vec3 b) {
        return a.z < b.z ? a : b;
      }
      vec3 roundAperture(vec2 p) {
        return vec3(p, dot(p, p));
      }
      vec3 wideAperture(vec2 p) {
        vec2 squared = p * p;
        return vec3(p, dot(squared, squared));
      }
      vec3 helmetLensUV(vec2 atlasUV) {
        ${isClassic ? classic : remastered}
      }\n` +
      shader.fragmentShader
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
          vec3 lens = helmetLensUV(vMapUv * 1024.);
          vec2 lensUV = lens.xy;
          float lensRadius = dot(lensUV, lensUV);
          float glass = 1. - smoothstep(1.003, 1.013, lens.z);
          if (glass > 0.) {
            // The dark internal lens stack is visible through a polished,
            // subtly curved outer element. The existing metal rim occludes it.
            vec3 curved = normalize(tbn * vec3(lensUV * .23, 1.));
            normal = normalize(mix(normal, curved, glass * .84));
            float edge = smoothstep(.55, 1.15, lensRadius);
            vec3 substrate = vec3(.0055, .009, .008) * (1. - .68 * edge);
            diffuseColor.rgb = mix(diffuseColor.rgb, substrate, glass);
            roughnessFactor = mix(roughnessFactor, .104 + .054 * edge, glass);
            metalnessFactor *= 1. - glass;
          }`,
        )
        .replace(
          "#include <lights_physical_fragment>",
          `#include <lights_physical_fragment>
          if (glass > 0.) {
            // The coating reflects blue-green head-on and plum at oblique
            // angles. The engine's Fresnel response adds a neutral glint.
            float incidence = saturate(dot(normal, normalize(vViewPosition)));
            vec3 coating = mix(vec3(.093, .032, .106), vec3(.021, .088, .067),
              smoothstep(.56, .96, incidence));
            material.specularColor = mix(material.specularColor, coating, glass);
            material.specularColorBlended = mix(material.specularColorBlended, coating, glass);
            totalEmissiveRadiance *= 1. - glass;
          }`,
        )
        .replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
          #ifdef USE_ENVMAP
            if (glass > 0.) {
              // A weaker reflection from the internal element follows a
              // different curvature and fades near the black retaining ring.
              vec3 inner = normalize(tbn * vec3(lensUV * .43, 1.));
              vec3 innerLight = getIBLRadiance(normalize(vViewPosition), inner, .19);
              float clearAperture = 1. - smoothstep(.55, 1.12, lensRadius);
              reflectedLight.indirectSpecular +=
                innerLight * vec3(.029, .054, .047) * clearAperture * glass;
            }
          #endif`,
        );
  };
}
