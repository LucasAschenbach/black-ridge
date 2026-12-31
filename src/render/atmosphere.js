import { returnVapour } from "./vapour.js";
import { sunDepth } from "./hall-light.js";
import { mirrorScale, sunlight } from "./daylight.js";
import { floorFinish, paintGLSL } from "../world/materials/floor-paint.js";
import { fineRelief, groundSun, paverRay, pavingField } from "../world/materials/ground-relief.js";
import { lightGrid } from "./irradiance.js";
import { apronSteamOutlet } from "../world/service-cover.js";
import * as T from "three";

// World-space noise breaks up wet patches without repeating a visible texture tile.
export function weatherRoad(material, texture, silt, paving) {
  const uniforms = {
    silt: { value: silt },
    screed: { value: texture("assets/concrete_floor_diff_1k") },
    screedNormal: {
      value: texture("assets/concrete_floor_nor_gl_1k", 1, true),
    },
    paving: { value: paving },
    fineRelief,
    groundSun,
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
    shader.fragmentShader = pavingField + paverRay +
      `
 varying vec3 yardPosition;
 uniform sampler2D silt,reflectionMap,screed,screedNormal;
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
 float grade=wetNoise(coord)*.54+wetNoise(coord*3.2)*.24+wetNoise(coord*9.4)*.14+wetNoise(coord*30.)*.08;
 // Water drains away from the crown of the road. It collects in the
 // depressions on the loading apron and against the retaining wall.
 vec2 bay=abs(yardPosition.xz-vec2(8.1,7.5))-vec2(8.5,6.1);
 float apron=1.-smoothstep(-2.,1.9,max(bay.x,bay.y));
 float channel=1.-smoothstep(-31.9,-29.4,yardPosition.x);
 float runnel=1.-smoothstep(.2,.8,abs(yardPosition.z-4.58));
 float drainage=1.-smoothstep(.72,2.4,length((yardPosition.xz-vec2(1.6,8.4))*vec2(1.26,.52)));
 // Water crosses the striped approach to Dispatch. Break the verge up
 // with the pre-existing low-frequency camber; keep the centre playable.
 vec2 crossing=abs(yardPosition.xz-vec2(.36,-8.78))-vec2(4.4,4.);
 float forecourt=1.-smoothstep(-1.,1.7,max(crossing.x,crossing.y)+1.4*(grade-.5));
 float lowPlace=max(max(channel,forecourt*(.88+.34*runnel)),apron*(.91+.14*runnel+.31*drainage));
 float wet=smoothstep(.418,.588,grade+.123*lowPlace);
 vec2 edge=abs(yardPosition.xz-vec2(16.5,-7.))-vec2(9.,5.);
 float pool=1.-smoothstep(-1.,1.7,max(edge.x,edge.y)+1.6*(wetNoise(coord*2.)-.5));
 wet=max(wet,pool*smoothstep(.14,.46,wetNoise(coord*.7)*.6+wetNoise(coord*5.)*.32+wetNoise(coord*22.)*.08));
 // Aggregate pokes through the water at the margins. Wheel paths polish
 // the centre of the yard and the return lane through West Transfer.
 float aggregate=texture2D(map,yardPosition.xz*.92).r;
 float granite=texture2D(map,yardPosition.zx*vec2(.51,.73)).g;
 float grit=wetNoise(coord*38.)-.5;
 float shoulders=smoothstep(.15,.83,wet)*(1.-smoothstep(.85,1.,wet));
 // Depth follows the road grade. Grit roughens the surface without
 // turning individual grains into fully reflective patches.
 wet=clamp(wet+shoulders*(.17*grit-.37*aggregate-.35*granite+.05),0.,1.);
 // Rough aggregate interrupts the thin water film, even on dry asphalt.
 float stone=smoothstep(.04,.31,aggregate+.53*granite);
 diffuseColor.rgb*=mix(vec3(.64,.62,.59),vec3(1.29,1.25,1.17),stone);
 wet=max(wet,(.13+.28*smoothstep(.32,.68,wetNoise(coord*.47)+.15*grit))*(1.-stone));
 vec2 route=abs(abs(yardPosition.x-vec2(0.,-26.)+.27*sin(yardPosition.z*.24))-1.06);
 float tread=1.-smoothstep(.05,.24,min(route.x,route.y));
 float sediment=wetNoise(coord*.47)*.62+wetNoise(coord*4.3)*.25+grit*.13;
 diffuseColor.rgb*=mix(vec3(.57,.61,.62),vec3(1.38,1.21,.93),smoothstep(.19,.62,sediment));
 diffuseColor.rgb*=1.-.33*tread*smoothstep(.12,.53,sediment);
 // Cast slabs meet the asphalt under the four thresholds.
 vec2 bound=abs(yardPosition.xz-vec2(13.,-7.))-vec2(6.48,5.98);
 float freight=step(.02,yardPosition.y);
 float inside=max(freight,1.-smoothstep(-.05,.05,max(bound.x,bound.y)));
 vec2 slabUV=yardPosition.xz*vec2(.26,-.26);
 float groove=0.;
 float slabGrain=0.;
 vec3 slabN=vec3(0.,0.,1.);
 vec2 dx=dFdx(slabUV),dy=dFdy(slabUV);
 float jointWidth=.011+fwidth(yardPosition.x)*.5;
 if(inside>.0){
 vec2 origin=mix(vec2(6.5,-13.),vec2(-13.,-3.5),freight);
 vec2 span=mix(vec2(2.6,2.),vec2(3.,2.166667),freight);
 vec2 joints=abs(fract((yardPosition.xz-origin)/span+.5)-.5)*span;
 groove=1.-smoothstep(.002,jointWidth,min(joints.x,joints.y));
 slabGrain=textureGrad(paving,slabUV,dx,dy).a;
 slabN=textureGrad(screedNormal,slabUV,dx,dy).xyz*2.-1.;
 vec3 concrete=textureGrad(screed,slabUV,dx,dy).rgb;
 float level=wetNoise(coord*.94)*.56+wetNoise(coord*3.1)*.19+wetNoise(coord*11.)*.08+.19*(1.-slabGrain)+.14*(1.-concrete.r);
 float broken=wetNoise(coord*48.)*.12+wetNoise(coord*92.)*.085;
 // The cross fall feeds the 13.24 m drainage channel. Across the
 // traffic lane the polished concrete still breaks through the film.
 float drain=1.-smoothstep(.06,1.43,abs(yardPosition.x-13.24));
 float runoff=1.-smoothstep(.28,2.4,abs(yardPosition.z+9.32));
 float rise=drain*.087+runoff*.071;
 if(freight>.5){
   float aisle=abs(yardPosition.x+12.);
   float tracks=1.-smoothstep(.085,.51,abs(aisle-.87));
   float grate=1.-smoothstep(.061,1.66,abs(aisle-1.99));
   float lane=1.-smoothstep(1.7,4.2,aisle);
   rise=.089*grate+.066*lane-.024-.056*tracks+.106*(wetNoise(coord*15.3)-.47);
   slabGrain*=1.-.42*tracks;
 }
 float film=smoothstep(.386,.553,level+.048*groove+broken-.064+rise);
 float stain=smoothstep(.28,.65,level+broken-.17);
 wet=mix(wet,film,inside);
 vec3 mineral=mix(vec3(.37,.45,.51),vec3(.453,.434,.395),freight);
 diffuseColor.rgb=mix(diffuseColor.rgb,concrete*mineral*(.68+.93*wetNoise(coord*.53))*(1.-.44*stain),inside);
 }
 ${paintGLSL}
 // Interlocked loading pad, kerb to catch basin. Paint breaks at chips
 // and recessed joints. Preserve a flat surface on deeper pools.
 float margin=padEdge(yardPosition.xz);
 // Partly buried, spalled border. Use the same line for colour, normal,
 // height and reflections so wear can't leave a rectangular specular seam.
 float edgeWear=margin+.094*grit+.18*(sediment-.43)+.055*(stone-.5);
 float pad=1.-smoothstep(-.135,.069,edgeWear);
 vec2 course=courseUV(yardPosition.xz);
 vec2 px=dFdx(course),py=dFdy(course);
 vec2 paverSlope=vec2(0.);
 vec2 shift=vec2(0.);
 float recess=0., bed=.41+.28*stone, occluded=0.;
 if(pad>0.){
   // Keep gradients from the flat projection so the mip stays stable in motion.
   float detail=0.;
   if(fineRelief){
     vec3 toEye=cameraPosition-yardPosition;
     float share=pad*planTexel.a;
     share*=share;
     detail=(1.-smoothstep(3.,9.,length(toEye)))*(1.-smoothstep(.48,.97,wet))*share*share;
     if(detail>.001){
       vec2 slope=detail*toEye.xz/max(toEye.y,.38*length(toEye));
       float hit=firstSurface(course,courseUV(slope),px,py);
       shift=slope*reliefMetres(hit);
       course+=courseUV(shift);
     }
   }
   vec3 setts=textureGrad(paving,course,px,py).rgb;
   if(detail>.001 && setts.b<.83)
     occluded=detail*groundShadow(yardPosition.xz+shift,reliefMetres(setts.b));
   bed=mix(bed,setts.b,pad);
   recess=(1.-smoothstep(.10,.71,setts.b))*pad;
   paverSlope=(setts.gr-vec2(.502))*2.*pad;
   float saw=(1.-smoothstep(.005,.04,abs(edgeWear)))*pad;
   // Pigment varies from block to block independently of the depth used
   // by parallax, contact shadows, and the sediment accumulating below.
   // Match the stagger and interlocking shoulders in tools/setts.mjs.
   float phase=course.x*11.;
   float ledge=smoothstep(.151,.265,abs(fract(phase+.5)-.5));
   float row=floor(-course.y*18.+(.5-ledge)*.1652*cos(course.y*56.54867));
   float col=floor(phase+.5*mod(row,2.));
   float tone=.086+.74*setts.b+.21*(pavementHash(vec2(col,row))-.5)*(1.-recess);
   float stain=mix(.57,1.04,smoothstep(.03,.60,setts.b));
   diffuseColor.rgb*=mix(1.,stain*(.50+.80*tone),pad)*(1.-.37*saw);
   float relief=(.26*recess+.12*saw)*(1.-wet)-.14*(setts.b-.71)*pad*(1.-recess);
   wet=clamp(wet+relief+pad*(.068*grit-.05*stone+.022),0.,1.);
   diffuseColor.rgb*=1.-.16*wet*pad;
 }
 // One packed scan supplies both the shape of the mud and leaf colour.
 vec2 soilUV=yardPosition.xz*vec2(.73,-.73);
 vec2 soilDx=dFdx(soilUV),soilDy=dFdy(soilUV);
 vec3 soil=vec3(.5);
 float debris=0.;
 if(planTexel.a<.99){
  soil=textureGrad(silt,soilUV+shift*vec2(.73,-.73),soilDx,soilDy).rgb;
  float mass=1.-planTexel.a;
  float buildUp=mass+.46*grit+.19*(sediment-.5)+.39*(soil.b-.36);
  float veil=smoothstep(.015,.42,mass);
  // The same amount of sediment can completely fill a recessed joint
  // while leaving adjacent crowns exposed. Blend colour and normals
  // with the same normalized weights, including on the asphalt.
  float cover=clamp(buildUp+.08,0.,1.)*veil;
  vec2 share=vec2((1.-cover)*(.37+.85*bed),cover*(.8+.41*mass));
  share=share*share*share;
  debris=share.y/(share.x+share.y);
  vec3 compost=mix(vec3(.132,.073,.036),vec3(.371,.236,.093),smoothstep(.43,.82,soil.b))*soil.b*soil.b*1.63;
  diffuseColor.rgb=mix(diffuseColor.rgb*(1.-veil*.29),compost,debris);
  wet*=1.-.87*debris;
 }
 // Hydraulic leaks at the forklift and generator. Reuse pavement grain
 // and the reflection pass. Film thickness varies with the asphalt pores.
 vec2 leakA=(yardPosition.xz-vec2(4.04,13.43))*vec2(.81,1.43);
 vec2 leakB=(yardPosition.xz-vec2(-5.27,9.12))*vec2(1.6,1.13);
 float range2=min(dot(leakA,leakA),dot(leakB,leakB));
 float slick=0.,thickness=0.;
 if(range2<2.1){
   thickness=wetNoise(yardPosition.xz*2.7)+.33*wetNoise(coord*19.);
   float rim=range2+.94*thickness+.28*grit+.54*stone;
   slick=(1.-smoothstep(1.30,1.54,rim))*(1.-debris);
   wet=max(wet,.96*slick);
   diffuseColor.rgb*=1.-.67*slick;
 }
 diffuseColor.rgb*=1.-groove*.63;
 float standing=smoothstep(.33,.965,wet);
 float asperity=smoothstep(.16,.42,aggregate+.38*granite+.15*grit);
 float sheet=standing*(1.-mix(asperity*.18,(.05+.14*asperity)*slabGrain,inside));
 float shallow=(1.-inside)*smoothstep(.05,.46,wet)*(1.-standing);
 roughnessFactor=mix(mix(.66+.19*stone,.47+.41*slabGrain,inside),.157+.098*asperity+.085*grit,wet);
 roughnessFactor+=.09*shallow;
 diffuseColor.rgb*=1.-.57*wet;

 `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
 vec3 dryNormal=normal;
 #include <normal_fragment_maps>

 vec3 tangentN=normalize(mat3(viewMatrix)*vec3(slabN.x,slabN.z,-slabN.y));
 normal=normalize(mix(normal,tangentN,inside));
 normal=normalize(normal+mat3(viewMatrix)*vec3(paverSlope.x,0.,paverSlope.y)*1.06);
 vec2 tilt=soil.rg*2.-1.;
 vec3 leafNormal=normalize(mat3(viewMatrix)*vec3(tilt.x,.83,-tilt.y));
 normal=normalize(mix(normal,leafNormal,debris));
 // A broken reflection from the upper film sits above the rough
 // aggregate. It follows the same slope used to displace the mirror.
 vec2 dune=vec2(wetNoise(coord*13.),wetNoise(coord*9.))-.5;
 float rippleSlope=inside*(1.-.48*sheet);
 vec3 filmN=mat3(viewMatrix)*vec3((.085+.182*rippleSlope)*dune.x,
                                   .55-.49*rippleSlope,(.1+.23*rippleSlope)*dune.y);
 normal=normalize(mix(normal,filmN,.34*wet+.506*sheet+.32*shallow));`,
        )
        .replace(
          "#include <lights_fragment_maps>",
          `
 float visibility=1.-occluded*(1.-debris)*(1.-sheet);
 reflectedLight.directDiffuse*=visibility;
 reflectedLight.directSpecular*=visibility;
 #include <lights_fragment_maps>`,
        )
        .replace(
          "#include <opaque_fragment>",
          `
 if(mirrorOn&&wet>.005){
  // The concrete is 35.5 mm higher than the tarmac. The single camera
  // below both floors is nearly exact when projecting from the real lip.
  vec4 proj=reflectedVP*vec4(yardPosition,1.);
  vec2 p=proj.xy/proj.w*.5+.5;
  vec2 ripple=vec2(wetNoise(coord*41.),wetNoise(coord*28.))-.5;
  // The recurring waves are world anchored. Phase, size, propagation
  // speed and lifetime vary at each landing point. Distant crests fade
  // before their wavelength drops below a pixel.
  vec2 cell=yardPosition.xz*1.38;
  vec2 offset=fract(cell)-.5;
  float phase=pavementHash(floor(cell));
  float epoch=waterTime*(.126+.285*phase)+phase*11.52;
  float cycle=fract(epoch);
  offset+=.28*(fract(phase*vec2(133.11,65.9)+floor(epoch)*vec2(.433,.797))-.5);
  float radius=length(offset);
  float wave=radius-cycle*1.41;
  float drops=mix(.18+.64*max(lowPlace,pool),.14*pool,inside);
  float impact=sheet*drops*(1.-smoothstep(4.,12.,proj.w));
  float crest=sin(wave*126.)*exp(-abs(wave)*33.);
  float ring=crest*impact*smoothstep(.004,.023,cycle)*(1.-smoothstep(.056,.221,cycle));
  vec2 breeze=vec2(sin(16.*cell.y+waterTime*1.4+sin(cell.x*9.)),cos(cell.x*22.+waterTime));
  vec2 warp=ripple*(.0017+.0078*(1.-sheet))+.00042*breeze+
    .064*ring*offset+inside*(slabN.xy*.052+dune*.008)+paverSlope*(.014-.008*sheet)+pad*dune*(.009-.0058*sheet);
  warp*=1.-.57*shallow;
  float blur=.019+.19*(grit+.5)+1.98*(1.-sheet)+inside*.106*slabGrain+1.4*shallow;
  // The reflected camera includes a guard band. As a cached projection
  // leaves it, lose fine detail rather than stretch a row of texels.
  vec2 hit=p+warp*vec2(${mirrorScale});
  vec2 border=min(hit,1.-hit);
  float fringe=1.-smoothstep(-.02,.009,min(border.x,border.y));
  vec3 reflected=textureLod(reflectionMap,hit,max(blur,fringe*4.)).rgb;
  // The near slope of each wave reflects the skylight differently
  // from its far slope, even over an open patch of sky.
  vec3 facet=mat3(viewMatrix)*vec3(offset.x,0.,offset.y);
  // Fresnel is a property of the air/water boundary. Don't reflect the
  // sky off a vertical grout edge or a stone underneath that boundary.
  vec3 surfaceN=normalize(mix(normal,dryNormal,(1.-inside)*(.85-.25*sheet)));
  float grazing=1.-clamp(dot(surfaceN+ring*1.63*facet,normalize(vViewPosition)),0.,1.);
  float fresnel=.049+.162*pool+.106*lowPlace+.103*freight+.035*forecourt+.88*pow(grazing,2.32);
  if(slick>.001){
    vec3 tint=.5+.5*cos(vec3(0.,2.1,4.2)+thickness*15.+range2*4.-grazing*7.);
    reflected*=mix(vec3(1.),.43+.94*tint,slick);
    fresnel+=slick*.095;
  }
  // Retain the direct sun on the film. The mirror replaces sky-probe
  // reflections here so windows and wheels are visible in their own shade.
  // Fading the entire film at the viewport edge used to reveal the
  // bright, unoccluded sky probe as a rectangle around every puddle.
  float valid=step(.01,proj.w);
  vec3 radiance=min(reflected*vec3(.99,1.,1.035),vec3(5.8));
  float coverageWet=valid*wet*(.39+.61*sheet)*(1.-.23*recess*(1.-.90*sheet));
  outgoingLight-=reflectedLight.indirectSpecular*coverageWet;
  outgoingLight+=min(reflectedLight.directSpecular,vec3(3.))*coverageWet*(.91+1.23*inside);
  outgoingLight+=coverageWet*(radiance*min(.92,fresnel)*(1.+.41*inside+.116*pad)+vec3(.042,.046,.054)*max(0.,ring));
 }
 // Seal the sub-texel shadow at the foot of the retaining walls. The
 // large-area sun map has a normal bias to keep grazing surfaces clean.
 float toe=min(yardPosition.x+32.5,23.5-abs(yardPosition.z));
 if(toe<.17)outgoingLight*=mix(.09,1.,smoothstep(.006,.17,abs(toe)));
 #include <opaque_fragment>`,
        );
  };
  return uniforms;
}

