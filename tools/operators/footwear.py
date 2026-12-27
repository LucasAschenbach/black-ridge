"""Shoemaking in the left foot's bind space. Profile dimensions in mm."""
import numpy as np
from prim import J, M, grid, ss, tube, lathe, outward, frame
from embreex import rtcore_scene
from embreex.mesh_construction import TriangleMesh

ANKLE = J['LeftFoot']
ORIGIN = np.array([ANKLE[0], 0., 0.])
FLOOR = 1000*(ANKLE[1] - .117/1.035)

# Cross sections of the leather upper, from the heel counter to the toe cap.
# Columns are station, inside edge, outside edge and top of the welt.
ST, INNER, OUTER, WELT = np.array([
    [-155,-21,-8,64],[-152,-36,5,64],[-145,-47,16,63],[-134,-57,25,61],
    [-119,-65,31,59],[-103,-68,35,57],[-83,-68,37,55],[-66,-65,38,55],
    [-44,-58,42,55],[-28,-55,46,54],[-11,-53,51,52],[10,-56,59,50],
    [31,-58,64,49],[52,-59,67,49],[74,-57,68,51],[91,-52,65,54],
    [111,-45,60,59],[125,-36,53,64],[137,-25,43,67],[146,-11,32,70],
    [152,1,23,71],[154,9,16,72]
], float).T


def shape_upper(v):
    """Turn the edge of the vamp under the welt, hidden inside the shoe."""
    x,y,z=((v-ORIGIN)*1000).T
    top=np.interp(z,ST,WELT)
    u=ss(y-top,23,-4)
    left,right=(np.interp(z,ST,edge) for edge in (INNER,OUTER))
    centre=(left+right)*.5
    x+=u*(np.clip(x,left+4,right-4)-x)
    x+=(centre-x)*.025*u
    y-=ss(y-top,37,0)*(7.+3.*ss(z,-100.,-40.))
    return np.c_[x,y,z]*.001+ORIGIN


