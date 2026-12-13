import * as T from "three";

// Layout matches tools/bake.py. R = skylight, G = sun bounce,
// B = near occlusion, A = unoccluded line to the sun.
export const lightGrid = new T.Data3DTexture(null, 100, 24, 100);
export async function loadLighting() {
  const response = await fetch("/lighting.bin");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!response.ok || bytes.length !== 960000)
    throw Error("Invalid light volume");
  lightGrid.image.data = bytes;
  lightGrid.minFilter = lightGrid.magFilter = T.LinearFilter;
  lightGrid.needsUpdate = true;
}
export function applyLighting(root) {
  const materials = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [o.material].flat())
      if (m?.isMeshStandardMaterial) materials.add(m);
  });
  for (const m of materials) {
    const compile = m.onBeforeCompile,
      key = m.customProgramCacheKey();
    m.customProgramCacheKey = () => key + "-lightGrid";
    m.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      shader.uniforms.gridLight = { value: lightGrid };
      shader.vertexShader =
        "varying vec3 lightPosition;\n" +
        shader.vertexShader.replace(
          "#include <project_vertex>",
          `
 #include <project_vertex>
 vec4 gridPoint=vec4(transformed,1.);
 #ifdef USE_INSTANCING
 gridPoint=instanceMatrix*gridPoint;
 #endif
 lightPosition=(modelMatrix*gridPoint).xyz;`,
        );
      shader.fragmentShader =
        "varying vec3 lightPosition;\nuniform highp sampler3D gridLight;\n" +
        shader.fragmentShader.replace(
          "#include <aomap_fragment>",
          `
 #include <aomap_fragment>
 vec3 nGrid=inverseTransformDirection(normal,viewMatrix);
 vec3 coordGrid=(lightPosition+nGrid*.31+vec3(22.,0.,25.))/vec3(50.,12.,50.);
 vec4 gi=texture(gridLight,coordGrid);
 float outside=smoothstep(.47,.505,max(max(abs(coordGrid.x-.5),abs(coordGrid.z-.5)),coordGrid.y-.5));
 float openSky=mix(.27+gi.r*.92,1.,outside);
 float ambient=openSky*(1.-min(.8,gi.b*1.21)*(1.-outside));
 reflectedLight.indirectDiffuse*=ambient*vec3(.91,.98,1.07);
 reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.37,.223,.122)*gi.g*(1.-outside);
 reflectedLight.indirectSpecular*=.18+.82*ambient;
 `,
        );
    };
    m.needsUpdate = true;
  }
}
