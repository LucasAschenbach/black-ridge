import * as T from "three";

const softSurfaces = new Set([
  "Balaclava",
  "Hood",
  "Neck knit",
  "boots",
  "gloves",
  "mask",
  "patch",
  "pouch loop",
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

// A small repeating swatch layered over the large UV islands. Its mip
// chain filters individual fibres away before the coarser ripstop grid.
let cloth;
function ripstop() {
  if (cloth) return cloth;
  const size = 128,
    bytes = new Uint8Array(size * size * 4);
  let seed = 54787;
  const next = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = 4 * (y * size + x);
      const rib = x % 16 === 0 || y % 16 === 0;
      const twill = (x + 2 * y) % 4 < 2 ? 1 : -1;
      bytes[i] = 128 + 76 * twill + 48 * (next() - 0.5);
      bytes[i + 1] = 128 - 57 * twill + 84 * (next() - 0.5);
      bytes[i + 2] = T.MathUtils.clamp(
        136 + 35 * twill + 147 * (next() - 0.5) - (rib ? 56 : 0),
        0,
        255,
      );
      bytes[i + 3] = 255;
    }
  }
  cloth = new T.DataTexture(bytes, size, size);
  cloth.name = "Ripstop weave";
  cloth.wrapS = cloth.wrapT = T.RepeatWrapping;
  cloth.minFilter = T.LinearMipmapLinearFilter;
  cloth.magFilter = T.LinearFilter;
  cloth.generateMipmaps = true;
  cloth.needsUpdate = true;
  return cloth;
}

// Weathered complexions, multiplied over the shared portrait texture.
const skinTones = [
  [1.04, 1.03, 1.06],
  [0.98, 0.95, 0.97],
  [1.08, 1.04, 1.05],
  [0.92, 0.88, 0.88],
].map((tone) => new T.Color(...tone));
const irisTones = [
  [0.86, 1, 1.12],
  [1.05, 0.66, 0.38],
  [0.9, 1, 0.78],
  [0.98, 0.62, 0.36],
].map((tone) => new T.Color(...tone));

// Light enters skin, turns red and leaves a little further on. The shaded side
// of the nose glows instead of dropping to grey, and pores carry a thin oil.
function livingSkin(shader, portrait) {
  shader.uniforms.skinPores = { value: skinDetail() };
  const lights = T.ShaderChunk.lights_physical_pars_fragment
    .replace(
      "vec3 irradiance = dotNL * directLight.color;",
      `vec3 irradiance = dotNL * directLight.color;
      ${
        portrait
          ? `// The unshadowed back lights cannot reach through the hood.
      float opening = smoothstep(-.28, .18, directLight.direction.z);
      irradiance *= opening;`
          : ""
      }
      float facing = dot(skinNormal, directLight.direction);
      const vec3 bleed = vec3(.22, .11, .07);
      vec3 spread = saturate((vec3(facing) + bleed) / ((1. + bleed) * (1. + bleed)));
      vec3 subsurface = mix(spread, vec3(dotNL), vec3(.12, .34, .46)) * directLight.color${portrait ? " * opening" : ""};`,
    )
    .replace(
      /reflectedLight\.directDiffuse \+= irradiance \*/,
      "reflectedLight.directDiffuse += subsurface *",
    );
  shader.fragmentShader =
    "uniform sampler2D skinPores; vec3 skinNormal;\n" +
    shader.fragmentShader
      .replace("#include <lights_physical_pars_fragment>", lights)
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        vec3 micro = texture2D(skinPores, vMapUv * vec2(11., 5.5)).rgb;
        skinNormal = normalize(mix(nonPerturbedNormal, normal, .45));
        normal = normalize(tbn * vec3(mapN.xy + (micro.rg * 2. - 1.) * .16, mapN.z));
        roughnessFactor = clamp(roughnessFactor + .065 * micro.b, .23, .8);
        metalnessFactor = 0.;`,
      )
      .replace(
        "#include <aomap_fragment>",
        `#ifdef USE_AOMAP
          // Occluded skin is lit by its neighbours, which are skin too.
          vec3 beforeOcclusion = reflectedLight.indirectDiffuse;
        #endif
        #include <aomap_fragment>
        #ifdef USE_AOMAP
          reflectedLight.indirectDiffuse = beforeOcclusion *
            pow(vec3(ambientOcclusion), vec3(.9, 1.04, 1.1));
          reflectedLight.directDiffuse *= pow(vec3(ambientOcclusion), vec3(.72, .82, .86));
          reflectedLight.directSpecular *= ambientOcclusion;
        #endif
        // Diffuse and oil-film reflections have different responses.
        // Compress only the peaks of a hard light, preserving the broad lobe.
        float glare = dot(reflectedLight.directDiffuse, vec3(.3, .55, .15));
        reflectedLight.directDiffuse /= 1. + 1.1 * max(glare - .16, 0.);
        float peak = max(max(reflectedLight.directSpecular.r, reflectedLight.directSpecular.g), reflectedLight.directSpecular.b);
        reflectedLight.directSpecular /= 1. + 1.6 * max(peak - .08, 0.);
        #ifdef BR_SECTOR_LIGHTING
          reflectedLight.indirectSpecular *= .82;
        #endif`,
      );
}

