"""صور فحص للمجسم الدقيق بعد التنظيف، بألوانه المصححة.
blender ... --python tools/blender/men_view.py -- <name> <src.glb> <work_dir> <out_prefix> [hands|face|body]
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from common import ARGS, load_glb, reset, shoot, studio  # noqa: E402

name, src, work, out = ARGS[0], os.path.abspath(ARGS[1]), os.path.abspath(ARGS[2]), os.path.abspath(ARGS[3])
what = ARGS[4] if len(ARGS) > 4 else "hands"
s = reset()
s.cycles.samples = 20
studio(2.2, 0.9)
tmp = load_glb(src)[0]
mat = tmp.data.materials[0]
img = next(l.from_node for l in mat.node_tree.links if l.to_socket.name == "Base Color").image if False else None
for nd in mat.node_tree.nodes:
    if nd.type == "BSDF_PRINCIPLED":
        k = nd.inputs["Base Color"].links[0].from_node
        while k.type != "TEX_IMAGE":
            k = next(i for i in k.inputs if i.is_linked).links[0].from_node
        img = k.image
bpy.data.objects.remove(tmp)

d = np.load(f"{work}/{name}-high.npz")
fx = np.load(f"{work}/{name}-fix.npz")
V, F, UV = d["V"], d["F"], d["UV"]
me = bpy.data.meshes.new("hi")
co = np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1).astype(np.float32)
me.vertices.add(len(co))
me.vertices.foreach_set("co", co.ravel())
me.loops.add(F.size)
me.loops.foreach_set("vertex_index", F.ravel())
me.polygons.add(len(F))
me.polygons.foreach_set("loop_start", np.arange(0, F.size, 3, dtype=np.int32))
me.polygons.foreach_set("loop_total", np.full(len(F), 3, np.int32))
me.update()
uv = me.uv_layers.new(name="uv")
uv.data.foreach_set("uv", UV.astype(np.float32).ravel())
c = me.color_attributes.new("fix", "FLOAT_COLOR", "POINT")
rgb = fx["col"].astype(np.float64)
lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
c.data.foreach_set("color", np.concatenate([lin, fx["alpha"][:, None]], 1).astype(np.float32).ravel())
me.shade_smooth()
o = bpy.data.objects.new("hi", me)
bpy.context.collection.objects.link(o)
m = bpy.data.materials.new("m")
m.use_nodes = True
nt = m.node_tree
b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
b.inputs["Roughness"].default_value = 0.85
t = nt.nodes.new("ShaderNodeTexImage")
t.image = img
a = nt.nodes.new("ShaderNodeVertexColor")
a.layer_name = "fix"
mx = nt.nodes.new("ShaderNodeMix")
mx.data_type = "RGBA"
nt.links.new(a.outputs["Alpha"], mx.inputs[0])
nt.links.new(t.outputs["Color"], mx.inputs[6])
nt.links.new(a.outputs["Color"], mx.inputs[7])
nt.links.new(mx.outputs[2], b.inputs["Base Color"])
me.materials.append(m)

pi = math.pi
views = {
    "hands": [((q * 0.15, 0, 0.44), yaw, 0.17) for q in (1, -1) for yaw in (0, pi, q * pi / 2, -q * 0.9)],
    "face": [((0, 0, 0.9), 0, 0.15), ((0, 0, 0.9), 0.6, 0.15), ((0, 0, 0.9), -0.6, 0.15), ((0, 0, 0.9), pi, 0.22)],
    "body": [((0, 0, 0.5), 0, 1.06), ((0, 0, 0.5), pi, 1.06), ((0, 0, 0.5), 0.7, 1.06), ((0, 0, 0.05), 0.5, 0.36)],
}[what]
for i, (tg, yaw, span) in enumerate(views):
    if what == "hands":  # نخفي الجسم في اللقطة الداخلية لنرى باطن اليد
        pass
    shoot(f"{out}-{i}.png", tg, 3, yaw, 0.02, (460, 460), ortho=span)
