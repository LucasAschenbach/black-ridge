import { chromium } from "playwright";
const b = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage({ viewport: { width: 1152, height: 720 } });
  p.on("pageerror", console.error);
  p.on("console", (m) => console.log(m.text().slice(0, 400)));
  await p.route(
    (u) => u.pathname === "/src/main.js",
    async (r) => {
      const res = await r.fetch();
      await r.fulfill({
        response: res,
        body:
          (await res.text()) +
          `
window.inspectActors=(mode)=>{
 inLobby=false;$("start").classList.remove("lobby");$("start").style.display="none";pos.set(0,1.42,18);yaw=0;pitch=-.15;
 for(const [i,f] of foes.entries()){f.root.visible=i<2;f.root.position.set(i%2?1:-1,0,14.7);f.root.rotation.set(0,mode===1?.95:0,0);f.body.visible=mode!==2;f.animate(0);for(let j=0;j<35;j++)f.animate(1/30,mode===1?1.4:0,0,0,mode===2)}
};
`,
      });
    },
  );
  await p.goto("http://127.0.0.1:5173");
  await p.waitForSelector("#play:enabled");
  await p.waitForTimeout(800);
  await p.screenshot({ path: "/tmp/south.jpg" });
  for (let i = 0; i < 3; i++) {
    await p.evaluate((i) => window.inspectActors(i), i);
    await p.waitForTimeout(650);
    await p.screenshot({ path: "/tmp/rig" + i + ".jpg" });
  }
} finally {
  await b.close();
}
