import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  let closeRequests = 0;
  p.on("request", (r) => {
    if (new URL(r.url()).pathname.endsWith("/concrete_road_barrier_02_close.bin"))
      closeRequests++;
  });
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
 window.linearPrograms=()=>drawScene.linearPasses.map(([pass])=>
   renderer.properties.get(pass.children[0].material).currentProgram?.id);
 window.testClose=()=>{
  const cam=new T.PerspectiveCamera(70,16/9,.025,250);
  cam.position.set(-1.6,1.65,12.76);
  cam.rotation.set(-.285,1.08,0,"YXZ");
  const sizes=()=>{
    const list=[];
    props.traverseVisible(o=>{
      if(o.isInstancedMesh&&o.material?.userData.stone)list.push(o.geometry.index.count/3);
    });
    return list;
  };
  let during;
  try{
    cull.begin(cam,0,900);
    during=sizes();
  }finally{cull.end()}
  return [during,sizes()];
 };
 window.testUploads=()=>{
  const arms=[],normal=[];
  const channelCount={full:0,packed:0,unexpected:0};
  for(const art of ["scarl","mp5a5","shotgun","vss","kestrel","onyx"]){
    viewAssets(art).rig.traverse(o=>{
      if(o.material?.normalMap?.format===T.RGFormat)channelCount.unexpected++;
      if(o.material?.name!=="arms")return;
      arms.push(o.material.map.source);
      normal.push(o.material.normalMap.source);
    });
  }
  for(const f of pool.slice(0,4))f.root.traverse(o=>{
    if(!o.isSkinnedMesh || !o.material.normalMap)return;
    const format=o.material.normalMap.format;
    if(o.material.name==="operator"){
      if(format===T.RGFormat)channelCount.packed++;
      else channelCount.unexpected++;
    }
    if(o.material.name==="Skin"||o.material.name==="Eyes"){
      if(format===T.RGBAFormat)channelCount.full++;
      else channelCount.unexpected++;
    }
  });
  const a=texture("assets/rusty_metal_sheet_diff",1);
  const b=texture("assets/rusty_metal_sheet_diff",3);
  const surfaceFormats=[metalRelief,wall.normalMap,road.normalMap,sheet.normalMap,sheet.roughnessMap];
  props.traverse(o=>{
    const m=o.material;
    if(m?.userData.stone)surfaceFormats.push(m.roughnessMap);
    if(m?.metalnessMap?.format===T.RGFormat && m.metalness>0)channelCount.unexpected++;
  });
  return {arms:arms.length,maps:new Set(arms).size,normals:new Set(normal).size,channelCount,
    surfaceRG:surfaceFormats.length>5 && surfaceFormats.every(t=>t?.format===T.RGFormat),
    tiled:a.source===b.source && a.repeat.x===1 && b.repeat.x===3,
    sky:world.environment===hands.environment && world.environment?.isPMREMTexture && world.environment?.name};
 };
 window.testRespawn=()=>{
  const old=renderer.render, draws=[];
  const saved=$("resolution").value;
  const preset=$("quality").value;
  try{
    renderer.render=function(scene,eye){
      if(scene===world && eye===camera){
        const target=this.getRenderTarget();
        draws.push([target.width,target.height]);
      }
      return old.call(this,scene,eye);
    };
    operator=roster[0]; equip(0);
    zoom=0; aim=false;
    $("resolution").value="auto";
    $("quality").value="1.45";
    resize();
    renderer.setSize(2560,1440,false);
    frame(last+1000/60);
    $("resolution").value="adaptive";
    resize();
    renderer.setSize(2560,1440,false);
    for (const t of [0,2,0]) {
      respawn=t;
      frame(last+1000/60);
    }
    $("resolution").value="1440";
    resize();
    frame(last+1000/60);
    return {draws,error:renderer.getContext().getError()};
  }finally{
    renderer.render=old;
    respawn=0;
    $("resolution").value=saved;
    $("quality").value=preset;
    resize();
  }
 };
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
    // The lens camera must leave the main MSAA pass contiguous.
    operator=roster[2]; equip(0);
    zoom=.7;pass();
    model.reset();zoom=1;pass();
    // Cross the high-DPI allocation boundary with a live S–12. The
    // ocular must survive both resizes while the main HDR format changes.
    model.reset();zoom=.8;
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
    const skinSlots = [], weaponSlots = [], pavingSlots = [];
    for (const {program} of renderer.info.programs) {
      const count = gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS);
      let slots = 0, skin = false, weaponSun = false, paving = false;
      for (let i=0;i<count;i++) {
        const u = gl.getActiveUniform(program,i);
        if (samplerTypes.has(u.type)) slots+=u.size;
        if (u.name === "skinPores") skin = true;
        if (u.name === "staticSun") weaponSun = true;
        if (u.name === "paving") paving = true;
      }
      if (skin) skinSlots.push(slots);
      if (weaponSun) weaponSlots.push(slots);
      if (paving) pavingSlots.push(slots);
    }
    return {paired,metrics,handUpdates,resizeError,skinSlots,weaponSlots,pavingSlots};
  } finally {
    world.userData.sunCached=cached;
    key.updateMatrices=update;
    gl.blitFramebuffer=blit;
  }
};
// In West Transfer the flat concrete face fills the frame. The first
// person depth must not cast a contact halo on this wall. Inspect the AO
// before exposure, grading and film grain. G=0 marks a weapon sample.
window.wallShade=()=>{
  operator=roster[0]; equip(0);
  weapon=fitKit(weapon,9);model.fit(9);
  zoom=0; wallPose=1;
  motion.reset(-25,-23.105);pos.set(-25,1.65,-23.105);
  yaw=lastYaw=-.034;pitch=-.04;
  const draw=renderer.render;
  let air;
  renderer.render=function(scene){
    const mat=scene.children[0]?.material;
    if(mat?.uniforms?.depthStride && mat.fragmentShader.includes("occlusion(coord)"))
      air=this.getRenderTarget();
    return draw.apply(this,arguments);
  };
  try{
    frame(last+1000/60);
    const {width:w,height:h}=air;
    const hdr=air.texture.type===T.HalfFloatType;
    const pixels=hdr?new Uint16Array(w*h*4):new Uint8Array(w*h*4);
    renderer.readRenderTargetPixels(air,0,0,w,h,pixels);
    let rim=0, shaded=0;
    for(let i=w;i<w*(h-1);i++){
      const g=4*i+1;
      if(!pixels[g] || (pixels[g-4]&&pixels[g+4]&&pixels[g-4*w]&&pixels[g+4*w]))continue;
      rim++;
      if(pixels[g+1]<(hdr?0x3b80:239)) shaded++;
    }
    return {rim,shaded};
  }finally{renderer.render=draw}
};
// Freeze the pose under a Freight skylight and render just the visible
// sleeves with the real atlas and with two constant depth controls. This
// detects the whole arm being lit from one reading at the eye.
window.sleeveLight=()=>{
  operator=roster[1];equip(0);
  weapon=fitKit(weapon,9);model.fit(9);
  zoom=wallPose=0;model.reset();
  const W=384,H=216,target=new T.WebGLRenderTarget(W,H);
  const constant=depth=>{
    const tex=new T.DataTexture(new Uint8Array(32*32).fill(depth),32,32,T.RedFormat);
    tex.needsUpdate=true;
    return tex;
  };
  const sky=constant(255), roof=constant(0);
  const samples=[];
  try {
    for (const x of [-12.91,-11.05,-10.85]) {
      motion.reset(x,6);pos.set(x,1.65,6);
      yaw=lastYaw=-.6;pitch=-.08;
      room=hallAt(pos.x,pos.z);updateZone(room);
      frame(last+34);
      const up=hands.children[1].position.clone().applyQuaternion(camera.quaternion).y;
      const hidden=new Set();
      let atlas;
      hands.traverseVisible(o=>{
        if(o.material?.name==="arms")atlas=renderer.properties.get(o.material).uniforms.staticSun;
        else if(o.material?.colorWrite)hidden.add(o.material);
      });
      const original=atlas.value;
      const capture=depth=>{
        atlas.value=depth;
        renderer.setRenderTarget(target);renderer.clear();
        renderer.render(hands,view);
        const rgba=new Uint8Array(W*H*4);
        renderer.readRenderTargetPixels(target,0,0,W,H,rgba);
        return rgba;
      };
      try {
        for(const m of hidden)m.colorWrite=false;
        const normal=capture(original), lit=capture(sky), dark=capture(roof);
        let open=0, shade=0;
        for(let i=1;i<normal.length;i+=4){
          const gain=lit[i]-dark[i];
          if(gain<8)continue;
          const light=(normal[i]-dark[i])/gain;
          if(light>.8)open++;
          if(light<.2)shade++;
        }
        samples.push({x,up,open,shade});
      } finally {
        atlas.value=original;
        for(const m of hidden)m.colorWrite=true;
        renderer.setRenderTarget(null);
      }
    }
    return samples;
  } finally {sky.dispose();roof.dispose();target.dispose()}
};
// A subpixel cornea can contribute a single invalid sample at the edge
// of a moving lid. Read the actual world buffer before film response
// turns this into a 64-pixel patch of black through the bloom pyramid.
window.testDistantActors=()=>{
  const canvas=renderer.getContext();
  if(!renderer.extensions.has("EXT_color_buffer_float"))return null;
  $("quality").value="1.45";
  resize();
  operator=roster[0]; equip(0);
  model.reset();zoom=1;
  motion.reset(0,19);pos.set(0,1.65,19);
  yaw=lastYaw=0;pitch=-.034;room=hallAt(pos.x,pos.z);updateZone(room);
  pausedFrame=false;cast.visible=true;
  const actors=pool.slice(0,4);
  let eyes=0, reduced=0, shadows=0;
  const palettes=new Set(), sources=[];
  for(const f of pool)f.root.visible=false;
  for(const f of actors){
    const skins=new Set();
    f.root.traverse(o=>{
      if(!o.isSkinnedMesh)return;
      skins.add(o.skeleton);
      const source=o.geometry;
      sources.push([o,source]);
      o.onAfterRender=(_renderer,_scene,eye,g)=>{
        if(eye===sun.shadow.camera)shadows++;
        if(eye!==camera)return;
        if(o.material.name==="Eyes")eyes++;
        if(o.material.name==="operator" && g.index.count<source.index.count)
          reduced++;
      };
    });
    const [palette]=skins;
    if(skins.size!==1 || palettes.has(palette)) throw Error("Operator skeleton ownership");
    palettes.add(palette);
    f.root.visible=f.body.visible=true;
    f.root.rotation.set(0,0,0);
    f.spark.clear();
    remoteKit(f,"scarl");
    f.animate(0);
  }
  const draw=renderer.render;
  let hdr,nonFinite=0,frames=0;
  const w=canvas.drawingBufferWidth,h=canvas.drawingBufferHeight;
  const band=new Uint16Array(4*w*144);
  renderer.render=function(scene,eye){
    if(scene===world&&eye===camera)hdr=renderer.getRenderTarget();
    return draw.apply(this,arguments);
  };
  try{
    for(let i=0;i<24;i++){
      for(const [j,f] of actors.entries()){
        const x=(j-1.5)*2.1+.017*i,z=6.9-.76*j+.033*i;
        f.root.position.set(x,0,z);
        f.root.rotation.y=Math.atan2(-x,19-z)+.015*i-.18;
        f.animate(1/60);
      }
      frame(last+1000/60);
      if(sources.some(([o,g])=>o.geometry!==g||!o.visible))
        throw Error("Operator detail leaked into the next simulation step");
      if(!hdr||hdr.texture.type!==T.HalfFloatType||hdr.width!==w)
        throw Error("Missing HDR actor pass");
      renderer.readRenderTargetPixels(hdr,0,Math.floor(h/2)-48,w,144,band);
      for(const sample of band)if((sample&0x7c00)===0x7c00)nonFinite++;
      frames++;
    }
    return {frames,eyes,reduced,shadows,nonFinite,error:canvas.getError()};
  } finally {renderer.render=draw}
};`,
      });
    },
  );
  await p.goto("http://127.0.0.1:5173");
  await p.waitForSelector("#play:enabled", { timeout: 60000 });
  assert.deepEqual(await p.evaluate(() => window.liveRooms), []);
  const warm = await p.evaluate(() => window.linearPrograms());
  assert.equal(warm.length, 3);
  assert(warm.every(Number.isInteger), "Zoom, reconstruction and near blur must be ready at deployment");
  const uploads = await p.evaluate(() => window.testUploads());
  assert(uploads.arms >= 6);
  assert.equal(uploads.maps, 1);
  assert.equal(uploads.normals, 1);
  assert.equal(uploads.channelCount.unexpected, 0);
  assert(uploads.channelCount.full >= 8);
  assert(uploads.channelCount.packed >= 4);
  assert(uploads.surfaceRG);
  assert(uploads.tiled);
  assert.equal(uploads.sky, "sky");
  await p.waitForFunction(() => window.testClose()[0].includes(23822));
  const [detail, restored] = await p.evaluate(() => window.testClose());
  console.log("Barrier triangles by distance", detail, "after rendering", restored);
  assert(detail.some((n) => n < 4048));
  assert.deepEqual(restored, [4048]);
  assert.equal(closeRequests, 1);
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
  const { paired, metrics, handUpdates, resizeError, skinSlots, weaponSlots, pavingSlots } = await p.evaluate(() =>
    window.testPipelines(),
  );
  console.table(metrics);
  console.log({ paired, handUpdates, resizeError, skinSlots, weaponSlots, pavingSlots });
  assert.ok(skinSlots.length && Math.max(...skinSlots) <= 16, "Operator texture budget");
  assert.ok(weaponSlots.length && Math.max(...weaponSlots) <= 16, "First-person texture budget");
  assert.ok(pavingSlots.length && Math.max(...pavingSlots) <= 16, "Road texture budget");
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
    assert.equal(live.resolves, 1);
  }
  assert(balanced.programs <= high.programs + 1);
  assert(low.programs <= balanced.programs);
  assert(again.programs <= balanced.programs);
  const transition = await p.evaluate(() => window.testRespawn());
  assert.equal(transition.error, 0);
  assert.deepEqual(await p.evaluate(() => window.linearPrograms()), warm,
    "First zoom and Adaptive must reuse their preloaded programs");
  assert.equal(transition.draws.length, 5);
  const [auto, playing, respawn, redeployed, fixed] = transition.draws;
  assert.deepEqual(auto, fixed);
  assert(playing[0] < fixed[0] && playing[1] < fixed[1]);
  assert.deepEqual(playing, respawn);
  assert.deepEqual(playing, redeployed);
  assert.deepEqual(fixed, [2560, 1440]);
  const faces = await p.evaluate(() => window.testDistantActors());
  if (faces) {
    console.log("Distant operators", faces);
    assert.deepEqual(faces, {
      frames: 24, eyes: 96, reduced: 96, shadows: 96, nonFinite: 0, error: 0,
    });
  }
  const wall = await p.evaluate(() => window.wallShade());
  console.log("Wall next to view model", wall);
  assert(wall.rim > 100 && wall.shaded < 0.02 * wall.rim, "Weapon halo on a flat wall");
  const sleeves = await p.evaluate(() => window.sleeveLight());
  console.table(sleeves);
  assert(sleeves.every((s) => s.up > 0.9999), "The sky should stay overhead when pitching");
  assert(sleeves.some((s) => s.open > sleeves[0].open + 20 && s.shade > 20),
    "A skylight should split the sleeve as the player crosses the hall");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
