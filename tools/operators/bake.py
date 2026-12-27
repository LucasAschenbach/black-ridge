"""Ray-cast the dense operator onto the game mesh and paint the materials."""
from paths import HERE, RIDGE, WORK, native
import bpy, numpy as np, ctypes, sys, time, cv2, trimesh, io
from assemble import *
from project import View, PX, SC
from embreex import rtcore_scene as rs; from embreex.mesh_construction import TriangleMesh
lib=native('rast')
srgb=lambda *c: np.where((x:=np.array(c)/255.)<=.04045,x/12.92,((x+.055)/1.055)**2.4)
PAL=dict(
 rook=dict(shirt=(46,51,63),pants=(47,49,54),gear=(74,73,63),web=(80,79,68),velcro=(58,55,43),pad=(47,48,50),boot=(1.0,.95,.9),belt=(56,55,46),hols=(30,31,33),camo=1,strap=(56,55,46)),
 flux=dict(shirt=(66,68,74),pants=(62,63,69),gear=(78,79,66),web=(84,85,71),velcro=(55,55,43),pad=(58,61,60),boot=(.72,.72,.76),belt=(74,75,59),hols=(62,64,52),camo=0,strap=(52,54,48)),
 vale=dict(shirt=(74,74,57),pants=(70,70,55),gear=(82,78,62),web=(89,85,67),velcro=(60,58,42),pad=(60,60,56),boot=(1.15,.98,.82),belt=(76,73,57),hols=(60,60,50),camo=0,strap=(50,50,42)),
 flint=dict(shirt=(112,95,73),pants=(106,90,70),gear=(116,97,71),web=(126,106,78),velcro=(108,92,68),pad=(98,83,62),boot=(2.6,2.05,1.45),belt=(118,98,70),hols=(108,90,64),camo=0,strap=(92,77,56)))
PAL['gray']=dict(shirt=(135,138,141),pants=(52,54,62),gear=(57,57,51),
                 web=(55,56,51),velcro=(61,62,62),pad=(47,48,50),
                 belt=(53,52,48),hols=(42,43,43),camo=0,strap=(51,51,48))
BOOT=dict(rook=(28,27,26),flux=(26,27,28),vale=(33,29,25),flint=(74,61,46),gray=(32,31,29))
T3=lambda k,*c:k*np.array(c)
TONE=dict(rook=(T3(.74,.96,1.0,.96),T3(1.04,1,1.02,.94),T3(.76,1.02,1.03,1.02)),flux=(T3(.58,.985,1.06,1.10),T3(.70,1,1.07,1.06),T3(.67,1.02,1.02,1.11)),vale=(T3(.60,1,1.05,1.14),T3(.74,1,1.06,1.18),T3(.64,1,1.03,1.08)),flint=(T3(.52,1,1.08,1.14),T3(.62,1,1.07,1.13),T3(.56,1,1.05,1.12)))
TONE['gray']=(T3(.47,.96,1.,1.02),T3(.8,1.,1.03,1.08),T3(.72,.94,.97,.99))
def fbm(p,f,o=0.): return .65*noise(p,f,0,o)+.35*noise(p,f*2.3,0,o+9)
def scene(v,t): s=rs.EmbreeScene(); m=TriangleMesh(s,v[t].astype('f4')); return s
def cast(S,o,d,far):
    r=S.run(o.astype('f4'),d.astype('f4'),dists=np.full(len(o),far,'f4'),output=1); return r['primID'].astype(int),r['tfar']
def merge(ms):
    V=[];T=[];U=[];Mt=[];St=[];Id=[];o=0
    for i,m in enumerate(ms):
        V.append(m.v);T.append(m.t+o);U.append(m.uv);Mt.append(np.full(len(m.t),MI[m.mat]*4+m.tint));St.append(m.st if m.st is not None else np.full(len(m.v),9.));Id.append(np.full(len(m.t),i));o+=len(m.v)
    return map(np.concatenate,(V,T,U,Mt,St,Id))
def normals(v,t):
    # weld coincident corners so pads shade smoothly across their own seams
    k=np.round(v,6); _,w=np.unique(k,axis=0,return_inverse=True); w=w.ravel(); f=np.cross(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]); n=np.stack([np.bincount(w[t.ravel()],np.repeat(f[:,q],3),w.max()+1) for q in range(3)],1); n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-15; return n[w]
def height(mat,uv,P,long):
    """micro relief in metres"""
    h=np.zeros(len(uv)); T=2*np.pi
    m=(mat==MI['cordura']); q=uv[m]; h[m]=.00007*(np.cos(T*q[:,0]/.0021)*np.cos(T*q[:,1]/.0021))+.00006*noise(P[m],900,1)+.00004*noise(P[m],2300)
    m=(mat==MI['webbing']); q=uv[m]; a=np.where(long[m],q[:,1],q[:,0]); b=np.where(long[m],q[:,0],q[:,1]); h[m]=.00013*np.cos(T*a/.0026)*(1+.3*np.cos(T*b/.0032))+.00003*noise(P[m],1500)
    m=(mat==MI['velcro']); h[m]=.00016*noise(P[m],1700)+.00012*noise(P[m],3300)
    m=(mat==MI['cloth']); q=uv[m]; h[m]=.000045*np.cos(T*(q[:,0]+q[:,1]*.8)/.0023)+.00010*noise(P[m],800,1)+.00005*noise(P[m],2500)
    m=(mat==MI['polymer'])|(mat==MI['rubber']); h[m]=.000035*noise(P[m],1700)+.00004*noise(P[m],500)
    return h
LIN=lambda im: np.where(im<=.04045,im/12.92,((im+.055)/1.055)**2.4)
def sh(n):
    x,y,z=n[...,0],n[...,1],n[...,2]; return np.stack([np.ones_like(x),x,y,z,x*y,y*z,3*z*z-1,x*z,x*x-y*y],-1)
