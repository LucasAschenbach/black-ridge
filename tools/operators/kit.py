from paths import HERE, RIDGE, WORK, native
from prim import *
from copy import copy
from body import J0, HEAD
G=[]
class Group:
    def __init__(s,name,bone,dens=1.): s.name,s.bone,s.dens,s.lo,s.hi=name,bone,dens,[],[]; G.append(s)
    def add(s,fn,f,lo=True,hi=True,anchor=None):
        """fn(q) -> mesh or list, in the local frame of f"""
        for q,on,dst in ((0,lo,s.lo),(1,hi,s.hi)):
            if on:
                r=fn(q)
                for m in (r if isinstance(r,(list,tuple)) else [r]):
                    part=m.map(f)
                    # Hard parts share the binding height of their mounting
                    # point. A flexible lead can supply one height per vertex.
                    part.anchor=anchor(part.v) if callable(anchor) else anchor
                    dst.append(part)
        return s
def at(fn,**k): return lambda q: [m.move(**k) for m in ((lambda r: r if isinstance(r,(list,tuple)) else [r])(fn(q)))]
def webbing(w,h=.0245,tack=.038,off=0.,mat='webbing',th=.0021,tint=0):
    def hf(X,Y): c=np.abs(((X-off)/tack)%1-.5)*2; return .0009*(1-c**6)-.0014*np.exp(-((1-c)/.07)**2)
    return slab(w,h,th,rc=.0016,re=.0012,q=1,step=.0026,hf=hf,ne=3,mat=mat,tint=tint)
def pals(w,h,rows,gap=.0375,v0=None,**k):
    v0=(rows-1)/2*gap if v0 is None else v0; return [webbing(w,**k).move(0,v0-i*gap,0) for i in range(rows)]
def piping(w,h,rc,d,r=.0016,mat='webbing',q=1,wp=None,sides=8):
    a=np.linspace(0,np.pi/2,7); P=[]
    for cx,cy,s in ((w/2-rc,h/2-rc,0),(-w/2+rc,h/2-rc,1),(-w/2+rc,-h/2+rc,2),(w/2-rc,-h/2+rc,3)):
        b=a+s*np.pi/2; P+= [(cx+rc*np.cos(t),cy+rc*np.sin(t),d) for t in b]
    P.append(P[0]); P=np.array(P);
    if wp: P[:,0]*=wp(P[:,1])
    return tube(P,r,mat,q=1,sides=sides,n=260,smooth=False) if 0 else tube(_dens(P,.004),r,mat,q=1,sides=sides,n=len(_dens(P,.004)),smooth=True)
def _dens(P,st):
    s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]; k=np.r_[True,np.diff(s)>1e-7]; n=max(4,int(s[-1]/st)); u=np.linspace(0,s[-1],n); return np.c_[[np.interp(u,s[k],P[k,i]) for i in range(3)]].T
def buckle(w=.042,h=.034,D=.009):
    def f(q):
        o=[slab(w,h,D,rc=.006,re=.003,mat='polymer',q=q,ne=3 if q else 1)]
        if q: o+= [slab(w*.34,h*.62,D+.0022,rc=.004,re=.0016,mat='polymer',q=1), slab(w*1.12,h*.24,D*.8,rc=.003,re=.0015,mat='polymer',q=1).move(0,h*.44), slab(w*1.12,h*.24,D*.8,rc=.003,re=.0015,mat='polymer',q=1).move(0,-h*.44), slab(w*.13,h*.5,D+.0012,rc=.002,re=.001,mat='polymer',q=1).move(-w*.34,0), slab(w*.13,h*.5,D+.0012,rc=.002,re=.001,mat='polymer',q=1).move(w*.34,0)]
        return o
    return f
def ladder(w=.036):
    return lambda q: [slab(w,.017,.0055,rc=.003,re=.0018,mat='polymer',q=q,ne=3 if q else 1)]+([slab(w*.8,.0035,.0075,rc=.0015,re=.0012,mat='polymer',q=1).move(0,k) for k in(-.004,.004)] if q else [])
def shell(fn,rows,half=.0122,lift=.0017,tack=.030,mat='webbing',tint=0):
    """bands of webbing sewn round a padded form: the same surface, lifted between two heights"""
    out=[]
    for v0 in rows:
        m=fn(1); d=m.v; keep=(np.abs(d[m.t][:,:,1]-v0)<half).all(1); v=d.copy(); k=np.abs(((v[:,0])/tack)%1-.5)*2; g=np.where(v[:,2]>.004,1,0)
        n=np.zeros_like(v); f=np.cross(v[m.t[:,1]]-v[m.t[:,0]],v[m.t[:,2]]-v[m.t[:,0]]); [np.add.at(n,m.t[:,q],f) for q in range(3)]; n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-12
        v=v+n*(lift*(1-.75*np.exp(-((1-k)/.05)**2))*g)[:,None]; o=M(v,m.t[keep],m.uv,mat,tint)
        # Doubled edge stitch and a transverse tack at each webbing cell.
        seam=half-np.abs(d[:,1]-v0)-.0018
        o.st=np.minimum(seam,(1-k)*tack*.5-.0009) if tack<.5 else seam
        out.append(o)
    return out
def pouch(w,h,D,rows=3,flap=0,pil=.005,rough=.0010,seed=0,vel=False,rowgap=.0375,re=.012,taper=.06,cut=.35,mat='cordura'):
    wp=lambda Y: 1-taper*ss(-Y,-h*.1,h*.5)
    def body(q): return slab(w,h,D,rc=re*1.25,re=re,pil=pil,rough=rough*(1 if q else .5),seed=seed,q=q,wp=wp,mat=mat,step=None if q else .026,ne=None if q else 3)
    def f(q):
        o=[body(q)]
        if q:
            if rows:
                top=(h/2-.026) if not flap else (-h/2+.020+(rows-1)*rowgap); o+=shell(body,[top-i*rowgap for i in range(rows)])
            if not flap: o+=shell(body,[h/2-.0065],half=.0055,lift=.0012,tack=9.)
        if flap:
            chamfer=lambda Y: 1-.22*ss(-Y,flap*.5-.014,flap*.5)
            fl=lambda q: slab(w+.003,flap,.0062,rc=.007,re=.0030,pil=.0015,rough=rough*.5,seed=seed+9,q=q,wp=chamfer,ne=4 if q else 2,step=None if q else .024,mat=mat)
            o.append(fl(q).move(0,h/2-flap/2+.003,D+pil*.35-.0012))
            o.append(slab(.021,.034,.005,rc=.003,re=.002,mat='webbing',q=q).move(0,h/2-flap-.008,D+pil*.7-.001))
            if q: o+=[piping(w-.008,flap-.010,.006,D+pil*.35+.0062,.0006,'cordura').move(0,h/2-flap/2+.003)]
        return o
    return f
def mag(w=.062,h=.115,d=.024,ribs=True):
    def f(q):
        o=[rbox(w,h,d,.0035,q=q)]
        if q and ribs:
            o+=[slab(w*.46,.0022,.0009,rc=.0008,re=.0007,mat='polymer',q=1).move(0,h/2-.026-i*.0065,d/2-.0002) for i in range(7)]
            o+=[slab(w*1.05,.012,.003,rc=.002,re=.0015,mat='polymer',q=1).move(0,h/2-.007,d/2-.0012), slab(.0045,h*.8,.0010,rc=.0015,re=.0008,mat='polymer',q=1).move(w*.30,-.004,d/2-.0002), slab(.0045,h*.8,.0010,rc=.0015,re=.0008,mat='polymer',q=1).move(-w*.30,-.004,d/2-.0002)]
        elif q: o+=[slab(w*.12,h*.85,.0012,rc=.0015,re=.001,mat='polymer',q=1).move(k*w,0,d/2-.0002) for k in(-.28,0,.28)]
        return o
    return f
def tilted(fn,rz=0.,rx=0.,**k): return lambda q:[m.euler(rx,0,rz).move(**k) for m in fn(q)]
def loop(w,h,d=.004,r=.0024,mat='webbing'): return lambda q: tube([(-w/2,0,0),(-w*.42,h*.7,d),(0,h,d*1.4),(w*.42,h*.7,d),(w/2,0,0)],r,mat,q=q,sides=8 if q else 4,n=None if q else 6,flat=1.)
def radio(ant=.13):
    def f(q):
        o=[rbox(.052,.13,.030,.005,q=q), lathe([(0,.0),(.0055,.0),(.0055,.018),(.0045,.022),(.0036,.03),(.0032,ant),(.0,ant+.002)],q=q,sides=None if q else 5,mat='rubber').move(-.014,.064), lathe([(0,0),(.0075,0),(.0075,.012),(.006,.014),(0,.014)],q=q,sides=None if q else 7).move(.013,.064)]
        if q: o+=[slab(.040,.055,.0016,rc=.003,re=.001,q=1,mat='rubber').move(0,-.012,.0148),lathe([(0,0),(.005,0),(.005,.017),(0,.017)],q=1).move(0,.064,-.004)]+[slab(.03,.0022,.0012,rc=.001,re=.0008,q=1,mat='polymer').move(0,.03+i*.005,.0148) for i in range(4)]
        return o
    return f
def shellrow(n, gap):
    """Separate cartridge profiles and elastic loops in both meshes."""
    def f(q):
        parts = []
        sides = 24 if q else 14
        hull = [(0,-.029),(.009,-.029),(.0101,-.027),(.0101,.019),(0,.019)]
        cap = [(.0105,.018),(.0107,.030),(.0115,.031),(.0115,.033),
               (.0107,.034),(.004,.034),(.003,.033),(0,.033)]
        for i in range(n):
            u = (i - (n-1)/2)*gap
            parts.extend([
                lathe(hull, 'red', q=q, sides=sides).move(u,0,.011),
                lathe(cap, 'brass', q=q, sides=sides).move(u,0,.011),
                slab(gap-.001,.024,.024,rc=.011,re=.011,mat='webbing',
                     q=q,step=.003 if q else .014,ne=5 if q else 3).move(u,-.002,0)
            ])
        return parts
    return f
V=lambda u,y,back=False: VEST.wrap(u,y,back)
# --- vest ----------------------------------------------------------------------
def first(mesh,o,d,lo=.02,hi=.16):
    """nearest cloth along rays from a limb's axis"""
    loc,ri,_=CLOTH[mesh].ray.intersects_location(o,d,multiple_hits=True); R=np.full(len(o),np.nan); t=np.einsum('ij,ij->i',loc-o[ri],d[ri]); k=(t>lo)&(t<hi)
    for a,b in zip(ri[k],t[k]): R[a]=np.nanmin([R[a],b])
    return R
def on_cloth(lim,mesh,gap=.0012):
    """let a limb surface rest on the draped cloth"""
    v=np.repeat(lim.v,97); th=np.tile(lim.th,44); D=np.cos(th)[:,None]*lim.e1+np.sin(th)[:,None]*lim.e2; r=first(mesh,lim.a+v[:,None]*lim.w,D).reshape(44,97); ok=~np.isnan(r); base=lim.R.copy(); r=np.where(ok,r,base); r=np.clip(r,base-.012,base+.034); lim.R=np.maximum(gaussian_filter(r,(1.1,2.2),mode=('nearest','wrap')),gaussian_filter(r,(2.5,5),mode=('nearest','wrap'))-.001)+gap; return lim
