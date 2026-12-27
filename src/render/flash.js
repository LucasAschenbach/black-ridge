import * as T from "three";

// One camera-facing patch per actor, shared noise, no point lights or shadow draws.
const quad = new T.PlaneGeometry(1, 1);
let noise;
function turbulence() {
  if (noise) return noise;
  const bytes = new Uint8Array(128 * 128);
  let seed = 713;
  for (let i = 0; i < bytes.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    bytes[i] = seed >>> 24;
  }
  noise = new T.DataTexture(bytes, 128, 128, T.RedFormat);
  noise.wrapS = noise.wrapT = T.RepeatWrapping;
  noise.magFilter = noise.minFilter = T.LinearFilter;
  noise.needsUpdate = true;
  return noise;
}

export function actorFlash(body, prop, spill, onFlash) {
  const age = { value: 0 },
    seed = { value: 0 };
  const material = new T.ShaderMaterial({
    uniforms: { age, seed, field: { value: turbulence() } },
    transparent: true,
    depthWrite: false,
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.OneMinusSrcAlphaFactor,
    vertexShader: `
      varying vec2 point;
      varying vec2 axis;
      void main(){
        vec4 center=modelViewMatrix[3];
        axis=normalize(modelViewMatrix[2].xyz).xy;
        point=position.xy*2.;
        center.xy+=point*.43;
        center.z+=.022;
        gl_Position=projectionMatrix*center;
      }`,
    fragmentShader: `
      varying vec2 point;
      varying vec2 axis;
      uniform sampler2D field;
      uniform float age, seed;
      float cloud(vec2 p){
        p+=vec2(seed,seed*.713);
        return .55*texture2D(field,p/128.).r+
               .30*texture2D(field,p/52.).r+
               .15*texture2D(field,p/19.).r;
      }
      void main(){
        vec2 p=point;
        float t=age*18.;
        float strength=1.-smoothstep(.04,1.,t);
        float r=length(p);
        float wind=age*1.45;
        vec2 vapor=p-axis*(.15+wind*.5)-vec2(-wind*.27,wind);
        vec2 drift=vapor*8.-wind*4.;
        float curl=cloud(drift+cloud(drift*2.)*1.6);
        float smoke=smoothstep(.35,.75,curl)*(1.-smoothstep(.03,.22+wind,length(vapor)));
        smoke*=.25*smoothstep(0.,.04,age)*(1.-smoothstep(.055,.31,age));
        vec3 light=vec3(0.);
        if(strength>0.){
          // Project a ragged plume along the prop, with a broken corona end-on.
          vec2 q=p/(.84+.17*sin(seed)+.24*t);
          vec2 jet=axis*.5;
          float u=clamp(dot(q,jet)/(.001+dot(jet,jet)),0.,1.);
          float a=atan(q.y,q.x+.00001)+seed;
          vec2 flow=q*20.-axis*t*4.+t;
          float eddy=cloud(flow+1.6*cloud(flow*2.23));
          float spikes=pow(max(0.,cos(a*5.+sin(a*3.+seed)*1.45)),6.);
          float fingers=pow(max(0.,sin(a*9.+seed+eddy*2.)),10.);
          float width=.085+.21*eddy+.14*spikes+.07*fingers;
          float plume=length(q-u*jet)/(width*(1.-.28*u));
          float fire=max(0.,1.-plume+(eddy-.5)*1.24);
          fire*=1.-.81*u;
          float sparks=0.;
          // Short, individually displaced embers, with fresh directions per burst.
          for(int i=0;i<9;i++){
            vec3 h=texture2D(field,vec2((seed+float(i)*7.)/128.,.127)).rrr;
            h.y=fract(h.x*57.93);
            h.z=fract(h.x*19.61);
            float theta=h.x*31.;
            vec2 dir=normalize(vec2(cos(theta),sin(theta))+axis*1.42);
            float reach=.09+h.y*.32+t*.27;
            float d=dot(p,dir)-reach;
            float sideways=dot(p,vec2(-dir.y,dir.x))-.023*(h.z-.5);
            sparks+=exp(-pow(abs(d)/(.014+h.z*.052),2.)-sideways*sideways*42000.)*(.3+h.y);
          }
          light=vec3(1.,.28,.036)*(fire*fire*3.5+sparks*1.4);
          light+=vec3(1.,.76,.36)*5.*pow(fire,4.);
          light+=vec3(1.,.40,.09)*.29*exp(-r*6.)*(.35+eddy);
        }
        float feather=1.-smoothstep(.70,.97,r);
        gl_FragColor=vec4(light,smoke*feather);
        #include <colorspace_fragment>
        gl_FragColor.rgb=gl_FragColor.rgb*strength*feather+gl_FragColor.a*vec3(.48,.44,.39);
      }`,
  });
  const patch = new T.Mesh(quad, material);
  patch.raycast = () => {};
  patch.visible = false;
  body.add(patch);
  const eye = new T.Vector3();
  let socket;
  function attach(model) {
    prop = model;
    socket = model.getObjectByName("MuzzleSocket");
    patch.visible = false;
    spill.value.w = 0;
  }
  attach(prop);
  return {
    attach,
    trigger() {
      // Fitting a barrel extension moves the socket after equip.
      prop.updateMatrix();
      patch.position.copy(socket.position).applyMatrix4(prop.matrix);
      seed.value = Math.random() * 120;
      age.value = 0;
      patch.visible = true;
      // Keep the burst at the point of discharge as recoil moves the gun.
      patch.updateWorldMatrix(true, false);
      spill.value.fromArray(patch.matrixWorld.elements, 12).setW(1);
      onFlash?.(
        spill.value,
        eye.setFromMatrixPosition(body.matrixWorld),
        prop.name.slice(4),
      );
    },
    clear() {
      patch.visible = false;
      spill.value.w = 0;
    },
    tick(dt) {
      if (!patch.visible) return;
      age.value += dt;
      spill.value.w = Math.max(0, 1 - age.value * 15) ** 2;
      if (age.value >= 0.31) patch.visible = false;
    },
  };
}

