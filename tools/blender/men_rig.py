"""المرحلة 4: المفاصل وأوزان الجلد للمجسم المخفف. (بايثون عادي)
python tools/blender/men_rig.py <name> <work_dir>
الناتج: <name>-rig.npz (joints وW وregion وpalm وnormal) بوحدة طول المجسم الخام.

الأوزان قواعد صريحة لا أوزان آلية: كل مفصل له مستوى يمر به وعرض انتقال، والذراع لا تصل إلى الجذع
إلا عبر حقل توافقي على السطح نفسه، فلا تسحب الذراع قميص الجذع لأن القص بينهما يقطع الطريق.
"""
import sys

import numpy as np
import scipy.sparse as sp
from scipy.sparse.csgraph import dijkstra
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree

from men_data import ARMPIT, BEARD, BONES, JOINTS, NECK, beard_plane
from men_mesh import adjacency, cot_laplacian, edges_of, smoothstep, vertex_normals

name, work = sys.argv[1:3]
hi, fx, lo = np.load(f"{work}/{name}-high.npz"), np.load(f"{work}/{name}-fix.npz"), np.load(f"{work}/{name}-low.npz")
HV, HF = hi["V"], hi["F"]
V, F = lo["V"], lo["F"]
HN, N = vertex_normals(HV, HF), vertex_normals(V, F)
near = cKDTree(np.c_[HV, HN * 0.012]).query(np.c_[V, N * 0.012])[1]
reg = fx["region"][near].astype(int)
col = fx["raw"][near].astype(np.float64)
A = adjacency(F, len(V))
deg = np.asarray(A.sum(1)).ravel()
for _ in range(2):
    col = 0.5 * col + 0.5 * (A @ col) / deg[:, None]
x, y, z = V.T
top = ARMPIT[name]
J = {k: np.array(v, float) for k, v in JOINTS[name].items()}
L, _ = cot_laplacian(V, F)


def unit(v):
    return v / np.linalg.norm(v)


def harmonic(one, zero):
    """حقل ناعم على السطح: 1 عند الأولى و0 عند الثانية، وما بينهما انتقال متدرج."""
    fixed = one | zero
    a = one.astype(np.float64)
    free = np.where(~fixed)[0]
    known = np.where(fixed)[0]
    a[free] = splu(L[free][:, free].tocsc() + sp.eye(len(free)) * 1e-9).solve(-(L[free][:, known] @ a[known]))
    return np.clip(a, 0, 1)


def smooth(w, n, k=0.5, mask=None):
    for _ in range(n):
        s = (A @ w) / (deg[:, None] if w.ndim == 2 else deg)
        s = w * (1 - k) + s * k
        w = s if mask is None else np.where(mask[:, None] if w.ndim == 2 else mask, s, w)
    return w


# ---------- اليدان: الإبهام بالمسافة على السطح، ثم مفصل الأصابع والراحة ----------
hn = {}
thumb = np.zeros(len(V))
for i, s, side in ((1, 1, "L"), (2, -1, "R")):
    wr = J["hand" + side]
    ids = np.where((fx["region"] == i) & (HV[:, 1] < wr[1] + 0.02))[0]
    mp = np.full(len(HV), -1)
    mp[ids] = np.arange(len(ids))
    f = mp[HF]
    f = f[(f >= 0).all(1)]
    P, PN = HV[ids], HN[ids]
    e = edges_of(f)
    G = sp.csr_matrix((np.linalg.norm(P[e[:, 0]] - P[e[:, 1]], axis=1), (e[:, 0], e[:, 1])), shape=(len(P), len(P)))
    m = np.where((P[:, 1] > 0.408) & (P[:, 1] < 0.45))[0]
    tip = m[np.argmin(P[m, 0] * s)]
    D = dijkstra(G, directed=False, indices=tip)
    ring = np.abs(D - 0.037) < 0.002
    J["thumb" + side] = P[ring].mean(0) + [0, 0.004, 0]
    yk = wr[1] - 0.052
    k = (np.abs(P[:, 1] - yk) < 0.0015) & (D > 0.045)
    lo_, hi_ = P[k].min(0), P[k].max(0)
    J["fingers" + side] = np.array([(lo_[0] + hi_[0]) / 2, yk, (lo_[2] + hi_[2]) / 2])
    mid, half = (lo_[2] + hi_[2]) / 2, (hi_[2] - lo_[2]) / 2
    p = (PN[:, 0] * -s > 0.35) & (D > 0.040) & (np.abs(P[:, 1] - (wr[1] - 0.041)) < 0.010) & (np.abs(P[:, 2] - mid) < half * 0.5)
    # ناظم الراحة: عكس ظهر الكف، مع شيء من ناظم الراحة نفسها، وعمودياً على اتجاه الأصابع
    q = (PN[:, 0] * s > 0.55) & (np.abs(P[:, 1] - (wr[1] - 0.034)) < 0.014)
    along = unit(J["fingers" + side] - wr)
    nrm = unit(PN[p].mean(0)) - 1.6 * unit(PN[q].mean(0))
    hn[side] = (P[p].mean(0), unit(nrm - along * nrm.dot(along)))
    print("    back", side, np.round(-unit(PN[q].mean(0)), 3))
    mine = np.where((reg == i) & (y < wr[1] + 0.015))[0]
    d = D[mp[near[mine]]]
    d[~np.isfinite(d)] = 1
    thumb[mine] = 1 - smoothstep(0.024, 0.046, d)

