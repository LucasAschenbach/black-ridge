"""Solve joint weights so cloth keeps its size in the poses the game uses.
Each pose gets an as-rigid-as-possible target. One set of weights is then fitted to all of them."""
from paths import HERE, RIDGE, WORK, native
import json, numpy as np, scipy.sparse as sp, zlib, os
from scipy.sparse.linalg import splu
from scipy.optimize import minimize
from body import J, K, lift, lifted
HELP={'Left_Shoulder_Half':('LeftShoulder','LeftArm'),'Right_Shoulder_Half':('RightShoulder','RightArm'),'Left_Hip_Half':('Hips','LeftUpLeg'),'Right_Hip_Half':('Hips','RightUpLeg'),
 'Left_Elbow_Pads':('LeftArm','LeftForeArm'),'Right_Elbow_Pads':('RightArm','RightForeArm'),'Left_Knee_Pads':('LeftUpLeg','LeftLeg'),'Right_Knee_Pads':('RightUpLeg','RightLeg')}
def half(Ra,Rb):
    """rotation halfway from Ra to Rb"""
    R=Ra.T@Rb; an=np.arccos(np.clip((np.trace(R)-1)/2,-1,1));
    if an<1e-6: return Ra
    ax=np.array([R[2,1]-R[1,2],R[0,2]-R[2,0],R[1,0]-R[0,1]])/(2*np.sin(an)); an/=2; k=np.array([[0,-ax[2],ax[1]],[ax[2],0,-ax[0]],[-ax[1],ax[0],0]]); return Ra@(np.eye(3)+np.sin(an)*k+(1-np.cos(an))*k@k)
def helpers(M):
    for h,(a,b) in HELP.items():
        R=half(M[a][:3,:3],M[b][:3,:3]); p=J[b]; X=np.eye(4); X[:3,:3]=R; X[:3,3]=M[b][:3,:3]@p+M[b][:3,3]-R@p; M[h]=X
    return M
def poses(names=None):
    d=json.load(open(HERE/'poses.json')); out={}
    for k,v in d.items():
        if names and k not in names: continue
        M={}
        for b,e in v.items():
            A=np.array(e,float).reshape(4,4).T; s=np.cbrt(np.linalg.det(A[:3,:3])); X=np.eye(4); X[:3,:3]=A[:3,:3]/s; X[:3,3]=A[:3,3]/(s*1e6/K); M[b]=X@np.linalg.inv(lift(lifted(b))) if lifted(b) else X
        for S_ in('Left','Right'):      # the rig may have been re-proportioned since the poses were recorded
            par=S_+'Shoulder'
            for b in(S_+'Arm',S_+'ForeArm',S_+'Hand'): p=J[b]; M[b][:3,3]=M[par][:3,:3]@p+M[par][:3,3]-M[b][:3,:3]@p; par=b
        out[k]=helpers(M)
    return out
def simplex(V):
    """row-wise projection on the probability simplex"""
    n=V.shape[1]; U=-np.sort(-V,1); c=np.cumsum(U,1)-1; i=np.arange(1,n+1); r=(U-c/i>0).sum(1); th=c[np.arange(len(V)),r-1]/r; return np.maximum(V-th[:,None],0)
