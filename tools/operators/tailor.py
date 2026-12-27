"""Pockets, seams, patches and cuffs as displacement on the draped cloth. All positions in the undraped pattern."""
from paths import HERE, RIDGE, WORK, native
from garment import *
import scipy.sparse as sp
def vnorm(x,t):
    f=np.cross(x[t[:,1]]-x[t[:,0]],x[t[:,2]]-x[t[:,0]]); n=np.stack([np.bincount(t.ravel(),np.repeat(f[:,k],3),len(x)) for k in range(3)],1); return n/(np.linalg.norm(n,axis=1,keepdims=True)+1e-15)
def refine(x,t,v,k):
    for _ in range(k): t,(x,v)=loop(t,x,v); x=taubin(x,t,2)
    return x,t,v
box=lambda a,b,w,h,e: np.minimum(w-np.abs(a),h-np.abs(b))/e            # >0 inside, in units of e
def legp(v):
    q=mir(v); s=np.sign(v[:,0]); y=v[:,1]; c=np.c_[[np.interp(-y,-np.array([p[1] for p in LEG]),[p[i] for p in LEG]) for i in (0,2)]].T
    th=np.arctan2(q[:,0]-c[:,0],q[:,2]-c[:,1]); r=np.interp(y,[.24,.35,.5,.7,.9,1.05],[.068,.074,.076,.092,.118,.13]); return th*r,y,s,th,r  # u: 0 front, + outside
def armp(v):
    q=mir(v); s,r,d,seg=chain(q,ARM); a=ARM[0]; w=(ARM[2]-ARM[0])/np.linalg.norm(ARM[2]-ARM[0]); out=np.array([1.,.35,0]); out-=w*(out@w); out/=np.linalg.norm(out); fr=np.cross(w,out); fr*=np.sign(fr[2])
    c=np.where((s<AL)[:,None],ARM[0]+s[:,None]*(ARM[1]-ARM[0])/AL,ARM[1]+(s-AL)[:,None]*(ARM[2]-ARM[1])/FL); p=q-c; th=np.arctan2(p@fr,p@out); return th*.068,s,np.sign(v[:,0]),th   # u: 0 outside, + front
def seam(d,w=.0016,puck=.0011): return -puck*np.exp(-(d/w)**2)+.0006*np.exp(-((np.abs(d)-.005)/.0028)**2)
def tailor_pants(kind,X,V):
    u,y,s,th,r=legp(V); h=np.zeros(len(V)); m=np.zeros(len(V)); knee=J['LeftLeg'][1]; st=np.full(len(V),9.)          # st: distance to stitch line
    # knee panel, outseam and yoke
    i=box(u-.004,y-.468,.082,.139,1); h+=.0016*ss(i,-.0008,.0015); st=np.where(i>0,np.minimum(st,np.abs(i-.004)),st); h+=seam(np.where(np.abs(u)<.09,y-.583+.018*(u/.09)**2,9));
    back=np.abs(np.abs(th)-np.pi); h+=seam(np.where(y<.88,(np.abs(th-1.62))*r,9)); h+=seam(np.where(y<.88,(np.abs(th+1.5))*r,9))
    f=np.abs(V[:,0])<.05; fly=np.where((V[:,2]>0)&(y>.83),V[:,0]-.0,9); h+=seam(fly,.0018,.0016); st=np.where((V[:,2]>0)&(y>.83)&f,np.minimum(st,np.abs(V[:,0]-.022)),st); h+=seam(np.where((V[:,2]<0)&(y>.80),V[:,0],9))
    # slash pockets
    sl=(y-.905)+(u-.085)*1.6; h+=.0018*ss(sl,.0008,-.0008)*(np.abs(u-.10)<.05)*ss(y,.85,.87)
    # Double seam on the round reinforced seat and its inner leg returns.
    patch = np.hypot(V[:,0],(y-.754)*.89) - .114
    patch = np.where((V[:,2]<-.04)&(y>.720),patch,9)
    h += .0013*ss(patch,.002,-.001)+seam(patch)
    st = np.minimum(st,np.abs(patch+.004))
    h0=HEM[kind]; h+=.0022*ss(y,h0+.052,h0+.050)*(h0<.2)+.0012*ss(y,h0+.030,h0+.026)
    return h,np.zeros(len(V),int),st
