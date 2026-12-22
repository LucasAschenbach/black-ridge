import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
const tour = !!process.env.TOUR;
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
  });
  const errors = [];
  page.on("pageerror", (e) => {
    console.error(e);
    errors.push(e);
  });
  page.on("console", (m) => {
    if (m.type() === "error") {
      console.log(m.text().slice(0, 1500));
      errors.push(m.text());
    }
  });
  await page.route(
    (u) => u.pathname === "/src/main.js",
    async (r) => {
      const response = await r.fetch();
      const code = await response.text();
      await r.fulfill({
        response,
        body:
          (tour
            ? code
                .replaceAll("requestAnimationFrame(frame);", "")
                .replace(
                  "antialias: true",
                  "antialias:true,preserveDrawingBuffer:true",
                )
            : code) +
          `
window.geometryForBake=()=>{
 const triangles=[],a=new V(),b=new V(),c=new V();
 for(const mesh of yard.children){
 if(mesh.material.transparent)continue;
 const p=mesh.geometry.attributes.position;
 for(let i=0;i<p.count;i+=3){
 a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1);c.fromBufferAttribute(p,i+2);
 if(Math.abs(a.x)>32||Math.abs(a.z)>32||a.y>18)continue;
 if(new T.Triangle(a,b,c).getArea()<.009)continue;
 triangles.push(...a,...b,...c)
 }}
 return {triangles,blocks,sun:[...sunlight]};
};
window.survey=([x,z,a,b,h=1.65])=>{
 inLobby=active=false;$("start").style.display="none";$("inGame").hidden=false;
 pos.set(x,h,z);yaw=a;pitch=b;room=hallAt(x,z);updateZone(room);
 for(const f of foes)f.root.visible=Math.hypot(f.root.position.x-x,f.root.position.z-z)>1.25;
 if(window.cleanView){$("hud").style.display="none";hands.visible=false;for(const f of foes)f.root.visible=false;}
 return open(x,z,.32)
};
window.film=([view,i])=>{
 window.cleanView=true;window.survey(view);last=i*1000/24;
 frame((i+1)*1000/24);
 return renderer.domElement.toDataURL("image/jpeg",.95).split(",")[1];
};`,
      });
    },
  );
  await page.addInitScript(
    ([curve, sway]) => {
      localStorage.setItem("blackridge.hudCurve", curve);
      localStorage.setItem("blackridge.hudSway", sway);
    },
    [process.env.CURVE || "0", process.env.SWAY || "0"],
  );
  await page.goto("http://127.0.0.1:5173");
  await page.waitForSelector("#play:enabled", { timeout: 60000 });
  if (process.env.BAKE)
    writeFileSync(
      "/tmp/black-ridge.json",
      JSON.stringify(await page.evaluate(() => window.geometryForBake())),
    );
  await page.evaluate(
    (clean) => (window.cleanView = clean),
    !!process.env.CLEAN,
  );
  if (tour) {
    const dir = mkdtempSync("/tmp/black-ridge-tour-");
    const paths = [
      [
        [23.8, 1.65, -0.015, 0.23, 1.88],
        [23.85, -2.6, 0.27, 0.09, 1.49],
      ],
      [
        [22.5, -7.62, 1.65, 0.14, 1.1],
        [16.15, -6.63, 1.38, 0.16, 1.68],
      ],
      [
        [15.66, -5.92, 1.08, 0.19, 2.05],
        [13.15, -2.1, 0.36, 0.086, 1.42],
      ],
    ];
    let i = 0;
    for (const [start, end] of paths) {
      for (let j = 0; j < 72; j++) {
        const t = j / 71,
          u = 0.62 * t + 0.38 * t * t * (3 - 2 * t);
        const view = start.map((v, k) => v + (end[k] - v) * u);
        const jpg = await page.evaluate(
          (input) => window.film(input),
          [view, i],
        );
        writeFileSync(
          dir + "/" + String(i++).padStart(4, "0") + ".jpg",
          Buffer.from(jpg, "base64"),
        );
        if (errors.length) throw errors[0];
      }
      console.log(i, "frames");
    }
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-y",
      "-framerate",
      "24",
      "-i",
      dir + "/%04d.jpg",
      "-c:v",
      "libx264",
      "-crf",
      "16",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      "previews/spillway.mp4",
    ]);
  }
  const shots = {
    turbine: [13.8, -2.1, 0.31, 0.092],
    spillway: [23.6, 0.9, -0.07, 0.15],
    gate: [23.3, -7, 1.57, 0.1],
    apron: [0, 19, 0, -0.025],
    freight: [-12, 8, 0.28, 0.18],
    bridge: [3, 2, -0.78, 0.23],
    rotor: [15.77, -5.84, 1.03, 0.16],
    gallery: [12.4, -11.6, -2.19, 0.32],
    mill: [21.2, -8.1, 1.72, 0.15],
  };
  for (const [name, view] of Object.entries(shots)) {
    if (tour) break;
    if (process.argv.length > 2 && !process.argv.includes(name)) continue;
    console.log(name, await page.evaluate((v) => window.survey(v), view));
    await page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          ),
        ),
    );
    await page.screenshot({
      path: (process.env.OUT || "/tmp") + "/" + name + ".jpg",
      quality: 94,
    });
    if (errors.length) throw errors[0];
  }
} finally {
  await browser.close();
}
