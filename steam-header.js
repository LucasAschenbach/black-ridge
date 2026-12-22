import * as T from "three";

// The original four risers share two foundations beneath the service gallery.
export const returnStands = [-10.88, -3.04];

export function plinthFinish(wall) {
  const mat = wall.clone(),
    base = wall.onBeforeCompile;
  mat.onBeforeCompile = function (shader, renderer) {
    base.call(this, shader, renderer);
    if (!shader.uniforms.mossColor) return;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `
      #include <emissivemap_fragment>
      {
      vec3 slabNormal = normalize(cross(dFdx(lightPosition),dFdy(lightPosition)));
      vec2 slabUV = abs(slabNormal.y)>.65 ? lightPosition.xz :
                    vec2(abs(slabNormal.x)>.65 ? lightPosition.z : lightPosition.x,lightPosition.y);
      vec3 lichen = texture2D(mossColor,slabUV*.74).rgb;
      float grain = texture2D(map,slabUV*.83).r;
      float patches = .67*mossNoise(slabUV*1.72)+.23*mossNoise(slabUV*7.9)+.10*mossNoise(slabUV*29.);
      float zPedestal = lightPosition.z < -7. ? -10.88 : -3.04;
      vec2 slabPt = lightPosition.xz-vec2(18.,zPedestal);
      float rim = min(1.1-abs(slabPt.x),1.27-abs(slabPt.y));
      float sleeve = min(length(slabPt+vec2(.5,0.))-.49,length(slabPt-vec2(.44,0.))-.43);
      float water = .12*(1.-smoothstep(.15,.43,lightPosition.y))+.09*exp(-abs(rim)*17.);
      float mortar = smoothstep(.51,.68,patches+.09*(grain-.28)+water-.09*abs(slabNormal.y));
      vec3 aggregate = vec3(.26,.246,.209)*(.54+1.84*grain);
      float plinthRunoff = texture2D(map,slabUV*vec2(4.5,.37)).g;
      aggregate *= 1.-.24*(1.-smoothstep(.07,.28,plinthRunoff))*(1.-abs(slabNormal.y));
      diffuseColor.rgb=mix(aggregate,mix(lichen,lichen.rrr,.30)*vec3(.83,.82,.65),mortar*.88);
      diffuseColor.rgb*=.72+.28*smoothstep(.04,.33,lightPosition.y);
      if(slabNormal.y>.45) diffuseColor.rgb*=.49+.51*smoothstep(-.018,.15,sleeve);
      roughnessFactor=mix(.83,.56,mortar*(1.-smoothstep(.06,.3,lightPosition.y)));
      }
    `,
    );
  };
  mat.customProgramCacheKey = () => "steam-footing";
  return mat;
}

