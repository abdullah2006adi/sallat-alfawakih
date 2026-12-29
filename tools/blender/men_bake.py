"""المرحلة 6: يخبز اللون والناظم من المجسم الدقيق إلى فرد المجسم المخفف. (بايثون عادي)
python tools/blender/men_bake.py <name> <src.glb> <work_dir>
الناتج: <name>-albedo.png و<name>-normal.png بمقاس 1024.

لكل نقطة من الخامة: موضعها على السطح المخفف، ثم أقرب نقطة على السطح الدقيق تنظر إلى الجهة نفسها وتُرى من الخارج،
فلا يختلط وجه الثوب بباطنه ولا الكم بالجذع. والناظم يُحل في إطار three.js المشتق من الفرد نفسه.
"""
import sys
import time

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt
from scipy.spatial import cKDTree

from men_data import EYES, FACE
from men_mesh import glb_images, lid_xy, sample, smoothstep, vertex_normals

name, src, work = sys.argv[1:4]
S, OUT = 2048, 1024
t0 = time.time()
lo, uv, hi, fx, ch = (np.load(f"{work}/{name}-{k}.npz") for k in ("low", "uv", "high", "fix", "charts"))
V, F = lo["V"], lo["F"]
U = uv["UV"].astype(np.float64)
U[..., 1] = 1 - U[..., 1]
HV, HF, cut = hi["V"], hi["F"], hi["cut"]
HU = hi["UV"].astype(np.float64)
HU[..., 1] = 1 - HU[..., 1]
N, HN = vertex_normals(V, F), vertex_normals(HV, HF)

# ---------- رسم المثلثات على شبكة الخامة ----------
best = np.full((S, S), -1.0, np.float32)
tid = np.full((S, S), -1, np.int32)
bar = np.zeros((S, S, 2), np.float32)
Q = U * S - 0.5
for f in range(len(F)):
    a, b, c = Q[f]
    x0, x1 = int(max(0, np.floor(min(a[0], b[0], c[0]) - 1))), int(min(S - 1, np.ceil(max(a[0], b[0], c[0]) + 1)))
    y0, y1 = int(max(0, np.floor(min(a[1], b[1], c[1]) - 1))), int(min(S - 1, np.ceil(max(a[1], b[1], c[1]) + 1)))
    d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if abs(d) < 1e-9 or x1 < x0 or y1 < y0:
        continue
    X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
    w1 = ((X - a[0]) * (c[1] - a[1]) - (Y - a[1]) * (c[0] - a[0])) / d
    w2 = ((b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])) / d
    w0 = 1 - w1 - w2
    D = abs(d)
    m = np.minimum(np.minimum(w0 * D / (np.hypot(*(c - b)) + 1e-9), w1 * D / (np.hypot(*(c - a)) + 1e-9)), w2 * D / (np.hypot(*(b - a)) + 1e-9))
    win = best[y0:y1 + 1, x0:x1 + 1]
    k = m > win
    if k.any():
        win[k] = m[k]
        tid[y0:y1 + 1, x0:x1 + 1][k] = f
        bb = bar[y0:y1 + 1, x0:x1 + 1]
        bb[k, 0], bb[k, 1] = w1[k], w2[k]
iy, ix = np.where(tid >= 0)
T = tid[iy, ix]
w = np.stack([1 - bar[iy, ix].sum(1), bar[iy, ix, 0], bar[iy, ix, 1]], 1).astype(np.float64)
w = np.clip(w, 0, None)
w /= w.sum(1, keepdims=True)
P = np.einsum("ij,ijk->ik", w, V[F[T]])
n = np.einsum("ij,ijk->ik", w, N[F[T]])
n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
t1 = time.time()

