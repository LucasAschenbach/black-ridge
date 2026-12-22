import * as T from "three";

// Two of the wider piles also carry the elbows of the West Transfer mains.
// The same profile guides the vines around the front of the steel.
export function wallProfile(z) {
  const a = Math.abs(z);
  const joint = Math.abs(z + 21 - 4 * Math.round((z + 21) / 4));
  const shoe = a > 10.5 && a < 13.8;
  const offset = shoe ? Math.abs(a - 11.6) : joint;
  return (
    (shoe ? 0.198 : 0.171) *
    (1 -
      T.MathUtils.smoothstep(offset, shoe ? 0.26 : 0.185, shoe ? 0.38 : 0.31))
  );
}

// Steel shoes bolted over the joints in the west retaining wall. Project
// the bands *through* the chamfers so the paint never floats off the metal.
export function retainingWall({
  yard,
  box,
  rod,
  dark,
  metal,
  galvanized,
  wall,
  wear,
  relief,
  oxide,
}) {
  const post = new T.MeshStandardMaterial({
    map: wear,
    normalMap: relief,
    normalScale: new T.Vector2(0.97, 0.97),
    metalness: 0.31,
  });
  post.onBeforeCompile = (shader) => {
    shader.uniforms.scaleOxide = { value: oxide };
    shader.vertexShader = shader.vertexShader.replace(
      "#include <uv_vertex>",
      `
      #include <uv_vertex>
      vMapUv=vec2(position.z+position.x*.73,position.y)*.86;
      vNormalMapUv=vMapUv;
    `,
    );
    shader.fragmentShader =
      "uniform sampler2D scaleOxide;\n" +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
      vec3 enamel=texture2D(map,vMapUv).rgb;
      float age=texture2D(scaleOxide,vMapUv*vec2(.87,.194)).g;
      vec3 grit=texture2D(scaleOxide,vMapUv*2.35).rgb;
      float h=lightPosition.y;
      float band=abs(fract((h-.286+.014*(enamel.b-.5))/.485+.5)-.5);
      float halo=.018+.66*fwidth(band);
      float apron=step(abs(abs(lightPosition.z)-11.6),.48);
      float hazard=(1.-smoothstep(.176-halo,.176+halo,band))*
       mix(step(.74,h)*step(h,1.32),step(h,1.948),apron);
      float pile=abs(abs(lightPosition.z)-11.6);
      float bracket=1.-step(.4,pile);
      float edge=mix(abs(mod(lightPosition.z+23.,4.)-2.),pile,bracket);
      float exposed=smoothstep(.15,.182,edge-.077*bracket);
      float oxide=.47*enamel.r+.52*grit.r+.32*age+.07*exposed;
      float bare=smoothstep(.441,.528,oxide);
      float rust=smoothstep(.49,.572,oxide);
      float pepper=1.-smoothstep(.12,.2,enamel.b);
      vec3 paint=mix(vec3(.026,.034,.044),vec3(.89,.365,.019),hazard);
      paint=mix(paint,vec3(.095,.091,.077),max(bare,pepper*.84));
      paint=mix(paint,vec3(.275,.082,.022)*(.54+grit.r),rust);
      diffuseColor.rgb=paint*clamp(.24+enamel.g*1.04+enamel.b*.42-age*.57,.21,1.);
      diffuseColor.rgb*=mix(vec3(.3,.34,.19),vec3(1.),smoothstep(0.,.61,h));
    `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
      float roughnessFactor=clamp(.391+.29*enamel.b+.26*rust-.14*bare-.075*hazard,.29,.88);
    `,
        );
  };
  for (let z = -21; z < 22; z += 4) {
    if (z === -13 || z === 11) continue;
    box(yard, metal, -32.475, 2, z, 0.067, 4, 0.41);
    box(yard, post, -32.419, 2, z, 0.171, 4, 0.365, 0.013);
    box(yard, dark, -32.42, 0.042, z, 0.203, 0.084, 0.487);
    box(yard, metal, -32.42, 4.027, z, 0.202, 0.054, 0.421);
    for (const y of [0.14, 2.1, 3.8])
      for (const side of [-1, 1]) {
        const a = z + side * 0.116;
        rod(yard, dark, [-32.339, y, a], [-32.329, y, a], 0.028, 10);
        rod(yard, galvanized, [-32.329, y, a], [-32.312, y, a], 0.018, 6);
      }
  }
  for (const z of [-11.6, 11.6]) {
    box(yard, metal, -32.46, 2.1, z, 0.102, 4.2, 0.53);
    box(yard, post, -32.384, 2.188, z, 0.163, 4.376, 0.516, 0.014);
    box(yard, dark, -32.396, 0.042, z, 0.248, 0.084, 0.625);
    for (const y of [0.19, 2.215, 4.198])
      for (const side of [-1, 1]) {
        const u = z + side * 0.206;
        rod(yard, dark, [-32.304, y, u], [-32.299, y, u], 0.024, 14);
        rod(yard, galvanized, [-32.299, y, u], [-32.286, y, u], 0.015, 6);
      }
    box(yard, metal, -32.378, 4.298, z, 0.229, 0.184, 0.546);
    for (const k of [-1, 1])
      box(yard, galvanized, -32.335, 4.443, z + k * 0.12, 0.098, 0.29, 0.054);
  }
  for (let z = -22; z < 24; z += 4) {
    box(yard, metal, -32.5, 4.021, z, 0.21, 0.062, 0.28);
    box(yard, galvanized, -32.5, 5.254, z, 0.096, 0.018, 0.096);
    for (let j = 0; j < 4; j++) {
      const y = 4.4 + j * 0.24;
      box(yard, dark, -32.488, y, z, 0.082, 0.051, 0.157);
      rod(yard, galvanized, [-32.453, y, z], [-32.438, y, z], 0.017, 6);
    }
  }
  // Concrete switch house beyond the fence. Separate poured panels and
  // a folded drip edge keep the roof line readable against the pass.
  const b = (m, ...dims) => box(yard, m, ...dims);
  const house = -36.74,
    slot = -20.47,
    ht = 7.67;
  b(metal, house, ht / 2, slot, 5.72, ht, 6.84);
  for (let i = 0; i < 6; i++) {
    const z = slot + (i - 2.5) * 1.14;
    const panel = b(
      wall,
      house + 0.019,
      ht * 0.5 - 0.024,
      z,
      5.834,
      ht - 0.048,
      1.121,
    );
    const geo = (panel.geometry = panel.geometry.clone()),
      uv = geo.attributes.uv;
    for (let k = 0; k < uv.count; k++) {
      const face = k >> 3;
      uv.setXY(
        k,
        uv.getX(k) * (face ? 1.458 : 0.28) + i * 0.28,
        uv.getY(k) * (face === 1 ? 0.28 : 1.728),
      );
    }
    b(galvanized, house + 2.94, ht - 0.08, z, 0.025, 0.092, 1.125);
  }
  b(metal, house, ht + 0.031, slot, 5.99, 0.062, 6.98);
  for (const z of [-17.34, -22.79]) {
    rod(yard, metal, [-33.728, 3.72, z], [-33.728, ht - 0.075, z], 0.05);
    for (const y of [4.1, 5.72, ht - 0.15]) {
      b(dark, -33.778, y, z, 0.12, 0.08, 0.23);
      rod(
        yard,
        galvanized,
        [-33.728, y - 0.032, z],
        [-33.728, y + 0.032, z],
        0.059,
      );
    }
  }
  // Metal capping, joint covers and anchor plates on the north return.
  b(metal, -27.5, 4.007, -23.705, 10.06, 0.049, 0.46);
  for (const x of [-32.16, -28.06, -23.96]) {
    b(metal, x, 2, -23.478, 0.135, 4, 0.056);
    b(galvanized, x, 3.873, -23.432, 0.193, 0.231, 0.042);
    for (const y of [0.14, 1.8, 3.88])
      rod(yard, dark, [x, y, -23.451], [x, y, -23.399], 0.023, 6);
  }
}
