"""المرحلة 5أ: يقسم سطح المجسم المخفف إلى رقع قليلة تصلح للفرد: الوجه رقعة واحدة، وكل كف ظهر وباطن، والباقي حسب الاتجاه.
python tools/blender/men_charts.py <name> <work_dir>
الناتج: <name>-charts.npz (chart لكل مثلث، وscale لكل رقعة)
"""
import heapq
import sys

import numpy as np

from men_data import BONES
from men_mesh import adjacency, tri_normals

name, work = sys.argv[1:3]
lo, rg = np.load(f"{work}/{name}-low.npz"), np.load(f"{work}/{name}-rig.npz")
V, F, W = lo["V"], lo["F"], rg["W"]
m = len(F)
A = adjacency(F, len(V))
deg = np.asarray(A.sum(1)).ravel()
S = V.copy()
for _ in range(9):
    S = 0.5 * S + 0.5 * (A @ S) / deg[:, None]
fn = tri_normals(S, F)
fn /= np.linalg.norm(fn, axis=1, keepdims=True) + 1e-20
area = np.linalg.norm(tri_normals(V, F), axis=1) / 2
C = V[F].mean(1)

# جيران كل مثلث وطول الحد المشترك
E = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1)
fid = np.tile(np.arange(m), 3)
slot = np.repeat(np.arange(3), m)
o = np.lexsort((E[:, 1], E[:, 0]))
same = (E[o[1:]] == E[o[:-1]]).all(1)
same &= ~np.r_[False, same[:-1]] & ~np.r_[same[1:], False]  # الحد المعيب الذي يجمع ثلاثة مثلثات أو أكثر لا يُعد جواراً
nb = np.full((m, 3), -1)
i, j = o[:-1][same], o[1:][same]
nb[fid[i], slot[i]] = fid[j]
nb[fid[j], slot[j]] = fid[i]
elen = np.linalg.norm(V[F] - V[F[:, [1, 2, 0]]], axis=2)

B = {b: k for k, b in enumerate(BONES)}


def share(*bones):
    return W[:, [B[b] for b in bones]].sum(1)[F].mean(1)


zone = np.zeros(m, int)  # 0 جذع وساقان
zone[share("head", "neck") > 0.5] = 1
for k, s in ((2, "L"), (3, "R")):
    zone[share("upperArm" + s, "foreArm" + s, "hand" + s, "fingers" + s, "thumb" + s) > 0.5] = k
    zone[share("hand" + s, "fingers" + s, "thumb" + s) > 0.5] = k + 2
    zone[share("foot" + s) > 0.5] = k + 4


def majority(lab, mask, n):
    """تنعيم حدود الرقع: المثلث يتبع جاريه إن اتفقا على غير رقعته."""
    for _ in range(n):
        l = np.where(nb >= 0, lab[nb], -9)
        a = np.where((l[:, 0] == l[:, 1]) | (l[:, 0] == l[:, 2]), l[:, 0], np.where(l[:, 1] == l[:, 2], l[:, 1], lab))
        ch = mask & (a != lab) & (a >= 0)
        if not ch.any():
            break
        lab = np.where(ch, a, lab)
    return lab


def pieces(lab):
    """كل رقعة غير متصلة تُفصل إلى رقع."""
    out = np.full(m, -1)
    k = 0
    for f in range(m):
        if out[f] >= 0:
            continue
        st = [f]
        out[f] = k
        while st:
            a = st.pop()
            for g in nb[a]:
                if g >= 0 and out[g] < 0 and lab[g] == lab[f]:
                    out[g] = k
                    st.append(g)
        k += 1
    return out, k


