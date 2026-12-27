import * as T from "three";
import { renderView } from "../render/spatial.js";
import { mobileScattering, sampleDepth } from "../render/air.js";

// The lens stays in gun space, the scene and reticle are at optical infinity.
// The cropped camera shares the player's position and central ray. The extra
// field covers the recoil travel and the edge of the glass during acquisition.
const span = 0.79;
const pupilShift = 5.45;
const { smoothstep, lerp, degToRad, radToDeg } = T.MathUtils;
export const ocularRadius = 0.0446;

export function fieldAngle(fov, fraction) {
  return radToDeg(2 * Math.atan(fraction * Math.tan(degToRad(fov) * 0.5)));
}

function poseCamera(dest, source, fov, aspect) {
  dest.near = source.near;
  dest.far = source.far;
  dest.layers.mask = source.layers.mask;
  dest.position.copy(source.position);
  dest.quaternion.copy(source.quaternion);
  dest.aspect = aspect;
  dest.fov = fov;
  dest.updateProjectionMatrix();
  dest.updateMatrixWorld();
}

// Distances in the graticule are fractions of the field height. fwidth
// filters the hairlines independently of display resolution and rifle roll.
const graticule = `
uniform sampler2D scopeScene;
uniform sampler2D scopeAir,scopeDepth;
uniform bool scopeLit;
${mobileScattering}
uniform vec4 scopeFrame;
uniform float sightLight, graticuleScale;
float ink(float d,float width){
  float aa=max(.00013,.55*fwidth(d));
  return 1.-smoothstep(width-aa,width+aa,abs(d));
}
vec3 etch(vec3 color,vec2 at){
  float c=cos(scopeFrame.w),s=sin(scopeFrame.w);
  vec2 q=mat2(c,-s,s,c)*at;
  vec2 d=abs(q);
  float radial=length(q);
  float arm=max(d.x,d.y),crosswise=min(d.x,d.y);
  float hair=ink(crosswise,.00064)*smoothstep(.004,.006,arm);
  float post=ink(crosswise,.00365*smoothstep(.094,.118,arm))*
    smoothstep(.094,.106,arm)*step(-.094,q.y);
  vec2 tick=round(q/.016);
  vec2 off=q-tick*.016;
  vec2 len=mix(vec2(.0038),vec2(.0076),1.-mod(abs(tick),2.));
  len.y+=.004*step(q.y,-.014);
  float h=ink(off.x,.00073)*(1.-smoothstep(len.x-.001,len.x,d.y))*step(.008,d.x);
  float v=ink(off.y,.00073)*(1.-smoothstep(len.y-.001,len.y,d.x))*step(.008,d.y);
  float marks=max(h*(1.-step(.095,d.x)),v*(1.-step(.128,d.y)));
  // Small wind holds on alternate steps of the elevation ladder.
  float wind=ink(length(vec2(mod(d.x+.008,.016)-.008,off.y)),.00114);
  wind*=step(.011,d.x)*step(d.x,.012-q.y*.41)*step(.03,-q.y)*
    step(-.138,q.y)*(1.-mod(abs(tick.y),2.));
  float line=max(max(hair,post),max(wind,marks));
  color=mix(color,vec3(.002,.003,.0034),line*.975);
  return mix(color,vec3(2.45,.094,.012),ink(radial,.0018))+
    vec3(.32,.048,.009)*exp(-radial*265.);
}
`;

const eyeglass = `
if(sightLight>.0001){
  // Look through two apertures. The objective's apparent position moves
  // against the eye and the exit pupil closes first along the near edge.
  float ring=length(pupil);
  vec2 through=pupil+eyeRay*${pupilShift};
  float outer=length(through);
  float path=1.-smoothstep(.90,1.055,outer);
  float edge=smoothstep(.62,1.,ring);
  float side=smoothstep(.47,1.04,outer);
  vec2 q=(gl_FragCoord.xy-scopeFrame.xy)/scopeFrame.z;
  vec2 ray=q*(1.-.014*edge);
  vec2 spread=ray*(.0072*edge);
  vec3 field=texture2D(scopeScene,.5+ray).rgb;
  field.r=texture2D(scopeScene,.5+ray+spread).r;
  field.b=texture2D(scopeScene,.5+ray-spread).b;
  if(scopeLit)field+=scatteredLight(scopeAir,scopeDepth,.5+ray);
  field=etch(field,q*${span}*graticuleScale);
  field*=vec3(.948,1.004,1.01)*(1.-.26*edge)*(1.-.5*side);
  // A cool internal reflection in the shadow, and an amber return
  // from the second surface. Both follow the physical lens normal.
  vec3 shade=vec3(.001,.0016,.0023)+.014*specular;
  shade+=vec3(.001,.002,.003)*exp(-abs(outer-1.11)*19.);
  vec3 live=mix(shade,field,path);
  live+=specular*(.022+.197*edge)+rear*.22;
  live*=1.-.93*smoothstep(.94,1.,ring);
  outgoingLight=mix(outgoingLight,live,sightLight);
}
#include <opaque_fragment>`;

