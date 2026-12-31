import * as T from "three";
import { assetURL } from "../asset-url.js";
import { cloudCover } from "./daylight.js";
import { hallTransmission, projectFilm } from "./sun-film.js";
import { stations } from "./probe-atlas.js";
import { circuit, lightHands, loadWorklights, transferFunctions } from "./worklights.js";

// The volume stacks two six-lobe irradiance fields along Z. The 2D
// atlas contains both floor/wall charts above the yard contact field.
// Sharing these textures keeps the wet material within 16 samplers.
const cells = 40 * 28 * 240 * 4;
export const probes = new T.Data3DTexture(
  new Uint8Array(2 * cells),
  40,
  28,
  480,
);
export const sunDepth = new T.DataTexture(
  new Uint8Array(640 * 640 * 4),
  640,
  640,
);
export const charts = new T.DataTexture(
  new Uint8Array(544 * 768 * 4),
  544,
  768,
);
export const roomProbes = {
  turbine: { value: null },
  freight: { value: null },
  dock: { value: null },
  dispatch: { value: null },
};
const captured = { value: false };
export const equipmentLight = {
  powerProbe: { value: null },
  dockProbe: roomProbes.dock,
  eyeRotation: { value: new T.Matrix3() },
  shelter: { value: 0 },
  skyWarmth: { value: 0 },
};

// First-person glass is drawn in a camera-relative scene. Return the
// reflected ray to the map's axes before sampling the same baked radiance
// on both sides of a doorway. The hall cubes have twice the yard resolution.
export const opticReflection = `
  uniform samplerCube dockProbe, powerProbe;
  uniform mat3 eyeRotation;
  uniform float shelter;
  vec3 reflectedMap(vec3 incident, vec3 surfaceNormal, float mip) {
    vec3 dir = eyeRotation * reflect(incident, surfaceNormal);
    vec3 yard = textureLod(dockProbe, dir, mip).rgb;
    if (shelter <= .001) return yard;
    return mix(yard, textureLod(powerProbe, dir, mip + .13).rgb, shelter);
  }
`;

export async function loadHall() {
  const transfer = loadWorklights(charts);
  const files = await Promise.all(
    ["hall", "freight"].map(async (name, i) => {
      const response = await fetch(assetURL("/" + name + ".bin"));
      const bytes = new Uint8Array(await response.arrayBuffer());
      const end = cells + 160 * 352 * 4;
      if (!response.ok || bytes.length !== end + 640 * 640)
        throw Error("Invalid lighting for " + name);
      probes.image.data.set(bytes.subarray(0, cells), cells * i);
      return { chart: bytes.subarray(cells, end), depth: bytes.subarray(end) };
    }),
  );
  probes.minFilter = probes.magFilter = T.LinearFilter;
  probes.needsUpdate = true;
  await transfer;
  return files;
}

export function projectNorthLight(files, glass) {
  files.forEach(({ chart, depth }, bank) => {
    const film = projectFilm(depth, chart, glass, !!bank);
    for (let i = 0, j = 2 * bank; i < film.length; i += 2, j += 4) {
      sunDepth.image.data[j] = film[i];
      sunDepth.image.data[j + 1] = film[i + 1];
    }
    for (let y = 0; y < 352; y++)
      charts.image.data.set(
        chart.subarray(y * 640, (y + 1) * 640),
        y * 544 * 4 + bank * 640,
      );
  });
  sunDepth.needsUpdate = true;
  charts.needsUpdate = true;
}

