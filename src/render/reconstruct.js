import * as T from "three";
import { renderView } from "./spatial.js";

// A pair of complementary samples on a rotated grid. Keep the two raw
// frames so that a failed rejection cannot accumulate a long streak.
// The scope, gun, markers and HUD never jitter.
const reconstruct = `
  varying vec2 coord;
  uniform vec2 phase;
  uniform mat4 reprojection;
  uniform sampler2D present,past,depthNow,depthThen;
  uniform bool paired;

  // Four neighbours on each lattice. The radial kernel weights the eight
  // taps together, so a thin railing between samples keeps its coverage.
  vec4 gatherColor(sampler2D image, vec2 st, vec2 size, out vec3 lo, out vec3 hi){
    vec2 base=floor(st-.5)+.5;
    vec2 f=st-base;
    vec2 a=f*f,b=(1.-f)*(1.-f);
    vec4 r2=vec4(a.x,b.x,a.x,b.x)+vec4(a.y,a.y,b.y,b.y);
    // Keep the kernel above .5 so even the centre of a four-texel
    // square has nonzero coverage when a history sample is rejected.
    vec4 w=max(vec4(0.),.72-r2);
    w*=w;
    vec2 t=1./size;
    vec3 c0=textureLod(image,base*t,0.).rgb;
    vec3 c1=textureLod(image,(base+vec2(1.,0.))*t,0.).rgb;
    vec3 c2=textureLod(image,(base+vec2(0.,1.))*t,0.).rgb;
    vec3 c3=textureLod(image,(base+vec2(1.,1.))*t,0.).rgb;
    lo=min(min(c0,c1),min(c2,c3));
    hi=max(max(c0,c1),max(c2,c3));
    return vec4(c0*w.x+c1*w.y+c2*w.z+c3*w.w,dot(w,vec4(1.)));
  }

  // Perspective depth is affine on a plane. Reconstruct the slope under
  // the pixel, but never average the front and back of a silhouette.
  float depthAt(sampler2D depths,vec2 st,vec2 size,out vec2 range){
    vec2 base=floor(st-.5)+.5;
    vec2 f=st-base;
    vec2 t=1./size;
    vec4 z=vec4(textureLod(depths,base*t,0.).r,
                textureLod(depths,(base+vec2(1.,0.))*t,0.).r,
                textureLod(depths,(base+vec2(0.,1.))*t,0.).r,
                textureLod(depths,(base+vec2(1.,1.))*t,0.).r);
    float low=min(min(z.x,z.y),min(z.z,z.w));
    float high=max(max(z.x,z.y),max(z.z,z.w));
    range=vec2(low,high);
    vec2 rows=mix(z.xz,z.yw,f.x);
    vec2 closest=mix(z.xz,z.yw,step(.5,f.x));
    return high-low < .048*(1.0001-low) ? mix(rows.x,rows.y,f.y)
                    : mix(closest.x,closest.y,step(.5,f.y));
  }
  void main(){
    vec2 size=vec2(textureSize(present,0));
    vec2 st=coord*size-phase;
    vec2 currentRange;
    float z=depthAt(depthNow,st,size,currentRange);
    gl_FragDepth=z;
    vec3 lo,hi;
    vec4 a=gatherColor(present,st,size,lo,hi);
    vec4 clip=reprojection*vec4(coord*2.-1.,z*2.-1.,1.);
    vec3 prev=.5+.5*clip.xyz/max(.0001,clip.w);
    if(paired && clip.w>0. && all(greaterThan(prev.xy,vec2(.0))) && all(lessThan(prev.xy,vec2(1.)))){
      float motion=length((prev.xy-coord)*size);
      vec2 old=(motion<.003?coord:prev.xy)*size+phase;
      vec3 lower,upper;
      vec4 b=gatherColor(past,old,size,lower,upper);
      vec2 oldRange;
      float history=depthAt(depthThen,old,size,oldRange);
      // A subpixel cable can land on only one lattice. Reject history
      // when the two footprints have no surface in common, not simply
      // when their nearest taps straddle a silhouette.
      vec2 expected=currentRange+prev.z-z;
      float separation=max(expected.x-oldRange.y,oldRange.x-expected.y);
      float denom=max(.0001,1.0001-min(expected.x,oldRange.x));
      float delta=separation/denom;
      vec3 ca=a.rgb/a.a,cb=b.rgb/b.a;
      // Surface changes, flashes and animated characters do not share
      // camera velocity. Trust overlapping neighbourhoods on static edges.
      vec3 gap=max(max(lo-upper,lower-hi),vec3(0.));
      vec3 relative=gap/(.035+ca+cb);
      float mismatch=max(max(relative.r,relative.g),relative.b);
      float invalid=max(smoothstep(.04,.18,delta),smoothstep(.06,.36,mismatch));
      float accept=1.-invalid;
      float valid=accept*(1.-smoothstep(42.,170.,motion));
      // When a player steps out of the way, the old footprint may contain
      // the same background AND a much nearer sleeve. Check the surrounding
      // ring for that nearer layer before keeping any of the old edge.
      // Thin stationary detail normally continues through the ring.
      float intrusion=(expected.x-oldRange.x)/denom;
      if(intrusion>.05 && valid>0.){
        vec2 offset=1.48/size,uv=st/size;
        vec4 neighbours=vec4(textureLod(depthNow,uv-offset,0.).x,
                             textureLod(depthNow,uv+offset,0.).x,
                             textureLod(depthNow,uv+vec2(offset.x,-offset.y),0.).x,
                             textureLod(depthNow,uv+vec2(-offset.x,offset.y),0.).x);
        float d=min(min(neighbours.x,neighbours.y),min(neighbours.z,neighbours.w));
        valid*=1.-smoothstep(.08,.2,min(intrusion,(d+prev.z-z-oldRange.x)/denom));
      }
      if(valid>.99 && motion<.01){
        // Resolve depth over both phases as well. This keeps normals
        // used for contact shade steady even at a depth discontinuity.
        vec2 d0=fract(st)-.5,d1=fract(old)-.5;
        float dist0=dot(d0,d0),dist1=dot(d1,d1);
        if(phase.x < 0. ? dist1 < dist0 : dist1 <= dist0)gl_FragDepth=history;
      }
      a+=b*valid;
    }
    gl_FragColor=vec4(a.rgb/a.a,1.);
  }`;