class Strap:
    """follows the shirt over the shoulder and leans with the slope of the trapezius"""
    def __init__(s,side,x=.106,flare=.012):
        A=np.linspace(-.05,np.pi+.05,46); q=np.linspace(0,1,46); top=ss(q,.1,.45)*(1-ss(q,.55,.95)); xx=x+flare*top; P=[];X=[]
        for a,xc in zip(A,xx):
            d=np.array([0,np.sin(a),np.cos(a)]); k=np.array([-.026,-.013,0,.013,.026]); o=np.array([[side*(xc+e),1.350,-.014] for e in k]); R=outer('shirt',o,d); g=~np.isnan(R); c=np.polyfit(k[g],R[g],1) if g.sum()>2 else (0,.16); c=(np.clip(c[0],-1.0,.35),c[1])
            r=np.nanmax(R-c[0]*k); P.append([side*xc,*(np.array([1.350,-.014])+(r+.0014)*d[1:])]); X.append(np.r_[1.,side*c[0]*d[1:]])
        P=np.array(P); X=np.array(X); P=np.c_[P[:,0],gaussian_filter(P[:,1:],(2.4,0),mode='nearest')]; X=gaussian_filter(X,(2.6,0),mode='nearest')
        L=np.r_[0,np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]; s.L=L[-1]; u=np.linspace(0,L[-1],120); f=lambda Z: np.c_[[np.interp(u,L,Z[:,i]) for i in range(3)]].T; s.P=f(P); s.X=f(X)
        T=np.gradient(s.P,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True); s.X-=T*(s.X*T).sum(1,keepdims=True); s.X/=np.linalg.norm(s.X,axis=1,keepdims=True); s.Nn=np.cross(s.X,T); s.side=side
        s.Nn=np.where((s.Nn*(s.P-[0,1.35,-.014])).sum(1,keepdims=True)<0,-s.Nn,s.Nn)
    def wrap(s,v0,u0=0):
        def f(p):
            k=np.clip((v0+p[:,1])/s.L*119,0,119); g=lambda A: np.c_[[map_coordinates(A[:,i],[k],order=1,mode='nearest') for i in range(3)]].T
            return g(s.P)+(u0+p[:,0])[:,None]*g(s.X)+p[:,2:3]*g(s.Nn)
        return f
LM={}
def mark(tag,f,w,h,d,u=0,v=0):
    """remember the four corners of a part for the alignment with the reference sheets"""
    LM[tag]=f(np.array([[u-w/2,v+h/2,d],[u+w/2,v+h/2,d],[u-w/2,v-h/2,d],[u+w/2,v-h/2,d]]))
# Measured on the front view of each sheet, in metres from the centre line and the floor.
LAY=dict(
 rook=dict(cells=[(-0.1367, 0.0768), (-0.0567, 0.0799), (0.0349, 0.0805), (0.1203, 0.0735)],top=1.232,bot=1.0489,mag=.064,tz=(.16,.12,.14,.10),side=(-0.1927, 0.045, 1.2307, 1.0652),radio=(0.1836, 0.045, 1.2918, 1.0737),plate=1.457,velcro=(.153,.076,1.374),pals=(1.306,),belt=.960,buckle=(.062,.050,.012)),
 flux=dict(cells=[(-0.0844, 0.0649), (-0.0062, 0.0724), (0.0735, 0.0707)],top=1.2525,bot=1.1001,mag=.050,tz=(.10,.08,.09),side=(-0.1661, 0.0695, 1.2666, 1.1077),radio=(0.1591, 0.0722, 1.265, 1.1084),plate=1.457,velcro=(.154,.076,1.374),pals=(1.312,),belt=.991,buckle=(.074,.056,.0)),
 vale=dict(cells=[(-0.0904, 0.0736), (-0.0046, 0.0827), (0.0836, 0.0738)],top=1.2528,bot=1.0972,mag=.066,tz=(.12,.12,.12),side=(-0.1767, 0.0688, 1.2811, 1.1057),radio=(0.168, 0.0688, 1.2803, 1.106),plate=1.468,velcro=(.158,.076,1.390),pals=(1.312,),belt=.990,buckle=(.074,.052,.008)),
 flint=dict(cells=[(-0.0834, 0.0672), (-0.0036, 0.0794), (0.0789, 0.0675)],top=1.2494,bot=1.0579,mag=.062,tz=(.14,.10,.12),side=(-0.1768, 0.0739, 1.2626, 1.0742),radio=(0.1664, 0.0742, 1.266, 1.0684),plate=1.452,velcro=(.180,.050,1.436),pals=(),belt=.977,buckle=(.078,.056,.002)))
LAY['gray']=dict(LAY['flux'],belt=.978,bot=1.097,top=1.229,
                 cells=[(-.082,.071),(-.004,.071),(.074,.071)],
                 side=(-.161,.069,1.25,1.105),radio=(.154,.071,1.254,1.102),
                 buckle=(.065,.044,.0))

def pocket_mount(surface,u,y,depth,back=False):
    """Rigid pocket with a sewn return to the curved support along its rim."""
    tangent=surface.mount(u,y,back)
    wrapped=surface.wrap(u,y,back)
    def mount(p):
        a=tangent(p+[0,0,depth])
        b=wrapped(p+[0,0,-.004])
        return a+ss(p[:,2],.021,0.)[:,None]*(b-a)
    return mount

def rigid_mount(surface,u,y,depth):
    tangent=surface.mount(u,y)
    return lambda p:tangent(p+[0,0,depth])

def radio_mount(L):
    # The handset and its lead plug into the same local frame. Taking
    # another tangent at the top of the pouch misplaces the socket.
    u,_,top,bottom=L['radio']
    mount=rigid_mount(VEST,u,(top+bottom)/2,.0115)
    offset=np.array([0,(top-bottom)/2-.059,.024])
    return lambda p:mount(p+offset)

def front_row(kind,g,L):
    # front row
    h=L['top']-L['bot']; yc=(L['top']+L['bot'])/2
    for i,(u,w) in enumerate(L['cells']):
        depth=.015 if kind=='gray' else .0205
        f=pocket_mount(VEST,u,yc,depth)
        fl=kind=='flint' and i!=1; g.add(pouch(w,h,.040,rows=(4 if kind=='rook' else 3) if not fl else 0,seed=i+1,flap=.098 if fl else 0,rowgap=.0385),f); mark(f'pouch{i}',f,w,h,.038)
        # The plate gets deeper towards the top. Cant the magazine
        # slightly out at its exposed end without bending the magazine.
        mh=.115
        up=.056 if kind=='rook' else (.062 if not fl else .052)
        def seated_mag(p,F=rigid_mount(VEST,u,yc,depth),t=L['tz'][i]+.041):
            c,sn=np.cos(t),np.sin(t)
            X,Y,Z=p.T
            y,z=Y*np.cos(.17)-Z*np.sin(.17),Y*np.sin(.17)+Z*np.cos(.17)
            return F(np.c_[X*c-y*sn-.004,X*sn+y*c+h/2+up-mh/2,z+.024])
        g.add(mag(L['mag'],mh,.023,kind not in ('flux','gray')),seated_mag,anchor=L['top']-.013)
        mark(f'mag{i}',seated_mag,L['mag'],0,.011,v=mh/2)
        if kind in ('rook','vale','flint'):
            # Both strands cross the lip of the magazine and disappear
            # inside the rear of the pouch. Keep the loop in the same frame
            # as the rigid magazine when its exposed end is tilted.
            def retainer(q):
                rim=mh/2
                return [tube([(s*.006,rim-up-.006,.015),
                              (s*.004,rim-.005,.0145),(s*.003,rim+.002,.011),
                              (s*.003,rim+.003,0),(s*.003,rim+.002,-.011),
                              (s*.005,rim-.006,-.014),(s*.009,rim-up-.005,-.015)],
                             .0024,'webbing',tint=2,q=q,sides=8 if q else 4,
                             n=42 if q else 13) for s in (-1,1)]
            g.add(retainer,seated_mag,anchor=L['top']-.013)
    u,w,t,b_=L['side']; f=pocket_mount(VEST,u,(t+b_)/2,.0115); g.add(pouch(w,t-b_,.040,rows=0 if kind!='rook' else 3,flap=.080 if kind!='rook' else 0,seed=11),f); mark('side',f,w,t-b_,.036)
    u,w,t,b_=L['radio']
    f=pocket_mount(VEST,u,(t+b_)/2,.0115)
    h=t-b_
    g.add(pouch(w,h*.80,.040,rows=0,seed=12),lambda p:f(p+[0,-h*.10,0]))
    g.add(radio(.10 if kind!='vale' else .12),radio_mount(L),anchor=t-.058)
    mark('radio',f,w,h*.8,.036,v=-h*.10)
    def keeper(q):
        return [slab(.020,h*.45,.006,.003,.0014,mat='webbing',q=q)
                .move(0,h*.075,.040),
                slab(.026,.023,.005,.004,.0015,mat='polymer',q=q)
                .move(0,h*.021,.045),
                slab(.021,.012,.003,.002,.001,mat='webbing',q=q)
                .move(0,h*.022,.049)]
    g.add(keeper,f)

def radio_lead(g,u,y,depth,L,small=False):
    # Mount the radio grille on the housing in its own local frame. Both
    # share the same weights and move with the carrier as the torso bends.
    f=V(u,y)
    def unit(q):
        z=depth+.010
        out=[rbox(.042,.056,.021,.005,q=q).move(0,0,z)]
        if q:
            out.extend([lathe([(0,0),(.015,0),(.0155,.002),(.013,.003),(0,.003)],
                               q=1).euler(np.pi/2).move(0,.004,z+.010),
                        slab(.025,.004,.002,.001,.001,mat='polymer',q=1)
                        .move(0,-.019,z+.010)])
            for j in range(-4,5):
                w=2*np.sqrt(.013**2-(j*.0028)**2)
                out.append(slab(w,.0013,.001,.0005,.0004,mat='rubber',q=1)
                           .move(0,.004+j*.0028,z+.013))
        out.append(lathe([(.0052,-.019),(.0062,-.016),(.0062,.0),(.0050,.004)],
                          'rubber',q=q,sides=None if q else 6).move(0,-.028,z))
        return out
    g.add(unit,f,anchor=y)
    mark('ptt',f,.042,.056,depth+.020)
    lead=Group('lead','lead',.7); a=f(np.array([[.006,.027,depth+.010]]))[0]
    # The earpiece sits behind the mask strap. Terminate inside its lower rim.
    jack=np.array([.106,1.603,-.027])
    cord=[a,a+[.002,.040,.000],[.115,1.490,.112],[.122,1.544,.058],
          [.115,1.569,.000],jack+[0,-.013,0],jack]
    lead.add(lambda q: tube(cord,.0021,'rubber',q=q,sides=10 if q else 5,n=None if q else 16),lambda p:p,
             anchor=lambda p:y+(p[:,1]-y)*ss(p[:,1],y+.039,1.515))
    lead.add(lambda q: lathe([(.003,-.012),(.0045,-.010),(.0045,-.005),(.006,-.004),(.006,.007)],'rubber',q=q,sides=None if q else 7),lambda p:p+jack)
    b=f(np.array([[0,-.044,depth+.010]]))[0]
    socket=radio_mount(L)
    radio_y=L['radio'][2]-.058
    c=socket(np.array([[0,.083,-.004]]))[0]
    lead.add(lambda q: lathe([(.0053,.062),(.006,.068),(.006,.074),
                              (.0047,.075),(.0045,.084),(.0032,.088)],
                              'rubber',q=q,sides=12 if q else 6).move(0,0,-.004),socket,anchor=radio_y)
    # Enter the top of the radio along its vertical axis, clearing the antenna.
    wire=[b,b+[.001,-.017,.006],(b+c)/2+[0,-.009,.030],
          c+[-.005,.020,.013],c+[0,.011,0],c]
    lead.add(lambda q: tube(wire,.0032,'rubber',q=q,sides=10 if q else 5,
                           n=None if q else 15),lambda p:p,
             anchor=lambda p:radio_y+(y-radio_y)*ss((p-c)@(b-c)/np.dot(b-c,b-c),.12,.91))

