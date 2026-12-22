import * as T from "three";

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
    diffuseColor.rgb*=clamp(.84+1.28*abrasion+.75*fine,.28,1.5);
    diffuseColor.rgb+=vec3(.13,.119,.104)*max(0.,abrasion-.083);
    roughnessFactor=clamp(roughnessFactor-.074-.56*abrasion-.24*fine,.2,1.);
    `,
      );
  };
  material.needsUpdate = true;
}
