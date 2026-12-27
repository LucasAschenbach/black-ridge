"""Collect every part of an operator: game mesh, dense mesh, weights and packed uvs."""
from paths import HERE, RIDGE, WORK, native
import bpy
import kit, tailor, skin, footwear, sidearm, numpy as np, trimesh, sys
from prim import *
from body import clip
from garment import remesh, edges, loop, taubin, chain, ARM, LEG, AL, FL, mir, bump
from head import load, comps
BONES=['Hips','Spine','Spine1','Spine2','Neck','Head']+[a+b for a in('Left','Right') for b in('Shoulder','Arm','ForeArm','Hand','UpLeg','Leg','Foot','ToeBase')]+['Left_Elbow_Pads','Right_Elbow_Pads','Left_Knee_Pads','Right_Knee_Pads','Left_Shoulder_Half','Right_Shoulder_Half','Left_Hip_Half','Right_Hip_Half']; BI={b:i for i,b in enumerate(BONES)}
def torso(p,W):
    y=p[:,1]; a=ss(y,1.095,1.20); b=ss(y,1.20,1.31); c=ss(y,1.30,1.43); n=ss(y,1.53,1.62)*.65*(np.abs(p[:,0])<.13)
    W[:,BI['Hips']]=1-a; W[:,BI['Spine']]=a*(1-b); W[:,BI['Spine1']]=a*b*(1-c); W[:,BI['Spine2']]=a*b*c*(1-n); W[:,BI['Neck']]=a*b*c*n
def side(p): return np.where(p[:,0]>0,0,8)
def shirtw(p):
    W=np.zeros((len(p),len(BONES))); torso(p,W); q=mir(p); s,r,d,seg=chain(q,ARM); w=(ARM[1]-ARM[0])/AL; t=(q-ARM[0])@w; o=side(p); R=np.arange(len(p))
    # Let the ribs support the carrier all the way up to the armhole.
    # A vertex on the underside has to travel further up the side seam
    # before it starts following the humerus than one on top of the cap.
    x,y=q[:,0],q[:,1]
    pit=ss(y,1.410,1.295)
    arm=ss(x,.136+.032*pit,.247+.066*pit)
    arm*=ss(y+np.maximum(x-.207,0),1.222,1.320)
    sh=ss(x,.059,.174)*ss(y,1.270,1.466)*(1-arm)*.85
    W*=(1-arm-sh)[:,None].clip(0)
    W[R,BI['LeftShoulder']+o]+=sh
    e=s-AL
    f=ss(e,-.017,.087)
    h=ss(e,-.087,.017)*(1-f)
    shoulder=arm*(1-f-h)
    hf=shoulder*(1-ss(t,-.013,.115+.041*pit))
    W[R,BI['LeftForeArm']+o]+=arm*f
    W[R,BI['Left_Elbow_Pads']+(o>0)]+=arm*h
    W[R,BI['Left_Shoulder_Half']+(o>0)]+=hf
    W[R,BI['LeftArm']+o]+=shoulder-hf
    return W
def pantsw(p):
    W=np.zeros((len(p),len(BONES))); y=p[:,1]; lg=ss(y+.10*np.abs(p[:,2]+.01),1.005,.865); hy=J['LeftLeg'][1]
    # The panels approach each other before the crotch is sewn together.
    # Hold the inner thigh to its own leg up to the start of the seam.
    width=.004+.037*ss(y,.664,.757)
    l=ss(p[:,0],-width,width)
    f=ss(y,hy-.0,hy-.095); h=ss(y,hy+.095,hy+.0)*(1-f); W[:,0]=1-lg
    hh=1-ss(-y,-.90,-.80)
    for k,m in((0,l),(8,1-l)): W[:,BI['LeftUpLeg']+k]=lg*m*(1-f-h)*(1-hh); W[:,BI['Left_Hip_Half']+(k>0)]=lg*m*(1-f-h)*hh; W[:,BI['LeftLeg']+k]=lg*m*f; W[:,BI['Left_Knee_Pads']+(k>0)]=lg*m*h
    ft=ss(y,.27,.21)*.35;
    for k in(0,8): W[:,BI['LeftFoot']+k]=W[:,BI['LeftLeg']+k]*ft; W[:,BI['LeftLeg']+k]*=1-ft
    return W
CLOTHW={}
def near(which,p,k=8):
    from scipy.spatial import cKDTree
    P,W=CLOTHW[which]; d,i=cKDTree(P).query(p,k); w=1/(d+.006); return (W[i]*w[...,None]).sum(1)/w.sum(1,keepdims=True)
def knee_weights(p,s):
    # Distances measured in the plane normal to the thigh/shin axis.
    # Delay the change of joint over the front of the pad. A strap behind
    # the knee follows the segment on its side of the fold instead.
    a=J[s+'Leg']
    axis=J[s+'UpLeg']-J[s+'Foot']
    axis=axis/np.linalg.norm(axis)
    along=(p-a)@axis
    front=ss(p[:,2]-a[2],-.006,.072)
    lower=ss(-along,.008+.021*front,.068+.058*front)
    upper=ss(along,.002+.025*front,.058+.074*front)
    w=np.zeros((len(p),len(BONES)))
    w[:,BI[s+'UpLeg']]=upper
    w[:,BI[s+'Leg']]=lower
    w[:,BI[s+'_Knee_Pads']]=1-upper-lower
    return w

def sewn_weights(surface,garment,points):
    """Use the same supporting triangle on both sides of each UV seam."""
    cloth=CLOTHW[surface]
    closest,_,face=cloth.nearest.on_surface(points)
    bary=trimesh.triangles.points_to_barycentric(cloth.triangles[face],closest)
    return np.einsum('ij,ijk->ik',bary,CLOTHW[garment][1][cloth.faces[face]])