def fit(P,T,W0,bones,handle,soft=.04,reg=4e-5,smooth=.35,pnames=None,verbose=''):
    """P rest positions, T triangles (welded), W0 first guess, handle 0..1 how strictly a vertex follows its first guess"""
    PS=poses(pnames); n=len(P); E=np.unique(np.sort(np.concatenate([T[:,[0,1]],T[:,[1,2]],T[:,[2,0]]]),1),axis=0)
    # cotangent weights
    c=np.zeros(0); I=[];Jx=[];Cw=[]
    for a,b,o in((0,1,2),(1,2,0),(2,0,1)):
        u=P[T[:,a]]-P[T[:,o]]; v=P[T[:,b]]-P[T[:,o]]; ct=.5*(u*v).sum(1)/np.maximum(np.linalg.norm(np.cross(u,v),axis=1),1e-9); I.append(T[:,a]);Jx.append(T[:,b]);Cw.append(ct.clip(.05,3))
    G=sp.coo_matrix((np.concatenate(Cw),(np.concatenate(I),np.concatenate(Jx))),shape=(n,n)); G=(G+G.T).tocoo(); i,j,w=G.row,G.col,G.data; L=sp.diags(np.asarray(sp.csr_matrix(G).sum(1)).ravel())-sp.csr_matrix(G)
    h=soft+60*handle**2; lu=splu((L+sp.diags(h)).tocsc()); e0=P[i]-P[j]; X=[];MM=[]
    Ph=np.c_[P,np.ones(n)]
    for k,M in PS.items():
        A=np.stack([M[b][:3] for b in bones]); B=np.einsum('bij,vj->vbi',A,Ph); x0=np.einsum('vb,vbi->vi',W0,B); x=x0.copy()
        for _ in range(28):
            S=np.zeros((n,3,3)); np.add.at(S,i,(w[:,None]*(x[i]-x[j]))[:,:,None]*e0[:,None,:]); U,_,Vt=np.linalg.svd(S); d=np.sign(np.linalg.det(U@Vt)); U[:,:,2]*=d[:,None]; R=U@Vt
            r=.5*w[:,None]*np.einsum('nij,nj->ni',R[i]+R[j],e0); b=np.zeros((n,3)); np.add.at(b,i,r); x=lu.solve(b+h[:,None]*x0)
        X.append(x); MM.append(B)
    B=np.stack(MM,1); X=np.stack(X,1)            # v,pose,bone,3
    A=np.einsum('vpbi,vpci->vbc',B,B); b=np.einsum('vpbi,vpi->vb',B,X);
    A0=A.copy(); nb=len(bones); lam=reg*len(PS); Id=np.eye(nb); deg=np.asarray(sp.csr_matrix((np.ones(len(E)*2),(np.r_[E[:,0],E[:,1]],np.r_[E[:,1],E[:,0]])),shape=(n,n)).sum(1)).ravel(); N=sp.diags(1/np.maximum(deg,1))@sp.csr_matrix((np.ones(len(E)*2),(np.r_[E[:,0],E[:,1]],np.r_[E[:,1],E[:,0]])),shape=(n,n))
    allow=(N@(N@(N@(W0>.004).astype(float)))>1e-3)|(W0>.004); mu=smooth*1e-3*len(PS); W=W0.copy(); step=1/(np.linalg.eigvalsh(A)[:,-1]+lam+mu)
    free=1-handle
    for it in range(500):
        t=N@W; g=np.einsum('vbc,vc->vb',A,W)-b+lam*(W-W0)+mu*(W-t); V=W-step[:,None]*g; V=np.where(allow,V,-9); W=simplex(V)
        if it%10==9: W=W*(free>0)[:,None]*1.+W0*(free<=0)[:,None]
    # four influences
    top=np.argsort(-W,1)[:,:4]; m=np.zeros_like(W,bool); np.put_along_axis(m,top,True,1); W=W*m; W/=W.sum(1,keepdims=True)
    if verbose:
        def st(Wx):
            q=[];
            for p in range(len(PS)): x=np.einsum('vb,vbi->vi',Wx,B[:,p]); L0=np.linalg.norm(P[E[:,0]]-P[E[:,1]],axis=1); L1=np.linalg.norm(x[E[:,0]]-x[E[:,1]],axis=1); q.append(L1/L0)
            q=np.array(q); return 'stretch p99 %.2f max %.2f squash p1 %.2f'%(np.percentile(q,99),q.max(),np.percentile(q,1))
        print(verbose,'before',st(W0),'| ARAP',st(W),flush=True)
    return W