// The lids shade the eyeball. Its catchlight stays sharp.
function wetEye(shader) {
  // The opaque eye uses a single colour fetch. Delay it until the tangent
  // frame is available so the cornea stays put as the iris shifts underneath.
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <map_fragment>", "")
    .replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
      metalnessFactor = 0.;
      // A 132-degree arc on a 16.9 mm globe. Approximate the space
      // between the cornea and iris by a shallow, tapered lens. Refraction
      // stops at the limbus and never offsets the eyelid occlusion texture.
      vec2 eyeMm = (vMapUv - .5) * 38.94;
      vec3 ray = refract(-normalize(vViewPosition), normal, 1. / 1.376);
      vec3 localRay = transpose(tbn) * ray;
      float depthMm = 1.66 * (1. - smoothstep(1.2, 6.1, length(eyeMm)));
      eyeMm += depthMm * localRay.xy / max(.45, -localRay.z);
      diffuseColor *= texture2D(map, .5 + eyeMm / 38.94);
      float radius = length(eyeMm);
      float iris = smoothstep(2.05, 2.7, radius) * (1. - smoothstep(4.95, 5.95, radius));
      // The upper lid shades the top edge of the recessed iris.
      // Let the lower fibres return more light through the cornea.
      diffuseColor.rgb *= 1. + iris * (.06 + 1.15 * smoothstep(-3., 4., eyeMm.y));`,
    )
    .replace(
      "#include <aomap_fragment>",
      `#include <aomap_fragment>
      #ifdef USE_AOMAP
        reflectedLight.directDiffuse *= mix(1., ambientOcclusion, .75);
        reflectedLight.directSpecular *= smoothstep(.25, .7, ambientOcclusion);
        // A window or lamp above the shoulder always shows in a living eye.
        vec3 mirror = reflect(-normalize(vViewPosition), normal);
        float glint = smoothstep(.973, .995, dot(mirror, normalize(vec3(-.31, .12, .94)))) +
          .13 * smoothstep(.963, .995, dot(mirror, normalize(vec3(.26, -.28, .90))));
        vec3 around = (reflectedLight.indirectDiffuse + reflectedLight.directDiffuse) / max(diffuseColor.rgb, vec3(.0015));
        float illumination = max(0., dot(around, vec3(.33)));
        reflectedLight.directSpecular += glint * .82 * sqrt(illumination) * smoothstep(.16, .48, ambientOcclusion);
        reflectedLight.indirectSpecular *= .24 * ambientOcclusion;
      #endif`,
    );
}

