import * as T from "three";
import { assetURL } from "../asset-url.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const beam = 0x41515a;
const bridgeWeb = 0x20313d;
const flange = 0x3a4b53;
const gear = 0x253035;
const hardware = 0x7d8177;
const yellow = 0xf0ac37;
const caution = 0xe7ac42;
const tote = 0x693b2c;
const rubber = 0x343932;
const up = new T.Vector3(0, 1, 0);

// Metre-scale grain persists across the long welded webs and the small brackets.
function steelMaterial(wear, relief, oxide) {
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    map: wear,
    normalMap: relief,
    normalScale: new T.Vector2(0.52, 0.52),
    roughness: 0.65,
    metalness: 0.43,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.gantryOxide = { value: oxide };
    shader.fragmentShader =
      "uniform sampler2D gantryOxide;\n" +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
        vec3 finish=texture2D(map,vMapUv).rgb;
        // Decode the shared sRGB oxide sample back to pigment strength.
        float trace=sqrt(texture2D(gantryOxide,vMapUv*vec2(1.7,.26)).g);
        float noise=sqrt(texture2D(gantryOxide,vMapUv*3.9).r);
        float scrape=smoothstep(.55,.78,finish.r*.58+noise*.58+.18*trace);
        float rust=smoothstep(.46,.79,finish.g*.28+noise*.45+trace*.63)*.72;
        float enamel=smoothstep(.08,.33,diffuseColor.r-diffuseColor.b);
        diffuseColor.rgb*=mix(.67,1.,enamel);
        diffuseColor.rgb*=clamp(.65+.57*finish.g-.23*trace,.46,1.1);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.155,.135,.108),scrape*.59);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.17,.081,.043)*(.76+.63*noise),rust*.76);
        `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
        float roughnessFactor=clamp(.54+.3*finish.b+rust*.22-scrape*.12,.44,.94);
        `,
        )
        .replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
           // Cloud shade over the distant rail yard. Reflective safety
           // paint on the ladders still picks up the low western light.
           reflectedLight.directSpecular *= .11+.53*enamel;
           reflectedLight.directDiffuse *= mix(vec3(.26,.39,.61),vec3(.87),enamel);
          `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
           // High steel above the cloud shadow picks up the late sun
           // across exposed edges, inspection ladders and the cab roof.
           float crest=smoothstep(11.,27.,lightPosition.y);
           vec3 ray=normalize(lightPosition-cameraPosition);
           float edge=pow(1.-clamp(dot(nGrid,-ray),0.,1.),3.);
           float lit=max(0.,dot(nGrid,normalize(vec3(.25,.49,-.88))));
           float ridge=(.69+.41*noise+.51*scrape)*(1.-.63*rust);
           outgoingLight+=crest*ridge*vec3(.95,.623,.315)*
                  (lit*(.047+.24*edge)+enamel*(.109+.32*lit));
           #include <opaque_fragment>
        `,
        );
  };
  moderateHaze(material);
  return material;
}

function moderateHaze(material) {
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <fog_fragment>",
      `#if defined(USE_FOG) && defined(FOG_EXP2)
        float distanceFog = 1. - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, distanceFog * .21);
      #else
        #include <fog_fragment>
      #endif`,
    );
  };
}