def limit_strain(P,T,W,bones,poses,region,limit=1.37,bias=.005,relax=.06,smooth=.00006,stitches=None):
    # Solve again *after* reducing the influence count. Dropping the fifth
    # weight on alternating corners can otherwise pull an edge wide open.
    E=np.unique(np.sort(T[:,[[0,1],[1,2],[2,0]]].reshape(-1,2),1),axis=0)
    E=E[region[E].any(1)]
    ids,E=np.unique(E,return_inverse=True)
    E=E.reshape(-1,2)
    a,b=E.T
    D=sp.csr_matrix((np.tile([1.,-1.],len(E)),E.ravel(),np.arange(0,len(E)*2+1,2)),shape=(len(E),len(ids)))
    X=P[ids]
    d0=np.linalg.norm(X[a]-X[b],axis=1).clip(.0035)
    # Equal weight for equal strain. Otherwise the long edges on a flat
    # patch win over tiny triangles at a deep fold or stitched seam.
    scale=(.014/d0[:,None]).clip(.56,2.4)**2
    A=np.stack([[pose[t][:3] for t in bones] for pose in poses.values()])
    # Use the most relevant four bones only. Fill unused slots with the
    # adjacent joint so the optimum can move across both sides of the seam.
    w=W[ids]
    candidates=w.copy()
    for s,sign in [('Left',1),('Right',-1)]:
        k=np.nonzero(np.sign(X[:,0])==sign)[0]
        extra=[s+"_Shoulder_Half",s+"Shoulder",s+"Arm","Spine2"] if "LeftArm" in bones else [s+"_Hip_Half",s+"UpLeg","Hips"]
        for j,t in enumerate(extra):
            if t in bones: candidates[k,bones.index(t)]+=.0006-.0001*j
    joints=np.argsort(-candidates,1)[:,:4]
    i=np.arange(len(X))[:,None]
    start=w[i,joints];start/=start.sum(1,keepdims=True)
    B=np.einsum('vcpkj,vj->vcpk',A.transpose(1,0,2,3)[joints],np.c_[X,np.ones(len(X))])
    first=np.einsum('vcpk,vc->vpk',B,start)
    B-=first[:,None]
    static=~region[ids]
    if stitches is not None:
        # Keep sewn-on parts close to the same patch of cloth in each
        # pose. A little slack lets the panel bridge a fold. The backing
        # stays fixed, so the strap can never tug the arm off the torso.
        shirt,shirt_w,pins=stitches
        pins=pins[ids]
        used,local=np.unique(pins,return_inverse=True)
        cloth=np.c_[shirt[used],np.ones(len(used))]
        posed=np.einsum('vb,pbkj,vj->vpk',shirt_w[used],A,cloth,optimize=True)
        attach=posed[local.reshape(pins.shape)]
        reach=np.linalg.norm(shirt[pins]-X[:,None],axis=-1)[:,:,None]+.003
    def objective(values):
        raw=values.reshape(start.shape)
        total=raw.sum(1,keepdims=True).clip(1.e-6)
        weights=raw/total
        disp=np.einsum('vcpk,vc->vpk',B,weights)
        edges=(D@(first+disp).reshape(len(X),-1)).reshape(-1,len(poses),3)
        lengths=np.sqrt((edges**2).sum(2)+1.e-14)
        force=np.maximum(0,lengths-limit*d0[:,None])+relax*np.minimum(0,lengths-.68*d0[:,None])
        error=(scale*(force.clip(0)**2+force.clip(max=0)**2/max(relax,1.e-9))).sum()+bias*(disp**2).sum()
        grad=(D.T@(edges*(scale*force/lengths)[:,:,None]).reshape(len(E),-1)).reshape(disp.shape)+bias*disp
        if stitches is not None:
            delta=(first+disp)[:,None]-attach
            distance=np.sqrt((delta**2).sum(-1)+1.e-14)
            tension=np.maximum(distance-reach,0)
            error+=2.*(tension**2).sum()
            grad+=2.*(delta*(tension/distance)[...,None]).sum(1)
        dw=np.einsum('vcpk,vpk->vc',B,grad)
        if smooth:
            full=np.zeros_like(w); full[i,joints]=weights
            diff=D@full
            error+=smooth*(diff**2).sum()
            dw+=smooth*(D.T@diff)[i,joints]
        dw=(dw-(dw*weights).sum(1,keepdims=True))/total
        dw[static]=0
        return error*500, dw.ravel()*1000
    res=minimize(objective,start.ravel(),jac=True,method='L-BFGS-B',bounds=[(0.,1.)]*start.size,options=dict(maxiter=120,ftol=1.e-10))
    a=res.x.reshape(start.shape)
    result=W.copy();result[ids]=0
    result[ids[:,None],joints]=a/a.sum(1,keepdims=True)
    return result