export function captureHall(renderer, world, baked, samples = 1) {
  const targets = {};
  const auto = renderer.autoClear,
    shadows = renderer.shadowMap.autoUpdate;
  renderer.autoClear = true;
  renderer.shadowMap.autoUpdate = false;
  try {
    for (const [name, [x, y, z, size]] of Object.entries(stations)) {
      if (baked?.[name]) {
        renderer.initTexture(baked[name]);
        roomProbes[name].value = baked[name];
        continue;
      }
      const target = new T.WebGLCubeRenderTarget(size * samples, {
        type: renderer.extensions.has("EXT_color_buffer_float")
          ? T.HalfFloatType
          : T.UnsignedByteType,
        generateMipmaps: true,
        minFilter: T.LinearMipmapLinearFilter,
      });
      // The control room reflects out through all four walls. Start each
      // of those views just beyond its own roof, glass and mullions.
      const camera = new T.CubeCamera(
        name === "dispatch" ? 8.32 : 0.08,
        98,
        target,
      );
      camera.position.set(x, y, z);
      camera.update(renderer, world);
      roomProbes[name].value = target.texture;
      targets[name] = target;
    }
  } finally {
    renderer.autoClear = auto;
    renderer.shadowMap.autoUpdate = shadows;
  }
  equipmentLight.powerProbe.value = roomProbes.turbine.value;
  captured.value = true;
  return targets;
}
export function hallUniforms(shader) {
  Object.assign(shader.uniforms, {
    hallGrid: { value: probes },
    hallChart: { value: charts },
    hallCube: roomProbes.turbine,
    freightCube: roomProbes.freight,
    hallReady: captured,
    trackPower: circuit,
  });
}
// The yard camera and the first-person camera share the same six-lobe
// diffuse field, including the offset between Freight and Turbine.
export const hallField = `
uniform highp sampler3D hallGrid;
float hallBlend(vec3 p,vec3 halfSpan){
 vec3 d=abs(p-vec3(13.,halfSpan.y-.8,-7.))-halfSpan;
 return 1.-smoothstep(-.72,.84,max(max(d.x,d.z),d.y));
}
vec3 lobe(vec3 q,float slice){
 q.z=(q.z+slice)/12.;
 vec3 c=texture(hallGrid,q).rgb;
 return c*c*2.;
}
vec3 hallIrradiance(vec3 p,vec3 n,float bank){
 vec3 q=clamp((p+n*.19-vec3(5.,0.,-15.))/vec3(16.,11.2,16.),.019,.981);
 q.z+=6.*bank;
 vec3 sides=step(n,vec3(0.));
 vec3 w=n*n;
 return w.x*lobe(q,sides.x)+w.y*lobe(q,2.+sides.y)+w.z*lobe(q,4.+sides.z);
}
`;
export const hallFunctions = `
uniform sampler2D hallChart;
uniform samplerCube hallCube,freightCube;
uniform bool hallReady;
${transferFunctions}
${hallTransmission}
${hallField}
vec3 hallReflection(vec3 p,vec3 v,vec3 n,float rough,bool west){
 vec3 r=reflect(-v,n);
 vec3 center=west?vec3(13.69,2.14,-6.46):vec3(13.,2.1,-7.);
 vec3 safe=mix(vec3(-1.),vec3(1.),step(vec3(0.),r))*max(abs(r),vec3(.0001));
 vec3 sides=mix(west?vec3(7.,.0355,-13.5):vec3(6.5,0.,-13.),
                west?vec3(19.,9.,-.5):vec3(19.5,10.8,-1.),step(vec3(0.),r));
 vec3 t=(sides-p)/safe;
 vec3 projected=p-center+r*max(0.,min(min(t.x,t.y),t.z));
 float lod=clamp(rough*8.2-.5,0.,7.);
 return west?textureLod(freightCube,projected,lod).rgb:textureLod(hallCube,projected,lod).rgb;
}
`;
export const hallRegion = `
 bool west=lightPosition.x<0.;
 float bank=west?1.:0.;
 vec3 p=lightPosition+vec3(26.,0.,-10.)*bank;
 vec3 halfSpan=west?vec3(6.,4.9,6.5):vec3(6.5,5.8,6.);
 float roomWeight=hallBlend(p,halfSpan);
`;
export const hallLighting = `
 if(roomWeight>.001){
   vec3 N=nGrid;
   vec3 indirect=hallIrradiance(p,N,bank);
   #ifndef BR_OPERATOR
   vec2 atlasUV=vec2(0.);
   float chart=0.;
   if(abs(p.y-.0355*bank)<.012&&N.y>.64){
      atlasUV=p.xz-vec2(5.,-15.);chart=1.;
   }else if(p.y<4.32){
      if(abs(abs(p.z+7.)-halfSpan.z+.32)<.016&&abs(N.z)>.85){
         atlasUV=vec2(p.x-5.,16.+(N.z>0.?0.:4.8)+p.y);chart=1.;
      }else if(abs(abs(p.x-13.)-halfSpan.x+.32)<.016&&abs(N.x)>.85){
         atlasUV=vec2(p.z+15.,25.6+(N.x>0.?0.:4.8)+p.y);chart=1.;
      }
   }
   if(chart>0.){
     vec3 light=texture2D(hallChart,(atlasUV+vec2(bank*16.,0.))/vec2(54.4,76.8)).rgb;
     indirect=mix(indirect,light*light*2.,.84);
   }
   #endif
   // The blue work light under the west lintel and the amber service
   // strip are finite emitters. Estimate their closest point on the tube.
   vec3 lamp=vec3(6.5,3.61,clamp(p.z,-8.92,-5.08))-p;
   vec3 strip=vec3(clamp(p.x,11.58,14.42),5.48,-3.88)-p;
   if(west){
     float station=clamp(floor(.5+(p.z+7.)/3.25),-1.,1.);
     lamp=vec3(clamp(p.x,13.3,15.3),3.35+.26*abs(station),-7.+3.25*station)-p;
     strip=vec3(18.86,3.54,clamp(p.z,-8.92,-5.08))-p;
   }
   float cool=(1.-smoothstep(3.55,3.75,p.y))*max(dot(N,normalize(lamp)),0.)/(1.+dot(lamp,lamp));
   float warm=max(dot(N,normalize(strip)),0.)/(1.+dot(strip,strip));
   vec3 V=normalize(cameraPosition-lightPosition);
   vec3 R=reflect(-V,N);
   float spread=mix(120.,6.,material.roughness);
   float highlight=0.;
   bool tracked=west && trackPower.x>=0.;
   if(tracked && lightPosition.y<5.2){
     vec3 shadow,returned;
     workField(lightPosition,N,shadow,returned);
     indirect+=returned;
     if(lightPosition.y<3.614){
       vec2 tubes=shadow.x*tubeResponse(vec3(-11.7,3.614,-.25)-lightPosition,N,R,spread)
                 +shadow.y*tubeResponse(vec3(-11.7,3.354,2.926)-lightPosition,N,R,spread)
                 +shadow.z*tubeResponse(vec3(-11.7,3.614,6.25)-lightPosition,N,R,spread);
       indirect+=vec3(1.18,2.38,3.04)*tubes.x;
       highlight=tubes.y;
     }
     cool=0.;
   }
   // Warm return from the inspection rail and the north window just
   // above it. A large source leaves a soft edge along cylindrical steel.
   vec3 window=vec3(clamp(p.x,9.3,17.1),6.8-1.1*bank,-12.82-.5*bank)-p;
   float highLight=max(0.,dot(N,normalize(window)))*smoothstep(2.,6.2,p.y);
   indirect+=vec3(.196,.155,.091)*highLight;
   indirect+=(vec3(.55,1.52,2.1)*cool+vec3(1.7,.74,.28)*warm)*smoothstep(.1,.65,p.y+.25);
   // Increase the direct-to-bounce ratio in the sheltered hall.
   float passage=northLight(p,bank);
   reflectedLight.directDiffuse*=mix(1.,1.24+1.33*passage,roomWeight);
   reflectedLight.directSpecular*=mix(1.,.72+1.03*passage,roomWeight);
   vec3 diffuse=material.diffuseContribution*(indirect*.93+vec3(.046,.054,.072));
   reflectedLight.indirectDiffuse=mix(reflectedLight.indirectDiffuse,diffuse,roomWeight);
   // The roughest surfaces see broad room radiance. Fade to the local
   // reflection as a surface becomes smooth enough to resolve it. Keep
   // this blend continuous at roomWeight=1, where the sky fetch stops.
   vec3 localSpec=.12*indirect*material.specularColor;
   if(hallReady && material.roughness<.92){
     // p is in the shared probe coordinates. The eye is in world space.
     vec3 spec=hallReflection(p,V,N,material.roughness,west);
     float width=pow(max(0.,dot(R,normalize(window))),mix(19.,5.,material.roughness));
     spec+=vec3(1.92,1.42,.84)*width;
     #ifndef BR_OPERATOR
     // Red-painted service fittings also catch the long gallery strip.
     vec3 indoor=west?vec3(clamp(p.x,11.6,14.4),5.56,p.z<-7.?-10.38:-3.62)-p:
                      vec3(15.32,4.23,clamp(p.z,-11.,-2.6))-p;
     float catchLight=pow(max(0.,dot(R,normalize(indoor))),mix(83.,9.,material.roughness));
     spec+=vec3(3.43,2.77,2.21)*catchLight/(1.+.21*dot(indoor,indoor));
     #endif
     if(!tracked)highlight=pow(max(dot(R,normalize(lamp)),0.),spread)*cool;
     spec+=vec3(1.1,2.3,3.)*highlight*10.;
     spec+=vec3(3.,1.5,.51)*pow(max(dot(R,normalize(strip)),0.),spread)*warm*9.;
     float fres=pow(1.-clamp(dot(N,V),0.,1.),5.);
     vec3 f=mix(material.specularColor,vec3(.72),fres*(1.-material.roughness));
     localSpec=mix(spec*f*.97,localSpec,smoothstep(.66,.92,material.roughness));
   }
   if(hallReady) reflectedLight.indirectSpecular=mix(reflectedLight.indirectSpecular,localSpec,roomWeight);
   else reflectedLight.indirectSpecular*=1.-.64*roomWeight;
 }`;