def light_rig():
    """Flux windbreaker. The chest rig is suspended from two crossed straps."""
    L=LAY['gray']
    g=Group('vest','torso')
    g.add(lambda q: slab(.401,.148,.019,.016,.005,mat='cordura',q=q,
                         step=None if q else .018).move(d=-.003),V(0,1.176))
    front_row('gray',g,L)
    # Continuous horizontal cinch around the jacket just above the lower hem.
    per=VEST.per(1.136)
    yoke=Group('harness','harness')
    cinch=Group('cinch','torso')
    cinch.add(lambda q: slab(per-.20,.027,.008,.003,.0015,mat='webbing',q=q,
                             step=None if q else .013).move(d=-.003),
              VEST.wrap(per/2,1.136,hoop=True))
    for side in (-1,1):
        cinch.add(at(ladder(.033),rot=np.pi/2,d=.004),V(side*.128,1.136,True))
        S=Strap(side,.104,.015)
        # One strip from the chest buckle over the clavicle to the back
        # yoke. Rotate the cross-section with the changing direction.
        def over(p):
            x,t,z=p.T
            s=t/S.L
            col=S.wrap(0)(p)
            # Turn inward across the shoulder blade, then land under the tab.
            f=ss(s,.62,.97)
            run=(s-.63)/.37
            angle=side*.79*ss(s,.60,.82)
            xo=side*.117*(1-np.clip(run,0,1)**1.17)+x*np.cos(angle)
            yo=1.505-.137*run-x*np.sin(angle)
            back=V(0,0,True)(np.c_[-xo,yo,z-.006*ss(abs(xo),.13,.03)])
            return col+(back-col)*f[:,None]
        yoke.add(lambda q: slab(.034,S.L,.007,.004,.002,mat='webbing',q=q,
                             step=.003 if q else .012).move(0,S.L/2,-.002),over)
        pad=lambda q: slab(.051,S.L*.52,.010,.008,.003,mat='cordura',q=q,
                           step=.003 if q else .015).move(0,S.L*.265,.002)
        yoke.add(pad,over)
        yoke.add(lambda q: shell(pad,np.linspace(.023,S.L*.49,9),half=.012,
                              tack=.047,lift=.0018),over,lo=False)
        # The front of the harness ends on the chest rig, with a web tail
        # passing through the side-release buckle.
        f=V(side*.105,1.300)
        yoke.add(lambda q: slab(.034,.151,.009,.004,.002,mat='webbing',q=q,
                             step=None if q else .013).move(d=-.003),f)
        yoke.add(at(buckle(.040,.046,.012),d=.005),f)
        yoke.add(at(ladder(.049),v=-.036,d=.006),f)
        if side>0:
            radio_lead(g,side*.104,1.382,.020,L,small=True)
        # Drop diagonally across the back, then level out around the ribs.
        # Measure the path along the jacket to preserve the width of the
        # strap and keep the adjuster square through the bend.
        length=VEST.per(1.18)/2-.16
        t=np.linspace(0,1,121)
        u=length*t
        y=1.177+.191*(1-t)**1.92
        arc=np.r_[0,np.cumsum(np.hypot(np.diff(u),np.diff(y)))]
        def diagonal(p):
            x,s,z=p.T
            a=np.interp(s,arc,u)
            b=np.interp(s,arc,y)
            slope=.191*1.92/length*(1.-a/length)**.92
            width=x/np.hypot(1.,slope)
            return V(0,0,True)(np.c_[side*a+slope*width,b+side*width,z-.006*ss(a,.135,.026)])
        yoke.add(lambda q: slab(.030,arc[-1],.010,.0035,.002,mat='webbing',
                             q=q,step=.003 if q else .009)
              .move(v=arc[-1]/2,d=-.003),diagonal)
        yoke.add(at(ladder(.040),v=arc[-1]*.408,d=.007),diagonal)
    tab=lambda p: V(0,1.368,True)(p-[0,0,.006])
    yoke.add(lambda q: slab(.076,.076,.013,.012,.003,q=q,
                         wp=lambda y:1-.41*ss(abs(y),.014,.038)).move(d=.003),tab)
    yoke.add(lambda q: piping(.062,.062,.015,.016,.0011,'webbing'),tab,lo=False)
    yoke.add(lambda q: slab(.054,.020,.0018,.003,.001,mat='webbing',q=1)
          .move(d=.015),tab,lo=False)
    # Right breast zipper and fabric pull.
    f=V(.043,1.341)
    g.add(lambda q: slab(.016,.110,.006,.003,.001,mat='cloth',q=q,
                         step=None if q else .012).move(d=-.003),f)
    g.add(lambda q: slab(.004,.102,.002,.001,.0005,mat='polymer',q=q,
                         step=None if q else .012).move(d=.0025),f)
    g.add(lambda q: [rbox(.003,.0015,.002,.0005,'metal',q=1)
                     .move((i%2-.5)*.0009,-.049+i*.003,.0036)
                     for i in range(32)],f,lo=False)
    g.add(lambda q: rbox(.009,.011,.007,.002,'metal',q=q).move(0,.044,.005),f)
    g.add(lambda q: rbox(.006,.026,.004,.0012,q=q).move(.001,.031,.011,.10),f)
    # Centre zip pull and narrow piping along the back yoke.
    zip=V(0,1.442)
    g.add(lambda q: rbox(.012,.014,.008,.002,'metal',q=q).move(d=.002),zip)
    g.add(lambda q: rbox(.008,.031,.006,.0018,q=q).move(0,-.015,.009,-.092),zip)
    g.add(lambda q: piping(.006,.016,.002,.012,.0008,'metal').move(0,-.013),zip,lo=False)

def vest(kind):
    L=LAY[kind]; g=Group('vest','carrier',1.0); pt=L['plate']; ph=pt-L['bot']-.004; pc=pt-ph/2
    wp=lambda Y: 1-.40*np.clip((Y-(ph/2-.128))/.118,0,1)**1.15
    front=lambda q: slab(.298,ph,.021,rc=.020,re=.009,pil=.003,rough=.0010,q=q,wp=wp,step=None if q else .034,ne=None if q else 3); F0=V(0,pc)
    g.add(front,F0); g.add(lambda q:[piping(.291,ph-.007,.018,.0168,.0024,'webbing',wp=wp)]+shell(front,[y-pc for y in L['pals']]),F0,lo=False); mark('plate',F0,.298*.60,0,.018,v=ph/2-.004)
    bh=.350; bc=1.450-bh/2; back=lambda q: slab(.298,bh,.018,rc=.020,re=.008,pil=.003,rough=.0010,q=q,wp=lambda Y:1-.34*np.clip((Y-(bh/2-.12))/.11,0,1),step=None if q else .040,ne=None if q else 3); g.add(back,V(0,bc,True)); g.add(lambda q:[piping(.291,bh-.007,.018,.0145,.0022,'webbing',wp=lambda Y:1-.34*np.clip((Y-(bh/2-.12))/.11,0,1))],V(0,bc,True),lo=False)
    fr=.0228; w,h,y=L['velcro']; f=lambda p,F=V(0,y): F(p+[0,0,fr])
    if kind=='flint': g.add(lambda q: slab(w,h,.0016,rc=.004,re=.0010,mat='velcro',tint=1,q=1),f,lo=False)
    else: g.add(lambda q: [slab(w,h/3-.0025,.0020,rc=.002,re=.0009,mat='velcro',q=1).move(0,k*h/3) for k in(-1,0,1)],f,lo=False); mark('velcro',f,w,h,.002)
    # On the light kits the jacket shows between three independent bands.
    # Each strip has a turned edge extending just inside the draped shirt.
    sides=Group('cummerbund','harness')
    for s in (-1,1):
        centre=s*VEST.per(1.161)/4
        f=VEST.wrap(centre,1.161,hoop=True)
        if kind in ('flux','vale'):
            for rise in (-.051,0,.051):
                def strip(q):
                    def stitching(x,y):
                        t=np.abs((x/.038+.5)%1-.5)
                        return -.0011*np.exp(-(t/.035)**2)+.0006*np.sin(t*np.pi)**2
                    return slab(.389,.026,.008,rc=.003,re=.0018,mat='webbing',q=q,
                                hf=stitching,step=.002 if q else .014).move(v=rise,d=-.0038)
                sides.add(strip,f)
        else:
            cum=lambda q: slab(.346,.140,.016,rc=.015,re=.005,pil=.001,rough=.00035,
                               q=q,step=None if q else .016,ne=None if q else 2).move(d=-.005)
            sides.add(cum,f)
            sides.add(lambda q: shell(cum,(-.045,0,.045)),f,lo=False)
    yoke=Group('harness','harness')
    for s in(-1,1):
        S=Strap(s,.108,.026); Ls=S.L
        yoke.add(lambda q: slab(.040,Ls*.99,.007,rc=.004,re=.002,q=q,mat='webbing',step=None if q else .024,ne=None if q else 1),S.wrap(Ls/2))
        pad=lambda q: slab(.065,Ls*.448,.0135,rc=.012,re=.006,pil=.003,rough=.0012,q=q,step=None if q else .024,ne=None if q else 3); f=lambda p,F=S.wrap(Ls*.546): F(p+[0,0,.003]); yoke.add(pad,f)
        yoke.add(lambda q: [piping(.062,Ls*.435,.012,.0110,.0018,'webbing')]+shell(pad,(-.066,-.022,.022,.066),half=.011,tack=.022),f,lo=False)
        # A folded strap tail passes over the centre bar of the hardware.
        # Leave the return below it exposed along each side of the buckle.
        def adjuster(q):
            parts=[slab(.051,.034,.0055,.004,.002,mat='polymer',q=q,ne=3 if q else 1),
                   slab(.041,.025,.0045,.002,.0016,mat='webbing',q=q,
                        ne=3 if q else 1).move(d=.005)]
            if q:
                for edge in (-1,1):
                    parts.append(slab(.048,.004,.004,.002,.0015,
                                      mat='polymer',q=q).move(0,.014*edge,.0052))
            return parts
        yoke.add(adjuster,lambda p,F=S.wrap(Ls*.264): F(p+[0,0,.006]))
        yoke.add(at(ladder(.046),d=.0052),S.wrap(Ls*.192))
        # Continue the load path over the top of the rear plate. The tab
        # folds back into the bag and traps the strap in a ladder buckle.
        def retainer(p):
            x,t,z=p.T
            a=ss(-t,.003,.071)
            # Both pattern axes turn over on the rear face. Keep the two
            # cross-sections parallel so the tab cannot twist inside out.
            start=S.wrap(Ls*.846)(np.c_[-x,-t,z+.006])
            end=V(-s*.104,1.406,True)(np.c_[x,t+.037,z+.018])
            return start+(end-start)*a[:,None]
        yoke.add(lambda q: slab(.043,.097,.005,.006,.0016,mat='webbing',q=q,
                                 step=.003 if q else .009).move(v=-.023),retainer)
        yoke.add(at(ladder(.050),d=.005),retainer)
        yoke.add(lambda q: slab(.042,.025,.004,.003,.0012,mat='webbing',q=q,
                                 step=None if q else .008).move(0,-.021,.005),retainer)
        yoke.add(lambda q: piping(.035,.019,.004,.009,.0008,'webbing')
                 .move(0,-.021),retainer,lo=False)
        LM['strapR' if s<0 else 'strapL']=S.wrap(Ls*.30)(np.array([[-.033,0,.02],[.033,0,.02]]))
    radio_lead(g,.096,1.408 if kind=='vale' else 1.396,.026,L)
    front_row(kind,g,L)
    chest=lambda u,y,d=.0228: (lambda p,F=V(u,y): F(p+[0,0,d]))
    if kind!='flint':
        bx={'rook':(-.108,1.312),'flux':(-.112,1.334),'vale':(-.118,1.350)}[kind]; g.add(lambda q: slab(.024,.085,.002,rc=.002,re=.001,mat='webbing',q=1),chest(bx[0],bx[1]+.01),lo=False); g.add(buckle(.028,.036,.009),chest(*bx))
    if kind=='vale':
        g.add(lambda q: tube([(0,.030,.006),(.013,.020,.008),(.015,-.010,.008),(.004,-.026,.008),(-.010,-.020,.008),(-.013,.012,.008),(0,.030,.006)],.0030,'steel',q=q,sides=10 if q else 5,n=None if q else 10),chest(-.020,1.352)); g.add(lambda q: rbox(.030,.014,.012,.004,q=q).euler(0,0,-.5).move(.004,.036,.007),chest(-.020,1.352))
    if kind=='flint':
        carrier = VEST.mount(-.017,1.364)
        g.add(lambda q: slab(.144,.055,.013,mat='webbing',q=q).move(d=.011),carrier,anchor=1.364)
        g.add(at(shellrow(5,.0282),d=.024),carrier,anchor=1.364)
        mark('shells',carrier,.137,.070,.036)
        g.add(lambda q: [slab(.026,.022,.003,rc=.002,re=.001,mat='velcro',tint=1,q=1).move(0,.012),slab(.020,.016,.003,rc=.002,re=.001,mat='webbing',q=1).move(-.004,-.012)],chest(-.108,1.360),lo=False)
    # ---- back, measured on the rear view
    # The bag is stitched to a stiff backing board. Only the return at
    # its inner face follows the carrier. Extruding a deep bag along the
    # different normals of each jacket fold pinched the webbing together.
    back_surface=V(0.,0.,True)
    def B(u,y,d=.0175):
        def mount(p):
            x,h,depth=(p+[u,y,d]).T
            # The loaded pouches reach down to the lower webbing. Enlarge
            # the bag and all its hardware around the same suspension point.
            if kind in ('flint','rook'):
                x=x*(1.17 if kind=='flint' else 1.14)
                h=1.44+(h-1.44)*1.10
                depth=.0175+(depth-.0175)*1.13
            outward=np.c_[-x,h,-.115-.141*(h-1.11)+.53*x*x-depth]
            inner=back_surface(np.c_[x,h,depth-.006])
            return inner+ss(depth,.014,.042)[:,None]*(outward-inner)
        return mount
    pk=Group('pack','carrier',.98)
    if kind=='rook':
        up=pouch(.128,.110,.042,rows=0,seed=21,re=.017,pil=.007,taper=0); f=B(.040,1.392); pk.add(up,f); pk.add(lambda q:[slab(.100,.052,.0022,rc=.003,re=.001,mat='velcro',q=1,hf=lambda X,Y:.0050*(1-(X/.064)**2)*(1-(Y/.055)**2)).move(0,0,.0440),piping(.114,.096,.018,.0405,.0017)],f,lo=False); mark('pack0',f,.128,.110,.036)
        f=B(.040,1.228); pk.add(pouch(.132,.190,.054,rows=4,seed=22,re=.017,pil=.007,rowgap=.040,taper=0),f); pk.add(lambda q:[piping(.118,.176,.018,.0525,.0018),tube([(-.0610,-.08,.032),(-.0645,.06,.032),(-.045,.0935,.032),(.045,.0935,.032),(.0645,.06,.032),(.0610,-.08,.032)],.0026,'polymer',q=1)],f,lo=False); mark('pack1',f,.132,.190,.045)
        f=B(-.066,1.190); pk.add(pouch(.058,.115,.036,rows=1,seed=23),f); pk.add(tilted(radio(.22),v=.055,d=.018),f,anchor=1.214); mark('pack2',f,.058,.115,.032)
    elif kind in('flux','vale'):
        body=lambda q: slab(.206,.330,.072,rc=.044,re=.024,pil=.010,rough=.00075,seed=31,q=q,wp=lambda Y: 1-.06*ss(Y,.08,.17),step=None if q else .030,ne=None if q else 4); f=B(.004,1.285); pk.add(body,f); D=.0790
        def patch(q):
            # Use the same padded surface and grain as the underlying pack.
            panel=body(1)
            x,y,z=panel.v.T
            edge=np.minimum(.064-np.abs(x),.036-np.abs(y-.082))
            panel.t=panel.t[((edge>=0)&(z>.06))[panel.t].all(1)]
            panel.mat='velcro'
            panel.st=edge-.002
            return panel.move(0,0,.0022)
        pk.add(patch,f,lo=False)
        pk.add(lambda q: shell(body,[.009-.034*i for i in range(5)],half=.0115)+[piping(.176,.300,.034,.0690,.0021,wp=lambda Y: 1-.06*ss(Y,.08,.17)),tube([(-.1000,-.12,.040),(-.1000,.09,.040),(-.074,.1660,.040),(.074,.1660,.040),(.1000,.09,.040),(.1000,-.12,.040)],.0030,'polymer',q=1)],f,lo=False); mark('pack0',f,.206,.330,.060); pk.add(loop(.080,.032,.004,.0052),B(.004,1.449,.030))
    else:
        f=B(-.014,1.290)
        body=lambda q: slab(.165,.300,.060,rc=.028,re=.020,pil=.008,rough=.0009,seed=41,q=q,
                            step=None if q else .030,ne=None if q else 4)
        pk.add(body,f)
        flap=B(-.014,1.384,.0175+.059)
        pk.add(lambda q: slab(.170,.112,.010,rc=.020,re=.006,pil=.004,rough=.0008,seed=42,
                              q=q,step=None if q else .030),flap)
        pk.add(lambda q: piping(.154,.096,.014,.0108,.0012,'cordura'),flap,lo=False)
        mark('pack0',f,.165,.300,.052)
        pk.add(lambda q: shell(body,[-.024-.033*i for i in range(4)],half=.0118),f,lo=False)
        # Keep the cinch above all four rows. Follow the bag's crown so
        # the lower end stays in contact as the bag curves away.
        def cinch(q):
            strap=slab(.026,.154,.004,rc=.003,re=.0015,mat='webbing',q=q,step=.003 if q else .020)
            strap=strap.move(0,-.045,.067)
            strap.v[:,2]+=.008*(1-(strap.v[:,1]/.15)**2)-.005
            return [strap,slab(.026,.048,.004,rc=.002,re=.0015,mat='webbing',q=q).move(0,.061,.071),
                    slab(.046,.036,.004,rc=.004,re=.0018,mat='velcro',q=q).move(0,.090,.072)]
        pk.add(cinch,f)
        pk.add(buckle(.030,.040,.009),B(-.014,1.322,.0175+.071))
        pk.add(loop(.075,.030,.004,.005),B(-.014,1.440,.030))
        pk.add(lambda q: [lathe([(0,-.12),(.012,-.12),(.012,-.05),(.0100,-.045),(.0100,.05),(.0135,.055),(.0135,.09),(.012,.093),(0,.093)],q=q,sides=None if q else 8).move(0,0,.016)]+([slab(.030,.018,.0318,rc=.014,re=.0135,mat='webbing',q=1).move(0,k) for k in(-.075,.02)] if q else []),B(-.118,1.27))
    g.add(loop(.080,.028,.004,.0040),B(0,1.446,.010))