def overlays(kind,p,n,c,rough):
    """Cut and topstitch the leather by distance on the last, before UV packing.

    Coordinates here are in mm. Keep the mirrored shoes in the same frame so
    that the seam and the bevel normal meet at the heel and toe on either foot.
    """
    s=np.sign(p[:,0])
    x,y,z=((p*np.c_[s,np.ones((len(s),2))]-ORIGIN)*1000).T
    shoe=kind=='flux'

    def fields(x,y,z):
        # Lateral distance about the foot's centreline and run above the sole.
        mid=(np.interp(z,ST,INNER)+np.interp(z,ST,OUTER))*.5
        a=abs(x-mid)
        sole=np.interp(z,ST,WELT)-7.-3.*ss(z,-100.,-40.)
        rise=y-sole
        # Reinforcement sweeps up over the cap rather than ending at the side.
        toe=z-(80 if shoe else 92)+a*.18-.004*(y-62)**2
        heel=(97 if shoe else 105)-y-.0037*(z+114)**2
        heel=np.minimum(heel,(-28 if shoe else -46)-z)
        if shoe:
            # Angular counter and three separate mesh windows on low runners.
            # Broad interlocking strips reach the eyestay from the midsole.
            arch=np.minimum(rise-9.,(104.-.21*z)-y)
            window=np.minimum.reduce([np.abs(z+.93*(y-69)+47)-6.5,
                                      np.abs(z-.72*(y-65)-5)-6.5,
                                      np.abs(z-.86*(y-64)-37)-5.])
            inside=np.minimum.reduce([arch,window,z+97.,63.-z,a-31.,-heel,-toe])
            edge=np.maximum.reduce([heel,toe,9.-rise,-inside])
            seam=np.minimum.reduce([abs(heel),abs(toe),abs(inside),abs(9-rise)])
            panel=ss(inside,-.6,.6)
        else:
            # The quarter starts under the bottom eyelet and curves into
            # the waist of the sole. Continue the same cut up the eyestay.
            # Only sew the exposed outline where the layers overlap.
            def corner(d,e,r):
                return np.minimum(d,e)-np.maximum(r-np.abs(d-e),0.)**2/(4*r)
            tongue_x=-5.+.10*(np.clip(z,10.,55.)-25.)-.06*np.maximum(y-132.,0.)
            throat=np.maximum(abs(x-tongue_x)-14.,-z-56.)
            arch=84.+.056*z-.0056*np.minimum(z-23.,0.)**2
            quarter=corner(corner(y-arch,67.-z,14.),throat,10.)
            heel=106.-y-.0065*(z+124.)**2
            strip=11.-abs(x+15.)
            rear=ss(z,-92.,-121.)*ss(y,84.,102.)
            collar=y-189.+.084*(z+125.)
            edge=np.maximum(quarter,heel)
            seam=np.where(heel>0.,heel,np.minimum(abs(quarter),abs(heel)))
            seam=np.where(rear>.3,np.minimum(seam,abs(strip)),seam)
            if kind in ('rook','vale'):
                seam=np.where((z<-39.)&(strip<0.),np.minimum(seam,abs(collar)),seam)
            # A lighter binding outlines the row of eyelets. No triangle
            # projecting down to the welt from the end of the tongue.
            trim=corner(throat-14.,52.-z,10.)
            facing=ss(z,-55.,-32.)*ss(quarter,4.,16.)
            seam=np.minimum(seam,abs(trim)+12.*(1.-facing))
            panel=ss(throat,12.,23.)*ss(quarter,-1.,3.)*ss(-heel,0.,8.)
            panel*=ss(z,-126.,-94.)*ss(z,57.,14.)*ss(y,193.,162.)
        return edge,seam,panel

    def relief(edge,seam,panel):
        return (.92*ss(edge,-1.3,1.3)-.74*np.exp(-(seam/1.10)**2)
                -.28*np.exp(-((seam-3.)/.83)**2)-.82*panel)
    edge,seam,panel=fields(x,y,z)
    h=relief(edge,seam,panel)
    # Project the gradient of the leather layers onto the tangent plane.
    step=.48
    delta=np.c_[s*(relief(*fields(x+step,y,z))-h),
                relief(*fields(x,y+step,z))-h,
                relief(*fields(x,y,z+step))-h]/step
    n=n-.86*(delta-n*(delta*n).sum(1,keepdims=True))
    n/=np.linalg.norm(n,axis=1,keepdims=True).clip(1e-8)
    # Two lines of saddle stitches, with a much darker cord on the toe cap.
    phase=(y+.48*x-.61*z)/4.3
    dashes=ss(abs(phase%1-.5),.43,.31)
    thread=(np.exp(-((seam-2.8)/.64)**2)+.55*np.exp(-((seam-5.3)/.61)**2))*dashes
    offset=(.63 if shoe else .35)*panel
    c*=((1-.50*np.exp(-(seam/1.05)**2))*(1-offset)+thread*.89)[:,None]
    c+=thread[:,None]*np.array([.011,.009,.006])
    if shoe:
        mesh=np.sin(2.4*(y+z))*np.sin(2.4*(y-z))
        c*=(.73+.16*ss(edge,-.4,.4)+.27*panel*mesh)[:,None]
    return n,c,np.clip(rough+.19*panel-.035*ss(edge,-.4,.4),.37,.91)


