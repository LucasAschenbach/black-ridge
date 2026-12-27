// Fixed-time studies use the real game and the same scene light probes as play.
// node tools/animation-study.mjs control portraits actors weapons
import { chromium } from "playwright";
import { createServer } from "vite";
import { mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { sightProbe, sightStudy } from "./sight-study.mjs";
import { magazineProbe, magazineStudy } from "./magazine-study.mjs";
import { actorTools } from "./actor-study.mjs";
import { shellClock, shellContact } from "../src/game/combat.js";
import { sectorTools } from "./sector-takes.mjs";
import { captureFilm, filmTools } from "./animation-film.mjs";
// Probe the posed glove from the receiver's right side. The lobby index
// should lie outside the receiver even where a selector stands proud.
function portraitContact(T, root) {
  let gun;
  const gloves = [];
  root.traverseVisible((o) => {
    if (o.name.startsWith("Gun_")) gun = o;
    if (
      o.isSkinnedMesh &&
      o.skeleton.bones.some((b) => b.name.includes("RightHandIndex1"))
    )
      gloves.push(o);
  });
  const inverse = gun.matrixWorld.clone().invert();
  const meshes = [],
    material = new T.MeshBasicMaterial({ side: T.DoubleSide });
  gun.traverseVisible((o) => {
    if (!o.isMesh) return;
    const mesh = new T.Mesh(o.geometry, material);
    mesh.matrixWorld.multiplyMatrices(inverse, o.matrixWorld);
    meshes.push(mesh);
  });
  const bones = gloves[0].skeleton.bones;
  const ray = new T.Raycaster(),
    point = new T.Vector3();
  ray.ray.direction.set(-1, 0, 0);
  let gap = Infinity;
  for (const glove of gloves) {
    const indices = glove.geometry.attributes.skinIndex;
    for (let i = 0; i < indices.count; i++) {
      if (!bones[indices.getX(i)].name.includes("RightHandIndex")) continue;
      glove
        .getVertexPosition(i, point)
        .applyMatrix4(glove.matrixWorld)
        .applyMatrix4(inverse);
      ray.ray.origin.set(0.23, point.y, point.z);
      const hit = ray.intersectObjects(meshes, false)[0];
      if (hit) gap = Math.min(gap, point.x - hit.point.x);
    }
  }
  material.dispose();
  const at = (name) =>
    bones.find((b) => b.name.endsWith(name)).getWorldPosition(new T.Vector3());
  const wrist = at("LeftHand");
  const bend = at("LeftHandMiddle1")
    .sub(wrist)
    .angleTo(wrist.sub(at("LeftForeArm")));
  return {
    art: gun.name,
    clearance: gap * gun.scale.x * 1000,
    bend: T.MathUtils.radToDeg(bend),
  };
}

const [, , tag = "animation", ...studies] = process.argv;
const out = "previews/" + tag;
mkdirSync(out, { recursive: true });
const server = await createServer({
  server: { host: "127.0.0.1", port: 5236, hmr: false, watch: null },
});
await server.listen();
const browser = await chromium.launch({ channel: "chrome" });
const width = +(process.env.WIDTH || 1280);
const p = await browser.newPage({
  viewport: { width, height: Math.round((width * 9) / 16) },
});
const errors = [];
p.on("pageerror", (e) => {
  errors.push(e.message);
  console.error(e.message.slice(0, 320));
});
p.on("console", (m) => {
  if (m.type() === "error") {
    errors.push(m.text());
    console.error(m.text().slice(-300));
  }
});
const save = async (name) =>
  p.screenshot({ path: out + "/" + name + ".jpg", quality: 94 });
try {
  if (studies.includes("portraits")) {
    await p.route(
      (u) => u.pathname === "/src/ui/lobby.js",
      async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replace(
          "let lookX =",
          `
        window.checkPortrait = i => (${portraitContact.toString()})(T, actors[i].root);
        window.suitReady = i => {
          let full = false;
          actors[i].root.traverse(o=>{ if(o.isSkinnedMesh && o.material.map?.image?.width===2560)full=true; });
          return full;
        };
        let lookX =`,
        );
        await route.fulfill({ response, body });
      },
    );
  }
  await p.route(
    (u) => u.pathname === "/src/main.js",
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body:
          (await response.text()).replaceAll(
            "requestAnimationFrame(frame);",
            "",
          ) +
          `
import {inspectionTime,performanceFor} from "/src/weapons/weapon-motion.js";
window.checkReload = (missing, available, hz) => {
  const k = window.holdKit(3);
  const rig = viewAssets(k.art).rig;
  const round = rig.getObjectByName("Buckshot");
  ammo = k.mag - missing;
  reserve = available;
  fire = aim = false;
  queuedShot = loading = cool = swapTime = 0;
  model.reset();
  reload();
  const total = loading;
  const frames = [];
  let old = false;
  for (let i=0; loading && i<Math.ceil(hz*total)+2; i++) {
    frame(last + 1000/hz);
    const visible = round.visible;
    if (visible !== old || !loading) frames.push({
      at: (i+1)/hz, visible, ammo, reserve, mag: +$("mag").textContent, remaining: loading,
    });
    old = visible;
  }
  return {total, frames, ammo, reserve, loading};
};
window.breakReload = (start, at, action) => {
  const k = window.holdKit(3);
  const round = viewAssets(k.art).rig.getObjectByName("Buckshot");
  ammo = start;
  reserve = 12;
  fire = aim = false;
  queuedShot = loading = cool = swapTime = 0;
  model.reset();
  const fired = shots;
  const tap = () => {
    window.onkeydown({code:"KeyR"});
    window.onkeyup({code:"KeyR"});
  };
  tap();
  let time = -1;
  for (let i=0; i<at+36; i++) {
    if (i===at) {
      if(action==="reload") tap();
      else {
        const button=action==="fire" ? 0 : 2;
        window.onmousedown({button});
        window.onmouseup({button});
      }
    }
    frame(last+1000/60);
    if(shots>fired && time===-1) time=i-at;
  }
  return {time, fired: shots-fired, visible: round.visible, loading, ammo, reserve, mag: +$("mag").textContent};
};
window.cuffSweep=(kit)=>{
 const k=window.holdKit(kit), rig=viewAssets(k.art).rig;
 const pairs=['L','R'].map(s=>['BoneTwist_01'+s,'IK_Hand_Cntrl_'+s,'UpArm_'+s,'Forearm_'+s].map(n=>rig.getObjectByName(n)));
 const results=[];
 for(const test of ['inspect','reload','fire','draw']){
  model.reset();
  motion.reset(0,5);
  const duration=test==='inspect'?inspectionTime(k):test==='reload'?reloadDuration(k):0.64;
  if(test==='inspect') model.inspect();
  if(test==='fire') model.fire();
  if(test==='draw') model.deploy();
  const max=[0,0,0,0];
  const prev=pairs.map(ps=>ps.map(()=>new T.Quaternion()));
  for(let n=0;n<duration*120;n++){
   const t=n/120;
   model.update({dt:1/120,zoom:0,loading:test==='reload'?duration-t:0,ammo:test==='reload'?0:5,reserve:30,motion,time:t,yaw:0,pitch:0});
   for (let j=0;j<2;j++) {
    for(let i=0;i<4;i++){
      const q=pairs[j][i].quaternion, delta=prev[j][i].angleTo(q);
      if(!Number.isFinite(delta)) throw new Error(k.art+' invalid bone');
      if(n&&delta>max[i]){max[i]=delta}
      prev[j][i].copy(q);
    }
   }
  }
  results.push({test,max:max.map(v=>Math.round(v*180/Math.PI))});
 }
 return results;
};

window.tickLobby=()=>frame(last+34);window.inspectLobby=()=>{for(let i=0;i<32;i++)frame(last+31)};
window.locationView=([x,z,a,b])=>{
  window.holdKit(0);
  for(let j=0;j<20;j++){
    motion.reset(x,z);pos.set(x,1.65,z);yaw=lastYaw=a;pitch=b;
    frame(last+30);
  }
};
(${filmTools.toString()})();
(${sightProbe.toString()})();
(${magazineProbe.toString()})();
(${actorTools.toString()})();
(${sectorTools.toString()})();
window.previewSetup=()=>{
  $("replayNotice").hidden=true;$("play").click();
  for(const f of foes) f.hp=0;
  for(let i=0;i<19;i++){motion.reset(0,5);pos.set(0,1.65,5);yaw=lastYaw=0;pitch=.04;frame(last+32)}
};
window.checkAttention=()=>{
  const f=foes[0], initial=f.p.clone(), hp=f.hp, team=f.team, clear=f.clear;
  const phases=[];
  window.holdKit(2);
  window.waitForIdle(false,0.44);
  function sample(z,side,lineOfSight){
    f.p.set(0,0,z);
    f.team=side;
    f.clear=lineOfSight;
    // Draw without advancing the bots. Only the visible contact changes.
    frame(last);
    phases.push(model.inspectionPhase);
  }
  try{
    f.hp=100;
    sample(9,1,true);   // Behind the camera
    sample(1,1,false);  // Behind cover
    sample(1,0,true);   // Friendly
    sample(1,1,true);   // Enemy in front
  }finally{
    f.p.copy(initial);
    Object.assign(f,{hp,team,clear});
    model.reset();
  }
  return phases;
};
window.previewFrame=({kit,at=0,mode='hip',az=0,low=0,prone=0,speed=0,subject=0,range=3.3,side=0,pitch=0,fireAt=1,aimZ=0,aimY=0,point=[0,5,0,.04]})=>{
  const k=kits[kit];
  $("hud").style.display=mode==="actor"?"none":"";
  if(mode==='actor'){
    const f=pool[subject];
    if(!window.stage){
       const stage=new T.Scene(),eye=new T.PerspectiveCamera(36,view.aspect,.018,10);
       stage.environment=hands.environment;stage.environmentIntensity=.62;stage.background=new T.Color(0x788087);
       const key=new T.DirectionalLight(0xffefd8,3.8);key.position.set(-2,3,1);
       const rim=new T.DirectionalLight(0xcfdfff,4);rim.position.set(1,1,-1.7);
       const floor=new T.Mesh(new T.PlaneGeometry(12,12),new T.MeshStandardMaterial({color:0x555961}));
       floor.rotation.x=-Math.PI*.5;stage.add(floor,key,rim,new T.HemisphereLight(0xdce9fe,0x948f88,1.25));
       window.stage={stage,eye};
    }
    const {stage,eye}=window.stage;
    stage.add(f.root);f.root.visible=f.body.visible=true;
    f.root.position.set(0,0,0);f.root.rotation.set(0,0,0);
    remoteKit(f,k.art);
    const step=h=>f.animate(h,speed,side,0,false,speed,0,false,0,pitch,low,prone,at,fireAt);
    step(0);for(let n=0;n<16;n++)step(1/60);
    const y=1.02-.195*low-.65*prone;
    eye.position.set(Math.sin(az)*range,aimY||y+.12,Math.cos(az)*range+aimZ);
    eye.lookAt(0,aimY||y+(range<2?.36:0),aimZ);
    renderer.setRenderTarget(null);renderer.clear();renderer.render(stage,eye);
    const bones={};
    for (const name of ['Hips','Head',...['Left','Right'].flatMap(s=>['UpLeg','Leg','Foot','ToeBase','Arm','ForeArm','Hand','HandMiddle1','HandMiddle3'].map(b=>s+b))])
      bones[name]=f.root.getObjectByName('mixamorig'+name).getWorldPosition(new T.Vector3()).toArray().map(a=>+a.toFixed(3));
    for (const name of ['MuzzleSocket','Magazine']) bones[name]=f.prop.getObjectByName(name)?.getWorldPosition(new T.Vector3()).toArray().map(a=>+a.toFixed(3));
    cast.add(f.root);f.root.visible=false;
    return bones;
  }
  cast.visible=false;
  window.holdKit(kit);
  ammo=mode==='empty'||mode==='reload'?0:k.mag-1;reserve=k.mag*2;
  zoom=mode==='ads'?1:mode==='transition'?at:0;
  const [x,z,a,b]=point;
  aim=zoom>0;loadingCount=k.mag-ammo;loadingTotal=reloadDuration(k,loadingCount);
  loading=mode==='reload'||mode==='topup'?loadingTotal*(1-at):0;
  motion.reset(x,z);pos.set(x,1.65,z);yaw=lastYaw=a;pitch=b;
  room=hallAt(x,z);updateZone(room);
  const args={zoom,loading,ammo,reserve,lower:0,stowing:false,motion,time:1,yaw,pitch};
  if(mode==="inspect"){
    model.inspect();
    const length=inspectionTime(k);
    for(let i=0;i<Math.floor(at*length*60);i++)model.update({...args,dt:1/60});
  }
  if(mode==='short')window.waitForIdle(true,at);
  if(mode==='fire'||mode==='empty'){
    model.fire();
    for(let i=0;i<Math.floor(at*120);i++)model.update({...args,dt:1/120});
  }
  model.update({...args,dt:0});
  frame(last);
  return renderer.getContext().getError();
}
`,
      });
    },
  );
  await p.goto(server.resolvedUrls.local[0]);
  await p.waitForSelector("#play:enabled", { timeout: 50000 });
  await p.evaluate(
    () => (document.querySelector("#replayNotice").hidden = true),
  );
  if (studies.includes("portraits"))
    for (let i = 0; i < 4; i++) {
      await p.click("#operator button:nth-child(" + (i + 1) + ")");
      await p.evaluate(() => window.inspectLobby());
      await p.waitForFunction(
        (i) => {
          window.tickLobby();
          return window.suitReady(i);
        },
        i,
        { timeout: 15000 },
      );
      await p.evaluate(() => window.tickLobby());
      for (const slot of [0, 1]) {
        if (slot) {
          await p.click('.weaponInfo[data-slot="1"]:visible');
          await p.evaluate(() => window.inspectLobby());
        }
        const { art, clearance, bend } = await p.evaluate(
          (i) => window.checkPortrait(i),
          i,
        );
        console.log(
          art,
          clearance.toFixed(2) + " mm",
          bend.toFixed(1) + " degrees",
        );
        assert.ok(
          Number.isFinite(clearance) && clearance >= 0,
          art + " index clearance",
        );
        assert.ok(bend < (slot ? 40 : 35), art + " support wrist");
        await save("operator" + (i + 1) + (slot ? "-pistol" : ""));
      }
      await p.click('.weaponInfo[data-slot="0"]:visible');
    }
  await p.evaluate(() => window.previewSetup());
  if (studies.includes("short")) {
    const phases = await p.evaluate(() => window.checkAttention());
    assert.ok(phases[0] > 0);
    assert.deepEqual(phases, [phases[0], phases[0], phases[0], 0]);
  }
  if (studies.includes("magazines")) await magazineStudy(p);
  if (studies.includes("cadence")) {
    for (const [missing, available, hz] of [
      [6, 30, 60],
      [5, 3, 20],
      [1, 1, 30],
      [2, 3, 48],
    ]) {
      const result = await p.evaluate(
        ([m, a, h]) => window.checkReload(m, a, h),
        [missing, available, hz],
      );
      const n = Math.min(missing, available);
      assert.ok(Math.abs(result.total - (0.18 + 0.36 * n)) < 1e-6);
      assert.equal(result.loading, 0);
      assert.equal(result.ammo, 6 - missing + n);
      assert.equal(result.reserve, available - n);
      const seated = result.frames.filter((f) => !f.visible && f.remaining > 0);
      assert.equal(result.frames.filter((f) => f.visible).length, n);
      assert.equal(seated.length, n);
      for (const [i, f] of seated.entries()) {
        const seat = shellClock.open + (i + shellContact) * shellClock.period;
        // The visible round must disappear on the simulation tick that seats it.
        assert.ok(f.at >= seat - 1e-6 && f.at < seat + 1 / hz + 1e-6);
        assert.equal(f.ammo, 6 - missing + i + 1);
        assert.equal(f.mag, f.ammo);
        assert.equal(f.reserve, available - i - 1);
        if (i)
          assert.ok(Math.abs(f.at - seated[i - 1].at - 0.36) <= 1 / hz + 1e-6);
      }
      console.log(
        "B-6",
        hz,
        "Hz",
        seated.map((f) => f.mag + " @" + f.at.toFixed(3)).join(", "),
      );
    }
    for (const [start, at, action, put] of [
      [3, 10, "fire", 0],
      [1, 29, "fire", 1],
      [0, 3, "fire", 1],
      [0, 48, "aim", 2],
      [4, 24, "reload", 1],
      [5, 23, "reload", 0],
      [5, 24, "fire", 1],
      [0, 2, "reload", 0],
    ]) {
      const state = await p.evaluate(
        (args) => window.breakReload(...args),
        [start, at, action],
      );
      assert.equal(state.loading, 0);
      assert.equal(state.visible, false);
      assert.equal(state.fired, +(action === "fire"));
      assert.equal(state.reserve, 12 - put);
      assert.equal(state.ammo, start + put - state.fired);
      assert.equal(state.mag, state.ammo);
      if (state.fired) assert.ok(state.time >= 6 && state.time < 32);
      console.log(
        "B-6 interruption",
        action,
        start,
        at,
        state.time,
        state.ammo,
        state.reserve,
      );
    }
  }
  if (studies.includes("locations")) {
    for (const [name, point] of Object.entries({
      gantry: [0, 5, 0, 0.043],
      spill: [24.76, 4.55, 0.09, 0.13],
      sector: [-3.59, 16.3, 1.31, 0.03],
      light: [1.6, 4, 0.02, 0.15],
      north: [9.58, -16.8, -2.96, 0.04],
      grille: [2.74, 5.84, -0.565, 0.067],
      apron: [6.7, 14.2, -0.53, 0.014],
      bay: [16, -21.45, 2.95, 0.07],
      east: [14.2, 17.4, -0.54, 0.085],
      rail: [-17.26, 16.13, 1.19, 0.114],
      aisle: [-1, 15, -0.36, 0.063],
      eaves: [-15.31, -8.3, 2.88, 0.068],
      west: [-16.26, 10.48, -1.55, 0.067],
      hall: [13.8, -2.1, 0.31, 0.06],
      shore: [21.1, 14.2, 0.24, 0.082],
      fan: [-7.8, 11.31, 2.78, 0.061],
    })) {
      await p.evaluate((point) => window.locationView(point), point);
      await save(name);
    }
  }
  if (studies.includes("ground")) {
    const heights = await p.evaluate(() => [
      window.groundCheck(0),
      window.groundCheck(1),
    ]);
    writeFileSync(out + "/stance.json", JSON.stringify(heights, null, 2));
    for (const [id, rows] of heights.entries())
      for (const { t, hand, foot, left, right, gear } of rows) {
        const pose = "rig " + id + " prone " + t;
        assert.ok(
          Math.min(hand, foot, left, right, gear) > -15,
          pose + " below ground",
        );
        if (t >= 0.56 && t <= 0.75)
          assert.ok(Math.abs(hand) < 10, pose + " missed hand plant");
        if (t === 1) assert.ok(Math.abs(gear) < 15, pose + " vest off ground");
      }
  }
  if (studies.includes("feet")) {
    const result = await p.evaluate(() => [
      window.checkFeet(0),
      window.checkFeet(1),
    ]);
    writeFileSync(out + "/feet.json", JSON.stringify(result, null, 2));
    console.table(result[0]);
    console.table(result[1]);
    // Millimetres in world space sampled throughout a full cycle. Sprint
    // has an airborne phase and the rise blends between contact points.
    for (const [i, rig] of result.entries()) {
      for (const [name, span] of Object.entries(rig)) {
        const label = "rig " + i + " " + name;
        assert.ok(span.knee[0] > 0, label + " reversed knee");
        assert.ok(span.separation[0] >= 100, label + " crossed feet");
        assert.ok(span.ground[0] >= -15, label + " boot penetration");
        if (name !== "run" && name !== "rise")
          assert.ok(span.ground[1] <= 15, label + " lost ground contact");
        if (name === "prone" || name === "crawl")
          assert.ok(
            span.elbow[0] >= 30 && span.elbow[0] < 160 && span.elbow[1] < 220,
            label + " elbows",
          );
      }
    }
  }
  if (studies.includes("sights")) await sightStudy(p, save);
  if (studies.includes("film")) await captureFilm(p, out);
  const poses = {};
  async function shot(name, options) {
    const data = await p.evaluate((o) => window.previewFrame(o), options);
    if (options.mode === "actor") poses[name] = data;
    else assert.equal(data, 0);
    await save(name);
  }
  const names = ["rook", "flux", "vale", "flint", "kite", "onyx"];
  for (const [kit, name] of names.entries()) {
    if (process.env.ONLY && !process.env.ONLY.split(",").includes(name))
      continue;
    if (studies.includes("weapons"))
      for (const mode of ["hip", "ads", "reload"])
        await shot(name + "-" + mode, { kit, mode, at: 0.34 });
    if (studies.includes("gesture")) {
      for (const [label, az, at] of [
        ["lift", 0.82, 0.34],
        ["reach", 0.86, 0.51],
        ["turn", 1.21, 0.66],
        ["reverse", -1.16, 0.66],
        ["return", 0.52, 0.874],
        ["tap", 0.66, -0.55],
        ["face", 0.05, 0.65],
        ["side", 1.77, 0.65],
      ]) {
        const result = await p.evaluate((state) => window.stageTake(state), {
          kit,
          subject: kit % 2,
          x: 0,
          z: 4.7,
          heading: 0.12,
          az: 0.12 + az,
          inspect: Math.round(127 * at),
          stare: 1.35,
          distance: 1.61,
          height: 1.43,
        });
        assert.equal(result, 0);
        await save(name + "-gesture-" + label);
      }
    }
    if (studies.includes("raking")) {
      for (const [label, point] of Object.entries({
        port: [-5.42, 16.61, 0.12, 0.064],
        lane: [-5.41, 7.07, -0.32, 0.058],
        south: [16.04, 13.41, 0.4, 0.06],
        door: [-5.31, 15.23, -0.27, 0.048],
        steel: [-6.02, 6.27, 1.23, 0.043],
      }))
        for (const [mode, at] of [
          ["hip", 0],
          ["inspect", 0.34],
          ["reload", 0.542],
        ])
          await shot(name + "-" + label + "-" + mode, { kit, mode, at, point });
    }
    if (studies.includes("idle"))
      for (const at of [0.19, 0.33, 0.61, 0.702, 0.822])
        await shot(name + "-idle-" + at, { kit, mode: "inspect", at });
    if (studies.includes("short"))
      for (const at of [0.24, 0.39, 0.56, 0.71])
        await shot(name + "-short-" + at, { kit, mode: "short", at });
    if (studies.includes("check"))
      for (const at of [
        0.25, 0.33, 0.42, 0.46, 0.54, 0.587, 0.619, 0.654, 0.685, 0.705, 0.766,
        0.81,
      ])
        await shot(name + "-check-" + at, { kit, mode: "inspect", at });
    if (studies.includes("aim"))
      for (const at of [0.4, 0.64, 0.72, 0.78, 0.85, 0.9, 0.98])
        await shot(name + "-aim-" + at, { kit, mode: "transition", at });
    if (studies.includes("charge"))
      for (const at of [
        0.68, 0.702, 0.722, 0.747, 0.778, 0.79, 0.812, 0.835, 0.855, 0.88,
        0.907, 0.93,
      ])
        await shot(name + "-charge-" + at, { kit, mode: "reload", at });
    if (studies.includes("shells"))
      for (const at of [
        0.19, 0.215, 0.232, 0.25, 0.286, 0.305, 0.33, 0.346, 0.378, 0.505,
      ])
        await shot(name + "-feed-" + at, { kit, mode: "reload", at });
    if (studies.includes("shells") && name === "flint")
      for (const at of [0.24, 0.33, 0.41, 0.53, 0.62, 0.7])
        await shot(name + "-topup-" + at, { kit, mode: "topup", at });
    if (studies.includes("sleeves")) {
      const results = await p.evaluate((k) => window.cuffSweep(k), kit);
      for (const { test, max } of results)
        assert.ok(
          max.every((degrees) => degrees < 30),
          name +
            " " +
            test +
            ": abrupt arm rotation at 120 Hz " +
            max.join(" "),
        );
      console.log(
        name,
        "largest arm step",
        Math.max(...results.flatMap((r) => r.max)),
        "degrees",
      );
    }
    if (studies.includes("actions"))
      for (const [mode, times] of [
        ["fire", [0.033, 0.13, 0.24, 0.355]],
        ["reload", [0.13, 0.245, 0.32, 0.43, 0.57, 0.67, 0.77, 0.88]],
      ])
        for (const at of times)
          await shot(name + "-" + mode + "-" + at, { kit, mode, at });
    if (studies.includes("watch")) {
      for (const [label, x, z] of [
        ["apron", -1, 14.5],
        ["dispatch", 0, 5],
        ["berth", -5.42, 16.61],
        ["crane", -5.41, 7.07],
        ["shore", 16.04, 13.41],
      ])
        for (const heading of [1.65, 2.22, 2.71, 3.14, 3.86]) {
          const stance = {
            kit,
            x,
            z,
            heading,
            az: heading - 0.16,
            patrol: true,
            stare: 1.55,
            height: 1.58,
            distance: 1.18,
          };
          assert.equal(
            await p.evaluate((opts) => window.stageTake(opts), stance),
            0,
          );
          await save(name + "-" + label + "-" + heading);
        }
    }
    if (studies.includes("yard")) {
      for (const [label, state] of Object.entries({
        post: {},
        low: { low: 1 },
        prone: { low: 1, prone: 1, stare: 0.34, height: 0.33 },
        walk: { speed: 1.9, az: 2.1 },
        strafe: { side: 2.7, az: 0.18 },
        up: {
          pitch: 0.42,
          az: -1.5,
          distance: 2.25,
          stare: 1.43,
          height: 1.48,
        },
        load: {
          loading: 0.37,
          az: 0.78,
          distance: 2.41,
          stare: 1.25,
          height: 1.32,
        },
        patrol: {
          patrol: true,
          az: 0.53,
          x: -1,
          z: 14.5,
          distance: 2.6,
          height: 1.5,
          stare: 1.25,
        },
        reverse: {
          az: 0.25,
          heading: 0.76,
          distance: 2.19,
          stare: 1.35,
          height: 1.6,
          x: 0,
          z: -3,
        },
        climb: { prone: 0.47, low: 0.52, stare: 0.69, height: 0.6 },
      })) {
        assert.equal(
          await p.evaluate((opts) => window.stageTake(opts), { ...state, kit }),
          0,
        );
        await save(name + "-yard-" + label);
      }
    }
    if (studies.includes("plant")) {
      for (const az of [0.23, 1.58]) {
        for (const prone of [
          0.33, 0.47, 0.54, 0.67, 0.75, 0.824, 0.855, 0.89, 0.933, 1,
        ]) {
          const stance = {
            kit,
            az,
            prone,
            low: 1,
            x: 0,
            z: 5,
            stare: 0.55,
            height: 0.44,
            distance: 2.69,
          };
          assert.equal(
            await p.evaluate((opts) => window.stageTake(opts), stance),
            0,
          );
          await save(name + "-plant-" + az + "-" + prone);
        }
      }
    }
    if (studies.includes("contacts")) {
      for (const [label, opts] of Object.entries({
        helmet: { range: 0.76, az: 1.55, aimY: 1.68, aimZ: 0.12 },
        trigger: { range: 0.79, az: -1.6, aimY: 1.46, aimZ: 0.35 },
        support: { range: 0.83, az: 1.25, aimY: 1.47, aimZ: 0.43 },
        boot: { range: 1.76, az: 1.51, aimY: 0.08, aimZ: 0.02 },
        belly: { range: 3.26, az: 1.54, aimY: 0.106, prone: 1, low: 1 },
      }))
        await shot(name + "-" + label, {
          kit,
          mode: "actor",
          subject: kit % 2,
          ...opts,
        });
    }
    if (studies.includes("actors")) {
      const subject = kit % 2;
      for (const [label, opts] of Object.entries({
        front: {},
        left: { az: 1.55 },
        right: { az: -1.55 },
        low: { az: 1.55, low: 1 },
        kneel: { az: -0.8, low: 1 },
        prone: { az: -1.55, prone: 1 },
        reach: { range: 1.65, az: 0.57 },
        "world-reload": { az: 1.16, at: 0.43 },
        walk: { az: 1.12, speed: 1.8 },
        grip: { range: 1.3, az: -0.48 },
      }))
        await shot(name + "-" + label, {
          kit,
          mode: "actor",
          subject,
          ...opts,
        });
    }
  }
  if (Object.keys(poses).length)
    writeFileSync(out + "/joints.json", JSON.stringify(poses, null, 2));
  assert.deepEqual(errors, []);
  console.log(out, "passed");
} finally {
  await browser.close();
  await server.close();
}
