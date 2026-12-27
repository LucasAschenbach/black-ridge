from paths import HERE, RIDGE, WORK, native
import numpy as np
from garment import sd, gradsd, SDF, J, ss, bump, H, LO, N, gaussian_filter, map_coordinates
MATS=['cloth','cordura','webbing','velcro','polymer','rubber','leather','metal','knit','red','brass','mesh','sampled','steel','glass']
MI={m:i for i,m in enumerate(MATS)}
_rng=np.random.default_rng(5)
_nz=[gaussian_filter(_rng.standard_normal((64,64,64)),s,mode='wrap') for s in (1.0,2.2)]; _nz=[q/q.std() for q in _nz]
def noise(p,freq,k=0,off=0.): return map_coordinates(_nz[k],(p*freq+off).T%64,order=1,mode='grid-wrap')
def outward(m,centre):
    """wind a closed strip so that its faces look away from its own axis"""
    f=np.cross(m.v[m.t[:,1]]-m.v[m.t[:,0]],m.v[m.t[:,2]]-m.v[m.t[:,0]])
    if (f*(m.v[m.t].mean(1)-centre[m.t].mean(1))).sum()<0: m.t=m.t[:,::-1]
    return m
class M:
    """mesh in local or world space: v, t, uv in metres, material, tint"""
    def __init__(s,v,t,uv,mat='cordura',tint=0): s.v,s.t,s.uv,s.mat,s.tint=np.asarray(v,float),np.asarray(t,int),np.asarray(uv,float),mat,tint; s.charts=None; s.st=None
    def map(s,f):
        c=s.v.mean(0); e=1e-3; q=f(np.array([c,c+[e,0,0],c+[0,e,0],c+[0,0,e]])); neg=np.linalg.det(q[1:]-q[0])<0
        m=M(f(s.v),s.t[:,::-1] if neg else s.t,s.uv,s.mat,s.tint); m.charts=s.charts; m.st=s.st; return m
    def move(s,u=0,v=0,d=0,rot=0,scale=1):
        c,q=np.cos(rot),np.sin(rot); p=s.v*scale; p=np.c_[p[:,0]*c-p[:,1]*q+u,p[:,0]*q+p[:,1]*c+v,p[:,2]+d]; m=M(p,s.t,s.uv,s.mat,s.tint); m.charts=s.charts; m.st=s.st; return m
    def euler(s,rx=0,ry=0,rz=0):
        c,d=np.cos,np.sin; X=np.array([[1,0,0],[0,c(rx),-d(rx)],[0,d(rx),c(rx)]]);Y=np.array([[c(ry),0,d(ry)],[0,1,0],[-d(ry),0,c(ry)]]);Z=np.array([[c(rz),-d(rz),0],[d(rz),c(rz),0],[0,0,1]])
        m=M(s.v@(Z@Y@X).T,s.t,s.uv,s.mat,s.tint); m.charts=s.charts; m.st=s.st; return m
def grid(nu,nv):
    i=np.arange(nu-1)[:,None]*nv+np.arange(nv-1)[None]; a,b,c,d=i,i+nv,i+nv+1,i+1
    return np.stack([np.stack([a,b,c],-1),np.stack([a,c,d],-1)],2).reshape(-1,3)
def _axis(w,D,re,step,nw,ne):
    re=min(re,D*.98,w*.45); wall=np.linspace(0,D-re,nw+1)[:-1] if D-re>1e-6 else np.zeros(0)
    a=np.linspace(0,np.pi/2,ne+1); xa=-w/2+re*(1-np.cos(a)); ha=D-re+re*np.sin(a); n=max(1,int(np.ceil((w-2*re)/step))); xi=np.linspace(-w/2+re,w/2-re,n+1)[1:-1]
    x=np.r_[np.full(len(wall),-w/2),xa,xi]; h=np.r_[wall,ha,np.full(len(xi),D)]; x=np.r_[x,-xa[::-1],np.full(len(wall),w/2)]; h=np.r_[h,ha[::-1],wall[::-1]]
    s=np.r_[0,np.cumsum(np.hypot(np.diff(x),np.diff(h)))]; return x,h,s-s[-1]/2