# --- stand collar --------------------------------------------------------------
NECK=dict(c=-.031,a=(.100,.0885),b=(.094,.079),r=(.0875,.0765))
def deep(th,i):
    """half depth of the collar: closer behind the neck than in front"""
    f=ss(np.cos(th),-.35,.35); return NECK['r'][i]*(1-f)+NECK['b'][i]*f
def neckr(x,m=0.):
    """radius of points around the neck, 1 on the seam of the collar"""
    th=np.arctan2(x[:,0]/NECK['a'][0],(x[:,2]-NECK['c'])/NECK['b'][0]); return np.sqrt((x[:,0]/(NECK['a'][0]-m))**2+((x[:,2]-NECK['c'])/(deep(th,0)-m))**2),th
#                       # centre line, half width and half depth at the base and at the rim
RIM=dict(rook=([0,.020,.050,.089],[1.492,1.531,1.562,1.573]),flux=([0,.012,.045,.089],[1.502,1.536,1.556,1.568]),vale=([0,.018,.050,.089],[1.497,1.534,1.562,1.575]),flint=([0,.030,.062,.089],[1.480,1.520,1.560,1.575]))
RIM['gray']=RIM['flux']
def seat(th):
    """height of the shirt where the collar is sewn on"""
    if 'H' not in NECK:
        t_=np.linspace(-np.pi,np.pi,181); P=np.c_[1.10*NECK['a'][0]*np.sin(t_),np.full(181,1.72),NECK['c']+1.10*deep(t_,0)*np.cos(t_)]; loc,ri,_=CLOTH['shirt'].ray.intersects_location(P,np.tile([0,-1.,0],(181,1)),multiple_hits=True); H_=np.full(181,np.nan)
        for i,q in zip(ri,loc[:,1]): H_[i]=np.nanmax([H_[i],q])
        H_=(np.where(np.isnan(H_),1.47,H_)+.007+.012*ss(-np.cos(t_),.2,.9)).clip(1.42,1.542); NECK['H']=gaussian_filter1d(np.r_[H_[:-1],H_[:-1],H_[:-1]],3)[180:361]; P=np.c_[1.15*NECK['a'][0]*np.sin(t_),np.full(181,1.72),NECK['c']+1.15*deep(t_,0)*np.cos(t_)]; loc,ri,_=CLOTH['shirt'].ray.intersects_location(P,np.tile([0,-1.,0],(181,1)),multiple_hits=True); q2=np.full(181,np.nan)
        for i,q in zip(ri,loc[:,1]): q2[i]=np.nanmax([q2[i],q])
        q2=np.where(np.isnan(q2),NECK['H']-.02,q2); NECK['H2']=np.minimum(gaussian_filter1d(np.r_[q2[:-1],q2[:-1],q2[:-1]],2)[180:361]+.0048,NECK['H']+.003); print('  collar seat',NECK['H'][::30].round(3))
    return np.interp((th+np.pi)%(2*np.pi)-np.pi,np.linspace(-np.pi,np.pi,181),NECK['H'])
def collar(kind):
    g=Group('collar','collar',1.); zc=NECK['c']; (a0,a1),(b0,b1)=NECK['a'],NECK['b']; D0=lambda th:deep(th,0); D1=lambda th:deep(th,1); xr,yr=RIM[kind]; fold=kind=='flint'
    def rim(th): x=a1*np.abs(np.sin(th)); f=np.cos(th); return np.where(f>0,np.interp(x,xr,yr),yr[-1]+.012*ss(-f,0,.8))
    base=lambda th: np.minimum(seat(th)-.007,rim(th)-.012)
    def band(q,o_=0.,leaf=False):
        n=260 if q else 52; u=np.linspace(-1,1,n+1); th=np.pi*(np.sign(u)*(1-(1-np.abs(u))**1.0)); th=np.pi*np.sign(u)*(.55*np.abs(u)+.45*np.abs(u)**2)      # closer spaced at the throat
        top=rim(th); lo=base(th)
        if leaf: pr=[(1.,.002),(1.,.0062)]+[(1-t,.0070+.0035*t**1.5) for t in np.linspace(.12,1,14 if q else 3)]+[(.0,.0050)]
        else: pr=[(-1.,0.),(-.5,0.)]+[(t,0.) for t in np.linspace(.12,.985,22 if q else 5)]+[(1.,-.0016),(.985,-.0032)]+[(t,-.0036) for t in np.linspace(.8,.15,6 if q else 2)]
        V_=[];U=[];S_=[]
        for t,o in pr:
            y0=lo if not leaf else top-(.030+.010*ss(np.cos(th),.1,.7)*ss(np.abs(th),.04,.3)); y=y0+(top-y0)*max(t,0); k=np.clip((y-lo)/np.maximum(top-lo,.02),0,1); bow=.0022*np.sin(np.pi*k)*(1-ss(np.abs(np.abs(th)-np.pi/2),1.2,1.5)); gather=(.0011*noise(np.c_[th*.09,k*.03,0*th],150,1)*np.sin(np.pi*k)) if q else 0*th
            a=a0+(a1-a0)*k**.8+bow+o+o_+gather; b=D0(th)+(D1(th)-D0(th))*k**.8+bow+o+o_+gather; V_.append(np.c_[a*np.sin(th),y,zc+b*np.cos(th)]); U.append(np.c_[th*.09,y+o*2]); S_.append(np.where(o<-.001,9.,np.minimum(top-y,9)-.0045))
        if not leaf:      # the seam: the stand runs out onto the shirt
            h2=np.interp((th+np.pi)%(2*np.pi)-np.pi,np.linspace(-np.pi,np.pi,181),NECK['H2']); d0=deep(th,0); s0=np.c_[1.15*a0*np.sin(th),h2,zc+1.15*d0*np.cos(th)]; e_=np.minimum(lo+.007,top-.003); s1=np.c_[1.045*a0*np.sin(th),np.maximum(h2+.45*(e_-h2),h2),zc+1.045*d0*np.cos(th)]; out_=np.c_[np.sin(th),0*th,np.cos(th)]*(.0058*ss(-np.cos(th),.1,.8))[:,None]; V_[0]=s0+out_; V_[1]=s1+out_*.7
        V_,U,S_=[np.stack(z,1) for z in(V_,U,S_)]; U[...,1]=U[:,:1,1]+(np.c_[np.zeros(len(V_)),np.cumsum(np.linalg.norm(np.diff(V_,axis=1),axis=2),1)] if not leaf else -np.c_[np.zeros(len(V_)),np.cumsum(np.linalg.norm(np.diff(V_,axis=1),axis=2),1)]); m=M(V_.reshape(-1,3),grid(n+1,len(pr)),U.reshape(-1,2),'cloth'); m.st=S_.ravel(); f=np.cross(m.v[m.t[:,1]]-m.v[m.t[:,0]],m.v[m.t[:,2]]-m.v[m.t[:,0]]); k_=len(pr)//4 if not leaf else len(pr)//2; probe=np.arange(len(m.t)).reshape(n,-1)[:,k_*2]; c_=m.v[m.t[probe]].mean(1)-[0,1.52,zc]; c_[:,1]=0
        if (f[probe]*c_).sum()<0: m.t=m.t[:,::-1]
        return m
    g.add(lambda q:[band(q)]+([band(q,leaf=True)] if fold else []),lambda p:p)
    e=np.pi/2; LM['collar']=np.array([[-a1,rim(np.array([e]))[0],zc],[a1,rim(np.array([e]))[0],zc],[0,yr[0],zc+b1*.6+b0*.4]])
