import * as T from "three";

// Draw the site plan once. The same world coordinates work on the asphalt
// and on Freight's slightly higher slab. Red = traffic paint, green = white
// paint, blue = fissures. The black background also keeps mip edges neutral.
const plan = document.createElement("canvas");
plan.width = 2048;
plan.height = 1536;
const ctx = plan.getContext("2d", { alpha: false });
ctx.translate(1024, 768);
ctx.scale(32, 32);
export function paintLine(x, z, w, d, a = 0, white = false) {
  ctx.save();
  ctx.translate(x, z);
  ctx.rotate(-a);
  ctx.fillStyle = white ? "#0f0" : "#f00";
  ctx.fillRect(-w / 2, -d / 2, w, d);
  ctx.restore();
}
const mask = new T.CanvasTexture(plan);
mask.flipY = false;
mask.anisotropy = 8;

export function floorFinish(shader) {
  shader.uniforms.pavingPlan = { value: mask };
  shader.fragmentShader =
    "uniform sampler2D pavingPlan;\n" + shader.fragmentShader;
}

export const paintGLSL = `
 vec2 m=lightPosition.xz;
 vec3 marking=texture2D(pavingPlan,m/vec2(64.,48.)+.5).rgb;
 float tooth=texture2D(map,m*1.76).r;
 float erosion=texture2D(map,m*.37).g;
 float pigment=smoothstep(.04,.31,tooth*.7+erosion*.9);
 vec3 tint=mix(vec3(.83,.465,.06),vec3(.76,.74,.66),marking.g);
 float coverage=smoothstep(.07,.82,marking.r+marking.g)*(.41+.56*pigment);
 diffuseColor.rgb=mix(diffuseColor.rgb,tint*(.48+.85*tooth),coverage);
 diffuseColor.rgb*=1.-marking.b*.84;
`;

export function finishSlab(material) {
  material.onBeforeCompile = (shader) => {
    floorFinish(shader);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      "#include <map_fragment>\n" + paintGLSL,
    );
  };
}

export function serviceMarkings() {
  let seed = 681;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "900 22px sans-serif";
  ctx.fillStyle = "#ad0000";
  ctx.scale(1 / 32, 1 / 32);
  ctx.fillText("KEEP CLEAR", 14 * 32, -9.6 * 32, 93);
  ctx.restore();
  for (const x of [12.6, 15.4]) paintLine(x, -8.1, 0.42, 0.07);
  function fracture(x, z, angle, n, width) {
    ctx.strokeStyle = "#0000e0";
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, z);
    for (let i = 0; i < n; i++) {
      angle += (random() - 0.5) * 0.81;
      const step = 0.05 + 0.13 * random();
      x += Math.cos(angle) * step;
      z += Math.sin(angle) * step;
      ctx.lineTo(x, z);
      if (width > 0.02 && random() < 0.18) {
        ctx.stroke();
        fracture(x, z, angle + (random() < 0.5 ? 1 : -1), 6, 0.013);
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(x, z);
      }
    }
    ctx.stroke();
  }
  for (const [x, z, a] of [
    [11.89, -8.5, 1.3],
    [9.1, -5, 0.34],
    [17.2, -4, -1.7],
    [15.4, -12, 1.95],
    [7.2, -2.4, -0.23],
    [13, -3.3, 2.4],
  ])
    fracture(x, z, a, 18, 0.024);
  ctx.globalCompositeOperation = "multiply";
  for (let i = 0; i < 5000; i++) {
    ctx.fillStyle = "rgba(0,0,0,.72)";
    ctx.fillRect(
      6.5 + random() * 13,
      -13 + random() * 12,
      0.016 + random() * 0.045,
      0.008 + random() * 0.047,
    );
  }
  mask.needsUpdate = true;
}
