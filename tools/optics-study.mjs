// Render the same handheld movement through the production camera on each pass.
// Usage: node tools/optics-study.mjs previews/optics [gate hall strafe crossing]
import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdirSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { filmTools } from "./animation-film.mjs";
const [, , out = "previews/optics", ...include] = process.argv;
const { COMPARE_SOURCE, BENCH, QUALITY, KIT, FLASH } = process.env;
mkdirSync(out, { recursive: true });
const server = await createServer({
  plugins: COMPARE_SOURCE
    ? [
        {
          name: "compare-scene",
          enforce: "pre",
          load(id) {
            if (!id.startsWith(process.cwd() + "/") || !id.endsWith(".js")) return;
            const file = join(COMPARE_SOURCE, id.slice(process.cwd().length + 1));
            if (existsSync(file)) return readFileSync(file, "utf8");
          },
        },
      ]
    : [],
  server: { host: "127.0.0.1", port: 5257, hmr: false, watch: null },
});
await server.listen();
const browser = await chromium.launch({ channel: "chrome" });
try {
  const width = +(process.env.WIDTH || 1920),
    height = +(process.env.HEIGHT || Math.round(width * 0.5));
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error") {
      console.error(m.text().slice(0, 420));
      errors.push(m.text());
    }
  });
  if (COMPARE_SOURCE) {
    for (const name of ["hall.bin", "freight.bin", "lighting.bin"]) {
      const f = join(COMPARE_SOURCE, name);
      if (existsSync(f))
        await page.route(
          (u) => u.pathname === "/" + name,
          (r) => r.fulfill({ path: f }),
        );
    }
  }
  await page.addInitScript(() => {
    let seed = 716;
    Math.random = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  });
  await page.route(
    (u) => u.pathname === "/src/main.js",
    async (route) => {
      const response = await route.fetch();
      const hook = `
 (${filmTools.toString()})();
 window.setupOptics=()=>{
   $("replayNotice").hidden=true;
   $("play").click();
   active=false; inLobby=false; $("start").style.display="none"; $("hud").style.display="none";
   if(${!!QUALITY}){$("quality").value="${Number(QUALITY)}";resize()}
   window.holdKit(${Number(KIT || 3)});
   for(const f of foes)f.hp=0;
   cast.visible=false;
   const gl=renderer.getContext();
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   return [ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),gl.drawingBufferWidth,
     ...gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES)];
 };
 window.sampleOptics=({p,step,blur,hand,offset,actors})=>{
   const [x,z,a,b,h=1.65]=p;
   window.opticsBlur=blur;
   hands.visible=hand;
   cast.visible=true;
   if(cast.visible){
    for (const f of pool) f.root.visible=f.shadow.visible=false;
    for (const [j,[px,pz,heading,gun=0,low=0,fire=1,speed=0,phase=.27]] of (actors||[]).entries()) {
      const f=pool[j];
      f.root.visible=f.body.visible=true;
      f.root.position.set(px,0,pz); f.root.rotation.set(0,heading,0);
      if(f.rig)f.rig.position.y=slabHeight(px,pz);
      f.shadow.position.set(px,f.rig?.position.y??0,pz);
      f.shadow.visible=true;
      f.spark.clear();
      remoteKit(f,kits[gun].art);
      f.animate(0);
      for(let i=0;i<Math.round(60*phase);i++)
        f.animate(1/60,speed,0,0,false,speed,0,false,0,0,low,0,0,fire);
      if(!fire)f.spark.trigger();
    }
   }
   const mark=(n)=>{
    const xx=x+n*(step[0]||0),zz=z+n*(step[1]||0);
    motion.reset(xx,zz);pos.set(xx,h,zz);yaw=lastYaw=a+n*(step[2]||0);pitch=b+n*(step[3]||0);
    room=hallAt(xx,zz);updateZone(room);
    frame(last+1000/60);
   };
   last=1200;
   for(let j=0;j<${+(process.env.PREROLL || 7)};j++)mark(offset-1);
   mark(offset);
   if(${!!BENCH}){
     const gl=renderer.getContext();
     const pixel=new Uint8Array(4);
     const drain=()=>gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
     const batch=12,elapsed=[];
     const info=renderer.info;
     const live=info.autoReset;
     info.autoReset=false;
     let calls=0,tris=0;
     const run=n=>{
       step[0]=.004;step[1]=.003;step[2]=.006;step[3]=.001;
       info.reset();
       mark(27*Math.sin(n*.047));
       calls+=info.render.calls;
       tris+=info.render.triangles;
     };
     for(let i=0;i<24;i++)run(i);
     const breakdown={};
     if(${!!process.env.PROFILE}){
       const draw=renderer.renderBufferDirect;
       renderer.renderBufferDirect=function(cam,scene,geo,mat,o,g){
         const r=draw.call(this,cam,scene,geo,mat,o,g);
         const url=mat.map?.image?.src?.split("/").at(-1)?.slice(-22) || mat.name || mat.color?.getHexString()||"custom";
         const id=(cam===camera?"view":cam===view?"weapon":"other")+" "+(o.name||o.parent?.name||((o.parent===yard?"yard":"obj")+o.id))+" "+url;
         const n=(g?.count??geo.index?.count??geo.attributes.position.count)/3*(o.isInstancedMesh?o.count:1);
         breakdown[id]=(breakdown[id]||0)+n;return r;
       };
       run(0);run(1);run(2);
       renderer.renderBufferDirect=draw;
     }
     drain();calls=tris=0;
     const count=${Math.max(1, Number(BENCH) || 8)};
     for(let j=0;j<count;j++){
       const start=performance.now();
       for(let i=0;i<batch;i++)run(j*batch+i);
       drain();
       elapsed.push((performance.now()-start)/batch);
     }
     info.autoReset=live;
     elapsed.sort((a,b)=>a-b);
     const avg=a=>Math.round(a/count/batch);
     const ms=a=>+a.toFixed(2);
     return {median:ms(elapsed[count>>1]),mean:ms(elapsed.reduce((a,b)=>a+b)/count),
        calls:avg(calls),triangles:avg(tris),gl:gl.getError(),
        ...(${!!process.env.PROFILE} ? {profile:Object.entries(breakdown).sort((a,b)=>b[1]-a[1]).slice(0,40)}:{})};
   }
   return renderer.getContext().getError();
 };
 `;
      await route.fulfill({
        response,
        body:
          (await response.text())
            .replaceAll("requestAnimationFrame(frame);", "")
            .replace(
              "if (active) update(dt);",
              FLASH ? `if (active) update(dt);
               gunLight.clear();
               ${FLASH !== "actor" ? "model.fire();" : ""}
               ${FLASH !== "local" ? "pool[0].spark.trigger();" : ""}
               gunLight.tick(${+(process.env.FLASH_AGE || 0)});` : "if (active) update(dt);",
            )
            .replace(
              "const drawScene = cinema(renderer);",
              "const drawTest=cinema(renderer);function drawScene(...args){const i=typeof args[4]==='number'?4:5;args[i]=window.opticsBlur??args[i];return drawTest(...args);}",
            ) + hook,
      });
    },
  );
  const startTime = performance.now();
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector("#play:enabled", { timeout: 55000 });
  console.log(await page.evaluate(() => window.setupOptics()));
  console.log("Load time", Math.round(performance.now() - startTime), "ms");
  const hall = [17.32, -5.75, -3.02, -0.18],
    gate = [0, 19, -0.471, 0.212];
  const extra = Object.entries(JSON.parse(process.env.VIEWS || "{}"));
  const other = new Map(extra);
  for (const [name, p, step, blur = 0.4, hand = true, custom] of [
    ...extra.map(([k, v]) => [k, v, [], 0.4, true, true]),
    ["gate", gate, []],
    ["look", [-2.58, 18.3, -0.47, 0.224], [0.04]],
    ["rear", [-1.85, 20.8, -0.47, 0.218], [0.06]],
    ["wide", [0, 19, -0.47, 0.35], [0.06]],
    ["sun", gate, [0, 0, 0.026]],
    ["hall", hall, []],
    ["strafe", hall, [0.108, 0, -0.013]],
    ["crossing", [16.6, -5.85, -2.81, -0.15], [0.095, 0, -0.023]],
    ["turn", hall, [0, 0, -0.07], 0.85],
    ["yard", [0, 19, 0, -0.04], [0, 0, -0.047]],
    ["sign", [14.34, -5.36, -2.89, 0.243], []],
    ["post", [-4.5, 15, 1.31, 0], []],
    ["apron", [-5.62, 13.16, -0.475, 0.014], []],
    ["depot2", [-1.17, 1.91, -2.015, 0.043], []],
    ["bay", [15.35, -1.5, -0.19, 0.095], []],
    ["controls", [15.92, -9.17, -0.74, 0.22], []],
    ["walls3", [-30.282, -11.799, 0.411, 0.182], []],
    ["freight-in", [-13.37, 8.45, -0.099, 0.129], [0.021, -0.08, -0.003]],
    ["freight-out", [-12.1, -0.38, 3.189, 0.071], [-0.032, 0.04, 0.007]],
    ["dispatch", [5.37, -2.36, 0.74, 0.121], [-0.03, -0.076, 0.002]],
    ["shadow", [17.93, -14.4, 2.275, -0.243], [-0.038, 0.009, 0.002]],
    ["intake-wall", [-19, -18.7, -1.51, 0.05], []],
    ["pylon", [-26.7, -18.4, -0.608, 0.73], []],
    ["verge", [4.53, 5.63, -2.47, -0.383], []],
  ]) {
    if (!custom && other.has(name)) continue;
    if (include.length && !include.includes(name)) continue;
    const count = +(process.env.STEPS || 1);
    for (let i = 0; i < count; i++) {
      const code = await page.evaluate((args) => window.sampleOptics(args), {
        p,
        actors: JSON.parse(process.env.ACTORS || "{}")[name],
        step,
        blur,
        hand,
        offset: i,
      });
      assert.equal(code.gl ?? code, 0);
      assert.deepEqual(errors, []);
      if (BENCH) {
        console.log(name, JSON.stringify(code));
        continue;
      }
      await page.screenshot({
        path: out + "/" + name + (count > 1 ? i : "") + ".png",
      });
    }
  }
} finally {
  await browser.close();
  await server.close();
}
