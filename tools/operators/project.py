"""Register an operator with its reference sheet and lift clean surface detail from it."""
from paths import HERE, RIDGE, WORK, native
import numpy as np, cv2, ctypes
from assemble import *
from body import JB, lift, lifted
from scipy.interpolate import RBFInterpolator
libz=native('rastz')
SC=2; PX=693.*SC; FLOOR=1388.*SC      # the sheets are read at twice their size, from a 4x restoration
def q(*a): return np.array(a,float).reshape(-1,2)
R_=lambda x0,y0,x1,y1: q(x0,y0,x1,y0,x0,y1,x1,y1)
FRONT=dict(
 rook=dict(cx=497,collar=q(434,302,560,302,496,358),padR=q(365,349,359,430,370,509),padL=q(643,349,648,430,622,509),plate=q(440,381,547,381),velcro=R_(437,411,543,463),ptt=q(546,398,578,398,549,441,576,441),pouch0=q(362,548,417,548,366,652,417,655),pouch1=q(419,548,484,550,419,658,483,662),pouch2=q(494,550,557,550,494,662,555,662),pouch3=q(566,548,622,546,566,657,622,650),mag0=q(364,513,408,502),mag1=q(422,513,474,503),mag2=q(494,514,547,504),mag3=q(560,514,612,503),side=q(342,550,364,548,342,648,364,652),radio=q(621,540,652,538,621,646,650,642),buckle=R_(481,702,527,748),beltL=q(631,665,662,665,632,750,662,748),kneeR=q(354,1002,434,1002,352,1106,420,1106),kneeL=q(560,1002,644,998,578,1106,645,1106),holster=R_(309,775,342,900),flapR=q(372,861,441,862,375,893,436,895),flapL=q(560,860,625,858,562,893,622,888),podR=q(378,960,432,962),podL=q(565,960,620,962),cuffR=q(265,750),cuffL=q(725,750),hemR=q(368,1233),hemL=q(620,1233)),
 flux=dict(cx=473,collar=q(413,307,536,307,477,350),plate=q(415,382,528,382),velcro=R_(413,411,519,464),ptt=q(524,403,554,403,526,445,553,445),pouch0=R_(379,535,431,632),pouch1=R_(441,535,495,632),pouch2=q(503,535,560,535,505,632,560,632),mag0=q(378,497,420,488),mag1=q(439,497,483,487),mag2=q(502,497,547,488),side=q(319,525,372,525,325,632,372,632),radio=q(569,548,619,548,570,632,617,630),buckle=R_(453,687,500,725),beltL=q(570,675,625,672,573,740,628,735),holster=q(309,665,342,662,309,772,330,772),kneeR=q(323,1003,391,1003,319,1095,396,1095),kneeL=q(555,1002,620,1002,550,1095,625,1094),flapR=q(345,846,418,850,348,885,414,886),flapL=q(529,850,602,845,532,886,600,884),podR=q(350,950,410,952),podL=q(540,952,598,948),cuffR=q(251,750),cuffL=q(700,750),hemR=q(350,1303),hemL=q(590,1303)),
 vale=dict(cx=503,collar=q(443,300,561,300,502,354),plate=q(455,370,550,370),velcro=R_(445,399,552,452),ptt=q(555,388,588,388,556,432,586,432),pouch0=q(401,535,460,535,402,634,458,634),pouch1=q(469,535,530,535,470,636,528,636),pouch2=q(540,535,599,535,542,634,598,634),mag0=q(400,494,449,483),mag1=q(468,493,518,483),mag2=q(536,494,587,484),side=q(344,515,396,515,346,633,394,633),radio=q(606,540,657,540,605,633,655,633),buckle=R_(480,682,533,719),beltL=q(609,660,664,652,612,738,666,732),beltR=q(343,657,379,652,342,747,370,748),flapR=q(375,862,450,870,378,892,444,900),flapL=q(560,868,636,858,568,902,632,892),podR=q(382,962,443,966),podL=q(570,966,632,960),cuffR=q(277,745),cuffL=q(727,745),hemR=q(387,1236),hemL=q(625,1236)),
 flint=dict(cx=489,collar=q(429,300,552,300,482,367),plate=q(425,386,550,386),shells=R_(430,417,525,468),ptt=q(537,401,572,401,540,450,570,450),pouch0=q(394,530,450,530,396,642,448,642),pouch1=q(457,545,515,545,457,640,515,640),pouch2=R_(524,530,580,642),mag0=q(391,507,438,498),mag1=q(457,508,506,498),mag2=q(518,507,569,498),side=q(327,527,384,527,332,638,384,640),radio=R_(588,552,641,643),buckle=R_(462,690,518,730),beltshells=q(569,682,622,675,569,747,620,745),holster=q(308,700,344,690,308,822,340,822),kneeR=q(340,1010,402,1010,340,1100,415,1100),kneeL=q(572,1010,636,1010,568,1100,643,1100),flapR=q(357,854,432,862,359,885,427,893),flapL=q(545,862,617,852,551,893,613,884),podR=q(363,950,420,956),podL=q(553,956,612,950),cuffR=q(253,748),cuffL=q(718,748),hemR=q(370,1301),hemL=q(610,1301)))
