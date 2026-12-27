from paths import HERE, RIDGE, WORK, native
import numpy as np, ctypes, sys, time
from body import *
from skimage.measure import marching_cubes
import trimesh, pymeshlab
ss=lambda x,a,b: (lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
bump=lambda x,c,w: np.exp(-((x-c)/w)**2)
SDF=np.load(WORK+'sdf.npy')
from scipy.ndimage import map_coordinates, gaussian_filter
def sd(p,F=SDF): return map_coordinates(F,((p-LO)/H).T,order=1,mode='nearest')
def gradsd(p,F=SDF,e=.004):
    g=np.stack([sd(p+e*np.eye(3)[k],F)-sd(p-e*np.eye(3)[k],F) for k in range(3)],1); return g/(np.linalg.norm(g,axis=1,keepdims=True)+1e-9)
def chain(p,pts):
    """arclength fraction info on polyline: returns s (metres along), radial distance, dir, segment"""
    best=np.full(len(p),1e9); s=np.zeros(len(p)); d=np.zeros((len(p),3)); acc=0; seg=np.zeros(len(p),int)
    for i,(a,b) in enumerate(zip(pts[:-1],pts[1:])):
        ab=b-a; L=np.linalg.norm(ab); t=((p-a)@ab)/L**2; tc=np.clip(t,0 if i else -1,1 if i<len(pts)-2 else 2); r=np.linalg.norm(p-a-tc[:,None]*ab,axis=1)
        m=r<best; best[m]=r[m]; s[m]=acc+t[m].clip(-1,2)*L if 0 else acc+tc[m]*L; d[m]=ab/L; seg[m]=i; acc+=L
    return s,best,d,seg
ARM=[J['LeftArm'],J['LeftForeArm'],J['LeftHand']]; LEG=[J['LeftUpLeg'],J['LeftLeg'],J['LeftFoot']]
AL=np.linalg.norm(ARM[1]-ARM[0]); FL=np.linalg.norm(ARM[2]-ARM[1]); UL=np.linalg.norm(LEG[1]-LEG[0]); LL=np.linalg.norm(LEG[2]-LEG[1])
mir=lambda p: np.c_[np.abs(p[:,0]),p[:,1],p[:,2]]
def iso(off,keep,edge):
    F=gaussian_filter(SDF,1.2); v,t,_,_=marching_cubes(F,off); v=LO+H*v; t=t
    m=trimesh.Trimesh(v,t,process=False)
    for n,o in keep: m=m.slice_plane(o,n)
    m.merge_vertices(); c=m.split(only_watertight=False); m=max(c,key=lambda q:len(q.faces))
    return remesh(m.vertices,m.faces,edge)
def remesh(v,t,edge,it=8,adaptive=False):
    ms=pymeshlab.MeshSet(verbose=False); ms.add_mesh(pymeshlab.Mesh(v,t)); ms.meshing_merge_close_vertices()
    ms.meshing_isotropic_explicit_remeshing(iterations=it,targetlen=pymeshlab.PureValue(edge),adaptive=adaptive,checksurfdist=False)
    ms.meshing_remove_unreferenced_vertices(); m=ms.current_mesh(); return m.vertex_matrix().copy(),m.face_matrix().copy()
def edges(t):
    e=np.concatenate([t[:,[0,1]],t[:,[1,2]],t[:,[2,0]]]); o=np.concatenate([t[:,2],t[:,0],t[:,1]]); k=np.sort(e,1); key=k[:,0].astype(np.int64)*(t.max()+1)+k[:,1]
    od=np.argsort(key,kind='stable'); ks=key[od]; same=np.nonzero(ks[1:]==ks[:-1])[0]
    E=np.unique(k,axis=0); B=np.c_[o[od[same]],o[od[same+1]]]
    first=np.r_[True,ks[1:]!=ks[:-1]]; cnt=np.diff(np.r_[np.nonzero(first)[0],len(ks)]); bd=np.unique(k[od][first][cnt==1]); return E,B,bd
lib=native('cloth')
def simulate(v,t,axis,sa,sc,dmin,dmax,mu,pin,x0=None,noise=.003,steps=1500,dt=.004,grav=6,damp=.985,bend=2e-6,stretch=1e-8,warm=500,sdf=SDF,seed=1):
    E,B,bd=edges(t); rng=np.random.default_rng(seed)
    def rest(P,k):
        d=v[P[:,0]]-v[P[:,1]]; L=np.linalg.norm(d,axis=1); a=(axis[P[:,0]]+axis[P[:,1]]); a/=np.linalg.norm(a,axis=1,keepdims=True)+1e-9
        q=(d*a).sum(1); s1=(sa[P[:,0]]+sa[P[:,1]])/2; s2=(sc[P[:,0]]+sc[P[:,1]])/2
        return np.c_[L,np.sqrt((s1*q)**2+s2**2*(L**2-q**2).clip(0))],np.full(len(P),k)
    r1,c1=rest(E,stretch); r2,c2=rest(B,bend); C=np.r_[E,B]; R=np.r_[r1,r2]; A=np.r_[c1,c2]
    if len(v)>0:
        # wider bending: second-ring pairs keep folds broad, like ripstop rather than silk
        import scipy.sparse as sp
        G=sp.coo_matrix((np.ones(len(E)),(E[:,0],E[:,1])),shape=(len(v),)*2).tocsr(); G=G+G.T; G2=(G@G@G).tocoo();
        m=(G2.row<G2.col); P=np.c_[G2.row[m],G2.col[m]]; L=np.linalg.norm(v[P[:,0]]-v[P[:,1]],axis=1); med=np.median(np.linalg.norm(v[E[:,0]]-v[E[:,1]],axis=1)); P=P[L>2.55*med]; P=P[rng.permutation(len(P))[:2*len(v)]]
        r3,c3=rest(P,bend*3); C=np.r_[C,P]; R=np.r_[R,r3]; A=np.r_[A,c3]
    o=rng.permutation(len(C)); C,R,A=C[o],R[o],A[o]
    n=np.zeros_like(v); f=np.cross(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]); [np.add.at(n,t[:,k],f) for k in range(3)]; n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-12
    nz=gaussian_filter(rng.standard_normal(N),6); nz/=nz.std()
    x=((v if x0 is None else x0)+n*(noise*map_coordinates(nz,((v-LO)/H).T,order=1))[:,None]).astype('f4').copy()
    x[pin]=v[pin]
    w=np.where(pin,0,1).astype('f4'); P=lambda a,ty=ctypes.c_float: a.ctypes.data_as(ctypes.POINTER(ty))
    Cc=np.ascontiguousarray(C,dtype='i4'); Rr=np.ascontiguousarray(R,'f4'); Aa=np.ascontiguousarray(A,'f4'); dm=dmin.astype('f4'); dM=dmax.astype('f4'); m_=mu.astype('f4'); S=np.ascontiguousarray(sdf,'f4'); dims=np.array(N,'i4'); lo=LO.astype('f4')
    F=ctypes.c_float; t0=time.time()
    lib.sim(P(x),len(v),P(Cc,ctypes.c_int),P(Rr),P(Aa),len(C),P(w),P(dm),P(dM),P(m_),P(S),P(dims,ctypes.c_int),P(lo),F(H),steps,F(dt),F(grav),F(damp),warm)
    print('  sim',len(v),len(C),round(time.time()-t0,1),'s', 'nan' if np.isnan(x).any() else ''); return x.astype(float)
