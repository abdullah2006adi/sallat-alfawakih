"""المرحلة 7: يكتب ملف GLB الخام لرجل: الجسم والجفنان والهيكل والخامتان. (بايثون عادي)
python tools/blender/men_build.py <name> <work_dir>
الناتج: <name>.glb قبل الضغط، وmen-<name>.json فيه المفاصل والراحتان والعينان بالمتر.

يُكتب الملف مباشرة لا عبر مصدّر Blender: عظام بلا دوران ولا مقياس، ورأس كل عظمة على مفصلها بالضبط،
ونواظم الجسم هي نفسها التي خُبز عليها الناظم.
"""
import json
import struct
import sys

import numpy as np

from men_data import BONES, FACE, HEIGHT, PARENT
from men_mesh import lid_xy, tri_normals, vertex_normals

name, work = sys.argv[1:3]
H = HEIGHT[name]
lo, rg, uv = (np.load(f"{work}/{name}-{k}.npz") for k in ("low", "rig", "uv"))
V, F, W, J = lo["V"].astype(np.float64), lo["F"], rg["W"], rg["J"].copy()
N = vertex_normals(V, F)

# ---------- الأصل بين القدمين، والقدمان على الأرض ----------
feet = []
for s in (1, -1):
    q = V[(V[:, 0] * s > 0) & (V[:, 1] < 0.02)]
    feet.append((q.min(0) + q.max(0)) / 2)
shift = -np.mean(feet, 0)
shift[1] = -V[:, 1].min()
tall = np.ptp(V[:, 1])
K = H / tall


def metres(p):
    return (np.asarray(p, np.float64) + shift) * K


J = metres(J)
J[0] = 0  # root في الأصل

# ---------- الجسم: يُقسم الرأس حيث تنقطع الخامة ----------
C = uv["UV"].reshape(-1, 2).astype(np.float64)
key = np.c_[F.ravel(), np.round(C * 8192)].astype(np.int64)
_, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
inv = inv.ravel()
src = F.ravel()[first]
BV, BN, BW = metres(V[src]), N[src], W[src]
BU = C[first].copy()
BU[:, 1] = 1 - BU[:, 1]
BF = inv.reshape(-1, 3)


def influences(w):
    o = np.argsort(-w, 1, kind="stable")[:, :4]
    v = np.take_along_axis(w, o, 1)
    v = v / v.sum(1, keepdims=True)
    return np.where(v > 0, o, 0).astype(np.uint8), v.astype(np.float32)


BJ, BWt = influences(BW)

