"""المرحلة 5ب: يفرد الرقع بأقل تمدد، ويوحد كثافتها ويكبر الوجه، ثم يرصها مع مستطيلين للجفنين.
blender ... --python tools/blender/men_uv.py -- <name> <work_dir>
الناتج: <name>-uv.npz فيه UV لكل ركن (v إلى أعلى كعرف Blender)، وlid زوايا مستطيلي الجفنين.
"""
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from common import ARGS, reset, select  # noqa: E402

name, work = ARGS[0], os.path.abspath(ARGS[1])
t0 = time.time()
reset()
lo, ch = np.load(f"{work}/{name}-low.npz"), np.load(f"{work}/{name}-charts.npz")
V, F, chart, scale = lo["V"], lo["F"], ch["chart"], ch["scale"]
nf = len(F)
# مستطيلا الجفنين يضافان مثلثين مثلثين، ويُرصان مع البقية
nv = len(V)
LV = np.array([[a, -5 - k, b] for k in range(2) for a, b in ((0, 0), (0.024, 0), (0.024, 0.0115), (0, 0.0115))], float)
LF = np.array([[nv + 4 * k + i for i in t] for k in range(2) for t in ((0, 1, 2), (0, 2, 3))])
VV = np.concatenate([np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1), LV])
FF = np.concatenate([F, LF])
cc = np.concatenate([chart, [chart.max() + 1] * 2, [chart.max() + 2] * 2])
sc = np.concatenate([scale, [1.6, 1.6]])

me = bpy.data.meshes.new("low")
me.from_pydata(VV.tolist(), [], FF.tolist())
o = bpy.data.objects.new("low", me)
bpy.context.collection.objects.link(o)
me.uv_layers.new(name="uv")
seams = {tuple(e) for e in ch["seam"].tolist()}
for e in me.edges:
    e.use_seam = tuple(sorted(e.vertices)) in seams
select(o)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.context.scene.tool_settings.use_uv_select_sync = True
P = VV[FF]
a3 = np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1)
cr = lambda u: (u[:, 1, 0] - u[:, 0, 0]) * (u[:, 2, 1] - u[:, 0, 1]) - (u[:, 1, 1] - u[:, 0, 1]) * (u[:, 2, 0] - u[:, 0, 0])  # noqa: E731


def try_unwrap(**k):
    """يفرد بطريقة ثم يقيس في كل رقعة: كم مثلثاً انقلب، وكم يتفاوت التمدد."""
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(margin=0.001, **k)
    bpy.ops.object.mode_set(mode="OBJECT")
    u = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers[0].data.foreach_get("uv", u)
    u = u.reshape(-1, 3, 2).astype(np.float64)
    a = cr(u)
    bad = np.zeros(cc.max() + 1)
    for c in range(cc.max() + 1):
        f = cc == c
        s = np.sign(a[f].sum()) or 1
        r = np.sort(np.sqrt(np.clip(a[f] * s, 1e-14, None) / np.maximum(a3[f], 1e-12)))
        n = len(r)
        bad[c] = r[min(n - 1, int(n * 0.96))] / r[int(n * 0.04)] + 40 * a3[f][a[f] * s < 0].sum() / a3[f].sum()  # شظية مقلوبة مساحتها لا تُذكر لا تضر
    return u, bad


bpy.ops.object.mode_set(mode="OBJECT")
tries = [try_unwrap(method="MINIMUM_STRETCH", fill_holes=True, no_flip=True, iterations=k) for k in (30, 120)] + [try_unwrap(method="ANGLE_BASED", fill_holes=True)]
pick = np.argmin(np.stack([b for _, b in tries]), 0)
best = np.stack([u for u, _ in tries])[pick[cc], np.arange(len(cc))]
me.uv_layers[0].data.foreach_set("uv", best.astype(np.float32).ravel())
print("UV", name, "methods", np.bincount(pick, minlength=3), "worst", np.round(np.sort(np.min(np.stack([b for _, b in tries]), 0))[-6:], 2))
worst = np.min(np.stack([b for _, b in tries]), 0)[:chart.max() + 1]
split = np.where(worst > 2.4)[0]
if len(split) and len(ARGS) < 3:  # رقع لا تُفرد جيداً: تُقسم في men_charts.py split ثم يعاد الفرد
    at = []  # أشد المثلثات انضغاطاً في كل رقعة: إليها يصل الشق
    for c in split:
        f = np.where(cc == c)[0]
        for u in (tries[2][0], tries[1][0]):
            r = np.sqrt(np.abs(cr(u[f])) / np.maximum(a3[f], 1e-12))
            r[a3[f] < np.percentile(a3[f], 12)] = 1e9
            at.append((c, f[np.argmin(r)]))
    np.save(f"{work}/{name}-split.npy", np.array(at))
    print("UV", name, f"{time.time() - t0:.1f}s needs split", split.tolist(), flush=True)
    sys.exit(0)
t1 = time.time()


def get():
    u = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers[0].data.foreach_get("uv", u)
    return u.reshape(-1, 3, 2).astype(np.float64)


def put(u):
    me.uv_layers[0].data.foreach_set("uv", u.astype(np.float32).ravel())


# الكثافة: مساحة الفرد إلى مساحة السطح متساوية في كل رقعة، ثم مضروبة بأهميتها
U = get()
a2 = cr(U)

flips = 0
for c in range(cc.max() + 1):
    f = cc == c
    s = np.sign(a2[f].sum())
    flips += int((a2[f] * s < 0).sum())
    k = sc[c] * math.sqrt(a3[f].sum() / max(1e-12, np.abs(a2[f]).sum())) * 0.25
    mid = U[f].reshape(-1, 2).mean(0)
    U[f] = (U[f] - mid) * k + mid
put(U)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.pack_islands(rotate=True, rotate_method="ANY", scale=True, margin_method="FRACTION", margin=0.0088, shape_method="CONCAVE")  # تسع بكسلات حول كل رقعة، فلا يختلط لونها بجارتها في المستويات المصغرة
bpy.ops.object.mode_set(mode="OBJECT")
U = get()
fill = np.abs(cr(U)).sum() / 2
st = np.sqrt(np.abs(cr(U)) / a3)  # كثافة كل مثلث
body = st[:nf]
d = []
for c in range(chart.max() + 1):
    q = body[chart == c]
    d.append(np.percentile(q, 95) / np.percentile(q, 5))
np.savez(f"{work}/{name}-uv.npz", UV=U[:nf].astype(np.float32), lid=np.stack([[U[nf + 2 * k, 0], U[nf + 2 * k, 1], U[nf + 2 * k, 2], U[nf + 2 * k + 1, 2]] for k in range(2)]))
print("UV", name, f"unwrap {t1 - t0:.1f}s total {time.time() - t0:.1f}s fill {fill:.3f} flips {flips} range", U.min().round(4), U.max().round(4), "px/m@1024 median", round(float(np.median(st[:nf][chart != chart[0]]) * 1024 / 1.72)), "face", round(float(np.median(body[scale[chart] == 1.6]) * 1024 / 1.72)), "worst stretch", np.round(sorted(d)[-4:], 2), flush=True)