def armhole(v):
    """Sew the cuff side of the sleeve head just outside the yoke.
    Carry the curve back under the arm before the side webbing starts."""
    x,y,z = v.T
    h = ss(y,1.278,1.501)
    back = ss(-z,.0,.096)
    return abs(x) - (.189+.019*h-(.015+.009*back)*np.sin(np.pi*h))

def guard_dye(uv):
    """Two low-contrast screens registered on the flat Cordura pattern.
    Points are millimetres from the middle of the guard, before it wraps
    around the shoulder. The binding, tape and loop panels are separate."""
    import cv2
    dye=np.ones((600,600),'f4')
    def ink(scale,*paths):
        for path in paths:
            cv2.fillPoly(dye,[np.array(path,'i4')*2+300],scale)
    ink(1.23,
        [(-82,90),(-29,78),(-2,93),(23,76),(58,81),(54,106),(2,123),(-67,108)],
        [(-123,15),(-81,37),(-12,33),(-41,9),(-81,-12),(-91,7)],
        [(20,62),(120,16),(92,-8),(54,25),(36,23)],
        [(-41,-33),(-7,1),(34,-9),(57,-40),(38,-54),(5,-24)],
        [(-81,-112),(-53,-68),(-4,-73),(37,-119)])
    ink(.59,
        [(-134,89),(-92,74),(-61,74),(-32,56),(-77,61),(-102,55),(-139,58)],
        [(-136,18),(-77,47),(-45,55),(-61,37),(-116,16),(-136,-11)],
        [(-116,-24),(-94,4),(-65,8),(-44,22),(-26,17),(-69,-19),(-77,-40)],
        [(-80,-64),(-55,-34),(-28,-26),(-13,-46),(-53,-76)],
        [(-14,-38),(-8,2),(4,7),(8,-25),(39,-41),(25,-61)],
        [(35,63),(68,119),(99,89),(72,76),(51,52)],
        [(31,49),(69,43),(106,24),(124,-6),(103,9),(80,12),(67,27)],
        [(24,15),(49,20),(108,-9),(85,-21),(55,-4),(44,-8)],
        [(42,-24),(67,-39),(91,-29),(130,-37),(122,-62),(76,-57),(61,-72)],
        [(-120,-107),(-93,-90),(-48,-81),(-69,-104)],
        [(1,-118),(35,-95),(75,-83),(87,-124)])
    ink(.77,
        [(-53,103),(-26,113),(-13,89),(-27,77)],
        [(-44,1),(-23,10),(-13,6),(-25,-5),(-48,-19)],
        [(8,19),(30,14),(37,-9),(18,-19),(21,-4)],
        [(58,-22),(98,-4),(130,-20),(124,-32),(100,-21)])
    return map_coordinates(gaussian_filter(dye,1.05),(300+uv[:,::-1]*2000).T,
                           mode='nearest',order=1)

