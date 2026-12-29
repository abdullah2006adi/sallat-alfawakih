"""المرحلة 5-ب: مثلثات طوتها رقعتها فوق غيرها في الخامة، فيأخذ أحدهما لون الآخر. تُنقل جزراً صغيرة إلى فراغ الخامة بمقاسها نفسه.
python tools/blender/men_apart.py <name> <work_dir>   (بايثون عادي، ويُعاد تشغيله بلا ضرر)
"""
import sys

import numpy as np
from scipy import ndimage

name, work = sys.argv[1:3]
S, FINE = 1024, 2
GAP, EDGE = 18, 9  # بكسلات بين الجزيرة وجارتها، وبينها وبين حافة الخامة
F = np.load(f"{work}/{name}-low.npz")["F"]
data = dict(np.load(f"{work}/{name}-uv.npz"))
base = data.get("UV0", data["UV"]).astype(np.float64)
U = base * S


def raster(t, res):
    """نقاط الخامة التي يغطي المثلث مراكزها."""
    t = t * res
    x0, y0 = np.maximum(np.floor(t.min(0)).astype(int), 0)
    x1, y1 = np.ceil(t.max(0)).astype(int)
    gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
    (ax, ay), (bx, by), (cx, cy) = t
    d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if not gx.size or abs(d) < 1e-9:
        return np.zeros(0, int), np.zeros(0, int)
    u = ((gx - ax) * (cy - ay) - (gy - ay) * (cx - ax)) / d
    v = ((bx - ax) * (gy - ay) - (by - ay) * (gx - ax)) / d
    k = (u > 1e-6) & (v > 1e-6) & (u + v < 1 - 1e-6)
    return (gy[k] - 0.5).astype(int), (gx[k] - 0.5).astype(int)


def overlaps(tris):
    """أزواج المثلثات المتراكبة وعدد نقاط كل زوج."""
    tex, who = [], []
    for i in tris:
        yy, xx = raster(U[i], FINE)
        tex.append(yy * S * FINE + xx)
        who.append(np.full(len(yy), i))
    tex, who = np.concatenate(tex), np.concatenate(who)
    o = np.lexsort((who, tex))
    tex, who = tex[o], who[o]
    k = tex[1:] == tex[:-1]
    if not k.any():
        return np.zeros((0, 2), int), np.zeros(0, int)
    return np.unique(np.c_[who[:-1][k], who[1:][k]], axis=0, return_counts=True)


# جيران كل مثلث عبر ضلع لم تقطعه حدود الرقع
edge = {}
for i, f in enumerate(F):
    for k in range(3):
        a, b = (f[k], tuple(base[i, k])), (f[(k + 1) % 3], tuple(base[i, (k + 1) % 3]))
        edge.setdefault((a, b) if a < b else (b, a), []).append(i)
beside = [[] for _ in F]
for v in edge.values():
    if len(v) == 2:
        beside[v[0]].append(v[1])
        beside[v[1]].append(v[0])


def groups(tris):
    left, out = set(tris), []
    while left:
        todo, g = [left.pop()], []
        while todo:
            i = todo.pop()
            g.append(i)
            for j in beside[i]:
                if j in left:
                    left.remove(j)
                    todo.append(j)
        out.append(sorted(g))
    return out


area = np.abs((U[:, 1, 0] - U[:, 0, 0]) * (U[:, 2, 1] - U[:, 0, 1]) - (U[:, 1, 1] - U[:, 0, 1]) * (U[:, 2, 0] - U[:, 0, 0])) / 2
pairs, count = overlaps(range(len(F)))
before = int(count.sum() / FINE ** 2)
move = set()
parts = groups(np.unique(pairs).tolist())
of = {i: g for g, p in enumerate(parts) for i in p}
touch = {}
for (a, b), n in zip(pairs, count):
    if of[a] != of[b]:
        touch.setdefault(of[a], set()).add(of[b])
        touch.setdefault(of[b], set()).add(of[a])
gone = set()
for g in sorted(range(len(parts)), key=lambda g: area[parts[g]].sum()):  # الأصغر من كل طرفين هو الذي يُنقل
    if touch.get(g, set()) - gone:
        gone.add(g)
        move.update(parts[g])
weight = {}
for (a, b), n in zip(pairs, count):
    if a not in move and b not in move:
        weight[(a, b)] = n
while weight:
    s = {}
    for (a, b), n in weight.items():
        s[a] = s.get(a, 0) + n
        s[b] = s.get(b, 0) + n
    t = max(s, key=lambda i: s[i] / area[i] ** 0.5)
    move.add(t)
    weight = {p: n for p, n in weight.items() if t not in p}

islands = []
for g in groups(move):
    p, _ = overlaps(g)
    islands += [g] if not len(p) else [[i] for i in g]

taken = np.zeros((S, S), bool)
for i in range(len(F)):
    if i not in move:
        yy, xx = raster(U[i], 1)
        taken[yy, xx] = True
for q in data["lid"] * S:
    for t in (q[[0, 1, 2]], q[[0, 2, 3]]):
        yy, xx = raster(t.astype(np.float64), 1)
        taken[yy, xx] = True
disc = np.hypot(*np.mgrid[-GAP:GAP + 1, -GAP:GAP + 1]) <= GAP
taken = ndimage.binary_dilation(taken, disc)
taken[:EDGE] = taken[-EDGE:] = taken[:, :EDGE] = taken[:, -EDGE:] = True
new, lost = U.copy(), 0
size = [np.ptp(U[g].reshape(-1, 2), 0) for g in islands]
for q in sorted(range(len(islands)), key=lambda q: -size[q].max()):
    g = islands[q]
    lowest = np.floor(U[g].reshape(-1, 2).min(0)).astype(int)
    w, h = np.ceil(U[g].reshape(-1, 2).max(0)).astype(int) - lowest
    sums = np.pad(np.cumsum(np.cumsum(taken, 0), 1), ((1, 0), (1, 0)))
    free = sums[h:, w:] - sums[:-h, w:] - sums[h:, :-w] + sums[:-h, :-w] == 0
    at = np.argwhere(free)
    if not len(at):
        lost += 1
        continue
    y, x = at[0]
    new[g] = U[g] + ([x, y] - lowest)
    mine = np.zeros((h + 2 * GAP, w + 2 * GAP), bool)
    mine[GAP:-GAP, GAP:-GAP] = True
    y0, x0 = max(y - GAP, 0), max(x - GAP, 0)
    part = ndimage.binary_dilation(mine, disc)[y0 - y + GAP:, x0 - x + GAP:]
    part = part[:S - y0, :S - x0]
    taken[y0:y0 + part.shape[0], x0:x0 + part.shape[1]] |= part
U = new
after = int(overlaps(range(len(F)))[1].sum() / FINE ** 2)
data["UV0"] = base.astype(np.float32)
data["UV"] = (new / S).astype(np.float32)
np.savez(f"{work}/{name}-uv.npz", **data)
print("APART", name, "overlapping texels", before, "->", after, "triangles moved", len(move), "islands", len(islands), "without room", lost)
