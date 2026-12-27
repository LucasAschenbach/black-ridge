#include <math.h>
// orthographic z-buffer: tri corners x,y,z (pixels, larger z is nearer). writes id, depth
void rastz(const float*v,int nt,int W,int H,int*id,float*zb){ for(int t=0;t<nt;t++){ const float*a=v+9*t; float x0=a[0],y0=a[1],z0=a[2],x1=a[3],y1=a[4],z1=a[5],x2=a[6],y2=a[7],z2=a[8]; float d=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0); if(fabsf(d)<1e-9f) continue;
 int ax=ceilf(fminf(x0,fminf(x1,x2))-.5f),bx=floorf(fmaxf(x0,fmaxf(x1,x2))-.5f),ay=ceilf(fminf(y0,fminf(y1,y2))-.5f),by=floorf(fmaxf(y0,fmaxf(y1,y2))-.5f); if(ax<0)ax=0;if(ay<0)ay=0;if(bx>W-1)bx=W-1;if(by>H-1)by=H-1;
 for(int y=ay;y<=by;y++)for(int x=ax;x<=bx;x++){ float px=x+.5f,py=y+.5f; float w1=((px-x0)*(y2-y0)-(x2-x0)*(py-y0))/d,w2=((x1-x0)*(py-y0)-(px-x0)*(y1-y0))/d,w0=1-w1-w2; if(w0<0||w1<0||w2<0)continue; float z=w0*z0+w1*z1+w2*z2; int k=y*W+x; if(z>zb[k]){zb[k]=z;id[k]=t;} } } }