export function marksmanScope(glass) {
  const peripheral = new T.PerspectiveCamera(),
    field = new T.PerspectiveCamera(),
    center = new T.Vector3(),
    axis = new T.Vector3(),
    eyeRay = new T.Vector3(),
    local = new T.Matrix4(),
    footprint = new T.Box3(),
    marker = new T.Vector3(),
    frame = new T.Vector4(),
    bell = new T.Vector4(),
    aim = new T.Vector2();
  const uniforms = {
    scopeFrame: { value: frame },
    scopeScene: { value: null },
    scopeDepth: { value: null },
    scopeAir: { value: null },
    scopeLit: { value: false },
    sightLight: { value: 0 },
    graticuleScale: { value: 1 },
  };
  // Only the player's ocular samples the scene. The objective, display
  // model and other actors keep their own reflective coatings.
  const source = glass.material,
    live = source.clone();
  live.customProgramCacheKey = () => "marksman-glass";
  live.onBeforeCompile = function (shader, renderer) {
    source.onBeforeCompile.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader =
      graticule +
      shader.fragmentShader.replace("#include <opaque_fragment>", eyeglass);
  };
  glass.material = live;
  let image;
  return {
    bell,
    aim,
    prepare(camera, view, zoom, fov, shoulder = zoom) {
      const open = smoothstep(shoulder, 0.47, 0.713);
      uniforms.sightLight.value = open;
      bell.w = 0;
      if (zoom <= 0.001 && !open) return camera;
      // Preserve the central projection for gameplay and recordings.
      poseCamera(
        peripheral,
        camera,
        camera.fov + zoom * (54 - fov),
        camera.aspect,
      );
      if (open) {
        glass.updateWorldMatrix(true, false);
        center.setFromMatrixPosition(glass.matrixWorld).project(view);
        axis
          .set(ocularRadius, 0, 0)
          .applyMatrix4(glass.matrixWorld)
          .project(view);
        const dx = (axis.x - center.x) * view.aspect,
          dy = axis.y - center.y;
        bell.set(
          0.5 + 0.5 * center.x,
          0.5 + 0.5 * center.y,
          0.5 * Math.hypot(dx, dy),
          open,
        );
        frame.w = Math.atan2(dy, dx);
        uniforms.graticuleScale.value = 0.29 / Math.max(0.12, bell.z);
        local
          .multiplyMatrices(view.matrixWorldInverse, glass.matrixWorld)
          .invert();
        eyeRay
          .setFromMatrixPosition(local)
          .normalize()
          .multiplyScalar(pupilShift);
        // Follow the tube into view and progressively collimate at the target.
        const track = lerp(1.33, 0.115, smoothstep(shoulder, 0.64, 0.924));
        aim.set(0.5 + 0.5 * center.x * track, 0.5 + 0.5 * center.y * track);
        // Stock travel changes eye relief and the size of the visible
        // opening. The lenses keep their focal length while doing so.
        poseCamera(field, camera, fieldAngle(fov, span), 1);
        // Bound the *curved* glass in the weapon projection, including its
        // travel and roll. Convert from NDC to the unwarped field texture.
        if (!glass.geometry.boundingBox) glass.geometry.computeBoundingBox();
        footprint
          .copy(glass.geometry.boundingBox)
          .applyMatrix4(
            local.multiplyMatrices(view.projectionMatrix, local.invert()),
          );
        if (!footprint.isEmpty() && footprint.min.z > -1) {
          for (const edge of [footprint.min, footprint.max]) {
            edge.x = 0.5 + ((0.5 + 0.5 * edge.x - aim.x) * view.aspect) / span;
            edge.y = 0.5 + (0.5 + 0.5 * edge.y - aim.y) / span;
          }
        } else footprint.makeEmpty();
      }
      return peripheral;
    },
    // Each ally gets one label. Use the magnified ray when it is in
    // both apertures. Otherwise use the wide image unless the tube hides
    // it. Keep a little clearance for the label itself and the lens curve.
    projectMarker(point, wide) {
      const { x, y, z: radius, w: open } = bell;
      if (open > 0.45 && radius > 0) {
        marker.copy(point).project(field);
        const dx = ((aim.x - x) * wide.aspect + 0.5 * marker.x * span) / radius;
        const dy = (aim.y - y + 0.5 * marker.y * span) / radius;
        const c = Math.cos(frame.w),
          s = Math.sin(frame.w);
        const ring = Math.hypot(dx, dy);
        const pupil = Math.hypot(
          c * dx + s * dy + eyeRay.x,
          c * dy - s * dx + eyeRay.y,
        );
        if (ring < 0.88 && pupil < 0.86) {
          const distortion = 1 + 0.014 * smoothstep(ring, 0.62, 1);
          point.set(
            2 * aim.x - 1 + (marker.x * span * distortion) / wide.aspect,
            2 * aim.y - 1 + marker.y * span * distortion,
            marker.z,
          );
          return true;
        }
      }
      point.project(wide);
      return (
        !open ||
        Math.hypot(
          (0.5 + 0.5 * point.x - x) * wide.aspect,
          0.5 + 0.5 * point.y - y,
        ) >
          1.21 * radius
      );
    },
    capture(renderer, buffer, world, high, cull, lightLens) {
      if (!bell.w) return;
      if (!image) {
        // The large-frame buffer may use packed RGB. Keep a separate
        // linear, non-MSAA format for the lens even across DPI changes.
        image = new T.WebGLRenderTarget(1, 1, {
          type: renderer.extensions.has("EXT_color_buffer_float")
            ? T.HalfFloatType
            : T.UnsignedByteType,
        });
        image.texture.name = "Marksman field";
        uniforms.scopeScene.value = image.texture;
      }
      const { width, height } = buffer;
      sampleDepth(image, !!lightLens);
      const pixels = Math.min(
        high ? 1536 : 896,
        Math.ceil(height * span * (high ? 1.28 : 0.95)),
      );
      image.setSize(pixels, pixels);
      frame.set(aim.x * width, aim.y * height, height * span, frame.w);
      // Keep the full field pixel density, allocation and aiming ray. Crop
      // only the viewport/frustum. Refraction bends the sample inward by
      // up to 2.2% of its distance from the optical centre.
      image.viewport.set(0, 0, pixels, pixels);
      const { min, max } = footprint;
      const pad = 2 + Math.ceil(pixels * 0.012);
      const x = Math.max(0, Math.floor(min.x * pixels) - pad);
      const y = Math.max(0, Math.floor(min.y * pixels) - pad);
      const w = Math.min(pixels, Math.ceil(max.x * pixels) + pad) - x;
      const h = Math.min(pixels, Math.ceil(max.y * pixels) + pad) - y;
      const crop = w > 0 && h > 0 && (w < pixels || h < pixels);
      const auto = renderer.shadowMap.autoUpdate;
      try {
        renderer.shadowMap.autoUpdate = false;
        if (crop) {
          image.viewport.set(x, y, w, h);
          field.setViewOffset(pixels, pixels, x, pixels - y - h, w, h);
        }
        renderer.setRenderTarget(image);
        renderer.clear();
        renderView(renderer, world, field, cull, 2);
        // The cropped world was drawn into its original texture coordinates.
        // Trace the matching full-field rays before the glass etches the sight.
        if (crop) field.clearViewOffset();
        uniforms.scopeLit.value = !!lightLens;
        uniforms.scopeDepth.value = image.depthTexture;
        uniforms.scopeAir.value = lightLens ? lightLens(field, image) : null;
      } finally {
        if (field.view?.enabled) field.clearViewOffset();
        renderer.shadowMap.autoUpdate = auto;
        renderer.setRenderTarget(buffer);
      }
    },
  };
}