def taubin(v,t,it=3,l=.5,m=-.52,mask=None):
    import scipy.sparse as sp
    E,_,bd=edges(t); n=len(v); G=sp.coo_matrix((np.ones(2*len(E)),(np.r_[E[:,0],E[:,1]],np.r_[E[:,1],E[:,0]])),shape=(n,n)).tocsr(); G=sp.diags(1/np.maximum(1,np.asarray(G.sum(1)).ravel()))@G
    k=np.ones(n) if mask is None else mask.copy(); k[bd]=0
    for _ in range(it):
        for c in (l,m): v=v+c*k[:,None]*(G@v-v)
    return v
def loop(t,*attrs):
    E,_,_=edges(t); n=t.max()+1; key={}; idx=np.sort(np.stack([t[:,[0,1]],t[:,[1,2]],t[:,[2,0]]],1),2); k=E[:,0].astype(np.int64)*n+E[:,1]; q=idx[...,0].astype(np.int64)*n+idx[...,1]; m=np.searchsorted(k,q)+n
    T=np.concatenate([np.c_[t[:,0],m[:,0],m[:,2]],np.c_[m[:,0],t[:,1],m[:,1]],np.c_[m[:,2],m[:,1],t[:,2]],m]); return T,[np.concatenate([a,(a[E[:,0]]+a[E[:,1]])/2]) for a in attrs]
