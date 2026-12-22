import * as T from "three";
import { sunlight } from "./daylight.js";
import { sunDepth } from "./hall-light.js";

// Small seamless scalar volume shared by the steam returns and lit air.
// Each octave is periodic on a power-of-two lattice, and is interpolated
// only once at startup. Texels are trilinearly filtered by the GPU.
function airTexture() {
  const size = 64,
    count = size ** 3;
  const density = new Float32Array(count);
  let seed = 3814;
  for (let n = 4; n <= 32; n *= 2) {
    const field = new Float32Array(n * n * n);
    for (let i = 0; i < field.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      field[i] = (seed / 4294967296 - 0.5) * Math.pow(4 / n, 0.77);
    }
    const scale = n / size,
      mask = n - 1;
    const curve = (x) => x * x * (3 - 2 * x);
    let at = 0;
    for (let z = 0; z < size; z++)
      for (let y = 0; y < size; y++) {
        const v = y * scale,
          w = z * scale;
        const row = n * Math.floor(v),
          end = n * ((Math.floor(v) + 1) & mask);
        const slice = n * n * Math.floor(w),
          next = n * n * ((Math.floor(w) + 1) & mask);
        const j = curve(v % 1),
          k = curve(w % 1);
        const col = (x) =>
          (field[x + row + slice] * (1 - j) + field[x + end + slice] * j) *
            (1 - k) +
          (field[x + row + next] * (1 - j) + field[x + end + next] * j) * k;
        for (let x = 0; x < size; x++) {
          const u = x * scale,
            a = Math.floor(u),
            f = curve(u % 1);
          density[at++] += col(a) * (1 - f) + col((a + 1) & mask) * f;
        }
      }
  }
  const bytes = new Uint8Array(count);
  for (let i = 0; i < count; i++)
    bytes[i] = Math.round(
      255 * T.MathUtils.clamp(0.5 + density[i] * 0.91, 0, 1),
    );
  const tex = new T.Data3DTexture(bytes, size, size, size);
  tex.format = T.RedFormat;
  tex.wrapR = tex.wrapT = tex.wrapS = T.RepeatWrapping;
  tex.magFilter = tex.minFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
export const currents = airTexture();

// Small volumes, attached to real bleed valves. Only the screen-space
// bounds of the jets run the density integral. No billboard intersections.
export const vents = [
  [17.12, 4.87, -7.12],
  [17.12, 4.87, -10.65],
  [10.26, 3.98, -10.35],
];
export const freightVents = [
  [-16.014, 3.187, 1.77],
  [-7.963, 3.193, -1.4],
];
export function returnVapour(world) {
  const age = { value: 0 };
  const material = new T.ShaderMaterial({
    name: "Blowdown / water vapour",
    transparent: true,
    depthWrite: false,
    uniforms: {
      age,
      solar: { value: sunlight },
      depthAlongSun: { value: sunDepth },
      flow: { value: currents },
    },
    vertexShader: `
    varying vec3 origin,point,signs;
    void main(){
       origin=instanceMatrix[3].xyz;
       signs=vec3(instanceMatrix[0].x,1.,instanceMatrix[2].z);
       point=position;
       gl_Position=projectionMatrix*viewMatrix*vec4(point*signs+origin,1.);
    }`,
    fragmentShader: `
    varying vec3 origin,point,signs;
    uniform highp sampler3D flow;
    uniform sampler2D depthAlongSun;
    uniform float age;
    uniform vec3 solar;
    void main(){
       bool west=origin.x<0.;
       vec3 look=normalize(origin+signs*point-cameraPosition);
       vec3 ray=look*signs;
       vec3 s=step(vec3(0.),ray);
       vec3 limit=mix(vec3(-1.51,0.,-.73),vec3(.49,1.77,.73),s);
       vec3 d=abs(limit-point)/max(abs(ray),vec3(.00001));
       float ds=min(d.x,min(d.y,d.z))*.0625;
       float total=0.;
       vec3 light=vec3(0.);
       float t=age+origin.z*1.72;
       float pulse=smoothstep(-.86,.79,sin(t*.93)+.59*sin(t*1.83));
       vec3 at=point+ray*(.49*ds);
       float forward=.48+1.4*pow(max(0.,dot(look,solar)),5.);
       for(int i=0;i<16;++i){
         float h=at.y;
         vec3 wind=at*vec3(.46,.29,.45)+vec3(.096*t,-.12*t,.8);
         float billow=textureLod(flow,wind*.84,0.).x;
         vec2 drift=vec2(west?-.62:-.37,.07)*h+vec2(-.133*h*h,0.);
         drift+=h*vec2(.55*(billow-.5),.102*sin(4.7*h-1.6*t));
         vec2 r=(at.xz-drift)/(.048+.311*h);
         float envelope=exp(-dot(r,r)*(west?1.27:1.62))*(1.-smoothstep(.68,west?1.44:1.67,h));
         if(envelope>.004){
           float curl=textureLod(flow,wind*2.52+billow*.16,0.).r;
           float density=smoothstep(.27,.817,.43*billow+.57*curl+.067*pulse+(west?.056:0.));
           float opacity=(1.-total)*(1.-exp(-ds*envelope*density*(1.38+2.4*pulse)/(.54+h)));
           vec3 p=origin+signs*at;
           if(west)p+=vec3(26.,0.,-10.);
           vec2 st=(p.xy-solar.xy*((p.z+7.)/solar.z)-vec2(13.,5.))/22.+.5;
           vec4 field=textureLod(depthAlongSun,st,0.);
           vec2 north=west?field.ba:field.rg;
           float z=north.r*16.-15.;
           float direct=smoothstep(-.07,.09,z-p.z)*forward*north.g;
           light+=opacity*(vec3(.19,.198,.208)+vec3(.79,.626,.391)*direct);
           total+=opacity;
         }
         at+=ray*ds;
       }
       if(total<.003)discard;
       gl_FragColor=vec4(light/total,min(.72,total));
       #include <tonemapping_fragment>
       #include <colorspace_fragment>
    }`,
  });
  const outlets = [...vents, ...freightVents];
  const jets = new T.InstancedMesh(
    new T.BoxGeometry(2, 1.77, 1.46).translate(-0.51, 0.885, 0),
    material,
    outlets.length,
  );
  const transform = new T.Matrix4();
  outlets.forEach(([x, y, z], i) => {
    const side = x < -13 ? -1 : 1;
    jets.setMatrixAt(
      i,
      transform.makeScale(side, 1, side).setPosition(x, y, z),
    );
  });
  jets.name = "Safety vents";
  jets.raycast = () => {};
  world.add(jets);
  return (t) => {
    age.value = t;
  };
}
