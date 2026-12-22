import * as T from "three";

const softSurfaces = new Set([
  "Balaclava",
  "Neck knit",
  "boots",
  "gloves",
  "mask",
  "patch",
  "pouch",
]);

let pores;
function skinDetail() {
  if (pores) return pores;
  const size = 128;
  const relief = new Float32Array(size * size);
  const pigment = new Float32Array(size * size);
  let seed = 39281;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const at = (x, y) => ((y + size) % size) * size + ((x + size) % size);

  // Shallow follicles with slightly raised rims, at different sizes and
  // orientations. Pigment is weaker and only some of the pores carry it.
  for (let i = 0; i < 460; i++) {
    const x = random() * size;
    const y = random() * size;
    const width = 0.5 + random() * 0.95;
    const tilt = random() - 0.5;
    const depth = 0.13 + random() * 0.37;
    const color = random() > 0.48 ? random() * 0.55 : 0;
    for (let row = Math.floor(y) - 4; row <= Math.floor(y) + 4; row++) {
      for (let col = Math.floor(x) - 4; col <= Math.floor(x) + 4; col++) {
        const dx = (col - x + tilt * (row - y)) / width;
        const dy = (row - y) / (1.35 * width);
        const r2 = dx * dx + dy * dy;
        const cavity = Math.exp(-1.9 * r2);
        const j = at(col, row);
        relief[j] += depth * (0.27 * Math.exp(-0.67 * r2) - cavity);
        pigment[j] += color * cavity;
      }
    }
  }

  const bytes = new Uint8Array(size * size * 4);
  const channel = (n) => Math.round(255 * T.MathUtils.clamp(n, 0, 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = at(x, y),
        j = i * 4;
      bytes[j] = channel(0.5 + relief[at(x - 1, y)] - relief[at(x + 1, y)]);
      bytes[j + 1] = channel(0.5 + relief[at(x, y - 1)] - relief[at(x, y + 1)]);
      bytes[j + 2] = channel(pigment[i]);
      bytes[j + 3] = 255;
    }
  }

  pores = new T.DataTexture(bytes, size, size);
  pores.name = "Skin follicles";
  pores.wrapS = pores.wrapT = T.RepeatWrapping;
  pores.magFilter = T.LinearFilter;
  pores.minFilter = T.LinearMipmapLinearFilter;
  pores.generateMipmaps = true;
  pores.needsUpdate = true;
  return pores;
}

