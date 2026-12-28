"""يرسم مقاطع أفقية ملونة من مجسم رجل لمعرفة مواضع التصاق الذراع واليد بالجسم.
python tools/blender/men_slices.py <in.glb> <out.png> y0 y1 count [x0 x1 z0 z1 scale]   (بايثون عادي، لا داخل Blender)
"""
import io
import json
import struct
import sys

import numpy as np
from PIL import Image, ImageDraw


def load(path):
    b = open(path, "rb").read()
    cl = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + cl])
    off = 20 + cl + 8

    def view(i):
        v = j["bufferViews"][i]
        o = off + v.get("byteOffset", 0)
        return b[o:o + v["byteLength"]]

    def acc(i):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        o = off + v.get("byteOffset", 0) + a.get("byteOffset", 0)
        n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        t = {5126: np.float32, 5125: np.uint32, 5123: np.uint16}[a["componentType"]]
        return np.frombuffer(b, t, a["count"] * n, o).reshape(-1, n)

    p = j["meshes"][0]["primitives"][0]
    at = p["attributes"]
    mat = j["materials"][p["material"]]
    src = j["textures"][mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["source"]
    img = np.asarray(Image.open(io.BytesIO(view(j["images"][src]["bufferView"]))).convert("RGB"))
    return acc(at["POSITION"]), acc(p["indices"]).reshape(-1, 3), acc(at["TEXCOORD_0"]), acc(at["NORMAL"]), img


def slice_at(v, f, y):
    """قطع مثلثات المجسم بمستوى أفقي: أزواج نقاط مع رقم المثلث."""
    d = v[:, 1] - y
    s = d[f] > 0
    k = s.sum(1)
    ids = np.where((k == 1) | (k == 2))[0]
    out = []
    for i in ids:
        tri = f[i]
        pts = []
        for a, b in ((0, 1), (1, 2), (2, 0)):
            da, db = d[tri[a]], d[tri[b]]
            if (da > 0) != (db > 0):
                w = da / (da - db)
                p = v[tri[a]] * (1 - w) + v[tri[b]] * w
                pts.append((p[0], p[2]))
        if len(pts) == 2:
            out.append((pts, i))
    return out


if __name__ == "__main__":
    path, out = sys.argv[1:3]
    y0, y1, n = float(sys.argv[3]), float(sys.argv[4]), int(sys.argv[5])
    x0, x1, z0, z1, S = [float(a) for a in sys.argv[6:11]] if len(sys.argv) > 6 else (-0.225, 0.225, -0.15, 0.12, 1700)
    v, f, uv, _, img = load(path)
    H_, W_ = img.shape[:2]
    c = uv[f].mean(1)
    col = img[np.clip((c[:, 1] % 1 * H_).astype(int), 0, H_ - 1), np.clip((c[:, 0] % 1 * W_).astype(int), 0, W_ - 1)]
    W, H = int((x1 - x0) * S), int((z1 - z0) * S)
    cols = max(1, min(n, 2400 // W))
    rows = -(-n // cols)
    sheet = Image.new("RGB", (W * cols, H * rows), (120, 200, 230))
    dr = ImageDraw.Draw(sheet)
    for i, y in enumerate(np.linspace(y0, y1, n)):
        cell = Image.new("RGB", (W, H), (120, 200, 230))
        d2 = ImageDraw.Draw(cell)
        for (a, b), t in slice_at(v, f, y):
            d2.line(((a[0] - x0) * S, (a[1] - z0) * S, (b[0] - x0) * S, (b[1] - z0) * S), fill=tuple(int(q) for q in col[t]), width=max(3, int(S / 700)))
        d2.text((8, 6), f"y={y:.3f}", fill=(200, 0, 0))
        for g in np.arange(np.ceil(x0 / 0.02) * 0.02, x1, 0.02):
            d2.line(((g - x0) * S, H - 6, (g - x0) * S, H), fill=(0, 0, 0))
            d2.text(((g - x0) * S + 2, H - 14), f"{g:.2f}", fill=(0, 0, 0))
        for g in np.arange(np.ceil(z0 / 0.02) * 0.02, z1, 0.02):
            d2.line((0, (g - z0) * S, 6, (g - z0) * S), fill=(0, 0, 0))
            d2.text((8, (g - z0) * S - 5), f"{g:.2f}", fill=(0, 0, 0))
        d2.rectangle((0, 0, W - 1, H - 1), outline=(80, 80, 80))
        sheet.paste(cell, ((i % cols) * W, (i // cols) * H))
    sheet.save(out)
    print(sheet.size)
