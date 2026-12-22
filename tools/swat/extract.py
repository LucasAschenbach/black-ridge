"""Extract a character from either unpacked operator archive (Blender 4.0).

blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
  -P tools/swat/extract.py -- "source/swat.blend" swat.npz

For Remastered, use "source/swat lp.fbx". Pass the NPZ and unpacked textures
directory to pack.py. Only geometry bound to the rig and the two insignia are
included in the game asset.
"""

import sys
from pathlib import Path

import bpy
import numpy as np

source, output = map(Path, sys.argv[sys.argv.index("--") + 1 :])
if source.suffix.lower() == ".blend":
    bpy.ops.wm.open_mainfile(filepath=str(source.resolve()), use_scripts=False)
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(source.resolve()))

objects = list(bpy.context.scene.objects)
arm = next(o for o in objects if o.type == "ARMATURE")
bones = list(arm.data.bones)
names = [b.name for b in bones]
heads = [arm.matrix_world @ b.head_local for b in bones]
patches = {"Plane": "mixamorig:Spine2", "Circle": "mixamorig:RightArm"}
positions, weights, joints, indices, uvs, normals, materials = (
    [],
    [],
    [],
    [],
    [],
    [],
    [],
)
for obj in objects:
    if obj.type != "MESH":
        continue
    patch = patches.get(obj.name)
    if not obj.vertex_groups and not patch:
        continue  # Both sources ship with an unskinned display weapon.
    mesh = obj.data
    world = obj.matrix_world.copy()
    if patch:
        # The detached insignia were placed in the photographed pose.
        posed = arm.matrix_world @ arm.pose.bones[patch].matrix
        rest = arm.matrix_world @ arm.data.bones[patch].matrix_local
        world = rest @ posed.inverted() @ world
    normal_matrix = world.to_3x3().inverted().transposed()
    base = len(positions)
    for vertex in mesh.vertices:
        positions.append(tuple(world @ vertex.co))
        influences = [
            (names.index(obj.vertex_groups[g.group].name), g.weight)
            for g in vertex.groups
            if g.weight > 0 and obj.vertex_groups[g.group].name in names
        ]
        if patch:
            influences = [(names.index(patch), 1.0)]
        influences.sort(key=lambda item: -item[1])
        influences = influences[:4] or [(names.index("mixamorig:Hips"), 1.0)]
        influences.extend([(0, 0.0)] * (4 - len(influences)))
        joints.append([j for j, _ in influences])
        weights.append([w for _, w in influences])
    mesh.calc_loop_triangles()
    mesh.calc_normals_split()
    layer = mesh.uv_layers.active.data
    for tri in mesh.loop_triangles:
        materials.append(mesh.materials[tri.material_index].name)
        indices.append([base + v for v in tri.vertices])
        for loop in tri.loops:
            normals.append(
                tuple((normal_matrix @ mesh.loops[loop].normal).normalized())
            )
            u, v = layer[loop].uv
            uvs.append((u, 1 - v))
np.savez(
    output,
    positions=positions,
    joints=joints,
    weights=weights,
    triangles=indices,
    uv=uvs,
    normals=normals,
    materials=materials,
    names=names,
    heads=heads,
)
print(f"Extracted {len(positions)} vertices and {len(indices)} triangles")