# ---------- الذراع مقابل الجذع ----------
arm = {}
for i, s, side in ((1, 1, "L"), (2, -1, "R")):
    S = J["upperArm" + side]
    d = V - S
    t = d @ unit(np.array([s * 1.0, -0.30, 0.0]))
    one = ((reg == i) & (y < top - 0.030)) | ((reg == 3) & (t > 0.024) & (y < S[1] + 0.045) & (x * s > 0))
    zero = ((reg == 0) & (y < top - 0.030)) | (reg == 3 - i) | (x * s < 0.02) | ((reg == 3) & (t < -0.042)) | (y > 0.835)
    a = harmonic(one & ~zero, zero)
    a = 0.35 * a + 0.65 * smoothstep(0, 1, a)
    arm[side] = smooth(a, 3)

W = {b: np.zeros(len(V)) for b in BONES}

# ---------- الجذع: من الحوض إلى الرأس ----------
ax = np.abs(x)
sp1 = smoothstep(J["spine"][1] - 0.030, J["spine"][1] + 0.040, y)
sp2 = smoothstep(J["chest"][1] - 0.040, J["chest"][1] + 0.045, y)

# ما يتبع الرأس بصلابة: الوجه إلى خط الفك، والشعر، واللحية ظاهرها وباطنها، والقبعة
lum = col.mean(1)
sat = (col.max(1) - col.min(1)) / np.maximum(col.max(1), 1e-3)
jaw, low_front, low_back = NECK[name]
rigid = (y + 0.92 * z > jaw) & (y > 0.80) & (ax < 0.062) & (z > -0.02)
if name == "elder":
    white = (sat < 0.34) & (lum > 0.42)
    rigid |= white & (y > 0.845) & (ax < 0.08)
    rigid |= (y > 0.843) & (np.hypot(x, z - J["head"][2]) > 0.066)  # حافة القبعة أبعد من الرقبة وأعلى من الكتفين
    rigid |= y > 0.885
else:
    rigid |= (lum < 0.30) & (y > (0.843 if name == "youth" else 0.862)) & (ax < 0.075)
if name in BEARD:
    rows = BEARD[name]
    zm, X = beard_plane(rows, x, y, 1.25)
    rigid |= (y > rows[0][0] - 0.014) & (y < rows[-1][0] + 0.002) & (ax < X + (0.020 if name == "elder" else 0.012)) & (z > zm) & (fx["shirt"][near] < 0.3) & ((lum < 0.36) | (name == "elder"))
rigid |= y > 0.895
low = low_back + (low_front - low_back) * smoothstep(-0.032, 0.010, z)
still = ~rigid & ((reg == 0) | (y < low) | (ax > 0.062))
head = harmonic(rigid, still)
head = np.where(rigid, 1, smooth(head, 2))
# الياقة والصدرية قماش يتبع الصدر، ولا يأخذ من دوران الرقبة إلا قليلاً
rg = col[:, 0] / np.maximum(col[:, 1], 1e-3)
cloth = smooth((~rigid & ((rg < {"youth": 1.15, "farmer": 1.30, "elder": 1.18}[name]) | (fx["shirt"][near] > 0.5))).astype(float), 5)
nk = smoothstep(J["neck"][1] - 0.012, J["neck"][1] + 0.020, y - 0.25 * (z - J["neck"][2])) * (1 - smoothstep(0.044, 0.068, ax))
nk = np.maximum(smooth(nk * (1 - 0.65 * cloth), 4), head)

