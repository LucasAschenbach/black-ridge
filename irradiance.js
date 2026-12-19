import { hallUniforms, hallFunctions, hallLighting } from "./hall-light.js";
import * as T from "three";

// tools/hall-bake.cpp --yard. RGB stores square-root encoded irradiance,
// alpha stores the sun visibility used by the volumetric lighting pass.
export const lightGrid = new T.Data3DTexture(null, 136, 24, 104);
const floorLight = new T.DataTexture(null, 544, 416);
export async function loadLighting() {
  const response = await fetch("/lighting.bin");
  const bytes = new Uint8Array(await response.arrayBuffer());
  const volume = 136 * 24 * 104 * 4;
  if (!response.ok || bytes.length !== volume + 544 * 416 * 4)
    throw Error("Invalid light volume");
  lightGrid.image.data = bytes.subarray(0, volume);
  floorLight.image.data = bytes.subarray(volume);
  for (const field of [lightGrid, floorLight]) {
    field.minFilter = field.magFilter = T.LinearFilter;
    field.needsUpdate = true;
  }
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
      hallUniforms(shader);
      shader.uniforms.floorLight = { value: floorLight };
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
        hallFunctions +
        "varying vec3 lightPosition;\nuniform highp sampler3D gridLight;uniform sampler2D floorLight;\n" +
        shader.fragmentShader.replace(
          "#include <aomap_fragment>",
          `
 #include <aomap_fragment>
 vec3 nGrid=inverseTransformDirection(normal,viewMatrix);
 vec3 coordGrid=(lightPosition+nGrid*.24+vec3(35.,0.,26.))/vec3(68.,12.,52.);
 vec3 skyProbe=texture(gridLight,coordGrid).rgb;
 vec3 bounce=skyProbe*skyProbe*2.;
 float outside=smoothstep(.46,.51,max(max(abs(coordGrid.x-.5),abs(coordGrid.z-.5)),coordGrid.y-.5));
 if(lightPosition.y<.048 && nGrid.y>.55){
   vec3 slab=texture2D(floorLight,(lightPosition.xz+vec2(35.,26.))/vec2(68.,52.)).rgb;
   bounce=mix(bounce,slab*slab*2.,.84);
 }
 vec3 floorFill=vec3(.055,.067,.089);
 vec3 indirectYard=material.diffuseContribution*(floorFill+.71*bounce);
 reflectedLight.indirectDiffuse=mix(indirectYard,reflectedLight.indirectDiffuse,outside);
 reflectedLight.indirectSpecular*=mix(clamp(.16+1.12*bounce.g,.18,1.),1.,outside);
 reflectedLight.directDiffuse*=1.+.27*(1.-outside);
 ${hallLighting}
 `,
        );
    };
    m.needsUpdate = true;
  }
}