def sleeve_weights(points,triangles,poses):
    """Sew each layer to the shirt, then limit shear around its edges.

    The shoulder side of a flap needs all of the cloth's influences,
    including the chest at the armhole. A nearest-vertex average can
    sample the other side of a fold in the sleeve or an adjacent strap.
    """
    _,first,weld=np.unique(points.round(7),axis=0,return_index=True,return_inverse=True)
    weld=weld.ravel()
    v=points[first]
    w=sewn_weights('blouse','shirt',v)
    f=weld[triangles]
    # The return of a tight band sits in the moving fold under the arm.
    # Limit separation from its local patch as well as in-plane strain.
    from scipy.spatial import cKDTree
    shirt,weights=CLOTHW['shirt']
    pins=cKDTree(shirt).query(v,k=3)[1]
    w=skin.limit_strain(v,f,w,BONES,poses,np.ones(len(v),bool),
                        limit=1.16,bias=.14,smooth=.0003,
                        stitches=(shirt,weights,pins))
    return w[weld]

def suspenders(p):
    # Webbing has to move with the fabric under it even when the arm swings
    # away from the torso. A small smooth component keeps the thickness of
    # the adjuster at tight bends, without pulling the strap off the shirt.
    return .92*sewn_weights('blouse','shirt',p)+.08*near('shirt',p,10)

def gearw(rule,p,anchor=None):
    W=np.zeros((len(p),len(BONES)))
    if rule=='harness':
        return suspenders(p)
    if rule in ('carrier','lead') or anchor is not None:
        # Spread the spine's bend over the carrier. The short weighting
        # zones used by the shirt can fold an offset plate back on itself.
        # Apply the same transform to all vertices on a rigid fitting.
        y=p[:,1] if anchor is None else anchor
        a=ss(y,1.034,1.249)
        b=ss(y,1.128,1.36)
        c=ss(y,1.17,1.56)
        W[:,BI['Hips']]=1-a
        W[:,BI['Spine']]=a*(1-b)*(1-c)
        W[:,BI['Spine1']]=a*b*(1-c)
        W[:,BI['Spine2']]=a*c
        if rule=='lead':
            h=ss(p[:,1],1.515,1.595)
            W*=(1-h)[:,None]
            W[:,BI['Head']]+=h
    elif rule=='torso':
        torso(p,W)
    elif rule=='collar': n=ss(p[:,1],1.49,1.575)*.55; W=near('shirt',np.c_[p[:,0],np.minimum(p[:,1],1.50),p[:,2]],24)*(1-n)[:,None]; W[:,BI['Neck']]+=n
    elif rule.startswith('foot'):
        # The rubber sole and toe box hinge only at the ball. The top of
        # the boot shaft can follow the shin as it rotates into the trouser.
        bone = 'Left' if rule.endswith('L') else 'Right'
        toe = ss(p[:,2],J[bone+'ToeBase'][2]-.019,J[bone+'ToeBase'][2]+.019)
        shin = .94*ss(p[:,1],.112,.218)
        W[:,BI[bone+'Foot']] = (1-shin)*(1-toe)
        W[:,BI[bone+'ToeBase']] = (1-shin)*toe
        W[:,BI[bone+'Leg']] = shin
    elif rule=='pants':
        W=near('pants',p,10)
    elif rule in ('thighBand','seatFlap'):
        # Interpolate on the surface supporting the trim. A radius query
        # can pick up the opposite thigh through the narrow gap.
        W=sewn_weights('webbing' if rule=='thighBand' else 'seat','pants',p)
    elif rule=='hips': W[:,0]=1
    elif rule=='head': W[:,BI['Head']]=1
    elif rule=='thighR': W[:,BI['RightUpLeg']]=1
    elif rule=='beltR': W[:,BI['Right_Hip_Half']]=1
    elif rule in ('hanger','beltLoop'):
        # Only the fabric drop link bends between the belt and leg platform.
        t=ss(p[:,1],kit.HOLSTER['bottom'],kit.HOLSTER['top'])
        W[:,BI['RightUpLeg' if rule=='hanger' else 'Right_Hip_Half']]=1-t
        W[:,0]=t
    elif rule.startswith(('cuff','hand')):
        side='Left' if rule.endswith('L') else 'Right'
        W[:,BI[side+('ForeArm' if rule.startswith('cuff') else 'Hand')]]=1
    elif rule.startswith(('strap','shin')):
        s='Left' if rule.endswith('L') else 'Right'
        W=knee_weights(p,s)
    return W
class Piece:
    """one surface with its own texture islands. share: index of a mirrored twin that owns the texels"""
    def __init__(s,v,t,uv,chart,w,dens,group,n=None,share=None): s.v,s.t,s.uv,s.chart,s.w,s.dens,s.group,s.n,s.share=v,t,uv,chart,w,dens,group,n,share
def neckline(x):
    """positive where the shirt stays, negative where the stand collar replaces it"""
    rn,th=kit.neckr(x,-.0115); ya_=kit.seat(th); return np.where(x[:,1]>1.38,(rn-1-np.maximum(x[:,1]-ya_-.003,0)*28)*.09,.05)
