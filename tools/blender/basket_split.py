"""يقرأ مجسم Tripo (السلة واليدان قطعة واحدة) ويفصل اليد اليسرى عن الجدار، باللون وبالبعد عن سطح الجدار.

python basket_split.py <basket.glb الخام> <مجلد work/props/basket>
الخرج: basket_raw.npz وhand_seg.npz لملف basket_hands.py، وtripo_img0.png (اللون) وtripo_img2.png (الاتجاهات) لملف basket_low.py.
"""
import io
import json
import os
import struct
import sys

import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

Image.MAX_IMAGE_PIXELS = None
src, out = sys.argv[1:3]
os.makedirs(out, exist_ok=True)

# ---------- القراءة ----------
b = open(src, "rb").read(); cl = struct.unpack("<I", b[12:16])[0]; j = json.loads(b[20:20 + cl]); off = 28 + cl


def acc(i):
    a = j["accessors"][i]; o = off + j["bufferViews"][a["bufferView"]].get("byteOffset", 0) + a.get("byteOffset", 0)
    n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]; t = {5126: np.float32, 5125: np.uint32, 5123: np.uint16}[a["componentType"]]
    return np.frombuffer(b, t, a["count"] * n, o).reshape(-1, n)


pr = j["meshes"][0]["primitives"][0]; at = pr["attributes"]
P = acc(at["POSITION"]).astype(np.float64); N = acc(at["NORMAL"]); T = acc(at["TEXCOORD_0"]); F = acc(pr["indices"]).reshape(-1, 3)
imgs = []
for im in j["images"]:
    v = j["bufferViews"][im["bufferView"]]; o = off + v.get("byteOffset", 0); imgs.append(Image.open(io.BytesIO(b[o:o + v["byteLength"]])))
for k in (0, 2):
    imgs[k].convert("RGB").save(f"{out}/tripo_img{k}.png")
col = np.asarray(imgs[0].convert("RGB")); H, W = col.shape[:2]
C = col[np.clip((T[:, 1] * H).astype(int), 0, H - 1), np.clip((T[:, 0] * W).astype(int), 0, W - 1)].astype(np.float64)
np.savez(f"{out}/basket_raw.npz", P=P, N=N, T=T, F=F, C=C)

# ---------- الفصل ----------
c0 = np.array([-0.0018, -0.1080])  # مركز الفوهة في المصدر، ومقطع الجدار الخارجي كما قيس فيه
yk = np.array([0.0, 0.05, 0.08, 0.12, 0.16, 0.20, 0.24, 0.27, 0.285, 0.30, 0.32, 0.335, 0.36])
rk = np.array([0.255, 0.268, 0.2816, 0.2916, 0.2985, 0.3032, 0.3054, 0.3061, 0.309, 0.3159, 0.312, 0.300, 0.300])
n = np.linalg.norm(P[:, [0, 2]] - c0, axis=1) - np.interp(P[:, 1], yk, rk)
# لحام الرؤوس المتطابقة
_, inv = np.unique(np.round(P * 1e6).astype(np.int64), axis=0, return_inverse=True); inv = inv.ravel(); M = inv.max() + 1
R, G, B = C.T
skin = (B / (G + 1)) - 0.72 + ((R - G) / (R + 1) - 0.24) * 0.9  # الجلد أميل إلى الوردي: أزرقه قريب من أخضره
cnt = np.bincount(inv, minlength=M).astype(float); avg = lambda a: np.bincount(inv, weights=a, minlength=M) / cnt
sk = avg(skin); nw = avg(n); pw = np.stack([avg(P[:, i]) for i in range(3)], 1)
aw = np.arctan2(pw[:, 2] - c0[1], -(pw[:, 0] - c0[0]))  # 0 عند أقصى اليسار، والموجب نحو اللاعب
left = pw[:, 0] < -0.15
Fw = inv[F]; E = np.vstack([Fw[:, [0, 1]], Fw[:, [1, 2]], Fw[:, [2, 0]]])
A = coo_matrix((np.ones(len(E) * 2), (np.r_[E[:, 0], E[:, 1]], np.r_[E[:, 1], E[:, 0]])), shape=(M, M)).tocsr(); A.data[:] = 1
deg = np.asarray(A.sum(1)).ravel()
f = np.where(left, np.clip(sk * 6, -1, 1) + np.clip((nw - 0.008) * 60, -0.4, 1.2), -1)
for _ in range(14):
    f = 0.5 * f + 0.5 * (A @ f) / np.maximum(deg, 1)
# أكبر قطعة متصلة هي اليد، ثم تُسد الثقوب الصغيرة التي حُسبت خوصاً داخلها
idx = np.where(f > 0)[0]; _, lab = connected_components(A[idx][:, idx], directed=False); keep = np.zeros(M, bool); keep[idx[lab == np.bincount(lab).argmax()]] = True
idx = np.where(~keep)[0]; _, lab = connected_components(A[idx][:, idx], directed=False); keep[idx[lab != np.bincount(lab).argmax()]] = True
np.savez(f"{out}/hand_seg.npz", keep=keep, inv=inv, pw=pw, nw=nw, aw=aw, sk=sk, f=f)
print("رؤوس اليد", int(keep.sum()), "مثلثاتها", int(keep[Fw].all(1).sum()))