BACK=dict(
 rook=dict(cx=2085,pack0=q(2124,390,2234,390,2124,468,2232,470),pack1=q(2126,480,2238,482,2128,623,2236,625),pack2=q(2075,520,2118,520,2075,618,2118,618),rear1=q(2197,655,2250,655,2200,742,2260,745),rear0=q(1978,655,2027,657,1978,747,2026,747),cuffL=q(1892,762),cuffR=q(2304,750),hemL=q(1998,1248),hemR=q(2229,1237)),
 flux=dict(cx=2120,pack0=q(2112,385,2256,385,2110,620,2254,620),rear1=q(2057,657,2140,657,2060,729,2137,729),rear2=q(2223,657,2279,657,2226,732,2279,733),rear0=q(2000,650,2045,650,2000,735,2045,735),cuffL=q(1917,767),cuffR=q(2300,754),hemL=q(2008,1325),hemR=q(2242,1311)),
 vale=dict(cx=2120,pack0=q(2118,372,2262,372,2112,618,2258,620),rear0=q(1983,650,2027,650,1985,730,2025,730),rear1=q(2225,655,2258,655,2227,730,2258,730),cuffL=q(1904,762),cuffR=q(2292,750),hemL=q(2007,1254),hemR=q(2225,1246)),
 flint=dict(cx=2125,pack0=q(2112,384,2245,384,2112,630,2245,630),dump=q(2011,676,2124,676,2016,832,2120,830),rear0=q(2204,662,2252,662,2206,725,2250,725),cuffL=q(1898,762),cuffR=q(2329,754),hemL=q(1996,1330),hemR=q(2238,1313)))
def rot(c,ax,an):
    ax=np.asarray(ax,float); ax/=np.linalg.norm(ax); K=np.array([[0,-ax[2],ax[1]],[ax[2],0,-ax[0]],[-ax[1],ax[0],0]]); Rm=np.eye(3)+np.sin(an)*K+(1-np.cos(an))*K@K; M4=np.eye(4); M4[:3,:3]=Rm; M4[:3,3]=np.asarray(c)-Rm@np.asarray(c); return M4