function castFinish(sheet) {
  const coat = new T.MeshStandardMaterial({
    map: sheet.map,
    normalMap: sheet.normalMap,
    roughnessMap: sheet.roughnessMap,
    normalScale: new T.Vector2(0.71, 0.71),
    roughness: 0.67,
    metalness: 0.48,
    vertexColors: true,
  });
  // Pigment varies by casting. The scan's brown oxidation and patch edges
  // are shared between the enamel, its roughness and the exposed substrate.
  coat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <map_fragment>",
        `
      vec3 scale = texture2D(map,vMapUv).rgb;
      vec3 pores = texture2D(map,vMapUv*5.7+vec2(.31,.17)).rgb;
      float stain = scale.r-scale.b;
      float chip = smoothstep(.105,.142,stain+.46*(pores.r-pores.b-.078));
      float scuff = smoothstep(.107,.12,stain+.04*(pores.r-.15))*(1.-chip);
      vec3 enamel = vColor.rgb*clamp(.27+3.16*scale.g+1.83*(pores.g-.14),.11,1.56);
      float fleck=smoothstep(.243,.35,pores.r+.38*(scale.r-.21));
      enamel=mix(enamel,vec3(.317,.257,.152),fleck*.7);
      float joint=1.-smoothstep(.055,.218,abs(lightPosition.y-(lightPosition.x<18.?1.97:1.75)));
      enamel*=1.-.52*joint-.35*(1.-smoothstep(.43,.88,lightPosition.y));
      vec3 oxide = vec3(.16,.061,.024)*(.63+2.*pores.g);
      diffuseColor.rgb=mix(mix(enamel,vec3(.27,.235,.19),scuff*.57),oxide,chip*.9);
    `,
      )
      .replace("#include <color_fragment>", "")
      .replace(
        "#include <roughnessmap_fragment>",
        `
      float roughnessFactor=clamp(.115+.316*texture2D(roughnessMap,vRoughnessMapUv).g+.32*chip-.15*scuff-.107*fleck,.192,.874);
    `,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `
      float metalnessFactor=mix(.275,.124,chip)+.348*scuff+.19*fleck;
    `,
      ).replace("#include <opaque_fragment>",`
        // A broad window on the north side and a line source under the
        // service gallery. Short reflected streaks break across the rust.
        vec3 reflection=reflect(normalize(lightPosition-cameraPosition),nGrid);
        vec3 strip=vec3(13.45,4.41,clamp(lightPosition.z,-10.,-3.))-lightPosition;
        vec3 pane=vec3(12.1,6.43,-12.86)-lightPosition;
        float amber=pow(max(0.,dot(reflection,normalize(pane))),mix(43.,6.,roughnessFactor));
        float fluorescent=pow(max(0.,dot(reflection,normalize(strip))),mix(80.,16.,roughnessFactor));
        float specMask=(.52+.72*fleck+.49*scuff)*(1.-.81*chip)*(1.-.63*joint);
        outgoingLight+=specMask*(vec3(.39,.224,.103)*amber+vec3(.152,.163,.162)*fluorescent);
        outgoingLight+=diffuseColor.rgb*vec3(.173,.121,.092)*max(0.,dot(normalize(pane),nGrid));
        #include <opaque_fragment>
      `);
  };
  coat.customProgramCacheKey = () => "cast-steam-header";
  return coat;
}