// Capture only the world with the sub-pixel projection, then put the
// unmodified camera and native framebuffer back before weapon rendering.
export function reconstruction(
  renderer,
  quad,
  vertexShader,
  reprojection,
  type,
  packed,
) {
  function surface() {
    return new T.WebGLRenderTarget(1, 1, {
      type: packed ? T.UnsignedInt101111Type : type,
      format: packed ? T.RGBFormat : T.RGBAFormat,
      depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
    });
  }
  const sources = [surface(), surface()];
  const uniforms = {
    reprojection,
    paired: { value: false },
    phase: { value: new T.Vector2() },
    present: { value: null },
    past: { value: null },
    depthNow: { value: null },
    depthThen: { value: null },
  };
  const scene = new T.Scene();
  scene.add(
    new T.Mesh(
      quad,
      new T.ShaderMaterial({
        uniforms,
        depthFunc: T.AlwaysDepth,
        vertexShader,
        fragmentShader: reconstruct,
      }),
    ),
  );
  const inverse = new T.Matrix4();
  let index = 0,
    last;
  function reset(release = false) {
    last = null;
    if (release) for (const source of sources) source.setSize(1, 1);
  }
  function capture(world, view, target, scale, cull) {
    const w = Math.ceil(target.width * scale),
      h = Math.ceil(target.height * scale);
    const current = sources[index],
      prev = sources[1 - index];
    current.setSize(w, h);
    // Geometry covers the reconstructed image. A temporary drop in shading
    // resolution must not also switch nearby props and actors to coarser meshes.
    current.texture.userData.detailHeight = target.height;
    const paired = last === view && prev.width === w && prev.height === h;
    last = null;
    uniforms.paired.value = paired;
    uniforms.present.value = current.texture;
    uniforms.depthNow.value = current.depthTexture;
    uniforms.past.value = paired ? prev.texture : current.texture;
    uniforms.depthThen.value = paired
      ? prev.depthTexture
      : current.depthTexture;
    inverse.copy(view.projectionMatrixInverse);
    const jitter = index ? 0.25 : -0.25;
    uniforms.phase.value.set(jitter, jitter);
    const matrix = view.projectionMatrix.elements;
    const x = matrix[8],
      y = matrix[9];
    try {
      matrix[8] = x + (2 * jitter) / w;
      matrix[9] = y + (2 * jitter) / h;
      view.projectionMatrixInverse.copy(view.projectionMatrix).invert();
      renderer.setRenderTarget(current);
      renderer.clear();
      renderView(renderer, world, view, cull);
      last = view;
      index = 1 - index;
    } finally {
      matrix[8] = x;
      matrix[9] = y;
      view.projectionMatrixInverse.copy(inverse);
      renderer.setRenderTarget(target);
    }
  }
  return { scene, reset, capture };
}
