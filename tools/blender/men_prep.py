"""المرحلة 1: ينظف المجسم الدقيق: يفصل الأكمام عن الجذع حتى الإبط، ويقص الزوائد حول اليدين، ويلين ملامح الوجه.
blender ... --python tools/blender/men_prep.py -- <youth|farmer|elder> <src.glb> <work_dir>
الناتج: <work_dir>/<name>-high.npz (بإحداثيات glTF ووحدة طول المجسم الخام) و<name>-high.blend
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from common import ARGS, join, load_glb, reset, select  # noqa: E402
from men_data import ARMPIT, BEARD, FACE, PLATE, SLEEVE, SLIT, WEB, beard_plane  # noqa: E402

name, src, work = ARGS[0], os.path.abspath(ARGS[1]), os.path.abspath(ARGS[2])
t0 = time.time()


def log(*a):
    print("PREP", name, f"{time.time() - t0:.1f}s", *a, flush=True)


def tube(rings, step=0.0032):
    """جسم مغلق من مقاطع رباعية متتالية [(x, y, z) × 4]، بوجوه صغيرة متساوية تقريباً."""
    bm = bmesh.new()
    vs = [[bm.verts.new((x, -z, y)) for x, y, z in r] for r in rings]
    for a, b in zip(vs, vs[1:]):
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(vs[0][::-1])
    bm.faces.new(vs[-1])
    for _ in range(7):
        long = [e for e in bm.edges if e.calc_length() > step * 1.5]
        if not long:
            break
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def sheet(rows, ny=30, nx=26):
    """لوح رقيق منحنٍ يتبع مقدمة الرقبة ويخرج طرفاه عند خط الفك."""
    bm = bmesh.new()
    g = []
    for s in (-1, 1):
        for y in np.linspace(rows[0][0], rows[-1][0], ny):
            _, X = beard_plane(rows, 0.0, y)
            h = float(np.interp(y, [r[0] for r in rows], [r[4] for r in rows]))
            for u in np.linspace(-1, 1, nx):
                z = float(beard_plane(rows, u * X, y)[0]) + s * h
                g.append(bm.verts.new((u * X, -z, y)))
    at = lambda s, j, i: g[(s * ny + j) * nx + i]  # noqa: E731
    for j in range(ny - 1):
        for i in range(nx - 1):
            for s in (0, 1):
                bm.faces.new((at(s, j, i), at(s, j, i + 1), at(s, j + 1, i + 1), at(s, j + 1, i)))
        for i in (0, nx - 1):
            bm.faces.new((at(0, j, i), at(0, j + 1, i), at(1, j + 1, i), at(1, j, i)))
    for i in range(nx - 1):
        for j in (0, ny - 1):
            bm.faces.new((at(0, j, i), at(0, j, i + 1), at(1, j, i + 1), at(1, j, i)))
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def interp(rows, y):
    ys = [r[0] for r in rows]
    return [float(np.interp(y, ys, [r[k] for r in rows])) for k in range(1, len(rows[0]))]


def sleeve_rings(rows, top, half):
    out = []
    y0 = rows[0][0]
    for y in np.concatenate([np.linspace(y0, top - 0.006, 40), top - 0.006 * (1 - np.sin(np.linspace(0.15, 1, 6) * np.pi / 2))]):
        xb, zb, xf, zf = interp(rows, y)
        u = (y - y0) / (top - y0)
        t = half * (1 - 0.45 * u)
        if y > top - 0.006:  # قمة مستديرة عند الإبط
            t *= max(0.12, np.sqrt(max(0.0, 1 - ((y - (top - 0.006)) / 0.006) ** 2)))
        k = (xf - xb) / (zf - zb)
        z0, z1 = zb - 0.03, zf + 0.03
        a, b = xb + k * (z0 - zb), xb + k * (z1 - zb)
        out.append([(a - t, y, z0), (a + t, y, z0), (b + t, y, z1), (b - t, y, z1)])
    return out


def web_rings(rows):
    out = []
    for y in np.linspace(rows[0][0], rows[-1][0], 24):
        xi, xo, zb, zf = interp(rows, y)
        lo, hi = min(xi, xo), max(xi, xo)
        out.append([(lo, y, zb), (hi, y, zb), (hi, y, zf), (lo, y, zf)])
    return out


reset()
o = join(load_glb(src), name)
bm = bmesh.new()
bm.from_mesh(o.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
bm.to_mesh(o.data)
bm.free()
log("loaded", len(o.data.vertices))

cut_mats = [bpy.data.materials.new("cut_sleeve"), bpy.data.materials.new("cut_web"), bpy.data.materials.new("cut_neck")]
cutters = []
for side in "LR":
    cutters.append((tube(sleeve_rings(SLEEVE[name][side], ARMPIT[name], SLIT[name])), 0))
for rows in WEB[name]:
    cutters.append((tube(web_rings(rows)), 1))
for y0, y1, q in PLATE.get(name, []):
    cutters.append((tube([[(x, y, z) for x, z in q] for y in np.linspace(y0, y1, 4)]), 1))
if name in BEARD:
    cutters.append((sheet(BEARD[name]), 2))
objs = []
for i, (b, m) in enumerate(cutters):
    me = bpy.data.meshes.new(f"cut{i}")
    b.to_mesh(me)
    b.free()
    me.materials.append(cut_mats[m])
    c = bpy.data.objects.new(f"cut{i}", me)
    bpy.context.collection.objects.link(c)
    objs.append(c)
for c in objs:
    m = o.modifiers.new("b", "BOOLEAN")
    m.operation = "DIFFERENCE"
    m.solver = "EXACT"
    m.object = c
    m.material_mode = "TRANSFER"
    select(o)
    bpy.ops.object.modifier_apply(modifier=m.name)
    log("cut", c.name, len(o.data.polygons), [x.name for x in o.data.materials])
for c in objs:
    bpy.data.objects.remove(c)

slots = [m.name for m in o.data.materials]
bm = bmesh.new()
bm.from_mesh(o.data)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5)
bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
bm.verts.ensure_lookup_table()
bm.verts.index_update()
kind = lambda f: {"cut_sleeve": 1, "cut_web": 2, "cut_neck": 3}.get(slots[f.material_index], 0)  # noqa: E731
flag = np.zeros(len(bm.verts), np.int8)
for f in bm.faces:
    k = kind(f)
    if k:
        for v in f.verts:
            flag[v.index] = max(flag[v.index], k)

# أجزاء معلقة صغيرة قد تنفصل بعد القص
seen = np.zeros(len(bm.verts), bool)
parts = []
for v in bm.verts:
    if seen[v.index]:
        continue
    st, c = [v], []
    seen[v.index] = True
    while st:
        a = st.pop()
        c.append(a)
        for e in a.link_edges:
            b = e.other_vert(a)
            if not seen[b.index]:
                seen[b.index] = True
                st.append(b)
    parts.append(c)
parts.sort(key=len, reverse=True)
log("parts", [len(p) for p in parts[:8]])
flags = {v: flag[v.index] for v in bm.verts if flag[v.index]}
kill = [v for p in parts[1:] for v in p]
if kill:
    for v in kill:
        flags.pop(v, None)
    bmesh.ops.delete(bm, geom=kill, context="VERTS")
bm.verts.ensure_lookup_table()
bm.verts.index_update()


def rings(seeds, n):
    cur, allv = set(seeds), set(seeds)
    out = {v: 0 for v in seeds}
    for i in range(1, n + 1):
        nxt = set()
        for v in cur:
            for e in v.link_edges:
                w = e.other_vert(v)
                if w not in allv:
                    allv.add(w)
                    nxt.add(w)
                    out[w] = i
        cur = nxt
    return out


def relax(verts, iters, factor=0.5):
    """تنعيم لابلاسي موزون: القيمة 1 حرة تماماً، و0 ثابتة."""
    items = [(v, w, [e.other_vert(v) for e in v.link_edges]) for v, w in verts.items() if w > 0]
    for _ in range(iters):
        new = []
        for v, w, nb in items:
            c = nb[0].co.copy()
            for q in nb[1:]:
                c += q.co
            new.append(v.co.lerp(c / len(nb), factor * w))
        for (v, _, _), c in zip(items, new):
            v.co = c


sleeve = [v for v, k in flags.items() if k == 1]
web = [v for v, k in flags.items() if k == 2]

# باطن الكم يصير محدباً بدل أن يبقى مسطحاً: يدخل قليلاً في الجذع وهو مخفي في وضع الراحة، ويظهر مستديراً عند رفع الذراع
top = ARMPIT[name]
for v in sleeve:
    y, z = v.co.z, -v.co.y
    xb, zb, xf, zf = interp(SLEEVE[name]["L" if v.co.x > 0 else "R"], y)
    centre = xb + (xf - xb) * (z - zb) / (zf - zb)
    if abs(v.co.x) < abs(centre):
        continue
    u = max(0.0, 1 - ((z - (zb + zf) / 2) / max(0.02, (zf - zb) / 2)) ** 2)
    ramp = min(1.0, max(0.0, (top - 0.004 - y) / 0.035)) * min(1.0, max(0.0, (y - 0.585) / 0.03))
    v.co.x -= (1 if v.co.x > 0 else -1) * 0.0125 * u ** 0.7 * ramp * ramp * (3 - 2 * ramp)
r = rings(sleeve, 7)
relax({v: 1 - d / 8 for v, d in r.items()}, 14)
if web:
    n = 14 if name == "elder" else 6
    r = rings(web, n)
    relax({v: 1 - d / (n + 1) for v, d in r.items()}, 90 if name == "elder" else 22)
neck = [v for v, k in flags.items() if k == 3]
if neck:
    r = rings(neck, 2)
    relax({v: 1 - d / 3 for v, d in r.items()}, 8)
log("relaxed", len(sleeve), len(web), len(neck))

# ابتسامة خفيفة وحاجبان مرتخيان: إزاحة موضعية ناعمة على مقدمة الوجه وحدها
F = FACE[name]
mx, my = F["mouth"]
bx, by = F["brow"]
fx = max(v.co.y * -1 for v in bm.verts if abs(v.co.x) < 0.01 and abs(v.co.z - my) < 0.02)
for v in bm.verts:
    x, y, z = v.co.x, v.co.z, -v.co.y
    if y < my - 0.05 or y > by + 0.03 or z < fx - 0.06 or abs(x) > 0.05:
        continue
    s = 1 if x > 0 else -1
    ax = abs(x)
    front = min(1.0, max(0.0, (z - (fx - 0.06)) / 0.03))
    g = np.exp(-(((ax - mx) / 0.0095) ** 2 + ((y - my) / 0.0085) ** 2)) * front
    ch = np.exp(-(((ax - mx * 1.35) / 0.012) ** 2 + ((y - my - 0.017) / 0.011) ** 2)) * front  # الخد يرتفع قليلاً
    br = (F["raise"][0] * np.exp(-(((ax - 0.0195) / 0.016) ** 2 + ((y - by) / 0.0085) ** 2)) + F["raise"][1] * np.exp(-(((ax - bx * 0.8) / 0.0085) ** 2 + ((y - by) / 0.0075) ** 2))) * front
    v.co.x += s * F["lift"][0] * g
    v.co.z += F["lift"][1] * g + F["lift"][1] * 0.28 * ch + br
    v.co.y -= 0.0012 * ch

uvl = bm.loops.layers.uv.active
bm.faces.ensure_lookup_table()
bm.verts.ensure_lookup_table()
bm.verts.index_update()
V = np.array([v.co for v in bm.verts], np.float64)
V = np.stack([V[:, 0], V[:, 2], -V[:, 1]], 1)
Fi = np.array([[v.index for v in f.verts] for f in bm.faces], np.int32)
UV = np.array([[l[uvl].uv[:] for l in f.loops] for f in bm.faces], np.float32)
cut = np.array([kind(f) for f in bm.faces], np.int8)
nonman = sum(1 for e in bm.edges if not e.is_manifold)
np.savez(f"{work}/{name}-high.npz", V=V, F=Fi, UV=UV, cut=cut)
bm.to_mesh(o.data)
bm.free()
o.data.shade_smooth()
bpy.ops.wm.save_as_mainfile(filepath=f"{work}/{name}-high.blend", compress=False)
log("saved", len(V), "verts", len(Fi), "tris; nonmanifold edges", nonman, "cut tris", int((cut == 1).sum()), int((cut == 2).sum()))