// Short side jets light the pressure cloud. Its centre stays at the
// discharge point as the muzzle rises and the player turns past it.
// The same noise tile supplies distant and first-person flashes.
export function muzzleVapour(parent, socket, kit) {
  const scale = kit.scoped
    ? 0.39
    : kit.sidearm
      ? 0.58
      : kit.art === "mp5a5"
        ? 0.79
        : kit.art === "shotgun"
          ? 1.18
          : 1;
  const lifetime = 0.265;
  const count = Math.ceil(lifetime / kit.interval);
  const patches = [];
  let cursor = 0,
    pending = false;
  const direction = new T.Quaternion(),
    inverse = new T.Quaternion();
  const orientation = new T.Euler(0, 0, 0, "YXZ");
  const source = new T.Vector3();
  for (let i = 0; i < count; i++) {
    const age = { value: 0 },
      seed = { value: 0 };
    const material = new T.ShaderMaterial({
      uniforms: {
        age,
        seed,
        field: { value: turbulence() },
        strength: { value: kit.scoped ? 0.23 : 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcAlphaFactor,
      vertexShader: `
        varying vec2 uvPlane;
        void main(){
          uvPlane=position.xy*2.;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `
        uniform sampler2D field;
        uniform float age,seed,strength;
        varying vec2 uvPlane;
        float turbulence(vec2 p){
          p += vec2(seed,seed*.67);
          return texture2D(field,p/128.).r*.52+
            texture2D(field,p/55.).r*.30+texture2D(field,p/24.).r*.18;
        }
        void main(){
          // Two rolls expanding outward, then drifting upward. Advect
          // their texture coordinates too so the pattern follows the gas.
          float t=age*3.77;
          vec2 p=uvPlane;
          float d=sign(p.x);
          float drift=.42*t;
          float reach=.22+.26*(1.-exp(-t*7.));
          vec2 a=p-vec2(d*reach, drift-.15+.11*d*sin(seed));
          vec2 flow=a*vec2(11.,6.)+vec2(-d*t,2.*t);
          float eddy=turbulence(flow*1.35);
          float curl=turbulence(flow+.94*eddy+vec2(-a.y,a.x)*d*3.);
          float rim=1.-smoothstep(.76,.994,length(p*vec2(.98,.9)));
          float mist=1.-smoothstep(.06,.43+.28*t,length(a*vec2(1.13,.77)));
          mist*=smoothstep(.29,.69,curl)*smoothstep(0.,.12,t)*(1.-smoothstep(.18,1.,t));
          float flash=1.-smoothstep(.015,.194,t);
          float tongue=1.-smoothstep(.04,.55,length(a*vec2(.97,1.77))+.34*(.48-curl));
          float gas=flash*(.26+eddy)*tongue;
          vec3 warm=vec3(1.,.345,.066)*gas*(.17+gas*1.08);
          float alpha=.238*mist;
          vec3 ash=mix(vec3(.352,.397,.419),vec3(.86,.61,.41),flash);
          gl_FragColor=vec4(ash*alpha+warm,alpha)*(rim*strength);
        }`,
    });
    const sprite = new T.Mesh(quad, material);
    sprite.name = "Muzzle vapour";
    sprite.visible = false;
    sprite.raycast = () => {};
    sprite.scale.set(0.88 * scale, 0.59 * scale, 1);
    parent.add(sprite);
    patches.push({ sprite, age, seed, start: new T.Vector3(), x: 0, z: 0 });
  }
  return {
    fire() {
      socket.getWorldPosition(source);
      pending = true;
    },
    reset() {
      pending = false;
      for (const { sprite } of patches) sprite.visible = false;
    },
    update(dt, yaw, pitch, body) {
      direction.setFromEuler(orientation.set(pitch, yaw, 0));
      inverse.copy(direction).invert();
      if (pending) {
        const p = patches[cursor++ % patches.length];
        p.age.value = 0;
        p.seed.value = Math.random() * 127;
        p.start.copy(source).applyQuaternion(direction);
        p.x = body.x;
        p.z = body.z;
        p.sprite.visible = true;
        pending = false;
      }
      for (const { age, sprite, start, x, z } of patches) {
        if (!sprite.visible) continue;
        if (age.value >= lifetime) {
          sprite.visible = false;
          continue;
        }
        // Keep a player walking forward from stepping into the view
        // model's much shorter near plane during the last few frames.
        sprite.position.copy(start);
        sprite.position.x += x - body.x;
        sprite.position.z += z - body.z;
        sprite.position.y += age.value * 0.46 * scale;
        sprite.position.applyQuaternion(inverse);
        if (sprite.position.z > -0.34 * scale) sprite.visible = false;
        age.value += dt;
      }
    },
  };
}
