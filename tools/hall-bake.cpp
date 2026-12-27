// Offline only. clang++ -O3 -std=c++17 -pthread tools/hall-bake.cpp -o /tmp/hall-bake
// EXPORT=1 YARD=1 node tools/hall-study.mjs previews/hall export-only
// /tmp/hall-bake previews/hall/yard.f32 public/hall.bin
// /tmp/hall-bake previews/hall/yard.f32 public/freight.bin --freight
// /tmp/hall-bake previews/hall/yard.f32 public/lighting.bin --yard
#include "scene-rays.h"
// Match the solar bearing and elevation in daylight.js.
const V sun=unit(V{cosf(1.316f)*cosf(.405f),sinf(.405f),-sinf(1.316f)*cosf(.405f)});
const V sky={.51f,.69f,1.f},gold={1.f,.725f,.425f};
V skyRadiance(V d) {
  return d.y > 0 ? sky * (.52f + .48f * d.y) : rgb(.06f);
}
V lightAt(V p, V n) {
  const float incidence = max(0.f,dot(n,sun));
  if (incidence <= 0 || Ray(p,sun).trace(0,true)) return rgb(0);
  return gold*(2.8f*incidence);
}
// One cosine-distributed path beyond the first hit. A wall in an occluded
// recess now receives light via the concrete floor or machinery, instead
// of the same ambient term as a wall under an open sky. The same quadrature
// at adjacent cells keeps the field smooth while the camera crosses it.
struct Bounce {
  float a, b, c;
  explicit Bounce(int j) {
    const float r2 = fmodf(.5f + j*.7548776662f, 1.f);
    const float t = j*3.5794283f, r = sqrtf(r2);
    a = r*cosf(t); b = r*sinf(t); c = sqrtf(1.f-r2);
  }
  V direction(V n) const {
    // Orthonormal basis continuous on each hemisphere.
    const float sign = copysignf(1.f,n.z);
    const float scale = -1.f/(sign+n.z);
    const float shear = n.x*n.y*scale;
    V u={1+sign*n.x*n.x*scale,sign*shear,-sign*n.x};
    V v={shear,sign+n.y*n.y*scale,-n.y};
    return a*u+b*v+c*n;
  }
};
constexpr int maxDirections=452;
vector<Bounce> directions;
V sample(V p, V d, int j) {
  Ray r(p,d);
  if (!r.trace()) return skyRadiance(d);
  V n=r.hit->normal;
  if (dot(n,d)>0) n=-n;
  const V q=p+d*r.t+n*.006f;
  V radiance=lightAt(q,n);
  const V e=directions[j].direction(n);
  Ray next(q,e);
  if (!next.trace()) {
    radiance += skyRadiance(e)*.73f;
  } else {
    V normal=next.hit->normal;
    if (dot(normal,e)>0) normal=-normal;
    const V lit=lightAt(q+e*next.t+normal*.006f,normal);
    radiance+=next.hit->color*(lit*.78f+sky*(.052f+.094f*max(normal.y,0.f)));
  }
  return r.hit->color*radiance;
}
constexpr int W=40,H=28,N=W*H*W, R=160, A=R*(R+4*48);
constexpr int S=640;
vector<unsigned char> dataOut((6*N+A)*4+S*S);
bool freight=false;
// Orthographic transmittance field. Project along sunlight onto the
// z=-7 plane. Store the first opaque surface's world Z at ~6 cm steps.
void sunlightDepth(int i){
  V p={13+22*((i%S+.5f)/S-.5f),5+22*((i/S+.5f)/S-.5f),-7};
  if(freight)p+=V{-26,0,10};
  Ray r(p+sun*(freight?34.f:26.f),-sun);
  float z=r.trace()?r.o.z+r.t*r.d.z-(freight?10.f:0.f):1.f;
  dataOut[(6*N+A)*4+i]=roundf(clamp((z+15)*255.f/16.f,0.f,255.f));
}
void encode(int i,V light,float a){
  for(int j=0;j<3;j++)dataOut[i*4+j]=min(255.f,roundf(180.f*sqrtf(light[j])));
  dataOut[i*4+3]=clamp(a*255.f+.5f,0.f,255.f);
}
void bake(int i){
  const bool volume=i<N;
  const int u=(i-N)%R,v=(i-N)/R;
  V p,normal={0,1,0};
  if(volume)p=V{5,0,-15}+(V{float(i%W),float(i/W%H),float(i/(W*H))}+.5f)*.4f;
  else if(v<R)p=V{5.05f+.1f*u,.035f,-14.95f+.1f*v};
  else{
    int face=(v-R)/48;
    float height=.05f+.1f*((v-R)%48);
    normal=face==0?V{0,0,1}:face==1?V{0,0,-1}:face==2?V{1,0,0}:V{-1,0,0};
    p=face<2?V{5.05f+.1f*u,height,face==0?-12.65f:-1.35f}:V{face==2?6.85f:19.15f,height,-14.95f+.1f*u};
    if(freight)p+=normal*.5f*(face<2?-1.f:1.f);
  }
  if(freight){
    p+=V{-26,0,10};
    if(!volume && v<R)p.y+=.0355f;
  }
  V sum[6]={};
  const int count=volume?288:maxDirections;
  for(int j=0;j<count;j++){
    float y=(j+.5f)*2/count-1,r=sqrtf(1-y*y),angle=j*2.39996323f+.037f;
    V d={cosf(angle)*r,y,sinf(angle)*r};
    if(!volume&&dot(d,normal)<=0)continue;
    V s=sample(p,d,j);
    if(volume){
      for(int k=0;k<3;k++)sum[2*k+(d[k]<0)]+=s*fabsf(d[k]);
    }else sum[0]+=s*dot(d,normal);
  }
  if(volume)for(int j=0;j<6;j++){
    V offset={((j%3)-1)*.13333f,0,(j<3?-.1f:.1f)};
    encode(j*N+i,sum[j]*(4.f/count),!Ray(p+offset,sun).trace(0,true));
  }else encode(i+5*N,sum[0]*(4.f/count),1.f);
}
// Quarter-square-metre volume cells plus a 12.5 cm ground chart.
// Light fixture samples are placed just below the emissive covers.
constexpr int X=136,Y=24,Z=104, volumeCount=X*Y*Z, siteCount=volumeCount+X*Z*16;
struct Fixture { V p, color; };
vector<Fixture> lamps;
void setupLights(){
  const V cool={.53f,.82f,1.f}, warm={1.f,.69f,.36f};
  for(float z:{-16.5f,-10.5f,-4.5f,1.5f}){
    lamps.push_back({{24.78,4.96,z},cool*6.4f});
    lamps.push_back({{25.47,4.88,z},cool*3.1f});
  }
  for(float z:{-3.48f,3.48f})lamps.push_back({{-26,6.04,z},warm*4.f});
  for(float x:{-12.5f,-8.84f,-5.7f,-2.14f,.33f})lamps.push_back({{x,4.68,-13.99},cool*2.35f});
  for(float x:{-32.16f,20.22f})
    for(int j:{1,3,5})lamps.push_back({{x,3.59f,7.21f+3*j},warm*1.72f});
  for(V p:{V{-19.92,6,17},V{19.87,6,2},V{19.91,6,18},V{-19.91,6,-11},V{-3.7,6,22.99},V{4.7,6,-23}}){
    V dir=abs(p.z)>22 ? V{0,0,p.z>0?-1.f:1.f}:V{p.x>0?-1.f:1.f,0,0};
    lamps.push_back({p+dir*.43f,warm*5.4f});
  }
  for(V p:{V{-12,3.5,-3.3},V{-12,3.5,9.3},V{-7,3.5,3}})
    lamps.push_back({p,warm*2.9f});
}
void bakeSite(int i){
  const bool ground=i>=volumeCount;
  const int k=i-volumeCount;
  V p=ground ? V{-35+(k%(X*4)+.5f)*.125f,.045f,-26+(k/(4*X)+.5f)*.125f}
    : V{-35,0,-26}+(V{float(i%X),float(i/X%Y),float(i/(X*Y))}+.5f)*.5f;
  if(ground&&fabsf(p.x+13)<6&&fabsf(p.z-3)<6.5f)p.y+=.036f;
  V energy={};
  const int count=ground?144:82;
  for(int j=0;j<count;j++){
    float y=(j+.5f)/count;
    if(!ground)y=2*y-1;
    float angle=j*2.39996323f,r=sqrtf(1-y*y);
    V dir={cosf(angle)*r,y,sinf(angle)*r};
    energy+=sample(p,dir,j)*(ground?2*y:1.55f);
  }
  energy/=float(count);
  for(auto& lamp:lamps){
    V v=lamp.p-p;
    float dd=dot(v,v);
    if(dd>64||v.y<.01f)continue;
    float dist=sqrtf(dd);
    Ray r(p,v/dist);r.t=dist-.025f;
    if(!r.trace(0,true)){
      float beam=v.y/dist;
      energy+=lamp.color*(beam*beam*(1-dd/64)/(dd+1.25f));
    }
  }
  encode(i,energy,ground?1:!Ray(p,sun).trace(0,true));
}
#include "freight-transfer.h"
int main(int argc,char** argv){
  bool site=argc==4 && !strcmp(argv[3],"--yard");
  bool lights=argc==4 && !strcmp(argv[3],"--worklights");
  freight=argc==4 && !strcmp(argv[3],"--freight");
  if(argc!=3&&!site&&!freight&&!lights)return 1;
  if(lights)dataOut.resize(worklights::count*8);
  if(site){setupLights();dataOut.resize(siteCount*4);}
  FILE* in=fopen(argv[1],"rb");if(!in)return 2;
  float f[12];
  while(fread(f,4,12,in)==12){
    V a={f[0],f[1],f[2]},b={f[3],f[4],f[5]},c={f[6],f[7],f[8]};
    triangles.push_back({a,b-a,c-a,{f[9],f[10],f[11]},unit(cross(b-a,c-a)),(a+b+c)/3.f});
  }
  fclose(in);if(triangles.empty())return 3;
  build(0,triangles.size());
  for(int j=0;j<maxDirections;j++) directions.emplace_back(j);
  atomic<int> cursor=0;
  vector<thread> workers;
  for(unsigned k=0;k<min(10u,max(1u,thread::hardware_concurrency()));k++)workers.emplace_back([&]{
    const int size=lights?worklights::count:site?siteCount:N+A+S*S;
    for(;;){int i=cursor.fetch_add(1);if(i>=size)return;
      if(lights)worklights::bake(i);else if(site)bakeSite(i);else if(i<N+A)bake(i);else sunlightDepth(i-N-A);}
  });
  for(auto& t:workers)t.join();
  FILE* out=fopen(argv[2],"wb");if(!out)return 4;
  fwrite(dataOut.data(),1,dataOut.size(),out);fclose(out);
}
