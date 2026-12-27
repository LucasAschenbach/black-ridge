import {
  hallUniforms,
  hallFunctions,
  hallRegion,
  hallLighting,
  charts,
} from "./hall-light.js";
import { cloudLight } from "./daylight.js";
import { assetURL } from "../asset-url.js";
import { filterSun } from "./sun-filter.js";
import { gunLight, flashFunctions, flashLighting } from "./muzzle-light.js";
import * as T from "three";

// tools/hall-bake.cpp --yard. RGB stores square-root encoded irradiance,
// alpha stores the sun visibility used by the volumetric lighting pass.
export const lightGrid = new T.Data3DTexture(null, 136, 24, 104);
export async function loadLighting() {
  const response = await fetch(assetURL("/lighting.bin"));
  const bytes = new Uint8Array(await response.arrayBuffer());
  const volume = 136 * 24 * 104 * 4;
  if (!response.ok || bytes.length !== volume + 544 * 416 * 4)
    throw Error("Invalid light volume");
  lightGrid.image.data = bytes.subarray(0, volume);
  charts.image.data.set(bytes.subarray(volume), 544 * 352 * 4);
  for (const field of [lightGrid, charts]) {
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
      filterSun(shader);
      hallUniforms(shader);
      Object.assign(shader.uniforms, gunLight.uniforms);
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
        "#define BR_SECTOR_LIGHTING\n" +
        (shader.uniforms.muzzleSpill ? "#define BR_OPERATOR\n" : "") +
        hallFunctions +
        flashFunctions +
        cloudLight +
        "varying vec3 lightPosition;\nuniform highp sampler3D gridLight;\n" +
        shader.fragmentShader
          .replace(
            "#include <lights_fragment_maps>",
            `// The gantry and steam header reuse the world normal.
 vec3 nGrid=inverseTransformDirection(normal,viewMatrix);
 {
 ${hallRegion}
 // Opaque indoor surfaces replace both sky lobes. Retain the environment
 // contribution on moving characters, extra material layers and during
 // capture, before the probes themselves are ready.
 #if defined( USE_CLEARCOAT ) || defined( USE_SHEEN ) || defined( BR_OPERATOR )
 bool fullyLocal=false;
 #else
 bool fullyLocal=hallReady && roomWeight>=1.;
 #endif
 if(!fullyLocal){
   #include <lights_fragment_maps>`,
          )
          .replace(
            // Operator atlases inline the AO chunk for the packed ORM fetch.
            // Apply the environment first so AO still reaches the final light.
            "#include <lights_fragment_end>",
            `  #include <lights_fragment_end>
 }
 #ifdef BR_OPERATOR
 ReflectedLight rawLight=reflectedLight;
 #endif
 float cloud=stormShadow(lightPosition);
 if(!fullyLocal){
   vec3 coordGrid=(lightPosition+nGrid*.24+vec3(35.,0.,26.))/vec3(68.,12.,52.);
   vec3 skyProbe=texture(gridLight,coordGrid).rgb;
   vec3 bounce=skyProbe*skyProbe*2.;
   float outside=smoothstep(.46,.51,max(max(abs(coordGrid.x-.5),abs(coordGrid.z-.5)),coordGrid.y-.5));
   #ifndef BR_OPERATOR
   if(lightPosition.y<.048 && nGrid.y>.55){
     vec2 yardUV=clamp((lightPosition.xz+vec2(35.,26.))*8.,vec2(.5),vec2(543.5,415.5));
     vec3 slab=texture2D(hallChart,(yardUV+vec2(0.,352.))/vec2(544.,768.)).rgb;
     bounce=mix(bounce,slab*slab*2.,.84);
   }
   #endif
   // Directional sky and warm pavement return. Down-facing surfaces
   // receive less sky even where adjacent probes share an open cell.
   float skyFacing=clamp(.51+.49*nGrid.y,0.,1.);
   vec3 floorFill=mix(vec3(.043,.036,.031),vec3(.052,.068,.093),skyFacing);
   bounce*=mix(vec3(.79,.65,.51),vec3(.91,.97,1.03),skyFacing);
   vec3 indirectYard=material.diffuseContribution*(floorFill+.71*bounce);
   reflectedLight.indirectDiffuse=mix(indirectYard,reflectedLight.indirectDiffuse,outside);
   reflectedLight.indirectSpecular*=mix(clamp(.16+1.12*bounce.g,.18,1.),1.,outside);
   reflectedLight.directDiffuse*=1.+.38*(1.-outside);
   reflectedLight.indirectDiffuse*=mix(vec3(1.),vec3(.806,.88,.938),cloud);
   #ifndef BR_OPERATOR
   // A break in the overcast is a much broader source than the sun.
   // It still reflects in wet upper faces in cloud shadow. Modulate by
   // the local sky visibility baked at the actual surface, not by N alone.
   float openSky=smoothstep(.19,.62,skyProbe.b)*(1.-outside);
   float smoothness=1.-material.roughness;
   float gloss=smoothness*smoothness*openSky;
   if(gloss>.001){
     vec3 V=normalize(cameraPosition-lightPosition);
     vec3 ray=reflect(-V,nGrid);
     float graze=clamp(1.-dot(nGrid,V),0.,1.);
     float fresnel=graze*graze*graze*graze;
     vec3 wetF=mix(material.specularColor,vec3(.69),fresnel);
     float dome=smoothstep(-.072,.45,ray.y);
     float glare=clamp(dot(ray,vec3(.208,.661,-.72)),0.,1.);
     float ridge=glare*glare;ridge*=ridge;ridge*=ridge;
     float closeCloud=mix(ridge,ridge*ridge*ridge,smoothness);
     vec3 strip=mix(vec3(.33,.469,.606),vec3(.85,.879,.924),cloud);
     strip+=mix(vec3(2.2,1.43,.822),vec3(1.38,1.5,1.53),cloud)*closeCloud;
     reflectedLight.indirectSpecular+=gloss*dome*wetF*strip;
   }
   #endif
 }else reflectedLight.directDiffuse*=1.38;
 reflectedLight.directDiffuse*=mix(vec3(1.),vec3(.118,.15,.218),cloud);
 reflectedLight.directSpecular*=1.-.91*cloud;
 ${hallLighting}
 #ifdef BR_OPERATOR
 // Retain broad sky fill on vertical cloth. Sheltered equipment gets
 // most of its colour and highlights from the room and its fixtures.
 reflectedLight.indirectDiffuse=mix(rawLight.indirectDiffuse,1.14*reflectedLight.indirectDiffuse,mix(.37,.84,roomWeight));
 reflectedLight.directDiffuse=mix(rawLight.directDiffuse,reflectedLight.directDiffuse,mix(.48,1.,roomWeight));
 reflectedLight.indirectSpecular=mix(rawLight.indirectSpecular,reflectedLight.indirectSpecular,mix(.34,.95,roomWeight));
 reflectedLight.directSpecular=mix(rawLight.directSpecular,reflectedLight.directSpecular,mix(.48,1.,roomWeight));
 // The shooter has a dedicated close light during the flash.
 if(muzzleSpill.w<=0.)
 #endif
 { ${flashLighting} }
 }
 `,
          );
    };
    m.needsUpdate = true;
  }
}