function instrumentAtlas() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const c = canvas.getContext("2d");
  const text = (s, x, y, px, color = "#242b2a", weight = 600) => {
    c.fillStyle = color;
    c.textAlign = "center";
    c.font = `${weight} ${px}px Arial`;
    c.fillText(s, x, y);
  };
  // Left half is the 16-bar instrument; the two plates share its draw call.
  c.fillStyle = "#d8d2ba";
  c.fillRect(0, 0, 512, 512);
  const patina = c.createRadialGradient(225, 206, 75, 256, 256, 253);
  patina.addColorStop(0, "#eee9d9");
  patina.addColorStop(0.83, "#d7cfb6");
  patina.addColorStop(1, "#a39981");
  c.fillStyle = patina;
  c.fillRect(0, 0, 512, 512);
  c.save();
  c.translate(256, 256);
  const angle = (v) => (v / 16 - 0.5) * Math.PI * 1.5;
  c.lineWidth = 7;
  c.strokeStyle = "#974833";
  c.beginPath();
  c.arc(0, 0, 213, angle(12) - Math.PI / 2, angle(16) - Math.PI / 2);
  c.stroke();
  for (let i = 0; i <= 80; i++) {
    const a = angle(i / 5),
      major = i % 10 === 0,
      mid = i % 5 === 0;
    c.save();
    c.rotate(a);
    c.fillStyle = "#252a28";
    c.fillRect(
      major ? -2.4 : -1,
      -204,
      major ? 4.8 : mid ? 3.2 : 1.9,
      major ? 23 : mid ? 15 : 9,
    );
    if (major) {
      c.translate(0, -153);
      c.rotate(-a);
      text(String(i / 5), 0, 8, 27);
    }
    c.restore();
  }
  text("PRESSURE", 0, -62, 19);
  text("BR  •  04", 0, 61, 19);
  text("bar", 0, 92, 27);
  text("CLASS  1.6", 0, 144, 12, "#5c5b50", 500);
  c.save();
  c.rotate(angle(9.4));
  c.fillStyle = "#252826";
  c.beginPath();
  c.moveTo(-7, 40);
  c.lineTo(-3, -74);
  c.lineTo(0, -185);
  c.lineTo(4, -74);
  c.lineTo(8, 40);
  c.closePath();
  c.fill();
  c.restore();
  c.fillStyle = "#4a4232";
  c.beginPath();
  c.arc(0, 0, 13, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#c6a05f";
  c.beginPath();
  c.arc(-1, -1, 6, 0, Math.PI * 2);
  c.fill();
  c.restore();

  c.fillStyle = "#aaa28a";
  c.fillRect(512, 0, 512, 308);
  c.fillStyle = "#ded9bd";
  c.fillRect(519, 7, 498, 294);
  c.fillStyle = "#752c1e";
  c.fillRect(531, 17, 475, 88);
  text("DANGER", 768, 83, 66, "#f0e2c8", 800);
  text("HIGH PRESSURE", 768, 170, 54);
  text("STEAM", 768, 247, 72);
  text("TURBINE  HALL     •     RETURN  MAIN", 768, 283, 20, "#575348");
  c.fillStyle = "#bf902f";
  c.fillRect(512, 320, 512, 192);
  c.strokeStyle = "#453826";
  c.lineWidth = 6;
  c.strokeRect(522, 331, 492, 170);
  text("SWL   5 t", 768, 451, 94, "#302e24", 800);

  let seed = 9031;
  const rnd = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 10020; i++) {
    const x = rnd() * 1024,
      y = rnd() * 512,
      edge =
        x > 512 &&
        Math.min(x - 512, 1024 - x, y, Math.abs(y - 310), 512 - y) < 12;
    c.fillStyle = rnd() > 0.3 ? "#402b20" : "#f5edd1";
    c.globalAlpha = (edge ? 0.58 : 0.1) * rnd();
    c.fillRect(x, y, 1 + rnd() * (edge ? 11 : 3), 1 + rnd() * 2.9);
  }
  c.globalAlpha = 1;
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const instrument=new T.MeshStandardMaterial({ map, metalness: 0.1, roughness: 0.48 });
  instrument.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace("#include <normal_fragment_maps>",`
      #include <normal_fragment_maps>
      if(vMapUv.x<.5){
        // Curved crystal seated under the rolled lip of the dial.
        vec2 faceUV=vec2(4.,2.)*vMapUv-1.;
        vec3 ax=normalize(cross(vec3(0.,1.,0.),inverseTransformDirection(normal,viewMatrix)));
        normal=normalize(normal+mat3(viewMatrix)*(faceUV.x*ax+vec3(0.,faceUV.y,0.))*.115);
        float bezel=smoothstep(.72,.99,dot(faceUV,faceUV));
        diffuseColor.rgb*=1.-bezel*.46;
        roughnessFactor=.115+.16*bezel;
      }
    `);
  };
  return instrument;
}