BELT_AT=lambda u,y,d: (lambda p: BELT.wrap(u,y)(p+[0,0,d]))
# --- belt and drop gear --------------------------------------------------------
def dump_bag(q):
    """Open canvas bag with one continuous wall, hem, lining and floor."""
    n=81 if q else 25
    a=np.linspace(0,2*np.pi,n)
    rounded=lambda x:np.sign(x)*np.abs(x)**.72
    x,z=rounded(np.cos(a)),rounded(np.sin(a))
    rows=[]
    def ring(h,r):
        waist=.96+.11*ss(h,.040,.104)
        folds=(np.sin(7*a-27*h)+np.cos(11*a+22*h)*.50+.32*np.sin(4*a+64*h))
        seam=np.exp(-(x/.052)**2)
        sag=(.004*np.cos(2*a+.19)+.0018*np.sin(5*a))
        gathered=(.0042*folds-.0035*seam)*ss(h,.088,.035)
        width=(.070*waist+gathered)*r
        depth=(.046*waist+gathered)*r
        y=h+r*sag*ss(h,.048,.095)
        # A slight outward swing below the mounting loops clears the glutes.
        d=.052+.018*ss(h,.068,-.085)
        rows.append(np.c_[x*width,y,d+z*depth])
    ring(-.104,.10)
    ring(-.103,.65)
    ring(-.096,.91)
    for h in np.linspace(-.082,.079,33 if q else 8):
        ring(h,1.)
    ring(.082,1.05)
    ring(.097,1.06)
    ring(.101,1.02)
    ring(.101,.96)
    ring(.097,.92)
    ring(.082,.91)
    ring(.079,.93)
    ring(.060,.92)
    ring(.003,.88)
    ring(-.077,.82)
    ring(-.091,.63)
    ring(-.092,.10)
    u=np.r_[0,np.cumsum(np.linalg.norm(np.diff(rows[-12],axis=0),axis=1))]
    v=np.cumsum([0]+[np.linalg.norm(r-s,axis=1).mean() for r,s in zip(rows,rows[1:])])
    p=np.concatenate(rows)
    wall=M(p,grid(len(rows),n),np.c_[np.tile(u,len(rows)),np.repeat(v,n)],'cordura')
    wall.st=np.minimum(np.abs(p[:,0])-.0017,
                       np.abs(p[:,1]-np.tile(rows[-10][:,1],len(rows))+.011)-.003)
    return [wall,rbox(.092,.009,.057,.003,mat='cordura',q=q).move(0,-.099,.070)]

def belt(kind):
    L=LAY[kind]
    by=L['belt']
    g=Group('belt','hips',1.0)
    per=BELT.per(np.array([by]))[0]
    W=lambda u,y=by,d=0:rigid_mount(BELT,u,y,d)
    sewn=lambda u,y:pocket_mount(BELT,u,y,.0095)
    tint=1 if kind=='vale' else 0
    for s in(-1,1):
        band=lambda q: slab(per/2+.016,.062,.0085,rc=.005,re=.0035,pil=0,rough=.0008,q=q,step=None if q else .030,ne=None if q else 2); hb=BELT.wrap(s*per/4,by,hoop=True); g.add(band,hb); g.add(lambda q: shell(band,(-.015,.015),half=.0118,tack=.038),hb,lo=False)
    g.add(lambda q: slab(.30,.043,.0045,rc=.003,re=.0016,mat='webbing',tint=tint,q=q,step=None if q else .030,ne=None if q else 1),BELT_AT(0,by,.009)); bw,bh,bx=L['buckle']; g.add(buckle(bw,bh,.0130),W(bx,d=.0125)); mark('buckle',W(bx,d=.0125),bw,bh,.013)
    for u in((-.108,-.075,.095) if kind=='rook' else (-.085,.092)): g.add(lambda q: slab(.017,.064,.005,rc=.003,re=.002,mat='webbing',q=q,ne=None if q else 1),W(u,d=.0125))
    sl,sr=per/4-.010,-(per/4-.004)
    if kind=='rook': g.add(pouch(.054,.130,.036,rows=1,flap=.052,seed=51),sewn(sl-.030,1.002)); mark('beltL',sewn(sl-.030,1.002),.054,.13,.03); B=[(-.193,.080,.112,.040,.066),(.122,.066,.094,.036,.052)]
    elif kind=='gray':
        B=[(-.202,.065,.105,.032,.055),(.190,.053,.098,.032,.052)]
    elif kind=='flux':
        for i,o in enumerate((-.068,-.026)): g.add(pouch(.040,.092,.032,rows=1,seed=52+i),sewn(sl+o-.030,.989)); g.add(tilted(mag(.029,.115,.020,False),v=.040,d=.017),W(sl+o-.030,.989,.012))
        mark('beltL',sewn(sl-.077,.989),.084,.092,.03); B=[(-.222,.05,.105,.03,.05),(-.112,.098,.074,.040,.042),(.105,.062,.080,.034,.046)]
    elif kind=='vale':
        g.add(pouch(.060,.120,.038,rows=1,flap=.055,seed=53),sewn(sl-.064,1.017)); mark('beltL',sewn(sl-.064,1.017),.060,.12,.03); g.add(pouch(.052,.130,.038,rows=1,flap=.060,seed=54),sewn(sr+.036,1.010)); mark('beltR',sewn(sr+.036,1.010),.052,.13,.03); B=[(-.245,.07,.098,.038,.055),(.108,.056,.092,.034,.05)]
    else:
        f=W(sl-.122,.978,.0115); g.add(tilted(shellrow(4,.0262),rz=np.pi/2,u=0,v=0,d=.002),f); g.add(lambda q: slab(.062,.112,.004,rc=.005,re=.0016,mat='webbing',q=q,ne=None if q else 1),W(sl-.122,.978,.0085)); mark('beltshells',f,.062,.105,.02); g.add(pouch(.054,.120,.036,rows=1,flap=.055,seed=55),sewn(sl-.050,.992)); B=[(.064,.066,.088,.038,.055)]
    for i,(u,w,h,D,fl) in enumerate(B):
        mount=pocket_mount(BELT,u,by-.004,.0095,True)
        g.add(pouch(w,h,D,rows=0,flap=fl,seed=60+i,pil=.006),mount)
        mark(f'rear{i}',mount,w,h,D*.8)
    if kind=='flint':
        # The mouth sits clear of the seat. Two folded loops pass behind
        # the waist belt and wrap over the bound edge of the bag.
        mount=BELT.mount(-.139,by-.073,True)
        g.add(dump_bag,mount)
        for side in (-1,1):
            g.add(lambda q: slab(.030,.064,.017,rc=.004,re=.003,mat='webbing',q=q)
                  .move(.036*side,.070,-.003),mount)
        mark('dump',mount,.146,.204,.085)
    if kind=='vale': return
    holster(kind,by,per)

HOLSTER={}
def holster(kind,by,per):
    """Rigid shell and pistol. Only the webbing between thigh and belt flexes."""
    drop=kind in ('rook','gray')
    y=.808 if drop else by-.043
    lim=LEG_FORMS[-1]
    # The plate straddles the cargo patch. Measure its inner face on the
    # actual thigh and roll the upper edge towards the waist.
    sample=lim.at(np.array([1.62]*3),lim.drop(np.array([.754,.786,.82])))
    offset=max(-sample[:,0])+.036 if drop else -(BELT.at(np.array([-per/4]),np.array([by]))[0,0])+.042
    origin=np.array([-offset,y,.002])
    along=np.array([0.,0.,1.])
    up=np.array([.077 if drop else .085,1.,-.033 if drop else -.056])
    normal=np.cross(along,up)
    mount=frame(origin,np.cross(up,normal),up,normal)
    rule='thighR' if drop else 'beltR'
    HOLSTER.update(mount=mount,bone=rule,bottom=y+.049,top=by-.022)
    g=Group('holster',rule,1.26)
    # A continuous loop of cordura or moulded polymer. Keep an actual
    # rolled edge and dark inner return so the empty sheath also reads.
    def cup(q):
        mat='polymer' if drop else 'cordura'
        n=41 if q else 21
        a=np.linspace(0,2*np.pi,n)
        profile=lambda z:np.sign(z)*np.abs(z)**.48
        cx=profile(np.cos(a))
        cz=profile(np.sin(a))
        bot=-.125 if drop else -.117
        lip=.033+.034*ss(cx,.05,.79)+.004*ss(-cx,.77,1)
        low=.0012*np.sin(a*7)
        rows=[]
        for t,k in [(bot, .92),(bot+.005,1.),(-.077,1.),(-.042,1.),(-.009,1.),(.020,1.),(lip-.005,1.),(lip-.001,1.035),(lip+.001,1.),(lip+.001,.92),(lip-.004,.86),(-.048,.86),(bot+.008,.85)]:
            h=np.broadcast_to(t,cx.shape)
            narrow=ss(h,-.005,-.112)
            x=.051-.001*narrow+(cx*k-1)*(.055-.022*narrow)
            z=(.0245-.003*narrow)*cz*k
            if not drop: z+=low
            rows.append(np.c_[x,h,z])
        xz=rows[5][:,[0,2]]
        u=np.r_[0,np.cumsum(np.linalg.norm(np.diff(xz,axis=0),axis=1))]
        v=np.cumsum([0]+[np.linalg.norm(r-s,axis=1).mean() for r,s in zip(rows,rows[1:])])
        p=np.concatenate(rows)
        f=grid(len(rows),n)
        # Negative cross of the profile tangent with up points outwards.
        m=M(p,f,np.c_[np.tile(u,len(rows)),np.repeat(v,n)],mat,1 if drop else 0)
        if not drop: m.st=(p[:,1]-np.tile(lip,len(rows))+.008)
        return [m,rbox(.061,.007,.039,.003,mat=mat,tint=1 if drop else 0,q=q).move(.017,bot+.003,0)]
    g.add(cup,mount)
    def moulding(q):
        v=[]
        if drop:
            v.extend([
                slab(.050,.148,.010,rc=.014,re=.004,mat='polymer',tint=1,q=q,
                     wp=lambda y:1-.23*ss(y,-.028,-.074)).move(.016,-.038,.017),
                slab(.017,.121,.005,rc=.005,re=.002,mat='polymer',q=q).move(.012,-.038,.025),
                slab(.034,.033,.011,rc=.007,re=.003,mat='polymer',q=q).move(-.026,.007,.019),
                slab(.022,.012,.008,rc=.003,re=.002,mat='rubber',q=q).move(-.027,.007,.026)])
            if q:
                for x in (-.03,-.024):
                    v.append(slab(.002,.013,.002,rc=.001,re=.0007,mat='polymer',q=q).move(x,.007,.033))
                for x,h in ((.030,.022),(.028,-.098),(-.038,-.014)):
                    v.append(lathe([(0.,-.001),(.0038,-.001),(.0036,.001),(.0018,.0014),
                                    (.0011,.0005),(0.,.0004)],'metal',q=q).euler(np.pi/2).move(x,h,.026))
        else:
            v.extend([slab(.062,.029,.008,rc=.004,re=.002,mat='webbing',q=q).move(.005,.007,.020),
                      slab(.023,.055,.009,rc=.004,re=.002,mat='webbing',q=q).move(-.010,.012,.023),
                      slab(.019,.020,.004,rc=.004,re=.002,mat='velcro',q=q).move(-.010,.020,.031)])
            if q: v.append(tube([(.021,-.11,.021),(.026,-.058,.024),(.025,-.012,.025)],.0018,'webbing',q=q))
        return v
    g.add(moulding,mount)
    # The inner plate closes the shell against a broad backing and has
    # returns at both sides. A tangent-mounted pad alone leaves a gap.
    g.add(lambda q: rbox(.117 if drop else .075,.138 if drop else .098,.023,.009,
                         mat='polymer' if drop else 'webbing',tint=1 if drop else 0,q=q,
                         ne=None if q else 2).move(-.001,-.017 if drop else .01,-.030),mount)
    mark('holster',lambda p:origin+p,.045,.18,0,v=-.027)
    belt=BELT.wrap(-per/4+.013,by)
    keeper=Group('keeper','hips',1.)
    keeper.add(lambda q: slab(.046,.074,.012,rc=.005,re=.0025,mat='webbing',
                              tint=2,q=q).move(d=.006),belt)
    if not drop:
        # The belt mount pivots with the hip. A webbing loop connects
        # the plate to the belt through the full range of that pivot.
        bottom=mount(np.array([[0.,-.015,-.029]]))[0]
        top=belt(np.array([[0.,.004,.012]]))[0]
        dh=top-bottom
        u=np.cross(dh,[-1.,0.,0.])
        link=Group('beltLoop','beltLoop')
        link.add(lambda q: rbox(.056,np.linalg.norm(dh)+.014,.016,.004,mat='webbing',
                                n=None if q else (2,6,1),q=q),
                 frame((top+bottom)/2,u,dh,np.cross(u,dh)))
        HOLSTER.update(bottom=bottom[1],top=top[1])
        return
    keeper.add(at(ladder(.050),v=-.028,d=.017),belt)
    top=belt(np.array([[0.,-.019,.015]]))[0]
    bottom=mount(np.array([[0.,.031,-.032]]))[0]
    dh=top-bottom
    forward=np.cross(dh,[-1.,0.,0.])
    f=frame((top+bottom)/2,forward,dh,np.cross(forward,dh))
    link=Group('drop','hanger',1.22)
    link.add(lambda q: slab(.038,np.linalg.norm(dh)+.030,.008,rc=.004,re=.002,mat='webbing',
                            tint=2,q=q,step=None if q else .009).move(d=-.003),f)
    link.add(at(buckle(.045,.033,.010),v=.016,d=.004),f)
    strap=Group('thighBand','thighBand',1.08)
    # Follow the upper surface of the thigh pockets under the strap.
    form=copy(lim)
    stretch=ss(abs(lim.th-.10),.78,.53)+ss(abs(lim.th-1.50),.74,.51)
    form.R=lim.R+stretch[None,:]*.010
    # The drop holster holds the band high on the outseam. Cant it
    # down on the inseam so it passes under the seat in a deep lunge.
    mid=lim.drop(.709)
    cant=.033
    for q,dst in ((0,strap.lo),(1,strap.hi)):
        band=form.ring(mid,.034,.0055,q=q,tint=2,off=.0004,
                       samples=57,cant=cant,underlap=.008)
        x=band.v[:,0]
        band.v[:,0]=-.003-np.logaddexp(0.,(-.003-x)/.005)*.005
        dst.append(band)
    def angled(t):
        return form.wrap(t,mid-cant*np.sin(t))
    strap.add(at(buckle(.047,.039,.011),d=.004,v=.001,rot=.257),angled(.34))
    strap.add(lambda q: slab(.048,.031,.004,rc=.003,re=.0018,mat='webbing',
                              tint=2,q=q).move(0,.0005,.004,.21),angled(.77))