function fabrication(material) {
  const pieces = [];
  function part(geometry, color, point, rotation = null) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    if (rotation) g.applyQuaternion(rotation);
    g.translate(...point);
    const p = g.attributes.position,
      normal = g.attributes.normal,
      painted = new T.Color(color),
      rgb = new Float32Array(p.count * 3);
    const uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      painted.toArray(rgb, i * 3);
      if (Math.abs(normal.getY(i)) > 0.76)
        uv.setXY(i, p.getX(i) * 0.56, p.getZ(i) * 0.56);
      else
        uv.setXY(
          i,
          (Math.abs(normal.getX(i)) > 0.63 ? p.getZ(i) : p.getX(i)) * 0.56,
          p.getY(i) * 0.56,
        );
    }
    g.setAttribute("color", new T.BufferAttribute(rgb, 3));
    pieces.push(g);
  }
  function box(color, x, y, z, w, h, d, bevel = 0) {
    part(
      bevel >= 0.034 && Math.min(w, h, d) >= 0.095
        ? new RoundedBoxGeometry(w, h, d, 1, bevel)
        : new T.BoxGeometry(w, h, d),
      color,
      [x, y, z],
    );
  }
  function link(geometry, color, a, b) {
    const vector = new T.Vector3(...b).sub(new T.Vector3(...a));
    const q = new T.Quaternion().setFromUnitVectors(
      up,
      vector.clone().normalize(),
    );
    part(
      geometry(vector.length()),
      color,
      a.map((v, i) => (v + b[i]) / 2),
      q,
    );
  }
  function bar(color, a, b, w, d, bevel = 0) {
    link(
      (length) =>
        bevel >= 0.03
          ? new RoundedBoxGeometry(w, length, d, 1, bevel)
          : new T.BoxGeometry(w, length, d),
      color,
      a,
      b,
    );
  }
  function pipe(color, a, b, r, sides = 8) {
    link((length) => new T.CylinderGeometry(r, r, length, sides), color, a, b);
  }
  function column(color, a, b) {
    link(
      (length) => {
        const g = new RoundedBoxGeometry(1.22, length, 1.01, 1, 0.065);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const taper = 0.71 - (p.getY(i) * 0.44) / length;
          p.setX(i, p.getX(i) * taper);
          p.setZ(i, p.getZ(i) * taper);
        }
        return g;
      },
      color,
      a,
      b,
    );
  }
  function face(color, points) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(points.flat(), 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(8, 2));
    g.setIndex([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]);
    // Generate independent normals for the two faces of the formed steel.
    const facing = g.toNonIndexed();
    g.dispose();
    facing.computeVertexNormals();
    part(facing, color, [0, 0, 0]);
  }
  function finish(parent, name, castShadow = false) {
    const mesh = new T.Mesh(mergeGeometries(pieces), material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    for (const geometry of pieces) geometry.dispose();
  }
  return { box, bar, pipe, column, face, part, finish };
}

