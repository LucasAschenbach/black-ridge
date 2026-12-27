// Linear response to the three tube fixtures on Freight's lighting circuit.
// Pack two 40x20x40 volumes (visibility and diffuse return) into the spare
// part of the existing floor atlas. One tile per height, in x,z order.
// Keep geometry, relative tube output and falloff in sync with worklights.js.
namespace worklights {
constexpr int W=40,H=20,count=W*H*W;
constexpr V cool={1.18f,2.38f,3.04f};
constexpr float power[3]={1,.55f,1};
constexpr V center[3]={{-11.7f,3.614f,-.25f},{-11.7f,3.354f,2.926f},{-11.7f,3.614f,6.25f}};

V tube(int i, float t, bool front) {
  // Start below the guard on the lamp itself.
  float z=i==1 ? 0.f : front ? .074f : -.074f;
  return center[i] + V{2*t-1,-.046f,z};
}
bool clear(V p, V offset) {
  Ray ray(p,offset);
  ray.t=.999f;
  return !ray.trace(0,true);
}
float visibility(V p, int i) {
  if(p.y>center[i].y)return 0;
  int hits=0;
  for(int j=0;j<32;j++)
    hits+=clear(p,tube(i,(j+.5f)/32.f,j%2)-p);
  return hits/32.f;
}
unsigned char pack(float a) { return lroundf(255*clamp(a,0.f,1.f)); }

void bake(int i) {
  int x=i%W,z=i/W%W,y=i/(W*W);
  V p={-19.6f+.33f*(x+.5f),.25f*(y+.5f),-4.2f+.36f*(z+.5f)};
  auto shadow=&dataOut[i*4],bounce=shadow+count*4;
  for(int j=0;j<3;j++)shadow[j]=pack(visibility(p,j));
  // Integrate light reflected *once* from the nearest opaque surface.
  // Keep the average RGB and both vertical irradiance moments. A ceiling
  // facing a bright concrete floor should see more return than that floor.
  V sum=rgb(0);
  float up=0,down=0;
  constexpr int samples=384;
  for(int j=0;j<samples;j++) {
    float h=(j+.5f)*2/samples-1,r=sqrtf(1-h*h),a=j*2.39996323f;
    V d={cosf(a)*r,h,sinf(a)*r};
    Ray ray(p,d);
    ray.t=11;
    if(!ray.trace())continue;
    V n=ray.hit->normal;
    if(dot(n,d)>0)n=-n;
    V q=ray.o+ray.t*d+n*.007f;
    float light=0;
    for(int k=0;k<3;k++){
      V v=tube(k,fmodf(.5f+.75487767f*j+.21f*k,1.f),(j+k)%2)-q;
      float cosine=dot(v,n);
      if(v.y<=0.f||cosine<=0.f)continue;
      float rr=dot(v,v),inv=1.f/sqrtf(max(.0001f,rr));
      float beam=min(1.f,v.y*inv*4.f)*(.36f+.64f*v.y*inv);
      if(clear(q,v))light+=power[k]*cosine*inv*beam/(.72f+rr);
    }
    V returned=lo(ray.hit->color,rgb(.85f))*cool*light;
    sum+=returned;
    float luma=dot(returned,V{.2126f,.7152f,.0722f});
    up+=luma*max(h,0.f);
    down+=luma*max(-h,0.f);
  }
  for(int k=0;k<3;k++)bounce[k]=pack(sqrtf(sum[k]*(2.f/samples)));
  float norm=dot(sum,V{.2126f,.7152f,.0722f})+.0001f;
  shadow[3]=pack(up/norm);
  bounce[3]=pack(down/norm);
}
}