def tailor_shirt(kind,X,V):
    u,s,sg,th=armp(V); arm=(np.abs(V[:,0])>.185)&(s>.0); y=V[:,1]; h=np.zeros(len(V)); st=np.full(len(V),9.); mat=np.zeros(len(V),int); A=np.where(arm,1,0.)
    # Reinforcement at the outside of the elbow. Ease the sleeve into
    # the turned cuff, which now has its own cloth and hook-and-loop tab.
    e=np.where(arm,1-np.hypot((th+.95)*.058/.060,(s-AL-.025)/.115),-9)*.06
    h+=.0019*ss(e,-.0008,.0014)
    st=np.where(e>0,np.minimum(st,np.abs(e-.004)),st)
    i=np.where(arm,s-(AL+FL-.049),-9)
    h-=.0028*ss(i,-.006,.008)
    h+=seam(np.where(arm,(np.abs(np.abs(th)-np.pi))*.055,9))
    # A continuous double-stitched armscye curves from the chest over
    # each shoulder and meets the underarm seam under the sleeve.
    rg=np.where(y>1.244,armhole(V),9.)
    h+=seam(rg,.0022,.00185)
    st=np.minimum(st,np.minimum(abs(rg-.004),abs(rg+.004)))
    # stand collar and zip
    h+=.0022*ss(y,1.541,1.543)*(np.abs(V[:,0])<.13); z=(V[:,2]>.0)&(y>(.89 if kind=='gray' else 1.42)); h+=np.where(z,-.0026*np.exp(-(V[:,0]/.0022)**2)+.0010*ss(np.abs(V[:,0]),.011,.0095),0); st=np.where(z,np.minimum(st,np.abs(np.abs(V[:,0])-.009)),st); mat=np.where(z&(np.abs(V[:,0])<.0024),2,mat)
    if kind=='gray':
        mat[e>.0]=1
        # The shirt gathers under the harness, pulling towards the belt
        # on each side. The two darts end below the shoulder blades.
        x,z=np.abs(V[:,0]),V[:,2]
        gather=ss(-z,.062,.105)*ss(y,1.019,1.115)*ss(y,1.361,1.245)
        dart=x-.122+.23*(y-1.11)-.005*np.sin(29*y)
        h+=gather*(.0017*np.exp(-((dart-.020)/.014)**2)
                   -.0029*np.exp(-(dart/.009)**2)
                   +.0026*np.exp(-((dart+.014)/.016)**2))
        chest=np.where(arm,9,y-1.397)
        hem=np.where(arm,9,y-.913)
        h+=seam(chest)+seam(hem)
        st=np.minimum(st,np.minimum(abs(hem-.004),abs(chest-.004)))
    return h,mat,st
