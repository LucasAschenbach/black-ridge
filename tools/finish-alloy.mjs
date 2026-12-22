// Deterministic, tileable close-up gunmetal for the machined parts.
// node tools/finish-alloy.mjs  (requires ImageMagick)
import { execFileSync } from "node:child_process";
const n = 512;
let state = 59650;
const random = () => (state = (Math.imul(state,1664525)+1013904223)>>>0)/4294967296;
const index = (x,y) => (x & 511) + (y & 511)*n;
const clamp = (x,lo=0,hi=1) => Math.min(hi,Math.max(lo,x));
const data = Float32Array.from({length:n*n},()=>random()-.5);
function field(x,y,scale) {
  const xx=x/scale,yy=y/scale,a=Math.floor(xx),b=Math.floor(yy);
  const smooth = t=>t*t*(3-2*t);
  const u=smooth(xx-a),v=smooth(yy-b);
  const at=(i,j)=>data[index(i*scale,j*scale)];
  return (1-u)*((1-v)*at(a,b)+v*at(a,b+1))+u*((1-v)*at(a+1,b)+v*at(a+1,b+1));
}
const height = new Float32Array(n*n),shade=new Float32Array(n*n);
for(let y=0;y<n;y++){
  const groove=(random()-.5)*.24+Math.sin(y*2*Math.PI/4)*.078;
  for(let x=0;x<n;x++){
    const i=index(x,y);
    const oxide=field(x,y,64)+field(x,y,16)*.69+field(x,y,8)*.35;
    const grit=field(x,y,2)*.7+field(x,y,4)*.4+data[i];
    const pit=Math.max(0,grit-.42);
    shade[i]=.685+oxide*.31+grit*.35+groove*.36-pit*1.35;
    height[i]=groove*.65+grit*.29+oxide*.16-pit*.87;
  }
}
// Feather along a score, dark on the burr side and bare metal at the foot.
for(let i=0;i<1300;i++){
 const x=random()*n,y=random()*n,len=2+random()**11*54;
 const theta=(random()-.5)*(i%3? Math.PI:.36),dx=Math.cos(theta),dy=Math.sin(theta);
 const level=.12+random()**2*.54;
 for(let j=0;j<len;j++){
   const k=index(Math.round(x+dx*j),Math.round(y+dy*j));
   const a=level*Math.sin(Math.PI*j/len)*(.35+random()*.84);
   shade[k]+=a; height[k]-=.65*a;shade[(k+n)%(n*n)]-=a*.24;
 }
}
const albedo=new Uint8ClampedArray(n*n*3),normal=new Uint8ClampedArray(n*n*3);
for(let y=0;y<n;y++) for(let x=0;x<n;x++){
 const i=index(x,y);
 const l=255*clamp(shade[i],.24,1);
 albedo.set([l*.982,l,l*1.01],i*3);
 const u=height[index(x-1,y)]-height[index(x+1,y)],v=height[index(x,y+1)]-height[index(x,y-1)];
 const s=127/Math.hypot(u,v,1.08);
 normal.set([128+s*u,128+s*v,128+s*1.08],i*3);
}
for (const [name,pixels] of [["alloy",albedo],["alloy-relief",normal]]) {
 execFileSync("magick",["ppm:-","-quality","90","-define","webp:use-sharp-yuv=true","public/view/"+name+".webp"],{input:Buffer.concat([Buffer.from(`P6\n${n} ${n}\n255\n`),Buffer.from(pixels)])});
}