clav = {}
for s, side in ((1, "L"), (-1, "R")):
    S = J["upperArm" + side]
    c = smoothstep(0.030, S[0] * s - 0.012, x * s) * smoothstep(J["chest"][1] + 0.030, S[1] - 0.010, y)
    clav[side] = c * (1 - nk) * 0.92

# ---------- الساقان: التنورة والسروال بدالة واحدة فلا يخترق أحدهما الآخر ----------
hip = J["thighL"]
back = smoothstep(0.0, 0.07, hip[2] - z)
leg = 1 - smoothstep(hip[1] - 0.060 - 0.030 * back, hip[1] + 0.008 - 0.010 * back, y)
leg = np.where((reg == 1) | (reg == 2) | (reg == 3), 0, leg)
half = 0.010 + 0.032 * smoothstep(0.335, 0.46, y)
left = smoothstep(-1, 1, x / half)
seg = {}
for side, share in (("L", left), ("R", 1 - left)):
    kn, an = J["shin" + side], J["foot" + side]
    shin = 1 - smoothstep(kn[1] - 0.034, kn[1] + 0.034, y)
    foot = 1 - smoothstep(an[1] - 0.014, an[1] + 0.026, y + 0.20 * np.clip(an[2] - z, -0.06, 0.05))
    seg[side] = (leg * share, shin, foot)

# ---------- التجميع ----------
rest = np.ones(len(V))
for side in "LR":
    a = arm[side]
    E, K, H, S = J["foreArm" + side], J["fingers" + side], J["hand" + side], J["upperArm" + side]
    d1, d2 = unit(E - S), unit(H - E)
    d3, d4 = unit(K - H), None
    te = (V - E) @ unit(d1 + d2)
    tw = (V - H) @ unit(d2 + d3)
    s = 1 if side == "L" else -1
    d4 = unit(np.array([-s * 0.30, -0.95, 0.0]))
    tk = (V - K) @ unit(d3 + d4)
    fore = smoothstep(-0.026, 0.026, te)
    hand = smoothstep(-0.017, 0.017, tw)
    th = thumb
    fin = smoothstep(-0.010, 0.013, tk) * (1 - th)
    W["upperArm" + side] = a * (1 - fore)
    W["foreArm" + side] = a * fore * (1 - hand)
    W["hand" + side] = a * hand * (1 - fin) * (1 - th)
    W["fingers" + side] = a * hand * fin
    W["thumb" + side] = a * hand * th * (1 - fin)
    rest -= a
rest = np.clip(rest, 0, 1)
for side in "LR":
    lg, shin, foot = seg[side]
    W["thigh" + side] = rest * lg * (1 - shin)
    W["shin" + side] = rest * lg * shin * (1 - foot)
    W["foot" + side] = rest * lg * shin * foot
rest = rest * (1 - leg)
W["pelvis"] = rest * (1 - sp1)
W["spine"] = rest * sp1 * (1 - sp2)
up = rest * sp1 * sp2
W["head"] = up * head
W["neck"] = up * (nk - head)
up = up * (1 - nk)
for side in "LR":
    W["clav" + side] = up * clav[side]
W["chest"] = up * (1 - clav["L"] - clav["R"])

M = np.stack([W[b] for b in BONES], 1)
M = np.clip(M, 0, None)
M /= M.sum(1, keepdims=True)
M = smooth(M, 2, 0.5, mask=~(rigid | (thumb > 0.5)))
M[M < 0.012] = 0
order = np.argsort(-M, 1)
np.put_along_axis(M, order[:, 4:], 0, 1)
M /= M.sum(1, keepdims=True)
assert np.isfinite(M).all()
print("RIG", name, "verts", len(V), "max influences", int((M > 0).sum(1).max()), "rigid head", int(rigid.sum()))
for k in ("fingersL", "thumbL", "fingersR", "thumbR"):
    print("   ", k, np.round(J[k], 4))
for s in "LR":
    print("    palm", s, np.round(hn[s][0], 4), np.round(hn[s][1], 3))
J["root"] = np.zeros(3)
np.savez(f"{work}/{name}-rig.npz", J=np.stack([J[b] for b in BONES]), W=M, region=reg, col=col, rigid=rigid,
         palm=np.stack([hn[s][0] for s in "LR"]), normal=np.stack([hn[s][1] for s in "LR"]))