# A common set of sections drives both the pant leg and the pieces sewn
# onto it. Use distance along the leg for height and angle for the outseam.
LEG_FORMS={}
def leg_profile(s):
    a=J['LeftUpLeg']*[s,1,1]
    c=J['LeftFoot']*[s,1,1]
    lim=on_cloth(Limb(a,c,.0135,front=(s*.06,0,1)),'pants',gap=.0012)
    lim.R=gaussian_filter(lim.R,(.78,1.3),mode=('nearest','wrap'))
    lim.drop=lambda y:(a[1]-y)/abs(lim.w[1])
    return lim

def leg_bands(kind):
    # Each strap slopes away from the back of the joint. On a kneel
    # the buckle must travel with the thigh or calf, clear of the fold.
    if kind=='rook': return ((.576,.021),(.427,-.019))
    if kind=='gray': return ((.571,.012),(.435,-.012))
    return ((.436,-.014),)

def seat_panels(kind,p):
    """Press out folds beneath sewn edges, retaining the baggier parts
    between straps. All distances refer to the unposed garment."""
    for side,lim in LEG_FORMS.items():
        ids=np.nonzero((p[:,0]*side>.018)&(p[:,1]<.90)&(p[:,1]>(.206 if kind in ('rook','vale') else .093)))[0]
        d=p[ids]-lim.a
        v=d@lim.w
        y=lim.a[1]+lim.w[1]*v
        u,w=d@lim.e2,d@lim.e1
        angle=np.arctan2(u,w)
        th=-angle*side
        r=np.hypot(u,w).clip(.01)
        def panel(a,b,c,h):
            return ss(abs(th-a),b+.18,b)*ss(abs(y-c),h+.022,h)
        mask=np.maximum.reduce([panel(.10,.59,.699,.085),panel(1.50,.54,.735,.103),
                                panel(1.49,.55,.321,.061)])
        if kind in ('rook','flux','flint'):
            mask=np.maximum(mask,panel(0.,.86,.49,.092))
        for band,slope in leg_bands(kind):
            mask=np.maximum(mask,ss(abs(y-band-slope*lim.w[1]*np.cos(th)),.037,.017))
        if kind in ('flux','flint','gray'):
            mask=np.maximum(mask,ss(y,.214,.171))
        if side<0 and kind in ('rook','gray'):
            mask=np.maximum(mask,ss(abs(y-.709-.033*np.sin(th)),.048,.024))
        surf=lim.at(angle,v,-.002)
        p[ids]+=mask[:,None]*(surf-p[ids])
        if kind in ('rook','vale'):
            # The high boots draw the hem inward under a bloused fold.
            # Gather around the shin, keeping the side pocket's seam flat.
            h=p[ids,1]-.222
            free=1-panel(1.49,.55,.321,.061)
            turn=.006*np.sin(2*th+.38*side)+.003*np.cos(5*th-.85*side)
            above=h-turn
            fold=.0085*bump(above,.021,.015)-.0030*bump(above,.040,.011)
            fold+=.0052*bump(h+turn,.055,.013)
            tuck=-.0055*ss(h,.020,.000)
            d=np.cos(angle)[:,None]*lim.e1+np.sin(angle)[:,None]*lim.e2
            p[ids]+=d*((fold+tuck)*free)[:,None]
            p[ids,1]+=free*ss(h,.053,.0)*(turn-.0035)
    # Lift the gusset between the thighs. The webbing crosses below
    # the seam even with the lead knee raised.
    x,y,z=p.T
    mask=ss(abs(x),.086,.012)*ss(abs(z+.015),.124,.045)
    p[:,1]+=.037*mask*ss(y,.581,.721)*ss(y,.886,.756)
    # Tension lines radiate from the bottom of the fly. Two broad
    # gathered folds turn up at the pocket opening and die out before
    # reaching the belt or the vertical side seam.
    ax=np.abs(x)
    sg=np.sign(x)
    front=ss(z,.012,.075)*ss(ax,.009,.049)*ss(ax,.195,.134)
    front*=ss(y,.770,.800)*ss(y,.947,.899)
    if kind=='gray': front*=ss(y,.883,.855)
    a=y-.811-.30*ax+.006*np.sin(29*x+.63)
    b=y-.858-.36*ax+.008*np.sin(35*x+1.17)
    def crease(d,spread):
        return np.exp(-((d+.016)/spread)**2)-.92*np.exp(-(d/(spread*.74))**2)
    tension=.0055*crease(a,.019)+(.004+.0008*sg)*crease(b,.015)
    tension+=.0023*np.sin(61*y-21*ax+.43*sg)
    p[:,2]+=front*tension
    # Rolled edge of the fly and a raised lip above the slash pocket.
    fly=ss(z,.018,.056)*ss(y,.793,.848)*ss(y,.947,.917)
    p[:,2]+=fly*(.0040*ss(x,-.004,.003)*ss(x,.025,.014)
                 -.0023*np.exp(-((x+.003)/.004)**2))
    entry=y-.918+.71*(ax-.116)
    lip=ss(ax,.090,.120)*ss(y,.825,.858)*ss(y,.946,.923)*ss(z,.028,.062)
    p[:,2]+=lip*.0046*crease(-entry,.012)
    return p

def seat_flaps(kind,cloth):
    """Two low-profile rear pocket covers sewn to the curved seat."""
    g=Group('rearFlaps','seatFlap',1.18)
    width,height=(.102,.035) if kind=='gray' else (.112,.043)
    centre=.856 if kind=='gray' else .889
    # Trace the outside of the actual drape. Sample a grid once and use
    # the same projection for the game mesh, dense bake and folded edge.
    grid_x,grid_y=np.meshgrid(np.linspace(-.169,.169,171),
                               np.linspace(centre-.038,centre+.033,37))
    origin=np.c_[grid_x.ravel(),grid_y.ravel(),np.full(grid_x.size,-.3)]
    hit,idx,_=cloth.ray.intersects_location(origin,np.tile([0.,0.,1.],(len(origin),1)),
                                           multiple_hits=False)
    depth=np.full(grid_x.size,np.nan)
    depth[idx]=hit[:,2]
    missing=np.isnan(depth)
    if missing.any():
        from scipy.spatial import cKDTree
        take=cKDTree(origin[~missing]).query(origin[missing])[1]
        depth[missing]=depth[~missing][take]
    depth=gaussian_filter(depth.reshape(grid_x.shape),1.25,mode='nearest')
    def cover(p):
        u,v,d=p.T
        x=side*.100-u
        # Slight fall to the outer edge, clipped corners, pointed lower lip.
        fall=(.008 if kind in ('flint','vale') else .004)
        y=centre+v+.049*side*u-fall*(1-abs(u)*2/width)*ss(v,.013,-.009)
        z=map_coordinates(depth,[(y-centre+.038)*36/.071,(x+.169)*170/.338],
                          order=1,mode='nearest')
        return np.c_[x,y,z-d]
    def flap(q):
        corners=lambda y:1-.19*ss(y,-height/2+.011,-height/2)
        return slab(width,height,.008,rc=.004,re=.002,pil=.0009,mat='cloth',
                    q=q,step=.003 if q else .009,wp=corners,
                    hf=lambda x,y:.0005*np.cos(155*x+48*y)).move(d=-.0025)
    for side in (-1,1):
        g.add(flap,cover)
        g.add(lambda q:piping(width-.008,height-.008,.005,.0057,.00076,
                               'cloth',wp=lambda y:1-.18*ss(y,-height/2+.014,-height/2+.004)),
              cover,lo=False)