def slab(w,h,D,rc=.008,re=.004,pil=0,mat='cordura',tint=0,q=0,step=None,wp=None,rough=0.,seed=0,hf=None,ne=None):
    """rounded pad lying on d=0. q=1 dense, q=0 game mesh"""
    step=step or (.004 if q else .03); ne=ne or (5 if q else (2 if D>.008 else 1)); nw=(max(2,int(D/.004)) if q else 1); rc=max(rc,re*1.02)
    xu,hu,su=_axis(w,D,re,step,nw,ne); xv,hv,sv=_axis(h,D,re,step,nw,ne)
    X,Y=np.meshgrid(xu,xv,indexing='ij'); Hh=np.minimum(hu[:,None],hv[None]);
    cx,cy=np.abs(X)-(w/2-rc),np.abs(Y)-(h/2-rc); m=(cx>0)&(cy>0); qx,qy=np.where(m,cx/rc,0),np.where(m,cy/rc,0); L=np.hypot(qx,qy)+1e-12; f=np.maximum(qx,qy)/L
    X=np.where(m,np.sign(X)*(w/2-rc+cx*f),X); Y=np.where(m,np.sign(Y)*(h/2-rc+cy*f),Y)
    e=(Hh/D)**2; Hh=Hh+e*pil*(1-(2*X/w)**2).clip(0)*(1-(2*Y/h)**2).clip(0)
    if rough: Hh=Hh+e*rough*noise(np.c_[X.ravel(),Y.ravel(),np.full(X.size,seed*.37)],320,1).reshape(X.shape)
    if hf is not None: Hh=Hh+e*hf(X,Y)
    st=np.minimum(w/2-np.abs(X),h/2-np.abs(Y)).ravel()-re*.6
    if wp is not None: X=X*wp(Y)
    U,V=np.meshgrid(su,sv,indexing='ij'); v=np.c_[X.ravel(),Y.ravel(),Hh.ravel()]; t=grid(len(xu),len(xv))
    ar=np.linalg.norm(np.cross(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]),axis=1); t=t[ar>1e-10]
    m=M(v,t,np.c_[U.ravel(),V.ravel()],mat,tint); m.st=st if mat in('cordura','webbing','velcro','cloth') and min(w,h)>.022 else None; return m
def rbox(w,h,d,r=.004,mat='polymer',tint=0,q=0,n=None,ne=None,faces='xyzXYZ'):
    """closed bevelled box centred at the origin"""
    ne=ne or (4 if q else 1); r=min(r,w*.49,h*.49,d*.49); half=np.array([w,h,d])/2; V=[];T=[];UV=[];o=0;C=[]
    def ax(L):
        a=np.linspace(-np.pi/4,0,ne+1); e=np.tan(a); k=max(1,int((L-2*r)/(.004 if q else 1))); return np.r_[-L/2+r+r*e, np.linspace(-L/2+r,L/2-r,k+1)[1:-1], (L/2-r-r*e)[::-1]]
    ox=0
    for f in faces:
        k='xyz'.index(f.lower()); sgn=1 if f.isupper() else -1; i,j=(k+1)%3,(k+2)%3; A,B=ax(2*half[i]),ax(2*half[j]); P=np.zeros((len(A)*len(B),3)); P[:,i]=np.repeat(A,len(B)); P[:,j]=np.tile(B,len(A)); P[:,k]=sgn*half[k]
        c=np.clip(P,-(half-r),half-r); e=P-c; P=c+r*e/(np.linalg.norm(e,axis=1,keepdims=True)+1e-12); t=grid(len(A),len(B)); t=t if sgn>0 else t[:,::-1]
        V.append(P);T.append(t+o);o+=len(P); UV.append(np.c_[np.repeat(A,len(B))+ox+half[i],np.tile(B,len(A))]); C.append(np.full(len(t),len(C))); ox+=2*half[i]+.004
    m=M(np.concatenate(V),np.concatenate(T),np.concatenate(UV),mat,tint); m.charts=np.concatenate(C); return m
def spline(P,n):
    from scipy.interpolate import CubicSpline
    P=np.asarray(P,float); s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1)**.5)]; return CubicSpline(s,P)(np.linspace(0,s[-1],n))