function bridgeName(root) {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 8;
  const mark = new Image();
  mark.src = assetURL("/ridge-mark.svg");
  const draw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (mark.complete && mark.naturalWidth)
      ctx.drawImage(mark, 137, 53, 160, 98);
    ctx.fillStyle = "#969a8d";
    ctx.font = '151px "Black Ridge Vector", sans-serif';
    ctx.fillText("BLACK RIDGE", 336, 166, 745);
    ctx.font = "700 141px sans-serif";
    ctx.fillText("BR-12", 1686, 166, 237);
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    let seed = 1207;
    const random = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < 5400; i++) {
      ctx.globalAlpha = 0.16 + random() * 0.77;
      ctx.fillRect(
        random() * 2048,
        random() * 256,
        1 + random() ** 3 * 7,
        1 + random() ** 3 * 8,
      );
    }
    ctx.restore();
    texture.needsUpdate = true;
  };
  draw();
  Promise.allSettled([
    mark.decode(),
    document.fonts.load('151px "Black Ridge Vector"'),
  ]).then(draw);
  const material = new T.MeshStandardMaterial({
    map: texture,
    roughness: 0.78,
    alphaToCoverage: true,
    alphaTest: 0.205,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  moderateHaze(material);
  const panels = [];
  for (const side of [-1, 1])
    panels.push(
      new T.PlaneGeometry(31.3, 1.89)
        .rotateY(side < 0 ? Math.PI : 0)
        .translate(0, 20.25, side * 2.178),
    );
  const signage = new T.Mesh(mergeGeometries(panels), material);
  for (const panel of panels) panel.dispose();
  signage.name = "Black Ridge and BR-12 lettering";
  signage.receiveShadow = true;
  root.add(signage);
}

function portal(parts) {
  const { box, bar, pipe, column } = parts;
  const interpolate = (a, b, f) =>
    a.map((v, i) => T.MathUtils.lerp(v, b[i], f));

  // Rail bogies and raking box columns leave a broad opening below the bridge.
  for (const end of [-1, 1]) {
    const u = end * 17.12;
    box(gear, u, -0.02, 0, 2.9, 0.29, 12.4, 0.06);
    for (const dx of [-0.62, 0.62])
      box(hardware, u + dx, 0.165, 0, 0.128, 0.11, 12.05);
    for (let j = -5; j <= 5; j++)
      box(flange, u, 0.105, j * 1.07, 2.27, 0.11, 0.22, 0.024);
    const legs = [];
    for (const side of [-1, 1]) {
      const foot = [u, 1.03, side * 4.12];
      const top = [end * 13.62, 19.02, side * 1.51];
      column(beam, foot, top);
      legs.push((y) => interpolate(foot, top, y));
      box(beam, u, 0.79, foot[2], 1.68, 0.62, 2.24, 0.064);
      box(gear, u, 1.11, foot[2], 1.48, 0.23, 1.52, 0.026);
      box(yellow, u, 0.66, foot[2] + side * 0.87, 1.62, 0.31, 0.49, 0.045);
      for (const dz of [-0.62, 0.62]) {
        pipe(
          gear,
          [u - 0.82, 0.45, foot[2] + dz],
          [u + 0.82, 0.45, foot[2] + dz],
          0.26,
          16,
        );
        for (const dx of [-0.83, 0.77])
          pipe(
            hardware,
            [u + dx, 0.45, foot[2] + dz],
            [u + dx + 0.063, 0.45, foot[2] + dz],
            0.112,
            10,
          );
      }
      box(beam, top[0], 18.86, top[2], 1.64, 0.8, 1.44, 0.065);
      box(flange, top[0], 19.18, top[2], 1.68, 0.15, 1.53, 0.027);
      for (const dx of [-0.56, 0.56])
        for (const dz of [-0.48, 0.48])
          pipe(
            hardware,
            [top[0] + dx, 19.18, top[2] + dz],
            [top[0] + dx, 19.31, top[2] + dz],
            0.075,
            6,
          );
      for (const t of [0.12, 0.32, 0.54, 0.74, 0.89]) {
        const [x, y, z] = interpolate(foot, top, t);
        box(flange, x, y, z, 1.15 - 0.39 * t, 0.17, 0.97 - 0.27 * t, 0.025);
      }
    }
    const [left, right] = legs;
    for (const t of [0.2, 0.43, 0.65, 0.85])
      bar(flange, left(t), right(t), 0.37, 0.28, 0.032);
    for (const t of [0.2, 0.43, 0.65]) {
      const a = left(t),
        b = right(t),
        c = left(t + 0.22),
        d = right(t + 0.22);
      bar(flange, a, d, 0.35, 0.29, 0.031);
      bar(beam, b, c, 0.28, 0.26, 0.025);
    }

    // Ladder stand-offs follow the front column up to a guarded maintenance deck.
    const nz = legs[1];
    const ladder = (t) => {
      const [x, y, z] = nz(t);
      return [x + end * 0.61, y, z + 0.38];
    };
    const lower = ladder(0.21),
      upper = ladder(1);
    upper[1] = 21.69;
    for (const dz of [-0.26, 0.26]) {
      pipe(
        caution,
        [lower[0], lower[1], lower[2] + dz],
        [upper[0], upper[1], upper[2] + dz],
        0.044,
      );
    }
    for (let i = 1; i < 50; i++) {
      const t = i / 50;
      const [x, y, z] = interpolate(lower, upper, t);
      pipe(hardware, [x, y, z - 0.26], [x, y, z + 0.26], 0.028, 6);
      if (i % 7 === 0) {
        const [attachX, , attachZ] = nz(Math.min(1, (y - 1.03) / 17.99));
        bar(
          gear,
          [x, y, z],
          [attachX + end * 0.32, y, attachZ + 0.17],
          0.082,
          0.086,
        );
        // The small hoop frames extend out from the post, clear of the rungs.
        const hoop = [];
        for (let j = 0; j <= 8; j++) {
          const a = (Math.PI * j) / 8;
          hoop.push(
            new T.Vector3(
              x + end * 0.39 * Math.sin(a),
              y,
              z - 0.29 * Math.cos(a),
            ),
          );
        }
        parts.part(
          new T.TubeGeometry(new T.CatmullRomCurve3(hoop), 10, 0.032, 6),
          yellow,
          [0, 0, 0],
        );
      }
    }
    for (const [t, r, zOff] of [
      [0.43, 0.69, 0.2],
      [0.84, 0.65, 0.26],
    ]) {
      const [x, y, z] = ladder(t);
      box(gear, x, y, z + zOff, r * 2, 0.13, 1.04, 0.035);
      for (const side of [-1, 1]) {
        const a = x + side * (r - 0.044);
        pipe(yellow, [a, y + 0.02, z - 0.24], [a, y + 1.08, z - 0.24], 0.036);
        pipe(yellow, [a, y + 0.02, z + 0.68], [a, y + 1.08, z + 0.68], 0.036);
        for (const h of [0.56, 1.075])
          pipe(yellow, [a, y + h, z - 0.24], [a, y + h, z + 0.68], 0.029);
      }
      pipe(
        yellow,
        [x - r + 0.02, y + 1.08, z + 0.67],
        [x + r - 0.02, y + 1.08, z + 0.67],
        0.035,
      );
    }
  }

  // Twin welded girders. The trolley runs on rails between their upper flanges.
  for (const side of [-1, 1]) {
    const z = side * 1.58;
    box(bridgeWeb, 0, 20.19, z, 31.58, 2.48, 1.188, 0.072);
    for (const y of [18.96, 21.42])
      box(flange, 0, y, z, 31.72, 0.193, 1.34, 0.032);
    box(gear, 0, 21.54, side * 1.37, 30.93, 0.12, 0.22);
    box(hardware, 0, 21.625, side * 1.37, 30.94, 0.065, 0.126);
    for (let i = -7; i <= 7; i++) {
      const u = i * 2.05;
      // Narrow web stiffeners appear between the sign areas.
      box(flange, u, 20.15, z - side * 0.606, 0.104, 2.29, 0.07);
      if (i % 3 === 0 || Math.abs(i) > 5)
        box(bridgeWeb, u + 0.37, 20.13, z + side * 0.592, 0.14, 2.21, 0.026);
      for (const y of [19.25, 21.14])
        pipe(
          hardware,
          [u + 0.16, y, z + side * 0.595],
          [u + 0.16, y, z + side * 0.626],
          0.037,
          6,
        );
    }
    for (const end of [-1, 1]) {
      const x = end * 15.43;
      box(gear, x, 20.17, z, 0.47, 2.48, 1.26, 0.037);
      box(yellow, end * 14.81, 21.68, side * 1.37, 0.22, 0.239, 0.34, 0.021);
    }
  }
  for (const end of [-1, 1])
    box(gear, end * 15.42, 20.21, 0, 0.93, 2.28, 4.15, 0.056);
  for (const x of [-12.2, -8.13, -4.06, 0, 4.06, 8.13, 12.2])
    box(flange, x, 21.07, 0, 0.185, 0.53, 2.86, 0.021);

  // Catwalks stand out from the webs, with kick plates and braces underneath.
  for (const side of [-1, 1]) {
    const z = side * 2.46,
      outer = side * 2.81;
    box(gear, 0, 21.535, z, 31.81, 0.105, 0.745);
    box(yellow, 0, 21.647, outer, 31.79, 0.151, 0.043);
    for (const y of [22.05, 22.56])
      pipe(caution, [-15.87, y, outer], [15.87, y, outer], 0.048);
    for (let i = -12; i <= 12; i++) {
      const x = i * 1.32;
      pipe(yellow, [x, 21.56, outer], [x, 22.58, outer], 0.044, 6);
      if (i % 2 === 0)
        bar(flange, [x, 20.81, side * 2.13], [x, 21.49, outer], 0.091, 0.104);
    }
    for (const end of [-1, 1]) {
      const x = end * 15.86;
      for (const y of [22.05, 22.56])
        pipe(yellow, [x, y, side * 0.66], [x, y, outer], 0.04);
      box(gear, end * 15.19, 21.97, side * 2.15, 0.88, 0.85, 0.68, 0.04);
      box(yellow, end * 15.19, 22.39, side * 2.15, 0.92, 0.08, 0.72, 0.024);
    }
  }
}

function travellingRig(root, steel) {
  const frame = new T.Group();
  frame.name = "BR-12 travelling trolley";
  root.add(frame);
  const body = fabrication(steel);
  const { box, bar, pipe } = body;
  box(gear, 0, 22.08, 0, 4.17, 0.36, 3.28, 0.057);
  for (const side of [-1, 1]) {
    box(yellow, 0, 22.12, side * 1.46, 4.35, 0.55, 0.43, 0.034);
    for (const u of [-1.46, 1.46]) {
      pipe(gear, [u, 21.91, side * 1.12], [u, 21.91, side * 1.65], 0.255, 16);
      pipe(
        hardware,
        [u, 21.91, side * 1.46],
        [u, 21.91, side * 1.69],
        0.092,
        10,
      );
    }
    for (const x of [-1.98, 0, 1.98])
      pipe(yellow, [x, 22.26, side * 1.69], [x, 23.17, side * 1.69], 0.038);
    for (const y of [22.69, 23.18])
      pipe(caution, [-2.02, y, side * 1.69], [2.02, y, side * 1.69], 0.035);
  }
  // Motor, gearbox and layered winding drum.
  box(beam, 0.63, 22.5, 0.02, 1.36, 0.76, 1.34, 0.065);
  box(yellow, 0.64, 22.91, 0.02, 1.42, 0.1, 1.39, 0.035);
  box(gear, 0.72, 23.21, 0.01, 1.18, 0.64, 1.07, 0.056);
  box(yellow, 0.72, 23.55, 0.01, 1.25, 0.12, 1.13, 0.036);
  for (const k of [-1, 1])
    bar(
      flange,
      [0.72 + k * 0.43, 22.79, 0.54],
      [0.72 + k * 0.43, 23.4, 0.57],
      0.095,
      0.095,
    );
  pipe(gear, [-1.44, 22.58, 0.02], [0.03, 22.58, 0.02], 0.32, 20);
  for (const x of [-1.38, -0.08])
    pipe(yellow, [x, 22.58, 0.02], [x + 0.11, 22.58, 0.02], 0.395, 20);
  for (let i = 0; i < 14; i++)
    pipe(
      hardware,
      [-1.18 + i * 0.071, 22.58, 0.02],
      [-1.154 + i * 0.071, 22.58, 0.02],
      0.331,
      12,
    );
  box(gear, 1.45, 22.61, -0.44, 0.59, 0.67, 0.8, 0.045);
  for (let i = 0; i < 6; i++)
    box(gear, 1.45, 22.53 + i * 0.057, -0.859, 0.52, 0.019, 0.093);
  // The operator's cab sits on cantilever brackets beside the main winch.
  const cabX = -0.63,
    cabZ = 1.87;
  for (const x of [cabX - 0.79, cabX + 0.79]) {
    bar(flange, [x, 22.13, 0.93], [x, 22.37, 2.56], 0.149, 0.154);
    bar(gear, [x, 21.83, 1.05], [x, 22.35, 2.51], 0.117, 0.128);
  }
  box(gear, cabX, 22.44, cabZ, 1.98, 0.2, 1.69, 0.042);
  box(yellow, cabX, 24.44, cabZ, 2.03, 0.16, 1.76, 0.053);
  box(caution, cabX, 24.53, cabZ, 1.96, 0.061, 1.69);
  for (const dx of [-0.855, 0.855])
    for (const dz of [-0.727, 0.727])
      box(yellow, cabX + dx, 23.45, cabZ + dz, 0.107, 1.92, 0.103);
  for (const dz of [-0.727, 0.727]) {
    box(yellow, cabX, 22.82, cabZ + dz, 1.75, 0.56, 0.104, 0.022);
    box(yellow, cabX, 24.29, cabZ + dz, 1.75, 0.124, 0.102);
    box(yellow, cabX - 0.12, 23.689, cabZ + dz, 0.077, 1.24, 0.088);
  }
  for (const dx of [-0.855, 0.855]) {
    box(yellow, cabX + dx, 22.81, cabZ, 0.102, 0.56, 1.48);
    box(yellow, cabX + dx, 24.29, cabZ, 0.102, 0.124, 1.48);
    box(flange, cabX + dx, 23.64, cabZ + 0.13, 0.085, 1.22, 0.078);
  }
  for (const dx of [-0.91, 0.91])
    pipe(yellow, [cabX + dx, 22.53, 2.72], [cabX + dx, 23.35, 2.72], 0.038);
  pipe(caution, [cabX - 0.91, 23.35, 2.72], [cabX + 0.91, 23.35, 2.72], 0.041);
  pipe(caution, [cabX - 0.91, 22.9, 2.72], [cabX + 0.91, 22.9, 2.72], 0.034);
  pipe(gear, [cabX + 0.66, 24.54, 2.42], [cabX + 0.66, 24.62, 2.42], 0.11, 12);
  pipe(
    caution,
    [cabX + 0.66, 24.61, 2.42],
    [cabX + 0.66, 24.82, 2.42],
    0.081,
    12,
  );
  pipe(gear, [cabX - 0.62, 24.54, 1.37], [cabX - 0.62, 25.11, 1.37], 0.022, 6);
  box(gear, 0, 18.67, 0, 1.07, 0.34, 0.83, 0.043);
  pipe(hardware, [0, 18.57, -0.43], [0, 18.57, 0.43], 0.141, 15);
  for (const z of [-0.267, 0.267])
    box(yellow, 0, 18.64, z, 0.52, 0.43, 0.17, 0.037);
  body.finish(frame, "Trolley, cabin and hoist head");

  const glazing = new T.MeshStandardMaterial({
    color: 0x16292e,
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.51,
    envMapIntensity: 0.26,
  });
  moderateHaze(glazing);
  const windows = fabrication(glazing);
  windows.box(0xc9d2d3, cabX, 23.67, cabZ + 0.725, 1.641, 1.19, 0.031);
  windows.box(0xb9caca, cabX + 0.85, 23.67, cabZ, 0.031, 1.19, 1.395);
  windows.box(0xcdd1c5, cabX - 0.85, 23.67, cabZ, 0.031, 1.19, 1.395);
  windows.box(0xafbaba, cabX, 23.67, cabZ - 0.725, 1.641, 1.19, 0.031);
  windows.finish(frame, "Cabin glazing");

  const winchTop = 18.55;
  const runningRope = new T.Group();
  const pair = fabrication(steel);
  for (const z of [-0.141, 0.141]) {
    pair.pipe(rubber, [-0.076, 0, z], [-0.076, -1, z], 0.021, 7);
    pair.pipe(hardware, [0.086, 0, z], [0.086, -1, z], 0.019, 7);
  }
  pair.finish(runningRope, "Four hoist rope falls");
  runningRope.position.y = winchTop;
  frame.add(runningRope);

  const lift = new T.Group();
  lift.name = "BR-12 travelling hook";
  frame.add(lift);
  const block = fabrication(steel);
  block.box(yellow, 0, -0.03, 0, 0.49, 0.39, 0.51, 0.059);
  for (const z of [-0.256, 0.256])
    block.pipe(gear, [0, -0.039, z - 0.038], [0, -0.039, z + 0.038], 0.147, 16);
  block.pipe(gear, [0, -0.2, 0], [0, -0.37, 0], 0.077, 12);
  const hook = [];
  for (let i = 0; i <= 13; i++) {
    const a = Math.PI * (0.03 - (1.14 * i) / 13);
    hook.push(
      new T.Vector3(0.11 + 0.115 * Math.cos(a), -0.48 + 0.124 * Math.sin(a), 0),
    );
  }
  block.part(
    new T.TubeGeometry(
      new T.CatmullRomCurve3([
        new T.Vector3(0.016, -0.33, 0),
        new T.Vector3(-0.02, -0.435, 0),
        ...hook.slice().reverse(),
      ]),
      21,
      0.035,
      8,
    ),
    hardware,
    [0, 0, 0],
  );
  block.finish(lift, "Forged hook and sheave block");

  const cargo = new T.Group();
  cargo.name = "Suspended mill tote";
  cargo.position.y = -0.52;
  cargo.scale.set(1.42, 1.15, 1.46);
  lift.add(cargo);
  const load = fabrication(steel);
  // Four sling legs run from the hook eye to the lifting lugs on the spreader.
  load.pipe(hardware, [0.058, 0.02, -0.05], [0.058, 0.02, 0.05], 0.071, 12);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      load.pipe(
        gear,
        [0.055, 0.02, 0],
        [sx * 1.08, -0.82, sz * 0.58],
        0.022,
        7,
      );
      load.pipe(
        gear,
        [sx * 1.08, -0.82, sz * 0.58],
        [sx * 1.18, -1.17, sz * 0.64],
        0.028,
        8,
      );
      load.box(hardware, sx * 1.18, -1.18, sz * 0.64, 0.19, 0.17, 0.16, 0.025);
    }
  for (const sx of [-1, 1])
    load.box(yellow, sx * 1.03, -0.84, 0, 0.16, 0.145, 1.38, 0.018);
  load.box(yellow, 0, -0.84, 0, 2.31, 0.151, 0.17, 0.024);

  load.box(gear, 0, -2.22, 0, 2.46, 0.16, 1.49, 0.04);
  for (const side of [-1, 1]) {
    load.face(tote, [
      [-1.42, -1.24, side * 0.85],
      [1.42, -1.24, side * 0.85],
      [1.17, -2.18, side * 0.69],
      [-1.17, -2.18, side * 0.69],
    ]);
    load.face(tote, [
      [side * 1.42, -1.24, -0.85],
      [side * 1.42, -1.24, 0.85],
      [side * 1.17, -2.18, 0.69],
      [side * 1.17, -2.18, -0.69],
    ]);
    load.box(gear, 0, -1.245, side * 0.85, 2.88, 0.16, 0.15, 0.024);
    load.box(gear, side * 1.416, -1.247, 0, 0.15, 0.16, 1.8, 0.024);
    for (let j = -3; j <= 3; j++)
      load.bar(
        tote,
        [j * 0.37, -2.17, side * 0.705],
        [j * 0.43, -1.28, side * 0.866],
        0.106,
        0.087,
        0.018,
      );
    for (const x of [-0.94, 0.94])
      load.box(gear, x, -2.286, 0, 0.27, 0.108, 1.55, 0.022);
  }
  load.finish(cargo, "Rigged spreader and steel scrap skip");

  return (time) => {
    const swing = time * 0.112;
    frame.position.x = 3.22 + Math.sin(swing) * 1.37;
    lift.position.y = 16.32 + Math.sin(time * 0.177 + 0.6) * 0.42;
    runningRope.scale.y = winchTop - lift.position.y;
    cargo.rotation.z = Math.cos(swing * 2.4) * 0.034;
    cargo.rotation.x = Math.sin(swing * 1.63) * 0.033;
  };
}

export function installGantry(world, wear, relief, oxide) {
  const root = new T.Group();
  root.name = "BR-12 exterior gantry";
  root.position.set(65.4, 0, 35.1);
  root.rotation.y = -2.372;
  root.scale.set(1.47, 1.438, 1.24);
  world.add(root);
  const steel = steelMaterial(wear, relief, oxide);
  const structure = fabrication(steel);
  portal(structure);
  structure.finish(root, "Gantry bridge, legs and access decks", true);
  bridgeName(root);
  const update = travellingRig(root, steel);
  update(0);
  return update;
}
