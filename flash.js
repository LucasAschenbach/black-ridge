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
      onFlash?.(spill.value, eye.setFromMatrixPosition(body.matrixWorld), prop.name.slice(4));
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
