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
    if (m.type() === "error") errors.push(m.text().slice(0, 320));
  });
  await p.route(
    (u) => u.pathname === "/main.js",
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
 window.testRender=()=>{
  const map=sun.shadow.map;
  const size=map.width/3;
  const target=new T.WebGLRenderTarget(size,size,{depthBuffer:false});
  const scene=new T.Scene(),cam=new T.Camera();
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:{atlas:{value:map.depthTexture}},
    vertexShader:"varying vec2 p; void main(){p=uv;gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader:"uniform highp sampler2DShadow atlas;varying vec2 p;void main(){float z=0.;float stepSize=.5;for(int i=0;i<16;i++){z+=stepSize*texture(atlas,vec3(p,z+stepSize));stepSize*=.5;}gl_FragColor=vec4(fract(z*256.),z,0.,1.);}"
  }));
  quad.frustumCulled=false;scene.add(quad);
  function capture(){
    const bytes=new Uint8Array(4*size*size);
    renderer.setRenderTarget(target);
    renderer.render(scene,cam);
    renderer.readRenderTargetPixels(target,0,0,size,size,bytes);
    renderer.setRenderTarget(null);
    return bytes;
  }
  const base=capture(),diff=a=>a.reduce((n,v,i)=>n+(v!==base[i]),0);
  world.updateMatrixWorld();refreshSun();
  const drawn=diff(capture());
  for(const f of foes)f.root.visible=false;
  refreshSun();
  const stale=diff(capture());
  const original=props.children.filter(x=>x.isInstancedMesh).map(o=>[o,o.count,o.instanceMatrix.array.slice()]);
  camera.rotation.y=1.9;cull.begin(camera);
  const reduced=original.some(([o,n])=>o.count<n);
  cull.end();
  const restored=original.every(([o,n,mat])=>o.count===n&&mat.every((x,i)=>x===o.instanceMatrix.array[i]));
  return {drawn,stale,reduced,restored,error:renderer.getContext().getError()};
 };`,
      });
    },
  );
  await p.goto("http://127.0.0.1:5173");
  await p.waitForSelector("#play:enabled", { timeout: 60000 });
  const r = await p.evaluate(() => window.testRender());
  console.log(r);
  assert.deepEqual(errors, []);
  assert(r.drawn > 0);
  assert.equal(r.stale, 0);
  assert(r.reduced && r.restored);
  assert.equal(r.error, 0);
} finally {
  await browser.close();
}
