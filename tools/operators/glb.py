from paths import HERE, RIDGE, WORK, native
import json,struct,io,re,numpy as np
from PIL import Image
CT={5120:'i1',5121:'u1',5122:'<i2',5123:'<u2',5125:'<u4',5126:'<f4'}; NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
class Glb:
    def __init__(s,path):
        b=open(path,'rb').read(); n=struct.unpack('<I',b[12:16])[0]
        s.j=json.loads(b[20:20+n]); s.b=b[28+n:]
    def acc(s,i):
        a=s.j['accessors'][i]; t=np.dtype(CT[a['componentType']]); k=NC[a['type']]
        if 'bufferView' in a:
            v=s.j['bufferViews'][a['bufferView']]; o=v.get('byteOffset',0)+a.get('byteOffset',0); st=v.get('byteStride',0)
            if st and st!=t.itemsize*k:
                r=np.frombuffer(s.b,'u1',st*(a['count']-1)+t.itemsize*k,o)
                r=np.stack([r[q*st:q*st+t.itemsize*k] for q in range(a['count'])]).tobytes(); x=np.frombuffer(r,t).reshape(-1,k)
            else: x=np.frombuffer(s.b,t,a['count']*k,o).reshape(-1,k)
        else: x=np.zeros((a['count'],k),t)
        if a.get('normalized'): x=x/np.iinfo(t).max
        return x
    def img(s,i):
        v=s.j['bufferViews'][s.j['images'][i]['bufferView']]; return Image.open(io.BytesIO(s.b[v.get('byteOffset',0):v.get('byteOffset',0)+v['byteLength']]))
    def teximg(s,t):
        t=s.j['textures'][t['index']]; k=t.get('extensions',{}).get('EXT_texture_webp',t)['source']; return s.img(k)
    def world(s):
        N=s.j['nodes']; W=[None]*len(N)
        def loc(n):
            if 'matrix' in n: return np.array(n['matrix'],float).reshape(4,4).T
            m=np.eye(4); x,y,z,w=n.get('rotation',[0,0,0,1])
            m[:3,:3]=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])@np.diag(n.get('scale',[1,1,1]))
            m[:3,3]=n.get('translation',[0,0,0]); return m
        def go(i,p):
            W[i]=p@loc(N[i]); [go(c,W[i]) for c in N[i].get('children',[])]
        for r in s.j['scenes'][s.j.get('scene',0)]['nodes']: go(r,np.eye(4))
        return W
    def rest(s,bind=False):
        """world-space rest primitives, joint names and world matrices (y up)"""
        W=s.world(); out=[]
        for i,n in enumerate(s.j['nodes']):
            if 'mesh' not in n: continue
            sk=s.j['skins'][n['skin']] if 'skin' in n else None
            for p in s.j['meshes'][n['mesh']]['primitives']:
                A={k:s.acc(v) for k,v in p['attributes'].items()}
                P=np.c_[A['POSITION'].astype(float),np.ones(len(A['POSITION']))]
                if sk:
                    ib=s.acc(sk['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1).astype(float)
                    M=np.stack([W[j] for j in sk['joints']])@ib
                    if bind: M[:]=np.eye(4)
                    M=np.einsum('vk,vkij->vij',A['WEIGHTS_0'].astype(float),M[A['JOINTS_0'].astype(int)])
                else: M=np.repeat(W[i][None],len(P),0)
                q=np.einsum('vij,vj->vi',M,P)[:,:3]
                nr=np.einsum('vij,vj->vi',np.linalg.inv(M[:,:3,:3]).transpose(0,2,1),A['NORMAL'].astype(float)); nr/=np.linalg.norm(nr,axis=1,keepdims=True)+1e-12
                m=s.j['materials'][p['material']] if 'material' in p else {}
                out.append(dict(pos=q,nor=nr,uv=A.get('TEXCOORD_0'),J=A.get('JOINTS_0'),W=A.get('WEIGHTS_0'),A=A,tri=s.acc(p['indices']).reshape(-1,3).astype(int),mat=m,name=m.get('name',s.j['meshes'][n['mesh']].get('name'))))
        J={}
        if s.j.get('skins'):
            for j in s.j['skins'][0]['joints']: J[re.sub(r'_0\d+$','',s.j['nodes'][j]['name']).replace('mixamorig:','')]=W[j]
        if bind and s.j.get('skins'):
            sk=s.j['skins'][0]; ib=s.acc(sk['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1).astype(float)
            for j,m in zip(sk['joints'],np.linalg.inv(ib)): J[re.sub(r'_0\d+$','',s.j['nodes'][j]['name']).replace('mixamorig:','')]=m
        return out,J
