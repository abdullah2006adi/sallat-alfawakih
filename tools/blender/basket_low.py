"""النسخة الخفيفة من اليد: تبسيط، وفرد جديد، وخَبز اللون والاتجاهات من مجسم Tripo.

blender ... --python basket_low.py -- <مجلد tools/blender> <مجلد work/props/basket> [عدد المثلثات]
الخرج: arm_low.npz وskin_albedo_raw.png وskin_normal.png
"""
import heapq
import os
import subprocess
import sys

sys.path.insert(0, sys.argv[sys.argv.index("--") + 1])
import bmesh
import bpy
import numpy as np
from mathutils import Vector

import basket_common as B
from common import ARGS, bake, decimate, join, low_material, new_image, reset, save_image, select, tris

PY = r"D:\UnrealProjects\FruitBasket_Tools\venv\Scripts\python.exe"
d = ARGS[1]
TARGET = int(ARGS[2]) if len(ARGS) > 2 else 3500
THUMB = 0.068  # طول جزيرة الإبهام من طرفه
SPLIT = 0.13  # بعد الرسغ بهذا القدر تبدأ جزيرة الساعد، وكثافتها أقل
reset()
a = np.load(f"{d}/arm_high.npz")
high = B.mesh_from("high", a["P"], a["F"], a["UV"].reshape(-1, 2))
B.pbr(high, "src", f"{d}/tripo_img0.png", f"{d}/tripo_img2.png", 0.6)

low = high.copy(); low.data = high.data.copy(); low.name = "low"; bpy.context.collection.objects.link(low)
low.data.uv_layers.remove(low.data.uv_layers[0])
wrist = Vector(B.to_blender(a["wrist"])); arm = Vector(B.to_blender(a["arm"])).normalized()
D = a["D"]
# الساعد أملس فيكفيه القليل، والأصابع تحتفظ بتفاصيلها
g = low.vertex_groups.new(name="dec")
w = 0.12 + 0.88 * np.clip((D - 0.02) / 0.10, 0, 1)  # الوزن صفر يمنع التبسيط كله
for i, x in enumerate(w):
    g.add([i], float(x), "REPLACE")
decimate(low, TARGET, "dec", 0.35)
low.vertex_groups.clear()
select(low)
print("LOW", tris(low))

bm = bmesh.new(); bm.from_mesh(low.data)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.verts.ensure_lookup_table(); bm.edges.ensure_lookup_table(); bm.faces.ensure_lookup_table()
along = lambda p: (p - wrist).dot(arm)
bverts = [v for v in bm.verts if v.is_boundary]

# خط الفتح تحت الساعد، حيث لا يصل نظر اللاعب
side = arm.cross(Vector((0, 0, 1))).normalized(); down = side.cross(arm).normalized()
if down.z > 0:
    down = -down
start = max((v for v in bverts if along(v.co) < 0.2), key=lambda v: along(v.co) + 0.3 * (v.co - wrist).dot(down))
tip = max((v for v in bverts if along(v.co) > 0.2), key=lambda v: (v.co - wrist).dot(down))
dist = {start: 0.0}; prev = {}; heap = [(0.0, start.index)]
while heap:
    c, i = heapq.heappop(heap); v = bm.verts[i]
    if c > dist[v]:
        continue
    if v == tip:
        break
    for e in v.link_edges:
        o = e.other_vert(v); m = (o.co + v.co) / 2 - wrist
        r = m - arm * m.dot(arm)
        off = 1 - r.normalized().dot(down) if r.length > 1e-6 else 0
        nc = c + e.calc_length() * (1 + 14 * off)
        if nc < dist.get(o, 1e9):
            dist[o] = nc; prev[o] = (v, e); heapq.heappush(heap, (nc, o.index))
v = tip; k = 0
while v != start:
    v, e = prev[v]; e.seam = True; k += 1
# الإبهام أقرب ما يراه اللاعب من يده، فله جزيرة وحده بكثافة أعلى
top = max((v for v in bm.verts if along(v.co) < -0.03), key=lambda v: v.co.z)
gd = {top: 0.0}; heap = [(0.0, top.index)]
while heap:
    c, i = heapq.heappop(heap); v = bm.verts[i]
    if c > gd[v] or c > 0.12:
        continue
    for e in v.link_edges:
        o = e.other_vert(v); nc = c + e.calc_length()
        if nc < gd.get(o, 1e9):
            gd[o] = nc; heapq.heappush(heap, (nc, o.index))
part = {}
for f in bm.faces:
    m = sum(gd.get(v, 1.0) for v in f.verts) / 3
    part[f] = 2 if along(f.calc_center_median()) > SPLIT else (1 if m < THUMB else 0)
