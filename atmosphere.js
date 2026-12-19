import { sunDepth } from "./hall-light.js";
import { sunlight } from "./daylight.js";
import { floorFinish, paintGLSL } from "./floor-paint.js";
import * as T from "three";

// World-space noise breaks up wet patches without repeating a visible texture tile.
export function weatherRoad(material, texture) {
  const uniforms = {
    screed: { value: texture("assets/concrete_floor_diff_1k") },
    screedNormal: {
      value: texture("assets/concrete_floor_nor_gl_1k", 1, true),
    },
    screedRough: { value: texture("assets/concrete_floor_rough_1k", 1, true) },
    reflectedVP: { value: new T.Matrix4() },
    reflectionMap: { value: null },
    waterTime: { value: 0 },
    mirrorOn: { value: false },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    floorFinish(shader);
    shader.vertexShader =
      "varying vec3 yardPosition;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nyardPosition=position;",
      );
    shader.fragmentShader =
      `
 varying vec3 yardPosition;
 uniform sampler2D reflectionMap,screed,screedNormal,screedRough;
 uniform mat4 reflectedVP;
 uniform bool mirrorOn;
 uniform float waterTime;
 float pavementHash(vec2 p){
 vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
 q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z);
 }
 float wetNoise(vec2 p){
 vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(pavementHash(i),pavementHash(i+vec2(1,0)),f.x),mix(pavementHash(i+vec2(0,1)),pavementHash(i+vec2(1,1)),f.x),f.y);
 }
 ` +
      shader.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `
 #include <roughnessmap_fragment>
 vec2 coord=yardPosition.xz*vec2(.55,.32);
 float wet=smoothstep(.51,.655,wetNoise(coord)*.58+wetNoise(coord*3.2)*.22+wetNoise(coord*9.4)*.12+wetNoise(coord*30.)*.08);
 vec2 edge=abs(yardPosition.xz-vec2(16.5,-7.))-vec2(9.,5.);
 float pool=1.-smoothstep(-1.,1.7,max(edge.x,edge.y)+1.6*(wetNoise(coord*2.)-.5));
 wet=max(wet,pool*smoothstep(.14,.46,wetNoise(coord*.7)*.6+wetNoise(coord*5.)*.32+wetNoise(coord*22.)*.08));
 // Aggregate pokes through the water at the margins. Wheel paths polish
 // the centre of the yard and the return lane through West Transfer.
 float aggregate=texture2D(map,yardPosition.xz*.92).r;
 float grit=wetNoise(coord*38.)-.5;
 float shoulders=smoothstep(.15,.83,wet)*(1.-smoothstep(.85,1.,wet));
 wet=clamp(wet+shoulders*(.39*grit-.27*aggregate),0.,1.);
 vec2 route=abs(abs(yardPosition.x-vec2(0.,-26.)+.27*sin(yardPosition.z*.24))-1.06);
 float tread=1.-smoothstep(.05,.24,min(route.x,route.y));
 float sediment=wetNoise(coord*.47)*.62+wetNoise(coord*4.3)*.25+grit*.13;
 diffuseColor.rgb*=mix(vec3(.57,.61,.62),vec3(1.38,1.21,.93),smoothstep(.19,.62,sediment));
 diffuseColor.rgb*=1.-.33*tread*smoothstep(.12,.53,sediment);
 // Cast slabs meet the asphalt under the four thresholds.
 vec2 bound=abs(yardPosition.xz-vec2(13.,-7.))-vec2(6.48,5.98);
 float inside=1.-smoothstep(-.05,.05,max(bound.x,bound.y));
 vec2 slabUV=yardPosition.xz*vec2(.26,-.26);
 float groove=0.;
 float slabGrain=0.;
 vec3 slabN=vec3(0.,0.,1.);
 vec2 dx=dFdx(slabUV),dy=dFdy(slabUV);
 float jointWidth=.011+fwidth(yardPosition.x)*.5;
 if(inside>.0){
 vec2 joints=abs(fract((yardPosition.xz-vec2(6.5,-13.))/vec2(2.6,2.)+.5)-.5)*vec2(2.6,2.);
 groove=1.-smoothstep(.002,jointWidth,min(joints.x,joints.y));
 slabGrain=textureGrad(screedRough,slabUV,dx,dy).g;
 slabN=textureGrad(screedNormal,slabUV,dx,dy).xyz*2.-1.;
 vec3 concrete=textureGrad(screed,slabUV,dx,dy).rgb;
 float level=wetNoise(coord*.94)*.56+wetNoise(coord*3.1)*.19+wetNoise(coord*11.)*.08+.19*(1.-slabGrain)+.14*(1.-concrete.r);
 float broken=wetNoise(coord*48.)*.12+wetNoise(coord*92.)*.085;
 float film=smoothstep(.427,.60,level+.038*groove+broken-.103);
 float stain=smoothstep(.28,.65,level+broken-.17);
 wet=mix(wet,film,inside);
 diffuseColor.rgb=mix(diffuseColor.rgb,concrete*vec3(.54,.6,.64)*(.72+.5*wetNoise(coord*.53))*(1.-.4*stain),inside);
 }
 ${paintGLSL}
 diffuseColor.rgb*=1.-groove*.63;
 roughnessFactor=mix(mix(.83,.47+.41*slabGrain,inside),.135,wet);
 diffuseColor.rgb*=1.-.46*wet;

 `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
 vec3 dryNormal=normal;
 #include <normal_fragment_maps>

 vec3 tangentN=normalize(mat3(viewMatrix)*vec3(slabN.x,slabN.z,-slabN.y));
 normal=normalize(mix(normal,tangentN,inside));
 normal=normalize(mix(normal,dryNormal,wet*.94));`,
        )
        .replace(
          "#include <opaque_fragment>",
          `
 if(mirrorOn&&wet>.005){
  vec4 proj=reflectedVP*vec4(yardPosition,1.);
  vec2 p=proj.xy/proj.w*.5+.5;
  vec2 ripple=vec2(wetNoise(coord*41.),wetNoise(coord*28.))-.5;
  vec2 cell=yardPosition.xz*.93;
  vec2 offset=fract(cell)-.5;
  float cycle=fract(waterTime*.72+pavementHash(floor(cell)));
  float radius=length(offset);
  float wave=radius-cycle*.44;
  ripple+=pool*offset*exp(-abs(wave)*29.)*sin(wave*122.)*(1.-cycle)*1.9;
  ripple+=pool*.17*vec2(sin(28.*cell.y+waterTime*1.4+sin(cell.x*11.)),cos(cell.x*36.+waterTime));
  vec2 warp=ripple*(.005+.009*(1.-wet))+inside*(slabN.xy*.058+vec2(wetNoise(coord*13.),wetNoise(coord*9.))*.009-.0045);
  float blur=mix(.47+.52*grit+2.2*(1.-wet),.24+2.65*(1.-wet)+.77*slabGrain,inside);
  vec3 reflected=textureLod(reflectionMap,p+warp,blur).rgb;
  float grazing=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
  float fresnel=.038+.085*pool+.69*pow(grazing,2.5);
  outgoingLight=mix(outgoingLight,min(reflected,vec3(3.)),wet*fresnel*(1.-.25*inside));
 }
 #include <opaque_fragment>`,
        );
  };
  return uniforms;
}
export function atmosphere(world) {
  const map = document.createElement("canvas");
  map.width = map.height = 128;
  const ctx = map.getContext("2d");
  for (let j = 0; j < 120; j++) {
    const theta = Math.random() * Math.PI * 2,
      r = Math.random() * 39;
    const x = 64 + r * Math.cos(theta),
      y = 64 + r * Math.sin(theta);
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, 23);
    gradient.addColorStop(0, "#ffffff64");
    gradient.addColorStop(1, "#ffffff00");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  }
  const smoke = new T.CanvasTexture(map),
    plumes = [];
  for (const [x, h] of [
    [5, 17],
    [8, 21],
    [11, 17],
    [14, 21],
  ]) {
    for (let i = 0; i < 12; i++) {
      const sprite = new T.Sprite(
        new T.SpriteMaterial({
          map: smoke,
          color: 0xb0b5b6,
          depthWrite: false,
          fog: false,
        }),
      );
      world.add(sprite);
      plumes.push({ sprite, x, h, offset: i / 12 + Math.random() * 0.045 });
    }
  }
  // Drifting condensate around the floor drains.
  const vapour = [];
  for (const [x, y, z, r] of [
    [-2.95, 0.07, 14, 0.69],
    [2.95, 0.07, 0, 0.82],
  ]) {
    for (let i = 0; i < 10; i++) {
      const puff = new T.Sprite(
        new T.SpriteMaterial({
          map: smoke,
          color: 0xc9d4db,
          depthWrite: false,
          transparent: true,
        }),
      );
      world.add(puff);
      vapour.push({ puff, x, y, z, r, phase: i / 10 });
    }
  }
  const dust = new Float32Array(1350 + 1080);
  for (let i = 0; i < dust.length; i += 3) {
    if (i >= 1350) {
      dust[i] = 7 + 12 * Math.random();
      dust[i + 1] = 8 * Math.random();
      dust[i + 2] = -14 + 11 * Math.random();
      continue;
    }
    dust[i] = Math.random() * 40 - 20;
    dust[i + 1] = Math.random() * 8;
    dust[i + 2] = Math.random() * 47 - 23;
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(dust, 3));
  const points = new T.Points(
    geo,
    new T.PointsMaterial({
      color: 0xffefc9,
      size: 0.037,
      opacity: 0.31,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  // Evaluate the station's sun visibility once per mote. Fade near the
  // lens so a passing particle can never cover the sight picture.
  points.material.onBeforeCompile = (shader) => {
    shader.uniforms.sunDepth = { value: sunDepth };
    shader.uniforms.solar = { value: sunlight };
    shader.vertexShader =
      `
      uniform sampler2D sunDepth;
      uniform vec3 solar;
      varying float glint;
    ` +
      shader.vertexShader.replace(
        "#include <fog_vertex>",
        `
      #include <fog_vertex>
      vec3 p=(modelMatrix*vec4(position,1.)).xyz;
      vec2 uvSun=(p.xy-solar.xy*((p.z+7.)/solar.z)-vec2(13.,5.))/22.+.5;
      float blocker=textureLod(sunDepth,uvSun,0.).r*16.-15.;
      vec2 edge=abs(p.xz-vec2(13.,-7.))-vec2(6.5,6.);
      float outside=smoothstep(-.4,.4,max(edge.x,edge.y));
      float light=mix(.046+1.6*step(p.z,blocker),.59,outside);
      glint=light*smoothstep(.32,1.8,-mvPosition.z);
      gl_PointSize=clamp(gl_PointSize,1.6,10.);
    `,
      );
    shader.fragmentShader =
      "varying float glint;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
      vec2 xy=gl_PointCoord*2.-1.;
      diffuseColor.a*=glint*max(0.,1.-dot(xy,xy))*exp(-3.2*dot(xy,xy));
      #include <opaque_fragment>
    `,
      );
  };
  world.add(points);
  return (time) => {
    for (const { puff, x, y, z, r, phase } of vapour) {
      const t = (time * 0.29 + phase) % 1;
      const size = r * (0.12 + 1.4 * t);
      puff.position.set(
        x - r * t * t * 1.45,
        y + r * t * (1.3 - 0.5 * t),
        z + Math.sin(phase * 31 + t * 4) * t * 0.35,
      );
      puff.scale.set(size * 1.48, size, 1);
      puff.material.rotation = phase * 9 + t;
      puff.material.opacity =
        0.135 *
        (1 - t) *
        Math.min(1, t * 15) *
        (0.69 + 0.31 * Math.sin(time * 2 + x));
    }
    points.position.set(
      Math.sin(time * 0.36) * 1.7,
      0.22 * Math.cos(time * 0.85),
      (time % 60) * 0.045,
    );
    for (const { sprite, x, h, offset } of plumes) {
      const t = (time * 0.062 + offset) % 1,
        s = 2.3 + 7 * t;
      sprite.position.set(
        x - 14 * t * t + Math.cos(x + t * 9) * t,
        h + 9 * t,
        -30 + 0.75 * Math.sin(x + t * 5),
      );
      sprite.scale.set(s * 1.37, s, 1);
      sprite.material.rotation = t * 2 + x;
      sprite.material.opacity = 0.18 * (1 - t) * Math.min(1, t * 12);
    }
  };
}
