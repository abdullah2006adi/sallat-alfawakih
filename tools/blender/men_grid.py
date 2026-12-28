"""صورة أمامية متعامدة لجزء من المجسم، بلونه الخام وبالإضاءة، لقراءة الإحداثيات منها.
blender ... --python tools/blender/men_grid.py -- <in.glb> <out_prefix> <cx> <cz> <span> [yaw]
الإحداثيات بوحدة طول المجسم (0..1)، والأفقي x في glTF، والرأسي y في glTF.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from common import ARGS, join, load_glb, reset, shoot, studio  # noqa: E402

src, out = ARGS[0], os.path.abspath(ARGS[1])
cx, cz, span = (float(a) for a in ARGS[2:5])
yaw = math.radians(float(ARGS[5])) if len(ARGS) > 5 else 0.0
s = reset()
s.cycles.samples = 16
studio(2.2, 0.9)
o = join(load_glb(src), "m")
shoot(out + "-lit.png", (cx, 0, cz), 3, yaw, 0, (1000, 1000), ortho=span)
for m in o.data.materials:
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    e = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(b.inputs["Base Color"].links[0].from_socket, e.inputs[0])
    nt.links.new(e.outputs[0], next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL").inputs[0])
s.cycles.samples = 4
s.cycles.use_denoising = False
shoot(out + "-flat.png", (cx, 0, cz), 3, yaw, 0, (1000, 1000), ortho=span)