export function finishOperatorSurface(mesh, spill) {
  const m = mesh.material;
  if (!m.isMeshStandardMaterial) return;
  const panels = !!mesh.geometry.attributes._garment;
  const soft = softSurfaces.has(m.name);
  const skin =
    m.name === "face" ? "classic" : m.name === "HeadGear.001" ? "remaster" : "";
  const eyes = m.name === "eyes";
  if (!panels && !soft && !skin && !eyes && !spill) return;

  const before = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  // The head atlas packs occlusion, roughness and metalness in RGB. Three
  // normally binds each map separately. Only reuse a fetch for identical
  // textures so a different UV set or transform keeps its own sampling.
  const packed = !!m.roughnessMap && m.roughnessMap === m.metalnessMap;
  const occlusion = packed && m.aoMap === m.roughnessMap;
  m.customProgramCacheKey = () =>
    `${key}-operator-${panels}-${soft}-${skin}-${eyes}-${!!spill}-${packed}-${occlusion}`;
  m.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    if (packed) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `vec3 surfaceORM = texture2D(roughnessMap, vRoughnessMapUv).rgb;
          float roughnessFactor = roughness * surfaceORM.g;`,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          "float metalnessFactor = metalness * surfaceORM.b;",
        );
    }

    if (panels || spill) {
      shader.vertexShader =
        "varying vec2 operatorSurface;\n" +
        shader.vertexShader.replace(
          "#include <color_vertex>",
          `#include <color_vertex>
          operatorSurface = vec2(${panels ? "float[4](.68,1.,.52,.88)[int(_garment)]" : "0."}, 1.);
          #if defined(USE_COLOR_ALPHA) || defined(USE_COLOR)
            operatorSurface.y = vColor.r;
            ${panels ? "vColor.rgb *= mix(vec3(1.), vColor.rgb, operatorSurface.x * .85);" : ""}
          #endif`,
        );
      shader.fragmentShader =
        "varying vec2 operatorSurface;\n" + shader.fragmentShader;
    }
    if (panels || soft) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
          float fabric = ${panels ? "operatorSurface.x" : ".9"};
          float matte = mix(.76, .93, roughnessFactor);
          roughnessFactor = mix(roughnessFactor, matte, fabric);
          // The packed metal channel has small WebP residuals on cloth and
          // leather. Preserve the high values on buckles and fasteners.
          metalnessFactor *= smoothstep(.18, .64, metalnessFactor);
          #ifdef USE_MAP
            // Crossed yarns fade in the pixel footprint before they can alias.
            vec2 thread = mat2(.8,.6,-.6,.8) * vMapUv * vec2(613.,516.);
            vec2 visibleThread = 1. - smoothstep(vec2(.12), vec2(.46), fwidth(thread));
            vec2 yarn = cos(thread * 6.2831853) * visibleThread;
            diffuseColor.rgb *= 1. + fabric * .061 * (yarn.x + .66 * yarn.y);
            roughnessFactor += .018 * fabric * (yarn.x - yarn.y);
          #endif
          #if defined(USE_NORMALMAP_TANGENTSPACE)
            normal = normalize(tbn * vec3(mapN.xy * mix(1., .73, fabric), mapN.z));
          #endif`,
        )
        .replace(
          "#include <lights_physical_fragment>",
          `#include <lights_physical_fragment>
          float textileReflection = 1. - .67 * fabric * (1. - metalnessFactor);
          material.specularColor *= textileReflection;
          material.specularColorBlended *= textileReflection;
          material.specularF90 *= textileReflection;`,
        )
        .replace(
          "#include <aomap_fragment>",
          `#include <aomap_fragment>
          #ifdef BR_SECTOR_LIGHTING
            // The sector probes also model reflections on wet concrete.
            // Dry cloth scatters that incident light across the yarns.
            reflectedLight.indirectSpecular *= textileReflection;
          #endif`,
        );
    }
    if (skin || eyes) {
      if (skin) {
        shader.uniforms.skinPores = { value: skinDetail() };
        shader.fragmentShader =
          "uniform sampler2D skinPores;\n" + shader.fragmentShader;
      }
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
          ${
            skin === "remaster"
              ? `// The remaster packs the corneas and skin beside the optics.
            vec2 eye0 = (vMapUv - vec2(.646,.587)) / vec2(.069,.068);
            vec2 eye1 = (vMapUv - vec2(.624,.742)) / vec2(.071,.071);
            float eyeMask = 1. - smoothstep(.83, 1.02, min(dot(eye0,eye0), dot(eye1,eye1)));
            float cheekEdge = mix(.728, .676, smoothstep(.568, .861, vMapUv.y));
            float skinMask = (1. - eyeMask) * step(.504, vMapUv.y) *
              smoothstep(cheekEdge, cheekEdge + .009, vMapUv.x);`
              : eyes
                ? "float eyeMask = 1.; float skinMask = 0.;"
                : "float eyeMask = 0.; float skinMask = 1. - smoothstep(.855, .878, vMapUv.y);"
          }
          ${
            skin
              ? `vec2 poreUV = vMapUv * ${skin === "classic" ? "vec2(4.5, 6.)" : "vec2(10.2, 9.5)"};
          vec2 poreDx = dFdx(poreUV), poreDy = dFdy(poreUV);
          if (skinMask > 0.) {
            vec3 micro = textureGrad(skinPores, poreUV, poreDx, poreDy).rgb;
            normal = normalize(tbn * vec3(mapN.xy * (1. + .16 * skinMask) +
              (micro.rg * 2. - 1.) * .26 * skinMask, mapN.z));
            diffuseColor.rgb *= 1. - micro.b * .10 * skinMask;
            float skinRoughness = clamp(.48 + .32 * roughnessFactor + .13 * micro.b, .59, .78);
            roughnessFactor = mix(roughnessFactor, skinRoughness, skinMask);
          }`
              : ""
          }
          roughnessFactor = mix(roughnessFactor, max(.30, roughnessFactor), eyeMask);
          metalnessFactor *= 1. - max(skinMask, eyeMask);
          totalEmissiveRadiance *= 1. - max(skinMask, eyeMask);`,
        )
        .replace(
          "#include <lights_physical_fragment>",
          `#include <lights_physical_fragment>
          float skinReflection = 1. - .49 * skinMask - .31 * eyeMask;
          material.specularColor *= skinReflection;
          material.specularColorBlended *= skinReflection;
          material.specularF90 *= skinReflection;`,
        )
        .replace(
          "#include <aomap_fragment>",
          `#include <aomap_fragment>
          #ifdef BR_SECTOR_LIGHTING
            // Retain a direct corneal catchlight and the painted iris.
            reflectedLight.indirectSpecular *= 1. - .70 * skinMask - .89 * eyeMask;
          #endif`,
        );
    }
    if (occlusion) {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <aomap_fragment>",
        T.ShaderChunk.aomap_fragment.replace(
          /texture2D\(\s*aoMap,\s*vAoMapUv\s*\)\.r/,
          "surfaceORM.r",
        ),
      );
    }
    if (spill) {
      shader.uniforms.muzzleSpill = spill;
      shader.fragmentShader =
        "uniform vec4 muzzleSpill;\n" +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `if (muzzleSpill.w > 0.) {
            vec3 viewRay = normalize(vViewPosition);
            float exposed = operatorSurface.y;
            #ifdef USE_AOMAP
              exposed *= ambientOcclusion;
            #endif
            vec3 ray = (viewMatrix * vec4(muzzleSpill.xyz, 1.)).xyz + vViewPosition;
            float d2 = max(dot(ray, ray), .0001);
            vec3 L = ray * inversesqrt(d2);
            float key = max(0., dot(normal, L));
            float gleam = pow(saturate(dot(normal, normalize(L + viewRay))), mix(56., 9., material.roughness));
            vec3 radiance = vec3(1., .365, .087) * muzzleSpill.w * exposed / (.077 + d2);
            outgoingLight += radiance * (material.diffuseContribution * (.054 + .86 * key) +
              .33 * gleam * material.specularColor);
          }
          #include <opaque_fragment>`,
        );
    }
  };
}
