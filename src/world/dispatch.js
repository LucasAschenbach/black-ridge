import * as T from "three";
import { sunlight } from "../render/daylight.js";
import { roomProbes } from "../render/hall-light.js";
import { paneIDGLSL } from "../render/sun-film.js";

// One cabinet of smoked laminated panels. The reflected direction moves
// with the eye. Each light has its own slight pitch, bowed seals and salt
// streaks, but all four faces see the same mountains, stacks and sheds.
function controlRoom(rain) {
  return new T.ShaderMaterial({
    name: "Dispatch / smoked observation glass",
    uniforms: {
      viewOutside: roomProbes.dispatch,
      rain: { value: rain },
      solar: { value: sunlight },
    },
    vertexShader: `
    varying vec3 p,n;
    void main(){
      p=(modelMatrix*vec4(position,1.)).xyz;
      n=normal;
      gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
    }`,
    fragmentShader: `
    varying vec3 p,n;
    uniform samplerCube viewOutside;
    uniform sampler2D rain;
    uniform vec3 solar;
    ${paneIDGLSL}
    void main(){
      bool side=abs(n.x)>.5;
      vec2 m=vec2(side?p.z+23.:p.x+14.,p.y-7.11);
      vec2 span=vec2(1.6,2.388);
      vec2 q=m/span;
      vec2 d=min(fract(q),1.-fract(q))*span;
      float div=min(d.x,d.y);
      float seed=paneID(floor(q)+vec2(8.,4.));
      vec2 uv=m*vec2(.638,.457);
      vec3 fine=texture2D(rain,uv).rgb;
      vec3 haze=texture2D(rain,uv*vec2(.463,.28)).rgb;
      float dirt=clamp(.24*fine.g+.42*fine.r+.34*haze.r,0.,1.);
      float rust=smoothstep(.57,.84,dirt+.25*exp(-5.*d.x)+.23*exp(-6.*d.y));
      float crust=exp(-19.*div);
      vec3 V=normalize(cameraPosition-p);
      float incidence=max(dot(V,n),.0);
      vec3 tangent=side?vec3(0.,0.,1.):vec3(1.,0.,0.);
      vec2 bow=(fract(q)-.5)*(.006+.019*crust);
      vec2 level=.002*(fine.rg-.5)+.0023*(haze.yz-.5);
      vec2 tilt=bow+level+.005*vec2(seed-.5,sin(seed*61.));
      vec3 normal=normalize(n+tangent*tilt.x+vec3(0.,tilt.y,0.));
      vec3 R=reflect(-V,normal);
      float rough=.008+.86*rust+.138*dirt;
      vec3 reflected=textureLod(viewOutside,R,rough).rgb;
      float grazing=pow(1.-incidence,4.);
      vec3 tint=vec3(.002,.004,.007)*(.61+seed*.71);
      // Smoked panes absorb more of the dim valley than the bright snow.
      vec3 light=reflected*vec3(.242,.312,.362)*(.905+.18*seed+.52*grazing);
      light*=mix(.25,1.42,smoothstep(.061,.244,dot(reflected,vec3(.22,.7,.08))));
      // The second reflection is displaced inward by the thickness of
      // the glass. Its tint is easiest to see against a bright skyline.
      light+=textureLod(viewOutside,R-normal*.017,rough+1.).rgb*vec3(.019,.026,.024);
      vec3 col=tint+light*(1.-.49*rust);
      float streak=.58*rust+.42*smoothstep(.54,.77,dirt);
      col+=vec3(.011,.014,.013)*streak*(.32+.67*seed);
      col*=1.-.61*crust;
      float rim=1.-smoothstep(.047,.064,d.x);
      float lip=1.-smoothstep(.063,.081,d.y);
      col+=vec3(.75,.49,.21)*pow(max(0.,dot(R,solar)),108.)*(.25+.8*streak);
      col*=1.-.46*max(rim,lip);
      float fog=1.-exp(-.000049*dot(cameraPosition-p,cameraPosition-p));
      gl_FragColor=vec4(mix(col,vec3(.25,.3,.34),fog),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
}

// The service floor sits below a glazed monitor. Open roof lights over
// the central bays admit the real sun through the south-facing facade.
export function dispatch({
  world,
  yard,
  box,
  rod,
  metal,
  dark,
  sheet,
  steel,
  rain,
  label,
}) {
  const beam = (m, ...p) => box(yard, m, ...p);
  const pin = (a, b, r, m = metal) => rod(yard, m, a, b, r, 8);
  // Like the windows of a signal tower the panes lean outward, allowing
  // a clear view of the road below without reflecting the ceiling lights.
  const recessX = 0.213,
    recessZ = 0.38;
  const glazing = new T.BoxGeometry(15.99, 2.4, 7.99);
  const vertex = glazing.attributes.position;
  for (let i = 0; i < vertex.count; i++) {
    if (vertex.getY(i) > 0) continue;
    vertex.setX(i, vertex.getX(i) * (1 - recessX / 7.995));
    vertex.setZ(i, vertex.getZ(i) * (1 - recessZ / 3.995));
  }
  glazing.computeVertexNormals();
  const glass = new T.Mesh(glazing, controlRoom(rain));
  glass.name = "Dispatch / control room";
  glass.position.set(-6, 8.305, -19);
  world.add(glass);
  for (const z of [-15, -23]) {
    const face = z === -15 ? 1 : -1;
    for (const [y, height, depth] of [
      [7.055, 0.186, 0.23],
      [9.55, 0.18, 0.17],
      [9.83, 0.41, 0.13],
      [10.038, 0.081, 0.36],
    ])
      beam(y === 9.83 ? sheet : metal, -6, y, z, 16.18, height, depth);
    for (let i = 0; i <= 10; i++) {
      const x = -14 + i * 1.6;
      const sillX = x + ((5 - i) * recessX) / 5;
      pin([sillX, 7.08, z - face * recessZ], [x, 9.531, z], 0.068, dark);
      pin(
        [sillX, 7.08, z - face * (recessZ - 0.063)],
        [x, 9.531, z + face * 0.063],
        0.019,
        steel,
      );
      if (i % 2 === 0) {
        beam(metal, x, 9.805, z + face * 0.083, 0.12, 0.554, 0.061);
        beam(metal, sillX, 7.023, z - face * 0.185, 0.106, 0.251, 0.524);
      }
    }
    beam(steel, -6, 7.108, z - face * 0.164, 16.21, 0.04, 0.692);
    beam(dark, -6, 6.954, z + face * 0.042, 16.33, 0.034, 0.122);
    // Bolt-down roof edge guard, returned along both ends.
    for (let j = 0; j <= 8; j++) {
      const x = -13.92 + j * 1.98;
      beam(metal, x, 10.102, z - face * 0.092, 0.147, 0.05, 0.14);
      pin([x, 10.12, z - face * 0.092], [x, 10.884, z - face * 0.092], 0.033);
    }
    for (const y of [10.49, 10.856])
      pin([-13.962, y, z - face * 0.092], [1.962, y, z - face * 0.092], 0.025);
  }
  for (const x of [-14, 2]) {
    const face = x === 2 ? 1 : -1;
    for (let i = 0; i <= 5; i++) {
      const z = -23 + 1.6 * i;
      if (i && i < 5) {
        const sillZ = z + ((2.5 - i) * recessZ) / 2.5;
        pin([x - face * recessX, 7.08, sillZ], [x, 9.531, z], 0.068, dark);
        pin(
          [x - face * (recessX - 0.063), 7.08, sillZ],
          [x + face * 0.063, 9.531, z],
          0.019,
          steel,
        );
      }
      if (i && i < 5)
        pin([x - face * 0.075, 10.07, z], [x - face * 0.075, 10.887, z], 0.03);
    }
    for (const [y, h] of [
      [7.054, 0.185],
      [9.53, 0.14],
      [9.794, 0.49],
      [10.034, 0.093],
    ])
      beam(metal, x, y, -19, 0.23, h, 8.22);
    beam(steel, x - face * 0.087, 7.108, -19, 0.473, 0.04, 8.24);
    for (const y of [10.49, 10.856])
      pin([x - face * 0.075, y, -22.92], [x - face * 0.075, y, -15.08], 0.025);
    for (const z of [-15, -23]) {
      beam(metal, x, 3.54, z, 0.182, 7.18, 0.182);
      beam(dark, x + face * 0.07, 5.82, z, 0.146, 0.257, 0.219);
    }
    beam(metal, x - face * 0.112, 2.6, -14.92, 0.17, 5.2, 0.22);
  }
  // The roof is closed at both ends, with the old extract stack on a
  // solid curb. The narrow lights between the purlins let sun reach Freight.
  for (const x of [-12.24, 0.24]) beam(metal, x, 9.87, -19, 3.54, 0.24, 7.95);
  for (const z of [-22.42, -15.43]) beam(metal, -6, 9.87, z, 9.02, 0.24, 1.08);
  for (const x of [-10.44, -7.76, -5.08, -2.4]) {
    beam(dark, x, 9.854, -19, 0.09, 0.16, 6.65);
    beam(steel, x, 9.95, -19, 0.152, 0.04, 6.65);
  }
  beam(metal, -6, 4.75, -14.95, 16, 0.28, 0.08);
  label("01", -12.15, 3.1, -14.96, 3, 2.8, "#303b40");
}