# ---------- ما يُرى من خارج الجسم من السطح الدقيق ----------
HT = HV[HF]
FN = np.cross(HT[:, 1] - HT[:, 0], HT[:, 2] - HT[:, 0])
FN /= np.linalg.norm(FN, axis=1, keepdims=True) + 1e-20
dots = np.concatenate([(HT * np.array(b_)[None, :, None]).sum(1) for b_ in ((1 / 3, 1 / 3, 1 / 3), (0.6, 0.2, 0.2), (0.2, 0.6, 0.2), (0.2, 0.2, 0.6))])
seen = cut > 0  # جدران القص تظهر حين يتحرك الجسم
CELL = 0.0012
for i in range(56):
    zc = 1 - 2 * (i + 0.5) / 56
    a_ = i * 2.39996
    d = np.array([np.cos(a_) * np.sqrt(1 - zc * zc), zc, np.sin(a_) * np.sqrt(1 - zc * zc)])
    e1 = np.cross(d, [0.31, 0.83, 0.46])
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(d, e1)
    a_, b_, depth = dots @ e1, dots @ e2, dots @ d
    ia, ib = ((a_ - a_.min()) / CELL).astype(np.int64), ((b_ - b_.min()) / CELL).astype(np.int64)
    key = ia * (ib.max() + 1) + ib
    top = np.full(key.max() + 1, -9.0)
    np.maximum.at(top, key, depth)
    m_ = len(HF)
    seen |= (depth[:m_] > top[key[:m_]] - 0.0016) & (FN @ d > 0.25)

# ---------- أقرب نقطة على السطح الدقيق ----------
use = np.where(seen)[0]
near = np.empty((len(P), 8), np.int64)
near[:] = use[cKDTree(np.c_[HT[use].mean(1), FN[use] * 0.012]).query(np.c_[P, n * 0.012], k=8, workers=-1)[1]]
t2 = time.time()
hf = np.empty(len(P), np.int64)
hb = np.empty((len(P), 3))
gap = np.empty(len(P))


def on_edge(p, a, e):
    return np.clip(((p - a) * e).sum(2) / ((e * e).sum(2) + 1e-30), 0, 1)


