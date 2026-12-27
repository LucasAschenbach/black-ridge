"""Balaclava cut to the reference sheets: brows and bridge of the nose bare, one stitched hem, folds where it meets the collar."""
from paths import HERE, RIDGE, WORK, native
import numpy as np, trimesh, cv2
from scipy.ndimage import gaussian_filter, map_coordinates
from head import load, comps
from body import J, J0, HEAD, clip
toJ=lambda p: J['Head']+(p-J0['Head'])*HEAD; toS=lambda q: J0['Head']+(q-J['Head'])/HEAD
X0=-.0055; EYE=J['Head'][1]+(1.743-J0['Head'][1])*HEAD; Y0,Y1=1.455,EYE+.075; W_=2048; H_=1024
EI=EYE-.0023*HEAD                                     # height of the irises
def dist(x,y):
    """signed distance to the opening, negative inside: nearly flat over the brows, a deep curve under the eyes, round ends"""
    def f(x,y):
        a=np.abs((x-X0)/.0725)+1e-6; h=(y-EI)*1e3-2.; return np.where(h>0,a**5+(np.abs(h)/20.8)**2.2,a**2.2+(np.abs(h)/25.4)**1.62)-1
    e=2e-5; F=f(x,y); gx=(f(x+e,y)-f(x-e,y))/(2*e); gy=(f(x,y+e)-f(x,y-e))/(2*e); return np.clip(F/np.maximum(np.hypot(gx,gy),18.),-.03,.06)
