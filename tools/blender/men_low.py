"""المرحلة 3: يخفف المجسم إلى نحو 20 ألف مثلث، بميزانية مستقلة لكل جزء.
blender ... --python tools/blender/men_low.py -- <name> <work_dir>
الناتج: <name>-low.npz فيه V وF بإحداثيات glTF ووحدة طول المجسم الخام.
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from common import ARGS, reset, select  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

name, work = ARGS[0], os.path.abspath(ARGS[1])
BUDGET = {  # عدد المثلثات لكل جزء
    "youth": {"face": 3000, "head": 2300, "hands": 2700, "feet": 1500, "shoulders": 2600, "rest": 8000},
    "farmer": {"face": 3000, "head": 2300, "hands": 2700, "feet": 1000, "shoulders": 2700, "rest": 8400},
    "elder": {"face": 2900, "head": 2900, "hands": 2700, "feet": 1500, "shoulders": 2500, "rest": 7900},
}[name]
t0 = time.time()
reset()
d = np.load(f"{work}/{name}-high.npz")
fx = np.load(f"{work}/{name}-fix.npz")
V, F, reg = d["V"], d["F"], fx["region"]
x, y, z = V.T
ax = np.abs(x)
part = np.full(len(V), 5, np.int8)  # rest
part[(y > 0.655) & (y < 0.83) & (ax > 0.055)] = 4
part[y < 0.078] = 3
part[y > 0.83] = 1
face = (y > (0.80 if name == "elder" else 0.832)) & (z > 0.010) & (ax < 0.056)
if name == "elder":
    face &= (y < 0.932) & (z > -0.005 + (0.84 - y) * 1.1)
part[face] = 0
part[fx["hand"]] = 2

me = bpy.data.meshes.new("low")
co = np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1).astype(np.float32)
me.vertices.add(len(co))
me.vertices.foreach_set("co", co.ravel())
me.loops.add(F.size)
me.loops.foreach_set("vertex_index", F.ravel())
me.polygons.add(len(F))
me.polygons.foreach_set("loop_start", np.arange(0, F.size, 3, dtype=np.int32))
me.polygons.foreach_set("loop_total", np.full(len(F), 3, np.int32))
me.update()
o = bpy.data.objects.new("low", me)
bpy.context.collection.objects.link(o)
ref = bpy.data.objects.new("ref", me.copy())  # المجسم الدقيق مرجعاً لاتجاه السطح
bpy.context.collection.objects.link(ref)
tree = BVHTree.FromObject(ref, bpy.context.evaluated_depsgraph_get())
for i in range(6):
    g = o.vertex_groups.new(name=f"p{i}")
    ids = np.where(part == i)[0]
    g.add(ids.tolist(), 1.0, "REPLACE")


def counts():
    """عدد المثلثات في كل جزء الآن: المثلث لأول جزء يملك اثنين من رؤوسه."""
    m = o.data
    gi = np.full(len(m.vertices), 5, np.int8)
    for v in m.vertices:
        best = max(v.groups, key=lambda q: q.weight, default=None)
        if best:
            gi[v.index] = best.group
    f = np.empty(len(m.polygons) * 3, np.int32)
    m.polygons.foreach_get("vertices", f)
    f = gi[f.reshape(-1, 3)]
    p = np.where(f[:, 0] == f[:, 1], f[:, 0], np.where(f[:, 1] == f[:, 2], f[:, 1], f[:, 2]))
    return np.bincount(p, minlength=6)


for i, key in ((5, "rest"), (4, "shoulders"), (1, "head"), (0, "face"), (2, "hands"), (3, "feet")):
    for _ in range(3):  # التخفيف داخل قناع لا يصيب العدد من أول مرة تماماً
        c = counts()
        over = int(c[i] - BUDGET[key])
        if over < 40:
            break
        total = int(c.sum())
        select(o)
        m = o.modifiers.new("dec", "DECIMATE")
        m.ratio = (total - over) / total
        m.use_collapse_triangulate = True
        m.vertex_group = f"p{i}"
        m.vertex_group_factor = 1000.0  # ما هو خارج القناع لا يُمس
        bpy.ops.object.modifier_apply(modifier=m.name)

def agree(a, b, c):
    """أكبر توافق بين اتجاه المثلث واتجاه السطح الدقيق حوله. السالب يعني أنه مطوي على ظهره."""
    n = (b.co - a.co).cross(c.co - a.co)
    if n.length < 1e-12:
        return -1.0
    n.normalize()
    p = (a.co + b.co + c.co) / 3
    _, nr, _, dist = tree.find_nearest(p)
    best = n.dot(nr)
    if best < 0.35:
        for h in tree.find_nearest_range(p, dist + 0.0012):
            best = max(best, n.dot(h[1]))
    return best


def unfold(bm):
    """يصلح المثلثات التي طواها التخفيف: بقلب حد مشترك إن نفع، وإلا بدمج أقصر أضلاعها."""
    turned = merged = 0
    for _ in range(10):
        bad = [f for f in bm.faces if agree(*f.verts) < 0.25]
        if not bad:
            break
        for f in bad:
            if not f.is_valid or agree(*f.verts) >= 0.25:
                continue
            best = None
            for l in f.loops:
                e = l.edge
                if len(e.link_faces) != 2:
                    continue
                g = next(q for q in e.link_faces if q is not f)
                a, b, c = l.vert, l.link_loop_next.vert, l.link_loop_prev.vert
                d = next(v for v in g.verts if v is not a and v is not b)
                if d is c or any(q.other_vert(d) is c for q in d.link_edges):
                    continue
                s = min(agree(a, d, c), agree(d, b, c))
                if s > 0.35 and (best is None or s > best[0]):
                    best = (s, e)
            if best and bmesh.utils.edge_rotate(best[1], True):
                turned += 1
                continue
            e = min(f.edges, key=lambda q: q.calc_length())
            v1, v2 = e.verts
            mid = (v1.co + v2.co) / 2
            p, _, _, dist = tree.find_nearest(mid)
            bmesh.ops.pointmerge(bm, verts=[v1, v2], merge_co=p if dist < 0.0025 else mid)
            merged += 1
        seen, twin = {}, set()
        for f in bm.faces:  # وجهان على الرؤوس نفسها: ورقة بلا سماكة
            k = frozenset(id(v) for v in f.verts)
            if k in seen:
                twin |= {f, seen[k]}
            seen[k] = f
        if twin:
            bmesh.ops.delete(bm, geom=list(twin), context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    left = sum(agree(*f.verts) < 0.25 for f in bm.faces)
    print("    unfold", name, "turned", turned, "merged", merged, "left", left, flush=True)


bm = bmesh.new()
bm.from_mesh(o.data)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-5)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
unfold(bm)
for _ in range(3):  # حد يجمع أكثر من مثلثين: تُحذف منه المثلثات الزائدة الأصغر مساحةً
    extra = {f for e in bm.edges if len(e.link_faces) > 2 for f in sorted(e.link_faces, key=lambda q: -q.calc_area())[2:]}
    if not extra:
        break
    bmesh.ops.delete(bm, geom=list(extra), context="FACES")
loops = [e for e in bm.edges if len(e.link_faces) == 1]
if loops:
    bmesh.ops.holes_fill(bm, edges=loops, sides=12)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
# فتات صغير لا يتصل بالجسم إلا بحد معيب: يُحذف
seen, crumbs = set(), []
for f in bm.faces:
    if f in seen:
        continue
    st, c = [f], [f]
    seen.add(f)
    while st:
        for e in st.pop().edges:
            if len(e.link_faces) == 2:
                for w in e.link_faces:
                    if w not in seen:
                        seen.add(w)
                        st.append(w)
                        c.append(w)
    if len(c) < 60:
        crumbs += c
bmesh.ops.delete(bm, geom=crumbs, context="FACES")
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
bm.verts.ensure_lookup_table()
bm.verts.index_update()
bad = [e for e in bm.edges if not e.is_manifold]
P = np.array([v.co for v in bm.verts])
P = np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1)
Q = np.array([[v.index for v in f.verts] for f in bm.faces], np.int32)
# رأس تلتقي عنده مروحتان لا يجمعهما حد يُكرر، فتبقى كل رقعة قرصاً سليماً عند الفرد
E = np.sort(np.concatenate([Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 0]]]), 1)
fid, slot = np.tile(np.arange(len(Q)), 3), np.repeat(np.arange(3), len(Q))
order = np.lexsort((E[:, 1], E[:, 0]))
par = np.arange(Q.size)


def find(a):
    while par[a] != a:
        par[a] = par[par[a]]
        a = par[a]
    return a


i = 0
while i < len(order):
    k = i
    while k < len(order) and (E[order[k]] == E[order[i]]).all():
        k += 1
    if k - i == 2:
        f, g = fid[order[i]], fid[order[i + 1]]
        for v in E[order[i]]:
            par[find(3 * f + int(np.where(Q[f] == v)[0][0]))] = find(3 * g + int(np.where(Q[g] == v)[0][0]))
    i = k
root = np.array([find(a) for a in range(Q.size)])
u, new = np.unique(root, return_inverse=True)
P, Q = P[Q.ravel()[u]], new.reshape(-1, 3).astype(np.int32)
np.savez(f"{work}/{name}-low.npz", V=P, F=Q)
print("LOW", name, f"{time.time() - t0:.1f}s", len(P), "verts", len(Q), "tris", dict(zip(("face", "head", "hands", "feet", "shoulders", "rest"), counts().tolist())), "nonmanifold", len(bad), flush=True)
