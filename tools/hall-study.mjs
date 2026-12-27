import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdirSync, writeFileSync } from "node:fs";
const out = process.argv[2] || "previews/hall";
mkdirSync(out, { recursive: true });
const server = await createServer({
  server: { host: "127.0.0.1", port: 5195 },
});
await server.listen();
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 810 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await p.route(
    (u) => u.pathname === "/src/main.js",
    async (route) => {
      const res = await route.fetch();
      await route.fulfill({
        response: res,
        body:
          (await res.text()).replaceAll("requestAnimationFrame(frame);", "") +
          `
window.studyGL=renderer.getContext();
window.studyInfo=renderer.info;
window.capture=([x,z,a,b,height,gun])=>{
 inLobby=active=false;$("start").style.display="none";$("hud").style.display="none";$("replayNotice").hidden=true;
 pos.set(x,height,z);yaw=a;pitch=b;room=hallAt(x,z);updateZone(room);
 for(const f of foes) f.root.visible=false;
 hands.visible=!!gun;
 for(let i=0;i<6;i++){last=3000+i*50;frame(last+50);}
};
window.soup=(full)=>{
 // Average sampled albedo in linear space for the diffuse bounce.
 const cache=new Map(),swatch=document.createElement("canvas");
 swatch.width=swatch.height=32;
 const ctx=swatch.getContext("2d",{willReadFrequently:true});
 function average(map){
   if(cache.has(map))return cache.get(map);
   // GPU-compressed prop textures have no canvas-readable pixels.
   if(map.isCompressedTexture||map.isDataTexture)return new T.Color(.31,.31,.31);
   ctx.clearRect(0,0,32,32);
   ctx.drawImage(map.image,0,0,32,32);
   const pixels=ctx.getImageData(0,0,32,32).data;
   const mean=new T.Color(0),pixel=new T.Color();
   for(let i=0;i<pixels.length;i+=4){
     pixel.setRGB(pixels[i]/255,pixels[i+1]/255,pixels[i+2]/255,T.SRGBColorSpace);
     mean.add(pixel);
   }
   cache.set(map,mean.multiplyScalar(1/1024));
   return mean;
 }
 const points=[],v=new V(),a=new V(),b=new V(),c=new V(),mat=new T.Matrix4(),local=new T.Matrix4();
 const transfer=${!!process.env.WORKLIGHT};
 const paint=new T.Color(), faceColor=new T.Color();
 for(const group of [yard,props,world.getObjectByName("Freight / compressor gallery")]) group.traverse(o=>{
 if(!o.isMesh||o.material.transparent||o.material.isMeshBasicMaterial)return;
 const g=o.geometry, att=g.attributes.position, idx=g.index;
 const color=o.material.color.clone();
 if(o.material.userData.cargo)color.multiplyScalar(.39);
 else if(o.material.map!==metalWear&&o.material.map?.image)color.multiply(average(o.material.map));
 if(o.material===road)color.setRGB(.14,.145,.16);
 for(let j=0;j<(o.isInstancedMesh?o.count:1);j++){
 mat.copy(o.matrixWorld);
 if(o.isInstancedMesh){o.getMatrixAt(j,local);mat.multiply(local)}
 const base=color.clone();
 if(transfer && o.instanceColor){o.getColorAt(j,paint);base.multiply(paint)}
 const tint=transfer && o.material.vertexColors && g.attributes.color;
 function point(t,i){t.fromBufferAttribute(att,idx?idx.getX(i):i).applyMatrix4(mat)}
 for(let i=0;i<(idx?idx.count:att.count);i+=3){
 point(a,i);point(b,i+1);point(c,i+2);
 if(!full&&(Math.max(a.x,b.x,c.x)<-1||Math.min(a.x,b.x,c.x)>30||Math.max(a.z,b.z,c.z)<-27||Math.min(a.z,b.z,c.z)>9))continue;
 if(v.subVectors(b,a).cross(new V().subVectors(c,a)).lengthSq()<1e-8)continue;
 if(transfer && (Math.max(a.x,b.x,c.x)<-24 || Math.min(a.x,b.x,c.x)>-2 || Math.max(a.z,b.z,c.z)<-9 || Math.min(a.z,b.z,c.z)>15))continue;
 faceColor.copy(base);
 if(tint){
   faceColor.setRGB(0,0,0);
   for(let k=i;k<i+3;k++)faceColor.add(paint.fromBufferAttribute(tint,idx?idx.getX(k):k));
   faceColor.multiplyScalar(1/3).multiply(base);
 }
 points.push(...a,...b,...c,faceColor.r,faceColor.g,faceColor.b);
 }}});
 const bytes=new Uint8Array(new Float32Array(points).buffer);
 let s="";for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(s)
};`,
      });
    },
  );
  await p.goto(server.resolvedUrls.local[0]);
  await p.waitForSelector("#play:enabled", { timeout: 55000 });
  if (process.env.EXPORT)
    writeFileSync(
      out + (process.env.YARD ? "/yard.f32" : "/hall.f32"),
      Buffer.from(
        await p.evaluate((full) => window.soup(full), !!process.env.YARD),
        "base64",
      ),
    );
  if (process.env.MEASURE) {
    console.log(
      await p.evaluate(() => {
        const gl = window.studyGL;
        const buf = new Uint8Array(4),
          sync = () =>
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        const times = [];
        const results = [];
        for (const shot of [
          [4.2, 16.3, 0, -0.116, 1.58],
          [0, 19, 0, -0.025, 1.65],
          [13.8, -2.1, 0.31, 0.092, 1.65],
        ]) {
          shot[5] = true;
          times.length = 0;
          window.studyInfo.autoReset = false;
          window.studyInfo.reset();
          window.capture(shot);
          sync();
          const calls = window.studyInfo.render.calls / 6;
          for (let i = 0; i < 13; i++) {
            const t = performance.now();
            window.capture(shot);
            sync();
            times.push(+((performance.now() - t) / 6).toFixed(2));
          }
          results.push({ median: times.sort((a, b) => a - b)[6], calls });
          window.studyInfo.autoReset = true;
        }
        return {
          gpu: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
          width: gl.drawingBufferWidth,
          results,
          error: gl.getError(),
        };
      }),
    );
  }
  const views = process.env.IVY
    ? {
        cover: [2.74, 5.84, -.565, -.365, 1.59, true],
        sill: [-12.03, -3.455, .327, -.173, 1.6, true],
        street: [-12.03, -3.55, .327, -.173, 1.6, true],
        dispatch: [-13.55, -10.13, -.2, -.09, 1.6, true],
        loading: [-15.6, 13.31, .46, .06, 1.6, true],
        steps: [-4.54, 6.25, 2.44, .12, 1.6, true],
        base: [-5.59, 7.52, 2.02, -.24, 1.44],
        west: [-22.8, 8.3, -1.23, .056, 1.6, true],
        steam: [2.06, -6.71, -1.054, .15, 1.6, true],
        crest: [9.58, -16.8, -2.96, .128, 1.6, true],
        vine: [7.28, -14.77, -2.56, .576, 1.65],
        weed: [-.74, 22.09, 2.95, -.29, .98],
        baseplate: [9.89,-14.88,2.77,-.395,1.31],
        canal: [24.12, -1.4, -1.24, -.1, 1.6, true],
        corner: [2.76, 19.49, 2.81, .033, 1.6, true],
        intake: [9.96, 4.25, .482, .092, 1.6, true],
      }
    : process.env.PORT
    ? {
        dock: [-19.75, 16.3, 1.03, 0.095, 1.59, true],
        steel: [-8.6, -5.24, -0.31, 0.028, 1.59, true],
        gates: [-13.6, -6.2, -1.03, 0.05, 1.59, true],
        apron: [6.7, 14.2, -0.53, 0.016, 1.59, true],
        west: [-29.2, 14.8, -1.23, 0.07, 1.59, true],
        light: [-1, 15, -0.36, 0.16, 1.59, true],
        yard: [0, 19, 0, -0.025, 1.65, true],
        hall: [13.8, -2.1, 0.31, 0.01, 1.65, true],
      }
    : process.env.LIFT
      ? {
          side: [4.2, 16.3, 0, -0.116, 1.58],
          nose: [0.14, 15.4, -0.92, -0.105, 1.6],
          cab: [5.05, 14.61, 0.29, -0.205, 1.51],
          freight: [-12, 8.52, -0.72, 0.035, 1.65],
          flank: [8.48, 10.66, 2.01, -0.11, 1.58],
          apron: [0, 19, 0, -0.025, 1.65],
          sun: [13.8, -2.1, 0.31, 0.092, 1.65],
          road: [1.6, 4, 0.02, 0.15, 1.65],
        }
      : process.env.YARD
        ? {
            apron: [0, 19, 0, -0.025, 1.65],
            crane: [1.6, 4, 0.02, 0.15, 1.65],
            north: [-1, -9, 0.19, 0.075, 1.65],
            west: [-27.8, 10.6, -0.18, 0.06, 1.65],
            spill: [24.76, 4.55, 0.09, 0.13, 1.65],
            freight: [-12, 8.52, 0.19, 0.112, 1.65],
            lamps: [14.2, 17.4, -0.54, 0.085, 1.65],
            rear: [16, -21.45, 2.95, 0.07, 1.65],
            dock: [-17.5, 20.56, 0.55, 0.13, 1.65],
            mast: [-15.44, 21.5, 0.74, 0.39, 1.65],
            back: [-10.61, -2.16, -2.77, 0.062, 1.65],
            transfer: [-25, -10.51, -2.94, 0.09, 1.65],
            lane: [2.4, -18.54, -2.96, 0.14, 1.65],
          }
        : {
            paint: [12.73, -3.65, 0.28, -0.105, 0.18],
            intake: [15.58, -5.7, 0.98, 0.08, 1.53],
            turbine: [13.8, -2.1, 0.31, 0.092, 1.65],
            close: [11.8, -5.7, 0.54, 0.15, 1.6],
            gallery: [12.4, -11.6, -2.19, 0.25, 1.65],
            gate: [17.8, -6.8, 1.36, 0.06, 1.65],
            yard: [0, 19, 0, -0.025, 1.65],
            weapon: [13.8, -2.1, 0.31, 0.01, 1.65, true],
          };
  for (const [name, view] of Object.entries(views)) {
    if (process.argv.length > 3 && !process.argv.slice(3).includes(name))
      continue;
    await p.evaluate((v) => window.capture(v), view);
    await p.screenshot({ path: out + "/" + name + ".jpg", quality: 96 });
    if (errors.length) throw Error(errors[0].slice(0, 2000));
  }
} finally {
  await browser.close();
  await server.close();
}