def leg_pockets(kind):
    for side,lim in LEG_FORMS.items():
        nm='L' if side>0 else 'R'
        g=Group('cargo'+nm,'pants',1.06)
        def pocket(angle,cy,width,h,flap,depth,pleat=False):
            top=cy+(h-flap)/2+.002
            def pattern(q):
                def corners(y):
                    return 1-.22*ss(y,-h/2+.014,-h/2)
                def fold(u,v):
                    ripple=.00085*np.cos(96*u+38*v)
                    if pleat:
                        ripple+=.0013*np.exp(-((abs(u)-.007)/.004)**2)-.0018*np.exp(-(u/.0027)**2)
                    return ripple
                def bag(q):
                    return slab(width,h,depth+.005,rc=.008,re=.0025,pil=.001,mat='cloth',
                                q=q,step=None if q else .018,wp=corners,hf=fold).move(d=-.005)
                def lid(q):
                    return slab(width+.004,flap,depth+.009,rc=.006,re=.0026,pil=.001,
                                mat='cloth',q=q,step=None if q else .016,
                                wp=lambda y:1-.17*ss(y,-flap/2+.011,-flap/2)).move(v=top-cy,d=-.003)
                out=[bag(q),lid(q)]
                if q:
                    out.extend([piping(width-.007,h-.007,.008,depth+.0003,.0009,'cloth',wp=corners),
                                piping(width-.005,flap-.007,.005,depth+.006,.0007,'cloth').move(v=top-cy)])
                    if pleat:
                        out.append(tube([(0,-h/2+.004,depth),(0,h/2-flap,depth)],.0011,'cloth',q=1))
                return out
            wrap=lim.wrap(-side*angle,lim.drop(cy))
            def sew(p):
                # Ease the long pleat and the lower corners into the
                # thigh. Keep the top edge of the opening nearly level.
                if not pleat: return wrap(p)
                u,v,h=p.T
                roll=.0018*np.sin(67*u+25*v)+.0014*np.sin(48*v-44*u)
                bow=ss(np.abs(u),width*.36,width*.5)
                h=h+(roll-.0016*bow)*ss(h,-.004,.004)
                return wrap(np.c_[u,v+side*u*.035-.0026*(1-bow),h])
            g.add(pattern,sew)
        pocket(.10,.702,.109,.147,.045,.006,True)
        pocket(1.50,.731,.092,.183,.053,.008)
        pocket(1.49,.320,.075,.113,.036,.005)
        if kind in ('flux','flint','gray'):
            cuff=lim.drop(.164 if kind=='gray' else .155)
            for q,dst in ((0,g.lo),(1,g.hi)):
                dst.append(lim.ring(cuff,.033,.004,q=q,mat='cloth',off=-.001,samples=35))
            foot=lim.wrap(-side*1.65,cuff)
            g.add(lambda q:slab(.061,.030,.005,rc=.004,re=.002,mat='cloth',
                                q=q,step=None if q else .010).move(d=.002),foot)
            g.add(lambda q: piping(.053,.022,.003,.0067,.00085,'cloth'),foot,lo=False)
        # Webbing stays in tension around the knee and closes over the
        # reinforced pants panel, even on the two suits with no hard cap.
        band=Group('retainer'+nm,'strap'+nm,.85)
        plain=kind in ('vale','gray')
        end=.83 if plain else 0
        for y,slope in leg_bands(kind):
            drop=lim.drop(y)
            for q,dst in ((0,band.lo),(1,band.hi)):
                strap=lim.ring(drop,.027,.005,q=q,tint=2,off=.0006,samples=49,
                               slope=slope,th0=end,arc=2*(np.pi-end),underlap=.007)
                dst.append(strap)
            # Fit the keeper and folded webbing along the same diagonal.
            angle=1.235
            loc=lim.wrap(-side*angle,drop+slope*np.cos(angle))
            rot=-side*np.arctan2(slope,.078)
            band.add(at(ladder(.034),rot=rot,d=.0052),loc)
            band.add(lambda q: slab(.042,.023,.005,rc=.003,re=.0017,mat='webbing',
                                     tint=2,q=q).move(-side*.033,-side*rot*.033,.0035,rot),loc)
            if plain:
                for edge in (-1,1):
                    a=edge*.94
                    foot=lim.wrap(a,drop+slope*np.cos(a))
                    band.add(lambda q: slab(.019,.032,.006,rc=.003,re=.0014,
                                             mat='cloth',q=q).move(d=.001),foot)
                    band.add(lambda q: piping(.013,.026,.002,.007,.0008,'cloth'),
                             foot,lo=False)
def knees(kind):
    if kind in ('vale','gray'): return
    for s in(1,-1):
        lim=LEG_FORMS[s]
        kv=lim.drop(.490)
        nm='L' if s>0 else 'R'
        g=Group('knee'+nm,'shin'+nm,1.)
        f=lim.wrap(0,kv)
        if kind=='rook':
            wp=lambda Y:1-.36*ss(-Y,-.030,.088)+.02*ss(Y,.03,.08); mark('knee'+nm,f,.118,.150,.02)
            g.add(lambda q: slab(.128,.176,.011,rc=.030,re=.007,pil=.003,mat='cordura',tint=1,q=q,wp=wp,step=None if q else .026,ne=None if q else 2),f)
            # Raised centre and pressed flutes on each side. The recesses
            # and rivets share the profile, including the taper at the shin.
            studs=[(-.040,.046),(.040,.046),(0,.058),(-.035,-.048),(.035,-.048)]
            def cap(X,Y):
                a=np.abs(X)
                r=.0060*np.exp(-(X/.026)**2-((Y+.034)/.030)**2)
                r+=.0045*np.exp(-(X/.030)**4-((Y-.012)/.030)**4)
                rib=a-(.026+.52*np.abs(Y-.002))
                r+=ss(a,.023,.032)*(.0021*np.exp(-((rib-.004)/.0035)**2)
                                    -.0025*np.exp(-(rib/.0026)**2))
                r-=.0020*ss(a,.046,.056)
                for ux,uy in studs:
                    radius=np.hypot((X-ux)*wp(Y),Y-uy)
                    r-=.0020*ss(radius,.010,.005)
                return r
            g.add(lambda q: slab(.118,.158,.021,rc=.034,re=.012,pil=.010,mat='rubber',q=q,wp=wp,hf=cap,step=None if q else .0165,ne=None if q else 3),lambda p,F=f:F(p+[0,0,.007]))
            def rivets(q):
                out=[]
                for x,y in studs:
                    d=.028+.010*(1-(x/.059)**2)*(1-(y/.079)**2)+cap(x,y)
                    rim=lathe([(.006,-.003),(.006,.001),(.005,.002),
                               (.004,.002),(.0035,.0008),(0,.0008)],'polymer',q=1)
                    pin=lathe([(.0035,0),(.0035,.002),(.0023,.0026),
                               (.0015,.0026),(.0013,.0012),(0,.0012)],'metal',q=1)
                    out.extend(part.euler(np.pi/2).move(x*wp(y),y,d) for part in (rim,pin))
                return out
            g.add(rivets,f,lo=False)
        else:
            wp=lambda Y:1-.34*ss(Y,-.045,.066); mark('knee'+nm,f,.106,.132,.014)
            g.add(lambda q: slab(.110,.134,.0125,rc=.022,re=.0075,pil=.006,mat='rubber',q=q,wp=wp,step=None if q else .020,ne=None if q else 3),f)
            g.add(lambda q: [slab(.080,.056,.0040,rc=.010,re=.0025,pil=.002,mat='rubber',q=1,wp=lambda Y:1-.10*ss(Y,-.02,.03)).move(0,-.026,.0150),slab(.046,.022,.0040,rc=.006,re=.0025,mat='rubber',q=1,wp=lambda Y:1-.2*ss(Y,-.01,.01)).move(0,.044,.0128)]+[slab(.072-.006*i,.0045,.0030,rc=.0022,re=.0020,mat='rubber',q=1).move(0,.010+.0085*i,.0165) for i in range(3)],f,lo=False)
def sleeve_pocket(side,kind):
    # Use the long axis of the upper arm. Filter out the small creases
    # beneath the pocket so the opening and the loop panel stay straight.
    a,b = [J['Left'+k]*[side,1,1] for k in ('Arm','ForeArm')]
    lim = Limb(a,b,.010,front=(side,.35,.16),rmax=.124)
    on_cloth(lim,'shirt')
    lim.R = gaussian_filter(lim.R,(2.3,3.8),mode=('nearest','wrap'))+.001
    name = 'L' if side > 0 else 'R'
    g = Group('sleeve'+name,'sleeve'+name,1.18)
    # The utility pocket is cut on the bias. Its bottom runs back
    # towards the elbow. The zip pocket on the windbreaker hangs straight.
    windbreaker = kind=='gray'
    angle = -side*(.033 if windbreaker else .286)
    c, s = np.cos(angle), np.sin(angle)
    wrap = lim.wrap(side*(.145 if windbreaker else .267),.116 if windbreaker else .105)
    def surface(p):
        x,y,h=p.T
        if not windbreaker:
            # Sew the top of the flap down into the curved sleeve head.
            # Fold the lower corners in but leave a little fullness between
            # the seams. Apply the same easing to the stitching and patch.
            h=.80*h-.0077*ss(y,.055,.081)-.0011*ss(abs(x),.049,.063)
            h-=.0014*ss(-y,.068,.078)
            y=y-.0025*ss(abs(x),.036,.063)
        return wrap(np.c_[c*x-s*y,s*x+c*y,h])
    if windbreaker:
        # The flat loop panel and zipped sleeve pocket have no upper flap.
        g.add(lambda q: slab(.089,.122,.007,.004,.0018,mat='velcro',q=q,
                             step=None if q else .015).move(d=-.003),surface)
        g.add(lambda q: [tube([(-.041,sign*.057,.004),(.041,-sign*.057,.004)],
                              .0006,'webbing',n=24,sides=5,q=q) for sign in (-1,1)],
              surface,lo=False)
        z=side*.061
        g.add(lambda q: slab(.014,.135,.007,.004,.002,mat='cloth',q=q,
                             step=None if q else .014).move(z,0,-.003),surface)
        g.add(lambda q: slab(.004,.123,.002,.001,.0006,mat='polymer',q=1)
              .move(z,0,.004),surface,lo=False)
        g.add(lambda q: rbox(.008,.028,.007,.002,q=q).move(z,.042,.009,.12),surface)
        return
    def pocket(q):
        return [
            slab(.126,.157,.012,rc=.012,re=.004,pil=.001,mat='cloth',q=q,step=None if q else .017).move(d=-.006),
            slab(.094,.094,.003,rc=.004,re=.0015,mat='velcro',q=q,step=None if q else .018).move(0,-.015,.006),
            slab(.126,.046,.010,rc=.009,re=.0028,mat='cloth',q=q,
                 wp=lambda y: 1-.17*ss(-y,.011,.023)).move(0,.057,.002)
        ]
    g.add(pocket,surface)
    g.add(lambda q: [
        piping(.118,.148,.010,.006,.001,'cloth'),
        piping(.087,.087,.004,.009,.0006,'webbing').move(0,-.015),
        piping(.115,.037,.006,.012,.0007,'cloth').move(0,.057)
    ],surface,lo=False)

def cuffs(kind):
    """Two overlapping skirts at the wrist. The shirt end stays on the
    forearm while the lower gauntlet turns with the hand around the grip."""
    for side,nm in ((1,'L'),(-1,'R')):
        a,b=[J['Left'+k]*[side,1,1] for k in ('ForeArm','Hand')]
        arm=Limb(a,b,.006,front=(side*.39,1.,.04),rmax=.073)
        arm.R[:]=np.interp(arm.v-arm.L,[-.052,-.038,-.012,0],
                           [.0485,.0468,.043,.0425])[:,None]
        # The sleeve fastens towards the inside of the wrist. All trim
        # uses the same tapered last, including the two hem stitches.
        band=Group('cuff'+nm,'cuff'+nm,1.4)
        along=arm.L-.024
        for q,dst in ((0,band.lo),(1,band.hi)):
            dst.append(arm.ring(along,.046,.0055,q=q,mat='cloth',samples=26))
        for offset in (-.018,.018):
            band.hi.append(arm.ring(along+offset,.002,.001,q=1,off=.0053,mat='cloth'))
        tab=arm.wrap(-side*.65,along)
        band.add(lambda q: slab(.089,.035,.005,.006,.0017,mat='cloth',q=q,
                                 step=.002 if q else .009).move(d=.005),tab)
        band.add(lambda q: piping(.081,.027,.004,.010,.00085,'cloth'),tab,lo=False)
        band.add(lambda q: slab(.042,.023,.002,.003,.001,mat='velcro',q=q,
                                 step=None if q else .009).move(-side*.012,0,.0095),tab)
        glove=Group('gauntlet'+nm,'hand'+nm,.90)
        wrist=frame(b,arm.e1,arm.w,-arm.e2)
        glove.add(lambda q: lathe(np.array([(0,-28),(34,-28),(38,-20),(41,-10),
                                              (41,8),(40,15),(39,25),(0,26)])*.001,
                                  'rubber',q=q,sides=36 if q else 19),wrist)
        for t in (-.009,-.002,.005):
            glove.add(lambda q: lathe([(.040,t-.002),(.042,t-.001),(.042,t+.001),
                                       (.040,t+.002)],'rubber',q=q),
                      wrist,lo=False)