def sole(kind, q):
    """Continuous rounded welt and midsole. Heel and forefoot share a datum."""
    shoe = kind == 'flux'
    def section(z):
        return [np.interp(z, ST, col) for col in (INNER, OUTER, WELT)]

    def bottom(z):
        # The arch is recessed between the two load-bearing sections. A short
        # rocker on the last 38 mm keeps the toe free during heel strike.
        arch = (8 if shoe else 12)*ss(z,-65,-37)*ss(z,5,-25)
        return FLOOR + arch + 18*ss(z,116,164) + 4*ss(z,-128,-156)

    # A continuous UV chart wraps the vertical wall, including the groove
    # directly beneath the stitched lip.
    cross = [(0.,1.5),(1.,0.),(2.,0.),(3.,.7),(4.,.7),(5.,0.),(6.,-2.)]
    if q:
        cross = [(0.,1.5),(.7,.3),(1.,0.),(1.7,0.),(2.,0.),(2.4,.85),
                 (3.,.85),(3.4,.2),(3.7,.3),(4.,.6),(4.5,-.35),
                 (5.,-.8),(5.5,-.5),(6.,-2.)]
    z = np.r_[ST,ST[::-1],ST[0]]
    x = np.r_[INNER,OUTER[::-1],INNER[0]]
    bot = bottom(z)+8
    top = section(z)[2]-7.-3.*ss(z,-100.,-40.)
    base = np.stack([bot,bot+1.6,bot+4.0,bot+5.0,top-4.4,top-1.6,top])
    normal = np.c_[z-np.roll(z,1),np.roll(x,1)-x]
    normal[0] = normal[-1]
    normal /= np.linalg.norm(normal,axis=1,keepdims=True)
    normal += np.roll(normal,-1,axis=0)
    normal[-1] = normal[0]
    normal /= np.linalg.norm(normal,axis=1,keepdims=True)
    dist = np.r_[0,np.cumsum(np.hypot(np.diff(x),np.diff(z)))]
    rows,uv=[],[]
    for k,d in cross:
        i = min(int(k),5)
        y = base[i]*(1-(k-i)) + base[i+1]*(k-i)
        rows.append(np.c_[x + d*normal[:,0],y,z + d*normal[:,1]])
        uv.append(np.c_[dist,y-bot])
    v = np.concatenate(rows)
    wall = M(v,grid(len(rows),len(x)),np.concatenate(uv),'rubber',2)
    result = [outward(wall,np.c_[v[:,0]*0,v[:,1],v[:,2]*.75])]
    # Leather binding above a recessed black channel, following the welt.
    for depth,height,tint in [(1.4,2.1,1),(4.1,1.9,0)]:
        path=np.c_[x+.6*normal[:,0],top-depth,z+.6*normal[:,1]]
        strip=[]
        for scale,dy in [(-2.,-.5),(.6,-.36),(.8,.33),(-2.,.5)]:
            strip.append(path+np.c_[scale*normal[:,0],height*dy+0*z,scale*normal[:,1]])
        vv=np.concatenate(strip)
        shell=M(vv,grid(4,len(z)),np.c_[np.tile(dist,4),np.repeat([0,2,4,6],len(z))],'rubber',tint)
        result.append(outward(shell,np.c_[vv[:,0]*0,vv[:,1],vv[:,2]*.75]))
    # Close both ends with separate planar charts. Use the same border points
    # on both charts so there is no daylight at the arch when the toe bends.
    for j in (0,-1):
        faces = grid(2,len(ST))
        points = np.r_[rows[j][:len(ST)], rows[j][len(ST):-1][::-1]]
        result.append(M(points,faces if j==0 else faces[:,::-1],
                        points[:,[0,2]],'rubber',3 if j==0 else 2))

    # Chunky edge lugs alternate with directional chevrons. Each block has a
    # bevel and a contact face. No baked projection is needed underneath.
    def lug(xz):
        xz=np.asarray(xz,float)
        if np.sum(xz[:,0]*np.roll(xz[:,1],-1)-xz[:,1]*np.roll(xz[:,0],-1))<0:
            xz=xz[::-1]
        s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(np.r_[xz,xz[:1]],axis=0),axis=1))]
        n=len(xz)
        mid=xz.mean(0)
        rows=[]
        for scale,h in ((1.02,11.),(1.,1.65),(.88,0.)):
            u=mid+(xz-mid)*scale
            rows.append(np.c_[u[:,0],bottom(u[:,1])+h,u[:,1]])
        sides=np.concatenate([np.r_[r,r[:1]] for r in rows])
        uv=np.c_[np.tile(s,3),np.repeat([11.,1.65,0],n+1)]
        m=outward(M(sides,grid(3,n+1),uv,'rubber',3),
                  np.c_[sides[:,0]*0+mid[0],sides[:,1],sides[:,2]*0+mid[1]])
        # Planar trapezoid on the bottom.
        cap=M(rows[-1],[[0,1,2],[0,2,3]],rows[-1][:,[0,2]],'rubber',3)
        return [m,cap]
    for i,c in enumerate([-136,-114,-92,-70,0,22,44,66,88,110,132]):
        back=1 if c>0 else -1
        a,b,_=section(c); mid=(a+b)*.5
        for sign in (-1,1):
            def corner(z,t):
                inside,outside,_=section(z)
                edge=(inside+2.6 if sign<0 else outside-2.6)
                return [edge*(1-t)+mid*t,z]
            t=.38 if i%2 else .48
            result+=lug([corner(c-8,0),corner(c+8,0),corner(c+8-4*back,t),corner(c-6-4*back,t)])
            u=(b-a)*.22
            result+=lug([[mid+sign*2,c-4],[mid+sign*u,c-4-7*back],
                         [mid+sign*u,c+7-7*back],[mid+sign*2,c+7]])
    return result