KNEE=dict(rook=-.030,flux=-.085,vale=-.055,flint=-.085)
def stance(kind='rook'):
    """bone transforms from the bind pose to the reference sheets' neutral stance"""
    T_={b:np.eye(4) for b in BONES}
    for s,sg in(('Left',1),('Right',-1)):
        sh=rot(JB[s+'Shoulder'],[0,0,1],-sg*.03); a=sh@rot(JB[s+'Arm'],[0,0,1],-sg*.345); f=a@rot(JB[s+'ForeArm'],[0,0,1],sg*.05)@rot(JB[s+'ForeArm'],[1,0,0],-.10); T_[s+'Shoulder']=sh; T_[s+'Arm']=a; T_[s+'ForeArm']=f; T_[s+'Hand']=f; T_[s+'_Elbow_Pads']=a@rot(JB[s+'ForeArm'],[0,0,1],sg*.025)@rot(JB[s+'ForeArm'],[1,0,0],-.05)
        u=rot(JB[s+'UpLeg'],[0,0,1],sg*.040); l=u@rot(JB[s+'Leg'],[0,0,1],sg*KNEE[kind]); ft=l@rot(JB[s+'Foot'],[0,0,1],-sg*(.040+KNEE[kind]))@rot(JB[s+'Foot'],[0,1,0],sg*.22); T_[s+'UpLeg']=u; T_[s+'Leg']=l; T_[s+'_Knee_Pads']=l; T_[s+'Foot']=ft; T_[s+'ToeBase']=ft
        for b_ in('Arm','ForeArm','Hand','_Elbow_Pads'): T_[s+b_]=T_[s+b_]@np.linalg.inv(lift(s))
        for h,a_,b_ in((s+'_Shoulder_Half',T_[s+'Shoulder'],T_[s+'Arm']),(s+'_Hip_Half',np.eye(4),u)):
            Rh=skin.half(a_[:3,:3],b_[:3,:3]); p_=J[skin.HELP[h][1]]; X_=np.eye(4); X_[:3,:3]=Rh; X_[:3,3]=b_[:3,:3]@p_+b_[:3,3]-Rh@p_; T_[h]=X_
    return T_
def fullw(p):
    if p.w is not None: return p.w
    W,jn=p.jw; out=np.zeros((len(W),len(BONES)))
    for i,n in enumerate(jn):
        k=n if n in BI else None
        if k is None:
            m=re.match(r'(Left|Right)Hand',n); m2=re.match(r'(Left|Right)Toe',n); k=(m.group(1)+'Hand') if m else (m2.group(1)+'ToeBase') if m2 else None
        if k: out[:,BI[k]]+=W[:,i]
    s=out.sum(1,keepdims=True); return out/np.maximum(s,1e-9)
