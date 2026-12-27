"""The visible part of the face: wider eyes, clean skin, brows, lash line and irises for each operator.
Everything is painted in millimetres on the face with the lids half closed, so an open eye and a blink share one map."""
from paths import HERE, RIDGE, WORK, native
import numpy as np, cv2, trimesh, ctypes
from scipy.interpolate import RBFInterpolator
from head import load, comps
lib=native('rast')
X0,Y0=-.0055,1.745; WU,HV=.172,.086                  # centre and size of the painted rectangle, metres
def ss(x,a,b): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
lin=lambda c: ((np.asarray(c)/255.+.055)/1.055)**2.4 if np.ndim(c)==0 or 1 else c
S=lambda *c: np.where((x:=np.array(c)/255.)<=.04045,x/12.92,((x+.055)/1.055)**2.4)
enc=lambda l: np.where(l<=.0031308,l*12.92,1.055*np.clip(l,0,1)**(1/2.4)-.055)
LOOK=dict(
 rook =dict(skin=(186,134,107),brow=(30,22,18),iris=(56,63,64),ring=(21,23,24),open=.82,line=[(-26,-11.2,1.6),(-16,-15.7,4.8),(-1,-15.2,6.6),(12,-12.6,6.8),(21,-8.3,4.7)],seed=1),
 flux =dict(skin=(178,126,99),brow=(27,20,16),iris=(53,42,38),ring=(19,15,15),open=.76,line=[(-28,-11.2,3.2),(-16,-15.0,6.0),(-1,-16.2,6.8),(12,-15.0,6.6),(20,-12.0,4.8)],seed=2),
 vale =dict(skin=(184,133,106),brow=(32,24,19),iris=(59,67,71),ring=(22,25,26),open=.895,line=[(-29,-9.0,1.4),(-21,-16.0,4.0),(-7,-17.8,5.2),(7,-16.6,5.4),(19,-11.6,4.2)],seed=3),
 flint=dict(skin=(166,116,90),brow=(23,17,14),iris=(54,40,29),ring=(18,14,13),open=.74,line=[(-25,-10.2,2.0),(-15,-15.8,5.2),(-1,-15.2,6.6),(12,-12.0,6.8),(22,-7.7,5.2)],seed=4))
# Small anatomical changes are conspicuous through the aperture. Dimensions
# are mm in the unposed face. The globe centres stay fixed for gaze and blink.
# Inner corner, outer corner, canthal tilt, lower lid depth, brow projection,
# nasal root half-width and bridge projection relative to the source head.
RELIEF={
    'rook':  (-13.9,14.4, .45,4.0,2.7, 9.0,  .50),
    'flux':  (-13.2,13.8, .91,4.3,1.9, 8.3, -.55),
    'vale':  (-13.7,14.2, .30,4.4,2.2, 7.3,  .88),
    'flint': (-13.5,13.6,-.04,3.8,3.1,10.6,  .29),
}
def raster(uv,tri,W,H):
    """triangle and barycentrics for every texel"""
    s=max(W,H); a=(uv[tri]*[W,H]).astype('f4').reshape(-1,6).copy(); i=np.full(s*s,-1,'i4'); b=np.zeros((s*s,2),'f4'); P=lambda x,t:x.ctypes.data_as(ctypes.POINTER(t)); lib.rast(P(a,ctypes.c_float),len(a),s,P(i,ctypes.c_int),P(b,ctypes.c_float)); i=i.reshape(s,s)[:H,:W]; b=b.reshape(s,s,2)[:H,:W]; return i,np.dstack([1-b.sum(2),b])