export function steamHeaders({ yard, b, pipe, sheet, steel, gasket, metal }) {
  const finish = castFinish(sheet),
    markings = instrumentAtlas(),
    up = new T.Vector3(0, 1, 0);
  const red = 0x873f2a,
    wheelRed = 0xb54b32,
    blue = 0x45646c,
    grey = 0x4c575c,
    edge = 0x88918e;
  const cast = (geometry, pigment) => {
    const color = new T.Color(pigment),
      a = new Float32Array(geometry.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) {
      a[i] = color.r;
      a[i + 1] = color.g;
      a[i + 2] = color.b;
    }
    geometry.setAttribute("color", new T.BufferAttribute(a, 3));
    const obj = new T.Mesh(geometry, finish);
    yard.add(obj);
    return obj;
  };
  const sleeve = (from, to, r0, r1, color, segments = 24) => {
    const start = new T.Vector3(...from),
      delta = new T.Vector3(...to).sub(start);
    const g = new T.CylinderGeometry(r1, r0, delta.length(), segments),
      uv = g.attributes.uv;
    for (let i = 0; i < 2 * (segments + 1); i++)
      uv.setXY(
        i,
        uv.getX(i) * (r0 + r1) * Math.PI * 0.73,
        uv.getY(i) * delta.length() * 0.73,
      );
    const mesh = cast(g, color);
    mesh.position.copy(start).addScaledVector(delta, 0.5);
    mesh.quaternion.setFromUnitVectors(up, delta.normalize());
    return mesh;
  };
  function plate(position, normal, w, h, box) {
    const n = new T.Vector3(...normal);
    const rotation = new T.Quaternion().setFromUnitVectors(
      new T.Vector3(0, 0, 1),
      n,
    );
    const backing = b(metal, ...position, w + 0.014, h + 0.014, 0.013);
    backing.quaternion.copy(rotation);
    const geo = new T.PlaneGeometry(w, h),
      uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++)
      uv.setXY(
        i,
        (box[0] + uv.getX(i) * box[2]) / 1024,
        1 - (box[1] + (1 - uv.getY(i)) * box[3]) / 512,
      );
    const face = new T.Mesh(geo, markings);
    face.position.set(...position).addScaledVector(n, 0.007);
    face.quaternion.copy(rotation);
    yard.add(face);
    const axis = new T.Vector3(n.z, 0, -n.x);
    for (const a of [-1, 1])
      for (const k of [-1, 1]) {
        const u = face.position
          .clone()
          .addScaledVector(axis, a * (w * 0.5 - 0.025));
        u.y += k * (h * 0.5 - 0.024);
        pipe(
          steel,
          u.toArray(),
          u.addScaledVector(n, 0.006).toArray(),
          0.009,
          6,
        );
      }
  }
  const arc = (points, r, color, steps = 12, sides = 8) => {
    const path = new T.CatmullRomCurve3(points.map((v) => new T.Vector3(...v)));
    return cast(new T.TubeGeometry(path, steps, r, sides, false), color);
  };
  function flangedJoint(x, z, y, r, count) {
    const R = r + 0.086;
    for (const side of [-1, 1]) {
      // The tapered hub runs out into a machined flat. Leave the gasket visible.
      const section = [
        [r - 0.003, 0.011],
        [R - 0.008, 0.011],
        [R, 0.019],
        [R, 0.077],
        [R - 0.008, 0.094],
        [r + 0.054, 0.094],
        [r + 0.049, 0.103],
        [r + 0.01, 0.154],
        [r - 0.002, 0.157],
      ];
      const geometry = new T.LatheGeometry(
        section.map(([radius, h]) => new T.Vector2(radius, h)),
        40,
      );
      const flange = cast(geometry, grey);
      flange.position.set(x, y, z);
      if (side < 0) flange.rotation.x = Math.PI;
      const uv = geometry.attributes.uv,
        colors = geometry.attributes.color;
      const machined = new T.Color(0x76807e);
      for (let j = 0; j < uv.count; j++) {
        const row = j % section.length;
        uv.setXY(j, uv.getX(j) * 2, section[row][1] * 1.3);
        if (row === 3 || row === 4)
          colors.setXYZ(j, machined.r, machined.g, machined.b);
      }
    }
    pipe(gasket, [x, y - 0.012, z], [x, y + 0.012, z], R - 0.012, 40);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.09;
      const bx = x + Math.sin(a) * (r + 0.047),
        bz = z + Math.cos(a) * (r + 0.047);
      pipe(gasket, [bx, y - 0.118, bz], [bx, y + 0.139, bz], 0.015, 8);
      for (const sign of [-1, 1]) {
        pipe(
          steel,
          [bx, y + sign * 0.095, bz],
          [bx, y + sign * 0.108, bz],
          0.034,
          10,
        );
        pipe(
          metal,
          [bx, y + sign * 0.106, bz],
          [bx, y + sign * 0.135, bz],
          0.03,
          6,
        );
      }
    }
  }
  for (const z of returnStands) {
    const side = z < -7 ? -1 : 1,
      wallZ = side < 0 ? -13 : -1;
    for (const [x, r, pigment] of [
      [17.5, 0.406, red],
      [18.44, 0.362, blue],
    ]) {
      const bend = 0.665,
        tangent = 2.49,
        height = tangent + bend;
      const path = new T.CurvePath();
      path.add(
        new T.LineCurve3(
          new T.Vector3(x, 0.47, z),
          new T.Vector3(x, tangent, z),
        ),
      );
      path.add(
        new T.CubicBezierCurve3(
          new T.Vector3(x, tangent, z),
          new T.Vector3(x, tangent + 0.552285 * bend, z),
          new T.Vector3(x, height, z + side * bend * (1 - 0.552285)),
          new T.Vector3(x, height, z + side * bend),
        ),
      );
      path.add(
        new T.LineCurve3(
          new T.Vector3(x, height, z + side * bend),
          new T.Vector3(x, height, wallZ),
        ),
      );
      const geo = new T.TubeGeometry(path, 38, r, 36, false),
        uv = geo.attributes.uv;
      for (let j = 0; j < uv.count; j++) {
        const u = uv.getX(j);
        uv.setXY(j, uv.getY(j) * 2, u * path.getLength() * 0.73);
      }
      cast(geo, pigment);
      const primary = x < 18;
      flangedJoint(x, z, primary ? 1.97 : 1.75, r, 12);
      const jointColor = primary ? 0x754738 : 0x495655;
      sleeve(
        [x, tangent - 0.02, z],
        [x, tangent - 0.01, z],
        r + 0.004,
        r + 0.004,
        jointColor,
        36,
      );
      sleeve(
        [x, height, z + side * 1.19],
        [x, height, z + side * 1.201],
        r + 0.004,
        r + 0.004,
        jointColor,
        36,
      );
      // Base sleeve, anchor bolts and the socket where the pipe enters the wall.
      sleeve([x, 0.482, z], [x, 0.54, z], r + 0.075, r + 0.075, grey, 36);
      sleeve([x, 0.54, z], [x, 0.601, z], r + 0.058, r + 0.027, grey, 36);
      for (let j = 0; j < 8; j++) {
        const a = (j + 0.5) * Math.PI * 0.25,
          bx = x + (r + 0.052) * Math.cos(a),
          bz = z + (r + 0.052) * Math.sin(a);
        pipe(steel, [bx, 0.538, bz], [bx, 0.573, bz], 0.021, 6);
      }
      const wallFace = wallZ - side * 0.32;
      sleeve(
        [x, height, wallFace - side * 0.125],
        [x, height, wallFace + 0.012 * side],
        r + 0.026,
        r + 0.09,
        grey,
        36,
      );
      for (const y of primary ? [1.587, 1.701] : [1.392])
        sleeve(
          [x, y, z],
          [x, y + 0.064, z],
          r + 0.0016,
          r + 0.0016,
          0xd1a336,
          36,
        );
      if (x > 18) continue;

      // Both controls face the aisle. The wheel stays within the former
      // valve train's projection; its rim is dished toward the hub.
      const fx = side < 0 ? -0.79 : -0.91,
        fz = Math.sqrt(1 - fx * fx);
      const at = (d, h, u = 0) => [x + fx * d + fz * u, h, z + fz * d - fx * u];
      const flangeY = 1.113;
      const nozzle = (d0, d1, r0, r1, col) =>
        sleeve(at(d0, flangeY), at(d1, flangeY), r0, r1, col);
      nozzle(0.325, 0.435, 0.144, 0.171, red);
      nozzle(0.435, 0.499, 0.171, 0.171, grey);
      nozzle(0.499, 0.562, 0.132, 0.083, red);
      nozzle(0.562, 0.605, 0.085, 0.081, edge);
      pipe(steel, at(0.59, flangeY), at(0.745, flangeY), 0.034, 14);
      for (let j = 0; j < 4; j++) {
        const a = j * Math.PI * 0.5 + 0.785;
        pipe(
          metal,
          at(0.496, flangeY + 0.126 * Math.sin(a), 0.126 * Math.cos(a)),
          at(0.523, flangeY + 0.126 * Math.sin(a), 0.126 * Math.cos(a)),
          0.021,
          6,
        );
      }
      const d = 0.737,
        rad = 0.263;
      const ring = cast(new T.TorusGeometry(rad, 0.027, 9, 48), wheelRed);
      ring.position.set(...at(d, flangeY));
      ring.rotation.y = Math.atan2(fx, fz);
      const points = ring.geometry.attributes.position,
        tints = ring.geometry.attributes.color;
      const worn = new T.Color(0xa58c75),
        base = new T.Color(wheelRed),
        tint = new T.Color();
      for (let j = 0; j < points.count; j++) {
        const a = Math.atan2(points.getY(j), points.getX(j));
        const ridge = T.MathUtils.smoothstep(points.getZ(j), 0.014, 0.028);
        tint
          .copy(base)
          .lerp(
            worn,
            ridge *
              0.73 *
              T.MathUtils.smoothstep(
                Math.sin(3 * a + 0.3) + 0.32 * Math.sin(8 * a),
                0.03,
                0.86,
              ),
          );
        tints.setXYZ(j, tint.r, tint.g, tint.b);
      }
      for (let j = 0; j < 6; j++) {
        const a = (j * Math.PI) / 3;
        const spoke = (dist, len, theta) =>
          at(dist, flangeY + Math.sin(theta) * len, Math.cos(theta) * len);
        sleeve(
          spoke(d - 0.032, 0.028, a + 0.12),
          spoke(d - 0.016, 0.129, a + 0.06),
          0.026,
          0.018,
          wheelRed,
          8,
        );
        sleeve(
          spoke(d - 0.016, 0.129, a + 0.06),
          spoke(d, 0.261, a),
          0.018,
          0.021,
          wheelRed,
          8,
        );
      }
      nozzle(d - 0.048, d + 0.025, 0.064, 0.055, wheelRed);
      pipe(steel, at(d + 0.025, flangeY), at(d + 0.049, flangeY), 0.032, 6);

      // Live steam take-off with a bent siphon, union and threaded gauge body.
      const gy = 2.69;
      sleeve(at(0.35, 2.32), at(0.458, 2.32), 0.072, 0.053, grey);
      pipe(steel, at(0.454, 2.32), at(0.516, 2.32), 0.036, 6);
      arc(
        [
          at(0.5, 2.32),
          at(0.575, 2.32),
          at(0.616, 2.354),
          at(0.608, 2.393),
          at(0.582, 2.419),
          at(0.585, 2.49),
        ],
        0.018,
        grey,
        16,
      );
      pipe(steel, at(0.585, 2.453), at(0.585, 2.542), 0.028, 6);
      sleeve(at(0.512, gy), at(0.617, gy), 0.129, 0.149, grey, 36);
      sleeve(at(0.615, gy), at(0.643, gy), 0.153, 0.153, edge, 40);
      const dial = new T.CircleGeometry(0.137, 48),
        dUV = dial.attributes.uv;
      for (let j = 0; j < dUV.count; j++) dUV.setX(j, dUV.getX(j) * 0.5);
      const face = new T.Mesh(dial, markings);
      face.position.set(...at(0.646, gy));
      face.rotation.y = Math.atan2(fx, fz);
      yard.add(face);
    }
    if(side>0) {
      // The inlet warning is readable from the aisle. Steel straps run
      // behind the sign and terminate at the welded feet on the return.
      for (const h of [1.587,1.758]){
        b(metal,17.111,h,z-.41,.06,.053,.823);
        b(steel,17.066,h,z-.609,.053,.053,.371);
        b(metal,17.131,h,z-.056,.076,.094,.156);
      }
      plate([17.035,1.672,z-.61],[-1,0,0],.422,.247,[514,1,507,304]);
    }else {
      plate([16.59,1.63,wallZ-side*.334],[0,0,-side],.46,.27,[514,1,507,304]);
    }
  }
  // Opposed load plates and axle caps on the existing lifting block.
  for (const sign of [-1, 1]) {
    plate(
      [11.94, 4.341, -7.55 + sign * 0.14],
      [0, 0, sign],
      0.323,
      0.122,
      [514, 322, 507, 187],
    );
    for (const dx of [-0.157, 0.157])
      pipe(
        steel,
        [11.94 + dx, 4.541, -7.55 + sign * 0.135],
        [11.94 + dx, 4.541, -7.55 + sign * 0.155],
        0.022,
        6,
      );
  }
}
