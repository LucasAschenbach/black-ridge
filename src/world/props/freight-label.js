import * as T from "three";

// Print on the scanned surface, following its crushed corners and folds.
// The local coordinates are evaluated before instancing so all four boxes
// can share the original mesh and material, even in the reflection pass.
export function cartonPrint(material, size, center, transform) {
  const paper = document.createElement("canvas");
  paper.width = paper.height = 1024;
  const pen = paper.getContext("2d");
  for (let i = 0; i < 4; i++) {
    pen.save();
    pen.translate(512 * (i % 2) + 256, 512 * Math.floor(i / 2) + 256);
    pen.rotate([0.046, -0.108, -0.038, 0.017][i]);
    pen.translate(i % 2 ? -97 : 93, -115);
    pen.fillStyle = "#dfd5ba";
    pen.fillRect(-94, -58, 188, 115);
    pen.fillStyle = "#292923";
    pen.fillRect(-87, -50, 71, 26);
    pen.font = "bold 19px monospace";
    pen.fillStyle = "#e9ddc9";
    pen.fillText(["DSP", "TR-04", "P-07", "BAY 2"][i], -82, -30);
    pen.fillStyle = "#24221b";
    pen.font = "bold 14px monospace";
    pen.fillText("RUSH / 0" + (i + 2), -9, -33);
    pen.fillRect(-87, -20, 172, 2);
    pen.font = "11px monospace";
    pen.fillText(
      ["FILTER INSERT", "HYDRAULICS", "PANEL SPARES", "RUBBER SEALS"][i],
      -87,
      -6,
    );
    for (let b = -86; b < 83;) {
      const w = 1 + (Math.abs(b * 3 + i * 5) % 4);
      pen.fillRect(b, 0, w, 31);
      b += w + 1 + ((b * b) % 3);
    }
    pen.fillText(
      "93-57" + i + "  2904-" + (507 + i * 27) + "      1/1",
      -86,
      46,
    );
    pen.fillStyle = "#943820";
    pen.fillRect(31, -55, 55, 7);
    pen.restore();
    pen.save();
    pen.translate(512 * (i % 2) + 256, 512 * Math.floor(i / 2) + 256);
    pen.rotate((i - 2) * 0.012);
    pen.fillStyle = "#302821";
    pen.strokeStyle = "#302821";
    pen.lineWidth = 5;
    for (const x of [-176, -148]) {
      pen.beginPath();
      pen.moveTo(x, 106);
      pen.lineTo(x - 12, 128);
      pen.lineTo(x + 12, 128);
      pen.fill();
      pen.fillRect(x - 4, 124, 8, 33);
    }
    pen.fillRect(-190, 161, 56, 5);
    pen.strokeRect(-199, 95, 74, 83);
    pen.font = "bold 32px monospace";
    pen.fillText("BR 0" + (i + 1), -107, 128);
    pen.font = "bold 21px monospace";
    pen.fillText("LOT " + (416 + 37 * i), -105, 161);
    pen.restore();
  }
  const map = new T.CanvasTexture(paper);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const local = new T.Matrix4()
    .makeScale(1 / size.x, 1 / size.y, 1 / size.z)
    .multiply(new T.Matrix4().makeTranslation(-center.x, -center.y, -center.z))
    .multiply(transform);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.cartonSpace = { value: local };
    shader.uniforms.printMap = { value: map };
    shader.vertexShader =
      "uniform mat4 cartonSpace; varying vec4 parcel;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
        #include <begin_vertex>
        parcel=vec4((cartonSpace*vec4(position,1.)).xyz,0.);
        #ifdef USE_INSTANCING
          // The eye and puddle passes can submit the same carton in
          // different slots. Assign its lot by yard side and pallet tier.
          parcel.w=step(instanceMatrix[3].x,0.)+2.*step(instanceMatrix[3].y,2.);
        #endif
      `,
      );
    shader.fragmentShader =
      "uniform sampler2D printMap; varying vec4 parcel;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
        #include <map_fragment>
        vec3 paperTone=diffuseColor.rgb;
        bool endFace=abs(parcel.x)>abs(parcel.z);
        float u=endFace?-parcel.z*sign(parcel.x):parcel.x*sign(parcel.z);
        float tile=mod(floor(parcel.w+.5),4.);
        vec2 faceUV=clamp(vec2(u,parcel.y)+.5,.015,.985);
        vec4 printInk=texture2D(printMap,(faceUV+vec2(mod(tile,2.),floor(tile*.5)))*.5);
        float wear=smoothstep(.018,.19,paperTone.r);
        float soaked=1.-smoothstep(-.49,-.18,parcel.y+.27*paperTone.g);
        float onWall=smoothstep(.39,.46,max(abs(parcel.x),abs(parcel.z)));
        // The shipping slip goes on the broad face. The handling mark
        // repeats on the sides with the same lot number.
        if(endFace)onWall*=1.-smoothstep(-.05,.05,parcel.y);
        diffuseColor.rgb=mix(paperTone,printInk.rgb*(.43+.64*paperTone.r),
          onWall*printInk.a*(.46+.47*wear));
        // Corrugated kraft darkens as moisture wicks up through the base.
        // Keep the paper and the lot number legible in direct window light.
        diffuseColor.rgb*=vec3(.562,.532,.485)*(1.-.52*soaked);
      `,
      );
  };
}

