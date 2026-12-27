import * as T from "three";
import { plantLighting } from "../../render/plant-light.js";
import { trainVines } from "./creepers.js";
import { wallProfile } from "../retaining-wall.js";

// Coordinate system of an exterior face. Signed height distinguishes climbing
// shoots from those hanging over a cap. Keep the four loading doors clear.
const patches = [
  // Origin x, y, z, outward normal x, z, spread, height, main runners.
  [-17.2, 0, 9.5, 0, 1, 2.96, 1.27, 21],
  [-18.16, 4.3, 9.5, 0, 1, 1.2, -2.13, 16],
  [-19, 0, 6.66, -1, 0, 4.51, 2.8, 24],
  [-19, 4.33, 7.59, -1, 0, 3.13, -2.56, 23],
  [-19, 0, -2.23, -1, 0, 1.7, 1.44, 13],
  [-17.39, 0, -3.5, 0, -1, 2.46, 1.61, 14],
  [-7, 0, -2.62, 1, 0, 1.46, 1.66, 12],
  [-7, 4.32, 8.66, 1, 0, 1.54, -1.32, 11],
  [-13.48, 0, -15, 0, 1, 0.84, 2.38, 9],
  [6.5, 0, -10.84, -1, 0, 2.34, 1.57, 14],
  [6.5, 4.32, -12.06, -1, 0, 1.52, -1.84, 11],
  [8.44, 4.33, -13, 0, -1, 3.27, -2.78, 28],
  [9.56, 0, -13, 0, -1, 3.52, 1.38, 24],
  [18.65, 0, -13, 0, -1, 1.32, 1.63, 12],
  [19.5, 0, -2.61, 1, 0, 2.03, 1.54, 16],
  [7.56, 4.32, -1, 0, 1, 1.95, -2.44, 17],
  [8.2, 0, -1, 0, 1, 2.69, 0.76, 15],
  [24.1, 0, 5.575, 0, -1, 3.03, 1.31, 16],
  [26.5, 4.56, -15.96, -1, 0, 3.1, -1.83, 13],
  [-0.75, 0, 23.5, 0, -1, 4.15, 1.6, 26],
  [-1.57, 4, 23.5, 0, -1, 3.28, -2.73, 24],
  [-32.5, 0, 3, 1, 0, 3.96, 2.08, 16],
  [-32.5, 4, -15.62, 1, 0, 3.68, -1.84, 14],
  [-20.67, 0, -23.5, 0, 1, 4.23, 1.55, 24],
  // Woodland returning over the retaining wall and the rain-soaked
  // corners of the service halls. Keep the signs and doorways clear.
  [-32.5, 4, -16.12, 1, 0, 8.42, -3.985, 0, [-0.501, 0.136]],
  [-32.5, 4, 5.44, 1, 0, 3.48, -3.94, 0, [0.13]],
  [-1.25, 4, 23.5, 0, -1, 4.61, -3.94, 0, [0.22]],
  [6.5, 4.34, -2.1, -1, 0, 1.62, -4.27, 0, []],
  [7.6, 4.31, -1, 0, 1, 2.26, -4.25, 0, []],
  [-19, 4.31, 7.47, -1, 0, 2.97, -4.25, 0, [-0.24]],
  [-30.47, 4, -23.5, 0, 1, 3.74, -3.985, 0, [0.25]],
  [6.5, 4.31, -3.24, -1, 0, 1.16, -4.13, 0, [-0.23]],
  [-7, 4.31, -2.79, 1, 0, 1.29, -4.22, 0, []],
  [-13.84, 6.52, -15, 0, 1, 1.3, -4.99, 0, [0.18]],
  // Climbing shoots round the two base plates under the travelling beam.
  [-5.735, 0, -3.615, 1, 0, 0.49, 3.98, 14],
  [-5.991, 0, -3.328, 0, 1, 0.43, 3.89, 12],
  [5.733, 0, -3.573, -1, 0, 0.43, 3.675, 11],
  [5.9, 0, -3.33, 0, 1, 0.31, 3.986, 9],
];

// Where the stem meets the midrib of each leaf in the atlas.
const notches = [0.14, 0.15, 0.106, 0.133];