def soft(r,lim,s=.0035): return lim-s*np.logaddexp(0,(lim-r)/s)      # folds are pressed together, never through each other
def section(surface, points, y):
    """Distance to the carrying surface along each radial line in the garment."""
    centre=(surface.P[:,0,1]+surface.P[:,360,1])*.5
    k=np.interp(y,surface.y,np.arange(len(surface.y)))
    dz=points[:,2]-np.interp(y,surface.y,centre)
    direction=np.c_[points[:,0],dz]
    r=np.linalg.norm(direction,axis=1).clip(1.e-6)
    theta=np.arctan2(points[:,0],dz)%(2*np.pi)
    if not hasattr(surface,'radius'):
        grid=np.linspace(0,2*np.pi,721)
        table=[]
        for profile,z0 in zip(surface.P,centre):
            u,v=profile[:,0],profile[:,1]-z0
            table.append(np.interp(grid,np.arctan2(u,v),np.hypot(u,v),period=2*np.pi))
        surface.radius=np.array(table)
    target=map_coordinates(surface.radius,[k,theta*720/(2*np.pi)],order=1,mode='nearest')
    return direction/r[:,None],r,target

def sleeve_crown(kind, points):
    """Ease cloth over the clavicle. Shape the sleeve head and any
    attached patch in the same pattern so the two remain flush at the seam."""
    ease,taper,rise={
        'rook': (.013, .005, .024),
        'flux': (.006, .018, .019),
        'vale': (.016, .009, .023),
        'flint':(.018, .003, .024),
        'gray': (.010, .007, .019),
    }[kind]
    p=points.copy()
    u=abs(p[:,0])
    # Fullest between the outer edge of the strap and the sleeve seam.
    # Roll away before the peak of the deltoid. The SMG jacket is slim.
    crown=ease*bump(u,.183,.052)*ss(u,.111,.176)
    upper=ss(p[:,1],1.352,1.482)
    cut=taper*ss(u,.190,.272)*ss(u,.428,.304)
    # The load-bearing slope starts at the collar and rolls gently
    # into the sleeve. Lift the yoke with the garment underneath.
    slope=rise*ss(u,.060,.106)*ss(u,.221,.142)
    p[:,1]+=upper*(crown-cut+slope)
    return p

def shape_sleeve(x):
    """Taper surplus sleeve volume along both arm segments. Blend the
    two axes through the elbow to retain a continuous inside seam."""
    a,e,h=ARM
    up=(e-a)/AL
    fore=(h-e)/FL
    q=mir(x)-e
    s,t=q@up,q@fore
    bend=ss(s+t,-.092,.083)
    axis=s[:,None]*up+((t[:,None]*fore)-(s[:,None]*up))*bend[:,None]
    radial=(q-axis)*np.c_[np.sign(x[:,0]),np.ones((len(x),2))]
    # Stop at the rolled cuff. Keep the elbow patches and the free folds
    # below the sleeve pocket. No radial change beneath the armour strap.
    take=ss(s,-.110,.015)*(.117+.039*bump(t,.119,.084))
    x-=radial*take[:,None]
    return x