for s in range(0, len(P), 100000):
    p = P[s:s + 100000, None]
    c = near[s:s + 100000]
    t = HT[c]
    a, e1, e2 = t[:, :, 0], t[:, :, 1] - t[:, :, 0], t[:, :, 2] - t[:, :, 0]
    q = p - a
    d11, d12, d22 = (e1 * e1).sum(2), (e1 * e2).sum(2), (e2 * e2).sum(2)
    q1, q2 = (q * e1).sum(2), (q * e2).sum(2)
    det = d11 * d22 - d12 * d12 + 1e-30
    b1, b2 = (d22 * q1 - d12 * q2) / det, (d11 * q2 - d12 * q1) / det
    u1, u2, u3 = on_edge(p, a, e1), on_edge(p, a, e2), on_edge(p, t[:, :, 1], e2 - e1)
    o0 = np.zeros_like(b1)
    B = np.stack([np.stack([1 - b1 - b2, b1, b2], 2), np.stack([1 - u1, u1, o0], 2), np.stack([1 - u2, o0, u2], 2), np.stack([o0, 1 - u3, u3], 2)], 2)
    r = a[:, :, None] + e1[:, :, None] * B[..., 1:2] + e2[:, :, None] * B[..., 2:3] - p[:, :, None]
    dd = (r * r).sum(3)
    dd[:, :, 0] += (B[:, :, 0].min(2) < 0) * 9  # خارج المثلث: الأقرب على أحد أضلاعه
    side = 1 - (FN[c] * n[s:s + 100000, None]).sum(2)
    j = (dd + (side * 0.0035)[..., None] ** 2).reshape(len(c), -1).argmin(1)
    i = np.arange(len(c))
    hf[s:s + 100000] = c[i, j // 4]
    hb[s:s + 100000] = B[i, j // 4, j % 4]
    gap[s:s + 100000] = np.sqrt(dd[i, j // 4, j % 4])
if name != "elder":  # خط الفم أدق من مثلثات المجسم المخفف فينقطع: هناك يُسقَط اللون من الأمام مباشرة
    my = FACE[name]["mouth"][1]
    k = np.where((np.abs(P[:, 0]) < 0.027) & (np.abs(P[:, 1] - my) < 0.013) & (P[:, 2] > 0.02) & (n[:, 2] > 0.35))[0]
    ft = np.where((FN[:, 2] > 0.02) & (HT[:, :, 2].min(1) > 0.015) & (np.abs(HT[:, :, 0]).max(1) < 0.034) & (np.abs(HT[:, :, 1] - my).max(1) < 0.02))[0]
    t = HT[ft][cKDTree(HT[ft].mean(1)[:, :2]).query(P[k][:, :2], k=24)[1]]
    c = ft[cKDTree(HT[ft].mean(1)[:, :2]).query(P[k][:, :2], k=24)[1]]
    a, e1, e2, q = t[:, :, 0], t[:, :, 1] - t[:, :, 0], t[:, :, 2] - t[:, :, 0], P[k][:, None] - t[:, :, 0]
    det = e1[..., 0] * e2[..., 1] - e1[..., 1] * e2[..., 0] + 1e-30
    b1, b2 = (q[..., 0] * e2[..., 1] - q[..., 1] * e2[..., 0]) / det, (e1[..., 0] * q[..., 1] - e1[..., 1] * q[..., 0]) / det
    inside = (b1 > -1e-3) & (b2 > -1e-3) & (b1 + b2 < 1.001)
    zz = np.where(inside, a[..., 2] + b1 * e1[..., 2] + b2 * e2[..., 2], -9)
    j = zz.argmax(1)
    i = np.arange(len(k))
    ok = (zz[i, j] > -1) & (np.abs(zz[i, j] - P[k, 2]) < 0.006)
    hf[k[ok]] = c[i, j][ok]
    hb[k[ok]] = np.clip(np.stack([1 - b1[i, j] - b2[i, j], b1[i, j], b2[i, j]], 1), 0, 1)[ok]
    print("    mouth texels", int(ok.sum()), "of", len(k))
t3 = time.time()
print("    hidden triangles", int((~seen).sum()), "of", len(HF))

# ---------- اللون ----------
img, nrm = glb_images(src)
half = np.asarray(Image.fromarray(img).resize((img.shape[1] // 2, img.shape[0] // 2), Image.BOX))
hu = np.einsum("ij,ijk->ik", hb, HU[hf])
face = ch["scale"][ch["chart"][T]] > 1.5
col = sample(half, hu)
col[face] = sample(img, hu[face])
col = col * np.einsum("ij,ijk->ik", hb, fx["gain"][HF[hf]])
grey = (col @ [0.2126, 0.7152, 0.0722])[:, None]
col = np.clip((grey + (col - grey) * (hb * fx["chroma"][HF[hf]]).sum(1)[:, None]) * np.einsum("ij,ijk->ik", hb, fx["after"][HF[hf]]), 0, 1)
soft = (hb * fx["soft"][HF[hf]]).sum(1)
alpha = (hb * fx["alpha"][HF[hf]]).sum(1)
alpha = np.where(cut[hf] > 0, 1, np.clip(alpha, 0, 1))[:, None]
fill = np.einsum("ij,ijk->ik", hb, fx["col"][HF[hf]])
col = col * (1 - alpha) + fill * alpha

# ---------- العينان: قزحية بنية داكنة وبؤبؤ ولمعة واحدة، بدل المنعكسات الباهتة في خامة المولّد ----------
HP = np.einsum("ij,ijk->ik", hb, HV[HF[hf]]) * 1000
eyeball = np.zeros(len(P))
WHITE = {"youth": (203, 192, 180), "farmer": (192, 180, 167), "elder": (190, 176, 160)}[name]
LASH = {"youth": 0.80, "farmer": 0.80, "elder": 0.55}[name]


def arc(X, a, top, b):
    """قوس الجفن: يصعد من الزاوية إلى القمة ثم ينزل إلى الزاوية الأخرى."""
    t = np.where((X - top[0]) * (a[0] - top[0]) > 0, (X - top[0]) / (a[0] - top[0]), (X - top[0]) / (b[0] - top[0]))
    end = np.where((X - top[0]) * (a[0] - top[0]) > 0, a[1], b[1])
    return top[1] + (end - top[1]) * np.abs(t) ** 2.1, np.abs(t)


def over(base, paint, a):
    return base + (np.asarray(paint) - base) * a[:, None]


for inner, outer, up, lo_, (cx, cy, R) in EYES[name]:
    k = np.where((np.abs(HP[:, 0] - cx) < 15) & (np.abs(HP[:, 1] - cy) < 9) & (HP[:, 2] > 0) & (n[:, 2] > 0.1))[0]
    X, Y = HP[k, 0], HP[k, 1]
    hi_y, t1_ = arc(X, inner, up, outer)
    lo_y, t2_ = arc(X, inner, lo_, outer)
    d = np.minimum(hi_y - Y, Y - lo_y)
    inside = smoothstep(-0.25, 0.25, d) * (np.maximum(t1_, t2_) < 1.02)
    c = col[k]
    white = np.array(WHITE) / 255 * (1 - 0.30 * smoothstep(0.45, 1.0, t1_))[:, None] * (1 - 0.42 * smoothstep(2.3, 0.0, hi_y - Y))[:, None]
    white = white * [1.0, 0.985, 0.975]
    r = np.hypot(X - cx, Y - cy) / R
    iris = np.array([58, 36, 22]) / 255 * (1 + 0.55 * smoothstep(0.1, -0.9, (Y - cy) / R) * smoothstep(1.0, 0.6, r))[:, None]
    iris = iris * (1 - 0.45 * smoothstep(0.72, 1.0, r))[:, None] * (1 - 0.35 * smoothstep(1.6, 0.0, hi_y - Y))[:, None]
    e = over(white, iris, smoothstep(1.07, 0.93, r))
    e = over(e, np.array([8, 6, 6]) / 255, smoothstep(0.50, 0.38, r))
    side = np.hypot(X - (cx - 0.34 * R), Y - (cy + 0.30 * R)) / R
    e = over(e, np.array([236, 232, 224]) / 255, smoothstep(0.25, 0.12, side))
    c = over(c, e, inside)
    fade = 1 - smoothstep(0.88, 1.08, np.maximum(t1_, 0))
    c = over(c, np.array([36, 24, 19]) / 255, LASH * np.exp(-((Y - hi_y - 0.10) / 0.55) ** 2) * fade)
    c = over(c, np.array([112, 74, 58]) / 255, 0.40 * np.exp(-((Y - lo_y + 0.15) / 0.45) ** 2) * (1 - smoothstep(0.85, 1.05, t2_)))
    col[k] = c
    eyeball[k] = np.maximum(eyeball[k], inside)

# ---------- الناظم ----------
hn = np.einsum("ij,ijk->ik", hb, HN[HF[hf]])
hn /= np.linalg.norm(hn, axis=1, keepdims=True) + 1e-12
hn = hn + (n - hn) * 0.45 * soft[:, None]
hn /= np.linalg.norm(hn, axis=1, keepdims=True) + 1e-12
p0, p1, p2 = (HV[HF[:, k]] for k in range(3))
du1, dv1 = HU[:, 1, 0] - HU[:, 0, 0], -(HU[:, 1, 1] - HU[:, 0, 1])
du2, dv2 = HU[:, 2, 0] - HU[:, 0, 0], -(HU[:, 2, 1] - HU[:, 0, 1])
det = du1 * dv2 - du2 * dv1
sg = np.sign(det)[:, None]
tan = ((p1 - p0) * dv2[:, None] - (p2 - p0) * dv1[:, None]) * sg
bit = ((p2 - p0) * du1[:, None] - (p1 - p0) * du2[:, None]) * sg
tt, bb = tan[hf], bit[hf]
tt = tt - hn * (tt * hn).sum(1, keepdims=True)
bb = bb - hn * (bb * hn).sum(1, keepdims=True)
tt /= np.linalg.norm(tt, axis=1, keepdims=True) + 1e-20
bb /= np.linalg.norm(bb, axis=1, keepdims=True) + 1e-20
tex = sample(np.asarray(Image.fromarray(nrm).resize((2048, 2048), Image.BOX)), hu) * 2 - 1
ok = (1 - alpha[:, 0]) * (np.abs(det[hf]) > 1e-14)
strength = np.where(face, 0.8, 1.0) * ok * (1 - 0.6 * soft) * (1 - 0.8 * eyeball)
wn = hn * np.maximum(0.2, tex[:, 2:3]) + (tt * tex[:, 0:1] + bb * tex[:, 1:2]) * strength[:, None]
wn /= np.linalg.norm(wn, axis=1, keepdims=True) + 1e-12

# إطار three.js: T = R×N وB = N×S بإشارة المثلث، مقسومين على أطولهما
q0, q1, q2 = (V[F[:, k]] for k in range(3))
a1, b1 = U[:, 1, 0] - U[:, 0, 0], U[:, 1, 1] - U[:, 0, 1]
a2, b2 = U[:, 2, 0] - U[:, 0, 0], U[:, 2, 1] - U[:, 0, 1]
det = a1 * b2 - a2 * b1
det = np.where(np.abs(det) < 1e-14, 1e-14, det)[:, None]
Su = ((q1 - q0) * b2[:, None] - (q2 - q0) * b1[:, None]) / det
Rv = ((q2 - q0) * a1[:, None] - (q1 - q0) * a2[:, None]) / det
sg = np.sign((np.cross(Su, Rv)[T] * n).sum(1))[:, None]
Tt, Bt = sg * np.cross(Rv[T], n), sg * np.cross(n, Su[T])
m = np.sqrt(np.maximum((Tt * Tt).sum(1), (Bt * Bt).sum(1)))[:, None] + 1e-20
Tt, Bt = Tt / m, Bt / m
wn = np.where((wn * n).sum(1, keepdims=True) < 0.15, wn + n * 0.5, wn)
# حل n = a·T + b·B + c·N، وT وB كلاهما عمودي على N
c = (wn * n).sum(1)
r = wn - n * c[:, None]
tt2, bb2, tb = (Tt * Tt).sum(1), (Bt * Bt).sum(1), (Tt * Bt).sum(1)
rt, rb = (r * Tt).sum(1), (r * Bt).sum(1)
dt = tt2 * bb2 - tb * tb
dt = np.where(dt < 1e-3, 1e-3, dt)
A, B = (rt * bb2 - rb * tb) / dt, (rb * tt2 - rt * tb) / dt
tn = np.stack([A, -B, np.maximum(c, 0.12)], 1)
tn /= np.linalg.norm(tn, axis=1, keepdims=True)

C = np.zeros((S, S, 3))
G = np.zeros((S, S, 3))
M = np.zeros((S, S))
C[iy, ix], G[iy, ix], M[iy, ix] = col, tn, 1

# ---------- الجفنان المغمضان: لون البشرة المحيطة بالعين ممتداً إلى الداخل، وخط رموش خفيف ----------
yy, xx = np.mgrid[0:S, 0:S]
pts = np.stack([(xx + 0.5) / S, 1 - (yy + 0.5) / S], -1)
ns, nt = 49, 25
for k, L in enumerate(uv["lid"]):
    eye = FACE[name]["eyes"][k]
    front = (HN[:, 2] > 0.2) & (np.abs(HV[:, 0] - eye[0]) < 0.03) & (np.abs(HV[:, 1] - eye[1]) < 0.02) & (HV[:, 2] > 0)
    near2, near_col = cKDTree(HV[front][:, :2]), fx["col"][front]
    gs, gt = np.meshgrid(np.linspace(0, 1, ns), np.linspace(0, 1, nt))
    edge = (gs == 0) | (gs == 1) | (gt == 0) | (gt == 1)
    X, Y = lid_xy(eye, 0.5 + (gs - 0.5) * 1.06, 0.5 + (gt - 0.5) * 1.10)
    grid = np.zeros((nt, ns, 3))
    for r, c in zip(*np.where(edge)):
        a = near2.query_ball_point((X[r, c], Y[r, c]), 0.0026)
        q = near_col[a] if a else near_col[near2.query((X[r, c], Y[r, c]))[1]][None]
        lum = q.mean(1)
        grid[r, c] = q[lum >= np.percentile(lum, 55)].mean(0)  # الأفتح: يتجنب الرموش
    ring = [(0, c) for c in range(ns)] + [(r, ns - 1) for r in range(1, nt)] + [(nt - 1, c) for c in range(ns - 2, -1, -1)] + [(r, 0) for r in range(nt - 2, 0, -1)]
    v = np.array([grid[p] for p in ring])
    for _ in range(12):
        v = 0.5 * v + 0.25 * (np.roll(v, 1, 0) + np.roll(v, -1, 0))
    for p, q in zip(ring, v):
        grid[p] = q
    grid[~edge] = v.mean(0)
    for _ in range(1500):
        avg = (np.roll(grid, 1, 0) + np.roll(grid, -1, 0) + np.roll(grid, 1, 1) + np.roll(grid, -1, 1)) / 4
        grid = np.where(edge[..., None], grid, avg)
    e1, e2 = L[1] - L[0], L[3] - L[0]
    d = pts - L[0]
    s, t = (d @ e1) / (e1 @ e1), (d @ e2) / (e2 @ e2)
    pad = 0.12
    k2 = (s > -pad) & (s < 1 + pad) & (t > -pad * 2) & (t < 1 + pad * 2)
    s, t = np.clip(s[k2], 0, 1), np.clip(t[k2], 0, 1)
    q = sample(grid * 255.0, np.stack([(s * (ns - 1) + 0.5) / ns, (t * (nt - 1) + 0.5) / nt], 1))
    c = 2 * s - 1
    inside = np.clip(1 - np.maximum(np.abs(c), np.abs(2 * t - 1)), 0, 1)
    q = q * (1 - smoothstep(0, 0.35, inside)[:, None] * [0.02, 0.05, 0.06])
    line = 0.27 + 0.13 * c * c
    q = q * (1 - 0.10 * np.exp(-((t - 0.80 + 0.12 * c * c) / 0.05) ** 2) * (1 - c ** 6))[:, None]
    lash = np.exp(-((t - line) / 0.042) ** 2) * (1 - smoothstep(0.70, 0.92, np.abs(c)))
    q = q * (1 - 0.62 * lash)[:, None]
    C[k2], G[k2], M[k2] = q, (0, 0, 1), 1
    print("    lid", k, "above", np.round(grid[-1, ns // 2] * 255), "below", np.round(grid[0, ns // 2] * 255), "sides", np.round(grid[nt // 2, 0] * 255), np.round(grid[nt // 2, -1] * 255))


def down(X, M):
    s = lambda a: a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]  # noqa: E731
    w = s(M)
    return s(X * M[..., None]) / np.maximum(w, 1e-9)[..., None], w > 0


C, k = down(C, M)
G, _ = down(G, M)
idx = distance_transform_edt(~k, return_indices=True)[1]
C, G = C[idx[0], idx[1]], G[idx[0], idx[1]]
G /= np.linalg.norm(G, axis=2, keepdims=True) + 1e-12
Image.fromarray((np.clip(C, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f"{work}/{name}-albedo.png")
Image.fromarray(((G * 0.5 + 0.5) * 255 + 0.5).astype(np.uint8)).save(f"{work}/{name}-normal.png")
print("BAKE", name, f"raster {t1 - t0:.1f}s near {t2 - t1:.1f}s refine {t3 - t2:.1f}s total {time.time() - t0:.1f}s texels {len(P)} gap mm mean {gap.mean() * 1720:.2f} p99 {np.percentile(gap, 99) * 1720:.2f} max {gap.max() * 1720:.1f}; tilt mean {np.degrees(np.arccos(np.clip(tn[:, 2], -1, 1))).mean():.1f}")
