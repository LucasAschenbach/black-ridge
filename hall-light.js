import * as T from "three";

// Six signed cosine lobes, packed along Z. Alpha carries six subcell
// visibility samples for the weapon. Separate charts resolve floor contacts
// and the four inward wall faces without a second UV set.
export const probes = new T.Data3DTexture(null, 40, 28, 240);
export const sunDepth = new T.DataTexture(null, 640, 640, T.RedFormat);
const charts = new T.DataTexture(null, 160, 352);
const reflection = { value: null },
  captured = { value: false };
export async function loadHall() {
  const response = await fetch("/hall.bin");
  const bytes = new Uint8Array(await response.arrayBuffer());
  const length = 40 * 28 * 240 * 4;
  const end = length + 160 * 352 * 4;
  if (!response.ok || bytes.length !== end + 640 * 640)
    throw Error("Invalid turbine lighting");
  probes.image.data = bytes.subarray(0, length);
  charts.image.data = bytes.subarray(length, end);
  sunDepth.image.data = bytes.subarray(end);
  sunDepth.needsUpdate = true;
  for (const t of [probes, charts]) {
    t.minFilter = t.magFilter = T.LinearFilter;
    t.needsUpdate = true;
  }
}

// One static HDR capture. It never includes players or the first-person rig.
export function captureHall(renderer, world) {
  const target = new T.WebGLCubeRenderTarget(256, {
    type: renderer.extensions.has("EXT_color_buffer_float")
      ? T.HalfFloatType
      : T.UnsignedByteType,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  });
  const camera = new T.CubeCamera(0.08, 85, target);
  camera.position.set(13, 2.1, -7);
  const auto = renderer.autoClear,
    shadows = renderer.shadowMap.autoUpdate;
  renderer.autoClear = true;
  renderer.shadowMap.autoUpdate = false;
  try {
    camera.update(renderer, world);
  } finally {
    renderer.autoClear = auto;
    renderer.shadowMap.autoUpdate = shadows;
  }
  reflection.value = target.texture;
  captured.value = true;
}
export function hallUniforms(shader) {
  Object.assign(shader.uniforms, {
    hallGrid: { value: probes },
    hallChart: { value: charts },
    hallCube: reflection,
    hallReady: captured,
  });
}
export const hallFunctions = `
uniform highp sampler3D hallGrid;
uniform sampler2D hallChart;
uniform samplerCube hallCube;
uniform bool hallReady;
float hallBlend(vec3 p){
 vec3 d=abs(p-vec3(13.,5.,-7.))-vec3(6.5,5.8,6.);
 return 1.-smoothstep(-.72,.84,max(max(d.x,d.z),d.y));
}
vec3 lobe(vec3 q,float slice){
 q.z=(q.z+slice)/6.;
 vec3 c=texture(hallGrid,q).rgb;
 return c*c*2.;
}
vec3 hallIrradiance(vec3 p,vec3 n){
 vec3 q=clamp((p+n*.19-vec3(5.,0.,-15.))/vec3(16.,11.2,16.),.019,.981);
 vec3 sides=step(n,vec3(0.));
 vec3 w=n*n;
 return w.x*lobe(q,sides.x)+w.y*lobe(q,2.+sides.y)+w.z*lobe(q,4.+sides.z);
}
vec3 hallReflection(vec3 p,vec3 v,vec3 n,float rough){
 vec3 r=reflect(-v,n);
 vec3 center=vec3(13.,2.1,-7.);
 vec3 safe=mix(vec3(-1.),vec3(1.),step(vec3(0.),r))*max(abs(r),vec3(.0001));
 vec3 sides=mix(vec3(6.5,0.,-13.),vec3(19.5,10.8,-1.),step(vec3(0.),r));
 vec3 t=(sides-p)/safe;
 vec3 projected=p-center+r*max(0.,min(min(t.x,t.y),t.z));
 return textureLod(hallCube,projected,clamp(rough*8.2-.5,0.,7.)).rgb;
}
`;
export const hallLighting = `
 float roomWeight=hallBlend(lightPosition);
 if(roomWeight>.001){
   vec3 p=lightPosition;
   vec3 N=nGrid;
   vec3 indirect=hallIrradiance(p,N);
   vec2 atlasUV=vec2(0.);
   float chart=0.;
   if(abs(p.y)<.012&&N.y>.64){
      atlasUV=p.xz-vec2(5.,-15.);chart=1.;
   }else if(p.y<4.32){
      if(abs(abs(p.z+7.)-5.68)<.016&&abs(N.z)>.85){
         atlasUV=vec2(p.x-5.,16.+(N.z>0.?0.:4.8)+p.y);chart=1.;
      }else if(abs(abs(p.x-13.)-6.18)<.016&&abs(N.x)>.85){
         atlasUV=vec2(p.z+15.,25.6+(N.x>0.?0.:4.8)+p.y);chart=1.;
      }
   }
   if(chart>0.){
     vec3 light=texture2D(hallChart,atlasUV/vec2(16.,35.2)).rgb;
     indirect=mix(indirect,light*light*2.,.84);
   }
   // The blue work light under the west lintel and the amber service
   // strip are finite emitters. Estimate their closest point on the tube.
   vec3 lamp=vec3(6.5,3.61,clamp(p.z,-8.92,-5.08))-p;
   vec3 strip=vec3(clamp(p.x,11.58,14.42),5.48,-3.88)-p;
   float cool=(1.-smoothstep(3.55,3.75,p.y))*max(dot(N,normalize(lamp)),0.)/(1.+dot(lamp,lamp));
   float warm=max(dot(N,normalize(strip)),0.)/(1.+dot(strip,strip));
   indirect+=(vec3(.55,1.52,2.1)*cool+vec3(1.7,.74,.28)*warm)*smoothstep(.1,.65,p.y+.25);
   // Increase the direct-to-bounce ratio in the sheltered hall.
   reflectedLight.directDiffuse*=1.+roomWeight*1.32;
   reflectedLight.directSpecular*=1.+roomWeight*.48;
   vec3 diffuse=material.diffuseContribution*(indirect*.93+vec3(.046,.054,.072));
   reflectedLight.indirectDiffuse=mix(reflectedLight.indirectDiffuse,diffuse,roomWeight);
   if(hallReady && material.roughness<.92){
     vec3 V=normalize(cameraPosition-p);
     vec3 spec=hallReflection(p,V,N,material.roughness);
     vec3 R=reflect(-V,N);
     float spread=mix(120.,6.,material.roughness);
     spec+=vec3(1.1,2.3,3.)*pow(max(dot(R,normalize(lamp)),0.),spread)*cool*10.;
     spec+=vec3(3.,1.5,.51)*pow(max(dot(R,normalize(strip)),0.),spread)*warm*9.;
     float fres=pow(1.-clamp(dot(N,V),0.,1.),5.);
     vec3 f=mix(material.specularColor,vec3(.72),fres*(1.-material.roughness));
     reflectedLight.indirectSpecular=mix(reflectedLight.indirectSpecular,spec*f*.73,roomWeight*(1.-smoothstep(.66,.92,material.roughness)));
   }else reflectedLight.indirectSpecular*=1.-.64*roomWeight;
 }`;