def seated(name,kind,v,x):
    """Sew the waistband and carrier to their inner contours on both meshes."""
    x=x.copy()
    by=kit.LAY[kind]['belt']
    y=x[:,1]
    shirt=name=='shirt'
    # Fit the bottom and top edges as well as the centre of the belt.
    # Tuck one layer behind the other with an overlap under the webbing.
    u,r,band=section(kit.BELT,x,np.full(len(x),by))
    if shirt:
        under=ss(y,by+.079,by+.033)
        target=band-.001+.0035*ss(y,by+.027,by+.045)
        if kind=='gray':  # untucked windbreaker flares over the trouser tops
            target+=ss(y,by-.028,by-.074)*(.021+.004*np.cos(75*x[:,0]))
    else:
        under=ss(y,by-.081,by-.032)
        target=band-.001-.004*ss(y,by-.016,by+.004)+.003*ss(y,by-.026,by-.042)
        if kind=='gray':
            under=ss(y,by-.136,by-.083)
            target=band+.009-.017*ss(y,by-.090,by-.054)
    x[:,[0,2]]+=u*(under*(target-r))[:,None]
    if not shirt:
        return kit.seat_panels(kind,x)
    # The loose fabric above the belt gathers and disappears under the
    # side panels. Support it from both ends, keeping some fold depth.
    rail_min=1.091
    a=ss(y,by+.035,rail_min)
    u,r,rail=section(kit.VEST,x,np.minimum(np.maximum(y,rail_min),1.242))
    blouse=ss(y,by+.032,by+.056)*ss(y,rail_min+.001,rail_min-.022)
    want=band*(1-a)+rail*a+.007*np.sin(a*np.pi)
    x[:,[0,2]]+=u*(blouse*(want-r)*.64)[:,None]
    # The same contour drives the webbing and its inner binding. Restrict
    # pressure by pattern coordinates so no loose sleeve is pressed flat.
    u,r,rail=section(kit.VEST,x,y)
    side=ss(y,rail_min-.032,rail_min)*ss(y,1.287,1.235)
    side*=ss(abs(v[:,0]),.276,.216)
    if kind=='gray':
        # The unarmoured windbreaker bridges the small of the back down
        # to the belt. The cinch and X harness sit on the same smooth shell.
        u,r,rail=section(kit.VEST,x,np.maximum(y,1.136))
        waist=ss(y,by+.022,1.131)
        wave=.0026*np.sin(x[:,0]*43+y*39)+.0023*np.sin(x[:,0]*22-y*70)
        radius=(1-waist)*band+waist*rail
        radius+=(.0025+wave)*np.sin(waist*np.pi)
        a=ss(y,by+.017,by+.060)*ss(y,1.191,1.143)
        x[:,[0,2]]+=u*(a*(radius-.0016-r))[:,None]
        u,r,rail=section(kit.VEST,x,y)
        side=ss(y,1.106,1.124)*ss(y,1.331,1.231)*ss(abs(v[:,0]),.250,.217)
        # Long darts between the lower and upper straps. Suppress the
        # many tiny compression folds that a rigid carrier would hide.
        # The back of an outstretched sleeve also has negative z.
        # Limit the yoke to the pattern between the two rear arm seams.
        back=ss(-x[:,2],.062,.120)*ss(y,1.10,1.15)*ss(y,1.415,1.326)
        back*=ss(abs(v[:,0]),.194,.141)
        pleat=.0036*np.cos(59*x[:,0]+9*y)+.0024*np.sin(47*x[:,0]-33*y)
        x[:,[0,2]]+=u*(back*(rail-.005+pleat-r)*.86)[:,None]
        u,r,rail=section(kit.VEST,x,y)
    x[:,[0,2]]+=u*(side*(rail-.0018-r))[:,None]
    plate=ss(abs(v[:,0]),.175,.121)*ss(y,1.055,1.102)*ss(y,1.431,1.396)
    if kind=='gray': plate*=ss(y,1.265,1.24)*ss(x[:,2],0,.055)
    u,r,rail=section(kit.VEST,x,y)
    x[:,[0,2]]+=u*(plate*(soft(r,rail-.0015)-r))[:,None]
    # The waist is caught at the belt and again at the webbing. Loose
    # cloth between those lines falls in short diagonal compression folds.
    sx=v[:,0]
    ax=abs(sx)
    waist=ss(y,by+.029,by+.060)*ss(y,rail_min+.001,rail_min-.022)
    a=y-1.047+.030*np.sin(17*sx+1.4)+.007*np.sin(61*sx)
    fold=.0051*np.exp(-((a+.013)/.019)**2)-.0058*np.exp(-(a/.009)**2)
    fold+=.0023*np.sin(57*sx-38*y+.41)*np.sin(29*y+31*sx)
    x[:,[0,2]]+=u*(waist*fold*ss(ax,.221,.190))[:,None]
    if kind=='gray':
        # The harness crosses the back at two diagonals. The folds hang
        # from their lower edges and disappear again at the cinch.
        d=1.357-.85*ax-y
        loose=ss(-v[:,2],.030,.085)*ss(y,1.150,1.191)*ss(d,.005,.056)
        loose*=ss(ax,.173,.129)
        dart=ax-.119+.33*(y-1.12)+.006*np.sin(21*y+27*sx)
        ripple=.0064*bump(dart,.018,.019)-.0077*bump(dart,.0,.013)
        ripple+=.0041*bump(dart,-.017,.018)+.0023*np.cos(sx*93+.9)*ss(ax,.08,.03)
        x[:,2]-=loose*ripple
        # Break up the ruler-straight front hem without exposing the waist.
        hem=ss(y,.957,.889)
        x[:,1]+=hem*(.0032*np.sin(37*sx+.45)+.0024*np.sin(49*sx))
    return sleeve_crown(kind,shape_sleeve(x))

