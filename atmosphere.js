import * as T from "three";

// World-space noise breaks up wet patches without repeating a visible texture tile.
export function weatherRoad(material) {
  const uniforms = {
    reflectedVP: { value: new T.Matrix4() },
    reflectionMap: { value: null },
    waterTime: { value: 0 },
    mirrorOn: { value: false },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      "varying vec3 yardPosition;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nyardPosition=position;",
      );
    shader.fragmentShader =
      `
 varying vec3 yardPosition;
 uniform sampler2D reflectionMap;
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
 roughnessFactor=mix(.83,.135,wet);
 diffuseColor.rgb*=1.-.46*wet;
 float track=abs(abs(yardPosition.x+.3*sin(yardPosition.z*.29))-1.07);
 diffuseColor.rgb*=1.-.29*(1.-smoothstep(.08,.29,track))*smoothstep(.15,.6,wetNoise(coord*1.4));
 `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
 vec3 dryNormal=normal;
 #include <normal_fragment_maps>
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
  vec3 reflected=texture2D(reflectionMap,p+ripple*.005).rgb;
  float grazing=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
  float fresnel=.038+.085*pool+.69*pow(grazing,2.5);
  outgoingLight=mix(outgoingLight,min(reflected,vec3(3.)),wet*fresnel);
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
  // Drifting condensate around the edge of the pipe rack and floor drains.
  const vapour = [];
  for (const [x, y, z, r] of [
    [-5.9, 5.77, 7.63, 1.22],
    [5.3, 5.81, 7.5, 1.9],
    [-2.95, 0.07, 14, 0.69],
    [2.95, 0.07, 0, 0.82],
  ]) {
    for (let i = 0; i < 10; i++) {
      const puff = new T.Sprite(
        new T.SpriteMaterial({
          map: smoke,
          color: y > 1 ? 0xffefd8 : 0xc9d4db,
          depthWrite: false,
          transparent: true,
        }),
      );
      world.add(puff);
      vapour.push({ puff, x, y, z, r, phase: i / 10 });
    }
  }
  const dust = new Float32Array(1350);
  for (let i = 0; i < dust.length; i += 3) {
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
      size: 0.023,
      opacity: 0.37,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  world.add(points);
  return (time) => {
    for (const { puff, x, y, z, r, phase } of vapour) {
      const t = (time * 0.29 + phase) % 1;
      const size = r * (0.12 + 1.4 * t);
      puff.position.set(
        x - r * t * t * 1.45,
        y + r * (y > 1 ? -1 : 1) * t * (1.3 - 0.5 * t),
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
