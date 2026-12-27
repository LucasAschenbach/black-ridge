import * as T from "three";
import { equipmentLight } from "../../render/hall-light.js";
import { sunlight } from "../../render/daylight.js";

// Water is a separate dielectric layer. Trace the cap using projected slopes
// in the local coordinates of *each moving part*, leaving the imported UVs
// free for etched serials, worn bluing and other surface relief. Skinned
// cloth uses its bind UVs so the beads follow the glove through the reload.
const coated = new WeakMap();
let beads;
export function rainFinish(source) {
  if (
    !source.map ||
    !source.isMeshStandardMaterial ||
    source.transparent ||
    source.name === "Coated ocular" ||
    source.name.toLowerCase().includes("glass")
  )
    return source;
  if (coated.has(source)) return coated.get(source);
  if (!beads) {
    beads = new T.TextureLoader().load("/view/beads.webp");
    beads.flipY = false;
    beads.wrapS = beads.wrapT = T.RepeatWrapping;
    beads.anisotropy = 4;
  }
  // The scene and first person model share some materials. Only the close
  // model needs the extra sampling and the view-space specular response.
  const cloth = source.name === "arms";
  const shading = source.onBeforeCompile,
    key = source.customProgramCacheKey();
  const layer = source.clone();
  layer.customProgramCacheKey = () => key + (cloth ? "-damp" : "-beading");
  layer.onBeforeCompile = function (s, renderer) {
    shading.call(this, s, renderer);
    s.uniforms.beads = { value: beads };
    s.uniforms.lowSun = { value: sunlight };
    Object.assign(s.uniforms, equipmentLight);
    const varyings = cloth ? "" : "varying vec3 beadSpace,beadAxis;\n";
    if (!cloth)
      s.vertexShader =
        varyings +
        s.vertexShader.replace(
          "#include <begin_vertex>",
          `
      #include <begin_vertex>
      beadSpace=position*vec3(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz),length(modelMatrix[2].xyz))/.389;
      beadAxis=normal;
      `,
        );
    s.fragmentShader =
      varyings +
      `
      uniform sampler2D beads;
      uniform samplerCube powerProbe, dockProbe;
      uniform mat3 eyeRotation;
      uniform float shelter, skyWarmth;
      uniform vec3 lowSun;
      #ifndef USE_NORMALMAP_OBJECTSPACE
        uniform mat3 normalMatrix;
      #endif
      vec3 beadPack(vec2 at) {
        vec3 p=texture2D(beads,at).rgb;
        p.xy=(p.xy-128./255.)*2.;
        return p;
      }
    ` +
      s.fragmentShader
        .replace(
          "#include <normal_fragment_maps>",
          `
      #include <normal_fragment_maps>
      ${
        cloth
          ? `
        vec3 cap=beadPack(vMapUv*3.03);
        float water=smoothstep(.23,.93,cap.b)*.52;
        vec3 slope=vec3(0.);
        #ifdef USE_NORMALMAP_TANGENTSPACE
          slope=tbn*vec3(cap.xy,0.);
        #endif
      `
          : `
        vec3 w=beadAxis*beadAxis;
        w*=w*w;
        w/=max(.001,w.x+w.y+w.z);
        vec3 a=beadPack(beadSpace.yz);
        vec3 b=beadPack(beadSpace.xz+vec2(.385,.41));
        vec3 c=beadPack(beadSpace.xy+vec2(.016,.86));
        vec3 slope=w.x*vec3(0.,a.rg)+w.y*vec3(b.r,0.,b.g)+w.z*vec3(c.rg,0.);
        slope=normalMatrix*slope/max(.0001,length(normalMatrix*normalize(beadAxis)));
        slope-=dot(slope,nonPerturbedNormal)*nonPerturbedNormal;
        float water=smoothstep(.089,.9,dot(vec3(a.b,b.b,c.b),w));
      `
      }
      vec3 substrate=normal;
      vec3 wetN=normalize(mix(normal,nonPerturbedNormal,.81)+1.46*slope);
      normal=normalize(mix(normal,wetN,water));
      // Pool the small specular peaks when a droplet covers only a few
      // pixels. The slope texture is already filtered, but its normal field
      // still has much more variance here than that of the underlying metal.
      vec3 dx=dFdx(normal),dy=dFdy(normal);
      float scatter=min(.134,.073*(dot(dx,dx)+dot(dy,dy)));
      diffuseColor.rgb*=1.-water*.19;
      metalnessFactor*=1.-water*.79;
      roughnessFactor=mix(roughnessFactor,sqrt(.026+scatter),water);
    `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
      vec3 toEye=normalize(vViewPosition);
      vec3 outbound=eyeRotation*reflect(-toEye,normal);
      float edge=pow(1.-clamp(dot(normal,toEye),0.,1.),4.);
      float mip=clamp(roughnessFactor*7.6-1.58,.53,5.3);
      vec3 spec=textureLod(dockProbe,outbound,mip).rgb;
      if(shelter>.001)spec=mix(spec,textureLod(powerProbe,outbound,mip+1.).rgb,shelter);
      // Separation between the steel, its wet dielectric layer and the
      // reflection of the brightest patch of sky. The broad sky lobe is
      // directional, so the highlight traces the barrel as it rolls.
      float cavity=1.;
      #ifdef USE_AOMAP
        cavity=clamp(ambientOcclusion*1.14,0.,1.);
      #endif
      vec3 upDir=eyeRotation*substrate;
      vec3 mid=normalize(vec3(.084,.94,-.35)+eyeRotation*toEye);
      float skyLobe=pow(max(0.,dot(mid,upDir)),mix(43.,13.,roughnessFactor));
      float skyBand=pow(max(0.,upDir.y),18.)*(.33+.67*edge);
      float fleck=smoothstep(.027,.59,spec.g);
      float sunset=skyWarmth*smoothstep(.23,.94,dot(-eyeRotation*toEye,lowSun));
      float warmSky=skyWarmth*smoothstep(.29,.92,dot(outbound,lowSun));
      vec3 sky=mix(vec3(.575,.741,.948),vec3(1.,.705,.376),max(sunset,warmSky));
      float rolled=clamp(.19+.81*upDir.y,0.,1.);
      float cut=pow(1.-clamp(dot(toEye,substrate),0.,1.),3.);
      vec3 fres=mix(material.specularColor,vec3(.54),edge);
      vec3 local=spec*fres*(1.-.79*roughnessFactor);
      outgoingLight*=mix(.51+.36*rolled,1.,shelter*.62);
      outgoingLight+=local*cavity*(.32+.41*shelter);
      outgoingLight*=mix(vec3(1.),vec3(1.235,1.018,.789),sunset);
      outgoingLight+=vec3(.097,.058,.022)*warmSky*(.19+edge)*rolled*cavity;
      float sunBreak=min(1.,.19+1.23*spec.g);
      float coat=mix(1.,.2,shelter)*(1.-roughnessFactor*.65)*cavity;
      outgoingLight+=coat*sky*(skyLobe*(.014+.12*sunBreak)+skyBand*(.079+.227*sunBreak)+cut*rolled*.076);
      // A bead darkens the shoulder facing away from the sky and concentrates
      // the transmitted light into a small crescent on its lower lip.
      vec3 crown=eyeRotation*slope;
      float bloom=smoothstep(.15,.55,crown.y-.25*crown.x);
      float base=smoothstep(.27,.58,-crown.y+.2*crown.x);
      vec3 spill=mix(sky,vec3(1.,.82,.64),shelter);
      float polish=bloom*(.066+.203*fleck+.096*edge)+base*.029+fleck*.038;
      outgoingLight*=1.-water*(.39+.32*smoothstep(.08,.57,-crown.y));
      outgoingLight+=water*polish*spill*(.4+.6*cavity)*(1.-.39*shelter)/(1.+scatter*5.);
      #include <opaque_fragment>
    `,
        );
  };
  coated.set(source, layer);
  return layer;
}

// Reflex sights use a coated combiner. A slight optical curvature and the
// angle of the incoming ray move the reflection across the glass. The
// hemisphere probes are shared with the receiver. No extra scene render.
export function combiner(focus, width, height, type) {
  return new T.ShaderMaterial({
    name: "Combiner",
    transparent: true,
    depthWrite: false,
    uniforms: {
      ...equipmentLight,
      lensSize: { value: new T.Vector2(width, height) },
      roundWindow: { value: +(type === "prism") },
      holographic: { value: +(type === "holo") },
      focus,
    },
    vertexShader: `
      varying vec3 ray;
      varying vec2 at;
      uniform vec2 lensSize;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        ray=p.xyz;
        at=position.xy/lensSize;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `
      uniform samplerCube dockProbe,powerProbe;
      uniform mat3 normalMatrix,eyeRotation;
      uniform float shelter,focus,roundWindow,holographic;
      varying vec3 ray;
      varying vec2 at;
      void main(){
        vec2 q=abs(at);
        // Rounded rectangular reflex window, or the circular last element
        // of a prism. Angle changes across the convex and rear surfaces.
        vec2 corner=q-.73;
        float box=length(max(corner,0.))+min(max(corner.x,corner.y),0.)+.73;
        float radius=mix(box,length(at),roundWindow);
        float rim=smoothstep(.815,1.016,radius);
        vec3 n=normalize(normalMatrix*vec3(at*vec2(.171,.155)+vec2(.015,.051),1.));
        vec3 rear=normalize(normalMatrix*vec3(at*vec2(.137,.118)+vec2(.018,.021),1.));
        vec3 v=normalize(ray);
        vec3 dir=eyeRotation*reflect(v,n);
        vec3 inner=eyeRotation*reflect(v,rear);
        vec3 refl=textureLod(dockProbe,dir,.79).rgb;
        vec3 ghost=textureLod(dockProbe,inner,1.5).rgb;
        if(shelter>.001) {
          refl=mix(refl,textureLod(powerProbe,dir,.92).rgb,shelter);
          ghost=mix(ghost,textureLod(powerProbe,inner,1.63).rgb,shelter);
        }
        float graze=clamp(1.+dot(n,v),0.,1.);
        float edge=smoothstep(.016,.413,graze);
        // Residual colour of the laminate. Allow a narrow secondary
        // reflection at the lower edge but no veiling glare in the centre.
        vec3 coat=mix(vec3(.58,.93,1.),vec3(.99,.48,.28),smoothstep(.006,.125,graze));
        vec3 light=coat*refl+.168*ghost*vec3(.91,.607,.524);
        vec3 color=vec3(.008,.021,.027)+light/(.976+.68*light);
        float seal=smoothstep(.946,1.,radius);
        float glint=smoothstep(.893,.98,radius)*(1.-seal)*smoothstep(.18,.84,at.y-.63*at.x);
        color=mix(color,vec3(.005,.007,.01),rim*.81);
        color+=glint*vec3(.165,.23,.227);
        float weight=(.229+.136*edge+.43*rim+.26*seal)*mix(1.,.23+.40*rim,focus);
        // Project a virtual image at infinity. The frame, emitter and
        // rifle can move independently of the zero. Real window geometry
        // clips the projection if the eye moves behind a guard.
        vec2 screen=ray.xy/max(.0001,-ray.z);
        vec2 side=normalize(normalMatrix[0].xy);
        vec2 sight=mat2(side.x,-side.y,side.y,side.x)*screen;
        float px=max(.0002,fwidth(sight.x)*.71);
        float r=length(sight);
        float mark=1.-smoothstep(.00236-px,.00236+px,r);
        float glow=exp(-r*387.);
        if(holographic>.5){
          // Project the original four ticks and ring at the same angular
          // size as the authored reticle, independently of stock travel.
          const float plane=(.452-.073*1.47)/1.47;
          vec2 pos=abs(sight)*plane;
          float aa=.76*px*plane;
          float ring=abs(r*plane-.00553)-.00023;
          float ticks=max(abs(max(pos.x,pos.y)-.0062)-.0014,min(pos.x,pos.y)-.00026);
          float d=min(r*plane-.00075,min(ring,ticks));
          mark=1.-smoothstep(-aa,aa,d);
          glow=.17*exp(-max(0.,d)*3800.);
        }else if(roundWindow>.5){
          float arc=(1.-smoothstep(.00074-px,.00074+px,abs(r-.017)))*
            smoothstep(.001,.005,sight.y);
          vec2 n=vec2(abs(sight.x),-sight.y);
          float i=clamp(round(n.y/.005),1.,3.);
          float dash=(1.-smoothstep(.00054-px,.00054+px,abs(n.y-.005*i)))*
            (1.-smoothstep(.006-i*.001-px,.006-i*.001+px,n.x));
          mark=max(mark,.84*max(arc,dash));
        }
        float led=smoothstep(.37,.84,focus)*(1.-smoothstep(.84,.981,radius));
        float hot=led*max(mark,.278*glow);
        vec3 emitter=vec3(3.04,.031,.003)+mark*vec3(.56,.023,.002);
        if(holographic>.5) emitter=vec3(1.,.0356,.016);
        float alpha=mix(weight,1.,hot);
        vec3 lightOut=mix(color*weight,emitter,hot);
        gl_FragColor=vec4(lightOut/max(.001,alpha),alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