# ---------- الجفنان: رقعتان ملتصقتان بالوجه المخفف عند حدودهما، وأمامه بأقل من ملّيمتر في وسطهما ----------
eyes, LV, LN, LU, LF = [], [], [], [], []
nx, ny, sub = 14, 7, 4
FN = tri_normals(V, F)
for k, eye in enumerate(FACE[name]["eyes"]):
    ex, ey, hw, hh = eye
    q = V[F]
    near = (np.abs(q[..., 0] - ex).min(1) < hw * 1.6) & (np.abs(q[..., 1] - ey).min(1) < hh * 2) & (q[..., 2].min(1) > 0) & (FN[:, 2] > 0)
    T, NT = q[near], N[F[near]]
    a, e1, e2 = T[:, 0], T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]
    det = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]

    def face_at(X, Y):
        """عمق الوجه المخفف وناظمه عند كل نقطة ينظر إليها من الأمام."""
        dx, dy = X.reshape(-1, 1) - a[:, 0], Y.reshape(-1, 1) - a[:, 1]
        u = (dx * e2[:, 1] - dy * e2[:, 0]) / det
        v = (e1[:, 0] * dy - e1[:, 1] * dx) / det
        z = np.where((u > -1e-6) & (v > -1e-6) & (u + v < 1 + 1e-6), a[:, 2] + u * e1[:, 2] + v * e2[:, 2], -9)
        i = z.argmax(1)
        r = np.arange(len(i))
        assert z[r, i].min() > -1, "نقطة من الجفن خارج الوجه"
        w = np.stack([1 - u[r, i] - v[r, i], u[r, i], v[r, i]], 1)
        return z[r, i].reshape(X.shape), np.einsum("ij,ijk->ik", w, NT[i]).reshape(X.shape + (3,))

    def grid(a_, b_):
        s, t = np.meshgrid(np.linspace(0, 1, a_ + 1), np.linspace(0, 1, b_ + 1))
        return s, t, np.clip(1 - np.maximum(np.abs(2 * s - 1), np.abs(2 * t - 1)), 0, 1)

    s, t, mid = grid(nx, ny)
    X, Y = lid_xy(eye, s, t)
    D, SN = face_at(X, Y)
    fs, ft, fm = grid(nx * sub, ny * sub)
    # النقاط الدقيقة تقع على الرقعة المرسومة نفسها، أي على خلاياها لا على المنحنى
    i0, j0 = np.minimum((ft * ny).astype(int), ny - 1), np.minimum((fs * nx).astype(int), nx - 1)
    wy, wx = ft * ny - i0, fs * nx - j0
    blend = lambda M: M[i0, j0] * (1 - wy) * (1 - wx) + M[i0, j0 + 1] * (1 - wy) * wx + M[i0 + 1, j0] * wy * (1 - wx) + M[i0 + 1, j0 + 1] * wy * wx  # noqa: E731
    DF = face_at(blend(X), blend(Y))[0]
    lift = lambda q: 0.00018 + 0.00030 * np.minimum(1, q * 3)  # noqa: E731
    Z = D + lift(mid)
    for r in range(60):
        if r in (15, 30):  # يُملَّس باطن الرقعة ثم يُرفع ثانية حيث انغمس
            for _ in range(3):
                Z[1:-1, 1:-1] = 0.5 * Z[1:-1, 1:-1] + 0.125 * (Z[:-2, 1:-1] + Z[2:, 1:-1] + Z[1:-1, :-2] + Z[1:-1, 2:])
        short = DF + lift(fm) - blend(Z)
        if r > 30 and short.max() < 2e-5:
            break
        up = np.zeros_like(Z)
        for di, dj, w in ((0, 0, (1 - wy) * (1 - wx)), (0, 1, (1 - wy) * wx), (1, 0, wy * (1 - wx)), (1, 1, wy * wx)):
            np.maximum.at(up, (i0 + di, j0 + dj), np.where(w > 0.2, short, 0))
        Z += np.maximum(up, 0) * 0.8
    G = np.stack([X, Y, Z], 2)
    n = np.cross(np.gradient(G, axis=1), np.gradient(G, axis=0))
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    w = np.minimum(1, mid * 2.5)[..., None]
    n = n * w * 0.6 + SN * (1 - 0.6 * w)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    c = 2 * s - 1
    gap = blend(Z) - DF
    q = uv["lid"][k]
    u = q[0] + s[..., None] * (q[1] - q[0]) + t[..., None] * (q[3] - q[0])
    base = sum(len(p) for p in LV)
    LV.append(metres(G.reshape(-1, 3)))
    LN.append(n.reshape(-1, 3))
    LU.append(np.stack([u[..., 0], 1 - u[..., 1]], 2).reshape(-1, 2))
    for r in range(ny):
        for m in range(nx):
            i = base + r * (nx + 1) + m
            LF += [(i, i + 1, i + nx + 2), (i, i + nx + 2, i + nx + 1)]
    eyes.append(metres([ex, ey, face_at(np.array([ex]), np.array([ey]))[0][0]]))
    print("    lid", k, "in front of the face, mm:", np.round(gap.min() * H * 1000, 2), "to", np.round(gap.max() * H * 1000, 2), "mean", np.round(gap.mean() * H * 1000, 2))
LV, LN, LU, LF = np.concatenate(LV), np.concatenate(LN), np.concatenate(LU), np.array(LF)
LW = np.zeros((len(LV), len(BONES)))
LW[:, BONES.index("head")] = 1
LJ, LWt = influences(LW)

# ---------- الكتابة ----------
blob, views, accs = bytearray(), [], []


def view(data, target=None):
    while len(blob) % 4:
        blob.append(0)
    v = {"buffer": 0, "byteOffset": len(blob), "byteLength": len(data)}
    if target:
        v["target"] = target
    blob.extend(data)
    views.append(v)
    return len(views) - 1


def acc(a, kind, target=34962, bounds=False):
    ct = {np.dtype(np.float32): 5126, np.dtype(np.uint8): 5121, np.dtype(np.uint16): 5123, np.dtype(np.uint32): 5125}[a.dtype]
    d = {"bufferView": view(a.tobytes(), target), "componentType": ct, "count": len(a), "type": kind}
    if bounds:
        d["min"], d["max"] = a.min(0).tolist(), a.max(0).tolist()
    accs.append(d)
    return len(accs) - 1