class Face:
    def __init__(s):
        g,P=load('swat-remastered'); s.g=g; p=s.p=next(q for q in P if q['name']=='HeadGear.001'); s.lash=next(q for q in P if q['name']=='Eyelashes.001'); c=comps(p); s.vc=c[p['tri'][:,0]]; s.v=p['pos']
        rig={m['name']:m['primitives'][0]['targets'] for m in g.j['meshes'] if 'targets' in m['primitives'][0]}; from pack import full; from body import K; s.k=K/1e6
        s.D=[full(g,t['POSITION'])*s.k for t in rig['HeadGear.001']]; s.DL=full(g,rig['Eyelashes.001'][0]['POSITION'])*s.k
        f=np.load(HERE/'reference'/'eyes.npz'); s.eyes=[]
        for comp,sg in((63,-1),(108,1)):
            q=s.v[np.unique(p['tri'][s.vc==comp])]; A=np.c_[2*q,np.ones(len(q))]; sol=np.linalg.lstsq(A,(q**2).sum(1),rcond=None)[0]; ce=sol[:3]; R=np.sqrt(sol[3]+ce@ce)
            m=(f['eye']&((f['x'][None]-X0)*sg>0)).astype('u1'); k=max(cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)[0],key=len)[:,0]; k=np.c_[f['x'][k[:,0]],f['y'][k[:,1]]]
            ic=np.array([X0+sg*.0350,1.7407]); s.eyes.append(dict(comp=comp,sg=sg,ce=ce,R=R,con=k,ic=ic)); print('eye',comp,ce.round(4),R.round(4))
    def shape(s,sc):
        """lid outlines in mm from the iris: o towards the ear, h up"""
        left,right,tilt,depth,*_=s.relief
        t=np.linspace(0,1,41)
        o=left+(right-left)*t
        # The outer corner is higher than the inner tear duct. Both
        # sit below the pupil. The upper lid crests just inside centre.
        line=-3.66+(tilt+1.35)*t
        up=line+(6.03*sc+1.73)*np.sin(np.pi*t**.90)**.99
        lo=line-(depth-1.24)*np.sin(np.pi*t**1.13)**.92
        return t,o,up,lo
    def follow(s,rest,blink):
        """The superior lid tracks more of the globe than the inferior
        one. Use the same falloff for the lash strip and its roots. The
        canthi and the skin above the crease stay still during a saccade."""
        delta=np.zeros_like(rest)
        for e in s.eyes:
            x,y,z=rest.T
            u=np.abs(x-e['ic'][0])
            h=np.abs(y-e['ic'][1])
            moving=ss(np.abs(blink[:,1]),.0001,.0017)
            w=moving*(1-ss(u,.0055,.015))*(1-ss(h,.0056,.0125))
            # The signed blink displacement identifies which lid owns
            # each vertex even at the tear ducts. One unit of GazeUp
            # moves the pupil about 2 mm. Slide over the globe in depth.
            dy=w*np.where(blink[:,1]<0,.00124,.00032)
            slope=(e['ce'][1]-y)/np.maximum(.011,z-e['ce'][2])
            delta[:,1]+=dy
            delta[:,2]+=dy*np.clip(slope,-.55,.55)
        return delta
    def warp(s,sc):
        A=[];B=[]
        for e in s.eyes:
            o=(e['con'][:,0]-e['ic'][0])*e['sg']; h=e['con'][:,1]-e['ic'][1]; i0,i1=o.argmin(),o.argmax(); t,O,U,L=s.shape(sc); mid=np.interp(o,[o[i0],o[i1]],[h[i0],h[i1]])
            for T_,sel in((U,h>=mid),(L,h<=mid)):
                q=np.argsort(o[sel]); oo,hh=o[sel][q],h[sel][q]
                for u in np.linspace(0,1,15):
                    x=oo[0]+(oo[-1]-oo[0])*u; A.append([e['ic'][0]+e['sg']*x,e['ic'][1]+np.interp(x,oo,hh)]); B.append([e['ic'][0]+e['sg']*np.interp(u,t,O)*1e-3,e['ic'][1]+np.interp(u,t,T_)*1e-3])
            for r,n in((.021,20),(.030,20),(.045,14)):
                for an in np.linspace(0,2*np.pi,n,endpoint=False):
                    q=e['ic']+r*np.array([np.cos(an)*1.05,np.sin(an)*.86]);
                    if (q[0]-X0)*e['sg']>.004: A.append(q); B.append(q)
        A,B=np.array(A),np.array(B); A2=np.r_[A,[[X0,y] for y in np.arange(1.69,1.80,.012)]]; B2=np.r_[B,[[X0,y] for y in np.arange(1.69,1.80,.012)]]; f=RBFInterpolator(A2*1e3,(B2-A2)*1e3,kernel='thin_plate_spline',smoothing=.02)
        def W(p):
            p=np.asarray(p,float); d=f(p[:,:2]*1e3)*1e-3; rr=np.min([np.linalg.norm((p[:,:2]-e['ic'])/[1,.9],axis=1) for e in s.eyes],0); d*=(1-ss(rr,.020,.032))[:,None]; q=p.copy(); q[:,:2]+=d
            _,_,_,_,projection,root,bridge=s.relief
            x,y=(p[:,0]-X0)*1e3,(p[:,1]-1.741)*1e3
            front=ss(p[:,2],.055,.070)
            base=np.exp(-(x/root)**2-((y+1.)/14)**2)
            q[:,0]+=front*.001*(root-8.8)*x/root*base
            q[:,2]+=front*.001*((bridge+2.5)*base+1.25*np.exp(-(x/13)**2-((y-10)/8)**2))
            # Sharpen the bridge near the inner canthi, fade to the
            # original nose behind the stitched edge of the mask.
            bridge_tip=np.exp(-(x/5.5)**2-((y+5)/10.5)**2)
            flanks=np.exp(-((np.abs(x)-11.)/3.7)**2-(y/10.)**2)
            q[:,2]+=front*.001*(1.60*bridge_tip-1.24*flanks)
            for e in s.eyes:
                o,h=(p[:,0]-e['ic'][0])*e['sg']*1e3,(p[:,1]-e['ic'][1])*1e3
                # Lean the orbital ridge into the glabella, deepen the socket
                # and bring the orbital fat pad gently out under the lower lid.
                ridge=np.exp(-((o+2)/17)**2-((h-12-.17*o)/5.8)**2)
                socket=np.exp(-((o+3)/12)**2-((h-6)/3.1)**2)
                pad=np.exp(-((o-.5)/14)**2-((h+8.8)/3.8)**2)
                q[:,2]+=.001*(projection*ridge-.82*socket+.54*pad)*front*((p[:,0]-X0)*e['sg']>-.004)
            for e in s.eyes:
                n=(p[:,0]-X0)*e['sg']>0; r=np.linalg.norm(p-e['ce'],axis=1)-e['R']; w=(1-ss(r,.0025,.0075))*(p[:,2]>e['ce'][2]+.002)*n; dx=q-e['ce']; z=e['ce'][2]+np.sqrt(np.maximum((e['R']+np.maximum(r,.0004))**2-(dx[:,:2]**2).sum(1),1e-8)); q[:,2]=q[:,2]*(1-w)+z*w
            return q
        return W