export function finishOperatorSurface(mesh, spill, index = 0) {
  const m = mesh.material;
  if (!m.isMeshStandardMaterial) return;
  const kit = m.name === "operator";
  const tailored = kit && mesh.geometry.hasAttribute("_tailor");
  const soft = kit || softSurfaces.has(m.name);
  const skin =
    m.name === "face" ? "classic" : m.name === "HeadGear.001" ? "remaster" : "";
  const eyes = m.name === "eyes";
  const knit = m.name === "Balaclava" || m.name === "Neck knit";
  const face = m.name === "Skin";
  const cornea = m.name === "Eyes";
  // The new iris map already includes the limbus and lid shadow. The old
  // vertex tint also extrapolates below zero at subpixel MSAA edges,
  // which can corrupt the catchlight and the whole HDR bloom footprint.
  if (cornea) m.vertexColors = false;
  if (!soft && !skin && !eyes && !face && !cornea && !spill) return;

  const before = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  // The head atlas packs occlusion, roughness and metalness in RGB. Three
  // normally binds each map separately. Only reuse a fetch for identical
  // textures so a different UV set or transform keeps its own sampling.
  const packed = !!m.roughnessMap && m.roughnessMap === m.metalnessMap;
  const occlusion = packed && m.aoMap === m.roughnessMap;
  m.customProgramCacheKey = () =>
    `${key}-operator-${kit}-${tailored}-${knit}-${soft}-${skin}-${eyes}-${face}-${cornea}-${!!spill}-${packed}-${occlusion}`;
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

    if (spill) {
      shader.vertexShader =
        "varying float operatorSurface;\n" +
        shader.vertexShader.replace(
          "#include <color_vertex>",
          `#include <color_vertex>
          operatorSurface = 1.;
          #if defined(USE_COLOR_ALPHA) || defined(USE_COLOR)
            operatorSurface = vColor.r;
          #endif`,
        );
      shader.fragmentShader =
        "varying float operatorSurface;\n" + shader.fragmentShader;
    }
    if (soft) {
      // Only sample microdetail on the close, full-resolution lobby actors.
      const closeUp = !spill && (kit || m.name === "Hood");
      if (tailored) {
        // The glove, boot, gear and fabric use one atlas. Mark the surface
        // in the mesh so a material change never bleeds across a UV seam.
        shader.vertexShader =
          "attribute vec4 _tailor; varying vec4 panel;\n" +
          shader.vertexShader.replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
          panel = _tailor;`,
          );
        shader.fragmentShader = "varying vec4 panel;\n" + shader.fragmentShader;
      }
      if (closeUp) {
        shader.uniforms.weave = { value: ripstop() };
        shader.fragmentShader =
          "uniform sampler2D weave;\n" + shader.fragmentShader;
      }
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
          float fabric = ${tailored ? "panel.r" : kit ? "smoothstep(.50, .69, roughnessFactor)" : ".9"};
          float matte = ${kit ? "mix(.68, .92, roughnessFactor)" : "mix(.76, .93, roughnessFactor)"};
          roughnessFactor = mix(roughnessFactor, matte, fabric);
          ${
            closeUp && tailored
              ? `float gloveWeight = panel.g * (1. - smoothstep(.34, .57, panel.b));
          roughnessFactor = mix(roughnessFactor, .64, gloveWeight);
          diffuseColor.rgb *= mix(vec3(1.),vec3(.69,.75,.80),gloveWeight);`
              : ""
          }
          ${
            tailored
              ? `float lens = panel.a;
          roughnessFactor = mix(roughnessFactor, .13, lens);
          #ifdef USE_NORMALMAP_TANGENTSPACE
            mapN.xy *= 1. - .9 * lens;
          #endif`
              : ""
          }
          // The packed metal channel has small WebP residuals on cloth and
          // leather. Preserve the high values on buckles and fasteners.
          metalnessFactor *= smoothstep(.18, .64, metalnessFactor);
          ${knit ? "diffuseColor.rgb *= vec3(1.7, 1.85, 2.);" : ""}
          #ifdef USE_MAP
            ${
              closeUp
                ? `vec3 fibres = texture2D(weave, vMapUv * ${kit ? "vec2(16.)" : "vec2(4.6,2.4)"}).rgb - .5;
            diffuseColor.rgb *= 1. + fabric * fibres.b * .75;
            #ifdef USE_NORMALMAP_TANGENTSPACE
              mapN.xy += fibres.rg * fabric * .21;
            #endif`
                : `
            // Crossed yarns fade in the pixel footprint before they can alias.
            vec2 thread = mat2(.8,.6,-.6,.8) * vMapUv * ${kit ? "vec2(2590., 2210.)" : "vec2(613., 516.)"};
            vec2 visibleThread = 1. - smoothstep(vec2(.12), vec2(.46), fwidth(thread));
            vec2 yarn = cos(thread * 6.2831853) * visibleThread;
            diffuseColor.rgb *= 1. + fabric * .061 * (yarn.x + .66 * yarn.y);
            roughnessFactor += .018 * fabric * (yarn.x - yarn.y);`
            }
          #endif
          #if defined(USE_NORMALMAP_TANGENTSPACE)
            normal = normalize(tbn * vec3(mapN.xy * mix(1., ${kit ? 1.3 : 1.12}, fabric), mapN.z));
          #endif`,
        )
        .replace(
          "#include <lights_physical_fragment>",
          `#include <lights_physical_fragment>
          float textileReflection = 1. - ${kit ? ".61" : ".67"} * fabric * (1. - metalnessFactor);
          material.specularColor *= textileReflection;
          material.specularColorBlended *= textileReflection;
          material.specularF90 *= textileReflection;
          ${tailored ? "material.specularColor *= 1. + .85 * lens;" : ""}`,
        )
        .replace(
          "#include <aomap_fragment>",
          `#include <aomap_fragment>
          #ifdef USE_AOMAP
            float contact = mix(1., ambientOcclusion, .78);
            reflectedLight.directDiffuse *= contact;
            reflectedLight.directSpecular *= contact;
          #endif
          ${
            closeUp
              ? `// Backlit fibres pick up the warm and cool studio strips.
          vec3 N = normalize(mix(nonPerturbedNormal, normal, .68));
          float grazing = 1. - saturate(dot(N, normalize(vViewPosition)));
          float selvage = grazing * grazing * fabric;
          vec3 strip = mix(vec3(1.,.51,.23),vec3(.27,.64,1.),smoothstep(-.4,.4,N.x));
          reflectedLight.directSpecular += .085 * strip * selvage * abs(N.x) * (.8 + .6*N.y);`
              : ""
          }
          #ifdef BR_SECTOR_LIGHTING
            // The sector probes also model reflections on wet concrete.
            // Dry cloth scatters that incident light across the yarns.
            reflectedLight.indirectSpecular *= textileReflection;
            float grazingThread = 1. - saturate(dot(normalize(vViewPosition), nonPerturbedNormal));
            reflectedLight.indirectDiffuse += fabric * grazingThread * grazingThread *
              (reflectedLight.indirectDiffuse * .43 + vec3(.0026, .0024, .002));
          #endif`,
        );
    }
    if (skin || eyes) {
      if (skin) {
        shader.uniforms.skinPores = { value: skinDetail() };
        shader.uniforms.skinTone = { value: skinTones[index % 4] };
        shader.uniforms.irisTone = { value: irisTones[index % 4] };
        shader.fragmentShader =
          "uniform sampler2D skinPores; uniform vec3 skinTone, irisTone;\n" +
          shader.fragmentShader;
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
            diffuseColor.rgb *= mix(vec3(1.), skinTone, skinMask);
            float skinRoughness = clamp(.48 + .32 * roughnessFactor + .13 * micro.b, .59, .78);
            roughnessFactor = mix(roughnessFactor, skinRoughness, skinMask);
          }`
              : ""
          }
          ${
            skin === "remaster"
              ? `// Painted shell and optics keep a little sheen, so the helmet reads as a solid.
          float shell = (1. - skinMask) * (1. - eyeMask);
          diffuseColor.rgb *= mix(vec3(1.), vec3(1.15, 1.34, 1.52), shell);
          roughnessFactor *= 1. - .24 * shell;
          // The painted iris is teal. Keep its fibres and give each operator a colour.
          float iris = eyeMask * smoothstep(-.012, .035, max(diffuseColor.g, diffuseColor.b) - diffuseColor.r);
          diffuseColor.rgb = mix(diffuseColor.rgb, irisTone * dot(diffuseColor.rgb, vec3(.5)), iris);`
              : ""
          }
          // Sclera sits in the shade of the brow and the lashes.
          diffuseColor.rgb *= mix(vec3(1.), ${skin === "remaster" ? "vec3(.80, .78, .77)" : "vec3(.50, .47, .45)"}, eyeMask);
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
    if (face) livingSkin(shader, !spill);
    if (cornea) wetEye(shader);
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
            float exposed = operatorSurface;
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