def tube(path,r,mat='polymer',tint=0,q=0,sides=None,n=None,closed=False,flat=1.,smooth=True):
    P=np.asarray(path,float); L=np.linalg.norm(np.diff(P,axis=0),axis=1).sum(); n=n or (max(6,int(L/.004)) if q else max(3,int(L/.028))); P=spline(P,n) if smooth and len(P)>2 else np.linspace(P[0],P[-1],n)
    k=sides or (10 if q else 5); T=np.gradient(P,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True); a=np.zeros_like(T); u=np.cross(T[0],[.31,.2,.93]); u/=np.linalg.norm(u)
    for i in range(n): u=u-T[i]*(u@T[i]); u/=np.linalg.norm(u); a[i]=u
    b=np.cross(T,a); th=np.linspace(0,2*np.pi,k+1); r=np.broadcast_to(r,(n,)) if np.ndim(r)==0 else np.interp(np.linspace(0,1,n),np.linspace(0,1,len(r)),r)
    v=P[:,None]+r[:,None,None]*(a[:,None]*np.cos(th)[None,:,None]+flat*b[:,None]*np.sin(th)[None,:,None]); s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]
    return outward(M(v.reshape(-1,3),grid(n,k+1),np.c_[np.repeat(s,k+1),np.tile(th*r.mean(),n)],mat,tint),np.repeat(P,k+1,0))
def lathe(prof,mat='polymer',tint=0,q=0,sides=None):
    """profile [(radius,height)] about local v axis"""
    pr=np.asarray(prof,float); k=sides or (24 if q else 9); th=np.linspace(0,2*np.pi,k+1); v=np.stack([pr[:,0,None]*np.cos(th),np.broadcast_to(pr[:,1,None],(len(pr),k+1)),pr[:,0,None]*np.sin(th)],-1).reshape(-1,3)
    s=np.r_[0,np.cumsum(np.hypot(*np.diff(pr,axis=0).T))]; t=grid(len(pr),k+1); ar=np.linalg.norm(np.cross(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]),axis=1); t=t[ar>1e-11]
    c=np.zeros_like(v); c[:,1]=pr[:,1].mean(); return outward(M(v,t,np.c_[np.repeat(s,k+1),np.tile(th*pr[:,0].max(),len(pr))],mat,tint),c)
# ---- carrying surfaces -------------------------------------------------------
class Oval:
    """superellipse cross sections by height. u is arc length from the front or back centre, towards the operator's left"""
    def __init__(s,y,a,bf,bb,cz,n):
        s.y=np.linspace(y[0],y[-1],60); th=np.linspace(-np.pi/2,1.5*np.pi,721); s.P=[]; s.S=[]
        for yy in s.y:
            A,F,B,c=[np.interp(yy,y,k) for k in (a,bf,bb,cz)]; x=A*np.sign(np.sin(th))*np.abs(np.sin(th))**(2/n)*1.; z=np.cos(th); z=c+np.where(z>0,F,B)*np.sign(z)*np.abs(z)**(2/n)
            # start at left... parameterise from the front centre
            ph=np.linspace(0,2*np.pi,1441); x=A*np.sign(np.sin(ph))*np.abs(np.sin(ph))**(2/n); cc=np.cos(ph); z=c+np.where(cc>0,F,B)*np.sign(cc)*np.abs(cc)**(2/n)
            L=np.r_[0,np.cumsum(np.hypot(np.diff(x),np.diff(z)))]; u=np.linspace(0,L[-1],721); s.P.append(np.c_[np.interp(u,L,x),np.interp(u,L,z)]); s.S.append(L[-1])
        s.P=np.array(s.P); s.S=np.array(s.S)
    def at(s,u,y):
        k=np.interp(y,s.y,np.arange(len(s.y))); L=np.interp(y,s.y,s.S); j=((u/L)%1)*720; f=lambda c: map_coordinates(s.P[...,c],np.array([k,j]),order=1); return np.c_[f(0),y,f(1)]
    def per(s,y): return np.interp(y,s.y,s.S)
    def mount(s, u, y, back=False):
        """Rigid mount tangent to the carrier. Preserve lengths even over a fold."""
        u = np.array([u + (s.per(y)/2 if back else 0)])
        h = np.array([y])
        origin = s.at(u, h)[0]
        along = (s.at(u+.012, h) - s.at(u-.012, h))[0]
        along /= np.linalg.norm(along)
        up = np.array([0., 1., 0.])
        basis = np.stack([along, up, np.cross(along, up)])
        return lambda p: origin + p @ basis

    def wrap(s,u0,y0,back=False,hoop=False):
        def f(p):
            p=np.asarray(p,float)
            if hoop: p=p.copy(); p[:,0]=(u0+p[:,0])*s.per(y0+p[:,1])/s.per(y0)-u0
            u=(u0+p[:,0]) if not back else s.per(y0+p[:,1])/2-(u0+p[:,0]); y=y0+p[:,1]
            if back: u=s.per(y)/2+(u0+p[:,0])
            e=.004; q=s.at(u,y); du=s.at(u+e,y)-s.at(u-e,y); yy=np.clip(y,s.y[0]+e,s.y[-1]-e); dv=s.at(u,yy+e)-s.at(u,yy-e); n=np.cross(du,dv); n/=np.linalg.norm(n,axis=1,keepdims=True); return q+n*p[:,2:3]
        return f
