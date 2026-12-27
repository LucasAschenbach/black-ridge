"""Body volume on the game's bind skeleton, in metres, y up, +z forward."""
from paths import HERE, RIDGE, WORK, native
import numpy as np, sys
from scipy.spatial import cKDTree
from scipy.interpolate import PchipInterpolator as PCH
from glb import Glb
K=0.9144043768259592
_,_J=Glb(RIDGE+'swat-remastered.glb').rest(True)
J={k:v[:3,3]*K/1e6 for k,v in _J.items()}
for k in list(J):  # symmetrise
    if k.startswith('Left') and 'Right'+k[4:] in J:
        a,b=J[k],J['Right'+k[4:]]; m=np.array([(a[0]-b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2]); J[k]=m; J['Right'+k[4:]]=m*[-1,1,1]
# Set the acromion inboard of the sleeve cap. The padded vest already
# adds width. Let the clavicle fall forward and down from the neck.
SCALE=dict(Arm=1.13,ForeArm=1.02,Hand=1.12,Head=.36); HEAD=1.015; DROP=.063; OUTW=-.006; PROTRACTION=.016
J0={k:v.copy() for k,v in J.items()}
def reshape(J0):
    J={k:v.copy() for k,v in J0.items()}; d={}
    for s in('Left','Right'):
        par=s+'Shoulder'; off=np.zeros(3)
        for b in('Arm','ForeArm','Hand'):
            seg=J0[s+b]-J0[par]; off=off+seg*(SCALE[b]-1); d[s+b]=off.copy(); par=s+b
        for k in J0:
            if k.startswith(s+'Hand') and k!=s+'Hand': d[k]=off
        if s+'_Elbow_Pads' in J0: d[s+'_Elbow_Pads']=d[s+'ForeArm']
    for s in('Left','Right'):      # shoulders hang, they are not shrugged
        for k in J0:
            if k.startswith((s+'Arm',s+'ForeArm',s+'Hand',s+'_Elbow_Pads')): d[k]=d.get(k,np.zeros(3))+[OUTW if s=='Left' else -OUTW,-DROP,PROTRACTION]
    for k in('Head','HeadTop_End'): d[k]=(J0['Head']-J0['Neck'])*(SCALE['Head']-1)
    for k,v in d.items(): J[k]=J0[k]+v
    return J,d
J,DELTA=reshape(J0)
# The uniform is modelled with the arms raised, so sleeve and ribs are separate cloth with a real armpit.
JB={k:v.copy() for k,v in J.items()}; LIFT=.62
def lift(side):
    """rotation from the skeleton's bind pose to the modelling pose, about the shoulder joint"""
    a=LIFT if side=='Left' else -LIFT; c,s=np.cos(a),np.sin(a); R=np.eye(4); R[:2,:2]=[[c,-s],[s,c]]; p=JB[side+'Arm']; R[:3,3]=p-R[:3,:3]@p; return R
def lifted(name):
    for s in('Left','Right'):
        if name.startswith((s+'Arm',s+'ForeArm',s+'Hand',s+'_Elbow_Pads')): return s
for k in J:
    if lifted(k): R=lift(lifted(k)); J[k]=R[:3,:3]@JB[k]+R[:3,3]
def cone(p,a,b,ra,rb,prof=None):
    ab=b-a; t=np.clip(((p-a)@ab)/(ab@ab),0,1); d=np.linalg.norm(p-a-t[:,None]*ab,axis=1)
    r=ra+(rb-ra)*t if prof is None else PCH(*prof)(t); return d-r
def smin(a,b,k): h=np.clip(.5+.5*(b-a)/k,0,1); return b+(a-b)*h-k*h*(1-h)
TY=np.array([.80,.86,.93,1.0,1.07,1.15,1.25,1.35,1.42,1.475,1.515,1.555,1.60,1.66])
TA=np.array([.090,.120,.158,.156,.150,.157,.178,.183,.173,.139,.088,.071,.066,.065])
TB=np.array([.080,.098,.108,.110,.100,.102,.118,.130,.124,.098,.073,.066,.065,.065])
TZ=np.array([-.010,-.012,-.012,-.010,-.002,.004,.002,-.002,-.010,-.024,-.030,-.022,-.010,-.006])
def ell(s,c,r):
    """signed distance to an ellipsoid, good near its surface"""
    q=(s-np.asarray(c))/r; k0=np.linalg.norm(q,axis=1); k1=np.linalg.norm(q/np.asarray(r),axis=1); return k0*(k0-1)/np.maximum(k1,1e-6)
def implicit(p):
    x,y,z=np.abs(p[:,0]),p[:,1],p[:,2]
    a,b,c=[PCH(TY,k)(y.clip(TY[0],TY[-1])) for k in(TA,TB,TZ)]
    q=((x/a)**2.3+(np.abs(z-c)/b)**2.3)**(1/2.3); f=(q-1)*np.minimum(a,b)*1.0
    f=np.maximum(f,np.maximum(TY[0]-y,y-TY[-1]))
    s=np.c_[x,y,z]
    A,E,H=J['LeftArm'],J['LeftForeArm'],J['LeftHand']; U,L,F=J['LeftUpLeg'],J['LeftLeg'],J['LeftFoot']
    # chest and back: pectorals, shoulder blades and lats give the plate carrier something to sit on
    f=smin(f,ell(s,[.078,1.360,.070],[.118,.095,.050]),.055); f=smin(f,ell(s,[.116,1.285,-.040],[.055,.140,.080]),.065); f=smin(f,ell(s,[.092,1.395,-.080],[.090,.100,.046]),.06)
    f=smin(f,cone(s,np.array([.026,1.512,-.042]),A+[-.026,-.006,.000],.042,.040),.055)          # trapezius to the point of the shoulder
    # arm: the deltoid caps the joint, biceps and triceps swell below it
    # The upper arm is raised in this pattern. Carry the deltoid along the
    # humerus too. A vertical bulge below the joint joined the entire inner
    # biceps to the ribs and left no fabric to turn through the armhole.
    w=(E-A)/np.linalg.norm(E-A); f_=np.array([0,0,1.])
    a0=A+[-.004,-.014,.003]
    arm=cone(s,a0,E,.06,.044,([0,.25,.52,.8,1],[.059,.071,.071,.063,.054]))
    arm=smin(arm,ell(s,A+.032*w,[.084,.069,.081]),.036)
    arm=smin(arm,cone(s,a0+(E-a0)*.40+f_*.016,a0+(E-a0)*.72+f_*.014,.054,.049),.02); arm=smin(arm,cone(s,a0+(E-a0)*.22-f_*.016,a0+(E-a0)*.66-f_*.014,.054,.051),.02)
    fore=cone(s,E,H,.045,.03,([0,.24,.55,1],[.055,.061,.050,.034])); arm=smin(arm,fore,.02)
    f=smin(f,arm,.026)
    # leg: quadriceps forward, hamstrings behind, calf set back
    leg=cone(s,U,L,.09,.057,([0,.3,.7,1],[.096,.100,.084,.068])); leg=smin(leg,cone(s,U+(L-U)*.12+f_*.014,U+(L-U)*.72+f_*.014,.090,.074),.02); leg=smin(leg,cone(s,U+(L-U)*.20-f_*.022,U+(L-U)*.74-f_*.012,.088,.072),.02)
    leg=smin(leg,cone(s,L,F,.057,.038,([0,.25,.6,1],[.066,.066,.054,.044])),.02); leg=smin(leg,ell(s,L+(F-L)*.27+[.004,0,-.022],[.058,.115,.056]),.02)
    f=smin(f,leg,.022)
    f=np.maximum(f,np.where(y<.80,(.0145+.05*(.80-y))*np.clip((.80-y)/.03,0,1)-x,-1))      # thighs flatten where they face each other
    # seat: two distinct cheeks over a waist that pulls in, with a fold where they meet the thigh
    g=ell(s,[.080,.902,-.073],[.098,.116,.087]); f=smin(f,g,.030); f=smin(f,ell(s,[.124,.900,-.018],[.056,.108,.085]),.05)
    return f
H=.005; LO=np.array([-.80,.02,-.30]); N=np.array([321,340,121])
def grid_pts():
    g=np.stack(np.meshgrid(*[LO[i]+H*np.arange(N[i]) for i in range(3)],indexing='ij'),-1); return g.reshape(-1,3)
def field():
    """true signed distance on the grid"""
    from skimage.measure import marching_cubes
    f=implicit(grid_pts()).reshape(N); v,t,_,_=marching_cubes(f,0); v=LO+H*v
    tri=v[t]; S=[tri.mean(1),v]+[tri@np.array(w) if 0 else (tri*np.array(w)[None,:,None]).sum(1) for w in ([.6,.2,.2],[.2,.6,.2],[.2,.2,.6])]
    kd=cKDTree(np.concatenate(S));
    from scipy.ndimage import distance_transform_edt as edt
    d=(edt(f>0)+edt(f<=0)).astype('f4').ravel()*H; near=d<.055
    d[near]=kd.query(grid_pts()[near],workers=2)[0]; d=d.reshape(N)
    return np.where(f<0,-d,d).astype('f4')
def clip(t,d,*A):
    """cut a mesh along d=0 and keep d>0. every array in A is interpolated at the new corners"""
    A=[list(a) for a in A]; d=list(d); new={}; out=[]
    def mid(i,j):
        k=(min(i,j),max(i,j))
        if k not in new:
            s=d[k[0]]/(d[k[0]]-d[k[1]]); new[k]=len(d); d.append(0.)
            for a in A: a.append(np.asarray(a[k[0]])*(1-s)+np.asarray(a[k[1]])*s)
        return new[k]
    d=[0. if abs(q)<2e-5 else float(q) for q in d]
    for f in np.asarray(t).tolist():
        p=[q for q in f if d[q]>0]; n=[q for q in f if d[q]<0]
        if not n:
            if p: out.append(f)
            continue
        if not p: continue
        poly=[]
        for a,b in zip(f,f[1:]+f[:1]):
            if d[a]>=0: poly.append(a)
            if d[a]*d[b]<0: poly.append(mid(a,b))
        out+=[[poly[0],poly[k],poly[k+1]] for k in range(1,len(poly)-1)]
    t=np.array(out); u,i=np.unique(t,return_inverse=True); return i.reshape(-1,3),[np.array([np.asarray(q,float) for q in a])[u] for a in A]
if __name__=='__main__':
    np.save(WORK+'sdf.npy',field()); print('ok')
