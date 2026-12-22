import { sunDepth } from "./hall-light.js";
import { currents } from "./vapour.js";
import { lightGrid } from "./irradiance.js";
import { sunlight, cloudLight } from "./daylight.js";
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

// Keep the same display response for all presets. Apply after lighting
// and linear blending so a change of preset never recompiles the yard
// just to switch between the canvas and an offscreen colour space.
const displayResponse = `
vec3 exposeFilm(vec3 c, float hall, float luma) {
 // Soft toe for the deepest occlusion, retaining reflected sky on steel.
 c*=mix(vec3(1.09,1.07,1.06),vec3(1.),smoothstep(.006,.085,luma));
 c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,1.03);
 // Retain the cool skylight in midtones without tinting black paint.
 vec3 grade=mix(vec3(.816,.989,1.119),vec3(1.23,1.075,.91),smoothstep(.055,.54,luma));
 c*=mix(grade,mix(vec3(.875,1.,1.128),vec3(1.27,1.09,.94),smoothstep(.04,.63,luma)),hall);
 c=max(vec3(0.),c*1.26-mix(.009,.011,hall));
 c=(c*(2.15*c+.55))/(c*(1.98*c+1.06)+.44);
 // Ease bright colors toward neutral near sensor saturation.
 c=mix(c,vec3(dot(c,vec3(.2126,.7152,.0722))),.32*smoothstep(.75,3.,luma));
 return c+vec3(.0016,.0026,.0034);
}
float hallWeight(vec2 pos){
 vec2 edge=pos.x<0.?abs(pos-vec2(-13.,3.))-vec2(6.,6.5):abs(pos-vec2(13.,-7.))-vec2(6.5,6.);
 return 1.-smoothstep(-.51,1.76,max(edge.x,edge.y));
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
  });
  target.texture.generateMipmaps = true;
  target.texture.minFilter = T.LinearMipmapLinearFilter;
  // Choose only sample counts supported for the actual HDR colour format.
  // Some devices allow fewer samples for RGBA16F than the global MSAA cap.
  const gl = renderer.getContext();
  const samples = gl.getInternalformatParameter(
    gl.RENDERBUFFER,
    target.texture.type === T.HalfFloatType ? gl.RGBA16F : gl.RGBA8,
    gl.SAMPLES,
  );
  const coverage = samples.includes(4) ? 4 : samples.includes(2) ? 2 : 0;
  // The scene and its bloom pyramid only consume RGB radiance. At high DPI
  // an extra 32 bits per colour sample would cost ~49 MiB at 2784 × 1392.
  // Keep the original format if packing HDR would reduce edge coverage.
  const sceneType = target.texture.type;
  const largeSamples = samples.includes(2) ? 2 : coverage;
  const canPack =
    sceneType === T.HalfFloatType &&
    largeSamples > 0 &&
    gl
      .getInternalformatParameter(
        gl.RENDERBUFFER,
        gl.R11F_G11F_B10F,
        gl.SAMPLES,
      )
      .includes(largeSamples);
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
    flow: { value: currents },
    eye: { value: new T.Matrix4() },
    solar: { value: sunlight },
    reprojection: { value: new T.Matrix4() },
    shutter: { value: 0 },
    lens: { value: 0 },
    scopePower: { value: 0 },
    displayGun: { value: 0 },
    aimFocus: { value: 0 },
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
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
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
    uniform highp sampler3D gridLight, flow;
    uniform float clock;
    uniform mat4 eye;
    uniform vec3 solar;
    uniform float focal;
    uniform vec2 pixel;
    ${rayFunctions}
 uniform float backlight;
 uniform vec2 sunUV;
 ${cloudLight}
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
   return backlight*falloff*air*.023*(.12+.88*depthFade);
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
 // Use a fixed stride count for coherent execution across a tile.
 // Jitter stays locked to screen coordinates to keep stationary views still.
 const int steps=30;
 float stride=dist/float(steps);
 vec3 stepRay=dir*stride;
 // Each 2x2 group covers four different strata. This makes the
 // reconstruction a quadrature over the beam instead of white grain.
 vec2 tile=floor(gl_FragCoord.xy*.5);
 vec2 corner=mod(floor(gl_FragCoord.xy),2.);
 float stratum=mod(dot(corner,vec2(2.,3.)),4.)*.25;
 vec2 jitter=fract(vec2(rand(tile),rand(tile.yx+51.)) + vec2(stratum,corner.x*.5+corner.y*.25));
 vec3 at=eye[3].xyz+stepRay*jitter.x;
 float light=0.;
 // Coarse mist above the compressors also returns light to an observer
 // standing between it and the solar window.
 float backScatter=5.65*smoothstep(.12,.87,-dot(dir,solar));
 // Droplets in the lee of the storm also catch the broad light from the
 // cloud deck. Integrate along the visible path so nearby shadows stay dark.
 float leeward=smoothstep(.03,.78,-dot(dir,solar));
 float driftLight=0.;
 for(int i=0;i<steps;i++){
 bool west=at.x<0.;
 vec3 h=west?abs(at-vec3(-13.,4.1,3.))-vec3(6.,4.9,6.5):
             abs(at-vec3(13.,5.,-7.))-vec3(6.5,5.8,6.);
 float d=max(h.x,max(h.y,h.z));
 float beam=0.;
 if(d>-.6) {
   vec3 grid=(at+vec3(35.,0.,26.))/vec3(68.,12.,52.);
   vec4 fog=textureLod(gridLight,grid,0.);
   float edge=max(max(abs(grid.x-.5),abs(grid.y-.5)),abs(grid.z-.5));
   beam=smoothstep(.22,.88,fog.a)*(1.-smoothstep(.45,.5,edge))*(1.05-fog.b*.95)*.74;
   if(leeward>0. && beam>.005){
     vec3 wind=at*vec3(.066,.145,.074)+clock*vec3(.0041,-.0027,.0019);
     float wisp=smoothstep(.28,.78,textureLod(flow,wind,0.).r);
     float height=smoothstep(.1,1.3,at.y)*(1.-smoothstep(3.1,7.7,at.y));
     driftLight+=beam*(.09+3.46*height*wisp*wisp)*smoothstep(-.6,.6,d);
   }
 }
 if(d<.6){
    // Sample the actual sun occluders at the scale of the window mullions.
    vec3 local=west?at+vec3(26.,0.,-10.):at;
    vec2 intercept=local.xy-solar.xy*((local.z+7.)/solar.z);
    vec2 st=(intercept-vec2(13.,5.))/22.+.5;
    // A small angular spread softens the penumbra as the beam travels.
    vec2 spread=fract(jitter+vec2(.75487767,.56984029)*float(i))-.5;
    // A shaft from the Freight clerestory travels further. Let the
    // penumbra widen across the loading lanes as it leaves the sill.
    float spreadWidth=west?.0046+.00064*(local.z+13.5):.0031;
    vec4 field=textureLod(sunDepth,st+spreadWidth*spread,0.);
    vec2 north=west?field.ba:field.rg;
    float blocker=north.r*16.-15.;
    float transmittance=smoothstep(-.042,.092,blocker-local.z)*north.g;
    // Turbulence travels above the floor under the service walk. Only
    // vapour actually crossed by the light contributes to a bright ray.
    vec3 advect=at*vec3(.089,.136,.083)+clock*vec3(.0063,-.0048,.0023);
    float vapour=textureLod(flow,advect,0.).r;
    float belt=smoothstep(.35,2.1,at.y)*(1.-smoothstep(3.75,6.2,at.y));
    // A denser layer of unsettled dust over the machines breaks the
    // shafts into streaks. Keep unlit air clear between the shafts.
    float dust=.085+3.46*belt*smoothstep(.318,.842,vapour);
    if(west){
      // A low layer of condensation over the compressor aisle.
      float cloud=.12+.88*smoothstep(.32,.748,vapour);
      // Finer droplets drift from the pipe runs towards the open door.
      float press=smoothstep(-16.5,-11.,at.x)*smoothstep(1.45,3.8,at.y);
      dust=(.021+3.26*belt*cloud)*(.8+.34*smoothstep(.2,.82,vapour));
      dust*=1.+backScatter*(.25*smoothstep(.69,1.73,at.y)+1.12*press);
    }
    float openPane=transmittance*(.26+.74*transmittance);
    beam=mix((.003+.997*openPane)*dust,beam,smoothstep(-.6,.6,d));
 }
 light+=beam;
 at+=stepRay;
 }
 float phase=pow(max(dot(dir,solar),0.),8.);
 float cover=stormShadow(eye[3].xyz+ray*.57);
 return stride*(light*(.0028+.022*phase)*(1.-.83*cover)+
                driftLight*.0042*leeward*(1.-.42*cover));
 }
    void main(){
      if(texture2D(depthMap,coord).r<.126){
        gl_FragColor=vec4(0.,0.,1.,0.);
        return;
      }
      gl_FragColor=vec4(irradiance(coord),min(distanceAt(coord)/48.,1.),occlusion(coord),scatter(coord));
    }`,
  });
  volume.add(new T.Mesh(quad, airMaterial));
  // The screen-space shadow integral has considerably lower spatial
  // frequency than the scene. Resolve that noise here, before upsampling.
  // Four bilinear pairs per axis span five texels. Reject depths on the
  // other side of a silhouette, with a tighter kernel for contact shadows.
  // No history samples remain behind a turning weapon or moving player.
  const resolvedAir = air.clone();
  resolvedAir.texture.minFilter = resolvedAir.texture.magFilter =
    T.NearestFilter;
  const clean = new T.Scene();
  clean.add(
    new T.Mesh(
      quad,
      new T.ShaderMaterial({
        uniforms: { noisy: { value: air.texture } },
        depthWrite: false,
        depthTest: false,
        vertexShader: airMaterial.vertexShader,
        fragmentShader: `
      varying vec2 coord;
      uniform sampler2D noisy;
      void main(){
        vec4 c=texelFetch(noisy,ivec2(gl_FragCoord.xy),0);
        if(c.g<=.001){gl_FragColor=c;return;}
        vec2 spacing=1./vec2(textureSize(noisy,0));
        float distanceScale=1./(.014+.21*c.g);
        vec3 sum=c.rab;
        vec2 count=vec2(1.);
        for(int i=0;i<12;i++){
          vec2 off;
          float w;
          if(i<8){
            int j=i+(i>=4?1:0);
            off=vec2(j%3-1,j/3-1)*1.41;
            w=off.x*off.y==0.?1.11:.79;
          }else{
            off=vec2((i==8?1:i==9?-1:0),(i==10?1:i==11?-1:0))*3.27;
            w=.33;
          }
          vec4 a=texture2D(noisy,coord+spacing*off);
          float d=a.g-c.g;
          vec2 norm=d*vec2(distanceScale,300.);
          vec2 weight=vec2(w)/(1.+norm*norm);
          sum+=weight.xxy*a.rab;
          count+=weight;
        }
        vec3 avg=sum/count.xxy;
        gl_FragColor=vec4(avg.r,c.g,mix(c.b,avg.b,.66),avg.g);
      }
    `,
      }),
    ),
  );
  uniforms.airMap = { value: resolvedAir.texture };
  // Low and Balanced use one HDR sample per pixel at display time. They
  // skip the mirror, depth resolve, mip chain, metering and all air passes.
  const lite = new T.WebGLRenderTarget(1, 1, {
    type: target.texture.type,
    samples: samples.includes(2) ? 2 : coverage,
    resolveDepthBuffer: false,
  });
  const print = new T.Scene();
  const ink = new T.ShaderMaterial({
    uniforms: {
      image: { value: lite.texture },
      eye: uniforms.eye,
      exposureScale: uniforms.exposureScale,
      displayGun: uniforms.displayGun,
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec2 coord;
    void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
    varying vec2 coord;uniform sampler2D image;uniform mat4 eye;
    uniform float exposureScale,displayGun;
    ${displayResponse}
    void main(){
      vec3 c=texture2D(image,coord).rgb;
      float hall=hallWeight(eye[3].xz);
      c*=exposureScale*(1.03+.19*hall+.04*displayGun);
      gl_FragColor=vec4(exposeFilm(c,hall,dot(c,vec3(.2126,.7152,.0722))),1.);
      #include <colorspace_fragment>
    }`,
  });
  print.add(new T.Mesh(quad, ink));
  function compose(
    buffer,
    world,
    view,
    hands,
    optic,
    captureOptic,
    displayGun,
  ) {
    renderer.setRenderTarget(buffer);
    renderer.clear();
    if (!hands) {
      renderer.render(world, view);
      return;
    }
    // Three resolves at the end of each scene submission. Keep the bound
    // multisample framebuffer for both scenes unless a live lens needs a
    // colour copy in between. The depth for postprocessing is only read
    // after drawing the weapon. Restore the settings even on context loss.
    const msaa = buffer.samples,
      mips = buffer.texture.generateMipmaps;
    const depth = buffer.resolveDepthBuffer;
    const copy = captureOptic && displayGun <= 0.02;
    const auto = renderer.shadowMap.autoUpdate;
    try {
      // Rebinding (e.g. to refresh shadows) requires the full sample
      // count. Only defer when the cached sun keeps this pass contiguous.
      if (
        !copy &&
        world.userData.sunCached &&
        !renderer.shadowMap.needsUpdate
      ) {
        renderer.shadowMap.autoUpdate = false;
        buffer.samples = 0;
      }
      buffer.texture.generateMipmaps = false;
      buffer.resolveDepthBuffer = false;
      renderer.render(world, view);
    } finally {
      // The weapon has its own moving shadow, independent of the sun map.
      renderer.shadowMap.autoUpdate = auto;
      buffer.samples = msaa;
      buffer.texture.generateMipmaps = mips;
      buffer.resolveDepthBuffer = depth;
    }
    captureOptic?.(renderer, copy ? buffer : null);
    // Reserve the nearest eighth of depth for the view model. The world
    // depth remains intact for volumetric lighting and reprojection.
    const p = optic.projectionMatrix.elements;
    const a = p[10],
      b = p[14];
    p[10] = a * 0.125 + 0.875;
    p[14] = b * 0.125;
    try {
      renderer.render(hands, optic);
    } finally {
      p[10] = a;
      p[14] = b;
    }
  }

  const material = new T.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
 uniform sampler2D metering,previousMeter;
 uniform sampler2D depthMap;
 uniform float aimFocus;
 uniform float blend;
 varying float sensitivity;
 varying vec2 coord;
 varying float focusPower;
 float focusSample(vec2 offset){
   float z=textureLod(depthMap,vec2(.5)+offset,0.).r;
   // The nearest eighth belongs to the gun. Never rack focus to an
   // iron sight, an opaque optic surround or the front of the receiver.
   return z<.126 ? 1./15. : clamp((250.-249.975*z)/6.25,1./60.,1./2.8);
 }
 void main(){
 float ev=mix(texture2D(previousMeter,vec2(.5)).r,texture2D(metering,vec2(.5)).r,blend);
 sensitivity=exp2(ev*2.-1.);
 focusPower=0.;
 if(aimFocus>.001){
   // Meter a small region just above the front post. Dioptres interpolate
   // well across a doorway, unlike averaging the sky distance in metres.
   focusPower=focusSample(vec2(0.,.008))*.46
              +focusSample(vec2(-.008,.014))*.19+focusSample(vec2(.008,.014))*.19
              +focusSample(vec2(0.,.026))*.16;
 }
 coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
 varying vec2 coord;
 varying float sensitivity;
 varying float focusPower;
 ${displayResponse}
 uniform sampler2D frame,depthMap;
 uniform vec2 pixel;
 uniform float clock,focal,backlight;
 uniform vec2 sunUV;
 uniform mat4 reprojection,eye;

 uniform float shutter,lens,exposureScale,grainScale,scopePower,displayGun,aimFocus;
 vec3 cameraBlur(vec2 p,vec3 base){
   if(shutter<=0.)return base;
   float z=texture2D(depthMap,p).r;
   if(z<.126)return base;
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
      // Neighbouring fragments can leave this loop at a depth edge or the
      // one-pixel speed cutoff. Implicit derivatives there can select the
      // whole-frame mip, tracing a bright ring around the moving object.
      sum+=weight*textureLod(frame,uv,0.).rgb;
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
   vec2 air=vec2(0.);
   for(int i=0;i<4;i++){
     vec2 o=vec2(i%2,i/2);
     vec4 sampleAir=texture2D(airMap,(base+o+.5)/dims);
     vec2 kernel=1.-abs(t-o);
     air+=sampleAir.ra*(kernel.x*kernel.y);
     float delta=abs(sampleAir.g*48.-z);
     float w=kernel.x*kernel.y/(1.+12.*delta*delta);
     value+=sampleAir.rba*w;
     weight+=w;
   }
   vec3 resolved=mix(vec3(0.,1.,0.),value/max(.0001,weight),smoothstep(.0,.018,weight));
   // Grilles, guy wires and individual mullions may have no corresponding
   // half-resolution depth sample. A long ray still sees the lit air in
   // front of them. Preserve its footprint instead of punching black holes
   // through the shafts. Keep contact shade and close silhouettes bilateral.
   resolved.xz=mix(resolved.xz,air,smoothstep(9.,19.,z));
   return resolved;
 }
 void main(){
 // Inverse barrel distortion and lateral colour separation. The optical
 // axis remains fixed under every lens setting.
 vec2 radial=coord*2.-1.;
 float radius=dot(radial,radial*vec2(.67,.33));
 vec2 p=.5+.5*radial*(1.-lens*.155*(1.-radius));
 // The S-12 eyepiece loses resolution and transmits less light towards
 // the edge of its exit pupil. Keep the centre ray exactly unmodified.
 vec2 lensRay=radial*max(vec2(1.),pixel.yx/pixel.xy);
 float rim=0.;
 if(scopePower>.001){
   rim=scopePower*smoothstep(.19,.81,dot(lensRay,lensRay));
   p-=.005*radial*rim;
 }
 vec3 base=texture2D(frame,p).rgb;
 if(lens>.001 || rim>.001){
   vec2 fringe=pixel*(radial*radius*1.65*lens+lensRay*rim*1.52);
   base.r=texture2D(frame,p+fringe).r;
   base.b=texture2D(frame,p-fringe).b;
 }
 vec3 scene=cameraBlur(p,base);
 vec3 detail=scene-textureLod(frame,p,1.).rgb;
 scene-=detail*rim*.83;
 // A shorter highlight shoulder keeps close weapon finishes out of the
 // sky exposure range. Preserve the muzzle flash above the diffuse range.
 float depth=texture2D(depthMap,p).r;
 float nearField=1.-step(.126,depth);
 scene*=mix(1.,.72+.28*smoothstep(.42,1.9,scene.g),nearField);
 // Mip-filtered diffusion avoids a sixteen-tap spiral and its star pattern.

 vec3 soft=textureLod(frame,p,2.6).rgb;
 vec3 halo=textureLod(frame,p,4.7).rgb;
 // Reuse the HDR pyramid. The gun has a separate projection, so treating
 // its depth as metres of scenery would also blur the reticle.
 float backdrop=displayGun*(1.-nearField);
 if(backdrop>.001){
   float farBlur=smoothstep(.35,6.8,linearDepth(depth));
   vec2 spread=vec2(1./pixel.y)*pixel*(.0018+.0025*farBlur);
   // Three overlapping discs keep defocused lights rounded and avoid a
   // doubled outline on dark silhouettes beside the in-focus weapon.
   vec3 diffusion=textureLod(frame,p+spread*vec2(0.,1.),2.46).rgb;
   diffusion+=textureLod(frame,p+spread*vec2(.866,-.5),2.46).rgb;
   diffusion+=textureLod(frame,p+spread*vec2(-.866,-.5),2.46).rgb;
   scene=mix(scene,mix(soft,diffusion/3.,.5+.28*farBlur),backdrop);
   detail*=1.-backdrop;
 }
 if(aimFocus>.001){
   float delta=abs(focusPower-1./linearDepth(depth));
   float dist=length(lensRay);
   // Peripheral metal falls out of focus towards the eye. Both the front
   // post and the aiming point stay crisp, including on a moving target.
   float edge=smoothstep(.095,.68,dist);
   float coc=mix(.69*smoothstep(.025,.34,delta)*smoothstep(.06,.64,dist),
                 .82*edge,nearField)*aimFocus;
   scene=mix(scene,textureLod(frame,p,1.15+1.12*coc).rgb,coc);
   detail*=1.-coc;
 }
 // Reuse the bloom pyramid for a defocused view past the outer bell.
 float peripheral=smoothstep(.72,.925,dot(lensRay,lensRay))*scopePower;
 scene=mix(scene,halo,peripheral);
 detail*=1.-peripheral;
 vec3 light=resolveLight(p);
 // Separate surface texture from broader panel contours. Limit sharpening
 // by scene luminance to prevent bright outlines next to dark silhouettes.
 vec3 lum=vec3(.2126,.7152,.0722);
 float mid=dot(soft,lum),surface=dot(scene,lum);
 float band=clamp((surface-mid)/(.075+mid+surface),-.33,.36);
 vec3 micro=clamp(detail,-.26*scene,min(.42*scene,vec3(.095)));
 vec3 c=(scene*exp2(.43*band)+micro*.58)*light.y;
 c+=vec3(1.,.62,.255)*light.z+vec3(1.,.675,.363)*light.x;
 c+=.11*clamp(soft-.62,vec3(0.),vec3(1.3))+.085*max(halo-.45,vec3(0.));
 float hall=hallWeight(eye[3].xz);
 // Warm bleed around backlit window edges, a cooler distant veil.
 if(hall>0.){
   float farField=smoothstep(5.,29.,distanceAt(p));
   vec3 glare=max(vec3(0.),min(soft,vec3(3.))-.82);
   c+=hall*(glare*vec3(.17,.089,.036)+.069*max(halo-.55,vec3(0.)));
   c=mix(c,vec3(.25,.36,.48),.032*farField*hall);
   c*=1.-.364*hall*radius;
   // Restrain the veiling glare in the lower half of the frame.
   c*=mix(1.,.91+.19*smoothstep(.04,.31,dot(c,vec3(.21,.72,.07))),hall);
 }
 c*=sensitivity*exposureScale;
 c*=1.+.09*displayGun*nearField;
 c*=mix(vec3(1.),mix(vec3(.793,.787,.798),vec3(1.48,1.376,1.19),smoothstep(.07,.53,dot(c,vec3(.2126,.7152,.0722)))),hall);
 float luma=dot(c,vec3(.2126,.7152,.0722));
 // Local contrast at two spatial scales, retaining detail in backlit haze.
 float local=dot(halo,vec3(.2126,.7152,.0722))*sensitivity*exposureScale;
 c*=exp2((.32+.09*hall)*clamp(log2((luma+.044)/(local+.044)),-.98,1.2));
 c=exposeFilm(c,hall,luma);
 c*=1.-lens*.61*smoothstep(.28,1.,radius);
 c*=mix(vec3(1.),vec3(.932,.984,.955),scopePower)*(1.-.33*rim);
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
      float goal=clamp((log2(.104)-logSum/16.)*.28,-.43,.47);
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
  return (
    world,
    view,
    time,
    high,
    blur,
    dt,
    lens = 0,
    tuning,
    hands,
    optic,
    scopePower = 0,
    displayGun = 0,
    captureOptic,
    zoom = 0,
  ) => {
    view.updateMatrixWorld();
    inverse.multiplyMatrices(view.matrixWorld, view.projectionMatrixInverse);
    uniforms.reprojection.value.multiplyMatrices(previous, inverse);
    uniforms.shutter.value =
      tracking && dt > 0 ? blur * Math.min(1.5, 1 / (60 * dt)) : 0;
    previous.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse);
    tracking = high && blur > 0;
    renderer.getDrawingBufferSize(size);
    uniforms.exposureScale.value = 2 ** (tuning?.ev ?? 0);
    uniforms.displayGun.value = displayGun;
    uniforms.aimFocus.value =
      T.MathUtils.smoothstep(zoom, 0.23, 0.95) * (1 - displayGun);
    uniforms.eye.value.copy(view.matrixWorld);
    if (!high) {
      if (adapted) {
        target.setSize(1, 1);
        air.setSize(1, 1);
        resolvedAir.setSize(1, 1);
        adapted = false;
      }
      lite.setSize(size.x, size.y);
      compose(lite, world, view, hands, optic, captureOptic, displayGun);
      renderer.setRenderTarget(null);
      renderer.clear();
      renderer.render(print, camera);
      return;
    }
    if (!adapted) lite.setSize(1, 1);
    // Both switches coincide with a resize, when the render target is
    // recreated anyway. Fog weights and metering retain their full precision.
    const large = size.x * size.y > 2600000;
    target.samples = large ? largeSamples : coverage;
    target.texture.type =
      large && canPack ? T.UnsignedInt101111Type : sceneType;
    target.texture.format = large && canPack ? T.RGBFormat : T.RGBAFormat;
    target.setSize(size.x, size.y);
    uniforms.pixel.value.set(1 / size.x, 1 / size.y);
    uniforms.lens.value = lens;
    uniforms.scopePower.value = scopePower;
    uniforms.grainScale.value = (tuning?.grain ?? 100) / 100;
    uniforms.clock.value = time;
    view.getWorldDirection(direction);
    projected
      .copy(sunlight)
      .multiplyScalar(100)
      .add(view.position)
      .project(view);
    uniforms.sunUV.value.set(projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5);
    // The solar disc fades into the lintel over the last two metres
    // of an approach. Crossing the audio zone must not change exposure.
    const { x, z } = view.position;
    const lintel = Math.min(
      Math.max(Math.abs(x - 13) - 6.5, Math.abs(z + 7) - 6),
      Math.max(Math.abs(x + 13) - 6, Math.abs(z - 3) - 6.5),
    );
    uniforms.backlight.value =
      T.MathUtils.smoothstep(direction.dot(sunlight), 0.44, 0.88) *
      (1 -
        T.MathUtils.smoothstep(
          Math.max(Math.abs(projected.x), Math.abs(projected.y)),
          0.92,
          1.16,
        )) *
      (0.205 + 0.795 * T.MathUtils.smoothstep(lintel, -0.65, 1.95));
    uniforms.focal.value = 0.5 / Math.tan(T.MathUtils.degToRad(view.fov / 2));
    compose(target, world, view, hands, optic, captureOptic, displayGun);
    air.setSize(Math.ceil(size.x / 2), Math.ceil(size.y / 2));
    resolvedAir.setSize(air.width, air.height);
    renderer.setRenderTarget(air);
    renderer.render(volume, camera);
    renderer.setRenderTarget(resolvedAir);
    renderer.render(clean, camera);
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