import re
class View:
    def __init__(s,kind,side,pieces,LMK):
        s.kind,s.side=kind,side; s.az=0. if side=='front' else np.deg2rad(150.); tab={k:v*SC for k,v in (FRONT if side=='front' else BACK)[kind].items()}; s.cx=tab['cx']; s.x0,s.x1=[q_*SC for q_ in((150,860) if side=='front' else (1800,2420))]; im=cv2.resize(cv2.imread(str(HERE/'reference'/f'{kind}-{side}.jpg')),(s.x1-s.x0,1449*SC),interpolation=cv2.INTER_AREA)[...,::-1]; s.rel=cv2.resize(cv2.imread(str(HERE/'reference'/f'{kind}-{side}-relief.png'),-1).astype('f4'),(s.x1-s.x0,1449*SC),interpolation=cv2.INTER_CUBIC); s.im=np.where((g:=im.astype('f4')/255)<=.04045,g/12.92,((g+.055)/1.055)**2.4).astype('f4'); s.mask=cv2.resize(cv2.imread(str(HERE/'reference'/f'{kind}-{side}.png'),0),(s.x1-s.x0,1449*SC),interpolation=cv2.INTER_LINEAR); s.H,s.W=s.mask.shape
        s.T=stance(kind); s.TA=np.stack([s.T[b] for b in BONES]); s.right=np.array([np.cos(s.az),0,-np.sin(s.az)]); s.fwd=np.array([np.sin(s.az),0,np.cos(s.az)]); s.pieces=pieces
        for p in pieces:
            if getattr(p,'pose',None) is None: W=fullw(p); Mx=np.einsum('vb,bij->vij',W,s.TA); p.pose=np.einsum('vij,vj->vi',Mx,np.c_[p.v,np.ones(len(p.v))])[:,:3]; p.mx=Mx[:,:3,:3]
        s.floor=.005; s.buffers(); s.register(tab,LMK)
    def pix(s,P): return np.c_[s.cx-s.x0+PX*(P@s.right),FLOOR-PX*(P[:,1]-s.floor)]
    def buffers(s):
        V=[];ow=[]
        for i,p in enumerate(s.pieces): c=np.c_[s.pix(p.pose),PX*(p.pose@s.fwd)]; V.append(c[p.t]); ow.append(np.full(len(p.t),i))
        V=np.concatenate(V).astype('f4').reshape(-1,9).copy(); s.owner=np.concatenate(ow); s.id=np.full(s.H*s.W,-1,'i4'); s.z=np.full(s.H*s.W,-1e9,'f4'); P_=lambda a,t:a.ctypes.data_as(ctypes.POINTER(t)); libz.rastz(P_(V,ctypes.c_float),len(V),s.W,s.H,P_(s.id,ctypes.c_int),P_(s.z,ctypes.c_float)); s.id=s.id.reshape(s.H,s.W); s.z=s.z.reshape(s.H,s.W)
    def bone(s,name,P): return (s.T[name]@np.c_[P,np.ones(len(P))].T).T[:,:3]
    def register(s,tab,LMK):
        A=[];B=[];s.names=[]
        def add(m,r,n,w=1): A.extend(m); B.extend(r); s.names.extend([n]*len(m))
        side={'L':'Left','R':'Right'}
        for k,r in tab.items():
            if k=='cx': continue
            r=r-[s.x0,0]
            if k in LMK:
                P=LMK[k];
                if k[:4]=='knee': P=s.bone(side[k[-1]]+'Leg',P)
                if k=='holster' and s.kind=='rook': P=s.bone('RightUpLeg',P)
                m=s.pix(s.bone(side[k[-1]]+'Arm',P) if k[:3]=='pad' else P); m=m[[1,0,3,2]] if len(m)==4 and m[0,0]>m[1,0] else m; m=m[[0,1]] if len(r)==2 and k[:3]!='pad' else m
                if len(r)==4:   # follow the edges, not just the corners
                    g=np.array([(a,b) for a in(0,.33,.67,1) for b in(0,.33,.67,1)]); bl=lambda c:(c[0]*(1-g[:,:1])+c[1]*g[:,:1])*(1-g[:,1:])+(c[2]*(1-g[:,:1])+c[3]*g[:,:1])*g[:,1:]; m,r=bl(m),bl(r)
                add(m,r,k)
            elif k[:3] in('fla','pod'):
                sd=side[k[-1]]; sx=1 if k[-1]=='L' else -1; c0=np.interp([.769,.719,.617],[J['LeftLeg'][1],J['LeftUpLeg'][1]],[J['LeftLeg'][0],J['LeftUpLeg'][0]])*sx; w=.051 if k[:3]=='fla' else .044; ys=[.769,.719] if k[:3]=='fla' else [.617]; cc=c0[:2] if k[:3]=='fla' else c0[2:]
                P=np.array([[c+sx*.004+e*w,y,.09] for c,y in zip(cc,ys) for e in(-1,1)]); add(s.pix(s.bone(sd+'UpLeg',P)),r,k)
            elif k[:4]=='cuff': sd=side[k[-1]]; e=J[sd+'Hand']+(J[sd+'Hand']-J[sd+'ForeArm'])*.085; add(s.pix(s.bone(sd+'Hand',e[None])),r,k)
            elif k[:3]=='hem': sd=side[k[-1]]; f=(J[sd+'Leg'][1]-tailor.HEM[s.kind])/(J[sd+'Leg'][1]-J[sd+'Foot'][1]); e=J[sd+'Leg']+(J[sd+'Foot']-J[sd+'Leg'])*f; add(s.pix(s.bone(sd+'Leg',e[None])),r,k)
        # silhouettes, row by row
        mm=(s.id>=0); rm=s.mask>127; n0=len(A)
        def segs(row,mn=9*SC):
            d=np.diff(np.r_[0,row.astype(int),0]); a,b=np.nonzero(d==1)[0],np.nonzero(d==-1)[0]; out=[]
            for x,y in zip(a,b):
                if out and x-out[-1][1]<5*SC: out[-1][1]=y
                else: out.append([x,y])
            return [o for o in out if o[1]-o[0]>=mn]
        for y in range(345*SC,1385*SC,14*SC):
            a,b=segs(mm[y]),segs(rm[y])
            if not a or not b: continue
            if len(a)==len(b): pr=[(u,v) for x,z in zip(a,b) for u,v in zip(x,z)]
            else: pr=[(a[0][0],b[0][0]),(a[-1][1],b[-1][1])]
            pr=[(u,v) for u,v in pr if abs(u-v)<46*SC]; add(np.array([(u,y+.5) for u,_ in pr],float).reshape(-1,2),np.array([(v,y+.5) for _,v in pr],float).reshape(-1,2),'sil')
        A,B=np.array(A),np.array(B); d=B-A; nm=np.array(s.names); from scipy.spatial import cKDTree
        for _ in range(2):      # drop outline pairs that disagree with everything around them
            kd=cKDTree(A); keep=np.ones(len(A),bool)
            for i_ in np.nonzero(nm=='sil')[0]:
                q_=[j_ for j_ in kd.query_ball_point(A[i_],75*SC) if j_!=i_]
                if len(q_)<3 or np.linalg.norm(d[i_]-np.median(d[q_],0))>17*SC: keep[i_]=False
            A,B,d,nm=A[keep],B[keep],d[keep],nm[keep]
        s.names=nm.tolist(); s.A,s.B=A,B; lm=np.array([n!='sil' for n in s.names])
        print('  floor',round(s.floor,3),{n:np.round((d[np.array(s.names)==n].mean(0))/(6.93*SC),1).tolist() for n in dict.fromkeys(s.names)}); print(' ',s.side,'landmark offset cm',np.round(np.linalg.norm(d[lm],axis=1).mean()/(6.93*SC),2),'worst',sorted(((round(float(np.linalg.norm(x))/(6.93*SC),1),n) for x,n in zip(d[lm],np.array(s.names)[lm])),reverse=True)[:7],'silhouette',np.round(np.abs(d[~lm]).mean()/(6.93*SC),2))
        s.sm=np.where(lm,2.,14.)*SC**2; s.f=RBFInterpolator(A,d,kernel='thin_plate_spline',smoothing=s.sm,neighbors=None)
        gy,gx=np.mgrid[0:s.H+8:8,0:s.W+8:8]; g=s.f(np.c_[gx.ravel(),gy.ravel()].astype(float)).reshape(*gx.shape,2).astype('f4'); s.off=cv2.resize(g,(gx.shape[1]*8,gx.shape[0]*8),interpolation=cv2.INTER_LINEAR);
        yy,xx=np.mgrid[0:s.H,0:s.W].astype('f4'); D=cv2.remap(g,xx/8,yy/8,cv2.INTER_CUBIC); s.D=D; s.warp=cv2.remap(s.im,xx+D[...,0],yy+D[...,1],cv2.INTER_LANCZOS4).clip(0,1); s.wrel=cv2.remap(s.rel,xx+D[...,0],yy+D[...,1],cv2.INTER_CUBIC); s.wmask=cv2.remap(s.mask,xx+D[...,0],yy+D[...,1],cv2.INTER_LINEAR)
if __name__=='__main__':
    import sys
    for k in sys.argv[1:]:
        pc,dn,C=assemble(k); ims=[]
        for sd in('front','back'):
            v=View(k,sd,pc,dict(kit.LM)); e=lambda l:(np.where(l<.0031,l*12.92,1.055*l**(1/2.4)-.055)*255).astype('u1'); ref=e(np.clip(v.im*1.8,0,1)).copy(); w=e(np.clip(v.warp*1.8,0,1)).copy(); ed=np.zeros((v.H,v.W),bool); o=np.where(v.id>=0,v.owner[np.maximum(v.id,0)],-1); ed[:,1:]|=o[:,1:]!=o[:,:-1]; ed[1:]|=o[1:]!=o[:-1]; w[ed]=(255,90,0);
            for a,b,n in zip(v.A,v.B,v.names):
                if n!='sil': cv2.line(ref,tuple(a.astype(int).tolist()),tuple(b.astype(int).tolist()),(255,220,0),2*SC)
            ims+= [q_[300*SC:1410*SC:SC,::SC] for q_ in(ref,w)]
        cv2.imwrite(f'{WORK}reg_{k}.jpg',np.hstack(ims)[...,::-1],[cv2.IMWRITE_JPEG_QUALITY,92])
