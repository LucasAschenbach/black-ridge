"""Write each outfit on the shared skeleton, plus the lobby's larger maps."""
from paths import HERE, RIDGE, WORK, native, outfit_dir
import json, os, struct, io, pickle, sys, re, numpy as np
from PIL import Image
from head import load, comps, D
from body import lift, lifted, K, J as JN, J0, DROP, OUTW, PROTRACTION, DELTA, SCALE, HEAD
BONES=['Hips','Spine','Spine1','Spine2','Neck','Head']+[a+b for a in('Left','Right') for b in('Shoulder','Arm','ForeArm','Hand','UpLeg','Leg','Foot','ToeBase')]+['Left_Elbow_Pads','Right_Elbow_Pads','Left_Knee_Pads','Right_Knee_Pads','Left_Shoulder_Half','Right_Shoulder_Half','Left_Hip_Half','Right_Hip_Half']
HALF={'Left_Shoulder_Half':'LeftArm','Right_Shoulder_Half':'RightArm','Left_Hip_Half':'LeftUpLeg','Right_Hip_Half':'RightUpLeg'}
OUT=RIDGE
LOOP=dict(rook=[.052,.050,.034],flux=[.050,.052,.034],vale=[.066,.062,.034],flint=[.155,.108,.052])
class W:
    def __init__(s): s.b=bytearray(); s.g=dict(asset=dict(version='2.0',generator='tools/operators/pack.py'),accessors=[],bufferViews=[],images=[],textures=[],materials=[],meshes=[],extensionsUsed=['EXT_texture_webp'],extensionsRequired=['EXT_texture_webp'])
    def view(s,raw):
        s.b.extend(bytes(-len(s.b)%4)); s.g['bufferViews'].append(dict(buffer=0,byteOffset=len(s.b),byteLength=len(raw))); s.b.extend(raw); return len(s.g['bufferViews'])-1
    def acc(s,a,typ,norm=False,mm=False):
        a=np.ascontiguousarray(a); ct={'f':5126,'H':5123,'B':5121,'h':5122,'I':5125}[a.dtype.char if a.dtype.char!='L' else 'I']; d=dict(bufferView=s.view(a.tobytes()),componentType=ct,type=typ,count=len(a))
        if norm: d['normalized']=True
        if mm: d['min']=a.min(0).tolist(); d['max']=a.max(0).tolist()
        s.g['accessors'].append(d); return len(s.g['accessors'])-1
    def img(s,im,name,q):
        f=io.BytesIO(); im.save(f,'WEBP',quality=q,method=6); return s.raw(f.getvalue(),name)
    def raw(s,data,name): s.g['images'].append(dict(name=name,mimeType='image/webp',bufferView=s.view(data))); s.g['textures'].append(dict(extensions=dict(EXT_texture_webp=dict(source=len(s.g['images'])-1)))); return dict(index=len(s.g['textures'])-1)
    def save(s,p):
        s.b.extend(bytes(-len(s.b)%4)); s.g['buffers']=[dict(byteLength=len(s.b))]; s.g={k:v for k,v in s.g.items() if v!=[]}; h=json.dumps(s.g,separators=(',',':')).encode(); h+=b' '*(-len(h)%4)
        open(p,'wb').write(struct.pack('<4sIII4s',b'glTF',2,28+len(h)+len(s.b),len(h),b'JSON')+h+struct.pack('<I4s',len(s.b),b'BIN\0')+s.b); print(p,(28+len(h)+len(s.b))//1024,'KB')
def smooth_shell(raw):
    """painted composite instead of leather: relax the relief of the helmet shell, keep rails and pads"""
    import cv2; g,P=load('swat-remastered'); p=next(q for q in P if q['name']=='HeadGear.001'); c=comps(p); t=p['tri'][c[p['tri'][:,0]]==7]; a=np.asarray(Image.open(io.BytesIO(raw)).convert('RGB')).astype('f4'); W_=a.shape[1]; m=np.zeros(a.shape[:2],'u1')
    for f in p['uv'][t]*[W_,a.shape[0]]: cv2.fillConvexPoly(m,np.round(f).astype('i4'),255)
    k=cv2.erode(m,np.ones((3,3))).astype('f4')/255; s_=W_/2048*9; b=cv2.GaussianBlur(a*k[...,None],(0,0),s_)/np.maximum(cv2.GaussianBlur(k,(0,0),s_),1e-3)[...,None]; d=np.abs(a-b).max(2); keep=np.clip((cv2.GaussianBlur(d,(0,0),2)-26)/30,0,1)[...,None]; w=k[...,None]*(1-keep)*.86; a=a*(1-w)+b*w; f_=io.BytesIO(); Image.fromarray(np.clip(a,0,255).astype('u1')).save(f_,'WEBP',quality=92,method=6); return f_.getvalue()
def quant(w):
    q=np.rint(w*255).astype(int); q[np.arange(len(w)),w.argmax(1)]+=255-q.sum(1); return q.astype('u1')
def copymat(w,g,m,cache):
    m=json.loads(json.dumps(m))
    if cache.get('bare'): w.g['materials'].append(dict(name=m['name'],**{k:m[k] for k in('alphaMode','alphaCutoff','doubleSided') if k in m})); return len(w.g['materials'])-1
    def walk(o):
        for k,v in o.items():
            if isinstance(v,dict):
                if 'index' in v and k.endswith('Texture'):
                    i=v['index']; key=(id(g),i)
                    if key not in cache:
                        t=g.j['textures'][i]; im=g.j['images'][t['extensions']['EXT_texture_webp']['source']]; bv=g.j['bufferViews'][im['bufferView']]; o_=bv.get('byteOffset',0); raw_=g.b[o_:o_+bv['byteLength']]
                        if m['name']=='HeadGear.001' and k=='normalTexture':
                            f_=WORK+'shell_%d.webp'%len(raw_)
                            if not os.path.exists(f_): open(f_,'wb').write(smooth_shell(raw_))
                            raw_=open(f_,'rb').read()
                        cache[key]=w.raw(raw_,im.get('name'))['index']
                    v['index']=cache[key]
                else: walk(v)
    walk(m); w.g['materials'].append(m); return len(w.g['materials'])-1
HJ,HN=J0['Head']*1e6/K,JN['Head']*1e6/K
def geometry(w,p,keep,shift=0,colors=True):
    t=p['tri'][keep]; u,i=np.unique(t,return_inverse=True); A=p['A']; at=dict(POSITION=w.acc((HN+((A['POSITION'][u].astype(float))+np.asarray(shift)*1e6/K-HJ)*HEAD).astype('f4'),'VEC3',mm=True),NORMAL=w.acc(np.c_[np.rint(A['NORMAL'][u]*32767),np.zeros(len(u))].astype('i2'),'VEC4') if 0 else w.acc(A['NORMAL'][u].astype('f4'),'VEC3'),TEXCOORD_0=w.acc(A['TEXCOORD_0'][u].astype('f4'),'VEC2'),JOINTS_0=w.acc(A['JOINTS_0'][u].astype('u1'),'VEC4'),WEIGHTS_0=w.acc(np.rint(A['WEIGHTS_0'][u]*255).astype('u1'),'VEC4',norm=True))
    if 'COLOR_0' in A: at['COLOR_0']=w.acc(np.rint(A['COLOR_0'][u]*255).astype('u1'),'VEC4',norm=True)
    return at,w.acc(i.reshape(-1).astype('u2'),'SCALAR'),u
def sparse(w,d):
    ids=np.flatnonzero((d!=0).any(1)).astype('<u2'); ids=ids if len(ids) else np.zeros(1,'<u2'); v=d[ids].astype('<f4'); w.g['accessors'].append(dict(componentType=5126,count=len(d),type='VEC3',min=np.minimum(0,v.min(0)).tolist(),max=np.maximum(0,v.max(0)).tolist(),sparse=dict(count=len(ids),indices=dict(bufferView=w.view(ids.tobytes()),componentType=5123),values=dict(bufferView=w.view(v.tobytes()))))); return len(w.g['accessors'])-1
def full(g,i):
    a=g.j['accessors'][i]; o=np.zeros((a['count'],3)); s=a['sparse']; bv=g.j['bufferViews']; ix=np.frombuffer(g.b,'<u2',s['count'],bv[s['indices']['bufferView']]['byteOffset']); o[ix]=np.frombuffer(g.b,'<f4',s['count']*3,bv[s['values']['bufferView']]['byteOffset']).reshape(-1,3); return o
def support_points(pc,ib,ji,side):
    """Extreme points that determine ankle height on a level surface.

    A row holds lateral position and two pairs of vertical / fore-aft
    distances. Split at the toe joint with the actual UNORM8 skin weights.
    This keeps the contact solver independent of tread shape and FBX axes.
    """
    def pivot(bone):
        return np.linalg.inv(ib[ji[side+bone]].reshape(4,4).T)[:3,3]*K/1e6
    patches=[p for p in pc if p['group']=='sole'+side[0]]
    v=np.concatenate([p['v'] for p in patches])
    wt=np.concatenate([p['w'][:,BONES.index(side+'ToeBase')] for p in patches])
    toe=(v-pivot('ToeBase'))[:,1:]*np.rint(wt[:,None]*255)/255
    heel=v-pivot('Foot')
    points=np.c_[heel[:,0],heel[:,1:]-toe,toe]
    # Keep only vertices on the lower envelope for the range of ankle
    # rotations in the game and turntable, including a locked toe on takeoff.
    pitch,roll,flex=np.meshgrid(np.linspace(-.6,1.9,41),[-.31,-.15,0,.15,.31],[0,.5,1.])
    pitch,roll,flex=(x.ravel() for x in (pitch,roll,flex))
    end=pitch-np.clip(pitch,0,.95)*flex
    axes=np.stack([np.sin(roll),np.cos(roll)*np.cos(pitch),-np.cos(roll)*np.sin(pitch),
                   np.cos(roll)*np.cos(end),-np.cos(roll)*np.sin(end)])
    ids=np.unique((points@axes).argmin(0))
    return np.round(points[ids],6).tolist()

def knee_support(v, indices, weights, ib, ji, side='Right'):
    """Find the knee pivot height at which the fabric or pad touches down.

    Use the actual left and right leg rotations from check-view.mjs. A
    mirrored right leg misses the different shin angle in the reload pose.
    The lower leg, thigh and knee helper all rotate about this pivot.
    """
    joint = ji[side+'Leg']
    pivot = np.linalg.inv(ib[joint].reshape(4,4).T)[:3,3] * K/1e6
    zone = (v[:,0]*pivot[0] > 0) & (abs(v[:,1]-pivot[1]) < .145)
    joints = [joint, ji[side+'UpLeg'], ji[side+'_Knee_Pads']]
    mask = zone & np.all(np.isin(indices,joints) | (weights==0), axis=1)
    delta = v[mask] - pivot
    influence = [(weights[mask]*(indices[mask]==i)).sum(1)/255 for i in joints]
    rows = json.loads((HERE/'knee-poses.json').read_text())[side]
    gap = []
    for height, *axes in rows:
        dy = sum(w*(delta @ axis) for w,axis in zip(influence,axes))
        gap.append(height + dy.min())
    if not (gap[0] <= 0 <= gap[-1] and np.all(np.diff(gap) > 0)):
        raise ValueError(f"{side} knee outside support profile: {gap}")
    return round(float(np.interp(0, gap, [row[0] for row in rows])), 6)


def pack(kind,size=2048,qc=88,qn=90):
    face='flux' if kind=='gray' else kind
    w=W(); g,P=load('swat-remastered'); g2,P2=load('swat'); cache={} if kind=='rook' else dict(bare=True); jn=[re.sub(r'_0\d+$','',g.j['nodes'][j]['name']).replace('mixamorig:','') for j in g.j['skins'][0]['joints']]; ji={n:i for i,n in enumerate(jn)}
    w.g['nodes']=json.loads(json.dumps(g.j['nodes'])); w.g['scenes'],w.g['scene']=g.j['scenes'],g.j.get('scene',0); w.g['skins']=json.loads(json.dumps(g.j['skins'])); sk=w.g['skins'][0]; ib=g.acc(sk['inverseBindMatrices']).copy().astype(float)
    for i,n_ in enumerate(jn):
        if n_ in DELTA: M4=ib[i].reshape(4,4).T; M4[:3,3]-=M4[:3,:3]@(DELTA[n_]*1e6/K); ib[i]=M4.T.reshape(-1)
        if lifted(n_): Rl=lift(lifted(n_)).copy(); Rl[:3,3]*=1e6/K; ib[i]=(ib[i].reshape(4,4).T@np.linalg.inv(Rl)).T.reshape(-1)
    for n_ in w.g['nodes']:
        b_=re.sub(r'_0\d+$','',n_.get('name','')).replace('mixamorig:',''); k_=re.sub('^(Left|Right)','',b_)
        if k_ in SCALE and 'translation' in n_: n_['translation']=[x*SCALE[k_] for x in n_['translation']]
        if k_=='Arm': s_=b_[:-3]; off_=np.array([OUTW if s_=='Left' else -OUTW,-DROP,PROTRACTION])*1e6/K; n_['translation']=(np.array(n_['translation'])+ib[ji[s_+'Shoulder']].reshape(4,4).T[:3,:3]@off_).tolist()
    # helper joints that sit in the shoulder and hip and take half of each turn
    for h,b_ in HALF.items():
        k_=ji[b_]; node=sk['joints'][k_]; w.g['nodes'].append(dict(name=h)); w.g['nodes'][node].setdefault('children',[]).append(len(w.g['nodes'])-1); sk['joints'].append(len(w.g['nodes'])-1); ib=np.concatenate([ib,ib[k_:k_+1]]); ji[h]=len(jn); jn.append(h)
    # A belt holster rotates about its actual keeper, lateral to the hip.
    # Rotation about the hip joint would lift the pistol into the carrier.
    swivel=kind in ('flux','flint')
    if swivel:
        hip=ji['Hips']
        inverse=ib[hip].reshape(4,4).T
        pivot=np.array([-.211,1.015,.007])*1e6/K
        offset=inverse[:3,:3]@pivot+inverse[:3,3]
        w.g['nodes'].append(dict(name='Right_Holster',translation=offset.tolist()))
        node=sk['joints'][hip]
        w.g['nodes'][node].setdefault('children',[]).append(len(w.g['nodes'])-1)
        sk['joints'].append(len(w.g['nodes'])-1)
        m=inverse.copy()
        m[:3,3]-=offset
        ib=np.concatenate([ib,m.T.reshape(1,16)])
        ji['Right_Holster']=len(jn)
        jn.append('Right_Holster')
    sk['inverseBindMatrices']=w.acc(ib.astype('f4'),'MAT4')
    # body
    pc=pickle.load(open(f'{WORK}{kind}_mesh.pkl','rb')); V=[];T=[];N_=[];U=[];Wt=[];o=0
    for p in pc:
        full_=np.zeros((len(p['v']),len(jn)))
        if p['jw']: full_[:,:p['jw'][0].shape[1]]=p['jw'][0]
        else:
            for i,b in enumerate(BONES): full_[:,ji[b]]=p['w'][:,i]
        if swivel and p['group'].startswith(('stowed','holster','beltLoop')):
            full_[:,ji['Right_Holster']]=full_[:,ji['Right_Hip_Half']]
            full_[:,ji['Right_Hip_Half']]=0
        V.append(p['v']);T.append(p['t']+o);N_.append(p['n']);U.append(p['px']);Wt.append(full_);o+=len(p['v'])
    V,T,N_,U,Wt=map(np.concatenate,(V,T,N_,U,Wt)); top=np.argsort(-Wt,1)[:,:4]; ww=np.take_along_axis(Wt,top,1); ww/=ww.sum(1,keepdims=True); top[ww<=0]=0; q=quant(ww)
    mp=lambda n: Image.open(f'{WORK}{kind}_{n}.png').convert('RGB')
    fit=lambda im,s: im if im.width==s else im.resize((s,s),Image.LANCZOS)
    c,nm,r=mp('color'),mp('normal'),mp('orm'); orm=w.img(fit(r,size//2),'uniform ORM',86)
    w.g['materials'].append(dict(name='operator',pbrMetallicRoughness=dict(baseColorTexture=w.img(fit(c,size),'uniform color',qc),metallicRoughnessTexture=orm,metallicFactor=1,roughnessFactor=1),normalTexture=w.img(fit(nm,size),'uniform normal',qn),occlusionTexture=orm))
    body=dict(attributes=dict(POSITION=w.acc((V*1e6/K).astype('f4'),'VEC3',mm=True),NORMAL=w.acc(N_.astype('f4'),'VEC3'),TEXCOORD_0=w.acc(U.astype('f4'),'VEC2'),JOINTS_0=w.acc(top.astype('u1'),'VEC4'),WEIGHTS_0=w.acc(q,'VEC4',norm=True)),indices=w.acc(T.reshape(-1).astype('u2'),'SCALAR'),material=0); assert len(V)<65536
    # Only the actual textile panels receive ripstop. The packed channels
    # separate cloth, glove leather, exposed skin and glass on a shared atlas.
    flags=[]
    for p in pc:
        fabric=p['surface'] in ('cloth','webbing','cordura','knit','velcro','mesh')
        glove=p['group'].startswith('glove')
        mask=np.tile([fabric,glove,0,p['surface']=='glass'],(len(p['v']),1)).astype(float)
        if glove and kind=='gray':
            # Leave two phalanges bare on the supporting hand and trigger
            # finger, following the original skin clusters across UV splits.
            weights,names=p['jw']
            finger=[bool(re.fullmatch(r'LeftHand(Index|Middle|Ring|Pinky)[23]|RightHandIndex[23]',n))
                    for n in names]
            mask[:,2]=weights[:,finger].sum(1).clip(0,1)
        flags.append(mask)
    tags=np.rint(np.concatenate(flags)*255).astype('u1')
    body['attributes']['_TAILOR']=w.acc(tags,'VEC4',norm=True)
    # Distance from knee joint to the compressed fabric / pad in a
    # supported kneel. The unarmoured suits sit closer to the ground.
    body['extras']={'contacts': {s:support_points(pc,ib,ji,s) for s in ('Left','Right')},
                    'kneeHeight':knee_support(V,top,q,ib,ji),
                    'leftKneeHeight':knee_support(V,top,q,ib,ji,'Left')}
    stowed=sum(3*len(p['t']) for p in pc if p['group'].startswith('stowed'))
    if stowed:
        assert pc[-1]['group'].startswith('stowed')
        body['extras']['stowedIndices']=stowed
    # head
    prims=[body]; keyed=[]; tris=len(T); rig=[m for m in g.j['meshes']]
    for p in P:
        if p['name'] in('Body.001','Balaclava','Neck knit'): continue
        keep=np.ones(len(p['tri']),bool)
        if p['name']=='HeadGear.001' and kind!='flint':
            c_=comps(p); drop=[i for i in np.unique(c_) if (p['pos'][c_==i][:,1].min()>1.8525) and p['pos'][c_==i][:,2].min()>.143]; keep=~np.isin(c_[p['tri'][:,0]],drop)
        if p['name']=='HeadGear.001' and kind=='gray':
            # Leave the helmet and side rails. The goggle frame replaces
            # the entire NVG bracket, including its rear mounting screws.
            remove=[i for i in np.unique(c_) if (p['pos'][c_==i][:,1].min()>1.795
                    and p['pos'][c_==i][:,2].min()>.089)]
            keep &= ~np.isin(c_[p['tri'][:,0]],remove)
        if p['name']=='HeadGear.001':   # microphone at the corner of the jaw, clear of the mouth
            c_=comps(p); m_=c_==c_[np.argmax(p['pos'][:,2]*(np.abs(p['pos'][:,1]-1.68)<.02))]; A_=p['A']['POSITION']=p['A']['POSITION'].astype(float).copy(); q_=p['pos'][m_]; t_=np.clip((q_[:,2:]-.05)/.10,0,1); k_=1-.32*np.clip((q_[:,2:]-.13)/.03,0,1); c0=np.array([-.005,1.668,.165]); n_=c0+(q_-c0)*k_+t_*[.040,-.020,-.036]; A_[m_]+=(n_-q_)*1e6/K
        if p['name']=='Neck knit': keep=p['pos'][p['tri']][:,:,1].min(1)>1.500
        fz=np.load(f'{WORK}face_{face}.npz')
        if p['name']=='HeadGear.001': keep=keep&~np.isin(comps(p)[p['tri'][:,0]],[47,63,108])
        if p['name']=='Eyelashes.001': p['A']['POSITION']=fz['lash_pos']*1e6/K
        m=copymat(w,g,p['mat'],cache); at,ix,u=geometry(w,p,keep); pr=dict(attributes=at,indices=ix,material=m); tris+=keep.sum(); src=next((r for r in rig if r.get('name')==p['name'] and 'targets' in r['primitives'][0]),None)
        if src:
            dl=[full(g,t['POSITION']) for t in src['primitives'][0]['targets']] if p['name']!='Eyelashes.001' else list(fz['lash_D']*1e6/K)
            if p['name']=='Eyelashes.001' and len(dl)>1:
                src=dict(src,weights=[0.,0.],extras={'targetNames':['Blink','GazeUp']})
            pr['targets']=[dict(POSITION=sparse(w,d[u]*HEAD)) for d in dl]; ps_=[pr]
            if p['name']=='HeadGear.001':
                for part in('Skin','Eyes'):
                    q_={k:fz[part+'_'+k] for k in('tri','uv','pos','nor','D','color','normal','orm')}; A2=dict(p['A']); A2['POSITION']=q_['pos']*1e6/K; A2['NORMAL']=q_['nor']; A2['TEXCOORD_0']=q_['uv']
                    if part=='Eyes': A2.pop('COLOR_0',None)
                    at,ix,u=geometry(w,dict(tri=q_['tri'],A=A2),np.ones(len(q_['tri']),bool)); mp_=lambda n: Image.fromarray(q_[n]); half_=lambda im: im.resize((im.width//2,im.height//2),Image.LANCZOS) if part=='Skin' else im
                    o2=w.img(half_(mp_('orm')),part+' ORM',86); w.g['materials'].append(dict(name=part,pbrMetallicRoughness=dict(baseColorTexture=w.img(half_(mp_('color')),part+' color',92),metallicRoughnessTexture=o2,metallicFactor=0,roughnessFactor=1),normalTexture=w.img(half_(mp_('normal')),part+' normal',92),occlusionTexture=o2))
                    ps_.append(dict(attributes=at,indices=ix,material=len(w.g['materials'])-1,targets=[dict(POSITION=sparse(w,d[u]*1e6/K*HEAD)) for d in q_['D']])); tris+=len(q_['tri'])
            keyed.append(dict(name=p['name'],primitives=ps_,weights=src['weights'],extras=src['extras']))
        else: prims.append(pr)
    # the balaclava drawn for the sheets, down into the collar
    z=np.load(WORK+'hood.npz'); jj=np.zeros((len(z['pos']),4),'u1'); jj[:,:3]=[ji['Head'],ji['Neck'],ji['Spine2']]; ww_=np.c_[z['W'],np.zeros(len(z['pos']))]
    if kind=='rook': hm=lambda n: Image.open(f'{WORK}hood_{n}.png').convert('RGB'); ho=w.img(hm('orm'),'hood ORM',86); w.g['materials'].append(dict(name='Hood',pbrMetallicRoughness=dict(baseColorTexture=w.img(hm('color'),'hood color',88),metallicRoughnessTexture=ho,metallicFactor=0,roughnessFactor=1),normalTexture=w.img(hm('normal'),'hood normal',90),occlusionTexture=ho))
    else: w.g['materials'].append(dict(name='Hood'))
    at=dict(POSITION=w.acc((z['pos']*1e6/K).astype('f4'),'VEC3',mm=True),NORMAL=w.acc(z['n'].astype('f4'),'VEC3'),TEXCOORD_0=w.acc(z['uv'].astype('f4'),'VEC2'),JOINTS_0=w.acc(jj,'VEC4'),WEIGHTS_0=w.acc(quant(ww_),'VEC4',norm=True)); prims.append(dict(attributes=at,indices=w.acc(z['tri'].reshape(-1).astype('u2'),'SCALAR'),material=len(w.g['materials'])-1)); tris+=len(z['tri'])
    if kind not in ('flint','gray'):
        p=next(q for q in P2 if q['name']=='night vis goggles'); m=copymat(w,g2,p['mat'],cache); at,ix,u=geometry(w,p,np.ones(len(p['tri']),bool),shift=(0.0,.010,.004)); prims.append(dict(attributes=at,indices=ix,material=m)); tris+=len(p['tri'])
    w.g['meshes']=[dict(name=kind,primitives=prims),*keyed]
    base=next(i for i,n in enumerate(w.g['nodes']) if n.get('mesh')==0 and 'skin' in n); k=1
    for n in w.g['nodes']:
        if 'mesh' in n and n is not w.g['nodes'][base]: n['mesh']=next(i for i,x in enumerate(w.g['meshes']) if n['name'].startswith(x['name']))
    target=outfit_dir(kind, OUT)
    target.mkdir(exist_ok=True)
    w.save(target / f'{kind}.glb'); print(kind,'triangles',tris)
    l=W()
    l.g['scenes']=[{}]
    l.g['scene']=0
    def detail(name,color,normal,orm,metal,quality):
        packed=l.img(orm,name+' ORM',90)
        pbr=dict(baseColorTexture=l.img(color,name+' color',quality),
                 metallicRoughnessTexture=packed,metallicFactor=metal,roughnessFactor=1)
        l.g['materials'].append(dict(name=name,pbrMetallicRoughness=pbr,
            normalTexture=l.img(normal,name+' normal',quality),occlusionTexture=packed))
    detail('operator',c,nm,fit(r,min(2048,r.width)),1,91)
    from glb import Glb
    h=Glb(OUT+'swat-remastered-lobby.glb'); copymat(l,h,next(m for m in h.j['materials'] if m['name']=='HeadGear.001'),{})
    with np.load(f'{WORK}face_{face}.npz') as fz:
        detail('Skin',*(Image.fromarray(fz['Skin_'+k]) for k in ('color','normal','orm')),0,92)
    l.save(target / f'{kind}-lobby.glb')
if __name__=='__main__':
    for k in sys.argv[1:]: pack(k)
