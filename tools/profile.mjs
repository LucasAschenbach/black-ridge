// Diagnostic harness only. Measure batches on a fixed path with one GPU
// readback at each boundary. Never force a GPU sync in the playable game.
import { chromium } from "playwright";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  p.on("pageerror", (e) => {
    throw e;
  });
  p.on("console", (m) => {
    if (m.type() === "error") throw new Error(m.text().slice(0, 600));
  });
  await p.route(
    (u) => u.pathname === "/src/main.js",
    async (r) => {
      const response = await r.fetch();
      const code = (await response.text())
        .replaceAll("requestAnimationFrame(frame);", "")
        .replace("  refreshSun();", "  if(!window.hudOnly)refreshSun();")
        .replace(
          "  const radiance = drawScene(",
          "  const radiance = window.hudOnly ? undefined : drawScene(",
        )
        .replace("  reflect(camera,", "  if(!window.hudOnly)reflect(camera,")
        .replace(
          "if (!scoped && !respawn) renderer.render",
          "if (!scoped && !respawn && !window.hudOnly) renderer.render",
        );
      await r.fulfill({
        response,
        body:
          code +
          `
 window.passes=()=>{
 const stats={},draw=renderer.renderBufferDirect;
 renderer.renderBufferDirect=function(cam,s,g,m,o,group){
 const name=(cam===sun.shadow.camera?"sun":cam===view?"hands":cam===camera?"main":cam.isPerspectiveCamera?"reflection":"quad")+"/"+(m.isMeshDepthMaterial?"depth":o.isInstancedMesh?"instanced":o.isSkinnedMesh?"skin":m.type);
 const stat=stats[name]??=[0,0];stat[0]++;stat[1]+=Math.round((group?.count??(g.index||g.attributes.position).count)/3*(o.isInstancedMesh?o.count:1));
 return draw.call(this,cam,s,g,m,o,group);
 };
 window.profile(3,false,1,"1.45",[0,1.65,19]);renderer.renderBufferDirect=draw;
 return stats;
 };
 window.census=()=>{
 const stats=[];
 for(const group of [world,hands])group.children.forEach((g,i)=>{
 let count=0,tris=0;
 g.traverseVisible(o=>{if(!o.isMesh)return;count++;tris+=(o.geometry.index||o.geometry.attributes.position).count/3*(o.isInstancedMesh?o.count:1)});
 if(tris>1000)stats.push([group===world?"world":"hands",i,g===yard?"yard":g===props?"props":g.name,count,Math.round(tris)]);
 });
 const propsCount=[];props.traverse(o=>{if(o.isMesh)propsCount.push([o.name,o.material.name,o.count,Math.round((o.geometry.index||o.geometry.attributes.position).count/3*(o.isInstancedMesh?o.count:1))])});
 return [stats.sort((a,b)=>b[4]-a[4]).slice(0,15),propsCount.sort((a,b)=>b[3]-a[3]).slice(0,12)];
 };
 window.profile=(flags,only,n,quality,place)=>{
  $("quality").value=quality;resize();
  pos.set(...place);sounds ??= {pulse:0};renderer.info.autoReset=false;
  inLobby=active=false;$("start").style.display="none";$("inGame").hidden=false;
  window.hudOnly=only;$("hudCurve").checked=!!(flags&1);$("hudSway").checked=!!(flags&2);
  const gl=renderer.getContext(),buf=new Uint8Array(4);
  const sync=()=>gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,buf);
  const tick=i=>{yaw=Math.sin(i*.11)*.17;elapsed=i/60;last=i*1000/60;frame(last+1000/60)};
  for(let i=-3;i<0;i++)tick(i);
  sync();renderer.info.reset(); const start=performance.now();
  for(let i=0;i<n;i++)tick(i);
  sync();const ms=(performance.now()-start)/n;
  const ext=gl.getExtension("WEBGL_debug_renderer_info");
  return {calls:Math.round(renderer.info.render.calls/n),triangles:Math.round(renderer.info.render.triangles/n),ms:+ms.toFixed(2),gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):"unavailable"};
 };`,
      });
    },
  );
  await p.goto("http://127.0.0.1:5173");
  await p.waitForSelector("#play:enabled", { timeout: 60000 });
  if (process.env.CENSUS) console.log(await p.evaluate(() => window.passes()));
  if (process.env.CENSUS)
    console.log(JSON.stringify(await p.evaluate(() => window.census())));
  if (process.env.BENCH) {
    for (let round = 0; round < Number(process.env.RUNS || 1); round++)
      for (const [name, place] of [
        ["apron", [0, 1.65, 19]],
        ["hall", [-12, 1.65, 7]],
      ]) {
        for (const quality of ["1.45", "1"]) {
          const r = await p.evaluate(
            ([q, place]) => window.profile(3, false, 18, q, place),
            [quality, place],
          );
          console.log(name, quality, r);
        }
      }
  } else if (!process.env.CENSUS)
    for (const only of [true, false]) {
      for (const flags of [0, 1, 2, 3]) {
        const r = await p.evaluate(
          ([flags, only]) =>
            window.profile(flags, only, only ? 60 : 12, "1.45", [0, 1.65, 19]),
          [flags, only],
        );
        console.log(
          only ? "HUD" : "Scene",
          ["Fixed", "Projection", "Movement", "Both"][flags],
          r.ms,
          "ms",
          r.gpu,
        );
      }
    }
} finally {
  await browser.close();
}
