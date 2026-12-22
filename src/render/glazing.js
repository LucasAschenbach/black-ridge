import * as T from "three";
import { sunlight } from "./daylight.js";
import { roomProbes } from "./hall-light.js";
import { paneIDGLSL } from "./sun-film.js";

// The panes share one film scan. The side facing the yard reflects the sky,
// the inward side reflects the darker hall. All positions are in metres after
// the station geometry has been merged. The oxide at each sill lines up with
// a real steel bar. Small detail fades before it can sparkle during movement.
export function wiredGlass(rain) {
  return new T.ShaderMaterial({
    name: "North light / laminated glass",
    transparent: true,
    depthWrite: false,
    uniforms: {
      rain: { value: rain },
      solar: { value: sunlight },
      shell: roomProbes.turbine,
      shipping: roomProbes.freight,
      outside: roomProbes.dock,
    },
    vertexShader: `
    varying vec3 p;
    varying vec3 n;
    varying vec2 panel;
    void main(){
      p=position;
      n=normal;
      panel=uv;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
    fragmentShader: `
    uniform sampler2D rain;
    uniform samplerCube shell,shipping,outside;
    uniform vec3 solar;
    varying vec3 p,n;
    varying vec2 panel;
    ${paneIDGLSL}
    void main(){
      bool top=abs(n.y)>.9, side=abs(n.x)>.9;
      bool east=p.x>0.;
      vec2 m=top?p.xz:vec2(side?p.z:p.x,p.y);
      vec2 span=east?vec2(side?.75:.8125,.74125):vec2(side?1.625:1.5,1.0325);
      vec2 org=east?vec2(side?-13.:6.5,4.55):vec2(side?-3.5:-19.,4.55);
      vec2 q=top?panel:(m-org)/span;
      vec2 cell=floor(q);
      vec2 edge=fract(q);
      vec2 dist=min(edge,1.-edge)*span;
      float rim=exp(-34.*min(dist.x,dist.y));
      float seed=paneID(cell+12.);
      vec3 eye=normalize(cameraPosition-p);
      float facing=clamp(dot(n,eye),0.,1.);
      float airy=1.-facing;
      float scatter=max(0.,dot(-eye,solar));
      float sheen=pow(scatter,12.);
      vec2 scan=m*vec2(.433,.396)+.053*(p.x+p.z-m.x);
      vec3 stain=texture2D(rain,scan).rgb;
      vec2 runs=texture2D(rain,scan*vec2(.46,.305)).rg;
      float g=stain.r*.42+stain.g*.31+runs.x*.27;
      float skin=clamp(.24+(g-.47)*1.75+seed*.35,0.,1.);
      float sill=exp(-9.*edge.y);
      float salt=smoothstep(.635,.834,g+.27*rim+.148*sill+.225*(seed-.5)+.28*(runs.y-.5));
      float scale=smoothstep(.7,.82,g+.184*rim+.28*(runs.y-.5));
      vec2 cellSize=fwidth(m);
      float detail=1.-smoothstep(.004,.024,max(cellSize.x,cellSize.y));
      float patina=0.;
      if(detail>.001){
        // Coarse wired reinforcement inside the older safety panes.
        vec2 st=vec2(m.x+m.y,m.x-m.y)*18.;
        vec2 rib=abs(fract(st)-.5);
        vec2 width=18.*(cellSize.x+cellSize.y)*vec2(.4,.4);
        patina=(1.-smoothstep(.0,.018+width.x,min(rib.x,rib.y)))*detail;
      }
      float flare=max(0.,(stain.b-.54)*2.);
      float reflection=.058+.53*airy*airy*airy;
      vec3 normal=normalize(n+vec3(runs.g-.5,stain.r-.5,runs.r-.5)*.045);
      vec3 v=reflect(-eye,normal);
      vec3 center=east?vec3(13.,5.,-7.):vec3(-13.,4.5,3.);
      bool interior=dot(n,p-center)<0.;
      float lod=.82+skin*2.15+1.6*salt;
      vec3 reflected=interior?(east?textureLod(shell,v,lod):textureLod(shipping,v,lod)).rgb:textureLod(outside,v,lod).rgb;
      reflected=min(reflected,vec3(3.5));
      vec3 haze=mix(vec3(.073,.113,.135),vec3(.156,.177,.182),skin);
      haze+=vec3(.215,.155,.091)*sheen;
      vec3 colour=mix(haze,vec3(.058,.057,.044),.67*salt+.26*scale);
      colour+=vec3(.41,.36,.25)*(flare*1.17+.28*scale)*(.28+sheen*2.1);
      colour*=1.-.41*rim-.31*patina;
      float alpha=.058+.274*skin+.077*sill+.26*rim+.49*salt+.17*patina+.65*flare;
      alpha=clamp(alpha+reflection,.063,.95);
      colour=mix(colour,reflected,reflection/alpha);
      gl_FragColor=vec4(colour,alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
}
