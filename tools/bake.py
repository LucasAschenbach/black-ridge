"""Run BAKE=1 node tools/survey.mjs export against Vite, then blender -b --factory-startup --python tools/bake.py."""
from math import sin, cos, sqrt
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import json
from pathlib import Path

scene = json.loads(Path('/tmp/black-ridge.json').read_text())
sun = Vector(scene['sun'])
data = scene['triangles']
points = [data[i:i+3] for i in range(0, len(data), 3)]
faces = [(i, i+1, i+2) for i in range(0, len(points), 3)]
# Proxies for instanced props. Structural meshes are already in the triangle set.
for block in scene['blocks']:
    x,z,w,d,h = (block[k] for k in ('x','z','w','d','h'))
    if not (.65 < h < 3 and .24 < min(w,d) and max(w,d)<3):
        continue
    start = len(points)
    points.extend((x+i*w,j*h,z+k*d) for j in (0,1) for i,k in ((1,1),(-1,1),(-1,-1),(1,-1)))
    for a,b,c,e in ((4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)):
        faces.extend([(start+a,start+b,start+c),(start+c,start+e,start+a)])
cast = BVHTree.FromPolygons(points,faces,all_triangles=True).ray_cast
rays = []
for i in range(48):
    y = (i+.5)/24-1
    r = sqrt(1-y*y)
    rays.append(Vector((r*cos(i*2.399963), y, r*sin(i*2.399963))))
volume = bytearray()
for z in range(100):
    for y in range(24):
        for x in range(100):
            p = Vector((x*.5-21.75, y*.5+.25, z*.5-24.75))
            sky = bounce = occlusion = 0
            for direction in rays:
                hit,n,_,dist = cast(p,direction,42)
                if hit is None:
                    sky += direction.y > 0
                    continue
                occlusion += max(0,1-dist/2)
                if n.dot(direction)>0:
                    n.negate()
                cosine = n.dot(sun)
                if cosine>0 and cast(hit+n*.015,sun,55)[0] is None:
                    bounce += cosine/(1+.018*dist*dist)
            volume.extend((round(255*sky/24), min(255,round(255*bounce/14)),
                           round(255*occlusion/48),255 if cast(p,sun,55)[0] is None else 0))
Path('/tmp/lighting.bin').write_bytes(volume)
print(len(volume), 'bytes baked')