def cluster(mask, K, lam=0.16, iters=10):
    ids = np.where(mask)[0]
    R2 = area[ids].sum() / K / np.pi
    # بذور متباعدة في الموضع والاتجاه معاً
    q = np.c_[C[ids] / np.sqrt(R2) * 0.45, fn[ids]]
    seeds = [int(np.argmax(area[ids]))]
    d = ((q - q[seeds[0]]) ** 2).sum(1)
    for _ in range(K - 1):
        k = int(np.argmax(d))
        seeds.append(k)
        d = np.minimum(d, ((q - q[k]) ** 2).sum(1))
    seeds = ids[seeds]
    N, X = fn[seeds].copy(), C[seeds].copy()
    for it in range(iters):
        lab = np.full(m, -1)
        h = [(0.0, int(s), c) for c, s in enumerate(seeds)]
        heapq.heapify(h)
        while h:
            _, f, c = heapq.heappop(h)
            if lab[f] >= 0:
                continue
            lab[f] = c
            for g in nb[f]:
                if g >= 0 and mask[g] and lab[g] < 0:
                    dx = C[g] - X[c]
                    heapq.heappush(h, (1 - fn[g] @ N[c] + lam * (dx @ dx) / R2, int(g), c))
        for c in range(K):
            k = np.where(lab == c)[0]
            if not len(k):
                continue
            v = (fn[k] * area[k, None]).sum(0)
            N[c] = v / (np.linalg.norm(v) + 1e-12)
            X[c] = (C[k] * area[k, None]).sum(0) / area[k].sum()
            cost = 1 - fn[k] @ N[c] + lam * ((C[k] - X[c]) ** 2).sum(1) / R2
            seeds[c] = k[np.argmin(cost)]
    return lab


lab = np.full(m, -1)
nxt = 0
# الوجه: رقعة واحدة من منابت الشعر إلى أسفل الذقن أو اللحية
y0 = {"youth": 0.846, "farmer": 0.826, "elder": 0.806}[name]
face = (zone == 1) & (C[:, 1] > y0) & (C[:, 1] < (0.932 if name == "elder" else 0.944)) & (np.abs(C[:, 0]) < 0.050) & (C[:, 2] > 0.012) & (fn[:, 2] > 0.12)
t = majority(face.astype(int), zone == 1, 12) == 1
p, k = pieces(t.astype(int))
big = np.argmax(np.bincount(p, weights=t * 1.0))
face = p == big
q, k = pieces(face.astype(int))  # ثقوب صغيرة داخل الوجه تُضم إليه
cnt = np.bincount(q)
outer = np.bincount(q, weights=(~face) * 1.0).argmax()
face |= (cnt[q] < 160) & (q != outer) & (zone == 1)
lab[face] = nxt
FACE = nxt
nxt += 1
hands = []
for k, s in ((4, 0), (5, 1)):
    z = zone == k
    side = (fn @ rg["normal"][s] > 0.05).astype(int)
    side = majority(np.where(z, side, -5), z, 25)
    for v in (0, 1):
        lab[z & (side == v)] = nxt
        hands.append(nxt)
        nxt += 1
K = {"youth": {0: 21, 1: 8, 2: 5, 3: 5, 6: 4, 7: 4}, "farmer": {0: 22, 1: 7, 2: 5, 3: 5, 6: 4, 7: 4}, "elder": {0: 21, 1: 16, 2: 5, 3: 5, 6: 4, 7: 4}}[name]
for z, k in K.items():
    mask = (zone == z) & (lab < 0)
    p, n = pieces(np.where(mask, 1, 0))
    l = cluster(mask, k)
    lab = np.where(mask & (l >= 0), l + nxt, lab)
    nxt += k
rest = lab < 0  # جزر لم تصلها بذرة
if rest.any():
    p, n = pieces(np.where(rest, 1, 0))
    lab[rest] = nxt + p[rest]
lab = majority(lab, ~face, 6)
tag = np.where(lab == FACE, 1, np.where(np.isin(lab, hands), 2, 0))

