import * as T from "three";

// A tiny scratch mask and faded foundry stamp in local mesh space. The
// existing scanned color, tangent normals and metallic mask remain intact.
export function flintFinish(art) {
  const panel = art.getObjectByName("pump-shotgun_body");
  if (!panel?.isMesh) return;
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 256;
  const c = canvas.getContext("2d");
  let seed = 718;
  const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
  c.fillStyle = "#808080";
  c.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < 5900; i++) {
    const x = random() * 1024,
      y = random() * 256;
    const long = random() ** 7;
    c.strokeStyle = random() < 0.46 ? "#fff" : "#080808";
    c.globalAlpha = 0.09 + random() * 0.47;
    c.lineWidth = 0.45 + random();
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + 1 + long * 43, y + (random() - 0.5) * (1 + long * 15));
    c.stroke();
  }
  c.globalAlpha = 0.86;
  c.fillStyle = "#fff";
  c.fill(
    new Path2D(
      "M330 125l16-24 4 5-12 19zm12 0 19-29 20 29h-9l-11-17-11 17zm13 0 6-9 6 9z",
    ),
  );
  c.font = "bold 25px monospace";
  c.fillText("B–6   /   07", 400, 124);
  c.font = "15px monospace";
  c.fillText("BR INDUSTRIES    01482", 331, 150);
  c.globalAlpha = 1;
  c.strokeStyle = "#808080";
  c.lineWidth = 6;
  c.strokeRect(0, 0, 1024, 256);
  const etch = new T.CanvasTexture(canvas);
  etch.anisotropy = 4;
  const m = panel.material;
  m.normalScale.setScalar(1.24);
  m.onBeforeCompile = (s) => {
    s.uniforms.etch = { value: etch };
    s.vertexShader =
      "varying vec3 patinaPos;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\npatinaPos=position;",
      );
    s.fragmentShader =
      "varying vec3 patinaPos; uniform sampler2D etch;\n" +
      s.fragmentShader.replace(
        "#include <metalnessmap_fragment>",
        `
      #include <metalnessmap_fragment>
      vec2 stampUV = vec2((.13-patinaPos.z)*1.97,(patinaPos.y-.001)*7.88);
      float abrasion = texture2D(etch,stampUV).r-.502;
      float steel = smoothstep(.26,.76,metalnessFactor);
      float brushed = smoothstep(.01,.035,patinaPos.x)*steel;
      float mark = max(0.,abrasion)*brushed;
      diffuseColor.rgb *= mix(vec3(1.08,.84,.67),vec3(.49,.45,.38),steel);
      diffuseColor.rgb += .31*mark;
      metalnessFactor *= 1.-mark;
      roughnessFactor=clamp(roughnessFactor+.06*steel-abs(abrasion)*brushed*.5,.24,.93);
    `,
      );
  };
}

// Project fine surface wear through the existing UV atlas. Keep the imported
// normal and metallic channels intact, including the original painted marks.
let scuffs;
export function scuffedPaint(material) {
  if (
    !material.map ||
    !material.isMeshStandardMaterial ||
    material.transparent ||
    material.name === "arms" ||
    material.onBeforeCompile !== T.Material.prototype.onBeforeCompile
  )
    return;
  if (!scuffs) {
    const sheet = document.createElement("canvas");
    sheet.width = sheet.height = 1024;
    const c = sheet.getContext("2d");
    let seed = 37271;
    const next = () => (seed = Math.imul(seed, 48271) >>> 0) / 4294967296;
    c.fillStyle = "#808080";
    c.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 38000; i++) {
      const x = next() * 1024,
        y = next() * 1024;
      c.globalAlpha = 0.16 + next() * 0.67;
      c.strokeStyle = next() > 0.48 ? "white" : "black";
      c.lineWidth = 0.55 + next() * 1.45;
      const len = 1 + next() ** 14 * 46;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + len, y + (next() - 0.5) * len * 1.6);
      c.stroke();
    }
    scuffs = new T.CanvasTexture(sheet);
    scuffs.wrapS = scuffs.wrapT = T.RepeatWrapping;
    scuffs.anisotropy = 8;
  }
  material.onBeforeCompile = (s) => {
    s.uniforms.scuffs = { value: scuffs };
    s.fragmentShader =
      "uniform sampler2D scuffs;\n" +
      s.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `
    #include <roughnessmap_fragment>
    float abrasion=texture2D(scuffs,vMapUv*3.7).r-.502;
    float fine=texture2D(scuffs,vMapUv.yx*9.8).r-.502;
    diffuseColor.rgb*=clamp(.86+1.45*abrasion+.84*fine,.26,1.6);
    diffuseColor.rgb+=vec3(.28,.25,.21)*max(0.,abrasion-.085);
    roughnessFactor=clamp(roughnessFactor-.074-.56*abrasion-.24*fine,.2,1.);
    `,
      );
  };
  material.needsUpdate = true;
}
