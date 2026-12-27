// gcc -O3 -march=native -ffast-math -shared -fPIC cloth.c -o cloth.so -lm
#include <math.h>
#include <stdlib.h>
#include <string.h>
typedef float f;
static const f*S; static int NX,NY,NZ; static f HH,L0[3];
static inline f samp(const f*p,f*g){
  f x=(p[0]-L0[0])/HH,y=(p[1]-L0[1])/HH,z=(p[2]-L0[2])/HH;
  if(x<1||y<1||z<1||x>NX-3||y>NY-3||z>NZ-3){g[0]=g[1]=g[2]=0;return 1;}
  int i=x,j=y,k=z; x-=i;y-=j;z-=k; const f*c=S+((size_t)i*NY+j)*NZ+k; size_t X=(size_t)NY*NZ,Y=NZ;
  f a=c[0],b=c[1],d=c[Y],e=c[Y+1],q=c[X],r=c[X+1],s=c[X+Y],t=c[X+Y+1];
  f a0=a+(b-a)*z,a1=d+(e-d)*z,a2=q+(r-q)*z,a3=s+(t-s)*z, b0=a0+(a1-a0)*y,b1=a2+(a3-a2)*y;
  g[0]=(b1-b0)/HH; g[1]=((a1-a0)*(1-x)+(a3-a2)*x)/HH; g[2]=(((b-a)*(1-y)+(e-d)*y)*(1-x)+((r-q)*(1-y)+(t-s)*y)*x)/HH; return b0+(b1-b0)*x; }
// c: pairs, r: rest, al: compliance
void sim(f*x,int n,const int*c,const f*r,const f*al,int m,const f*w,const f*dmin,const f*dmax,const f*mu,const f*sdf,const int*dim,const f*lo,f h,int steps,f dt,f grav,f damp,int warm){
  S=sdf;NX=dim[0];NY=dim[1];NZ=dim[2];HH=h;memcpy(L0,lo,12);
  f*v=calloc(3*n,4),*o=malloc(12*n);
  for(int s=0;s<steps;s++){
    f grow=s<warm?(f)(s+1)/warm:1; memcpy(o,x,12*n);
    for(int i=0;i<n;i++) if(w[i]>0){ v[3*i+1]-=grav*dt; for(int k=0;k<3;k++) x[3*i+k]+=v[3*i+k]*dt; }
    f idt=1/(dt*dt);
    for(int q=0;q<m;q++){ int e=(s&1)?m-1-q:q,i=c[2*e],j=c[2*e+1]; f a=x[3*i]-x[3*j],b=x[3*i+1]-x[3*j+1],d=x[3*i+2]-x[3*j+2];
      f l=sqrtf(a*a+b*b+d*d)+1e-9f, W=w[i]+w[j]; if(W<=0) continue;
      f rest=r[2*e]+(r[2*e+1]-r[2*e])*grow; f k=(l-rest)/(W+al[e]*idt)/l;
      f p=k*w[i],t=k*w[j]; x[3*i]-=p*a;x[3*i+1]-=p*b;x[3*i+2]-=p*d; x[3*j]+=t*a;x[3*j+1]+=t*b;x[3*j+2]+=t*d; }
    for(int i=0;i<n;i++) if(w[i]>0){ f g[3],d=samp(x+3*i,g); f l=sqrtf(g[0]*g[0]+g[1]*g[1]+g[2]*g[2])+1e-6f; f push=0;
      if(d<dmin[i]) push=dmin[i]-d; else if(d>dmax[i]) push=(dmax[i]-d)*.3f;
      if(push!=0||d<dmin[i]+.004f){ for(int k=0;k<3;k++) x[3*i+k]+=push*g[k]/l;
        f dx[3]; f dn=0; for(int k=0;k<3;k++){dx[k]=x[3*i+k]-o[3*i+k]; dn+=dx[k]*g[k]/l;}
        for(int k=0;k<3;k++) x[3*i+k]-=mu[i]*(dx[k]-dn*g[k]/l); } }
    for(int i=0;i<3*n;i++){ v[i]=(x[i]-o[i])/dt*damp; f mx=2.f; if(v[i]>mx)v[i]=mx; if(v[i]<-mx)v[i]=-mx; }
  } free(v);free(o); }
