import { Matrix4, ShaderChunk, Vector3 } from "three";
import {
  equipmentLight,
  hallField,
  hallRegion,
  lightWeapon,
  probes,
} from "./hall-light.js";
import { lightGrid } from "./irradiance.js";

// The world atlas also contains a third-person stand-in for the local
// player. Use its static copy here so that the arm cannot shadow itself
// twice from two different poses. The moving hand shadow is left intact.
const uniforms = {
  staticSun: { value: null },
  viewToStation: { value: new Matrix4() },
  stationToSun: { value: new Matrix4() },
  stationAxes: equipmentLight.eyeRotation,
  gridLight: { value: lightGrid },
  hallGrid: { value: probes },
  directGain: { value: new Vector3(1, 0, 0) },
};
const dimensions = new Vector3();

export function lightEquipment({
  camera,
  view,
  hands,
  shadow,
  depth,
  scale,
  proximity,
  display,
  high,
}) {
  const source = lightWeapon(hands, camera, lightGrid);
  const gain = uniforms.directGain.value;
  uniforms.staticSun.value = depth ?? null;
  if (!depth || display >= 1) {
    gain.set(1, 0, 0);
    return;
  }
  // Match the muzzle light's screen projection between the two cameras.
  // Shorten the reach against cover, especially when ADS suppresses tuck.
  const lens =
    view.projectionMatrix.elements[5] / camera.projectionMatrix.elements[5];
  dimensions.set(lens, lens, 1).multiplyScalar(scale * (1 - 0.7 * proximity));
  uniforms.viewToStation.value.copy(camera.matrixWorld).scale(dimensions);
  uniforms.stationToSun.value.copy(shadow.matrix);
  // Keep a little diffuse fill and retain the workshop's inspection light.
  const direct = hands.children[0].intensity;
  const weight = 0.96 * (1 - display);
  gain.set(
    1 - weight + (weight * 0.08) / direct,
    (weight * source) / direct,
    high ? 1 - display : 0,
  );
}

const equipmentLoop = ShaderChunk.lights_fragment_begin.replace(
  "getDirectionalLightInfo( directionalLight, directLight );",
  `getDirectionalLightInfo( directionalLight, directLight );
   if(directGain.y>0.) directLight.color*=directGain.x+directGain.y*sunAccess;`,
);

const visibility = `
 uniform highp sampler2D staticSun;
 uniform mat4 viewToStation,stationToSun;
 uniform mat3 stationAxes;
 uniform vec3 directGain;
 uniform highp sampler3D gridLight;
 ${hallField}
 float yardVisibility(vec3 at) {
   vec3 p=(stationToSun*vec4(at,1.)).xyz;
   ivec2 size=textureSize(staticSun,0);
   vec2 texel=p.xy*vec2(size)-.5;
   ivec2 low=ivec2(floor(texel));
   if(any(lessThan(low,ivec2(0))) || any(greaterThanEqual(low+1,size)))return 1.;
   // The pristine depth texture is also used for exact restores. Compare
   // before interpolating, so the receiver can cross a window mullion.
   vec4 z=vec4(texelFetch(staticSun,low,0).r,
               texelFetch(staticSun,low+ivec2(1,0),0).r,
               texelFetch(staticSun,low+ivec2(0,1),0).r,
               texelFetch(staticSun,low+ivec2(1,1),0).r);
   vec4 lit=smoothstep(p.z-.0004,p.z,z);
   vec2 f=fract(texel);
   return mix(mix(lit.x,lit.y,f.x),mix(lit.z,lit.w,f.x),f.y);
 }`;

// Keep the work lights and broad fill metered at the eye. High adds the
// local bounce term at the actual skinned fragment, so one glove can cross
// a doorway before the other. The lighter presets use just the sun atlas.
const equipmentFill = `
 #include <lights_fragment_end>
 float skyAccess=mix(.62,1.,sunAccess);
 if(directGain.z>0.){
   vec3 N=stationAxes*normal;
   vec3 uvw=(lightPosition+N*.16+vec3(35.,0.,26.))/vec3(68.,12.,52.);
   vec3 skyProbe=textureLod(gridLight,uvw,0.).rgb;
   float up=.5+.5*N.y;
   vec3 bounce=2.*skyProbe*skyProbe*mix(vec3(.79,.65,.51),vec3(.91,.97,1.03),up);
   vec3 incident=mix(vec3(.043,.036,.031),vec3(.052,.068,.093),up)+.71*bounce;
   ${hallRegion}
   if(roomWeight>0.){
     vec3 indoor=.93*hallIrradiance(p,N,bank)+vec3(.046,.054,.072);
     incident=mix(incident,indoor,roomWeight);
   }
   float sky=smoothstep(.16,.53,skyProbe.b);
   skyAccess=mix(skyAccess,mix(.18+.82*sky,.62,roomWeight),directGain.z);
   float weight=directGain.z*mix(.7,.44,roomWeight);
   reflectedLight.indirectDiffuse=mix(reflectedLight.indirectDiffuse,
     incident*material.diffuseContribution,weight);
   reflectedLight.indirectSpecular*=mix(1.,.28+.72*skyAccess,directGain.z);
 }`;

// Attachments can share materials with the lobby or third-person actors.
// Only close-up variants use the projection above.
const variants = new WeakMap();
export function weaponSurface(material) {
  if (!material.isMeshStandardMaterial || material.transparent) return material;
  if (variants.has(material)) return variants.get(material);
  const close = material.clone();
  const key = material.customProgramCacheKey();
  close.customProgramCacheKey = () => key + "-world-sun";
  close.onBeforeCompile = function (shader, renderer) {
    material.onBeforeCompile.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader =
      "#define BR_EQUIPMENT\n" +
      visibility +
      "\n" +
      shader.fragmentShader
        .replace(
          "#include <lights_fragment_begin>",
          `
        vec3 lightPosition=(viewToStation*vec4(-vViewPosition,1.)).xyz;
        float sunAccess=directGain.y>0. ? yardVisibility(lightPosition) : 1.;
        ${equipmentLoop}`,
        )
        .replace("#include <lights_fragment_end>", equipmentFill);
  };
  variants.set(material, close);
  return close;
}