// Sample the same bake for the view-space weapon lights, including when
// the player straddles the boundary between two baked cells.
const scaled = new T.Color(),
  sample = new T.Color(),
  up = new T.Color(),
  down = new T.Color();
export function lightWeapon(hands, pos) {
  const strength =
    1 -
    T.MathUtils.smoothstep(
      Math.max(Math.abs(pos.x - 13) - 6.5, Math.abs(pos.z + 7) - 6),
      -0.7,
      0.8,
    );
  const [sun, fill] = hands.children;
  fill.color.setHex(0xc6dfff);
  fill.groundColor.setHex(0x928578);
  hands.environmentIntensity = 0.62;
  if (!strength) return;
  const x = (pos.x - 5) * 2.5 - 0.5,
    y = T.MathUtils.clamp(pos.y * 2.5 - 0.5, 0, 26.999),
    z = (pos.z + 15) * 2.5 - 0.5;
  const data = probes.image.data;
  let open = 0;
  up.setRGB(0, 0, 0);
  down.setRGB(0, 0, 0);
  for (let i = 0; i < 8; i++) {
    const ix = Math.floor(x) + (i & 1),
      iy = Math.max(0, Math.floor(y) + ((i >> 1) & 1)),
      iz = Math.floor(z) + (i >> 2);
    const weight =
      (1 - Math.abs(x - ix)) * (1 - Math.abs(y - iy)) * (1 - Math.abs(z - iz));
    for (let j = 0; j < 6; j++) {
      const a = 4 * (ix + 40 * (iy + 28 * (iz + 40 * j)));
      sample
        .setRGB(data[a] ** 2, data[a + 1] ** 2, data[a + 2] ** 2)
        .multiplyScalar(weight / 32400);
      up.add(
        scaled.copy(sample).multiplyScalar(j === 2 ? 1.6 : j === 3 ? 0 : 0.26),
      );
      down.add(
        scaled.copy(sample).multiplyScalar(j === 3 ? 1.6 : j === 2 ? 0 : 0.26),
      );
      open += (data[a + 3] * weight) / 1530;
    }
  }
  fill.color.lerp(up, strength);
  fill.groundColor.lerp(down, strength);
  sun.intensity = T.MathUtils.lerp(sun.intensity, 0.13 + open * 4.4, strength);
  hands.environmentIntensity = T.MathUtils.lerp(
    0.62,
    0.13 + 0.38 * up.g,
    strength,
  );
}
