import { Color, MathUtils, Vector2 } from "three";
import { assetURL } from "../asset-url.js";

// Linear response of Freight's suspended bank. The two volumes occupy the
// unused 224x352 corner of hallChart. Wet materials already use 16 samplers.
// Each of the 20 height slices is a 40x40 XZ tile.
const side = 40,
  rows = 20,
  volume = side * side * rows * 4;
let samples;
export const tubeGlass = new Color(1, 1, 1);
export const circuit = { value: new Vector2(-1, 1) };

export function setFreightPower(power, bounce = 1) {
  const level = MathUtils.clamp(power, 0, 2);
  circuit.value.set(samples ? level : -1, MathUtils.clamp(bounce, 0, 1));
  tubeGlass.setScalar(samples ? 0.021 + 0.979 * level : 1);
}

export function installWorklights(data, atlas) {
  if (data.length !== volume * 2 || atlas.length !== 544 * 768 * 4)
    throw Error("Invalid Freight light transfer");
  for (let i = 0; i < rows * 2; i++) {
    const origin = 320 + side * ((i % 5) + 544 * Math.floor(i / 5));
    for (let z = 0; z < side; z++) {
      const a = 4 * side * (z + i * side);
      atlas.set(data.subarray(a, a + 4 * side), 4 * (origin + 544 * z));
    }
  }
  samples = data;
  setFreightPower(1);
}

export async function loadWorklights(charts) {
  try {
    const response = await fetch(assetURL("/ridge/freight-light.bin"));
    if (!response.ok) throw Error(response.statusText);
    installWorklights(
      new Uint8Array(await response.arrayBuffer()),
      charts.image.data,
    );
    charts.needsUpdate = true;
  } catch (error) {
    console.warn("Using the original Freight lighting", error);
  }
}

// Match the light seen by the world on the separate first-person camera.
// Use the field at the eye rather than following the weapon bob and recoil.
const scale = new Color(),
  tint = new Color(1.18, 2.38, 3.04),
  reflected = new Color();
const centers = [-0.25, 2.926, 6.25],
  offsets = [-0.57735, 0.57735];
const visibility = new Float64Array(3);
export function lightHands(pos, up, down) {
  const level = circuit.value.x;
  if (level <= 0 || pos.y > 5) return;
  const x = MathUtils.clamp((pos.x + 19.6) / 0.33 - 0.5, 0, 38.999);
  const y = MathUtils.clamp(pos.y * 4 - 0.5, 0, 18.999);
  const z = MathUtils.clamp((pos.z + 4.2) / 0.36 - 0.5, 0, 38.999);
  visibility.fill(0);
  reflected.setRGB(0, 0, 0);
  let high = 0,
    low = 0;
  for (let i = 0; i < 8; i++) {
    const u = Math.floor(x) + (i & 1),
      v = Math.floor(y) + ((i >> 1) & 1),
      w = Math.floor(z) + (i >> 2);
    const a = 4 * (u + 40 * (w + 40 * v));
    const k =
      ((1 - Math.abs(x - u)) * (1 - Math.abs(y - v)) * (1 - Math.abs(z - w))) /
      255;
    for (let j = 0; j < 3; j++) visibility[j] += k * samples[a + j];
    high += k * samples[a + 3];
    low += k * samples[a + volume + 3];
    reflected.r += k * samples[a + volume];
    reflected.g += k * samples[a + volume + 1];
    reflected.b += k * samples[a + volume + 2];
  }
  let cool = 0;
  for (let j = 0; j < 3; j++) {
    const dx = -11.7 - pos.x,
      dy = (j === 1 ? 3.354 : 3.614) - pos.y,
      dz = centers[j] - pos.z;
    for (const side of offsets) {
      const rr = (dx + side) ** 2 + dy * dy + dz * dz;
      const cosine = Math.max(0, dy) / Math.sqrt(Math.max(0.0001, rr));
      cool +=
        (0.5 *
          visibility[j] *
          (j === 1 ? 0.55 : 1) *
          cosine *
          Math.min(1, 4 * cosine) *
          (0.36 + 0.64 * cosine)) /
        (0.72 + rr);
    }
  }
  reflected.multiply(reflected).multiplyScalar(2 * level * circuit.value.y);
  down.add(scale.copy(reflected).multiplyScalar(low));
  up.add(scale.copy(reflected).multiplyScalar(high)).add(
    scale.copy(tint).multiplyScalar(cool * level),
  );
}

export const transferFunctions = `
uniform vec2 trackPower;
vec2 transferUV(vec2 cell, float y){
  return (vec2(320.,0.)+40.*vec2(mod(y,5.),floor(y/5.))+cell)/vec2(544.,768.);
}
void workField(vec3 point, vec3 N, out vec3 shadow, out vec3 returned){
  vec3 p=point+N*.114;
  vec2 cell=clamp((p.xz+vec2(19.6,4.2))/vec2(.33,.36),vec2(.5),vec2(39.5));
  float y=clamp(p.y*4.-.5,0.,18.999);
  vec2 a=transferUV(cell,floor(y)),b=transferUV(cell,floor(y)+1.);
  vec2 shift=vec2(0.,160./768.);
  vec4 mask=mix(textureLod(hallChart,a,0.),textureLod(hallChart,b,0.),fract(y));
  vec4 bounce=mix(textureLod(hallChart,a+shift,0.),textureLod(hallChart,b+shift,0.),fract(y));
  shadow=mask.rgb*vec3(1.,.55,1.)*trackPower.x;
  float direction=mix(1.,4.*(N.y>0.?mask.a:bounce.a),abs(N.y));
  returned=.5*bounce.rgb*bounce.rgb*direction*trackPower.x*trackPower.y*(1.-smoothstep(4.,5.2,p.y));
}
float tubeSample(vec3 v,vec3 N){
  float rr=dot(v,v);
  float inv=inversesqrt(max(.0001,rr));
  float cosine=max(0.,v.y*inv);
  float beam=min(1.,4.*cosine)*(.36+.64*cosine);
  return max(0.,dot(N,v))*inv*beam/(.72+rr);
}
// Two-point Gauss quadrature along the diffuser. For a rough reflection,
// use the point of the tube closest to the reflected camera ray.
vec2 tubeResponse(vec3 center,vec3 N,vec3 R,float spread){
  vec3 dx=vec3(.57735,0.,0.);
  float light=(tubeSample(center-dx,N)+tubeSample(center+dx,N))*.5;
  float t=dot(R.yz,center.yz)/max(.001,dot(R.yz,R.yz));
  center.x+=clamp(R.x*max(t,0.)-center.x,-1.,1.);
  float alignment=clamp(dot(R,normalize(center)),0.,1.);
  return vec2(light,light*pow(alignment,spread));
}
`;