def lift(view,own,dense,groups):
    """what the cloth itself looks like: the sheet with its studio light divided out, plus the relief that light revealed"""
    H,W=view.H,view.W; hit=view.id>=0; ys,xs=np.nonzero(hit); t=view.id[ys,xs]; ow=view.owner[t]; st=np.r_[0,np.cumsum([len(p.t) for p in view.pieces])]; gi={g:i for i,g in enumerate(groups)}
    key=np.full((H,W),-1); NV=np.zeros((H,W,3),'f4'); NV[...]=view.fwd
    for g in groups:
        for i in [i for i,p in enumerate(view.pieces) if p.group==g]:
            m=ow==i
            if not m.any(): continue
            p=view.pieces[i]; f=p.t[t[m]-st[i]]; c=view.pix(p.pose); a,b_,c_=c[f[:,0]],c[f[:,1]],c[f[:,2]]; q=np.c_[xs[m]+.5,ys[m]+.5]; cr=lambda u,v:u[:,0]*v[:,1]-u[:,1]*v[:,0]; d=cr(b_-a,c_-a); w1=cr(q-a,c_-a)/d; w2=cr(b_-a,q-a)/d; w=np.c_[1-w1-w2,w1,w2]
            P=(p.v[f]*w[...,None]).sum(1); N=(p.n[f]*w[...,None]).sum(1); N/=np.linalg.norm(N,axis=1,keepdims=True)+1e-9; D=dense[g]
            nq=np.einsum('vij,vj->vi',p.mx,p.n); nq=(nq[f]*w[...,None]).sum(1); NV[ys[m],xs[m]]=nq/(np.linalg.norm(nq,axis=1,keepdims=True)+1e-9)
            if isinstance(D,dict) or g in('shirt','pants'): cat=np.zeros(len(P),int)
            else:
                if (g,'s') not in lift.c: V,T_,_,mt,_,_=merge(D); lift.c[g,'s']=(scene(V,T_),mt)
                S,mt=lift.c[g,'s']; pid,_=cast(S,P+N*.0085,-N,.02); mk=mt[np.maximum(pid,0)]//4; ti=mt[np.maximum(pid,0)]%4; cat=np.select([pid<0,np.isin(mk,[MI['polymer'],MI['steel'],MI['metal']]),mk==MI['rubber'],mk==MI['velcro'],np.isin(mk,[MI['red'],MI['brass']]),(mk==MI['webbing'])&(ti==2)],[0,1,2,3,4,5],0)
            key[ys[m],xs[m]]=gi[g]*8+cat
    q=SC; blur=lambda a,s_: cv2.resize(cv2.GaussianBlur(cv2.resize(a,None,fx=.25,fy=.25,interpolation=cv2.INTER_AREA),(0,0),s_/4),(W,H),interpolation=cv2.INTER_LINEAR) if s_>14 else cv2.GaussianBlur(a,(0,0),s_)
    L=np.maximum(view.warp,.0008).astype('f4'); MAT=key%8; GR=np.where(key>=0,key//8,-1); inside=(view.wmask>127); lw=np.array([.25,.6,.15],'f4')
    # relief: slope of the recovered depth, softly limited where one part steps over another
    r_=cv2.GaussianBlur(view.wrel,(0,0),.7*q); gx,gy=cv2.Sobel(r_,cv2.CV_32F,1,0,ksize=3)/8*PX,cv2.Sobel(r_,cv2.CV_32F,0,1,ksize=3)/8*PX; m=np.hypot(gx,gy); s0=np.median(m[inside&hit])*3.2; k=np.tanh(m/s0)/np.maximum(m,1e-6); gx,gy=gx*k,gy*k
    TL=view.right*(-gx)[...,None]+np.array([0,1.,0])*gy[...,None]; NN=NV+TL*.62; NN/=np.linalg.norm(NN,axis=2,keepdims=True); Y=sh(np.stack([NN@view.right,NN[...,1],NN@view.fwd],-1)).astype('f4')
    zz=cv2.morphologyEx(np.where(hit,view.z,-1e4).astype('f4'),cv2.MORPH_GRADIENT,np.ones((3,3)))>26*q; bd=(cv2.morphologyEx((GR+2).astype('f4'),cv2.MORPH_GRADIENT,np.ones((3,3)))>0); d1=cv2.distanceTransform((~bd).astype('u1'),cv2.DIST_L2,5); d2=cv2.distanceTransform(cv2.erode(inside.astype('u1'),np.ones((3,3))),cv2.DIST_L2,5); d3=cv2.distanceTransform((~zz).astype('u1'),cv2.DIST_L2,5)
    conf=ss(d1,1.*q,5.*q)*ss(d2,1.*q,6.*q)*ss(d3,.5*q,2.5*q)*hit
    R=np.zeros((H,W,3),'f4'); cl=np.isin(GR,[gi[g] for g in('shirt','pants','collar') if g in gi])
    for k in np.unique(key[key>=0]):
        kk=(key==k)&inside; n=kk.sum()
        if n<160: continue
        fitm=kk&(conf>.5); fitm=fitm if fitm.sum()>1500 else kk; I_=L[fitm]; Yk=Y[fitm]; w=np.ones(len(Yk),'f4'); mu=np.median(I_,0)
        nb=9 if len(Yk)>6000 else 4
        for _ in range(4):
            A=(Yk[:,:nb]*w[:,None]).T@Yk[:,:nb]+np.eye(nb)*len(Yk)*np.r_[1e-5,np.full(nb-1,.012)]; C=np.linalg.solve(A,(Yk[:,:nb]*w[:,None]).T@I_); e=np.abs((I_-Yk[:,:nb]@C)@lw)/max(1e-5,float(mu@lw)); w=1/(1+(e/.35)**2)
        sd_=np.maximum(Y[kk][:,:nb]@C,.22*mu); lg=np.log(L[kk]/sd_)
        R[kk]=lg-np.median(lg,0)
    # what is left at large scale is cast shadow and colour spill. fine scale is the material itself
    mk=((key>=0)&inside).astype('f4'); K3=[(R[...,c]*mk) for c in range(3)]
    def nb_(s_):
        out=np.zeros_like(R)
        for g in np.unique(GR[GR>=0]):
            m=(GR==g)&inside; mf=m.astype('f4'); b=np.maximum(blur(mf,s_),1e-3)
            for c in range(3): out[...,c][m]=(blur(R[...,c]*mf,s_)/b)[m]
        return out
    big=nb_(38.*q); mid=nb_(3.2*q); fine=R-mid; mid=mid-big; ml=(mid@lw)[...,None]; mc=mid-ml; fl=(fine@lw)[...,None]; fc=fine-fl; C3=cl[...,None]; warm=(MAT==4)[...,None]
    ml=np.where(ml<0,ml*np.where(C3,.46,.74),ml*np.where(C3,.16,.55)); out=fl*np.where(C3,.78,.95)+fc*.35+ml+mc*np.where(C3,.12,.22)+big*np.where(C3,.04,.10); out=np.where(warm,R,out)
    rb=R[...,0]-R[...,2]; conf=conf*np.where(cl,1-ss(np.abs(cv2.GaussianBlur(rb,(0,0),1.5*q)-np.median(rb[cl]) if cl.any() else rb*0),.25,.48),1.)
    view.R=np.clip(out,-1.2,.8).astype('f4'); view.conf=cv2.GaussianBlur(conf.astype('f4'),(0,0),1.*q); lum_=cv2.GaussianBlur(L@lw,(0,0),2.*q); md_=np.ones((H,W),'f4')
    for g in np.unique(GR[GR>=0]): md_[GR==g]=np.median(lum_[(GR==g)&inside]) if ((GR==g)&inside).any() else 1
    view.conf*=ss(lum_/md_,.10,.30).astype('f4'); view.zs=cv2.medianBlur(view.z.clip(-1800,1800).astype('f4'),5); view.tx,view.ty=gx.astype('f4'),gy.astype('f4'); return view
lift.c={}
MIRROR=('shirt','pants','collar','bootL','bootR','kneeL','kneeR','padL','padR')
def photo(views,Q,N,g):
    """(log colour ratio, normal tilt, weight) for posed points"""
    R=np.zeros((len(Q),3)); T=np.zeros((len(Q),3)); A=np.zeros(len(Q)); up=np.array([0,1.,0])
    def rd(M,p): n=len(p); k=-n%4096; a=np.pad(p[:,0]-.5,(0,k)).astype('f4').reshape(-1,4096); b=np.pad(p[:,1]-.5,(0,k)).astype('f4').reshape(-1,4096); o=cv2.remap(M,a,b,cv2.INTER_CUBIC if M.ndim==3 else cv2.INTER_LINEAR); return o.reshape(-1,*o.shape[2:])[:n]
    if not views or g not in ('shirt','pants','collar','vest','pack','kneeR','kneeL'): return R,T,A
    for mir_ in(0,1):
        if mir_ and g not in MIRROR: break
        s=np.array([-1,1,1]) if mir_ else np.ones(3); R1=np.zeros_like(R);T1=np.zeros_like(T);S1=np.zeros(len(Q));A1=np.zeros(len(Q))
        for v in views:
            q,n=Q*s,N*s; p=v.pix(q); z=PX*(q@v.fwd); dt=n@v.fwd; w=rd(v.conf,p)*ss(dt,.28,.62)*ss(z-rd(v.zs,p),-16.*SC,-7.*SC); k=w*np.maximum(dt,0)**3
            R1+=rd(v.R,p)*k[:,None]; T1+=((-rd(v.tx,p)*k)[:,None]*v.right+(rd(v.ty,p)*k)[:,None]*up)*s; S1+=k; A1=np.maximum(A1,w)
        S1=np.maximum(S1,1e-6)[:,None]; r=(1-A)*A1; R=R+(R1/S1)*r[:,None]; T=T+(T1/S1)*r[:,None]; A=A+r
    a=np.maximum(A,1e-6)[:,None]; return R/a,T/a,A
def fingertips(g,p,tri,b,P,n,base,c,rough):
    """Short glove fingers for the grey jacket. Paint in the bind-space
    frame of each digit, so creases and nail beds bend with its joints."""
    side='LeftHand' if g.endswith('L') else 'RightHand'
    across=J[side+'Index1']-J[side+'Pinky1']
    weights,names=p.jw
    for name in (('Index','Middle','Ring','Pinky') if g.endswith('L') else ('Index',)):
        finger=side+name
        w=weights[:,[names.index(finger+part) for part in ('2','3')]].sum(1)
        tip=(w[tri]*b).sum(1)
        keep=tip>.18
        a,end=J[finger+'2'],J[finger+'3']
        axis=(end-a)/np.linalg.norm(end-a)
        up=np.cross(across,axis)
        up*=np.sign(up[1])/np.linalg.norm(up)
        lateral=np.cross(up,axis)
        d,height,width=((P[keep]-end)@np.stack([axis,up,lateral]).T*1000).T
        length={'Index':30 if g.endswith('L') else 24.7,
                'Middle':27.7,'Ring':28.9,'Pinky':22.9}[name]
        # Follow the dorsal side. A narrow, pinker bed sits inside a
        # pale nail edge, with paired short creases at the last knuckle.
        nail_width=5.5 if name=='Pinky' else 6.6
        across_tip=width/nail_width
        along_tip=(d-.62*length)/(.275*length)
        boundary=(across_tip**4+along_tip**4)**.25
        dorsal=ss(height,1.,5.)
        nail=dorsal*ss(boundary,1.08,.92)
        edge=dorsal*np.exp(-((boundary-1.11)/.11)**2)
        joint=d+.046*width**2
        folds=np.exp(-((joint-.2)/.73)**2)+.55*np.exp(-((joint+2.6)/.62)**2)
        grain=noise(P[keep],960)
        skin=ss(tip[keep],.38,.49)
        border=np.exp(-((tip[keep]-.40)/.085)**2)
        flesh=srgb(155,99,77)*(1+.058*grain+.07*np.cos(width*.32))[:,None]
        flesh+=srgb(63,24,16)*np.exp(-(joint/7.8)**2)[:,None]
        ivory=ss(along_tip,.62,.86)*.38
        bed=srgb(174,123,105)+ivory[:,None]*srgb(163,154,136)
        flesh+=nail[:,None]*(bed-flesh)
        flesh*=(1-.31*folds-.37*edge-.27*border)[:,None]
        c[keep]+=skin[:,None]*(flesh-c[keep])
        rough[keep]+=skin*(.553+.029*grain-.15*nail-rough[keep])
        ridge=(.11*np.sin(3*joint)*folds-.073*along_tip*nail)[:,None]
        normal=base[keep]+ridge*axis-.096*(across_tip*nail)[:,None]*lateral
        n[keep]+=skin[:,None]*(normal-n[keep])
    n/=np.linalg.norm(n,axis=1,keepdims=True).clip(1e-8)


def bake(kind,res=4096,ao_res=2048,rays=24):
    t0=time.time(); pieces,dense,C=assemble(kind); pal=PAL[kind]; dk=dict(rook=.80,flux=.62,vale=.60,flint=.80,gray=.84)[kind]; lin={k:srgb(*v)*(dk if k=='belt' else 1)*TONE[kind][0 if k=='shirt' else 1 if k=='pants' else 2]*[.98,1.,1.06] for k,v in pal.items() if k not in('boot','camo')}
    own=[p for p in pieces if p.share is None]
    # rasterise
    tri=[];ref=[];
    for i,p in enumerate(own): tri.append(p.px[p.t]); ref.append(np.c_[np.full(len(p.t),i),np.arange(len(p.t))])
    tri=np.concatenate(tri)*res/4096; ref=np.concatenate(ref); ids=np.full(res*res,-1,'i4'); bc=np.zeros((res*res,2),'f4'); a=tri.astype('f4').reshape(-1,6).copy(); PF=lambda x,ty: x.ctypes.data_as(ctypes.POINTER(ty)); lib.rast(PF(a,ctypes.c_float),len(a),res,PF(ids,ctypes.c_int),PF(bc,ctypes.c_float))
    tex=np.nonzero(ids>=0)[0]; print('texels',len(tex)/res**2,round(time.time()-t0)); gp=ref[ids[tex],0]
    COL=np.zeros((res*res,3),'u1'); NRM=np.zeros((res*res,3),'u1'); NRM[:]=(128,128,255); RM=np.zeros((res*res,2),'u1'); RM[:,0]=200; POS=np.zeros((res*res,3),'f4'); WN=np.zeros((res*res,3),'f4'); HT=np.zeros(res*res,'f4'); FAB=np.zeros(res*res,'u1')
    for p in own:
        if p.n is None: p.n=normals(p.v,p.t)
    groups=list(dict.fromkeys(p.group for p in own)); enc=lambda l: np.where(l<=.0031308,l*12.92,1.055*np.clip(l,0,1)**(1/2.4)-.055)
    views=[]
    if kind=='gray':
        # No planar source projection over the open harness and jacket.
        for p in own:
            p.pose=p.v
            p.mx=np.broadcast_to(np.eye(3),(len(p.v),3,3))
    else:
        lift.c.clear()
        views=[lift(View(kind,sd,own,dict(kit.LM)),own,dense,groups) for sd in('front','back')]
        lift.c.clear()
    print('sheet',round(time.time()-t0))
    COV=np.zeros(res*res,'f4'); PIT=np.zeros(res*res,'f4')      # how deep in the armpit
    allV=[];allT=[];o=0
    for g in groups:
        idx=np.array([i for i,p in enumerate(own) if p.group==g]); sel=tex[np.isin(gp,idx)]; D=dense[g]
        for ck in np.array_split(sel,max(1,len(sel)//600000)):
            r=ref[ids[ck]]; b=np.c_[1-bc[ck].sum(1),bc[ck]].clip(-.2,1.2);
            # gather corners
            P3=np.zeros((len(ck),3,3));X3=np.zeros((len(ck),3));Mq=np.zeros((len(ck),3,3));N3=np.zeros((len(ck),3,3));U3=np.zeros((len(ck),3,2))
            for i in idx:
                m=r[:,0]==i
                if m.any(): f=own[i].t[r[m,1]]; P3[m]=own[i].v[f];N3[m]=own[i].n[f];U3[m]=own[i].px[f]/4096;bm=b[m];X3[m]=(own[i].pose[f]*bm[...,None]).sum(1);Mq[m]=np.einsum('nk,nkij->nij',bm,own[i].mx[f])
            P=(P3*b[...,None]).sum(1); Nn=(N3*b[...,None]).sum(1); Nn/=np.linalg.norm(Nn,axis=1,keepdims=True)
            # tangent frame exactly as the renderer derives it from position and uv
            q0,q1=P3[:,1]-P3[:,0],P3[:,2]-P3[:,0]; s0,s1=U3[:,1]-U3[:,0],U3[:,2]-U3[:,0]; q1p=np.cross(q1,Nn); q0p=np.cross(Nn,q0); Tg=q1p*s0[:,:1]+q0p*s1[:,:1]; Bt=q1p*s0[:,1:]+q0p*s1[:,1:]; dt=np.maximum((Tg**2).sum(1),(Bt**2).sum(1)); k=np.where(dt>0,1/np.sqrt(dt+1e-300),0)[:,None]; sg=np.sign(s0[:,0]*s1[:,1]-s0[:,1]*s1[:,0])[:,None]; Tg*=k*1.; Bt*=k*1.
            first=not hasattr(bake,'_c') or bake._c[0]!=(kind,g)
            if isinstance(D,dict): # sampled parts keep their authored maps
                import PIL.Image as I
                if first:
                    pm=D['mat']['pbrMetallicRoughness']; bake._c=((kind,g),[np.asarray(D['g'].teximg(x).convert('RGB')).astype('f4')/255 for x in (pm['baseColorTexture'],D['mat']['normalTexture'],pm['metallicRoughnessTexture'])])
                    allV.append(D['v']);allT.append(D['t']+o);o+=len(D['v'])
                # Geometry is identical. Carry xatlas's corner correspondence
                # directly through to the source triangle, including UV cuts.
                p=own[idx[0]]
                f=D['source'][p.t[r[:,1]]]
                w=b
                H_=P
                uv=(D['uv'][f]*w[...,None]).sum(1); hn=(D['n'][f]*w[...,None]).sum(1); hn/=np.linalg.norm(hn,axis=1,keepdims=True)+1e-9
                samp=lambda A: cv2.remap(A,(uv[:,0]%1*A.shape[1]-.5).astype('f4').reshape(-1,1024*4)[:] if 0 else np.pad((uv[:,0]%1*A.shape[1]-.5).astype('f4'),(0,-len(uv)%4096)).reshape(-1,4096),np.pad((uv[:,1]%1*A.shape[0]-.5).astype('f4'),(0,-len(uv)%4096)).reshape(-1,4096),cv2.INTER_LINEAR,borderMode=cv2.BORDER_WRAP).reshape(-1,3)[:len(uv)]
                c0,n0,m0=[samp(A) for A in bake._c[1]]; n0=n0*2-1
                e1,e2=D['v'][f[:,1]]-D['v'][f[:,0]],D['v'][f[:,2]]-D['v'][f[:,0]]; a0,a1=D['uv'][f[:,1]]-D['uv'][f[:,0]],D['uv'][f[:,2]]-D['uv'][f[:,0]]; dd=(a0[:,0]*a1[:,1]-a0[:,1]*a1[:,0]); dd=np.where(np.abs(dd)<1e-12,1e-12,dd)[:,None]; Tu=(e1*a1[:,1:]-e2*a0[:,1:])/dd; Tv=(e2*a0[:,:1]-e1*a1[:,:1])/dd; Tu-=hn*(Tu*hn).sum(1,keepdims=True); Tv-=hn*(Tv*hn).sum(1,keepdims=True); Tu/=np.linalg.norm(Tu,axis=1,keepdims=True)+1e-12; Tv/=np.linalg.norm(Tv,axis=1,keepdims=True)+1e-12
                n=Tu*n0[:,:1]-Tv*n0[:,1:2]+hn*n0[:,2:]; n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-9
                c=np.where(c0<=.04045,c0/12.92,((c0+.055)/1.055)**2.4);
                if 'boot' in g:
                    lum=c.mean(1,keepdims=True)
                    c=srgb(*BOOT[kind])*np.clip(lum/np.median(lum),.23,3.8)**.84
                    grain=noise(P,1500)+.42*noise(P,330)
                    toe=ss(P[:,2],.067,.142)
                    heel=ss(P[:,2],-.093,-.142)
                    dust=ss(P[:,1]+.014*noise(P,67,1),.115,.036)
                    wear=(.005+.030*toe+.021*heel+.052*dust)*(.90+.20*grain+.21*noise(P,92))
                    wear=wear.clip(0,.39)*(.45 if kind=='flux' else 1.)
                    c=c*(1-wear[:,None])+srgb(101,86,68)*wear[:,None]
                    c*=1+(.04*grain+.14*ss(grain,1.,1.9))[:,None]
                    # The creased shaft and worn suede toe carry a broad
                    # sheen. Let the binding catch the edge highlight.
                    ro=np.clip(.49+.28*m0[:,1]+.038*grain+.073*dust+.037*toe,.54,.87)
                    if kind=='flint': ro=np.maximum(ro,.78)
                    # Keep the original folds high on the shaft, but cut
                    # the entire lower boot from one leather. Old diagonal
                    # reinforcement lines must not cross the new quarters.
                    f=np.maximum(ss(P[:,2],-.040,.054),ss(P[:,1],.165,.108))
                    f=np.maximum(f,ss(-P[:,2],.104,.126))
                    leather=srgb(*BOOT[kind])*(.62 if kind!='flint' else .94)
                    scuff=ss(grain+.62*noise(P,380,1)+.52*noise(P,94),.86,2.52)
                    abrasion=(.030*toe+.024*heel+.016*dust)*(.12+scuff)
                    leather=leather*(1+.055*grain+.051*noise(P,167))[:,None]
                    leather=leather+srgb(127,104,75)*abrasion[:,None]
                    c+=f[:,None]*(leather-c)
                    # Break up the highlight with grain in the tangent
                    # plane. Map the scuffs in bind space across UV cuts.
                    grain_n=np.column_stack([noise(P,1040,off=i) for i in (0.,7.,13.)])
                    grain_n-=hn*(hn*grain_n).sum(1,keepdims=True)
                    n+=(hn+.030*grain_n-n)*f[:,None]
                    n/=np.linalg.norm(n,axis=1,keepdims=True).clip(1e-8)
                    finish=(.83 if kind=='flint' else .765)+.022*grain+.033*scuff
                    ro+=f*(finish-ro)
                    n,c,ro=footwear.overlays(kind,P,n,c,ro)
                elif g.startswith('stowed'):
                    c=c.clip(.002,.30)
                    c=(.18*c+.82*c.mean(1,keepdims=True))*np.array([.56,.58,.60])
                    ro=m0[:,1].clip(.56,.78)
                else:
                    lum=c.mean(1,keepdims=True)
                    c=np.clip(lum*1.15,0,.11)*np.array([.98,1.,1.03])
                    ro=np.clip(.35+.6*m0[:,1],.42,.9)
                    if kind=='gray' and g.startswith('glove'):
                        fingertips(g,p,p.t[r[:,1]],b,P,n,hn,c,ro)
                me=m0[:,2]*.08 if g.startswith('stowed') else np.zeros(len(c)); HN=n
            else:
                if first:
                    if g in('shirt','pants'):
                        d=D[0]; hv,ht,hu=d['x'],d['t'],d['uv']; hm=np.array([MI['cloth'],MI['velcro'],MI['polymer']])[d['mat'][ht].max(1)]*4; hs=d['st']; hid=np.zeros(len(ht),int); lg=np.ones(len(ht),bool)
                    else:
                        hv,ht,hu,hm,hs,hid=merge(D); lg=np.concatenate([np.full(len(m.t),np.ptp(m.uv[:,0])>=np.ptp(m.uv[:,1])) for m in D])
                    hn_=normals(hv,ht); E,_,_=edges(ht) if g not in('shirt','pants') else (None,)*3
                    # signed curvature for edge wear
                    if E is not None: Lp=np.zeros_like(hv); dg=np.bincount(E.ravel(),minlength=len(hv)); np.add.at(Lp,E[:,0],hv[E[:,1]]-hv[E[:,0]]); np.add.at(Lp,E[:,1],hv[E[:,0]]-hv[E[:,1]]); cu=-(Lp*hn_).sum(1)/np.maximum(dg,1);
                    else: cu=np.zeros(len(hv))
                    bake._c=((kind,g),(hv,ht,hu,hm,hs,hid,lg,hn_,cu)); bake._t=scene(hv,ht); allV.append(hv);allT.append(ht+o);o+=len(hv)
                hv,ht,hu,hm,hs,hid,lg,hn_,cu=bake._c[1]; S=bake._t; c_in=.011 if g not in('shirt','pants') else .014; out_=.0085 if g not in('shirt','pants') else .011
                fn=np.cross(hv[ht[:,1]]-hv[ht[:,0]],hv[ht[:,2]]-hv[ht[:,0]]); pid=np.full(len(P),-1); org=P+Nn*out_; left=np.full(len(P),out_+c_in); act=np.arange(len(P)); pos=P.copy()
                for _ in range(4):
                    if not len(act): break
                    i_,tf=cast(S,org[act],-Nn[act],1.); ok=(i_>=0)&(tf<left[act]); act,i_,tf=act[ok],i_[ok],tf[ok]; front=(fn[i_]*Nn[act]).sum(1)>-1e-12*0
                    q=org[act]-Nn[act]*tf[:,None]; pid[act[front]]=i_[front]; pos[act[front]]=q[front]; act2=act[~front]; org[act2]=q[~front]-Nn[act2]*2e-5; left[act2]-=tf[~front]; act=act2
                miss=pid<0
                if miss.any():
                    from scipy.spatial import cKDTree
                    if first or not hasattr(bake,'_k') or bake._k[0]!=(kind,g): bake._k=((kind,g),cKDTree(hv[ht].mean(1)))
                    pid[miss]=bake._k[1].query(P[miss],workers=2)[1]
                f=ht[pid]; w=trimesh.triangles.points_to_barycentric(hv[f],pos).clip(0,1); w/=w.sum(1,keepdims=True)+1e-9
                hn=(hn_[f]*w[...,None]).sum(1); hn/=np.linalg.norm(hn,axis=1,keepdims=True)+1e-9; uv=(hu[f]*w[...,None]).sum(1); st=(hs[f]*w).sum(1); cur=(cu[f]*w).sum(1); mt=hm[pid]//4; ti=hm[pid]%4; lo_=lg[pid]
                # micro relief
                e1,e2=hv[f[:,1]]-hv[f[:,0]],hv[f[:,2]]-hv[f[:,0]]; a0,a1=hu[f[:,1]]-hu[f[:,0]],hu[f[:,2]]-hu[f[:,0]]; dd=(a0[:,0]*a1[:,1]-a0[:,1]*a1[:,0]); rt=np.maximum(np.linalg.norm(a0,axis=1),np.linalg.norm(a1,axis=1))/np.maximum(np.maximum(np.linalg.norm(e1,axis=1),np.linalg.norm(e2,axis=1)),1e-9); ar=np.abs(dd)/np.maximum(np.linalg.norm(np.cross(e1,e2),axis=1),1e-14); bad=(np.abs(dd)<1e-13)|(rt>3.5)|(ar<.12); dd=np.where(bad,1,dd)[:,None]; Tu=(e1*a1[:,1:]-e2*a0[:,1:])/dd; Tv=(e2*a0[:,:1]-e1*a1[:,:1])/dd; Tu[bad]=0;Tv[bad]=0
                lu,lv=np.linalg.norm(Tu,axis=1,keepdims=True).clip(.3,3),np.linalg.norm(Tv,axis=1,keepdims=True).clip(.3,3); e=.0003
                def hh(uv_,P_,st_=None):
                    h=height(mt,uv_,P_,lo_); return h
                h0=hh(uv,pos); hu1=hh(uv+[e,0],pos+Tu/lu**2*e*lu); hv1=hh(uv+[0,e],pos+Tv/lv**2*e*lv); n=hn-(hu1-h0)[:,None]/e*Tu/lu**2-(hv1-h0)[:,None]/e*Tv/lv**2
                # stitches: dashes along the seam offset
                al=np.where(mt==MI['cloth'],uv[:,1]+uv[:,0],uv[:,0]+uv[:,1]); fab=(mt==MI['cloth'])|(mt==MI['cordura'])|(mt==MI['webbing']); th=np.exp(-(st/.00055)**2)*fab*ss(np.abs((al/.0042)%1-.5),.46,.30); groove=np.exp(-(st/.0014)**2)*fab
                n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-9
                # colour
                c=np.zeros((len(P),3)); dark_=g=='lining'; base={'cloth':lin['shirt'] if g in('shirt','collar') else lin['pants'],'cordura':lin['belt'] if g in('belt',) else lin['gear'],'webbing':lin['belt'] if g=='belt' else lin['web'],'velcro':lin['velcro'],'polymer':srgb(31,32,34),'rubber':lin['pad'] if 'knee' in g else srgb(34,35,36),'metal':srgb(90,90,92),'steel':srgb(120,121,124),'red':srgb(116,20,18),'brass':srgb(104,80,46)}
                ro=np.full(len(P),.85); me=np.zeros(len(P))
                for k_,v_ in base.items(): c[mt==MI[k_]]=v_
                c[(mt==MI['webbing'])&(ti==1)]=srgb(38,38,37); c[(mt==MI['webbing'])&(ti==2)]=lin['strap']; c[(mt==MI['polymer'])&(ti==1)]=lin['hols']; c[(mt==MI['cordura'])&(ti==1)]=srgb(43,44,46); c[(mt==MI['velcro'])&(ti==1)]=lin['gear']*.78; id_=np.modf(np.sin(hid[pid]*12.9898+3.1)*43758.5453)[0]; soft=np.isin(mt,[MI['cloth'],MI['cordura'],MI['webbing'],MI['velcro']])
                c[mt==MI['glass']]=srgb(21,27,32)
                c[(mt==MI['polymer'])&(ti==3)]=srgb(6,7,8)
                if g.startswith(('sleeve','cuff')) or (kind=='gray' and g=='vest'):
                    c[mt==MI['cloth']]=lin['shirt']
                if g.startswith('gauntlet'):
                    c[:]=srgb(22,23,24)
                if g.startswith('laces'):
                    c[mt==MI['leather']]=srgb(*BOOT[kind])*(1.65 if kind=='flint' else .75)
                    c[mt==MI['steel']]=srgb(73,71,63)
                if g.startswith('sole'):
                    c[:]=srgb(*( (52,46,36) if kind=='flint' else (24,23,22) ))
                    c[ti==2]*=1.32
                    c[ti==1]=srgb(*BOOT[kind])*1.34
                    c[ti==0]*=.34
                if dark_: c*=.30
                flat=c.copy(); rp,tp,cov=photo(views,X3+np.einsum('nij,nj->ni',Mq,pos-P),(lambda z:z/(np.linalg.norm(z,axis=1,keepdims=True)+1e-9))(np.einsum('nij,nj->ni',Mq,Nn)),g)
                if g=='shirt': cov=cov*(1-.75*ss(pos[:,1],1.10,1.06)*(np.abs(pos[:,0])<.24))   # shade under the pouches is the renderer's job
                if g in('shirt','collar'): cov=cov*(1-ss(pos[:,1],1.44,1.47)*(pos[:,2]<-.05)*(np.abs(pos[:,0])<.12))
                if g=='shirt': q_=np.c_[np.abs(pos[:,0])-.250,pos[:,1]-1.285,pos[:,2]+.030]; ap=ss(np.linalg.norm(q_*[.72,1,.62],axis=1),.055,.105); PIT[ck]=1-ap; cov=cov*ap      # nothing in the sheets shows the armpit
                # A frontal photo cannot describe the side of a sleeve, or
                # details already modelled on a cartridge or a pouch flap.
                if g=='shirt':
                    arm_x=np.abs(pos[:,0])
                    cov *= 1-ss(arm_x,.145,.225)*(1-ss(arm_x,.460,.570))
                if g=='pants':
                    # The pockets and return seams are modelled on the leg.
                    # Suppress the false outlines from the two flat projections.
                    cov *= .28*ss(pos[:,1],.32,.56)*ss(pos[:,1],.64,.58)
                if g=='vest':
                    cov *= .12+.72*ss(pos[:,1],1.275,1.34)*(1-ss(np.abs(pos[:,0]),.085,.15))
                    if kind=='vale':
                        hook=np.hypot(pos[:,0]+.020,pos[:,1]-1.352)
                        cov *= ss(hook,.047,.07)
                    if kind=='flint': cov *= 1-ss(pos[:,2],.155,.17)
                # Keep the sheet's fabric variation without a second offset
                # buckle or sewn straps projected over the sculpted details.
                if g=='pack': cov *= .12
                if g.startswith('pad'):
                    # The guard is a curved laminate. The shot from the
                    # front has a foreshortened patch and a strap shadow
                    # already present in the model. Keep the weave local.
                    cov[:]=0
                if kind=='rook' and g.startswith('knee'):
                    # The metal inserts and flutes are on the mould itself.
                    cov[:]=0
                if kind!='gray' and g.startswith('sleeve'):
                    c[mt==MI['velcro']]=lin['shirt']*.72
                COV[ck]=cov
                if pal['camo'] and g.startswith('pad'):
                    main=mt==MI['cordura']
                    c[main]*=tailor.guard_dye(uv[main])[:,None]*[.96,1.01,1.17]
                    c[mt==MI['velcro']]*=[.71,.78,1.]
                    c[(mt==MI['webbing'])&(ti==0)]*=.58
                elif pal['camo'] and g in ('shirt','pants'):
                    # The rolled sleeves have a smaller, crosswise print.
                    # Sample the original pattern to keep it locked across
                    # UV islands as the folds gather above the wrist.
                    pattern=(D[0]['v'][f]*w[...,None]).sum(1)
                    if g=='shirt':
                        u,along,side,_=tailor.armp(pattern)
                        pattern=np.c_[u,along*1.63+u*.36,side*.138]
                    else:
                        pattern=pattern*[.69,1.37,.96]
                    k=noise(pattern,34,off=3.)
                    k2=noise(pattern,53,off=7.)
                    swatch=.39*ss(k,.29,.38)-.33*ss(-k,.35,.46)+.21*ss(k2,.52,.63)
                    strength=.71*ss(abs(pos[:,0]),.187,.256) if g=='shirt' else .43
                    c*=1+(swatch*strength*(mt==MI['cloth']))[:,None]
                big=fbm(pos,14,3.); fine=noise(pos,1300)+.6*noise(pos,520,1); c*=(1+soft*(.02*big+.030*fine)+.10*(id_-.5)*soft*(g not in('shirt','pants')))[:,None]
                c[mt==MI['velcro']]*=(1+.12*np.clip(noise(pos[mt==MI['velcro']],1500),-1.5,1.5))[:,None]
                # wear: lifted edges bleach and fray, hard parts polish
                edge=ss(cur,.00012,.0007)*(.6+.4*noise(pos,300)); c*=(1+soft*edge*.42+(~soft)*edge*.9)[:,None]; ro=np.where(mt==MI['polymer'],.50+.05*fine-.10*edge,ro); ro=np.where(mt==MI['rubber'],.70+.04*fine-.10*edge,ro); ro=np.where(mt==MI['red'],.36,ro)
                for k_ in('steel','brass','metal'): z=mt==MI[k_]; me[z]=.85; ro[z]=.36+.06*fine[z]
                ro=np.where(mt==MI['cloth'],.74+.02*fine,ro); ro=np.where(mt==MI['cordura'],.76+.03*fine,ro); ro=np.where(mt==MI['webbing'],.68+.03*fine,ro); ro=np.where(mt==MI['velcro'],.96,ro)
                ro[mt==MI['glass']]=.105
                c*=(1-.22*groove+.50*th)[:,None]
                scr=(~soft)*(mt!=MI['glass'])*ss(noise(pos*[1,.16,1],1500),1.9,2.6); c+=scr[:,None]*.05;
                # ground dust climbs the trousers and the front of the knees
                du=(soft|(mt==MI['rubber']))*(.23 if g.startswith('sole') else .32 if g=='pants' else 1.)*(ss(pos[:,1]+.05*noise(pos,40,1),.62,.22)*.26+.05*ss(big,.4,1.4)*(mt!=MI['cloth'])); c=c*(1-du[:,None])+srgb(112,100,82)*du[:,None]*.75
                # where the sheet saw this surface, its own detail takes over; the drape stays in the shape, softened
                hard=np.isin(mt,[MI['polymer'],MI['rubber'],MI['metal'],MI['steel']]); cp=flat*np.exp(rp*np.where(hard,.75,1.)[:,None])*(1+soft*.030*fine)[:,None]; c=c*(1-cov[:,None])+cp*cov[:,None]
                keep=np.where(mt==MI['cloth'],1-.82*cov,1-.72*cov)[:,None]; fine_n=(n-hn)*(1-.35*cov)[:,None]; n=Nn*(1-keep)+hn*keep+fine_n+np.einsum('nji,nj->ni',Mq,tp)*(np.where(mt==MI['cloth'],.80,np.where(hard,.60,.78))*cov)[:,None]; n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-9
                if kind=='rook' and g.startswith('knee'):
                    c[mt==MI['rubber']]*=.64
                    c[mt==MI['metal']]*=.73
                    ro[mt==MI['rubber']]*=.85
                if g=='pants':
                    scale=.58+.24*ss(pos[:,1],.72,.47)
                    n=Nn+(n-Nn)*scale[:,None]
                    n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-9
                if g=='shirt':
                    strength=.22+(.41 if kind=='gray' else .64)*ap
                    if kind=='gray':
                        strength*=1-.44*ss(-pos[:,2],.05,.10)*ss(pos[:,1],1.42,1.33)
                    n=Nn+(n-Nn)*strength[:,None]
                    n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-9
                if g in ('pants','shirt'):
                    pattern=(D[0]['v'][f]*w[...,None]).sum(1)
                    tailor.topstitch(kind,g,pattern,n,c)
                HN=n; H_=pos; HT[ck]=((pos-P)*Nn).sum(1)+h0*1.5+th*.0004-groove*.0005; FAB[ck]=np.where(soft,1,2)
            POS[ck]=H_; WN[ck]=hn
            # express in the shading frame
            A=np.stack([Tg,Bt,Nn],2); det=np.linalg.det(A); A[np.abs(det)<1e-6]=np.eye(3); xyz=np.linalg.solve(A,HN[...,None])[...,0].astype('f4'); xyz[np.abs(det)<1e-6]=[0,0,1]; xyz[:,2]=np.maximum(xyz[:,2],.12); xyz/=np.linalg.norm(xyz,axis=1,keepdims=True)
            xyz[:,1]*=-1   # glTF stores +Y up while v runs down
            NRM[ck]=np.clip((xyz*.5+.5)*255+.5,0,255); COL[ck]=np.clip(enc(c)*255+.5,0,255); RM[ck,0]=np.clip(ro*255,0,255); RM[ck,1]=np.clip(me*255,0,255)
        print(' ',g,len(sel),round(time.time()-t0))
    # ambient occlusion: short range for creases, long range for body contact
    g_,HP=load('swat-remastered'); hd=[q for q in HP if q['name']=='HeadGear.001']; hz=np.load(WORK+'hood.npz'); allV.append(hz['pos']); allT.append(hz['tri']+o); o+=len(hz['pos'])
    from body import J0,HEAD
    for q in hd: allV.append(J['Head']+(q['pos']-J0['Head'])*HEAD);allT.append(q['tri']+o);o+=len(q['pos'])
    AV,AT=np.concatenate(allV),np.concatenate(allT); S=scene(AV,AT); st=res//ao_res; mask=(ids.reshape(res,res)[st//2::st,st//2::st]>=0); Pp=POS.reshape(res,res,3)[st//2::st,st//2::st][mask]; Nq=WN.reshape(res,res,3)[st//2::st,st//2::st][mask]; rng=np.random.default_rng(1); acc=np.zeros(len(Pp));
    for i in range(rays):
        z=2*((i+.5)/rays)-1; ph=i*2.399963+rng.random(len(Pp))*6.283; d=np.stack([np.sqrt(1-z*z)*np.cos(ph),np.sqrt(1-z*z)*np.sin(ph),np.full(len(Pp),z)],1)+Nq*1.0005; d/=np.linalg.norm(d,axis=1,keepdims=True); far=.02 if i%3==0 else (.07 if i%3==1 else .22)
        pid,tf=cast(S,Pp+Nq*.0007,d,far); acc+=(pid>=0)*(1-.35*(tf/far).clip(0,1))
    ao=np.zeros((ao_res,ao_res),'f4'); ao[mask]=1-acc/rays; print('ao',round(time.time()-t0),len(Pp))
    # fill gutters
    def fill(A,m):
        d,l=cv2.distanceTransformWithLabels((~m).astype('u1'),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL); lut=np.zeros(l.max()+1,int); lut[l[m]]=np.nonzero(m.ravel())[0]; k=lut[l]; return A.reshape(-1,*A.shape[2:])[k]
    M_=(ids>=0).reshape(res,res); COL=fill(COL.reshape(res,res,3),M_); NRM=fill(NRM.reshape(res,res,3),M_); RM=fill(RM.reshape(res,res,2),M_); ao=fill(ao,mask); ao=cv2.bilateralFilter(ao,5,.15,1.5)
    # height step shading: dark lines tucked under every strap, seam and flap, light on the lifted edge
    MF=M_.astype('f4'); HM=HT.reshape(res,res)*MF; step=np.zeros((res,res),'f4'); px=res/4096
    CL=np.isin(gpm:=np.where(ids>=0,ref[np.maximum(ids,0),0],-1),[i for i,p in enumerate(own) if p.group in('shirt','pants')]).reshape(res,res)
    for sg_,k_ in((2.2,.80),(6.,.70)):
        b_=cv2.GaussianBlur(HM,(0,0),sg_*px)/np.maximum(cv2.GaussianBlur(MF,(0,0),sg_*px),1e-3); dv=HM-b_; dv=np.sign(dv)*np.maximum(np.abs(dv)-np.where(CL,.00016,.00022),0); step+=k_*np.where(CL,.32,1.)*np.clip(dv/.0010,-1.3,.8)
    step*=(FAB.reshape(res,res)>0); step=fill(step,M_); shade=np.where(step<0,np.exp(step*.62),1+step*.16)
    a4=cv2.resize(ao,(res,res),interpolation=cv2.INTER_LINEAR); pit=cv2.GaussianBlur(fill(PIT.reshape(res,res),M_),(0,0),2.); a4=a4+(np.maximum(a4,.86)-a4)*pit; shade=shade+(1-shade)*pit; CV=cv2.GaussianBlur(fill(COV.reshape(res,res),M_),(0,0),1.2); C_=COL.astype('f4')*((1-.58*(1-.62*CV)*(1-a4)**.9)*(shade**(1-.75*CV)))[...,None]   # creases hold grime
    # A wrinkle already casts a shadow via its normal map. Keep that
    # shading responsive to the light instead of staining the cloth black.
    fabric=fill(CL,M_)
    direct=.25*(1-a4)
    d=np.where(fabric,(.98-direct)*(shade**.25),1.)
    C_[fabric]=COL[fabric].astype('f4')*d[fabric,None]
    a4[fabric]=.36+.64*a4[fabric]
    shade[fabric]=.75+.25*shade[fabric]
    COL=np.clip(C_,0,255).astype('u1')
    np.savez_compressed if 0 else None
    cv2.imwrite(f'{WORK}{kind}_color.png',COL[...,::-1],[cv2.IMWRITE_PNG_COMPRESSION,1]); cv2.imwrite(f'{WORK}{kind}_normal.png',NRM[...,::-1],[cv2.IMWRITE_PNG_COMPRESSION,1])
    orm=np.dstack([np.clip(a4*np.minimum(1,shade)*255,0,255),RM[...,0],RM[...,1]]).astype('u1'); cv2.imwrite(f'{WORK}{kind}_orm.png',orm[...,::-1],[cv2.IMWRITE_PNG_COMPRESSION,1])
    import pickle; pickle.dump([dict(v=p.v,t=p.t,n=p.n if p.n is not None else normals(p.v,p.t),px=p.px/4096,w=p.w,jw=getattr(p,'jw',None),group=p.group,surface=getattr(p,'surface','cloth')) for p in pieces],open(f'{WORK}{kind}_mesh.pkl','wb')); print('done',round(time.time()-t0))
if __name__=='__main__':
    for k in sys.argv[2:] or ['rook']: bake(k,int(sys.argv[1]),int(sys.argv[1])//2)