def topstitch(kind,group,v,n,c):
    """Sew in pattern space so the grain, hems and stitch lengths follow
    the draped panel. A cloth triangle spans several stitches. Bake these
    features after pressing the seams flat under the straps and pockets."""
    x,y,z=v.T
    ax=abs(x)
    X,Y,Z=np.eye(3)
    def row(d,t,normal,amount=1.,offset=.0042):
        sel=(abs(d)<.009)
        if not np.any(sel): return
        a=np.asarray(amount)
        u=d[sel]
        strength=a[sel] if a.ndim else a
        # A folded lip, a narrow dark channel and a line of running stitch.
        thread=np.exp(-((u-offset)/.00064)**2)*ss(np.cos(t[sel]*1496),-.65,.01)
        channel=np.exp(-(u/.0013)**2)
        lip=np.exp(-((u-.0022)/.0019)**2)
        c[sel]*=(1+strength*(.46*thread-.32*channel+.09*lip))[:,None]
        axis=normal[sel] if normal.ndim>1 else normal
        tilt=strength*(.22*np.exp(-((u+.0011)/.0017)**2)-.18*lip)
        n[sel]+=tilt[:,None]*axis
    if group=='pants':
        u,_,_,angle,r=legp(v)
        across=np.c_[np.sign(x)*np.cos(angle),np.zeros(len(x)),-np.sin(angle)]
        row((angle-1.62)*r,y,across,ss(y,.880,.830)*.81)
        seat=np.hypot(x,.89*(y-.754))
        rear=ss(-z,.035,.075)*ss(y,.723,.772)
        row(seat-.114,np.arctan2(x,.89*(y-.754))*.114,
            np.c_[x,.7921*(y-.754),0*y]/seat[:,None].clip(.01),.98*rear)
        row(x,y,X,.74*rear)
        row(x,y,X,.69*ss(z,.015,.065)*ss(y,.795,.844))
        # Continue the fly stitching around the lower turn of the facing.
        # Above the cargo flaps, follow the sloping entry to the hand pocket.
        front=ss(z,.038,.080)*ss(y,.791,.816)
        turn=np.minimum(y-.853,0.)
        d=np.hypot(x,turn)
        row(d-.024,y+.42*x,np.c_[x,turn,0*y]/d[:,None].clip(.008),
            .77*front*ss(x,.001,.005),.0035)
        entry=(y-.918+.71*(ax-.116))/1.227
        side=ss(ax,.082,.107)*ss(y,.813,.853)*ss(z,.005,.054)
        row(entry,ax*1.227,(.71*np.sign(x)[:,None]*X+Y)/1.227,1.15*side)
        row(entry+.008,ax*1.227,(.71*np.sign(x)[:,None]*X+Y)/1.227,.59*side)
        if kind in ('gray','vale'):
            # Soft double-layer knees. The seam curves at the top and the
            # corners turn down towards the side pockets on both legs.
            top=.586-.022*(u/.097)**2
            bottom=.351+.010*(u/.097)**2
            face=ss(abs(u),.111,.086)
            row(top-y,u,-Y,.94*face)
            row(y-bottom,u,Y,.93*face)
            patch=face*ss(y,bottom,bottom+.003)*ss(y,top,top-.003)
            c*=1-(.11*patch)[:,None]
        row(y-HEM[kind]-.013,u,Y,.9)
    else:
        body=ss(ax,.216,.179)
        edge=armhole(v)
        across=np.sign(x)[:,None]*X
        along=np.hypot(y-1.397,z+.031)*np.arctan2(y-1.397,z+.031)
        seam_strength=ss(y,1.255,1.306)
        row(edge,along,across,1.15*seam_strength,.0035)
        row(-edge-.006,along,-across,.60*seam_strength,-.002)
        # A cupped elbow panel runs from the outer sleeve to the cuff.
        u,s,side,th=armp(v)
        a=(th+.95)*.058
        b=s-AL-.025
        rim=.060*(1-np.hypot(a/.060,b/.115))
        row(rim,.077*np.arctan2(a,b*.52),Z,.91*ss(ax,.215,.298))
        if kind=='gray':
            row(y-1.397,x,Y,body*.86)
            row(y-.913,x,Y,body*.97)
            row(ax-.006,y,np.sign(x)[:,None]*X,ss(z,.025,.060)*.86)
            # Fine teeth on the main zip, between the two stitched tapes.
            zipline=ss(z,.048,.083)*ss(ax,.003,.0019)
            teeth=np.cos(2050*y+np.sign(x)*1.57)
            c*=(1-zipline*.73)[:,None]
            c+=(.014*zipline*(1+teeth))[:,None]
    n/=np.linalg.norm(n,axis=1,keepdims=True).clip(1.e-8)


def cloth_uv(n,V):
    if n=='pants': u,y,s,th,r=legp(V); return np.c_[u*s,y]
    u,s,sg,th=armp(V); arm=np.abs(V[:,0])>.185; return np.c_[np.where(arm,u,V[:,0]),np.where(arm,s,V[:,1])]
def make(kind,k=2):
    out={}
    for n,f in(('pants',tailor_pants),('shirt',tailor_shirt)):
        z=np.load(f'{WORK}{n}_{kind}.npz'); x0,t0,v0=z['x'],z['t'],z['v']; x,t,v=refine(x0,t0,v0,k); h,mat,st=f(kind,x,v); x=x+vnorm(x,t)*h[:,None]; out[n]=dict(x=x,t=t,v=v,mat=mat,st=st,uv=cloth_uv(n,v),x0=x0,t0=t0,v0=v0)
    return out
