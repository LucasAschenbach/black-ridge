// Frame-stepped gameplay preview. The harness only changes the local test page.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const out = mkdtempSync(join(tmpdir(), "black-ridge-")),
  fps = 30,
  frames = 300;
console.log(out);
const b = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("pageerror", console.error);
  page.on("console", (m) => console.log(m.text().slice(0, 180)));
  await page.route(
    (url) => url.pathname === "/src/audio/foley.js",
    async (r) => {
      const res = await r.fetch();
      await r.fulfill({
        response: res,
        body: (await res.text()).replaceAll(
          "ctx.currentTime",
          "window.simTime",
        ),
      });
    },
  );
  await page.route(
    (url) => url.pathname === "/src/main.js",
    async (r) => {
      const res = await r.fetch();
      const script = (await res.text())
        .replaceAll("requestAnimationFrame(frame);", "")
        .replaceAll("audio.currentTime", "window.simTime")
        .replaceAll("src.start();", "src.start(window.simTime);")
        .replace(
          "antialias: true",
          "antialias:true,preserveDrawingBuffer:true",
        );
      await r.fulfill({
        response: res,
        body:
          script +
          `
 window.startTake=async()=>{
   window.simTime=0;audio=new OfflineAudioContext(2,48000*10,48000);master=audio.createGain();master.gain.value=.8;master.connect(audio.destination);
   sounds=foley(audio,master);await sounds.ready;
   frame(0);last=0;active=true;inLobby=false;$("start").classList.remove("lobby");$("start").style.display="none";model.deploy();
   for(const f of foes)f.delay=20;
 };
 window.sampleFrame=(i)=>{
 const t=i/30;window.simTime=t;
 const smooth=(a,b)=>T.MathUtils.smoothstep(t,a,b);
 yaw=.09635*smooth(.45,1.1)-.09635*smooth(1.94,2.85)+.123*smooth(3,4.25)-.12*smooth(4.25,4.96)+.6*smooth(6.07,7.32)-.52*smooth(8.2,9.6);
 pitch=-.031+.008*Math.sin(t*2.3)-.065*smooth(5.45,6.6)+.063*smooth(7.05,8.3);
 aim=i>=31&&i<=54;fire=i>=40&&i<=49;
 if(i===61)reload();
 keys={KeyW:i>=118&&i<213,ShiftLeft:i>=118&&i<173,KeyC:i>=148&&i<161,KeyQ:i>=225&&i<253,KeyE:i>=261&&i<289};
 if(i===148)motion.press("KeyC");
 if(i===164)motion.press("Space");
 frame((i+1)*1000/30);
 if(i%30===0)return [i,score,ammo,pos.x,pos.z];
 };
 window.mixTake=async()=>{
 const buf=await audio.startRendering(),interleaved=new Int16Array(buf.length*2);
 for(let channel=0;channel<2;channel++){
  const a=buf.getChannelData(channel);
  for(let i=0;i<a.length;i++)interleaved[2*i+channel]=Math.tanh(a[i]*1.6)*32767;
 }
 const bytes=new Uint8Array(interleaved.buffer);let str='';
 for(let i=0;i<bytes.length;i+=16384)str+=String.fromCharCode(...bytes.subarray(i,i+16384));
 return btoa(str);
 };
 `,
      });
    },
  );
  await page.goto("http://127.0.0.1:5173");
  await page.waitForSelector("#play:enabled");
  await page.evaluate(() => window.startTake());
  for (let i = 0; i < frames; i++) {
    const info = await page.evaluate((i) => window.sampleFrame(i), i);
    if (info) console.log(info);
    await page.screenshot({
      path: join(out, String(i).padStart(4, "0") + ".jpg"),
      type: "jpeg",
      quality: 94,
    });
  }
  writeFileSync(
    join(out, "mix.pcm"),
    Buffer.from(await page.evaluate(() => window.mixTake()), "base64"),
  );
} finally {
  await b.close();
}
execFileSync("ffmpeg", [
  "-loglevel",
  "error",
  "-y",
  "-framerate",
  String(fps),
  "-i",
  join(out, "%04d.jpg"),
  "-f",
  "s16le",
  "-ar",
  "48000",
  "-ac",
  "2",
  "-i",
  join(out, "mix.pcm"),
  "-c:v",
  "libx264",
  "-preset",
  "fast",
  "-crf",
  "17",
  "-pix_fmt",
  "yuv420p",
  "-movflags",
  "+faststart",
  "-c:a",
  "aac",
  "-b:a",
  "160k",
  "previews/movement.mp4",
]);