yl=lambda x: EI-.0234
def ss(x,a,b): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def build():
    g,P=load('swat-remastered'); V=[];T=[];o=0
    for p in P:
        if p['name'] in('Balaclava','Neck knit') or p['name']=='HeadGear.001':
            t=p['tri'];
            if p['name']=='HeadGear.001': c=comps(p); t=t[c[t[:,0]]==47]
            V.append(toJ(p['pos'])); T.append(t+o); o+=len(p['pos'])
    m=trimesh.Trimesh(np.concatenate(V),np.concatenate(T),process=False)
    ys=np.linspace(Y0,Y1,120); az=np.linspace(-np.pi,np.pi,241); cz=np.interp(ys,[1.46,1.55,1.60,1.66],[-.036,-.034,-.016,-.006])
    A,Yg=np.meshgrid(az,ys); D=np.stack([np.sin(A),0*A,np.cos(A)],-1).reshape(-1,3); C=np.stack([np.full(A.shape,X0*1.),Yg,np.repeat(cz[:,None],241,1)],-1).reshape(-1,3)
    loc,ri,_=m.ray.intersects_location(C,D,multiple_hits=True); R=np.full(len(C),np.nan); d=np.linalg.norm(loc-C[ri],axis=1);
    for i,q in zip(ri,d): R[i]=np.nanmax([R[i],q]) if q<.16 else R[i]
    R=R.reshape(A.shape); idx=cv2.inpaint if 0 else None
    # fill misses from neighbours, then relax: knit spans hollows
    for _ in range(400):
        n=np.isnan(R);
        if not n.any(): break
        k=np.stack([np.roll(R,1,1),np.roll(R,-1,1),np.r_[R[:1],R[:-1]],np.r_[R[1:],R[-1:]]]); R=np.where(n,np.nanmean(k,0) if 1 else R,R)
    R=np.maximum(gaussian_filter(R,(2.2,1.6),mode=('nearest','wrap')),R-.0015)+.0016; R=gaussian_filter(R,(1.0,.9),mode=('nearest','wrap'))
    x=X0+R*np.sin(A); fr=np.cos(A)>0
    # gathers at the throat and a few pulls across the cheeks
    rng=np.random.default_rng(4); nz=gaussian_filter(rng.standard_normal((120,240)),(5,16),mode=('nearest','wrap')); nz=np.c_[nz,nz[:,:1]]/nz.std()
    fold=sum(a*np.exp(-((Yg-(y+.0045*nz*k+.012*np.cos(A*1.0+f)))/w)**2) for a,y,w,k,f in((.0042,1.565,.0048,1.,0.),(.0036,1.546,.0050,-1.,.8),(.0040,1.524,.0060,.8,-.6),(.0034,1.503,.0060,-.8,.3))); R=np.maximum(R,.0735*ss(Yg,1.600,1.575)); R=gaussian_filter(R,(1.4,1.),mode=('nearest','wrap')); R=R+fold*ss(Yg,1.598,1.572); dz=(cz+.031)[:,None]; lim=np.array([[(-(a_*0+b_*dz_)+np.sqrt(max(b_*b_*dz_*dz_-(a_*a_/.0815**2*.0695**2+b_*b_)*(dz_*dz_-.0695**2),0)))/(a_*a_/.0815**2*.0695**2+b_*b_) for a_,b_ in zip(np.sin(az),np.cos(az))] for dz_ in (cz+.031)]); bk=ss(-np.cos(A),-.25,.25)*ss(Yg,1.590,1.570); R=R*(1-bk)+np.minimum(R,lim)*bk
    tab=lambda a_,y_: map_coordinates(R,np.array([np.interp(y_,ys,np.arange(120)),(a_+np.pi)/(2*np.pi)*240]),order=1,mode='nearest')
    F=np.r_[np.arange(-1.12,1.121,.028)]; B=np.linspace(1.12,2*np.pi-1.12,24)[1:-1]; a1=np.r_[F,B]; na=len(a1)
    y1=np.r_[np.arange(Y0,1.60,.0088),np.arange(1.60,EYE+.040,.0043),np.arange(EYE+.045,Y1+.001,.010)]; ny=len(y1); G,Yv=np.meshgrid(np.r_[a1,a1[0]+2*np.pi],y1); aw=(G+np.pi)%(2*np.pi)-np.pi; czv=lambda y: np.interp(y,ys,cz)
    pt=lambda a_,y_: np.stack([X0+tab(a_,y_)*np.sin(a_),y_,czv(y_)+tab(a_,y_)*np.cos(a_)],-1)
    P_=pt(aw,Yv); front=np.cos(aw)>.25; d=np.where(front,dist(P_[...,0],Yv),1)
    q=np.arange(ny*(na+1)).reshape(ny,na+1); a_,b_,c_,e_=q[:-1,:-1].ravel(),q[:-1,1:].ravel(),q[1:,:-1].ravel(),q[1:,1:].ravel(); t=np.r_[np.c_[a_,b_,c_],np.c_[b_,e_,c_]]; v=P_.reshape(-1,3); uv=np.c_[(G.ravel()+np.pi)/(2*np.pi),1-(Yv.ravel()-Y0)/(Y1-Y0)]
    t,(v,uv)=clip(t,d.ravel(),v,uv)
    # hem: turned under towards the skin
    E={}
    for a,b in np.concatenate([t[:,[0,1]],t[:,[1,2]],t[:,[2,0]]]): E[(a,b)]=1
    rim=[(a,b) for a,b in E if (b,a) not in E and np.hypot(v[a,0]-X0,v[a,1]-EYE)<.085 and v[a,2]>0 and Y0+.02<v[a,1]<Y1-.02]; rv=sorted({k for e in rim for k in e}); mp={k:i for i,k in enumerate(rv)}; n0=len(v); c0=np.c_[np.full(len(rv),X0),v[rv,1],czv(v[rv,1])]; inw=c0-v[rv]; inw/=np.linalg.norm(inw,axis=1,keepdims=True); sgn=np.clip((v[rv,1]-EI-.002)/.012,-1,1)[:,None]
    v=np.r_[v,v[rv]+inw*.0022+np.c_[0*inw[:,0],-.0006*sgn[:,0],0*inw[:,0]],v[rv]+inw*.0065+np.c_[0*inw[:,0],.0010*sgn[:,0],0*inw[:,0]]]; uv=np.r_[uv,uv[rv]+[0,.004]*sgn,uv[rv]+[0,.012]*sgn]; k=len(rv); ex=[]
    for a,b in rim: i,j=mp[a],mp[b]; ex+=[(b,a,n0+i),(b,n0+i,n0+j),(n0+j,n0+i,n0+k+i),(n0+j,n0+k+i,n0+k+j)]
    front_n=len(t); ex=np.array(ex); same={k_:len(v)+i_ for i_,k_ in enumerate(rv)}; v=np.r_[v,v[rv]]; uv=np.r_[uv,uv[rv]]; ex=np.where(ex<n0,np.vectorize(lambda q_:same.get(q_,q_))(ex),ex); t=np.r_[t,ex]; f=np.cross(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]); out=(f*(v[t].mean(1)-[X0,0,-.01])*[1,0,1]).sum(1);
    if np.median(out[:2000])<0: t=t[:,::-1]
    u,ix=np.unique(t,return_inverse=True); v,uv,t=v[u],uv[u],ix.reshape(-1,3); _,w=np.unique(np.round(v,6),axis=0,return_inverse=True); w=w.ravel(); f=np.cross(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]); n=np.stack([np.bincount(w[t.ravel()],np.repeat(f[:,q_],3),w.max()+1) for q_ in range(3)],1); n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-15; n=n[w]
    # the front keeps its own shading right up to the fold of the hem
    nf=int(front_n); fr=np.zeros(len(v),bool); fr[np.unique(t[:nf])]=True; g2=np.stack([np.bincount(t[:nf].ravel(),np.repeat(f[:nf,q_],3),len(v)) for q_ in range(3)],1); g2/=np.linalg.norm(g2,axis=1,keepdims=True)+1e-15; n[fr]=g2[fr]; sm=np.unique(np.round(v[fr],6),axis=0,return_inverse=True)[1].ravel(); ac=np.stack([np.bincount(sm,g2[fr][:,q_]) for q_ in range(3)],1); ac/=np.linalg.norm(ac,axis=1,keepdims=True)+1e-15; n[fr]=ac[sm]
    # head above the jaw, neck below, the last of it stays with the shoulders
    h=ss(v[:,1],1.545,1.615); s=1-ss(v[:,1],1.475,1.515); W=np.c_[h,(1-h)*(1-s),(1-h)*s]
    # --- maps on the same unrolled sheet
    ua,uy=(np.arange(W_)+.5)/W_*2*np.pi-np.pi,Y1-(np.arange(H_)+.5)/H_*(Y1-Y0); UA,UY=np.meshgrid(ua,uy); Rm=tab(UA.ravel(),UY.ravel()).reshape(UA.shape); xm=X0+Rm*np.sin(UA); fm=np.cos(UA)>.2; dm=np.where(fm,dist(xm,UY),1.).astype('f4'); dl=np.maximum(np.abs(np.gradient(dm,axis=0))/((Y1-Y0)/H_),.6); dm=dm/np.maximum(dl,.8)
    rn=lambda a,b,s_: (lambda z:z/z.std())(cv2.GaussianBlur(np.random.default_rng(s_).standard_normal((H_,W_)).astype('f4'),(0,0),a,sigmaY=b))
    ht=.00060*(1-ss(dm,.0074,.0088))*(dm>-.002); st=np.exp(-((dm-.0084)/.00050)**2); ht-=.00035*st; dash=ss(np.abs((UA*Rm/.0030)%1-.5),.42,.25); th=np.exp(-((dm-.0070)/.0003)**2)*dash*fm; ht+=.00006*th
    seam=np.exp(-((xm-X0)/.0007)**2)*fm*(UY<yl(X0)-.004)*ss(UY,1.535,1.56); lip=np.exp(-((np.abs(xm-X0)-.0022)/.0013)**2)*fm*(UY<yl(X0)-.004)*ss(UY,1.535,1.56); ht+=.00012*lip-.00018*seam
    ht+=.00012*rn(9,22,1)+.00006*rn(3,3,2)+.00003*rn(1,1,3)
    # pulls that run from the nose to the ears, and slack under the jaw
    r_=np.hypot(xm-X0,UY-(EYE-.045)); an=np.arctan2(UY-(EYE-.045),np.abs(xm-X0)); ht+=.00055*fm*np.exp(-((r_-.052)/.022)**2)*np.sin(an*9+rn(60,30,5)*1.1)*ss(-dm*-1,.004,.02)
    ht+=.0010*ss(UY,1.625,1.585)*np.sin(UY/.0125*2*np.pi*.5+1.6*rn(90,18,7)+.8*np.cos(UA))*ss(UY,1.46,1.49)
    ht=ht.astype('f4'); mx=Rm*2*np.pi/W_; my=(Y1-Y0)/H_; hx=np.gradient(ht,axis=1)/mx; hy=np.gradient(ht,axis=0)/my; N=np.dstack([-hx,-hy*-1*-1,np.ones_like(ht)]); N[...,1]=hy; N/=np.linalg.norm(N,axis=2,keepdims=True)
    cav=ht-cv2.GaussianBlur(ht,(0,0),14); ao=np.clip(1+cav/.0009*.45,.45,1)*(.55+.45*ss(UY,1.575,1.60)+.0) ; ao=np.where(UY>EYE+.045,ao*(1-.5*ss(UY,EYE+.045,EYE+.07)),ao); chin=1-.30*np.exp(-((UY-1.592)/.012)**2)*fm; ao*=chin
    lin=lambda c: ((c/255+.055)/1.055)**2.4; base=np.array([lin(50.),lin(51.),lin(54.)]); c=base*(1+.025*rn(2,2,11)+.022*rn(20,20,12))[...,None]*(1-.45*st*fm-.16*seam)[...,None]*(1+.05*th)[...,None]*(.62+.38*ao)[...,None]; c=c*(1+.10*np.exp(-((xm-X0)/.018)**2-((UY-(EYE-.036))/.022)**2)*fm)[...,None]
    enc=lambda l: np.clip(np.where(l<=.0031308,l*12.92,1.055*np.clip(l,1e-6,1)**(1/2.4)-.055)*255+.5,0,255).astype('u1')
    cv2.imwrite(WORK+'hood_color.png',enc(c)[...,::-1]); cv2.imwrite(WORK+'hood_normal.png',np.clip((N*.5+.5)*255+.5,0,255).astype('u1')[...,::-1]); cv2.imwrite(WORK+'hood_orm.png',cv2.resize(np.dstack([np.zeros_like(ao),np.full_like(ao,.80*255),ao*255]).astype('u1'),(1024,512),interpolation=cv2.INTER_AREA))
    np.savez(WORK+'hood.npz',pos=v,tri=t,uv=uv,n=n,W=W); print('hood',len(t),'tris',v.min(0).round(3),v.max(0).round(3),'miss',int(np.isnan(R).sum()))