// Sample the same bake for the view-space weapon lights, including when
// the player straddles the boundary between two baked cells.
const scaled = new T.Color(),
  sample = new T.Color(),
  up = new T.Color(),
  down = new T.Color();
// Sample the same half-metre cells as the outdoor shader. Interpolate
// visibility as well as bounced light so the rifle crosses shade with us.
const exterior = new T.Color();
function yardLight(grid, pos) {
  const x = T.MathUtils.clamp((pos.x + 35) * 2 - 0.5, 0, 134.999);
  const y = T.MathUtils.clamp(pos.y * 2 - 0.5, 0, 22.999);
  const z = T.MathUtils.clamp((pos.z + 26) * 2 - 0.5, 0, 102.999);
  exterior.setRGB(0, 0, 0);
  let direct = 0;
  for (let i = 0; i < 8; i++) {
    const a = Math.floor(x) + (i & 1),
      b = Math.floor(y) + ((i >> 1) & 1),
      c = Math.floor(z) + (i >> 2);
    const weight =
      (1 - Math.abs(x - a)) * (1 - Math.abs(y - b)) * (1 - Math.abs(z - c));
    const offset = 4 * (a + 136 * (b + 24 * c));
    exterior.r += (grid[offset] ** 2 * weight) / 32400;
    exterior.g += (grid[offset + 1] ** 2 * weight) / 32400;
    exterior.b += (grid[offset + 2] ** 2 * weight) / 32400;
    direct += (weight * grid[offset + 3]) / 255;
  }
  return direct;
}
export function lightWeapon(hands, camera, lightGrid) {
  const pos = camera.position;
  const west = pos.x < 0;
  const dx = pos.x + (west ? 13 : -13),
    dz = pos.z + (west ? -3 : 7);
  const strength =
    1 -
    T.MathUtils.smoothstep(
      Math.max(
        Math.abs(dx) - (west ? 6 : 6.5),
        Math.abs(dz) - (west ? 6.5 : 6),
      ),
      -0.7,
      0.8,
    );
  const [sun, fill] = hands.children;
  // The weapon scene is camera-relative. The sky hemisphere stays above
  // the yard, including when aiming up, sliding or leaning into a turn.
  fill.position.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
  const visibility = yardLight(lightGrid.image.data, pos);
  const cover = cloudCover(pos);
  equipmentLight.eyeRotation.value.setFromMatrix4(camera.matrixWorld);
  equipmentLight.shelter.value = strength;
  equipmentLight.powerProbe.value = west
    ? roomProbes.freight.value
    : roomProbes.turbine.value;
  equipmentLight.skyWarmth.value =
    (1 - strength) * (1 - cover) * (0.43 + 0.57 * visibility);
  const solar = 4.35 * (1 - 0.89 * cover);
  sun.intensity = 0.12 + solar * visibility;
  fill.color.setHex(0x7d8c99).add(sample.copy(exterior).multiplyScalar(0.82));
  fill.groundColor
    .setHex(0x584e42)
    .add(sample.copy(exterior).multiplyScalar(0.29));
  fill.color.multiplyScalar(1 - 0.17 * cover);
  fill.groundColor.multiplyScalar(1 - 0.29 * cover);
  hands.environmentIntensity = 0.195 + 0.33 * Math.min(1, exterior.g);
  if (!strength) return solar;
  const x = (dx + 8) * 2.5 - 0.5,
    y = T.MathUtils.clamp(pos.y * 2.5 - 0.5, 0, 26.999),
    z = (dz + 8) * 2.5 - 0.5;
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
      const a = (west ? cells : 0) + 4 * (ix + 40 * (iy + 28 * (iz + 40 * j)));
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
  if(west)lightHands(pos, up, down);
  fill.color.lerp(up, strength);
  fill.groundColor.lerp(down, strength);
  sun.intensity = T.MathUtils.lerp(sun.intensity, 0.13 + open * 4.4, strength);
  hands.environmentIntensity = T.MathUtils.lerp(
    hands.environmentIntensity,
    0.13 + 0.38 * up.g,
    strength,
  );
  // The north glazing transmits part of the unoccluded daylight.
  return T.MathUtils.lerp(solar, 3.25, strength);
}
