import { fieldDisplay } from "./field.js";
import * as T from "three";

// One instrument atlas for every combination of projection and motion.
// Only the small map and compass textures change as the camera turns.
export function createVisor(renderer) {
  const el = (id) => document.getElementById(id);
  const atlas = document.createElement("canvas");
  const c = atlas.getContext("2d", { willReadFrequently: true });
  function live(canvas) {
    const texture = new T.CanvasTexture(canvas);
    texture.generateMipmaps = false;
    texture.minFilter = T.LinearFilter;
    return texture;
  }
  const radar = live(el("map")),
    tape = live(el("tape")),
    instruments = live(atlas);
  // Stack the left instruments, kill feed, and right weapon readout in
  // a narrow texture. A shot used to upload the entire empty center too.
  const H = 228,
    atlasW = 360,
    half = 255;
  atlas.width = Math.round(atlasW * 1.4);
  atlas.height = Math.round(2 * half * 1.4);
  c.setTransform(atlas.width / atlasW, 0, 0, atlas.height / (2 * half), 0, 0);
  const uniforms = {
    sceneLight: { value: instruments },
    lit: { value: false },
    radar: { value: radar },
    tape: { value: tape },
    instruments: { value: instruments },
    size: { value: new T.Vector2() },
    extent: { value: new T.Vector2() },
    invAngle: { value: new T.Vector2() },
    drift: { value: new T.Vector2() },
    curved: { value: false },
    feed: { value: 0 },
    fade: { value: 1 },
    strip: { value: 0 },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    premultipliedAlpha: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 screen;
      void main(){screen=position.xy;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
      varying vec2 screen;
      uniform sampler2D radar,tape,instruments;
      uniform vec2 size,extent,invAngle,drift;
      uniform float strip,feed,fade;
      uniform bool curved,lit;
      uniform sampler2D sceneLight;
      void main(){
        vec2 p=screen;
        if(curved){
          // A ray from the eye at the origin intersects the inner unit
          // sphere at its normalized direction. No sphere mesh required.
          vec3 surface=normalize(vec3(screen*extent,-1.));
          p=asin(surface.xy)*invAngle;
        }
        vec2 uv=(p-drift)*.5+.5;
        float y=min(uv.y,1.-uv.y);
        if(y<0. || y>=strip || uv.x<0. || uv.x>1.)discard;
        float x=uv.x*size.x;
        float dx=x-size.x*.5;
        if(uv.y>.5 ? (x>178. && abs(dx)>260.) : (x>290. && x<size.x-355.)) discard;
        vec2 q=vec2(uv.x,uv.y<.5?y*.5/strip:1.-y*.5/strip);
        vec2 pos=vec2(x,(1.-q.y)*size.y);
        vec2 src=pos;
        if(uv.y<.5){
          if(x<290.){
            if(pos.y>=size.y*.5+80.)discard;
            src.y+=${half - H}.;
          }else{
            if(pos.y<size.y*.5+60.)discard;
            src+=vec2(${atlasW}.-size.x,${2 * (half - H)}.);
          }
        }
        vec4 ink=texture2D(instruments,vec2(src.x/${atlasW}.,1.-src.y/${2 * half}.));
        ink.rgb*=ink.a;
        if(uv.y<.5 && x<290.)ink*=feed;
        vec2 m=(pos-vec2(24.,8.))/141.;
        if(all(greaterThanEqual(m,vec2(0.))) && all(lessThanEqual(m,vec2(1.)))){
          vec4 map=texture2D(radar,vec2(m.x,1.-m.y)*(286./300.)+7./300.);
          float edge=min(min(m.x,1.-m.x),min(m.y,1.-m.y));
          // Feather the dark backing into the environment. Keep contacts vivid.
          float weight=mix(.72,.98,smoothstep(.24,.72,map.r));
          map.a*=weight*mix(.28,1.,smoothstep(0.,.085,edge));
          ink+=vec4(map.rgb*map.a,map.a)*(1.-ink.a);
        }else if(abs(dx)<260. && pos.y<68.){
          ink=texture2D(tape,vec2(.5+dx/520.,1.-pos.y/68.));
          ink.rgb*=ink.a;
        }
        if(ink.a<.003) discard;
        // Use the existing blurred scene mip for exposure, without a new pass.
        float exposure=.32;
        if(lit){
          vec3 light=textureLod(sceneLight,screen*.5+.5,4.).rgb;
          exposure=smoothstep(.02,.85,dot(light,vec3(.21,.72,.07)));
          ink.rgb*=mix(vec3(1.),clamp(light+.86,.86,1.15),.34);
        }
        float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
        gl_FragColor=ink*fade*(.835+.11*exposure+.052*(grain-.5));
      }`,
  });
  const scene = new T.Scene(),
    camera = new T.Camera();
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);
  let prevMap,
    prevYaw,
    prevPitch,
    prevZone,
    previousTime,
    icon,
    badge,
    owner,
    kit;
  let width = 0,
    signature = "",
    dx = 0,
    dy = 0;
  return ({
    radiance,
    mapTime,
    yaw,
    pitch,
    dt,
    motion,
    zoom,
    operator,
    weapon = operator,
    slot = 0,
    stowed,
    ammo,
    reserve,
    score,
    count,
    range,
    match,
    hp,
    points,
    curved,
    sway,
    elapsed,
    lastPoint,
    display = 0,
  }) => {
    if (el("hud").style.display === "none") return;
    const scale = Math.min(
      1.45,
      innerWidth / 940,
      innerHeight / 540,
      Math.max(0.76, Math.min(innerWidth / 1330, innerHeight / 780)),
    );
    const W = Math.round(innerWidth / scale),
      screenH = innerHeight / scale;
    if (W !== width) {
      width = W;
      uniforms.size.value.set(W, 2 * H);
    }
    const aspect = innerWidth / innerHeight,
      tx = Math.min(0.495, aspect * 0.44),
      ty = tx / aspect;
    if (uniforms.extent.value.y !== ty || uniforms.extent.value.x !== tx) {
      uniforms.extent.value.set(tx, ty);
      const length = Math.hypot(tx, ty, 1);
      uniforms.invAngle.value.set(
        1 / Math.asin(tx / length),
        1 / Math.asin(ty / length),
      );
    }
    uniforms.sceneLight.value = radiance || instruments;
    uniforms.lit.value = !!radiance;
    uniforms.curved.value = curved;
    uniforms.strip.value = H / screenH;
    uniforms.fade.value = 1 - 0.28 * zoom - 0.34 * display;
    uniforms.feed.value = T.MathUtils.clamp(4 - elapsed + lastPoint, 0, 1);
    // Use angular velocity, independent of the body camera and render rate.
    // Bound travel in design pixels so the map stays on-screen.
    if (
      !sway ||
      previousTime === undefined ||
      elapsed < previousTime ||
      dt <= 0
    ) {
      dx = dy = 0;
    } else {
      const rate = 1 / Math.max(dt, 0.004);
      dx = T.MathUtils.damp(
        dx,
        T.MathUtils.clamp((yaw - prevYaw) * rate * 3, -14, 14),
        15,
        dt,
      );
      dy = T.MathUtils.damp(
        dy,
        T.MathUtils.clamp((pitch - prevPitch) * rate * 2, -5, 5),
        15,
        dt,
      );
    }
    const weight = sway ? 1 - zoom : 0;
    uniforms.drift.value.set(
      (2 *
        weight *
        (dx + 4 * motion.strafe + 2 * motion.stride * Math.sin(motion.step))) /
        W,
      (2 *
        weight *
        T.MathUtils.clamp(
          dy +
            3 * motion.land +
            2 * motion.slideImpact +
            motion.stride * Math.cos(2 * motion.step),
          -6,
          6,
        )) /
        screenH,
    );
    previousTime = elapsed;
    const zone = el("zone").textContent;
    if (prevMap !== mapTime) radar.needsUpdate = true;
    if (prevYaw !== yaw || prevZone !== zone) tape.needsUpdate = true;
    prevMap = mapTime;
    prevYaw = yaw;
    prevPitch = pitch;
    prevZone = zone;
    const key = [
      operator.name,
      weapon.weapon,
      slot,
      stowed?.ammo,
      stowed?.reserve,
      Math.ceil(hp),
      score,
      count,
      range,
      match?.scores.map((_, i) => match.score(i)).join("-"),
      ammo,
      reserve,
      points,
      el("timer").textContent,
    ].join("/");
    if (key !== signature) {
      if (owner !== operator || kit !== weapon) {
        icon = new Path2D(
          el("profile").querySelector("path").getAttribute("d"),
        );
        badge = new Path2D(operator.path);
        owner = operator;
        kit = weapon;
      }
      signature = key;
      c.clearRect(0, 0, atlasW, 2 * half);
      c.save();
      c.shadowOffsetY = 1;
      fieldDisplay(c, {
        W: atlasW,
        H: half,
        operator,
        weapon,
        slot,
        stowed,
        ammo,
        reserve,
        hp,
        score,
        count,
        range,
        match,
        points,
        el,
        icon,
        badge,
      });
      c.restore();
      instruments.needsUpdate = true;
    }
    renderer.render(scene, camera);
  };
}