def fasten(kind,upper):
    """Locate each lace and eyelet on the actual curved tongue, once in bind."""
    v=(upper['v']-ORIGIN)*1000
    S=rtcore_scene.EmbreeScene()
    mesh=TriangleMesh(S,v[upper['t']].astype('f4'))
    # Cast down the instep at first, then in from the front on the shaft.
    def hit(orig,axis):
        pos=np.asarray(orig,'f4')
        direction=np.broadcast_to(np.array(axis,'f4'),pos.shape).copy()
        h=S.run(pos,direction,output=1)
        if np.any(h['primID']<0):
            raise ValueError(f'Outside boot at {pos[h["primID"]<0]}')
        return (pos+h['tfar'][:,None]*direction).astype(float)
    tall=kind in ('rook','vale')
    points=[]
    for z in [55,40,25,10]:
        x=-5+(z-25)*.1
        points.append(hit([[x-20,160,z],[x+20,160,z]],[0,-1,0]))
    for y in ([135,153,172,191,210] if tall else [132]):
        x=-6-(y-132)*.06
        points.append(hit([[x-19,y,65],[x+19,y,65]],[0,0,-1]))
    def meshes(q):
        out=[]
        for j,(a,b) in enumerate(points):
            along=(points[min(len(points)-1,j+1)]-points[max(0,j-1)]).mean(0)
            up=np.cross(b-a,along); up/=np.linalg.norm(up)
            for k,eye in enumerate((a,b)):
                if q:
                    g=lathe([(1.2,-2.5),(4.5,-2.5),(4.6,.6),(3.8,1.3),(2.6,1.3),(2.2,-.4)],
                            'steel',sides=12)
                    out.append(g.map(frame(eye,b-a,up,np.cross(b-a,up))))
                if j==0 and k==0 or j>0:
                    to=(a,b)[1-k] if j==0 else points[j-1][1-k]
                    h=(eye+to)*.5
                    # Rise over the tongue, a little extra on the upper cross.
                    center=hit([[h[0],160,h[2]]],[0,-1,0])[0] if j<4 else hit([[h[0],h[1],80]],[0,0,-1])[0]
                    lift=(4.8 if k else 2.3)*up
                    out.append(tube([eye-up,eye*.68+center*.32+lift,center+lift,
                                     to*.68+center*.32+lift,to-up],1.7,'leather',1,
                                    sides=8 if q else 4,n=12 if q else 5,flat=.87))
        return out
    return meshes


def build(kind,upper,Group):
    laces=fasten(kind,upper)
    for side,sign in [('L',1),('R',-1)]:
        def transform(v):
            return (v*.001+ORIGIN)*[sign,1,1]
        for name,density,shapes in [('sole',.72,lambda q: sole(kind,q)),('laces',1.18,laces)]:
            group=Group(name+side,'foot'+side,density).add(shapes,transform)
            for m in group.lo+group.hi:
                m.uv=m.uv*.001
