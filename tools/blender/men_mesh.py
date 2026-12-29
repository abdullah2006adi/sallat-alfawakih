"""أدوات شبكات مشتركة لمراحل الرجال التي تعمل ببايثون عادي (numpy وscipy) خارج Blender."""
import io
import json
import struct

import numpy as np
import scipy.sparse as sp
from PIL import Image


def glb_images(path):
    """صور خامات GLB بالترتيب: اللون، والخشونة، والناظم."""
    b = open(path, "rb").read()
    cl = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + cl])
    off = 20 + cl + 8

    def tex(ref):
        im = j["images"][j["textures"][ref["index"]]["source"]]
        v = j["bufferViews"][im["bufferView"]]
        o = off + v.get("byteOffset", 0)
        return np.asarray(Image.open(io.BytesIO(b[o:o + v["byteLength"]])).convert("RGB"))

    m = j["materials"][0]
    return tex(m["pbrMetallicRoughness"]["baseColorTexture"]), tex(m["normalTexture"])


def read_glb(path):
    """شبكات ملف men_build.py الخام: {اسم العقدة: {اسم الصفة: مصفوفة، وindices}}."""
    b = open(path, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + n])

    def acc(i):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        dt = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[a["componentType"]]
        c = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
        return np.frombuffer(b, dt, a["count"] * c, 28 + n + v.get("byteOffset", 0)).reshape(a["count"], c)

    out = {}
    for nd in j["nodes"]:
        if "mesh" in nd:
            p = j["meshes"][nd["mesh"]]["primitives"][0]
            out[nd["name"]] = {k: acc(i) for k, i in p["attributes"].items()} | {"indices": acc(p["indices"]).reshape(-1, 3)}
    return out


def sample(img, uv):
    """عينة خطية من صورة عند إحداثيات glTF (v إلى أسفل). تعيد قيماً بين 0 و1."""
    h, w = img.shape[:2]
    x = np.mod(uv[..., 0], 1) * w - 0.5
    y = np.mod(uv[..., 1], 1) * h - 0.5
    x0, y0 = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    x1, y1 = np.clip(x0 + 1, 0, w - 1), np.clip(y0 + 1, 0, h - 1)
    x0, y0 = np.clip(x0, 0, w - 1), np.clip(y0, 0, h - 1)
    a = img[y0, x0] * (1 - fx) + img[y0, x1] * fx
    b = img[y1, x0] * (1 - fx) + img[y1, x1] * fx
    return (a * (1 - fy) + b * fy) / 255.0


def edges_of(F):
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    return np.unique(np.sort(e, 1), axis=0)


def adjacency(F, n):
    e = edges_of(F)
    d = np.ones(len(e) * 2)
    return sp.csr_matrix((d, (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(n, n))


def grow(A, mask, n=1):
    m = mask.copy()
    for _ in range(n):
        m |= (A @ m.astype(np.float32)) > 0
    return m


def flood(A, seeds, allowed):
    """كل ما يتصل بالبذور دون الخروج من المسموح."""
    m = seeds & allowed
    while True:
        n = (((A @ m.astype(np.float32)) > 0) & allowed) | m
        if n.sum() == m.sum():
            return n
        m = n


def flood_fast(A, seeds, allowed):
    idx = np.where(allowed)[0]
    sub = A[idx][:, idx]
    _, lab = sp.csgraph.connected_components(sub, directed=False)
    good = np.unique(lab[seeds[idx]])
    out = np.zeros(len(allowed), bool)
    out[idx] = np.isin(lab, good)
    return out


def tri_normals(V, F):
    n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    return n


def vertex_normals(V, F):
    """نواظم ملساء موزونة بزاوية الركن، فلا تتأثر بشكل المثلثات."""
    fn = tri_normals(V, F)
    fn /= np.linalg.norm(fn, axis=1, keepdims=True) + 1e-20
    N = np.zeros_like(V)
    for k in range(3):
        a = V[F[:, (k + 1) % 3]] - V[F[:, k]]
        b = V[F[:, (k + 2) % 3]] - V[F[:, k]]
        c = (a * b).sum(1) / (np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1) + 1e-20)
        w = np.arccos(np.clip(c, -1, 1))
        np.add.at(N, F[:, k], fn * w[:, None])
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-20)


def cot_laplacian(V, F, scale=None):
    """لابلاسيان بأوزان الظل، مع مقياس اختياري لكل رأس، وكتلة كل رأس."""
    n = len(V)
    I, J, W = [], [], []
    area = np.linalg.norm(tri_normals(V, F), axis=1) / 2
    for k in range(3):
        i, j, o = F[:, (k + 1) % 3], F[:, (k + 2) % 3], F[:, k]
        a, b = V[i] - V[o], V[j] - V[o]
        cot = (a * b).sum(1) / (np.linalg.norm(np.cross(a, b), axis=1) + 1e-12)
        w = np.clip(cot, 0.05, 8) * 0.5
        if scale is not None:
            w = w * (scale[i] + scale[j]) / 2
        I += [i, j]
        J += [j, i]
        W += [w, w]
    A = sp.csr_matrix((np.concatenate(W), (np.concatenate(I), np.concatenate(J))), shape=(n, n))
    L = sp.diags(np.asarray(A.sum(1)).ravel()) - A
    m = np.zeros(n)
    for k in range(3):
        np.add.at(m, F[:, k], area / 3)
    return L.tocsc(), m


def lid_xy(eye, s, t):
    """موضع نقطة من رقعة الجفن: s عرضاً وt ارتفاعاً من 0 إلى 1. لوزية تغطي العين ورموشها ولا تبلغ الحاجب."""
    ex, ey, hw, hh = eye
    c = 2 * np.asarray(s, float) - 1
    h = hh * 1.42 * (0.22 + 0.78 * np.sqrt(np.clip(1 - c * c, 0, 1)))
    return ex + c * hw * 1.24, ey - 0.10 * hh + (2 * np.asarray(t, float) - 1) * h


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)
