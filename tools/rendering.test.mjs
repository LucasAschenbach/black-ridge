import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error" || /Trying to use \d+ texture units/.test(m.text()))
      errors.push(m.text().slice(0, 320));
  });
  await p.route(
    (u) => u.pathname === "/src/main.js",
    async (r) => {
      const response = await r.fetch();
      await r.fulfill({
        response,
        body:
          (await response.text())
            .replace(
              "captureHall(renderer, world, reflections);",
              "window.liveRooms=Object.keys(captureHall(renderer,world,reflections));window.bakedRooms=reflections;",
            )
            .replaceAll("requestAnimationFrame(frame);", "") +
          `
 window.testRender=()=>{
  const map=sun.shadow.map;
  const width=Math.floor(map.width/3),height=Math.floor(map.height/3);
  const target=new T.WebGLRenderTarget(width,height,{depthBuffer:false});
  const scene=new T.Scene(),cam=new T.Camera();
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:{atlas:{value:map.depthTexture}},
    vertexShader:"varying vec2 p; void main(){p=uv;gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader:"uniform highp sampler2DShadow atlas;varying vec2 p;void main(){float z=0.;float stepSize=.5;for(int i=0;i<16;i++){z+=stepSize*texture(atlas,vec3(p,z+stepSize));stepSize*=.5;}gl_FragColor=vec4(fract(z*256.),z,0.,1.);}"
  }));
  quad.frustumCulled=false;scene.add(quad);
  function capture(){
    const bytes=new Uint8Array(4*width*height);
    renderer.setRenderTarget(target);
    renderer.render(scene,cam);
    renderer.readRenderTargetPixels(target,0,0,width,height,bytes);
    renderer.setRenderTarget(null);
    return bytes;
  }
  const base=capture(),diff=a=>a.reduce((n,v,i)=>n+(v!==base[i]),0);
  world.updateMatrixWorld();refreshSun();
  const drawn=diff(capture());
  for(const f of foes)f.root.visible=false;
  refreshSun();
  const stale=diff(capture());
  // Compare the actual GPU depth atlas after equipping, moving, crouching,
  // going prone and despawning. The player's body must stay out of layer 0.
  const operatorPixels=[];
  motion.reset(-26.52,-5.14);
  let visible=0, gun=false;
  for(const [low,prone,art] of [[0,0,2],[1,0,2],[1,1,2],[0,0,4],[0,0,3]]) {
    motion.crouch=low;
    motion.proneWeight=prone;
    const weapon=fitKit(kits[art],13);
    for(let i=0;i<20;i++)
      localCaster.update(1/60,art===3?3:2,motion,2.46,.01,0,0,weapon,1,0,3,7,0);
    world.updateMatrixWorld();refreshSun();
    localCaster.root.traverseVisible(o=>{
      if(!o.isMesh)return;
      if(o.layers.test(camera.layers)||!o.layers.isEnabled(3))visible++;
      if(o.castShadow&&!o.layers.isEnabled(2))visible++;
    });
    const prop=localCaster.root.getObjectByName("Gun_"+weapon.art);
    gun=false;
    prop.traverseVisible(o=>{if(o.isMesh&&o.layers.isEnabled(2))gun=true;});
    if(!gun)throw Error("Missing weapon silhouette");
    operatorPixels.push(diff(capture()));
    motion.body.x-=.1;
  }
  localCaster.root.visible=false;refreshSun();
  const tracks=diff(capture());
  motion.reset(0,0);
  const original=props.children.filter(x=>x.isInstancedMesh).map(o=>[o,o.count,o.instanceMatrix.array.slice()]);
  camera.rotation.y=1.9;cull.begin(camera);
  const reduced=original.some(([o,n])=>o.count<n);
  cull.end();
  const restored=original.every(([o,n,mat])=>o.count===n&&mat.every((x,i)=>x===o.instanceMatrix.array[i]));
  return {drawn,stale,reduced,restored,tracks,visible,operatorPixels,error:renderer.getContext().getError()};
 };\nwindow.testPipelines=()=>{
  const gl=renderer.getContext();
  $("play").click();
  active=false;
  inLobby=false;
  $("start").style.display="none";
  pausedFrame=false;
  motion.reset(-1.85,20.8);
  pos.set(-1.85,1.65,20.8); yaw=lastYaw=-.47; pitch=.218;
  room=hallAt(pos.x,pos.z); updateZone(room);
  const preset=value=>{$("quality").value=value; resize();};
  let resolves=0;
  const blit=gl.blitFramebuffer;
  gl.blitFramebuffer=function(...args){
    if(args[2]===gl.drawingBufferWidth && args[3]===gl.drawingBufferHeight)resolves++;
    blit.apply(gl,args);
  };
  function sample() {
    resolves=0;
    frame(last);
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    const bytes=new Uint8Array(4*w*h);
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
    let sum=0,squared=0;
    for(let i=0;i<bytes.length;i+=4){
      const a=bytes[i+1]/255;
      sum+=a;
      squared+=a*a;
    }
    const avg=sum/(w*h);
    return {bytes,resolves,programs:renderer.info.programs.length,avg,stdev:Math.sqrt(squared/(w*h)-avg*avg),error:gl.getError()};
  }
  const metrics=[];
  const pass=()=>{const {bytes,...m}=sample();metrics.push(m);return bytes;};
  const diff=(a,b)=>{let n=0;for(let i=0;i<a.length;i+=4)for(let k=0;k<3;k++)n+=(a[i+k]-b[i+k])**2;
    return Math.sqrt(n/(a.length*.75));};
  const cached=world.userData.sunCached;
  const key=hands.children[0].shadow;
  const update=key.updateMatrices;
  let shadows=0;
  key.updateMatrices=function(...args){shadows++;return update.apply(this,args);};
  try {
    preset("1.45");
    operator=roster[3]; equip(0);
    for(let i=0;i<8;i++)frame(last+1000/60);
    shadows=0;
    const high=pass();
    // Force Three to rebind the framebuffer, making both submissions resolve.
    world.userData.sunCached=false;
    const reference=pass();
    world.userData.sunCached=cached;
    const paired=diff(high,reference);
    const handUpdates=shadows;
    preset("1");pass();
    preset("0.75");pass();
    preset("1.45");pass();
    // Live scope copy needs the world colour before the rifle is drawn.
    operator=roster[2]; equip(0);
    zoom=.7;pass();
    zoom=1;pass();
    // Cross the high-DPI allocation boundary with a live S–12. The small
    // colour copy must follow the framebuffer format in both directions.
    zoom=.4;
    const regular=pass();
    renderer.setSize(2560,1440,false);
    pass();
    resize();
    const restored=pass();
    const resizeError=diff(regular,restored);
    // Both bone and morph textures take slots, even in a program with
    // fewer than 16 fragment samplers. Check the linked actor programs
    // as well as browser warnings, including on GPUs with a larger limit.
    const samplerTypes = new Set([gl.SAMPLER_2D,gl.SAMPLER_3D,gl.SAMPLER_CUBE,
      gl.SAMPLER_2D_SHADOW,gl.SAMPLER_2D_ARRAY]);
    const skinSlots = [];
    for (const {program} of renderer.info.programs) {
      const count = gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS);
      let slots = 0, skin = false;
      for (let i=0;i<count;i++) {
        const u = gl.getActiveUniform(program,i);
        if (samplerTypes.has(u.type)) slots+=u.size;
        if (u.name === "skinPores") skin = true;
      }
      if (skin) skinSlots.push(slots);
    }
    return {paired,metrics,handUpdates,resizeError,skinSlots};
  } finally {
    world.userData.sunCached=cached;
    key.updateMatrices=update;
    gl.blitFramebuffer=blit;
  }
};`,
      });
    },
  );
  await p.goto("http://127.0.0.1:5173");
  await p.waitForSelector("#play:enabled", { timeout: 60000 });
  assert.deepEqual(await p.evaluate(() => window.liveRooms), []);
  const stations = await p.evaluate(() => {
    return Object.entries(window.bakedRooms).map(([name, value]) => ({
      name,
      stored: value?.name === name,
      faces: value?.image.length,
      size: value?.image[0].image?.width,
      levels: value?.mipmaps.length,
    }));
  });
  assert.equal(stations.length, 4);
  for (const s of stations) {
    assert(s.stored, "Missing static reflection " + s.name);
    assert.equal(s.faces, 6);
    assert.equal(s.levels, Math.log2(s.size));
  }
  const r = await p.evaluate(() => window.testRender());
  console.log(r);
  assert.deepEqual(errors, []);
  assert(r.drawn > 0);
  assert.equal(r.stale, 0);
  assert.equal(r.tracks, 0);
  assert.equal(r.visible, 0);
  assert(r.operatorPixels.every((p) => p > 20));
  assert(new Set(r.operatorPixels.slice(0, 3)).size === 3);
  assert(r.reduced && r.restored);
  assert.equal(r.error, 0);
  const { paired, metrics, handUpdates, resizeError, skinSlots } = await p.evaluate(() =>
    window.testPipelines(),
  );
  console.table(metrics);
  console.log({ paired, handUpdates, resizeError, skinSlots });
  assert.ok(skinSlots.length && Math.max(...skinSlots) <= 16, "Operator texture budget");
  assert.equal(handUpdates, 2);
  assert.deepEqual(errors, []);
  for (const sample of metrics) {
    assert.equal(sample.error, 0);
    assert(sample.stdev > 0.068 && sample.avg > 0.055 && sample.avg < 0.92);
  }
  assert(paired < 0.7, "single resolve changes the image");
  assert(resizeError < 0.7, "S–12 changed after a high-DPI round trip");
  const [high, reference, balanced, low, again, live] = metrics;
  if (reference.resolves === 2) {
    assert.equal(high.resolves, 1);
    assert.equal(again.resolves, 1);
    assert.equal(live.resolves, 2);
  }
  assert(balanced.programs <= high.programs + 1);
  assert(low.programs <= balanced.programs);
  assert(again.programs <= balanced.programs);
} finally {
  await browser.close();
}
