#include <math.h>
// rasterise triangles in uv (pixels) to triangle id + barycentrics, conservative by .5px
void rast(const float*uv,int nt,int W,int*id,float*b){ for(int t=0;t<nt;t++){ const float*a=uv+6*t; float x0=a[0],y0=a[1],x1=a[2],y1=a[3],x2=a[4],y2=a[5]; float d=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0); if(fabsf(d)<1e-9f) continue;
 int ax=floorf(fminf(x0,fminf(x1,x2))-1),bx=ceilf(fmaxf(x0,fmaxf(x1,x2))+1),ay=floorf(fminf(y0,fminf(y1,y2))-1),by=ceilf(fmaxf(y0,fmaxf(y1,y2))+1); if(ax<0)ax=0; if(ay<0)ay=0; if(bx>W-1)bx=W-1; if(by>W-1)by=W-1;
 float l0=hypotf(x2-x1,y2-y1)/fabsf(d),l1=hypotf(x0-x2,y0-y2)/fabsf(d),l2=hypotf(x1-x0,y1-y0)/fabsf(d);
 for(int y=ay;y<=by;y++) for(int x=ax;x<=bx;x++){ float px=x+.5f,py=y+.5f; float w1=((px-x0)*(y2-y0)-(x2-x0)*(py-y0))/d,w2=((x1-x0)*(py-y0)-(px-x0)*(y1-y0))/d,w0=1-w1-w2; int in=w0>=0&&w1>=0&&w2>=0; if(!in&&!(w0>=-l0*.75f&&w1>=-l1*.75f&&w2>=-l2*.75f)) continue; int k=y*W+x; if(!in&&id[k]>=0) continue; id[k]=t; b[2*k]=w1; b[2*k+1]=w2; } } }