def uvof(q): x=q[:,0]-X0; a=.078*np.arcsin(np.clip(x/.084,-1,1)); return np.c_[a/WU+.5,.5-(q[:,1]-Y0)/HV]
def frames(P,uv,N,tri):
    """tangent frame per corner triangle, the way the renderer derives it"""
    q0,q1=P[tri[:,1]]-P[tri[:,0]],P[tri[:,2]]-P[tri[:,0]]; s0,s1=uv[tri[:,1]]-uv[tri[:,0]],uv[tri[:,2]]-uv[tri[:,0]]; return q0,q1,s0,s1
def tb(q0,q1,s0,s1,Nn):
    a=np.cross(q1,Nn); b=np.cross(Nn,q0); T=a*s0[:,:1]+b*s1[:,:1]; B=a*s0[:,1:]+b*s1[:,1:]; d=np.maximum((T**2).sum(1),(B**2).sum(1)); k=np.where(d>0,1/np.sqrt(d+1e-300),0)[:,None]; return T*k,B*k
_F=[None]
def build(kind,W_=2048,rays=96):
    F=_F[0]=_F[0] or Face(); F.relief=RELIEF[kind]; L=LOOK[kind]; H_=W_//2; p=F.p; rng=np.random.default_rng(L['seed']); W=F.warp(L['open']); out={}
    keep=np.isin(F.vc,[47]); v=F.v; tri=p['tri'][keep]; C=v[tri]; ok=((np.abs(C[...,0]-X0)<.080)&(np.abs(C[...,1]-Y0)<.041)).any(1); tri=tri[ok]
    rest=v.copy(); vs=np.unique(p['tri'][np.isin(F.vc,[47])]); rest[vs]=W(v[vs]); D=[np.zeros_like(v) for _ in F.D]; D[0][vs]=W(v[vs]+F.D[0][vs])-rest[vs]
    for e in F.eyes:
        q=np.unique(p['tri'][F.vc==e['comp']]);
        for j in(1,2): D[j][q]=F.D[j][q]
    D[2][vs]=F.follow(rest[vs],D[0][vs])
    # normals of the reshaped lids
    f=np.cross(rest[tri[:,1]]-rest[tri[:,0]],rest[tri[:,2]]-rest[tri[:,0]]); _,wd=np.unique(np.round(v,6),axis=0,return_inverse=True); wd=wd.ravel(); n=np.stack([np.bincount(wd[tri.ravel()],np.repeat(f[:,k],3),wd.max()+1) for k in range(3)],1); n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-15; nor=p['nor'].copy(); nor[np.unique(tri)]=n[wd][np.unique(tri)]
    shut=rest+.5*D[0]; uv=uvof(shut)          # painted half closed: both lid edges and the fold above them get room
    # outer skin is painted last, so the folds inside the socket never cover it
    f=np.cross(shut[tri[:,1]]-shut[tri[:,0]],shut[tri[:,2]]-shut[tri[:,0]]); zz=shut[tri][:,:,2].mean(1)-.05*(f[:,2]<=0); od=np.argsort(zz,kind='stable'); tri=tri[od]
    ids,b=raster(uv,tri,W_,H_); m=ids>=0; T=tri[ids[m]]; bb=b[m]; ip=lambda A: (A[T]*bb[...,None]).sum(1); old=np.zeros((H_,W_,2),'f4'); old[m]=ip(p['uv']); P3=np.zeros((H_,W_,3)); P3[m]=ip(rest); Nn=ip(nor); Nn/=np.linalg.norm(Nn,axis=1,keepdims=True)+1e-9
    mt=p['mat']; tx=lambda t: np.asarray(F.g.teximg(t).convert('RGB')).astype('f4')/255; c0=tx(mt['pbrMetallicRoughness']['baseColorTexture']); n0=tx(mt['normalTexture']); sz=c0.shape[0]; rd=lambda A: cv2.remap(A,old[...,0]*sz-.5,old[...,1]*sz-.5,cv2.INTER_CUBIC)
    def grow(A):
        d,l=cv2.distanceTransformWithLabels((~m).astype('u1'),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL); lut=np.zeros(l.max()+1,int); lut[l[m]]=np.nonzero(m.ravel())[0]; return A.reshape(-1,*A.shape[2:])[lut[l]]
    yy,xx=np.mgrid[0:H_,0:W_]; X=X0+.084*np.sin(((xx+.5)/W_-.5)*WU/.078); Y=Y0-((yy+.5)/H_-.5)*HV; mm=W_/(WU*1e3); G=lambda a,s_: cv2.GaussianBlur(a,(0,0),s_*mm) if s_*mm<24 else cv2.resize(cv2.GaussianBlur(cv2.resize(a,None,fx=.25,fy=.25,interpolation=cv2.INTER_AREA),(0,0),s_*mm/4),(W_,H_),interpolation=cv2.INTER_LINEAR)
    alb=grow(rd(c0)); alb=np.where(alb<=.04045,alb/12.92,((np.clip(alb,0,1)+.055)/1.055)**2.4).astype('f4'); lg=np.log(np.maximum(alb,.004)); lum=lg.mean(2,keepdims=True); ch=lg-lum
    nz=lambda s_,k: (lambda q:(q-q.mean())/q.std())(G(np.random.default_rng(L['seed']*100+k).standard_normal((H_,W_)).astype('f4'),s_))
    lm=lum[...,0]; fine=lm-G(lm,.55); mid=G(lm,.55)-G(lm,3.2); chm=np.dstack([G(ch[...,k],1.2)-G(ch[...,k],14.) for k in range(3)])
    # brow outline, both sides, in mm from the iris
    fold=np.zeros_like(X); duct=np.zeros_like(X)
    br=np.zeros((H_,W_),'f4'); hair=np.zeros((H_*2,W_*2),'f4'); sock=np.zeros((H_,W_),'f4'); margin=np.zeros((H_,W_),'f4'); wet=np.zeros((H_,W_),'f4'); lid=np.zeros((H_,W_),'f4'); bag=np.zeros((H_,W_),'f4'); lowl=np.zeros((H_,W_),'f4'); crease=np.zeros((H_,W_),'f4'); PR=grow(P3)
    ln=np.array(L['line'],float); ln[:,1]=ln[:,1]*.935+1.28; ln[:,1]+=np.interp(ln[:,0],[-20,0,20],[0,.5,0]); ln[:,2]=ln[:,2]*1.17+1.05; from scipy.interpolate import PchipInterpolator as PC
    for e in F.eyes:
        o=(X-e['ic'][0])*e['sg']*1e3; h=(Y-e['ic'][1])*1e3; side=(X-X0)*e['sg']>0
        # the drawing runs from the ear (-) to the nose (+); o runs the other way
        # A small difference in brow height breaks bilateral symmetry.
        asym=.43*e['sg']*np.array([0.,.66,1.,.51,.28])
        cy=PC(ln[:,0],-ln[:,1]+asym); th=PC(ln[:,0],ln[:,2]); q=-o; inside=(q>ln[0,0])&(q<ln[-1,0]); cyq=np.where(inside,cy(np.clip(q,ln[0,0],ln[-1,0])),0); thq=np.where(inside,th(np.clip(q,ln[0,0],ln[-1,0])),1)
        d=np.abs(h-cyq)/(thq*.5); ends=ss(q,ln[0,0]-.5,ln[0,0]+5)*(1-ss(q,ln[-1,0]-4,ln[-1,0]+.5)); br=np.maximum(br,(1-ss(d,.45,1.12))*ends*inside*side)
        t,O,U,Lw=F.shape(L['open']); low=np.interp(o,O,Lw); up=np.interp(o,O,U); inn=ss(o,O[0]-1.2,O[0]+1.5)*(1-ss(o,O[-1]-1.,O[-1]+3.2))
        # lids are measured where they are with the eye open
        Xr,Yr=PR[...,0],PR[...,1]; o=(Xr-e['ic'][0])*e['sg']*1e3; h=(Yr-e['ic'][1])*1e3; low=np.interp(o,O,Lw); up=np.interp(o,O,U); inn=ss(o,O[0]-.4,O[0]+2.5)*(1-ss(o,O[-1]-.5,O[-1]+4.0)); inl=ss(o,O[0]-.8,O[0]+1.5)*(1-ss(o,O[-1]-1.,O[-1]+1.2)); mid_=(low+up)/2; ub=(h>mid_)
        # past the outer corner the upper line runs on for a few millimetres
        up=np.where(o>O[-1],U[-1]-(o-O[-1])*.35,up); margin=np.maximum(margin,np.exp(-np.maximum(np.where(h>up,h-up-.80-.45*ss(o,-6,12),up-h-.6),0)**2/.50**2)*inn*side*ub); wet=np.maximum(wet,np.exp(-(np.maximum(np.abs(h-low)-.2,0)/.45)**2)*inl*side*(~ub)); lowl=np.maximum(lowl,np.exp(-((h-low+1.0)/.55)**2)*ss(o,-8,2)*(1-ss(o,O[-1]-1.,O[-1]+1.))*side); crease=np.maximum(crease,np.exp(-((h-up-4.1+.012*(o-1)**2)/.55)**2)*ss(o,-11,-5)*(1-ss(o,12,17))*side)
        lid=np.maximum(lid,side*ub*inn*(1-ss(h,up+3.4,up+6.5))); bag=np.maximum(bag,side*np.exp(-((o+2)/11)**2-((h-low+6.2)/3.4)**2)); sock=np.maximum(sock,side*np.exp(-((o+13.5)/7.)**2-((h-3.)/8.)**2))
        # The lower lid follows the globe. End its two very shallow folds
        # at different points. The inner canthus is warm, damp skin.
        bite=ss(o,-14,-7)*(1-ss(o,10,17))*side
        vfold=h-low+3.1-.011*(o-1)**2
        fold=np.maximum(fold,bite*(np.exp(-(vfold/.55)**2)+.48*np.exp(-((vfold+1.9+.08*o)/.43)**2)))
        duct=np.maximum(duct,side*np.exp(-((o-O[0]-1.)/3.3)**2-((h-low)/2.0)**2))
        # hairs grow up and out from the nose, then lie along the brow
        n_=1650; qs=rng.uniform(ln[0,0]+.3,ln[-1,0],n_)
        for q0 in qs:
            tt=rng.uniform(-1,1); tt=np.sign(tt)*np.abs(tt)**1.0; yc=cy(q0)+tt*th(q0)*.5; u=(q0-ln[0,0])/(ln[-1,0]-ln[0,0]); lead=ss(u,.62,1.); an=np.deg2rad(np.interp(u,[0,.35,.7,.9,1],[-14,2,20,48,74]))+rng.normal(0,.20)-tt*.34*(1-lead*.6); lng=rng.uniform(2.4,6.4)*np.interp(u,[0,.2,.8,1],[.62,1,1,.72]); s_=np.linspace(0,1,7); bend=-.30*(1-lead)-.42*lead
            xo=q0-lng*(np.cos(an+bend*s_)*s_); yo=yc+lng*(np.sin(an+bend*s_)*s_)*.9; px=e['ic'][0]+e['sg']*(-xo)*1e-3; py=e['ic'][1]+yo*1e-3; U_=uvof(np.c_[px,py,0*px])*[W_*2,H_*2]
            lay=np.zeros(1); w_=rng.uniform(.045,.085)*mm*2; a_=rng.uniform(.35,1.)
            for k in range(6): cv2.line(hair,tuple(int(z*16) for z in U_[k]),tuple(int(z*16) for z in U_[k+1]),float(max(a_*(1-.12*k),.1)),max(1,int(round(w_*(1-.09*k)))),cv2.LINE_AA,4)
    hair=cv2.resize(hair,(W_,H_),interpolation=cv2.INTER_AREA); dens=G(hair,.6); br2=G(br,.9)
    tone=np.log(S(*L['skin'])); cl=1-.92*np.clip(br2*1.3,0,1)
    col=tone+(.85*fine*cl+.62*np.clip(mid,-.3,.2)*cl)[...,None]+.40*chm*cl[...,None]
    # blood near the surface: nose, lids, cheek. veins and thin skin: under the eye
    nose=np.exp(-((X-X0)/.011)**2-((Y-1.722)/.016)**2); cheek=np.exp(-((np.abs(X-X0)-.047)/.018)**2-((Y-1.712)/.013)**2)
    R=lambda a,*c: a[...,None]*np.array(c); col+=R(nose,-.02,-.12,-.10)+R(cheek,.02,-.08,-.07)+R(lid,-.24,-.38,-.36)+R(bag,-.13,-.20,-.13)+R(sock,-.30,-.42,-.40); col+=.022*nz(5.,1)[...,None]*np.array([.6,1.4,1.2])+.020*nz(1.3,2)[...,None]*np.array([.7,1.2,1.1])
    # Corrugator folds between the brows. The furrows compress the skin
    # either side, leaving a soft ridge which catches light in profile.
    x,y=(X-X0)*1e3,(Y-1.741)*1e3
    strength={'rook':.92,'flint':1.,'flux':.34,'vale':.18}[kind]
    span=ss(y,3.8,11)*(1-ss(y,18,24))
    paths=[.2-.08*(y-12)] if kind=='flint' else [-3.9-.18*(y-12),3.5+.12*(y-12)]
    fur=sum(np.exp(-((x-path)/.84)**2) for path in paths)*span*strength
    roll=sum(np.exp(-((np.abs(x-path)-2.4)/1.9)**2) for path in paths)*span*strength
    col-=R(fur,.34,.44,.44)+R(fold,.17,.24,.21)
    col+=R(duct,.01,-.36,-.24)
    flank=np.exp(-((np.abs(x)-10)/3.6)**2-((y+1.)/12)**2)
    col-=R(flank,.34,.47,.44)
    col=np.exp(col); bc=S(*L['brow']); under=(.67*br2)[...,None]; col=col*(1-under)+(col*.14+bc*.55)*under; ha=np.clip(hair*1.15,0,.93)[...,None]; col=col*(1-ha)+bc*(1+.35*nz(.12,3)[...,None]).clip(.5,1.8)*ha
    col*=(1-.42*crease)[...,None]; mg=(.73*margin)[...,None]; col=col*(1-mg)+S(27,18,15)*mg; we=(.60*wet*(1-margin))[...,None]; col=col*(1-we)+S(162,92,77)*we; lw=(.42*lowl*(1-margin))[...,None]; col=col*(1-lw)+S(70,44,36)*lw
    # relief: the scan's pores stay, its wrinkles fade
    q0,q1,a0,a1=(z[ids[m]] for z in frames(v,p['uv'],None,tri)); To,Bo=tb(q0,q1,a0,a1,Nn); nn=grow(rd(n0))*2-1; lo_=np.dstack([G(nn[...,k],.7) for k in(0,1)]); xy=(nn[...,:2]-lo_)*.80+lo_*.72; xy*=(1-.8*br2)[...,None]; xy=xy[m]
    n3=To*xy[:,:1]-Bo*xy[:,1:2]+Nn
    # Height in millimetres. Sobel's central difference includes a factor
    # of eight. Convert texels back to physical units before mixing normals.
    height=(.25*roll-.31*fur-.52*flank-.070*crease-.045*lowl-.046*fold+.8/mm*hair).astype('f4')
    gx=cv2.Sobel(height,cv2.CV_32F,1,0,ksize=3)*(mm/8)
    gy=cv2.Sobel(height,cv2.CV_32F,0,1,ksize=3)*(mm/8)
    q0,q1,a0,a1=(z[ids[m]] for z in frames(rest,uv,None,tri)); Tg,Bt=tb(q0,q1,a0,a1,Nn); A=np.stack([Tg,Bt,Nn],2); dt=np.linalg.det(A); A[np.abs(dt)<1e-6]=np.eye(3); xyz=np.linalg.solve(A,n3[...,None])[...,0]; xyz[np.abs(dt)<1e-6]=[0,0,1]; xyz[:,0]-=gx[m]; xyz[:,1]-=gy[m]; xyz[:,1]*=-1; xyz[:,2]=np.maximum(xyz[:,2],.3); xyz/=np.linalg.norm(xyz,axis=1,keepdims=True); NM=np.zeros((H_,W_,3),'f4'); NM[m]=xyz; NM=grow(NM)
    # occlusion from the lids, the balaclava and the helmet
    z=np.load(WORK+'hood.npz'); from hood import toS; gear=p['tri'][~np.isin(F.vc,[47])]; V=np.concatenate([rest,toS(z['pos'])]); TT=np.concatenate([tri,gear,z['tri']+len(rest)]); q=cv2.resize(m.astype('u1'),(W_//4,H_//4),interpolation=cv2.INTER_NEAREST)>0; from embreex import rtcore_scene as rs; from embreex.mesh_construction import TriangleMesh; sc=rs.EmbreeScene(); TriangleMesh(sc,V[TT].astype('f4'))
    NF=np.zeros((H_,W_,3)); NF[m]=Nn; pq=P3[2::4,2::4]; nq=NF[2::4,2::4]; q=m[2::4,2::4]; pq,nq=pq[q],nq[q]; acc=np.zeros(len(pq)); rg=np.random.default_rng(3)
    for i in range(rays): d=rg.standard_normal(pq.shape); d/=np.linalg.norm(d,axis=1,keepdims=True); d=d+nq*1.0002; d/=np.linalg.norm(d,axis=1,keepdims=True); r=sc.run((pq+nq*.0006).astype('f4'),d.astype('f4'),dists=np.full(len(pq),.05,'f4'),output=1); h=r['primID'].astype(int)>=0; acc+=h*(1-.5*np.clip(r['tfar']/.05,0,1))
    ao=np.ones((H_//4,W_//4),'f4'); ao[q]=1-acc/rays; ao=cv2.resize(cv2.GaussianBlur(ao,(0,0),.5*mm/4),(W_,H_),interpolation=cv2.INTER_CUBIC).clip(.12,1)
    # The tear line is wet, the bridge and lids have a thin oil film,
    # and brow hair breaks the highlight. Keep freckles in the colour map.
    bridge = np.exp(-((X-X0)/.012)**2-((Y-1.742)/.022)**2)
    ro = .47+.023*nz(.5,4)+.011*nz(1.7,5)
    ro += .135*br2-.067*lid-.059*bridge-.031*nose-.025*cheek-.21*wet-.05*duct
    ORM=np.dstack([ao,ro.clip(.23,.8),0*ao])
    im=lambda A: (np.clip(A,0,1)*255+.5).astype('u1'); out['Skin']=dict(tri=tri,uv=uv,pos=rest,nor=nor,D=D,color=im(enc(col)),normal=im(NM*.5+.5),orm=im(ORM))
    # ---- eyeballs: a cornea that bulges, a limbus that fades, fibres round the pupil
    N_=512; gy_,gx_=np.mgrid[0:N_,0:N_]; a=(gx_+.5)/N_*2-1; b_=(gy_+.5)/N_*2-1; TM=np.deg2rad(66); th=np.hypot(a,b_)*TM; ph=np.arctan2(b_,a); Rm=F.eyes[0]['R']*1e3; r=th*Rm; er=np.random.default_rng(L['seed']+50)
    fb=cv2.GaussianBlur(er.standard_normal((64,1024)).astype('f4'),(0,0),sigmaX=2.2,sigmaY=9,borderType=cv2.BORDER_REFLECT); fb=np.c_[fb[:,:512],fb[:,:512][:,::-1]]; fb/=fb.std(); IR=5.96; PU=2.32; fi=cv2.remap(fb,((ph+np.pi)/(2*np.pi)*1023).astype('f4'),(np.clip(r/IR,0,1)*63).astype('f4'),cv2.INTER_LINEAR)
    vein=cv2.GaussianBlur(er.standard_normal((N_,N_)).astype('f4'),(0,0),7); vein=np.exp(-(vein/vein.std()/.05)**2)*ss(r,IR+3.5,15)*ss(cv2.GaussianBlur(er.standard_normal((N_,N_)).astype('f4'),(0,0),18)*30,.2,1.2)
    scl=np.log(S(176,157,150))+ss(r,7.5,16)[...,None]*np.array([-.10,-.34,-.38])-vein[...,None]*np.array([.03,.26,.24]); scl=np.exp(scl); ir=np.log(S(*L['iris']))+(.34*fi+.28*np.exp(-((r-3.5)/.85)**2)-.55*ss(r,4.9,IR))[...,None]; ir=np.exp(ir); k=ss(r,IR-1.35,IR-.37)[...,None]*.79; ir=ir*(1-k)+S(*L['ring'])*k; pu=1-ss(r,PU-.18,PU+.22); ir=ir*(1-pu[...,None])+.0022*pu[...,None]
    k=1-ss(r,IR-.30,IR+.40); ec=scl*(1-k[...,None])+ir*k[...,None]
    slope=np.where(r<6.6,r*(1/8.1-1/Rm),0)*(1-ss(r,4.6,6.1)); nm=np.dstack([slope*np.cos(ph),-slope*np.sin(ph),np.ones_like(r)]); nm/=np.linalg.norm(nm,axis=2,keepdims=True)
    # shade under the lids at rest, from the outline
    t,O,U,Lw=F.shape(L['open']); o_=-a*TM*Rm; h_=-b_*TM*Rm; du=np.interp(o_,O,U)-h_-.5; dl=h_-np.interp(o_,O,Lw); sh=(.22+.78*ss(du,-.4,4.6))*(.62+.38*ss(dl,-.3,1.8))*(.55+.45*ss(np.minimum(o_-O[0],O[-1]-o_),0,4.5)); eo=np.dstack([sh,.14+.085*ss(r,5.8,8.2),0*r])
    # The sclera gets warmer and darker towards the two corners.
    ec*=np.exp(-ss(np.abs(o_),6.5,13.)[...,None]*np.array([.22,.47,.55]))
    # The source mesh includes an iris depression. Shading the wet cornea
    # with those normals produces a false second highlight on one side.
    cornea = p['nor'].copy()
    uve=np.zeros((len(v),2))
    for e in F.eyes:
        q=np.unique(p['tri'][F.vc==e['comp']]); ax=np.array([*(e['ic']-e['ce'][:2]),0]); ax[2]=np.sqrt(e['R']**2-(ax[:2]**2).sum()); ax/=np.linalg.norm(ax); ux=np.cross([0,1,0],ax); ux/=np.linalg.norm(ux); uy=np.cross(ax,ux); d=v[q]-e['ce']; d/=np.linalg.norm(d,axis=1,keepdims=True); tt=np.arccos((d@ax).clip(-1,1)); fx,fy=d@ux,d@uy; l=np.hypot(fx,fy)+1e-12; uve[q]=np.c_[.5-e['sg']*(fx/l)*tt/TM*.5,.5-(fy/l)*tt/TM*.5]
        cornea[q]=d
    out['Eyes']=dict(tri=p['tri'][np.isin(F.vc,[63,108])],uv=uve,pos=v,nor=cornea,D=D,color=im(enc(ec*(.68+.32*sh[...,None]))),normal=im(nm*.5+.5),orm=im(eo))
    q=F.lash; r0=W(q['pos']); r1=W(q['pos']+F.DL)-r0      # short, sparse lashes below
    for e in F.eyes:
        o_=(r0[:,0]-e['ic'][0])*e['sg']*1e3; h_=(r0[:,1]-e['ic'][1])*1e3; low=np.interp(o_,O,Lw); up=np.interp(o_,O,U); m_=((r0[:,0]-X0)*e['sg']>0)&(h_<(low+up)/2); d_=np.maximum(low-h_,0)
        zr=e['ce'][2]+np.sqrt(np.maximum((e['R']+.0012)**2-(o_*1e-3+(e['ic'][0]-e['ce'][0])*e['sg'])**2-(low*1e-3+e['ic'][1]-e['ce'][1])**2,1e-8)); r0[m_,1]=(e['ic'][1]+(low-d_*.42)*1e-3)[m_]; r0[m_,2]=(zr+(r0[:,2]-zr)*.5)[m_]
    out['lash']=dict(pos=r0,D=[r1,F.follow(r0,r1)]); return out
if __name__=='__main__':
    import sys
    for k in sys.argv[1:] or LOOK:
        o=build(k); np.savez(f'{WORK}face_{k}.npz',**{a+'_'+b_:(np.stack(w) if b_=='D' else w) for a,q in o.items() for b_,w in q.items()});
        cv2.imwrite(f'{WORK}face_{k}.jpg',np.vstack([o['Skin']['color'][...,::-1],o['Skin']['normal'][...,::-1]])); cv2.imwrite(f'{WORK}eye_{k}.jpg',np.hstack([o['Eyes']['color'][...,::-1],o['Eyes']['orm'][...,::-1]])); print(k,'ok')