for e in bm.edges:
    if len(e.link_faces) == 2 and part[e.link_faces[0]] != part[e.link_faces[1]]:
        e.seam = True
th = [f for f in bm.faces if part[f] == 1]
print("THUMB faces", len(th), "open edges", sum(1 for f in th for e in f.edges if e.is_boundary), "tip", tuple(round(x, 3) for x in top.co))
PART = [part[f] for f in bm.faces]
print("SEAM", k, "edges; boundary", len(bverts))
bm.to_mesh(low.data); bm.free(); low.data.validate(); low.data.update()
print("STEP mesh", flush=True)
low.data.uv_layers.new(name="UVMap")
for p in low.data.polygons:
    p.use_smooth = True

bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0.01)
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.average_islands_scale()
print("STEP unwrap", flush=True)
bpy.ops.object.mode_set(mode="OBJECT")
# الساعد البعيد بنصف الكثافة
me = low.data; uv = me.uv_layers[0].data
lp = np.repeat(PART, 3)
U = np.empty(len(uv) * 2); uv.foreach_get("uv", U); U = U.reshape(-1, 2)
for k, s in ((1, 1.45), (2, 0.60)):
    U[lp == k] = (U[lp == k] - U[lp == k].mean(0)) * s + U[lp == k].mean(0)
uv.foreach_set("uv", U.ravel())
# موازنة المساحات خارج Blender (uv_relax.py)، ثم الرص هنا
V0 = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", V0)
np.savez(f"{d}/uv0.npz", V=V0.reshape(-1, 3), F=np.array([list(p.vertices) for p in me.polygons]), U=U.reshape(-1, 3, 2), part=np.array(PART), gain=np.array([1.0, 1.45, 0.60]))
subprocess.run([PY, os.path.join(ARGS[0], "uv_relax.py"), f"{d}/uv0.npz"], check=True)
U = np.load(f"{d}/uv0.npz")["U"].reshape(-1, 2); uv = me.uv_layers[0].data; uv.foreach_set("uv", U.ravel())
# الكم جزيرة مستطيلة، تُرسم خامته لاحقاً
z = np.load(f"{d}/sleeve.npz")
sl = B.mesh_from("sleeve", z["P"], z["F"], z["ST"] * np.array([float(z["circ"]), 1.0]) * 0.36 + np.array([U[:, 0].max() + 0.05, 1 - 0.36]))
n_skin = len(me.polygons)
low = join([low, sl], "low"); me = low.data
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.pack_islands(rotate=True, margin=0.008)
bpy.ops.object.mode_set(mode="OBJECT")
me = low.data; uv = me.uv_layers[0].data  # المؤشر القديم يفسد بعد تبديل الوضع
U = np.empty(len(uv) * 2); uv.foreach_get("uv", U); U = U.reshape(-1, 2)
T = U.reshape(-1, 3, 2) if all(len(p.vertices) == 3 for p in me.polygons) else None
area = np.abs(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])).sum() / 2
print("UV used %.0f%%" % (area * 100), U.min(0), U.max(0))

print("STEP pack", flush=True)
low_material(low)
al = new_image("al", 1024); nm = new_image("nm", 1024, (0.5, 0.5, 1, 1), True)
bake(high, low, "albedo", al, 0.004, 0.014, 12, 16); save_image(al, f"{d}/skin_albedo_raw.png")
bake(high, low, "normal", nm, 0.004, 0.014, 12, 16); save_image(nm, f"{d}/skin_normal.png")

V = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", V); V = V.reshape(-1, 3)
NN = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("normal", NN); NN = NN.reshape(-1, 3)
F = np.array([list(p.vertices) for p in me.polygons])
back = lambda p: np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)
ST = np.zeros((len(F), 3, 2)); vs = z["ST"][z["F"]]; ST[n_skin:] = vs
assert np.allclose(back(V)[F[n_skin:]], z["P"][z["F"]], atol=1e-5), "ترتيب الكم تغيّر"
# بعد كل رأس عن خط التلامس مع السلة، لتظليله
bnd = a["P"][a["bnd"]]; bv = back(V); near = np.array([np.sqrt(((bnd - q) ** 2).sum(1).min()) for q in bv])
np.savez(f"{d}/arm_low.npz", near=near, ST=ST, skin=n_skin, P=back(V), N=back(NN), F=F, UV=np.stack([T[..., 0], 1 - T[..., 1]], -1), D=np.array([along(Vector(p)) for p in V]))
print("DONE low", len(F), len(V))