def brows(atlas,s=1.):
    """fuller, darker brows drawn as hairs on the scanned face. atlas is sRGB uint8"""
    g,P=load('swat-remastered'); p=next(q for q in P if q['name']=='HeadGear.001'); c=comps(p); t=p['tri'][c[p['tri'][:,0]]==47]; H,W=atlas.shape[:2]; uv=p['uv']*[W,H]; pos=p['pos']
    # map from the plane of the face to the atlas, by nearest vertices
    vs=np.unique(t); fr=vs[pos[vs][:,2]>.03]; from scipy.interpolate import RBFInterpolator as RB; sel=fr[(np.abs(pos[fr][:,1]-1.758)<.035)&(p['uv'][fr][:,0]>.705)&(pos[fr][:,2]>.055)]; _,uq=np.unique(np.round(pos[sel][:,:2],4),axis=0,return_index=True); sel=sel[uq]; f=RB(pos[sel][:,:2],uv[sel],kernel='thin_plate_spline',smoothing=1e-3,neighbors=40); rng=np.random.default_rng(7); im=atlas.astype('f4'); lay=np.zeros((H,W),'f4'); k=8
    for sd in(-1,1):
        n=620; u=rng.random(n)**.92; ex=X0+sd*(.0105+.0445*u); arch=.0112+.0058*np.sin(np.clip(u,0,1)*2.25)-.0046*u**3; th_=(.0050*(1-u)**.5+.0012)*(.65+.35*ss(u,0,.15)); ey=1.743+arch+(rng.random(n)-.5)*2*th_; L=.0062*(.6+.6*rng.random(n))*(1-.35*u); an=np.radians(74-62*u+rng.normal(0,9,n)); a=np.c_[ex,ey];
        m_=np.c_[ex+sd*np.cos(an)*L*.5,ey+np.sin(an)*L*.5]; an2=an-np.radians(16); b=np.c_[m_[:,0]+sd*np.cos(an2)*L*.5,m_[:,1]+np.sin(an2)*L*.5-.0004]; A,M_,B=f(a),f(m_),f(b)
        for q0,q1,q2 in zip(A,M_,B): l=np.zeros_like(lay) if 0 else lay; cv2.polylines(lay,[np.round(np.array([q0,q1,q2])*2**4).astype('i4')],False,float(rng.uniform(.55,1.)),max(1,int(round(W/2048))),cv2.LINE_AA,4)
        ug=np.linspace(0,1,60); g_=f(np.c_[X0+sd*(.0105+.0445*ug),1.743+.0122+.0058*np.sin(ug*2.25)-.0046*ug**3]); under=np.zeros_like(lay); cv2.polylines(under,[np.round(g_).astype('i4')],False,1.,int(.0070/.0002*W/5200*1.0)+2,cv2.LINE_AA); lay=np.maximum(lay,0); im*=1-.30*cv2.GaussianBlur(under,(0,0),W/560)[...,None]
    a=np.clip(cv2.GaussianBlur(lay,(0,0),.45*W/2560),0,1)[...,None]*.74; im=im*(1-a)+np.array([42,30,24],'f4')*a; return np.clip(im,0,255).astype('u1')
if __name__=='__main__': build()