# دمج الفتات في أطول جار
for _ in range(12):
    p, n = pieces(lab)
    size = np.bincount(p, minlength=n)
    ar = np.bincount(p, weights=area, minlength=n)
    small = np.where((size < 26) | (ar < 0.00012))[0]
    if not len(small):
        break
    done = 0
    for c in small[np.argsort(ar[small])]:
        f = np.where(p == c)[0]
        w = {}
        for a in f:
            for s in range(3):
                g = nb[a, s]
                if g >= 0 and p[g] != c:
                    w[p[g]] = w.get(p[g], 0) + elen[a, s]
        if w:
            b = max(w, key=w.get)
            lab[f] = lab[np.where(p == b)[0][0]]
            done += 1
    if not done:
        break
p, n = pieces(lab)
scale = np.ones(n)
for c in range(n):
    f = p == c
    if (tag[f] == 1).mean() > 0.5:
        scale[c] = 1.6
    elif (tag[f] == 2).mean() > 0.5:
        scale[c] = 1.12
    else:
        nrm = (fn[f] * area[f, None]).sum(0)
        nrm /= np.linalg.norm(nrm) + 1e-12
        y = (C[f, 1] * area[f]).sum() / area[f].sum()
        if nrm[1] < -0.75:  # ما ينظر إلى الأرض لا يُرى تقريباً
            scale[c] = 0.7
        elif zone[f].min() == 1 and nrm[2] < -0.2:
            scale[c] = 0.92

# شقوق إضافية للرقع التي على شكل كيس (طرف خصلة شعر، وحافة نعل): من أبعد نقطة إلى حد الرقعة
slits = set()
tight = []
if "split" in sys.argv:
    old = np.load(f"{work}/{name}-charts.npz")
    p, scale, n = old["chart"], old["scale"], len(old["scale"])
    slits = {tuple(v) for v in old["slits"].tolist()}
    tight = np.load(f"{work}/{name}-split.npy").tolist()
    for c in sorted({q for q, _ in tight}):
        f = np.where(p == c)[0]
        if sum((int(a), s) in slits for a in f for s in range(3)) < 24:
            continue
        # لم تنفع الشقوق: تُقسم الرقعة ثلاثة أجزاء متباعدة، وكل مثلث لأقرب بذرة على السطح
        own = {}
        for K in range(1, 5):
            d = {int(s): 0.0 for s in (own.get("seeds") or [f[0]])}
            lab_ = {s: i for i, s in enumerate(d)}
            h = [(0.0, s) for s in d]
            heapq.heapify(h)
            while h:
                w, a = heapq.heappop(h)
                if w > d[a]:
                    continue
                for g in map(int, nb[a]):
                    if g >= 0 and p[g] == c:
                        e = w + float(np.linalg.norm(C[a] - C[g]))
                        if e < d.get(g, 1e9):
                            d[g], lab_[g] = e, lab_[a]
                            heapq.heappush(h, (e, g))
            if K < 4:
                far = max(d, key=d.get)
                own["seeds"] = ([] if K == 1 else own["seeds"]) + [far]
        extra = len(scale)
        scale = np.r_[scale, [scale[c]] * 2]
        for a, i in lab_.items():
            if i:
                p[a] = extra + i - 1
        slits = {q for q in slits if q[0] not in set(f.tolist())}
        tight = [q for q in tight if q[0] != c]
        n = len(scale)
        print("CHARTS", name, "divided", c, len(f), np.bincount(list(lab_.values())))
