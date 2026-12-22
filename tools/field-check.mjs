import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdirSync, readFileSync } from "node:fs";
const root = process.argv[3] || ".";
const server = await createServer({
  root,
  server: { host: "127.0.0.1", port: 5197 },
});
await server.listen();
const b = await chromium.launch({ channel: "chrome" });
const p = await b.newPage({ viewport: { width: 1440, height: 810 } });
const out = "previews/map-" + process.argv[2];
mkdirSync(out, { recursive: true });
const errors = [];
p.on("pageerror", (e) => errors.push(String(e)));
p.on("console", (m) => {
  if (m.type() === "error") {
    if (!errors.length) console.log(m.text().slice(-800));
    errors.push(m.text().slice(0, 200));
  }
});
try {
  await p.route(
    (u) => ["/main.js", "/src/main.js"].includes(u.pathname),
    async (r) => {
      const response = await r.fetch();
      await r.fulfill({
        response,
        body:
          (await response.text()).replaceAll(
            "requestAnimationFrame(frame);",
            "",
          ) +
          `
window.poseFrame=()=>frame(last+32);
window.stackBounds=()=>blocks.filter(b=>(b.w===3.1&&b.d===1.325)||b.h===9.6);
// The two bodies of this scan sit in different local frames. A rotated
// bounding box extends below the actual rim, so check the placed vertices.
window.binContacts=()=>{
 const y=[], matrix=new T.Matrix4(), vertex=new T.Vector3();
 props.updateWorldMatrix(true,true);
 props.traverse(mesh=>{
   if(!mesh.isInstancedMesh||!mesh.material.name?.startsWith("metal_trash_can"))return;
   const positions=mesh.geometry.attributes.position;
   for(let i=0;i<mesh.count;i++){
     mesh.getMatrixAt(i,matrix);
     matrix.premultiply(mesh.matrixWorld);
     let min=Infinity;
     for(let j=0;j<positions.count;j++)
       min=Math.min(min,vertex.fromBufferAttribute(positions,j).applyMatrix4(matrix).y);
     y.push(min);
   }
 });
 return y;
};
window.sceneTest=([x,z,a,angle,q,kit=0,hit=false,action])=>{
 if(options.operator!==kit){options.operator=kit;reset()}
 if(!active){$("replayNotice").hidden=true;$("play").click()}
 aim=action==="ads";
 if(action==="reload"){ammo--;reload()}
 if(q){$("quality").value=q;resize()}
 for(let i=0;i<18;i++){
 motion.reset(x,z);pos.set(x,1.65,z);yaw=lastYaw=a;pitch=angle;hp=operator.hp;if(${!!process.env.EMPTY_YARD})for(const foe of foes)foe.hp=0;
 if(i===11&&action==="cycle") model.fire();
 frame(last+32);
 }
 if(hit){
 ray.setFromCamera({x:0,y:0},camera);
 const surface=ray.intersectObjects([yard,props],true)[0];
 impacts.hit(surface);frame(last+31);if(hit===2)for(let i=0;i<16;i++)frame(last+32);
 }
 return [active,camera.position.toArray(),renderer.getContext().getError()]
}
`,
      });
    },
  );
  await p.goto(server.resolvedUrls.local[0]);
  await p.waitForSelector("#play:enabled", { timeout: 55000 });
  if (process.env.PORTRAITS) {
    for (const n of [1, 2, 3, 4]) {
      await p.click("#operator button:nth-child(" + n + ")");
      await p.evaluate(() => {
        for (let i = 0; i < 30; i++) window.poseFrame();
      });
      await p.screenshot({ path: out + "/operator" + n + ".jpg", quality: 94 });
    }
  }
  const actual = await p.evaluate(() => window.stackBounds());
  const wanted = JSON.parse(readFileSync(root + "/tools/sector07.json")).filter(
    (b) => (b.w === 3.1 && b.d === 1.325) || b.h === 9.6,
  );
  if (JSON.stringify(actual) !== JSON.stringify(wanted))
    throw Error("Freight bounds differ from simulation");
  const contacts = await p.evaluate(() => window.binContacts());
  if (contacts.length !== 4 || !contacts.every((y) => Math.abs(y) < 0.001))
    throw Error("Bin rim clearance in metres " + JSON.stringify(contacts));
  console.log(
    "Bin rim clearance in mm",
    contacts.map((y) => (y * 1000).toFixed(3)),
  );
  for (const [name, v] of Object.entries(
    process.env.MOSS
      ? {
          wall: [-1.6, 20.8, 2.38, -0.24],
          cover: [0, 1.8, 0.18, -0.21],
          entry: [3.7, -1.7, -0.85, -0.22],
          lane: [-13.6, -6.2, 0, -0.22],
          rifle: [0, 5, 0, 0.04, 0, 2],
          pump: [0, 5, 0, 0.04, 0, 3],
        }
      : process.env.ARSENAL
        ? Object.fromEntries(
            ["sniper", "pump"].flatMap((key, i) =>
              ["hip", "ads", "cycle", "reload"].map((action) => [
                key + "-" + action,
                [0, 5, 0, 0.04, 0, i + 2, false, action],
              ]),
            ),
          )
        : process.env.DETAILS
          ? {
              gate: [0, 6, 0, 0.53],
              door: [3.2, -4.04, -0.95, 0.18],
              base: [3.7, -1.7, -0.85, -0.22],
              strike: [-8, -6.2, 0, -0.04, 0, 0, true],
              scar: [-8, -6.2, 0, -0.04, 0, 0, 2],
              cement: [4.6, -2.14, -1.57, -0.15, 0, 0, true],
              sniper: [0, 5, 0, 0.04, 0, 2],
              pump: [0, 5, 0, 0.04, 0, 3],
            }
          : {
              service: [3.15, 17.65, -1.16, -0.28],
              gantry: [-23, -4, 0.48, 0.66],
              mast: [-1.6, 20.8, 2.38, 0.03],
              entry: [3.2, -4.04, -0.95, 0.18],
              slick: [3.1, 15.3, -0.48, -0.52],
              ridge: [-18.7, 22.58, -0.54, 0.12],
              cross: [-19.43, 21.75, -0.865, 0.045],
              south: [-17.84, 22.94, -0.338, 0.093],
              low: [-17.6, 22.5, -0.295, -0.062],
              pier: [-12.4, 22.55, -0.24, 0.037],
              freight: [-26.92, 17.55, -0.3, 0.095],
              back: [-8.6, 19.97, 0.78, 0.13],
              port: [-28.78, 18.48, -0.52, 0.11],
              yard: [0, 19, 0, -0.045],
              west: [-29.2, 14.8, -1.23, 0.07],
              steel: [-13.6, -6.2, -1.03, 0.05],
              lane: [1.6, 4, 0.02, 0.055],
              hall: [13.8, -2.1, 0.31, 0.01],
              balanced: [0, 19, 0, -0.045, "1"],
            },
  )) {
    const [playing, position, error] = await p.evaluate(
      (v) => window.sceneTest(v),
      v,
    );
    if (
      !playing ||
      error ||
      Math.hypot(position[0] - v[0], position[2] - v[1]) > 0.1
    )
      throw Error("Camera " + name + " did not settle");
    await p.screenshot({ path: out + "/" + name + ".jpg", quality: 94 });
  }
  if (errors.length) throw Error(errors[0]);
  console.log("Freight bounds, game cameras and GL passed");
} finally {
  await b.close();
  await server.close();
}