def shoulders(kind):
    if kind!='rook':
        for side in (-1,1): sleeve_pocket(side,kind)
        return
    for s in(1,-1):
        a,b=J['LeftArm']*[s,1,1]+[0,-.030,0],J['LeftForeArm']*[s,1,1]
        nm='L' if s>0 else 'R'
        lim=Limb(a,b,.0128,front=(s*.90,.25,.202),ext=(.32,.1),rmax=.125)
        on_cloth(lim,'shirt')
        lim.R = gaussian_filter(lim.R,(2.3,3.8),mode=('nearest','wrap'))
        # The clavicle rolls away before the deltoid. Ease the upper
        # front corner back into the cloth instead of continuing the
        # round cross-section of the biceps all the way up to the neck.
        angle=s*lim.th[None,:]
        axial=lim.v[:,None]
        leading=ss(angle,-.08,.56)*ss(angle,1.30,.84)
        lim.R-=.0125*leading*ss(axial,.062,-.017)
        lim.R-=.0038*ss(abs(angle),.66,.35)*ss(axial,.001,-.045)
        g=Group('pad'+nm,'harness',1.)
        # Follow the forward roll of the shoulder. The inner edge and
        # lower binding remain outside the deep part of the armhole.
        f=lim.wrap(s*.058,.054)
        wp=lambda Y:1-.33*np.clip((Y-.003)/.105,0,1)**1.3-.045*ss(-Y,.05,.11)
        pad=lambda q: slab(.272,.203,.018,rc=.051,re=.007,pil=.0015,rough=.00045,
                           seed=81,q=q,wp=wp,step=None if q else .014,ne=None if q else 2).move(d=-.006)
        g.add(pad,f)
        g.add(lambda q: [piping(.264,.195,.047,.011,.0015,'webbing',wp=wp),
                         slab(.085,.061,.003,rc=.005,re=.001,mat='velcro',q=1).move(.004,.0315,.013),
                         slab(.082,.002,.001,rc=.0008,re=.00045,mat='webbing',q=1).move(.004,.0315,.016),
                         piping(.078,.054,.003,.016,.00085,'webbing').move(.004,.0315)],f,lo=False)
        # Strap rides on the armoured portion of the sleeve and returns
        # to the cloth at the back. Its inner skirt closes the lower edge.
        strap=copy(lim)
        strap.R=lim.R+.0125*(1-ss(abs(lim.th-s*.058),1.20,1.56))[None,:]
        for q,parts in ((0,g.lo),(1,g.hi)):
            band=strap.ring(.113,.042,.005,q=q,off=.001,tint=2,samples=41)
            parts.append(band)
        g.add(lambda q: slab(.152,.041,.004,rc=.004,re=.0016,mat='velcro',q=q,
                             step=None if q else .014,ne=None if q else 1),
              lambda p,F=strap.wrap(s*.058,.113): F(p+[0,0,.0045]))
        e=[f(np.array([[k*.072,.085,.012],[k*.100,.021,.012],[k*.114,-.085,.012]])) for k in(-1,1)]; LM['pad'+nm]=max(e,key=lambda q:q[:,2].sum())
class Dome:
    """helmet shell, addressed by arc length from its crown along two great circles"""
    def __init__(s):
        import trimesh; from head import load, comps; g,P=load('swat-remastered'); p=next(q for q in P if q['name']=='HeadGear.001'); c=comps(p); f=p['tri'][np.isin(c[p['tri'][:,0]],[7])]; s.o=np.array([-.006,1.765,-.012]); s.post=lambda q: J['Head']+(q-J0['Head'])*HEAD; s.tm=trimesh.Trimesh(p['pos'],f,process=False)
        th=np.linspace(-np.pi,np.pi,121); el=np.linspace(0,1.9,60); T_,E_=np.meshgrid(th,el,indexing='ij'); d=np.stack([np.sin(E_)*np.sin(T_),np.cos(E_),np.sin(E_)*np.cos(T_)],-1).reshape(-1,3); loc,ri,_=s.tm.ray.intersects_location(s.o+0*d,d,multiple_hits=True); R=np.zeros(len(d)); np.maximum.at(R,ri,np.linalg.norm(loc-s.o,axis=1)); R[R<.09]=.125; s.R=gaussian_filter(R.reshape(121,60),(1.5,1.2),mode=('wrap','nearest'))
    def wrap(s,az,el,up=1):
        """patch centred at an azimuth and angle from the crown; v points to the crown"""
        c=np.array([np.sin(el)*np.sin(az),np.cos(el),np.sin(el)*np.cos(az)]); t=np.array([0,1.,0]) if el>.2 else np.array([0,0,1.]); v=t-c*(t@c); v/=np.linalg.norm(v); u=np.cross(v,c)
        def f(p):
            a,b=p[:,0]/.125,p[:,1]/.125; d=c*np.cos(np.hypot(a,b))[:,None]+(np.sinc(np.hypot(a,b)/np.pi))[:,None]*(a[:,None]*u+b[:,None]*v); az_=np.arctan2(d[:,0],d[:,2]); e_=np.arccos(d[:,1].clip(-1,1)); r=map_coordinates(s.R,[(az_+np.pi)/(2*np.pi)*120,e_/1.9*59],order=1,mode='nearest'); return s.post(s.o+d*(r+p[:,2])[:,None])
        return f
_dome=[None]
def goggles(D,g):
    """Smoked lens and a separate gasket on the brim, with a folded strap."""
    def lens(p):
        x,y,d=p.T
        # The nose bridge rises through the bottom of both the lens and rim.
        # Keep the same curve along all three seams.
        lift=.034*ss(abs(x),.029,.005)*ss(y,.014,-.036)
        y=y+lift-.0055*(x/.110)**2+.002*np.cos(31*x)
        th=x/.148
        radius=.151+d-.22*y
        return D.post(np.c_[radius*np.sin(th)-.006,1.816+y,
                            radius*np.cos(th)-.012])
    # Project the rear end of the gasket into the shell. Smoothed cylindrical
    # optics have continuous highlights all the way across the two eyes.
    def frame(w,h,rc,d,base,material):
        def fn(q):
            return slab(w,h,d,rc=rc,re=.0035,mat=material,q=q,
                        step=.002 if q else .0065,ne=None if q else 2).move(d=base)
        return fn
    g.add(frame(.220,.076,.019,.035,-.022,'rubber'),lens)
    g.add(frame(.209,.065,.016,.010,.009,'polymer'),lens)
    g.add(frame(.192,.051,.011,.005,.015,'glass'),lens)
    # Recessed charcoal vent inserts on the lightweight helmet. Their
    # turned rims follow the shell, including at the grazing side views.
    def vent(q):
        lip=lathe([(.0120,-.002),(.0120,.0007),(.0106,.0019),
                   (.0093,.0018),(.0087,.0002)],'rubber',q=q,sides=26 if q else 13)
        inset=lathe([(.0099,-.002),(.0095,.0009),(0,.0006)],
                    'polymer',tint=3,q=q,sides=26 if q else 13)
        return [m.euler(np.pi/2).move(scale=[1,.74,1]) for m in (lip,inset)]
    for side in (-1,1):
        for az,el in ((.69,.55),(1.54,.62),(2.38,.67)):
            g.add(vent,D.wrap(side*az,el))
    # The elastic starts under each hinge and returns through the rear slider.
    R=.125
    for side in (-1,1):
        a,b=.65,np.pi+.024
        def band(p):
            x,y,z=p.T
            az=side*.5*(a+b)+x/R
            el=1.285+.033*np.cos(az)-y/R
            d=np.c_[np.sin(el)*np.sin(az),np.cos(el),np.sin(el)*np.cos(az)]
            radial=map_coordinates(D.R,[((az+np.pi)%(2*np.pi))/(2*np.pi)*120,
                                        el/1.9*59],order=1,mode='nearest')
            # Clear the accessory rails on either side of the crown.
            r=radial.clip(.110,.155)+z+.017*np.exp(-((abs(az)-1.38)/.51)**2)
            return D.post(D.o+d*r[:,None])
        g.add(lambda q: slab((b-a)*R,.034,.010,.004,.002,mat='webbing',tint=1,
                             step=.003 if q else .012,q=q).move(d=-.004),band)
        g.add(lambda q: slab(.020,.044,.023,.004,.002,mat='polymer',q=q)
              .move(-side*.124,0,-.013),band)
        g.add(lambda q: slab(.020,.041,.010,.004,.002,mat='polymer',q=q)
              .move(side*.086,0,.002),band)
        g.add(lambda q: slab(.019,.043,.018,.004,.003,mat='polymer',q=q)
              .move(side*.110,0,-.006),lens)

def helmet(kind):
    if _dome[0] is None: _dome[0]=Dome()
    D=_dome[0]; g=Group('helmet','head',1.25); loopy=lambda w,h,rc=.010: (lambda q: slab(w,h,.0032,rc=rc,re=.0012,mat='velcro',tint=1,q=q,step=None if q else .016,ne=None if q else 1))
    if kind=='gray':
        goggles(D,g)
        return
    g.add(pouch(.092,.044,.022,rows=0,seed=91,re=.008,pil=.003),D.wrap(np.pi,1.28)); g.add(lambda q:[webbing(.10,.016,tack=.05).move(0,.004,.0245),slab(.030,.024,.004,rc=.003,re=.0014,mat='polymer',q=1).move(.018,.004,.0235)],D.wrap(np.pi,1.28),lo=False)
    for s in(-1,1): g.add(lambda q: slab(.030,.020,.004,rc=.003,re=.0015,mat='webbing',q=q,ne=None if q else 1),D.wrap(np.pi-s*.50,1.28))
CLOTH={}
def dress(kind):
    """shape the carrying surfaces to this operator's draped uniform"""
    global VEST,BELT; import trimesh; from garment import chain, ARM, mir, bump
    S,P=[np.load(f'{WORK}{n}_{kind}.npz') for n in('shirt','pants')]; q=mir(S['v']); _,r,_,_=chain(q,ARM); w=(ARM[1]-ARM[0])/np.linalg.norm(ARM[1]-ARM[0]); t=(q-ARM[0])@w; arm=ss(t+.30*(q[:,0]-ARM[0][0]),-.050,.055)*(q[:,0]>.14)*(1-ss(r,.100,.130)*ss(q[:,1],1.47,1.42)); body=S['x'][arm<.35]; body=body[~((body[:,1]>1.40)&(neckr(body)[0]<1))]; body=body[~((np.abs(body[:,0])>np.interp(body[:,1],[1.10,1.18,1.30,1.40],[.24,.206,.204,.190]))&(body[:,1]>1.10))]      # sleeves never pull the armour outwards
    LM['collar']=np.array([[-.078,1.576,.045],[.078,1.576,.045],[0,1.500,.076]])
    VEST=Envelope(body,1.02,1.47,.0035); low=np.r_[body[body[:,1]<1.115],P['x'][P['x'][:,1]>.70]]; BELT=Envelope(low,.76,1.10,.0030,smooth=(3.2,12))
    # Use the same tapered carrying profile for the side panels and the
    # inner shirt. A mean contour floating over the narrower waist gaped.
    low=VEST.P[(VEST.y>=1.13)&(VEST.y<=1.21)].mean(0)
    a=ss(VEST.y,1.02,1.085)*ss(VEST.y,1.320,1.248)
    taper=np.interp(VEST.y,[1.09,1.235],[.93,1.021])
    VEST.P=VEST.P*(1-a[:,None,None])+low*(a*taper)[:,None,None]
    # Blend the change in slope between the ribcage and the smaller waist.
    smooth=gaussian_filter1d(VEST.P,3.8,axis=0,mode='nearest')
    blend=ss(VEST.y,1.14,1.22)*ss(VEST.y,1.45,1.36)
    VEST.P+=blend[:,None,None]*(smooth-VEST.P)
    VEST.S=np.linalg.norm(np.diff(VEST.P,axis=1),axis=2).sum(1)
    # A stiff waist belt has the same circumference along both edges.
    waist = np.argmin(abs(BELT.y - LAY[kind]['belt']))
    BELT.P[:] = BELT.P[waist].copy()*.978
    BELT.S[:] = BELT.S[waist]*.978
    NECK.pop('H',None); CLOTH['shirt']=trimesh.Trimesh(S['x'],S['t'],process=False); CLOTH['pants']=trimesh.Trimesh(P['x'],P['t'],process=False)
    LEG_FORMS.clear()
    for side in (-1,1):
        LEG_FORMS[side]=leg_profile(side)
def outer(mesh,o,d):
    """last surface along rays leaving the body"""
    o=np.atleast_2d(o).astype(float); d=np.broadcast_to(np.asarray(d,float),o.shape); loc,ri,_=CLOTH[mesh].ray.intersects_location(o,d,multiple_hits=True); R=np.full(len(o),np.nan); t=np.einsum('ij,ij->i',loc-o[ri],d[ri]);
    for a,b in zip(ri,t): R[a]=np.nanmax([R[a],b])
    return R
def build(kind):
    G.clear()
    LM.clear()
    dress(kind)
    if kind=='gray': light_rig()
    else: vest(kind)
    helmet(kind)
    belt(kind)
    knees(kind)
    leg_pockets(kind)
    shoulders(kind)
    cuffs(kind)
    collar(kind)
    return list(G)
if __name__=='__main__':
    import sys
    for k in sys.argv[1:] or ['rook','flux','vale','flint']:
        g=build(k); print(k,[(x.name,sum(len(m.t) for m in x.lo),sum(len(m.t) for m in x.hi)) for x in g], sum(len(m.t) for x in g for m in x.lo))