VEST=Oval([.98,1.06,1.15,1.25,1.33,1.40,1.48],[.176,.182,.189,.197,.194,.178,.150],[.128,.136,.146,.153,.152,.141,.118],[.126,.131,.139,.148,.153,.150,.136],[.000,.002,.004,.002,-.002,-.010,-.022],2.35)
BELT=Oval([.86,.92,.965,1.01,1.05],[.190,.188,.184,.178,.174],[.128,.130,.128,.126,.124],[.146,.144,.139,.132,.128],[-.014,-.013,-.012,-.008,-.004],2.25)
class Envelope(Oval):
    """the same addressing as Oval, but stretched over real clothing: a taut wrap of every cross section"""
    def __init__(s,P,y0,y1,gap=.002,slab=.009,smooth=(1.6,7)):
        from scipy.spatial import ConvexHull
        s.y=np.linspace(y0,y1,60); ph=np.linspace(0,2*np.pi,721); R=np.zeros((60,721)); C=np.zeros(60)
        for i,yy in enumerate(s.y):
            q=P[np.abs(P[:,1]-yy)<slab][:,[0,2]]; q=np.r_[q,q*[-1,1]]; C[i]=(q[:,1].max()+q[:,1].min())/2
        C=gaussian_filter1d(C,3,mode='nearest')
        for i,yy in enumerate(s.y):
            q=P[np.abs(P[:,1]-yy)<slab][:,[0,2]]; q=np.r_[q,q*[-1,1]]-[0,C[i]]; h=ConvexHull(q); a,b=q[h.simplices[:,0]],q[h.simplices[:,1]]; d=np.c_[np.sin(ph),np.cos(ph)]
            # ray against every hull edge
            e=b-a; den=d[:,None,0]*e[None,:,1]-d[:,None,1]*e[None,:,0]; den=np.where(np.abs(den)<1e-12,1e-12,den); t=(a[None,:,0]*e[None,:,1]-a[None,:,1]*e[None,:,0])/den; u=(a[None,:,0]*d[:,None,1]-a[None,:,1]*d[:,None,0])/den; ok=(t>0)&(u>-1e-6)&(u<1+1e-6); R[i]=np.where(ok,t,0).max(1)
        R=np.maximum(gaussian_filter(R,smooth,mode=('nearest','wrap')),gaussian_filter(np.maximum.reduce([R,np.roll(R,1,0),np.roll(R,-1,0)]),(1,3),mode=('nearest','wrap'))-.0025)+gap; R[:,-1]=R[:,0]
        s.P=[];s.S=[]
        for i in range(60):
            x,z=R[i]*np.sin(ph),C[i]+R[i]*np.cos(ph); L=np.r_[0,np.cumsum(np.hypot(np.diff(x),np.diff(z)))]; u=np.linspace(0,L[-1],721); s.P.append(np.c_[np.interp(u,L,x),np.interp(u,L,z)]); s.S.append(L[-1])
        s.P=np.array(s.P); s.S=np.array(s.S)