def cloth_low(name,c,edge):
    import bpy
    V0,T0=c['v0'],c['t0']; v,t=remesh(V0,T0,edge,it=10); m=trimesh.Trimesh(V0,T0,process=False); cp,_,tri=trimesh.proximity.closest_point(m,v); b=trimesh.triangles.points_to_barycentric(V0[T0[tri]],cp);
    # follow the drape, with the pocket relief at half strength for the silhouette
    f=(tailor.tailor_pants if name=='pants' else tailor.tailor_shirt)(c['kind'],c['x0'],V0)[0]; X=c['x0']+tailor.vnorm(c['x0'],T0)*(f*.7)[:,None]; x=(X[T0[tri]]*b[...,None]).sum(1); x=taubin(x,t,1); lv=v[:,1]; calm=(ss(lv,1.18,1.26)*(1-ss(np.abs(v[:,0]),.30,.36)) if name=='shirt' else ss(lv,.58,.66)*(1-ss(lv,.90,.94)))*1.; x=taubin(x,t,7,mask=calm)      # broad planes over chest, shoulder and thigh
    C=v[t].mean(1); by=kit.LAY[c['kind']]['belt']
    if name=='shirt': hid=C[:,1] < (.887 if c['kind']=='gray' else by-.022)
    else:
        high=.916 if c['kind']=='gray' else by+.020
        hid=C[:,1]>high
        # Hidden trouser tops can still cast an occlusion silhouette into
        # the coat in the dense bake. Use the same opening on both surfaces.
        c['t']=c['t'][c['v'][c['t'],1].mean(1)<high]
    x=seated(name,kind_:=c['kind'],v,x); c['x']=seated(name,kind_,c['v'],c['x'])
    if name=='shirt':
        # the neck opening: cut on the line where the stand collar is sewn on
        d_=neckline(x); dd_=neckline(c['x']); c['t']=c['t'][(dd_[c['t']]>-.0006).all(1)]; t,(v,x)=clip(t[~hid],d_,v,x); hid=np.zeros(len(t),bool)
    t=t[~hid]; u,ix=np.unique(t,return_inverse=True); v,x,t=v[u],x[u],ix.reshape(-1,3)
    # seams along the pattern: inseam, side of the torso, armhole
    if name=='pants': uu,y,s,th,r=tailor.legp(v); lab=lambda C: np.where(C[:,0]>0,0,1); cut=lambda a,b: (np.abs(a-b)>np.pi)
    else: uu,s,sg,th=tailor.armp(v);
    E={};
    for f_,tri_ in enumerate(t):
        for a,b in((0,1),(1,2),(2,0)): E.setdefault((min(tri_[a],tri_[b]),max(tri_[a],tri_[b])),[]).append(f_)
    C=v[t].mean(1)
    if name=='pants': _,_,_,ct,_=tailor.legp(C); reg=np.where(C[:,0]>0,0,1); wrapa=(ct+np.pi*.5)%(2*np.pi)      # cut on the inside of the leg
    else:
        cu,cs,_,ct=tailor.armp(C); arm=np.abs(C[:,0])>.215; reg=np.where(arm,np.where(C[:,0]>0,2,3),np.where(C[:,2]>-.022,0,1)); wrapa=np.where(arm,(ct+0)%(2*np.pi),0)   # cut opposite the outside seam
        wrapa=np.where(arm,(ct+np.pi)%(2*np.pi),0)
    seams=[e for e,f_ in E.items() if len(f_)==2 and (reg[f_[0]]!=reg[f_[1]] or abs(wrapa[f_[0]]-wrapa[f_[1]])>np.pi)]
    me=bpy.data.meshes.new('c'); me.from_pydata(v.tolist(),[],t.tolist()); o=bpy.data.objects.new('c',me); bpy.context.scene.collection.objects.link(o); ek={tuple(sorted(e.vertices)):e.index for e in me.edges}
    for e in seams: me.edges[ek[e]].use_seam=True
    bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active=o; o.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.unwrap(method='ANGLE_BASED',margin=.001); bpy.ops.object.mode_set(mode='OBJECT')
    q=np.zeros(len(me.loops)*2,'f4'); me.uv_layers.active.data.foreach_get('uv',q); q=q.reshape(-1,3,2).astype(float); bpy.data.objects.remove(o)
    # split corners by island
    import scipy.sparse as sp; from scipy.sparse.csgraph import connected_components
    sk=set(seams); ii=[(f_[0],f_[1]) for e,f_ in E.items() if len(f_)==2 and e not in sk]; ii=np.array(ii); isl=connected_components(sp.coo_matrix((np.ones(len(ii)),(ii[:,0],ii[:,1])),shape=(len(t),)*2),False)[1]
    key=np.c_[t.ravel(),np.round(q.reshape(-1,2),6)]; _,first,inv=np.unique(key,axis=0,return_index=True,return_inverse=True); inv=inv.ravel().reshape(-1,3); src=t.ravel()[first]; uv=q.reshape(-1,2)[first]; nn=tailor.vnorm(x,t)
    P,Vv,T=x[src],v[src],inv; out=np.zeros_like(uv)
    for i in range(isl.max()+1):
        f_=T[isl==i]; vs=np.unique(f_);
        A=.5*np.linalg.norm(np.cross(Vv[f_[:,1]]-Vv[f_[:,0]],Vv[f_[:,2]]-Vv[f_[:,0]]),axis=1).sum(); d=uv[f_]; e1,e2=d[:,1]-d[:,0],d[:,2]-d[:,0]; B=.5*np.abs(e1[:,0]*e2[:,1]-e1[:,1]*e2[:,0]).sum(); k=np.sqrt(A/max(B,1e-12)); g=uv[vs]*k
        # stand each island upright
        yy=Vv[vs]-Vv[vs].mean(0); ax=np.linalg.lstsq(g-g.mean(0),yy,rcond=None)[0]; dirn=ax[:,1]; an=np.arctan2(dirn[0],dirn[1]); c_,s_=np.cos(an),np.sin(an); g=np.c_[g[:,0]*c_-g[:,1]*s_,g[:,0]*s_+g[:,1]*c_]; out[vs]=g
    return P,T,out,isl,nn[src],Vv
def sampled(kind):
    """gloves and boots, with the texels they came from"""
    out=[]; g,P=load('swat-remastered'); b=next(q for q in P if q['name']=='Body.001'); c=comps(b)
    from body import DELTA, lift
    import re; jn=[re.sub(r'_0\d+$','',g.j['nodes'][j]['name']).replace('mixamorig:','') for j in g.j['skins'][0]['joints']]
    def cut(p,mask): f=mask[p['tri']].all(1); t=p['tri'][f]; u,i=np.unique(t,return_inverse=True); return dict(v=p['pos'][u],t=i.reshape(-1,3),uv=p['uv'][u],n=p['nor'][u],J=p['J'][u],W=p['W'][u],mat=p['mat'],g=g_)
    cx=b['pos'][:,0]; lab=np.unique(c[(np.abs(cx)>.44)&(b['pos'][:,1]<.95)])
    g_=g

    for s in(1,-1):
        d=cut(b,np.isin(c,lab)&(cx*s>0)); d['v']=d['v']+DELTA['LeftHand' if s>0 else 'RightHand']; Rl=lift('Left' if s>0 else 'Right'); d['v']=d['v']@Rl[:3,:3].T+Rl[:3,3]; d['n']=d['n']@Rl[:3,:3].T; out.append(('gloveL' if s>0 else 'gloveR',d,jn))
    g2,P2=load('swat'); g_=g2; b=next(q for q in P2 if q['name']=='boots')
    # Retain the intact upper and its original UVs on both feet. The old
    # pair had different sole heights, rotations and weights up the calf.
    parts=comps(b)
    high=kind in ('rook','vale')
    for s in (1,-1):
        d=cut(b,(parts==3)&(b['pos'][:,1] < (.40 if high else .182)))
        a=J['LeftFoot']
        scale=np.array([1.27,1.10,1.19])
        v=(d['v']-a)*scale+a+[0,.006,.012]
        # Roll the tongue inside the hem. Shorter uppers go under the pants
        # sooner, but still cover the ankle through plantar flexion.
        cuff=ss(v[:,1],.212 if high else .111,.258 if high else .169)
        v[:,[0,2]]+=(a[[0,2]]-v[:,[0,2]])*cuff[:,None]*(.23 if high else .34)
        d['v']=footwear.shape_upper(v)*[s,1,1]
        d['n']=d['n']*[s,1,1]/scale
        d['n']/=np.linalg.norm(d['n'],axis=1,keepdims=True).clip(1e-8)
        if s<0: d['t']=d['t'][:,::-1]
        out.append(('bootL' if s>0 else 'bootR',d,jn))
    return out