GR=.9
def tilt(v,a,amp,seed,scale=14):
    rng=np.random.default_rng(seed+50); q=gaussian_filter(rng.standard_normal([n//2 for n in N]),scale/2); q/=q.std(); th=amp*np.tanh(map_coordinates(q,((v-LO)/H/2).T,order=1,mode='nearest'))
    n=gradsd(v); b=np.cross(n,a); return a*np.cos(th)[:,None]+b*np.sin(th)[:,None]
def twostage(setup,v,t,steps,seed):
    """broad folds on a coarse sheet, then secondary creases on the refined one"""
    a,sa,sc,dmin,dmax,mu,pin=setup(v); a=tilt(v,a,.6,seed); x=simulate(v,t,a,sa,sc,dmin,dmax,mu,pin,noise=.005,steps=steps,bend=4e-8,warm=steps//2,grav=GR,seed=seed)
    T,(X,V)=loop(t,x,v); X=taubin(X,T,3); a,sa,sc,dmin,dmax,mu,pin=setup(V); a=tilt(V,a,.6,seed)
    x=simulate(V,T,a,1+(sa-1)*1.12+.012,1+(sc-1)*1.08+.006,dmin,dmax,mu,pin,x0=X,noise=.0006,steps=steps//2,bend=3e-8,warm=steps//5,grav=GR,seed=seed+9)
    return taubin(x,T,2),T,V
BY=.978
HEM=dict(rook=.222,vale=.222,flux=.122,flint=.122,gray=.132)
def pants(kind,edge=.0125,steps=1600,seed=3):
    h0=HEM[kind]; v,t=iso(.012,[((0,-1,0),(0,1.045,0)),((0,1,0),(0,h0,0)),((-1,0,0),(.33,0,0)),((1,0,0),(-.33,0,0))],edge)
    def setup(v):
     q=mir(v); s,r,d,seg=chain(q,LEG); d[:,0]*=np.where(v[:,0]<0,-1,1); y=v[:,1]
     hip=ss(y,.80,.95); a=d*(1-hip[:,None])+hip[:,None]*np.array([0,-1,0]); a/=np.linalg.norm(a,axis=1,keepdims=True)
     knee=J['LeftLeg'][1]
     # Leave the calf panel taut enough for the pocket and outseam.
     # The extra length gathers in a few broad folds just above the boot.
     slack=.116 if h0>.2 else .087
     sa=1.005+.042*bump(y,.83,.069)+.057*bump(y,knee+.086,.040)
     sa+=.023*bump(y,knee-.094,.043)+slack*ss(y,h0+.149,h0+.046)
     sc=.987+.034*bump(y,h0+.085,.050)
     dmin=np.full(len(v),.004); dmax=np.full(len(v),.042)
     boot=ss(y,h0+.10,h0+.04); dmin=np.maximum(dmin,.018*boot)
     dmax=np.minimum(dmax,.021+.05*ss(y,h0+.004,h0+.036))                       # hem gathered on the boot shaft
     dmax=np.minimum(dmax,.007+.04*ss(np.abs(y-BY),.030,.06))         # under the belt
     front=ss(v[:,2],-.02,.03)
     if kind=='rook':
         for yy in (knee+.075,knee-.072): dmax=np.minimum(dmax,.009+.03*ss(np.abs(y-yy),.012,.035)+.012*front)
         dmax=np.minimum(dmax,.013+.03*(1-front)+.03*ss(np.abs(y-knee),.055,.09))
     if kind in ('rook','gray'):                         # holster strap, right thigh
         dmax=np.where(v[:,0]<0,np.minimum(dmax,.009+.03*ss(np.abs(y-.745),.014,.045)),dmax)
     # the seat: centre seam drawn in between the cheeks, cloth caught again under each fold
     rear=ss(-v[:,2],.03,.075); seat=rear*bump(y,.875,.075)*np.exp(-(v[:,0]/.017)**2); dmax=dmax*(1-seat)+.005*seat
     fold=rear*bump(y,.800,.030)*ss(np.abs(v[:,0]),.03,.05)*(1-ss(np.abs(v[:,0]),.125,.16)); dmax=dmax*(1-.75*fold)+.006*.75*fold; sa=sa+.022*rear*bump(y,.765,.035)
     pin=(y>1.035)|(y<h0+.004); mu=.25+.0*y
     return a,sa,sc,dmin,dmax,np.full(len(v),.5),pin
    return twostage(setup,v,t,steps,seed)
def shirt(kind,edge=.0125,steps=1600,seed=3):
    w=J['LeftHand']+(J['LeftHand']-J['LeftForeArm'])*.085; dn=(J['LeftHand']-J['LeftForeArm'])/FL
    hem=.889 if kind=='gray' else .950
    v,t=iso(.0125,[((0,1,0),(0,hem,0)),((0,-1,0),(0,1.586,0)),(-dn,w),(-dn*[-1,1,1],w*[-1,1,1])],edge)
    def setup(v):
     q=mir(v); s,r,d,seg=chain(q,ARM); d[:,0]*=np.where(v[:,0]<0,-1,1); y=v[:,1]; x_=q[:,0]
     arm=ss(x_-.0,.180,.235)*1.0; a=d*arm[:,None]+(1-arm[:,None])*np.array([0,-1,0]); a/=np.linalg.norm(a,axis=1,keepdims=True)
     sa=1+arm*(.03+.12*bump(s,AL-.01,.07)+.15*bump(s,AL+FL*.60,.075)+.038*bump(s,.13,.06))+(1-arm)*(.02+.12*bump(y,1.03,.035))
     if kind=='gray':
         # A lighter, less gathered jacket hangs down under the belt. Excess
         # length belongs at the elbow and zip waist, not across the whole back.
         sa=1+arm*(.008+.10*bump(s,AL+.015,.058)+.055*bump(s,AL+FL*.56,.075))
         sa+=(1-arm)*(-.008+.057*bump(y,1.047,.042)+.020*bump(y,1.24,.081))
     sc=.985+arm*(.0+.02*bump(s,AL+.1,.1))
     dmin=np.full(len(v),.004); dmax=.010+.034*np.ones(len(v))
     # The fitted sleeve head eases into a fuller elbow. Keep surplus
     # cloth below the deltoid instead of lofting a ledge over the joint.
     cap=ss(x_,.134,.197)*ss(s,.223,.090)
     dmax+=cap*(.015-dmax)
     cuff=ss(s,AL+FL*.84,AL+FL*.92)*arm; dmax=np.minimum(dmax,.036-.026*cuff)
     vest=(1-ss(x_,.150,.19))*ss(y,1.06,1.09)*(1-ss(y,1.42,1.46)); dmax=dmax*(1-vest)+.009*vest
     if kind=='gray':
         free=(1-arm)*ss(y,1.138,1.161)*ss(y,1.440,1.38)
         dmax+=.019*free*ss(v[:,2],.04,-.075)
     dmax=np.where(arm<.5,np.minimum(dmax,.007+.03*ss(np.abs(y-BY),.030,.06)),dmax)
     dmax=np.minimum(dmax,.012+.03*np.maximum(1-ss(y,1.44,1.475),ss(x_,.13,.165)))          # lies smooth round the neck, under the collar
     pin=(y>1.576)|(y<hem+.006)|(s>AL+FL*1.06)&(arm>.9)
     return a,sa,sc,dmin,dmax,np.full(len(v),.5),pin
    return twostage(setup,v,t,steps,seed)
ROSTER=['rook','flux','vale','flint','gray']
if __name__=='__main__':
    for n,f in (('pants',pants),('shirt',shirt)):
        for k in sys.argv[1:] or ROSTER:
            x,t,v=f(k,seed=3+ROSTER.index(k)*4); np.savez(f'{WORK}{n}_{k}.npz',x=x,t=t,v=v); print(n,x.shape,t.shape)