def disk(faces, cut, slit=0):
    """يفتح الرقعة بأقصر قصات حتى تصير قرصاً: يصل ثقوبها بحدها، ويقطع الأنفاق (خصلات الشعر والأربطة).
    شجرة أقصر المسارات من الحد، ثم أكبر شجرة ممتدة في الشبكة الثنائية، وما بقي بينهما هو القصات."""
    idx = {int(f): i for i, f in enumerate(faces)}
    par = list(range(3 * len(faces)))

    def find(a):
        while par[a] != a:
            par[a] = par[par[a]]
            a = par[a]
        return a

    inner = []
    for f, i in idx.items():
        for s in range(3):
            g = int(nb[f, s])
            if g in idx and (f, s) not in cut:
                j = idx[g]
                for v in (F[f, s], F[f, (s + 1) % 3]):
                    a, b = 3 * i + int(np.where(F[f] == v)[0][0]), 3 * j + int(np.where(F[g] == v)[0][0])
                    par[find(a)] = find(b)
                if f < g:
                    inner.append((f, s, i, j))
    root = [find(a) for a in range(3 * len(faces))]
    vs = {r: k for k, r in enumerate(sorted(set(root)))}
    at = lambda i, s: vs[root[3 * i + s % 3]]  # noqa: E731
    seen = {(f, s) for f, s, _, _ in inner}
    border, edges = set(), []
    for f, i in idx.items():
        for s in range(3):
            g = int(nb[f, s])
            if g in idx and (f, s) not in cut:
                continue
            border |= {at(i, s), at(i, s + 1)}
            edges.append((at(i, s), at(i, s + 1), 0.0, None))
    ne = len(inner) + len(edges)
    chi = len(vs) - ne + len(faces)
    if chi == 1 and not slit:
        return []
    for k, (f, s, i, j) in enumerate(inner):
        edges.append((at(i, s), at(i, s + 1), float(elen[f, s]), k))
    if not border:
        border = {0}
    g = {}
    for a, b, w, k in edges:
        g.setdefault(a, []).append((b, w, k))
        g.setdefault(b, []).append((a, w, k))
    dist = {v: 0.0 for v in border}
    up = {}
    h = [(0.0, v) for v in border]
    heapq.heapify(h)
    while h:
        d, v = heapq.heappop(h)
        if d > dist[v]:
            continue
        for b, w, k in g.get(v, ()):
            if k is None:
                continue
            if d + w < dist.get(b, 1e9):
                dist[b] = d + w
                up[b] = (v, k)
                heapq.heappush(h, (d + w, b))
    if slit:
        v = max((at(idx[slit - 1], s) for s in range(3)), key=lambda q: dist.get(q, 0))
        out = set()
        while v in up:
            v, e = up[v]
            out.add(e)
        return [(inner[k][0], inner[k][1]) for k in out]
    tree = {k for _, k in up.values()}
    cand = []
    for k, (f, s, i, j) in enumerate(inner):
        if k not in tree:
            cand.append((dist[at(i, s)] + float(elen[f, s]) + dist[at(i, s + 1)], k, i, j))
    cand.sort(reverse=True)
    par = list(range(len(faces)))
    out = set()
    for _, k, i, j in cand:
        a, b = find(i), find(j)
        if a != b:
            par[a] = b
            continue
        f, s, i, _ = inner[k]
        out.add(k)
        for v in (at(i, s), at(i, s + 1)):
            while v in up:
                v, e = up[v]
                out.add(e)
    return [(inner[k][0], inner[k][1]) for k in out]


def add(pairs, *sets):
    for a, s in pairs:
        g = int(nb[a, s])
        for q in sets:
            q.add((int(a), int(s)))
            q.add((g, int(np.where(nb[g] == a)[0][0])))


cut = set(slits)
bad = []
for c in range(n):
    f = np.where(p == c)[0]
    for _ in range(4):
        new = disk(f, cut)
        if not new:
            break
        add(new, cut)
    else:
        bad.append(c)
    for q, face_id in tight:
        if q == c:
            add(disk(f, cut, slit=face_id + 1), cut, slits)
other = np.where(nb >= 0, p[nb], -1)
seam = other != p[:, None]
for a, s in cut:
    seam[a, s] = True
e = np.unique(np.sort(np.stack([F, F[:, [1, 2, 0]]], 2)[seam], 1), axis=0)
print("CHARTS", name, n, "charts; face", int((tag == 1).sum()), "tris; smallest", np.sort(np.bincount(p))[:5], "extra cuts", len(cut) // 2, "slits", len(slits) // 2, "not disk", bad, "seam edges", len(e), "of", 3 * m // 2)
np.savez(f"{work}/{name}-charts.npz", chart=p, scale=scale, seam=e, slits=np.array(sorted(slits), int).reshape(-1, 2))
