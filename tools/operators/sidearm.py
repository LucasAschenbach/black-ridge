"""Bake the equipped pistol's exposed grip and slide into the character atlas."""
import subprocess
import numpy as np
from glb import Glb
from paths import ROOT

# The project already ships Three's Meshopt decoder. Use the same one as
# GLTFLoader during the bake, then read the uncompressed accessors normally.
DECODER = """
import { readFileSync } from 'node:fs';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
const glb = readFileSync(process.argv[1]);
const end = 20 + glb.readUInt32LE(12);
const json = JSON.parse(glb.toString('utf8', 20, end));
const bin = glb.subarray(end + 8);
await MeshoptDecoder.ready;
for (const view of json.bufferViews) {
  const d = view.extensions?.EXT_meshopt_compression;
  if (!d) continue;
  const data = new Uint8Array(view.byteLength);
  const source = bin.subarray(d.byteOffset || 0, (d.byteOffset || 0) + d.byteLength);
  MeshoptDecoder.decodeGltfBuffer(data, d.count, d.byteStride, source, d.mode, d.filter);
  process.stdout.write(data);
}
"""


def parts(art):
    file=ROOT/'public'/'view'/f'{art}.glb'
    g=Glb(file)
    raw=subprocess.check_output(['node','--input-type=module','-e',DECODER,str(file)],cwd=ROOT)
    start=len(g.b)
    g.b+=raw
    for v in g.j['bufferViews']:
        if 'EXT_meshopt_compression' in v.get('extensions',{}):
            v['byteOffset']=start
            start+=v['byteLength']
    nodes=g.j['nodes']
    world=g.world()
    gun=next(i for i,n in enumerate(nodes) if n['name'].startswith('Gun_'))
    root=np.linalg.inv(world[gun])
    def collect(i):
        n=nodes[i]
        if 'mesh' in n:
            transform=root@world[i]
            for p in g.j['meshes'][n['mesh']]['primitives']:
                attr=p['attributes']
                pos=g.acc(attr['POSITION']).astype(float)
                v=(pos@transform[:3,:3].T+transform[:3,3])*.56/1.035
                norm=g.acc(attr['NORMAL']).astype(float)@transform[:3,:3].T
                norm/=np.linalg.norm(norm,axis=1,keepdims=True).clip(1.e-9)
                yield dict(v=v[:,[1,2,0]],n=norm[:,[1,2,0]],
                           uv=g.acc(attr['TEXCOORD_0']).astype(float),
                           t=g.acc(p['indices']).reshape(-1,3).astype(int),
                           mat=g.j['materials'][p['material']],g=g)
        for j in n.get('children',[]): yield from collect(j)
    return list(collect(gun))



def stow(kind, mount):
    """Use one chart per source material. Omit the barrel hidden in the cup."""
    if kind=='vale':
        return
    groups={}
    for d in parts('onyx' if kind=='rook' else 'kestrel'):
        groups.setdefault(d['mat']['name'],[]).append(d)
    for i,group in enumerate(groups.values()):
        t=[]
        start=0
        for d in group:
            t.append(d['t']+start)
            start+=len(d['v'])
        v,n,uv=(np.concatenate([d[k] for d in group]) for k in ('v','n','uv'))
        t=np.concatenate(t)
        keep=v[t,1].max(1)>-.017
        u,index=np.unique(t[keep],return_inverse=True)
        rot=mount(np.eye(3))-mount(np.zeros((1,3)))
        yield 'stowed'+str(i),dict(v=mount(v[u]-[.033,.003,0.]),n=n[u]@rot,uv=uv[u],
                                    t=index.reshape(-1,3),source=np.arange(len(u)),
                                    mat=group[0]['mat'],g=group[0]['g'])