function drainCondensate(world) {
  const time = { value: 0 };
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      time,
      gridLight: { value: lightGrid },
      solar: { value: sunlight },
      outlet: { value: new T.Vector3() },
    },
    vertexShader: `
      varying vec3 volumePoint;
      void main() {
        volumePoint=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(volumePoint,1.);
      }`,
    fragmentShader: `
      uniform float time;
      uniform highp sampler3D gridLight;
      uniform vec3 solar,outlet;
      varying vec3 volumePoint;

      float hash(vec3 p) {
        p=fract(p*vec3(.1031,.1030,.0973));
        p+=dot(p,p.yzx+33.33);
        return fract((p.x+p.y)*p.z);
      }
      float noise(vec3 p) {
        vec3 i=floor(p), q=fract(p);
        q=q*q*(3.-2.*q);
        vec4 a=vec4(hash(i),hash(i+vec3(0,1,0)),hash(i+vec3(0,0,1)),hash(i+vec3(0,1,1)));
        vec4 b=vec4(hash(i+vec3(1,0,0)),hash(i+vec3(1,1,0)),hash(i+vec3(1,0,1)),hash(i+1.));
        vec4 c=mix(a,b,q.x);
        return mix(mix(c.x,c.y,q.y),mix(c.z,c.w,q.y),q.z);
      }
      float density(vec3 p) {
        float h=p.y;
        // Two narrow slots feed a single rising plume. The wind has
        // more time to pull the older, wider condensate across the lane.
        float pulse=time*.78+outlet.z*1.14;
        vec2 drift=vec2(-1.6*h*h,h*h*.48);
        drift+=h*vec2(sin(h*14.-pulse)*.09,sin(h*9.-pulse)*.12);
        vec2 size=vec2(.039,.022)+h*vec2(.36,.44);
        vec3 flow=vec3(p.x+.27*time,p.y-.48*time,p.z);
        vec2 eddy=vec2(noise(flow*8.6),noise(flow*17.4+vec3(6.,0.,3.)));
        vec2 q=(p.xz-drift-(eddy-.5)*h*.38)/size;
        float gap=.032*exp(-h*12.)/size.y;
        vec2 a=q-vec2(0,gap), b=q+vec2(0,gap);
        float envelope=min(1.,.75*exp(-dot(a,a))+.75*exp(-dot(b,b)));
        float curl=dot(eddy,vec2(.72,.28));
        float dissolved=smoothstep(.22,.71,curl);
        float fade=smoothstep(.001,.036,h)*(1.-smoothstep(.22,.59,h));
        return envelope*dissolved*fade*mix(5.2,2.38,smoothstep(.025,.39,h));
      }
      void main() {
        vec3 lower=vec3(-1.15,0.,-.55), upper=vec3(.47,.67,.55);
        vec3 eye=cameraPosition-outlet;
        bool inside=all(greaterThan(eye,lower))&&all(lessThan(eye,upper));
        if(gl_FrontFacing==inside) discard;
        vec3 ray=normalize(volumePoint-cameraPosition);
        vec3 dir=(step(vec3(0.),ray)*2.-1.)*max(abs(ray),vec3(.00001));
        vec3 from=inside?eye:volumePoint-outlet;
        vec3 a=(lower-from)/dir;
        vec3 b=(upper-from)/dir;
        vec3 edges=max(a,b);
        float lengthInside=max(0.,min(edges.x,min(edges.y,edges.z)));
        float stride=lengthInside/16.;
        float nearDistance=inside?0.:distance(volumePoint,cameraPosition);
        float alpha=0.;
        vec3 light=vec3(0.);
        float forward=.58+.42*pow(max(0.,dot(ray,solar)),3.);
        for(int i=0;i<16;i++){
          float travel=(float(i)+.5)*stride;
          vec3 pos=from+ray*travel;
          float d=density(pos)*smoothstep(.12,.65,nearDistance+travel);
          float opacity=(1.-alpha)*(1.-exp(-d*stride));
          if(opacity>.0005){
            vec3 gridUV=(outlet+pos+vec3(35.,0.,26.))/vec3(68.,12.,52.);
            vec4 field=texture(gridLight,gridUV);
            vec3 scatter=vec3(.067,.076,.085)+field.rgb*field.rgb*.78;
            scatter+=vec3(.52,.41,.29)*field.a*forward;
            light+=scatter*opacity*smoothstep(-.13,.14,pos.y);
            alpha+=opacity;
          }
        }
        if(alpha<.006) discard;
        gl_FragColor=vec4(light/alpha,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const volume = new T.BoxGeometry(1.62, 0.67, 1.1);
  for (const [x, y, z] of [
    apronSteamOutlet,
    [2.95, 0.025, 0],
  ]) {
    const m = material.clone();
    m.uniforms.time = time;
    m.uniforms.gridLight.value = lightGrid;
    m.uniforms.outlet.value.set(x, y, z);
    const vapour = new T.Mesh(volume, m);
    vapour.name = "Low drain condensate";
    vapour.raycast = () => {};
    vapour.position.set(x - 0.34, y + 0.335, z);
    world.add(vapour);
  }
  return (seconds) => {
    time.value = seconds;
  };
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
  // All four chimneys use the same smoke colour. Their alpha layers can
  // be composited in any order, so submit the billboards in a single draw.
  const plumes = [];
  for (const [x, h] of [
    [5, 17],
    [8, 21],
    [11, 17],
    [14, 21],
  ]) {
    for (let i = 0; i < 12; i++)
      plumes.push(x, h, i / 12 + Math.random() * 0.045);
  }
  const smoke = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry());
  smoke.setAttribute("stack", new T.InstancedBufferAttribute(new Float32Array(plumes), 3));
  smoke.instanceCount = plumes.length / 3;
  smoke.boundingSphere = new T.Sphere(new T.Vector3(2, 25, -30), 24);
  const clock = { value: 0 };
  const stacks = new T.Mesh(smoke, new T.ShaderMaterial({
    uniforms: {
      time: clock,
      cloud: { value: new T.CanvasTexture(map) },
      tint: { value: new T.Color(0xb0b5b6) },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec3 stack;
      uniform float time;
      varying vec2 coord;
      varying float opacity;
      void main(){
        float x=stack.x, t=fract(time*.062+stack.z);
        vec3 center=vec3(x-14.*t*t+cos(x+t*9.)*t,stack.y+9.*t,-30.+.75*sin(x+t*5.));
        float a=t*2.+x, s=sin(a), c=cos(a);
        vec4 p=modelViewMatrix*vec4(center,1.);
        p.xy+=mat2(c,s,-s,c)*(position.xy*vec2(1.37,1.)*(2.3+7.*t));
        coord=uv;
        opacity=.18*(1.-t)*min(1.,t*12.);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `
      uniform sampler2D cloud;
      uniform vec3 tint;
      varying vec2 coord;
      varying float opacity;
      void main(){
        gl_FragColor=texture2D(cloud,coord)*vec4(tint,opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  stacks.name = "Stack exhaust";
  stacks.raycast = () => {};
  world.add(stacks);
  const condensate = drainCondensate(world);
  const bleed = returnVapour(world);
  const dust = new Float32Array(1350 + 1080 + 810);
  for (let i = 0; i < dust.length; i += 3) {
    if (i >= 2430) {
      dust[i] = -18.3 + 10.1 * Math.random();
      dust[i + 1] = 6.7 * Math.random();
      dust[i + 2] = -4.5 + 12.6 * Math.random();
      continue;
    }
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
      bool west=p.x<0.;
      if(west)p+=vec3(26.,0.,-10.);
      vec2 uvSun=(p.xy-solar.xy*((p.z+7.)/solar.z)-vec2(13.,5.))/22.+.5;
      vec4 field=textureLod(sunDepth,uvSun,0.);
      float blocker=(west?field.b:field.r)*16.-15.;
      vec2 edge=abs(p.xz-vec2(13.,-7.))-(west?vec2(6.,6.5):vec2(6.5,6.));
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
    condensate(time);
    bleed(time);
    points.position.set(
      Math.sin(time * 0.36) * 1.7,
      0.22 * Math.cos(time * 0.85),
      (time % 60) * 0.045,
    );
    clock.value = time;
  };
}
