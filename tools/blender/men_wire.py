"""صور فحص للمجسم المخفف: السطح مع خطوط الشبكة.
blender ... --python tools/blender/men_wire.py -- <name> <work_dir>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from common import ARGS, reset, shoot, studio  # noqa: E402

name, work = ARGS[0], os.path.abspath(ARGS[1])
s = reset()
s.cycles.samples = 16
studio(2.4, 0.8)
d = np.load(f"{work}/{name}-low.npz")
V, F = d["V"], d["F"]
me = bpy.data.meshes.new("low")
me.from_pydata([(x, -z, y) for x, y, z in V.tolist()], [], F.tolist())
me.shade_smooth()
o = bpy.data.objects.new("low", me)
bpy.context.collection.objects.link(o)
m = bpy.data.materials.new("m")
m.use_nodes = True
nt = m.node_tree
b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
b.inputs["Roughness"].default_value = 0.9
w = nt.nodes.new("ShaderNodeWireframe")
w.use_pixel_size = True
w.inputs[0].default_value = 0.6
mx = nt.nodes.new("ShaderNodeMix")
mx.data_type = "RGBA"
mx.inputs[6].default_value = (0.62, 0.60, 0.56, 1)
mx.inputs[7].default_value = (0.05, 0.10, 0.25, 1)
nt.links.new(w.outputs[0], mx.inputs[0])
nt.links.new(mx.outputs[2], b.inputs["Base Color"])
me.materials.append(m)
out = f"{work}/w-{name}"
shoot(f"{out}-0.png", (0, 0, 0.5), 3, 0, 0, (700, 1000), ortho=1.04)
shoot(f"{out}-1.png", (0, 0, 0.9), 3, 0.35, 0.05, (700, 500), ortho=0.24)
shoot(f"{out}-2.png", (0.13, 0, 0.44), 3, 0.5, 0.0, (700, 500), ortho=0.2)
shoot(f"{out}-3.png", (0.09, 0, 0.72), 3, 2.6, 0.25, (700, 500), ortho=0.26)