export function overgrowth(world, loader, barkRelief) {
  const mobile = !!world.userData.mobile;
  let seed = 47291;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const map = loader.load("/ridge/hedera.webp"),
    normalMap = loader.load("/ridge/hedera-normal.webp");
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  normalMap.anisotropy = 2;
  const foliage = new T.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new T.Vector2(0.46, 0.46),
    roughness: 0.354,
    alphaTest: 0.39,
    alphaToCoverage: true,
    vertexColors: true,
    side: T.DoubleSide,
  });
  plantLighting(foliage, 0.52, 0.47);
  const breeze = { value: 0 };
  const illuminate = foliage.onBeforeCompile;
  foliage.onBeforeCompile = (shader) => {
    illuminate(shader);
    shader.uniforms.leafTime = breeze;
    shader.vertexShader =
      "uniform float leafTime;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      // Flex from the petiole, keeping the roots and woody runners still.
      // The tip never strays more than the filter radius of the static shadow.
      float tip=1.-fract(uv.y*2.);
      float squall=sin(leafTime*1.73+dot(position,vec3(.85,-1.2,1.67)));
      float flutter=sin(leafTime*3.71+dot(position,vec3(3.2,1.8,-7.3)));
      transformed+=objectNormal*(.0047*squall+.0026*flutter)*tip*tip;
      `,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <lights_fragment_end>",
        `
      #include <lights_fragment_end>
      // Waxy broad leaves reflect a narrow, bright strip of sky. Break
      // up the sheen across the veins and keep larger highlights green.
      vec3 wax=reflectedLight.directSpecular;
      float enamel=.87+.71*smoothstep(.025,.16,diffuseColor.g);
      float strength=max(wax.r,max(wax.g,wax.b));
      reflectedLight.directSpecular=mix(wax*vec3(.7,.82,.59),wax,smoothstep(.63,3.8,strength))
        *enamel/(1.+.38*strength);
      `,
      )
      .replace(
        "#include <opaque_fragment>",
        `
      #if NUM_DIR_LIGHTS > 0
        // Thin new growth glows from the afternoon sun behind it. The
        // shadowed underside retains a cooler reflection of the sky.
        float chlorophyll=smoothstep(.011,.19,diffuseColor.g);
        float facingSun=clamp(dot(nonPerturbedNormal,directLight.direction),-.5,.82);
        float canopy=clamp(.24+.87*aligned,0.,1.);
        // The rough underside scatters the sky, while the top has a
        // narrow waxy reflection above the green body of the blade.
        float loose=gl_FrontFacing?.18:.61;
        outgoingLight-=reflectedLight.indirectSpecular*vec3(.409,.337,.61)*loose;
        outgoingLight=max(vec3(0.),outgoingLight);
        outgoingLight*=vec3(.957,.992,.925);
        vec3 vein=vec3(.034,.043,.0021)*chlorophyll+vec3(.002,.003,.0003);
        outgoingLight+=vein*transmitted*canopy*(.394+.411*(.72-facingSun));
        outgoingLight+=vec3(.0019,.0038,.00061)*chlorophyll;
      #endif
      #include <opaque_fragment>
      `,
      );
  };
  const bark = new T.MeshStandardMaterial({
    color: 0x594a35,
    roughness: 0.88,
    side: T.DoubleSide,
  });
  const wood = new T.MeshStandardMaterial({
    normalMap: barkRelief,
    vertexColors: true,
    roughness: 0.86,
  });
  wood.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      `
      vec3 cell=texture2D(normalMap,vNormalMapUv).rgb;
      vec2 ridge=(cell.xy-.502)*1.72;
      normal=normalize(tbn*vec3(ridge,sqrt(max(.01,1.-dot(ridge,ridge)))));
      // Ochre freshly exposed edges give way to greyer, older growth.
      vec3 fibre=mix(vec3(.111,.086,.061),vec3(.303,.278,.264),smoothstep(.31,.77,cell.z));
      diffuseColor.rgb*=fibre*(.11+1.79*cell.z*cell.z+.35*cell.z);
      roughnessFactor-=.136*cell.z;
    `,
    );
  };

  // Spatial batches allow the rear side of the yard to fall out of the
  // main and reflection frusta rather than processing every leaf.
  const beds = new Map();
  for (const [x, y, z, nx, nz, width, height, count, from] of patches) {
    const key = Math.floor((x + 33) / 14) + 10 * Math.floor((z + 24) / 25);
    if (!beds.has(key))
      beds.set(key, {
        positions: [],
        colors: [],
        coords: [],
        facets: [],
        stems: [],
        strips: [],
        leader: { p: [], indices: [], uv: [], colors: [] },
      });
    const { positions, colors, coords, facets, stems, strips, leader } =
      beds.get(key);
    const direction = Math.sign(height);
    const occupied = from ? new Set() : null;
    const point = (array, u, h, v, leafOffset) => {
      // Wrap the runners over the front edge of the retaining-wall posts.
      if (x === -32.5) v += leafOffset ?? wallProfile(z - u);
      if (z === 23.5) {
        const along = x + nz * u;
        const offset = Math.abs(along - 4 * Math.round(along / 4));
        v += 0.121 * (1 - T.MathUtils.smoothstep(offset, 0.185, 0.34));
      }
      array.push(x + nz * u + nx * v, y + h, z - nx * u + nz * v);
    };

    function blade(u, h, v, size, angle) {
      const tint = rand();
      const cell = tint < 0.34 ? 0 : tint < 0.48 ? 1 : tint < 0.86 ? 2 : 3;
      const ox = cell % 2,
        oy = 1 - Math.floor(cell / 2),
        notch = notches[cell],
        du = Math.cos(angle),
        dh = Math.sin(angle);
      // Outermost shoots on the west fence turn together in the prevailing
      // wind. Rotate around the pitched midrib to maintain the blade's area.
      const crown = width > 6 ? T.MathUtils.smoothstep(v, 0.104, 0.34) : 0;
      const lean =
        (0.545 +
          0.24 * Math.sin(4.4 * u + 1.66 * h) +
          0.103 * Math.cos(h * 5.7)) *
        crown;
      const pitch = (rand() - 0.255) * (1.1 - 0.63 * crown) + du * lean,
        roll = (rand() - 0.5) * (1.24 - 0.66 * crown) - dh * lean,
        curl = rand() * 0.32 - 0.12,
        cup = 0.055 + rand() * 0.22,
        wide = 0.87 + rand() * 0.25;
      size *= 1.108;
      const along = Math.cos(pitch),
        across = Math.cos(roll),
        rise = Math.sin(pitch),
        twist = Math.sin(roll);
      const stem = size * (0.057 + rand() * 0.135);
      const lift =
        size *
        (0.035 +
          Math.max(0, -curl) * 0.21 +
          Math.max(0, -rise) * 0.56 +
          Math.max(0, rise) * notch +
          0.3 * Math.abs(twist));
      const bx = u + stem * du,
        by = h + stem * dh,
        bz = Math.max(0.017 + lift, v + size * (0.05 + rand() * 0.12));
      const shade =
        (0.51 + rand() ** 1.86 * 0.886) *
        (0.43 + Math.min(1.36, bz * 5.2) * 0.69);
      const hue = rand();
      const mesh = positions.length / 3;
      const curved = size > 0.149 * 1.108 && rand() > 0.36;
      const subdivisions = (curved ? 3 : 2) - Number(mobile);
      size *= 1.063 + 0.224 * crown;
      // Give a shoot room to turn toward the light. Thin overlapping
      // blades before emitting any triangles. Keep the fine runners.
      const mid = along * size * (0.45 - notch);
      if (occupied && size > 0.109) {
        const bin =
          Math.floor((bx + du * mid) * 7.4) +
          128 * Math.floor((by + dh * mid) * 8) +
          16384 * Math.floor((bz + rise * mid) * 6.7);
        if (occupied.has(bin)) return;
        occupied.add(bin);
      }
      // The stem follows the post, but a blade should not be folded
      // into a right angle over the edge of a flange. Translate the
      // entire blade just far enough for its midrib to clear the steel.
      let liftOff;
      if (x === -32.5) {
        const alongWall = z - bx - du * mid;
        const span = 0.42 * size;
        liftOff = Math.max(
          wallProfile(z - u),
          wallProfile(alongWall),
          wallProfile(alongWall - span),
          wallProfile(alongWall + span),
        );
      }
      for (let j = 0; j <= subdivisions; j++) {
        const s = j / subdivisions,
          t = s - notch;
        for (let k = -1; k <= 1; k++) {
          const b = k * wide * 0.5;
          const depth =
            rise * t +
            along * twist * b * (0.86 + 0.14 * s) -
            curl * t * t -
            cup * b * b * (0.46 + 0.54 * Math.sin(s * Math.PI));
          const span = across * b - 0.12 * twist * t * t;
          const length = along * t - rise * twist * b + 0.018 * k * s;
          point(
            positions,
            bx + (du * length - dh * span) * size,
            by + (dh * length + du * span) * size,
            Math.max(0.008, bz + depth * size),
            liftOff,
          );
          // Retain the photographed venation, adding self-shade at the
          // stalk and a slightly lighter raised axis on curled leaves.
          const f =
            shade * (0.61 + 0.46 * Math.sqrt(s)) * (k === 0 ? 1.1 : 0.94);
          if (hue > 0.959) colors.push(f * 2.54, f * 0.37, f * 0.16);
          else
            colors.push(
              f * (0.654 + 0.49 * hue),
              f * (0.681 + 0.29 * hue),
              f * (0.47 + 0.38 * hue),
            );
          coords.push((ox + 0.5 + k * 0.494) / 2, (oy + 0.989 - s * 0.98) / 2);
        }
      }
      for (let j = 0; j < subdivisions; j++)
        for (let k = 0; k < 2; k++) {
          const i = mesh + 3 * j + k;
          facets.push(i, i + 3, i + 1, i + 1, i + 3, i + 4);
        }
      if (mobile) return;
      const twig = stems.length / 3;
      point(stems, u - dh * 0.0022, h + du * 0.0022, v);
      point(stems, u + dh * 0.0022, h - du * 0.0022, v + 0.0015);
      point(stems, bx, by, bz - size * 0.008, liftOff);
      strips.push(twig, twig + 1, twig + 2);
    }

    if (from)
      trainVines({ rand, point, blade, leader, width, reach: -height, from, mobile });

    function shoot(u, h, depth, len, drift, offshoot) {
      const steps = Math.ceil(len / (offshoot ? 0.098 : 0.083));
      const phase = rand() * 6.28,
        side = rand() < 0.5 ? 1 : -1,
        reach = (offshoot ? 0.043 : 0.062) * (0.25 + 1.6 * rand()),
        leafSize = offshoot ? 0.122 : 0.164;
      let prev = -1;
      for (let j = 0; j <= steps; j++) {
        const t = j / steps,
          wobble = t * len;
        const bend = direction > 0 ? 0.095 : 0.057;
        const a =
          u +
          drift * t +
          bend * (Math.sin(wobble * 5 + phase) - Math.sin(phase)) +
          0.013 * Math.sin(wobble * 12);
        const b = h + direction * len * t;
        const d =
          depth +
          reach *
            Math.sin(t * Math.PI) *
            (0.72 + 0.25 * Math.sin(phase + 2 * wobble)) +
          0.014 * t;
        const r = (offshoot ? 0.003 : 0.006) * (1 - 0.73 * t);
        const i = stems.length / 3;
        point(stems, a - r, b, d);
        point(stems, a + r, b, d + r * 0.75);
        if (j) strips.push(prev, prev + 1, i, i, prev + 1, i + 1);
        prev = i;
        if (!j) continue;
        if (!offshoot && j > 2 && t < 0.8 && rand() < 0.123)
          shoot(
            a,
            b,
            d,
            0.15 + rand() * 0.43,
            (rand() > 0.5 ? 1 : -1) * (0.16 + rand() * 0.28),
            true,
          );
        const sign = side * (j % 2 ? 1 : -1);
        const angle =
          (sign < 0 ? Math.PI : 0) + sign * (rand() * 1.29 - 1.13 - 0.32 * t);
        const size = leafSize * (0.65 + rand() * 0.73) * (1.13 - 0.43 * t * t);
        if (rand() > 0.082) blade(a, b, d, size, angle);
      }
    }

    for (let i = 0; i < count; i++) {
      const s = (i + rand()) / count - 0.5;
      const taper = 1 - 0.97 * Math.abs(s) + 0.13 * Math.sin(s * 9);
      const len = Math.min(
        Math.abs(height) * taper * (0.29 + 1.13 * rand()),
        3.96,
      );
      const depth = 0.012 + rand() * 0.032;
      const u = s * width + (rand() - 0.5) * Math.min(0.26, width * 0.15);
      // A hanging stem continues behind its ledge. Climbing stems start
      // below the pavement seam and pull into contact near their tips.
      if (direction < 0) {
        const i = stems.length / 3;
        for (const [b, d] of [
          [-0.065, -0.085],
          [0.024, -0.017],
          [0, depth],
        ]) {
          point(stems, u - 0.006, b, d);
          point(stems, u + 0.006, b, d + 0.004);
        }
        strips.push(
          i,
          i + 1,
          i + 2,
          i + 1,
          i + 2,
          i + 3,
          i + 2,
          i + 3,
          i + 4,
          i + 3,
          i + 4,
          i + 5,
        );
      }
      shoot(
        u,
        direction < 0 ? 0 : -0.026,
        depth,
        len,
        (rand() - 0.5) * Math.min(width * 0.51, 0.91),
        false,
      );
    }
  }

  function batch(name, material, pos, index) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const mesh = new T.Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = mesh.castShadow = true;
    mesh.userData.stationDetail = true;
    world.add(mesh);
    return geometry;
  }
  for (const {
    positions,
    colors,
    coords,
    facets,
    stems,
    strips,
    leader,
  } of beds.values()) {
    const leaves = batch("Climbing ivy", foliage, positions, facets);
    leaves.setAttribute("uv", new T.Float32BufferAttribute(coords, 2));
    leaves.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    batch("Ivy runners", bark, stems, strips);
    if (leader.p.length) {
      const runners = batch(
        "Woody climbing stems",
        wood,
        leader.p,
        leader.indices,
      );
      runners.setAttribute("uv", new T.Float32BufferAttribute(leader.uv, 2));
      runners.setAttribute(
        "color",
        new T.Float32BufferAttribute(leader.colors, 3),
      );
    }
  }
  return (t) => {
    breeze.value = t;
  };
}