def pack(pieces,res=4096,pad=6):
    """shelf-free skyline packing of all islands at a common texel density"""
    isl=[]
    for i,p in enumerate(pieces):
        if p.share is not None: continue
        for c in np.unique(p.chart):
            f=p.t[p.chart==c]; vs=np.unique(f); g=p.uv[vs]; lo=g.min(0); wh=(g.max(0)-lo)*p.dens; isl.append([i,c,vs,lo,wh,False])
    order=sorted(range(len(isl)),key=lambda k:-max(isl[k][4]))
    def attempt(sc):
        sky=np.zeros(res,int); pos={}
        for k in order:
            w,h=[int(np.ceil(q*sc))+2*pad for q in isl[k][4]]; best=None
            for r in(0,1):
                a,b=(w,h) if not r else (h,w)
                if a>res or b>res: continue
                st=4 if a>40 else 2; xs=np.arange(0,res-a+1,st); from_=np.lib.stride_tricks.sliding_window_view(sky,a)[xs] if a<64 else None
                if from_ is not None: m=from_.max(1)
                else:
                    from scipy.ndimage import maximum_filter1d; m=maximum_filter1d(sky,a,origin=-(a//2) if a%2 else -(a//2)+0)[xs]; m=np.maximum(m,sky[xs+a-1])
                j=np.argmin(m+0); y=m[j]
                if y+b<=res and (best is None or y+b<best[0]): best=(y+b,xs[j],y,a,b,r)
            if best is None: return None
            _,x,y,a,b,r=best; sky[x:x+a]=y+b; pos[k]=(x,y,r)
        return pos
    lo,hi,ok=600,4200,None
    for _ in range(9):
        mid=(lo+hi)/2; p=attempt(mid)
        if p: ok,lo=(mid,p),mid
        else: hi=mid
    sc,pos=ok
    for p in pieces: p.px=np.zeros((len(p.v),2))
    for k,(x,y,r) in pos.items():
        i,c,vs,l0,wh,_=isl[k]; p=pieces[i]; g=(p.uv[vs]-l0)*p.dens*sc
        if r: g=np.c_[g[:,1],wh[0]*sc-g[:,0]]
        p.px[vs]=g+[x+pad,y+pad]
    for p in pieces:
        if p.share is not None: p.px=pieces[p.share].px
    return sc
def lining(n,Q,T,W,kind):
    """turn every open sleeve and trouser end inwards, so no gap shows beside a glove or a boot"""
    E={}; out=[]
    for a,b in np.concatenate([T[:,[0,1]],T[:,[1,2]],T[:,[2,0]]]): E[(a,b)]=E.get((a,b),0)+1
    nxt={a:b for (a,b) in E if (b,a) not in E}; seen=set()
    for s0 in list(nxt):
        if s0 in seen: continue
        L=[s0]; seen.add(s0); k=nxt[s0]
        while k!=s0 and k in nxt and k not in seen: L.append(k); seen.add(k); k=nxt[k]
        c=Q[L].mean(0)
        if len(L)<10: continue
        if n=='shirt' and abs(c[0])>.35: sd_='Left' if c[0]>0 else 'Right'; ax=J[sd_+'ForeArm']-J[sd_+'Hand']; r_in=.030; deep=.030; to=BI[sd_+'Hand']
        elif n=='pants' and c[1]<.3: sd_='Left' if c[0]>0 else 'Right'; ax=J[sd_+'Leg']-J[sd_+'Foot']; r_in=.050; deep=.028; to=BI[sd_+'Foot']
        else: continue
        ax=ax/np.linalg.norm(ax); d=Q[L]-c; d-=ax*(d@ax)[:,None]; r=np.linalg.norm(d,axis=1,keepdims=True); u=d/r; rows=[Q[L],Q[L]-u*.004+ax*.002,c+u*(r*.55+r_in*.45)+ax*deep*.45,c+u*np.minimum(r,r_in)+ax*deep]; m=len(L); v=np.concatenate([np.r_[R,R[:1]] for R in rows]); w=np.concatenate([np.r_[W[L],W[L][:1]]]*4); inner=np.zeros_like(w[:m+1]); inner[:,to]=1.; w[3*(m+1):]=.5*w[3*(m+1):]+.5*inner; w[2*(m+1):3*(m+1)]=.8*w[2*(m+1):3*(m+1)]+.2*inner
        g=np.arange(4*(m+1)).reshape(4,m+1); a_,b_,c_,d_=g[:-1,:-1].ravel(),g[:-1,1:].ravel(),g[1:,:-1].ravel(),g[1:,1:].ravel(); t=np.r_[np.c_[a_,c_,b_],np.c_[b_,c_,d_]]; ln=np.r_[0,np.cumsum(np.linalg.norm(np.diff(np.r_[Q[L],Q[L][:1]],axis=0),axis=1))]
        fn=np.cross(v[t[0,1]]-v[t[0,0]],v[t[0,2]]-v[t[0,0]]);
        fc=v[t].mean(1); fn=np.cross(v[t[:,1]]-v[t[:,0]],v[t[:,2]]-v[t[:,0]]); t=t if ((fn*(c-ax*.05-fc)).sum(1)>0).mean()>.5 else t[:,::-1]
        out.append((v,t,np.c_[np.tile(ln,4),np.repeat([0,.004,.018,.034],m+1)],w))
    return out
def anchor_yoke(pieces):
    """Sew the yoke ends into the carrier. Let the jacket ease into the
    same constraint below the clavicle while the sleeve swings forward.
    Apply this after sampling the loose shirt so the shoulder motion is
    shared by both layers only once."""
    for p in pieces:
        if p.group not in ('shirt','harness'):
            continue
        x,y,z=p.v.T
        a=ss(y,1.486,1.381)*ss(y,1.270,1.330)
        if p.group=='shirt':
            a*=ss(abs(x),.171,.082)*ss(abs(z),.069,.115)*.52
        p.w+=a[:,None]*(gearw('carrier',p.v)-p.w)

def assemble(kind,edge=(.0155,.0150)):
    pieces=[]; dense={}; C=tailor.make(kind); kit.dress(kind); rims=[]
    for n,e in(('shirt',edge[0]),('pants',edge[1])):
        c=C[n]; c['kind']=kind; P,T,uv,isl,nn,Vv=cloth_low(n,c,e); w0=(shirtw if n=='shirt' else pantsw)(P*.35+Vv*.65)
        _,first,inv=np.unique(np.round(P,7),axis=0,return_index=True,return_inverse=True); inv=inv.ravel(); Q,Tw=P[first],inv[T]; Tw=Tw[(Tw[:,0]!=Tw[:,1])&(Tw[:,1]!=Tw[:,2])&(Tw[:,2]!=Tw[:,0])]; q=mir(Q)
        if n=='shirt':
            x,y=q[:,0],q[:,1]
            fore=ss(x,.312,.369)
            core=np.maximum(ss(x,.168,.113)*ss(y,1.46,1.40),ss(y,1.286,1.233)*ss(x,.278,.219))
            hd=np.maximum.reduce([fore,core,ss(y,1.490,1.520)*ss(x,.153,.102)])
        else: hd=np.maximum(ss(q[:,1],.965,.990),1-ss(q[:,1],.64,.70))
        cand=np.nonzero(w0.sum(0)>1e-6)[0]; W=np.zeros((len(Q),len(BONES))); W[:,cand]=skin.fit(Q,Tw,w0[first][:,cand]/w0[first][:,cand].sum(1,keepdims=True),[BONES[k] for k in cand],hd,verbose=n)
        if n=='pants':
            # Smooth analytic bend across the rear and sides of the knee.
            # Both straps and the cloth beneath use this same interpolation.
            for s,sign in (('Left',1),('Right',-1)):
                k=Q[:,0]*sign>0
                a=ss(abs(Q[k,1]-.502),.147,.086)[:,None]
                W[k]+=a*(knee_weights(Q[k],s)-W[k])
        if kind=='gray':
            # Match both layers at the coat opening even when the lead leg
            # is fully flexed. The waist cinches back to the pelvis.
            a=ss(Q[:,1],.847,.884)*ss(Q[:,1],.988,.958)
            edge_weight=np.zeros_like(W)
            f=ss(Q[:,1],.948,.846)
            l=ss(Q[:,0],-.08,.08)
            edge_weight[:,0]=1-f
            edge_weight[:,BI['Left_Hip_Half']]=l*f
            edge_weight[:,BI['Right_Hip_Half']]=(1-l)*f
            W+=a[:,None]*(edge_weight-W)
            if n=='shirt':
                # The two diagonal webbing tails lie directly on the ribs.
                alpha=ss(Q[:,1],1.061,1.127)*ss(Q[:,1],1.314,1.23)*ss(abs(Q[:,0]),.243,.211)
                supported=np.zeros_like(W)
                torso(Q,supported)
                W+=alpha[:,None]*(supported-W)
        if n=='pants':
            # Final fit includes the hem weights and the pressure of the
            # trouser leg against the holster, below the crotch seam.
            y=Q[:,1]
            W+=(pantsw(Q)-W)*(ss(y,.758,.670)*ss(y,.611,.646))[:,None]
            zone=(y>.670)&(y<(.876 if kind=='gray' else .943))
            W[:,cand]=skin.limit_strain(Q,Tw,W[:,cand],[BONES[k] for k in cand],
                                         skin.poses(),zone,limit=1.49,bias=.018)
            # Below the gusset the inner panels have to fan out when the
            # knees separate. Leave the outer thighs fixed under the gear.
            crotch=(abs(Q[:,0])<.094)&(y>.625)&(y<(.876 if kind=='gray' else .943))
            W[:,cand]=skin.limit_strain(Q,Tw,W[:,cand],[BONES[k] for k in cand],
                                         skin.poses(),crotch,limit=1.39,bias=.009)
            back=(Q[Tw,2].mean(1)<-.045)&(Q[Tw,1].mean(1)>.782)
            CLOTHW['seat']=trimesh.Trimesh(Q,Tw[back],process=False)
            if kind in ('gray','rook'):
                right=(W[Tw,BI['RightUpLeg']].mean(1)>.48)&(y[Tw].mean(1)<.820)
                CLOTHW['webbing']=trimesh.Trimesh(Q,Tw[right],process=False)
        else:
            # Fit the entire armhole after applying the harness constraints.
            # The loaded sleeve must blend into those anchored rib weights.
            x,y=abs(Q[:,0]),Q[:,1]
            W[:,cand]=skin.limit_strain(Q,Tw,W[:,cand],[BONES[k] for k in cand],
                                         skin.poses(),(x>.113)&(x<.395)&(y>1.190),
                                         limit=1.32,bias=.0025)
            CLOTHW['blouse']=trimesh.Trimesh(Q,Tw,process=False)
        CLOTHW[n]=(Q,W); pieces.append(Piece(P,T,uv,isl,W[inv],1.0 if n=='shirt' else .86,n,nn)); dense[n]=[c]; rims+=lining(n,Q,Tw,W,kind)
    for v,t,uv,W in rims: m=M(v,t,uv,'cloth'); m.st=np.full(len(v),9.); pieces.append(Piece(v,t,uv,np.zeros(len(t),int),W,.55,'lining')); dense.setdefault('lining',[]).append(m)
    twin={}
    samples=sampled(kind)
    kit.build(kind)
    kit.seat_flaps(kind,CLOTHW['seat'])
    footwear.build(kind,next(d for n,d,_ in samples if n=='bootL'),kit.Group)
    poses=skin.poses()
    for g in kit.G:
        if g.name.startswith(('sleeve','pad','harness')):
            for m in g.lo+g.hi:
                m.v=sleeve_crown(kind,m.v)
            if g.name in kit.LM:
                kit.LM[g.name]=sleeve_crown(kind,kit.LM[g.name])
        for k,m in enumerate(g.lo):
            ch=m.charts if m.charts is not None else np.zeros(len(m.t),int); sh=None
            key=(g.name[:-1],k,g.name[-1]) if g.name[-1] in 'LR' else None
            if key and key[2]=='R' and (key[0],k) in twin and len(pieces[twin[(key[0],k)]].t)==len(m.t): sh=None
            if key and key[2]=='L': twin[(key[0],k)]=len(pieces)
            if g.name.startswith(('sleeve','pad')):
                weights=sleeve_weights(m.v,m.t,poses)
            else:
                weights=gearw(g.bone,m.v,getattr(m,'anchor',None))
            dens=g.dens*(1.15 if m.mat in('polymer','brass','red') and np.ptp(m.uv,0).max()<.3 else 1.)
            pieces.append(Piece(m.v,m.t,m.uv,ch,weights,dens*(.7 if key else 1),g.name,None,sh))
            pieces[-1].surface=m.mat
        dense[g.name]=g.hi
    for n,d,jn in samples:
        W=np.zeros((len(d['v']),len(BONES))); extra=np.zeros((len(d['v']),len(jn)))
        np.add.at(extra,(np.repeat(np.arange(len(d['v'])),4),d['J'].astype(int).ravel()),d['W'].astype(float).ravel());
        import xatlas
        vm,ix,uv=xatlas.parametrize(d['v'].astype('f4'),d['t'].astype('u4')); T=ix.astype(int);
        A3=.5*np.linalg.norm(np.cross(d['v'][vm][T[:,1]]-d['v'][vm][T[:,0]],d['v'][vm][T[:,2]]-d['v'][vm][T[:,0]]),axis=1).sum(); e1,e2=uv[T[:,1]]-uv[T[:,0]],uv[T[:,2]]-uv[T[:,0]]; uv=uv*np.sqrt(A3/(.5*np.abs(e1[:,0]*e2[:,1]-e1[:,1]*e2[:,0]).sum()))
        # islands from connectivity
        import scipy.sparse as sp; from scipy.sparse.csgraph import connected_components
        cc=connected_components(sp.coo_matrix((np.ones(2*len(T)),(np.r_[T[:,0],T[:,1]],np.r_[T[:,1],T[:,2]])),shape=(len(uv),)*2),False)[1]
        p=Piece(d['v'][vm],T,uv.astype(float),cc[T[:,0]],None,(1.69 if kind=='gray' else 1.15) if 'glove' in n else 1.14,n,d['n'][vm])
        d['source']=vm
        p.surface='leather'
        if n.startswith('boot'): p.w=gearw('foot'+n[-1],p.v)
        else: p.jw=(extra[vm],jn)
        pieces.append(p); dense[n]=d
    # Last in the index buffer so drawing the pistol is a per-actor
    # draw-range change, with no second weapon rig or draw call.
    for n,d in sidearm.stow(kind,kit.HOLSTER.get('mount')):
        w=gearw(kit.HOLSTER['bone'],d['v'])
        p=Piece(d['v'],d['t'],d['uv']*.322,np.zeros(len(d['t']),int),w,1.,n,d['n'])
        p.surface='metal'
        pieces.append(p)
        dense[n]=d
    if kind!='gray':  # the windbreaker has no plate behind its crossed straps
        anchor_yoke(pieces)
    sc=pack(pieces); print(kind,'tris',sum(len(p.t) for p in pieces),'verts',sum(len(p.v) for p in pieces),'texels/m',round(sc), {n:sum(len(p.t) for p in pieces if p.group==n) for n in dict.fromkeys(p.group for p in pieces)})
    return pieces,dense,C
if __name__=='__main__':
    import time; t=time.time(); pc,d,C=assemble(sys.argv[1]); print(round(time.time()-t,1),'s')
    from PIL import Image,ImageDraw; im=Image.new('RGB',(1024,1024)); dr=ImageDraw.Draw(im)
    for p in pc:
        for f in p.t[::1]: dr.polygon([tuple(q/4) for q in p.px[f]],outline=(90,140,200) if p.group in('shirt','pants') else (200,160,90))
    im.save(WORK+'atlas.png')
