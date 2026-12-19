import { sunDepth } from "./hall-light.js";
import { lightGrid } from "./irradiance.js";
import { sunlight } from "./daylight.js";
import * as T from "three";

const rayFunctions = ` float linearDepth(float depth){
   return 6.25/(250.-249.975*depth);
 }
 float distanceAt(vec2 p){
   return linearDepth(texture2D(depthMap,p).r);
 }
 float rand(vec2 p){
   uvec2 cell=uvec2(max(p,vec2(0.)));
   uint v=cell.x*1664525u+cell.y*1013904223u;
   v=(v^(v>>16u))*2246822519u;
   v=(v^(v>>13u))*3266489917u;
   return float(v^(v>>16u))*(1./4294967296.);
 }
 vec3 cameraPoint(vec2 uv){
 return vec3((uv-.5)*vec2(pixel.y/pixel.x,1.)/focal,-1.)*distanceAt(uv);
 }

`;

// Preserve linear highlights until the final display transform. The depth buffer
// also gives the full-screen pass contact shadows along intersecting surfaces.
export function cinema(renderer) {
  const target = new T.WebGLRenderTarget(1, 1, {
    type: renderer.extensions.has("EXT_color_buffer_float")
      ? T.HalfFloatType
      : T.UnsignedByteType,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
    samples: 2,
  });
  target.texture.generateMipmaps = true;
  target.texture.minFilter = T.LinearMipmapLinearFilter;
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const scene = new T.Scene(),
    size = new T.Vector2();
  const uniforms = {
    frame: { value: target.texture },
    metering: { value: null },
    previousMeter: { value: null },
    blend: { value: 1 },
    sunDepth: { value: sunDepth },
    gridLight: { value: lightGrid },
    eye: { value: new T.Matrix4() },
    solar: { value: sunlight },
    reprojection: { value: new T.Matrix4() },
    shutter: { value: 0 },
    lens: { value: 0 },
    exposureScale: { value: 1 },
    grainScale: { value: 1 },
    depthMap: { value: target.depthTexture },
    pixel: { value: new T.Vector2() },
    clock: { value: 0 },
    focal: { value: 1 },
    sunUV: { value: new T.Vector2() },
    backlight: { value: 0 },
  };
  // One bilateral resolve for shafts, depth, contact shade and sun glare.
  // Compute expensive neighbourhood searches once per four output pixels.
  const air = new T.WebGLRenderTarget(1, 1, {
    type: target.texture.type,
    format: T.RGBAFormat,
    depthBuffer: false,
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
  });
  const volume = new T.Scene();
  const quad = new T.PlaneGeometry(2, 2);
  const airMaterial = new T.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec2 coord;
    void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
    varying vec2 coord;
    uniform sampler2D depthMap,sunDepth;
    uniform highp sampler3D gridLight;
    uniform mat4 eye;
    uniform vec3 solar;
    uniform float focal;
    uniform vec2 pixel;
    ${rayFunctions}
 uniform float backlight;
 uniform vec2 sunUV;
 // Sample open sky toward the sun. Railings, roof lines and the crane
 // interrupt the light path, and fully enclosed views have no shafts.
 float scatter(vec2 uv){
   if(backlight<=.001)return 0.;
   vec2 delta=sunUV-uv;
   float angle=length(delta*vec2(pixel.y/pixel.x,1.))/focal;
   if(angle>1.05)return 0.;
   float falloff=exp(-4.1*angle);
   float air=0.;
   float jitter=rand(gl_FragCoord.xy);
   for(int i=0;i<16;++i){
      float t=(float(i)+jitter)*.0625;
      vec2 p=uv+delta*t;
      float sky=step(.999997,texture2D(depthMap,p).r);
      air+=sky*(1.-t*.64);
   }
   float dist=distanceAt(uv);
   float depthFade=smoothstep(1.,16.,dist);
   return backlight*falloff*air*.023*(.22+.78*depthFade);
 }
 // Distorted output pixels can skip or repeat a depth texel. Reconstruct
 // each position on the source grid, including the spiral samples, so the
 // ray and its depth always describe the same point on the surface.
 vec3 surfaceAt(ivec2 cell,ivec2 bounds){
   cell=clamp(cell,ivec2(0),bounds-1);
   vec2 center=vec2(cell)+.5-vec2(bounds)*.5;
   float z=linearDepth(texelFetch(depthMap,cell,0).r);
   return vec3(center*(pixel.y/focal),-1.)*z;
 }
 float occlusion(vec2 uv){
 ivec2 bounds=textureSize(depthMap,0);
 ivec2 cell=min(ivec2(uv*vec2(bounds)),bounds-1);
 vec3 pos=surfaceAt(cell,bounds);
 if(pos.z< -48.)return 1.;
 // Choose the neighbor closer in depth on each axis at silhouettes.
 vec3 left=pos-surfaceAt(cell-ivec2(1,0),bounds);
 vec3 right=surfaceAt(cell+ivec2(1,0),bounds)-pos;
 vec3 down=pos-surfaceAt(cell-ivec2(0,1),bounds);
 vec3 up=surfaceAt(cell+ivec2(0,1),bounds)-pos;
 vec3 dx=cell.x>0 && (cell.x==bounds.x-1 || abs(left.z)<abs(right.z)) ? left:right;
 vec3 dy=cell.y>0 && (cell.y==bounds.y-1 || abs(down.z)<abs(up.z)) ? down:up;
 vec3 normal=normalize(cross(dx,dy));
 float scale=clamp(.9*focal/(-pos.z*pixel.y),5.,88.);
 vec2 v=vec2(.77,.64);
 float occ=0.;
 for(int i=0;i<16;i++){
 float w=(float(i)+.5)/16.;
 ivec2 tap=cell+ivec2(round(v*(2.+scale*w*w)));
 vec3 ray=surfaceAt(tap,bounds)-pos;
 float len=length(ray);
 occ+=max(0.,dot(ray,normal)-.009)/(len+.012)*(1.-smoothstep(.12,1.05,len));
 v=mat2(-.737,.676,-.676,-.737)*v;
 }
 return max(.30,1.-occ*.189);
 }
 // Integrate lit air only up to the first surface. Stable per-pixel jitter
 // breaks the bands between samples without temporal trails.
 float irradiance(vec2 uv){
 vec3 ray=mat3(eye)*cameraPoint(uv);
 float dist=min(length(ray),22.);
 vec3 dir=normalize(ray);
 vec3 stepRay=dir*dist/40.;
 vec2 jitter=vec2(rand(gl_FragCoord.xy),rand(gl_FragCoord.yx+51.));
 vec3 at=eye[3].xyz+stepRay*jitter.x;
 float light=0.;
 for(int i=0;i<40;i++){
 vec3 grid=(at+vec3(35.,0.,26.))/vec3(68.,12.,52.);
 vec4 fog=texture(gridLight,grid);
 float edge=max(max(abs(grid.x-.5),abs(grid.y-.5)),abs(grid.z-.5));
 float beam=smoothstep(.22,.88,fog.a)*(1.-smoothstep(.45,.5,edge))*(1.05-fog.b*.95);
 vec3 h=abs(at-vec3(13.,5.,-7.))-vec3(6.5,5.8,6.);
 float d=max(h.x,max(h.y,h.z));
 if(d<.6){
    // Sample the actual sun occluders at the scale of the window mullions.
    vec2 intercept=at.xy-solar.xy*((at.z+7.)/solar.z);
    vec2 st=(intercept-vec2(13.,5.))/22.+.5;
    // A small angular spread softens the penumbra as the beam travels.
    vec2 spread=fract(jitter+vec2(.75487767,.56984029)*float(i))-.5;
    float blocker=texture2D(sunDepth,st+.005*spread).r*16.-15.;
    float transmittance=smoothstep(-.05,.14,blocker-at.z);
    float dust=0.89-.45*smoothstep(2.,6.,at.y);
    beam=mix((.042+.958*transmittance)*dust,beam,smoothstep(-.6,.6,d));
 }
 light+=beam;
 at+=stepRay;
 }
 float phase=pow(max(dot(dir,solar),0.),5.);
 return light*(dist/40.)*(.006+.022*phase);
 }
    void main(){
      gl_FragColor=vec4(irradiance(coord),min(distanceAt(coord)/48.,1.),occlusion(coord),scatter(coord));
    }`,
  });
  volume.add(new T.Mesh(quad, airMaterial));
  uniforms.airMap = { value: air.texture };
  const material = new T.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
 uniform sampler2D metering,previousMeter;
 uniform float blend;
 varying float sensitivity;
 varying vec2 coord;
 void main(){
 float ev=mix(texture2D(previousMeter,vec2(.5)).r,texture2D(metering,vec2(.5)).r,blend);
 sensitivity=exp2(ev*2.-1.);
 coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
 varying vec2 coord;
 varying float sensitivity;
 uniform sampler2D frame,depthMap;
 uniform vec2 pixel;
 uniform float clock,focal,backlight;
 uniform vec2 sunUV;
 uniform mat4 reprojection,eye;

 uniform float shutter,lens,exposureScale,grainScale;
 vec3 cameraBlur(vec2 p,vec3 base){
   if(shutter<=0.)return base;
   float z=texture2D(depthMap,p).r;
   vec4 prev=reprojection*vec4(p*2.-1.,z*2.-1.,1.);
   if(prev.w<.001)return base;
   vec2 velocity=(prev.xy/prev.w*.5+.5-p)*shutter;
   float size=length(velocity/pixel);
   if(size<1.)return base;
   velocity*=min(1.,20./size);
   vec3 sum=base;
   float total=1.;
   for(int i=1;i<7;i++){
      vec2 uv=p+velocity*(float(i)/6.);
      float weight=1.-float(i)/8.;
      weight*=1.-smoothstep(.0003,.003,abs(texture2D(depthMap,uv).r-z));
      sum+=weight*texture2D(frame,uv).rgb;
      total+=weight;
   }
   return sum/total;
 }
 ${rayFunctions}
 // Bilateral reconstruction preserves hard silhouettes at half resolution.
 uniform sampler2D airMap;
 vec3 resolveLight(vec2 uv){
   vec2 dims=vec2(textureSize(airMap,0));
   vec2 f=uv*dims-.5;
   vec2 base=floor(f);
   vec2 t=f-base;
   float z=min(48.,distanceAt(uv));
   float weight=0.;vec3 value=vec3(0.);
   for(int i=0;i<4;i++){
     vec2 o=vec2(i%2,i/2);
     vec4 sampleAir=texture2D(airMap,(base+o+.5)/dims);
     vec2 kernel=1.-abs(t-o);
     float delta=abs(sampleAir.g*48.-z);
     float w=kernel.x*kernel.y/(1.+12.*delta*delta);
     value+=sampleAir.rba*w;
     weight+=w;
   }
   return mix(vec3(0.,1.,0.),value/max(.0001,weight),smoothstep(.0,.018,weight));
 }
 void main(){
 // Inverse barrel distortion and lateral colour separation. The optical
 // axis remains fixed under every lens setting.
 vec2 radial=coord*2.-1.;
 float radius=dot(radial,radial*vec2(.67,.33));
 vec2 p=.5+.5*radial*(1.-lens*.155*(1.-radius));
 vec3 base=texture2D(frame,p).rgb;
 if(lens>.001){
   vec2 fringe=radial*pixel*radius*1.65*lens;
   base.r=texture2D(frame,p+fringe).r;
   base.b=texture2D(frame,p-fringe).b;
 }
 vec3 scene=cameraBlur(p,base);
 // Mip-filtered diffusion avoids a sixteen-tap spiral and its star pattern.
 vec3 detail=scene-textureLod(frame,p,1.).rgb;
 vec3 soft=textureLod(frame,p,2.6).rgb;
 vec3 halo=textureLod(frame,p,4.7).rgb;
 vec3 light=resolveLight(p);
 // Separate surface texture from broader panel contours. Limit sharpening
 // by scene luminance to prevent bright outlines next to dark silhouettes.
 vec3 lum=vec3(.2126,.7152,.0722);
 float mid=dot(soft,lum),surface=dot(scene,lum);
 float band=clamp((surface-mid)/(.075+mid+surface),-.33,.36);
 vec3 micro=clamp(detail,-.26*scene,min(.42*scene,vec3(.095)));
 vec3 c=(scene*exp2(.43*band)+micro*.58)*light.y;
 c+=vec3(1.,.62,.255)*light.z+vec3(1.,.73,.43)*light.x;
 c+=.11*clamp(soft-.62,vec3(0.),vec3(1.3))+.085*max(halo-.45,vec3(0.));
 vec2 hallEdge=abs(eye[3].xz-vec2(13.,-7.))-vec2(6.5,6.);
 float hall=1.-smoothstep(-.85,1.2,max(hallEdge.x,hallEdge.y));
 // Warm bleed around backlit window edges, a cooler distant veil.
 if(hall>0.){
   float farField=smoothstep(5.,29.,distanceAt(p));
   vec3 glare=max(vec3(0.),min(soft,vec3(3.))-.82);
   c+=hall*(glare*vec3(.17,.089,.036)+.069*max(halo-.55,vec3(0.)));
   c=mix(c,vec3(.38,.47,.54),.105*farField*hall);
   c*=1.-.44*hall*radius;
   // Restrain the veiling glare in the lower half of the frame.
   c*=mix(1.,.91+.19*smoothstep(.04,.31,dot(c,vec3(.21,.72,.07))),hall);
 }
 c*=sensitivity*exposureScale;
 c*=mix(vec3(1.),mix(vec3(.75,.79,.91),vec3(1.48,1.32,1.15),smoothstep(.07,.53,dot(c,vec3(.2126,.7152,.0722)))),hall);
 float luma=dot(c,vec3(.2126,.7152,.0722));
 // Local contrast at two spatial scales, retaining detail in backlit haze.
 float local=dot(halo,vec3(.2126,.7152,.0722))*sensitivity*exposureScale;
 c*=exp2((.24+.17*hall)*clamp(log2((luma+.044)/(local+.044)),-.98,1.2));
 // Soft toe for the deepest occlusion, retaining reflected sky on steel.
 c*=mix(vec3(1.09,1.07,1.06),vec3(1.),smoothstep(.006,.085,luma));
 c=mix(vec3(dot(c,lum)),c,1.03);
 c*=mix(vec3(.79,1.,1.16),vec3(1.24,1.075,.91),smoothstep(.04,.63,luma));
 c=max(vec3(0.),c*1.26-.011);
 c=(c*(2.15*c+.55))/(c*(1.98*c+1.06)+.44);
 // Ease bright colors toward neutral near sensor saturation.
 c=mix(c,vec3(dot(c,vec3(.2126,.7152,.0722))),.32*smoothstep(.75,3.,luma));
 c+=vec3(.0016,.0026,.0034);
 c*=1.-lens*.61*smoothstep(.28,1.,radius);
 c=mix(c,vec3(dot(c,vec3(.21,.72,.07))),.09*lens);
 
 gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
 gl_FragColor.rgb+=grainScale*(rand(gl_FragCoord.xy+floor(clock*24.))-.5)*mix(.019,.006,smoothstep(.03,.6,luma));
 }`,
  });
  scene.add(new T.Mesh(quad, material));
  // Center-weighted log metering using the HDR mip chain already built for
  // bloom. Keep both exposure history and adaptation on the GPU (one pixel).
  const meterBuffers = [0, 1].map(
    () =>
      new T.WebGLRenderTarget(1, 1, {
        depthBuffer: false,
        minFilter: T.NearestFilter,
        magFilter: T.NearestFilter,
        type: target.texture.type,
      }),
  );
  const meter = new T.Scene();
  const meterParams = {
    imageHDR: uniforms.frame,
    history: { value: null },
    delta: { value: 0 },
    level: { value: 6 },
  };
  const meterMaterial = new T.ShaderMaterial({
    uniforms: meterParams,
    depthTest: false,
    depthWrite: false,
    vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: `
    uniform sampler2D imageHDR, history;
    uniform float delta, level;
    void main(){
      float logSum=0.;
      for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){
        vec2 sampleAt=vec2(.5,.49)+vec2(float(i)*.22,float(j)*.21);
        vec3 hdr=textureLod(imageHDR,sampleAt,level).rgb;
        float lum=clamp(dot(hdr,vec3(.2126,.7152,.0722)),.014,1.1);
        logSum+=log2(lum)*float((i==0?2:1)*(j==0?2:1));
      }
      float goal=clamp((log2(.11)-logSum/16.)*.34,-.43,.66);
      float previous=texture2D(history,vec2(.5)).r*2.-1.;
      float rate=goal<previous?4.8:1.85;
      float ev=delta<0.?goal:mix(previous,goal,1.-exp(-delta*rate));
      gl_FragColor=vec4(.5+.5*ev,0.,0.,1.);
    }`,
  });
  meter.add(new T.Mesh(scene.children[0].geometry, meterMaterial));
  // Meter at 12 Hz, interpolate the two most recent exposures at display
  // rate. This avoids a render-target switch on most frames.
  const period = 1 / 12;
  let sinceMeter = 0,
    meterIndex = 0,
    adapted = false;
  const projected = new T.Vector3(),
    direction = new T.Vector3();
  const previous = new T.Matrix4(),
    inverse = new T.Matrix4();
  let tracking = false;
  return (world, view, time, high, room, blur, dt, lens = 0, tuning) => {
    view.updateMatrixWorld();
    inverse.multiplyMatrices(view.matrixWorld, view.projectionMatrixInverse);
    uniforms.reprojection.value.multiplyMatrices(previous, inverse);
    uniforms.shutter.value =
      tracking && dt > 0 ? blur * Math.min(1.5, 1 / (60 * dt)) : 0;
    previous.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse);
    tracking = high && blur > 0;
    if (!high) {
      adapted = false;
      renderer.clear();
      renderer.render(world, view);
      return;
    }
    renderer.getDrawingBufferSize(size);
    target.setSize(size.x, size.y);
    uniforms.pixel.value.set(1 / size.x, 1 / size.y);
    uniforms.lens.value = lens;
    uniforms.exposureScale.value = 2 ** (tuning?.ev ?? 0);
    uniforms.grainScale.value = (tuning?.grain ?? 100) / 100;
    uniforms.clock.value = time;
    uniforms.eye.value.copy(view.matrixWorld);
    view.getWorldDirection(direction);
    projected
      .copy(sunlight)
      .multiplyScalar(100)
      .add(view.position)
      .project(view);
    uniforms.sunUV.value.set(projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5);
    uniforms.backlight.value =
      T.MathUtils.smoothstep(direction.dot(sunlight), 0.44, 0.88) *
      (1 -
        T.MathUtils.smoothstep(
          Math.max(Math.abs(projected.x), Math.abs(projected.y)),
          0.92,
          1.16,
        )) *
      (room ? 0.36 : 1);
    uniforms.focal.value = 0.5 / Math.tan(T.MathUtils.degToRad(view.fov / 2));
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(world, view);
    air.setSize(Math.ceil(size.x / 2), Math.ceil(size.y / 2));
    renderer.setRenderTarget(air);
    renderer.render(volume, camera);
    sinceMeter += Math.min(dt, 0.1);
    if (!adapted || sinceMeter >= period) {
      const previousTexture = meterBuffers[meterIndex].texture;
      meterParams.history.value = previousTexture;
      meterIndex ^= 1;
      meterParams.level.value = Math.max(0, Math.log2(size.y) - 3);
      meterParams.delta.value = adapted ? period : -1;
      renderer.setRenderTarget(meterBuffers[meterIndex]);
      renderer.render(meter, camera);
      const current = meterBuffers[meterIndex].texture;
      uniforms.metering.value = current;
      uniforms.previousMeter.value = adapted ? previousTexture : current;
      sinceMeter = adapted ? sinceMeter % period : 0;
      adapted = true;
    }
    uniforms.blend.value = sinceMeter / period;
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(scene, camera);
    return target.texture;
  };
}