from scipy.ndimage import gaussian_filter1d
class Limb:
    """surface at a fixed distance outside the body, wrapped around a limb axis. v runs along the bone, u is arc length from angle th0"""
    def __init__(s,a,b,off,front=(0,0,1),ext=(.25,.25),rmax=.17):
        a,b=np.asarray(a,float),np.asarray(b,float); s.a=a; s.L=np.linalg.norm(b-a); s.w=(b-a)/s.L; f=np.asarray(front,float); s.e1=f-s.w*(f@s.w); s.e1/=np.linalg.norm(s.e1); s.e2=np.cross(s.w,s.e1)
        s.v=np.linspace(-ext[0]*s.L,(1+ext[1])*s.L,44); s.th=np.linspace(-np.pi,np.pi,97); R=np.full((44,97),.015)
        D=np.cos(s.th)[:,None]*s.e1+np.sin(s.th)[:,None]*s.e2; C=a+s.v[:,None]*s.w; r=np.linspace(.012,.17,120)
        P=C[:,None,None]+r[None,None,:,None]*D[None,:,None]; d=sd(P.reshape(-1,3)).reshape(44,97,120)>off; s.R=np.minimum(np.where(d.any(2),r[d.argmax(2)],r[-1]),rmax); s.R=gaussian_filter(s.R,(1.2,1.5),mode=('nearest','wrap'))
    def at(s,th,v,d=0):
        i=np.interp(v,s.v,np.arange(44)); j=((th+np.pi)%(2*np.pi))/(2*np.pi)*96; R=map_coordinates(s.R,np.array([i,j]),order=1)+d; return s.a+v[:,None]*s.w+R[:,None]*(np.cos(th)[:,None]*s.e1+np.sin(th)[:,None]*s.e2)
    def wrap(s,th0,v0,flip=1):
        r0=map_coordinates(s.R,np.array([[np.interp(v0,s.v,np.arange(44))],[((th0+np.pi)%(2*np.pi))/(2*np.pi)*96]]),order=1)[0]
        def f(p):
            th=th0+p[:,0]/r0; v=v0-p[:,1]; e=.02; q=s.at(th,v); du=s.at(th+e,v)-s.at(th-e,v); dv=s.at(th,v-.003)-s.at(th,v+.003); n=np.cross(du,dv); n/=np.linalg.norm(n,axis=1,keepdims=True); out=(q-(s.a+v[:,None]*s.w)); n*=np.sign((n*out).sum(1))[:,None]; return q+n*p[:,2:3]
        return f
    def ring(s,v0,width,D,q=0,mat='webbing',tint=0,off=0.,th0=np.pi,slope=0.,samples=21,arc=2*np.pi,cant=0.,underlap=.004):
        n=97 if q else samples; k=np.array([-width/2,-width/2,-width/2+.0015,width/2-.0015,width/2,width/2]) if q else np.array([-width/2,-width/2,width/2,width/2]); h=np.array([-underlap,D-.0015,D,D,D-.0015,-underlap]) if q else np.array([-underlap,D,D,-underlap])
        th=np.linspace(0,arc,n)+th0
        T,Kk=np.repeat(th,len(k)),np.tile(k,n)
        depth=np.tile(h,n)+off
        if arc<2*np.pi:
            # Turn both ends of a partial band under its stitched edge.
            depth-=.010*ss(np.minimum(T-th0,th0+arc-T),.19,.01)
        p=s.at(T,v0+Kk+slope*np.cos(T)-cant*np.sin(T),depth)
        rr=s.R[np.searchsorted(s.v,v0)].mean()
        return outward(M(p,grid(n,len(k)),np.c_[(T-th0)*rr,np.tile(np.r_[0,np.cumsum(np.hypot(np.diff(k),np.diff(h)))],n)],mat,tint),s.a+np.repeat((v0+0*th),len(k))[:,None]*s.w)
def frame(o,x,y,z):
    A=np.stack([np.asarray(k,float)/np.linalg.norm(k) for k in (x,y,z)],1); return lambda p: p@A.T+np.asarray(o)
def mirror(m): r=M(m.v*[-1,1,1],m.t[:,::-1],m.uv,m.mat,m.tint); r.charts=m.charts; r.st=m.st; return r