// A shared four-up print atlas keeps every freight label to one draw material.
export function freightLabels() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  const variants = [
    { serial: "BT-0417", weight: "NET 820 KG", block: "UNIT 04 / 17" },
    { serial: "BT-2086", weight: "NET 640 KG", block: "UNIT 20 / 86" },
    { serial: "BT-3152", weight: "NET 910 KG", block: "UNIT 31 / 52" },
    { serial: "BT-7629", weight: "NET 570 KG", block: "UNIT 76 / 29" },
  ];
  variants.forEach((v, i) => {
    const x = (i % 2) * 512,
      y = Math.floor(i / 2) * 256;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "#b8aa82";
    ctx.fillRect(0, 0, 512, 256);
    // Uneven ink and paper wear make the print read as handled stock.
    ctx.fillStyle = "rgba(52,46,34,.10)";
    for (let k = 0; k < 42; k++) {
      const px = (k * 137 + i * 31) % 512,
        py = (k * 71 + i * 19) % 256;
      ctx.fillRect(px, py, 3 + (k % 9), 1 + (k % 3));
    }
    ctx.strokeStyle = "#302f28";
    ctx.lineWidth = 5;
    ctx.strokeRect(12, 12, 488, 232);
    ctx.fillStyle = "#282b27";
    ctx.font = "bold 31px sans-serif";
    ctx.fillText("BR TURBINE PARTS", 28, 53);
    ctx.font = "bold 22px sans-serif";
    ctx.fillText("CAUTION  /  LIFT AT MARKED POINTS", 28, 88);
    ctx.font = "bold 27px monospace";
    ctx.fillText(v.weight, 28, 132);
    ctx.font = "20px monospace";
    ctx.fillText(v.block, 28, 166);
    ctx.font = "bold 19px monospace";
    ctx.fillText("SERIAL " + v.serial, 28, 205);
    // Deterministic barcode bars.
    let bx = 330;
    for (let b = 0; b < 32; b++) {
      const bw = ((b * 7 + i * 3) % 4) + 2;
      ctx.fillRect(bx, 112, bw, 76);
      bx += bw + ((b * 5 + i) % 3) + 1;
      if (bx > 484) break;
    }
    ctx.restore();
  });
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new T.MeshStandardMaterial({
    map,
    color: 0xffffff,
    roughness: 0.96,
    metalness: 0,
    transparent: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  return (yard, x, y, z, angle, index) => {
    const tile = ((index % 4) + 4) % 4;
    const u = (tile % 2) * 0.5,
      v = Math.floor(tile / 2) * 0.5;
    const geometry = new T.PlaneGeometry(0.34, 0.2);
    const uv = geometry.attributes.uv;
    for (let i = 0; i < 4; i++)
      uv.setXY(i, u + 0.005 + 0.49 * uv.getX(i), 0.505 - v + 0.49 * uv.getY(i));
    const label = new T.Mesh(geometry, material);
    label.position.set(x, y, z);
    label.rotation.y = angle;
    yard.add(label);
  };
}