def primitive(P, N_, U, Jn, Wt, T):
    idx = T.astype(np.uint16 if len(P) < 65535 else np.uint32).ravel()
    return {"attributes": {"POSITION": acc(P.astype(np.float32), "VEC3", bounds=True), "NORMAL": acc(N_.astype(np.float32), "VEC3"), "TEXCOORD_0": acc(U.astype(np.float32), "VEC2"),
                           "JOINTS_0": acc(Jn, "VEC4"), "WEIGHTS_0": acc(Wt, "VEC4")}, "indices": acc(idx, "SCALAR", 34963), "material": 0, "mode": 4}


meshes = [{"name": "bodyMesh", "primitives": [primitive(BV, BN, BU, BJ, BWt, BF)]}, {"name": "lidsMesh", "primitives": [primitive(LV, LN, LU, LJ, LWt, LF)]}]
nodes = []
for i, b in enumerate(BONES):
    p = PARENT[b]
    nodes.append({"name": b, "translation": (J[i] - (J[BONES.index(p)] if p else 0)).tolist()})
for i, b in enumerate(BONES):
    kids = [k for k, c in enumerate(BONES) if PARENT[c] == b]
    if kids:
        nodes[i]["children"] = kids
ib = np.tile(np.eye(4, dtype=np.float32), (len(BONES), 1, 1))
ib[:, 3, :3] = -J  # أعمدة: الإزاحة في آخر أربعة أرقام
nodes += [{"name": "body", "mesh": 0, "skin": 0}, {"name": "lids", "mesh": 1, "skin": 0}]
images = []
for k in ("albedo", "normal"):
    images.append({"name": f"{name}-{k}", "mimeType": "image/png", "bufferView": view(open(f"{work}/{name}-{k}.png", "rb").read())})
doc = {
    "asset": {"version": "2.0", "generator": "men_build.py"}, "scene": 0,
    "scenes": [{"name": name, "nodes": [0, len(BONES), len(BONES) + 1]}],
    "nodes": nodes, "meshes": meshes,
    "skins": [{"name": "rig", "joints": list(range(len(BONES))), "skeleton": 0, "inverseBindMatrices": acc(ib.reshape(-1, 16), "MAT4", None)}],
    "materials": [{"name": name, "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0, "roughnessFactor": 0.85}, "normalTexture": {"index": 1}}],
    "textures": [{"source": 0, "sampler": 0}, {"source": 1, "sampler": 0}], "images": images,
    "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}],
    "accessors": accs, "bufferViews": views,
}
while len(blob) % 4:
    blob.append(0)
doc["buffers"] = [{"byteLength": len(blob)}]
js = json.dumps(doc, separators=(",", ":")).encode()
js += b" " * (-len(js) % 4)
with open(f"{work}/{name}.glb", "wb") as f:
    f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(js) + len(blob)))
    f.write(struct.pack("<I4s", len(js), b"JSON") + js + struct.pack("<I4s", len(blob), b"BIN\0") + blob)

r = lambda v: [round(float(q), 4) for q in v]  # noqa: E731
sole = {s: round(float(BV[(BV[:, 0] * k > 0) & (BV[:, 1] < 0.1), 1].min()), 4) for s, k in (("L", 1), ("R", -1))}
info = {"height": H, "joints": {b: r(J[i]) for i, b in enumerate(BONES) if b != "root"},
        "eyes": {s: r(eyes[i]) for i, s in enumerate("LR")},
        "palm": {s: {"pos": r(metres(rg["palm"][i])), "normal": r(rg["normal"][i] / np.linalg.norm(rg["normal"][i]))} for i, s in enumerate("LR")},
        "sole": sole, "tris": len(BF) + len(LF)}
json.dump(info, open(f"{work}/men-{name}.json", "w", encoding="utf-8"), ensure_ascii=False)
print("BUILD", name, "verts", len(BV), "from", len(V), "tris", len(BF), "+", len(LF), "height", round(np.ptp(BV[:, 1]), 4), "shift m", np.round(shift * K, 4), "sole", sole, "KB", (28 + len(js) + len(blob)) // 1024)
