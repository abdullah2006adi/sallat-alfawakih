"""يمسح ثمرة مصوّرة بأشعة من الخارج نحو مركزها، ويحفظ بعد السطح ولونه في قرص يغطي نصفها الأمامي.

blender --background --factory-startup --disable-autoexec --python fruit_scan.py -- <مجلد tools/blender> <مجلد الخرج> <مجلد ph> <مجلد sketchfab> <أنواع...>
محاور الثمرة: X يمين، وY أعلى، وZ نحو الناظر.
"""
import sys

sys.path.insert(0, sys.argv[sys.argv.index("--") + 1])
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

from common import ARGS, base_image, load_glb, reset  # noqa: E402
from fruit_disc import N, disc_dirs  # noqa: E402

OUT, PH, SF = ARGS[1:4]
Z = (0, 0, 1)


def yaw(deg):
    a = np.radians(deg)
    return (np.sin(a), -np.cos(a), 0)


def lean(front, up, deg):
    """يميل الرأس نحو الخلف بدرجات، فيصعد العنق إلى حافة القرص."""
    a = np.radians(deg); f, u = np.array(front, float), np.array(up, float)
    return tuple(np.cos(a) * f - np.sin(a) * u), tuple(np.cos(a) * u + np.sin(a) * f)


# الملف، ورقم المجسم أو أرقامه، والجهة الأمامية، والأعلى (بمحاور Blender)، ثم اتجاه اليمين بمحاور الثمرة إن لزم تقويمه
SRC = {
    "apple": (f"{PH}/food_apple_01/food_apple_01.gltf", None, *lean(yaw(0), Z, 18)),
    "greenApple": (f"{SF}/apple/apple.glb", None, yaw(0), Z),
    "orange": (f"{SF}/fruit_pack/game_ready_fruit_asset_pack.glb", ["Mandarin"], yaw(90), Z),
    "pomegranate": (f"{PH}/food_pomegranate_01/food_pomegranate_01.gltf", None, yaw(90), Z),
    "mango": (f"{SF}/mango/mango.glb", None, yaw(90), (0, -1, 0)),
    "lemon": (f"{PH}/lemon/lemon.gltf", None, yaw(90), (0, 1, 0), (0.9862, -0.1438, 0.0810)),
    "watermelon": (f"{SF}/watermelon/watermelon.glb", None, yaw(0), Z),
    "watermelonB": (f"{SF}/watermelon/watermelon.glb", None, yaw(180), Z),
    "melon": (f"{SF}/cantaloupe/cantaloupe_melon.glb", None, yaw(0), Z),
    "melonB": (f"{SF}/cantaloupe/cantaloupe_melon.glb", None, yaw(180), Z),
    "pumpkin": (f"{SF}/fruit_pack/game_ready_fruit_asset_pack.glb", ["Pumpkin"], yaw(180), Z),
    "pineapple": (f"{SF}/pineapple/pineapple.glb", None, yaw(180), Z),
    "pineappleB": (f"{SF}/pineapple/pineapple.glb", None, yaw(90), Z),
}


def grab(objs, M):
    """المثلثات والإحداثيات داخل الخامة لكل الأجسام معاً."""
    P, T, U = [], [], []
    off = 0
    for o in objs:
        me = o.data; me.calc_loop_triangles()
        p = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", p); p = p.reshape(-1, 3)
        t = np.empty(len(me.loop_triangles) * 3, int); me.loop_triangles.foreach_get("vertices", t)
        l = np.empty(len(me.loop_triangles) * 3, int); me.loop_triangles.foreach_get("loops", l)
        uv = np.empty(len(me.loops) * 2); me.uv_layers[0].data.foreach_get("uv", uv)
        P.append(p @ M.T); T.append(t.reshape(-1, 3) + off); U.append(uv.reshape(-1, 2)[l].reshape(-1, 3, 2)); off += len(p)
    return np.vstack(P), np.vstack(T), np.vstack(U)


def picture(o):
    im = base_image(o)
    w, h = im.size
    if max(w, h) > 4096:
        im.scale(4096, 4096 * h // w); w, h = im.size
    a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a)
    print("IMG", w, h)
    return a.reshape(h, w, 4)[..., :3]


def sample(img, uv):
    h, w = img.shape[:2]
    x, y = np.mod(uv[:, 0], 1) * w - 0.5, np.mod(uv[:, 1], 1) * h - 0.5
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = (x - x0)[:, None], (y - y0)[:, None]
    g = lambda i, j: img[np.mod(j, h), np.mod(i, w)]
    return (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy


def centroid(P, T):
    a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]
    v = np.einsum("ij,ij->i", a, np.cross(b, c)); return ((a + b + c) * v[:, None]).sum(0) / (4 * v.sum())


def cast(tree, c, ax, d, far):
    """أول إصابة لكل اتجاه، من الخارج إلى المركز. تعيد t بحيث النقطة = c + t * ax * d."""
    q = d * ax; L = np.linalg.norm(q, axis=1); q = q / L[:, None]
    t = np.full(len(d), np.nan, np.float32); f = np.full(len(d), -1, np.int32); H = np.zeros((len(d), 3))
    hit = tree.ray_cast
    for i in range(len(d)):
        v = q[i]
        loc, _, k, dist = hit(Vector(c + v * far), Vector(-v), far)
        if k is not None:
            t[i] = (far - dist) / L[i]; f[i] = k; H[i] = loc
    return t, f, H


def run(kind):
    path, names, front, up = SRC[kind][:4]
    reset()
    objs = [o for o in load_glb(path) if not names or any(n in o.name for n in names)]
    Zf = np.array(front, float); Yf = np.array(up, float); M = np.stack([np.cross(Yf, Zf), Yf, Zf])
    if len(SRC[kind]) > 4:
        x = np.array(SRC[kind][4]); x /= np.linalg.norm(x); y = np.array([0, 1, 0]) - x * x[1]; y /= np.linalg.norm(y); M = np.stack([x, y, np.cross(x, y)]) @ M
    P, T, U = grab(objs, M)
    if kind.startswith("pineapple"):
        c, ax, top = body_box(P); k = (P[T][..., 1] < top).all(1); T, U = T[k], U[k]
    img = picture(objs[0])
    tree = BVHTree.FromPolygons(P.tolist(), T.tolist())
    closed = len(objs) == 1
    if closed:
        c = centroid(P, T)
    far = np.linalg.norm(P - c, axis=1).max() * 1.2
    # نصفا الأبعاد من مسح خشن لا يُحسب فيه اتجاه العنق
    d, _ = disc_dirs(160); g = d.reshape(-1, 3); g = g[g[:, 2] > 0.02]
    if closed:
        ax = np.ones(3) * far / 1.3
    for _ in range(3 if closed else 0):
        t, _, _ = cast(tree, c, ax, g, far)
        q = g * ax * t[:, None]; ok = np.isfinite(t); side = np.abs(g[:, 1]) < 0.93
        ex = np.array([np.nanpercentile(np.abs(q[ok & side, 0]), 99.8), np.nanpercentile(np.abs(q[ok, 1]), 99.0), np.nanpercentile(q[ok & side, 2], 99.0)])
        c = c + np.array([(np.nanmax(q[ok & side, 0]) + np.nanmin(q[ok & side, 0])) / 2, 0, 0]); ax = ex
    d, inside = disc_dirs(N)
    t, f, H = cast(tree, c, ax, d[inside], far)
    ok = f >= 0; tr = T[f[ok]]; A, B, C = P[tr[:, 0]], P[tr[:, 1]], P[tr[:, 2]]; h = H[ok]
    n = np.cross(B - A, C - A); nn = np.maximum((n * n).sum(1), 1e-30)
    w2 = (np.cross(B - A, h - A) * n).sum(1) / nn; w1 = (np.cross(h - A, C - A) * n).sum(1) / nn; w = np.stack([1 - w1 - w2, w1, w2], 1).clip(0, 1)
    col = np.zeros((len(f), 3), np.float32); col[ok] = sample(img, (U[f[ok]] * w[..., None]).sum(1))
    rad = np.full((N, N), np.nan, np.float32); rad[inside] = t
    im = np.zeros((N, N, 3), np.uint8); im[inside] = (col * 255 + 0.5).clip(0, 255).astype(np.uint8)
    np.savez_compressed(f"{OUT}/{kind}_scan.npz", rad=rad, col=im, ax=ax, c=c)
    print("SCAN", kind, "axes", (ax / ax[0]).round(3), "hit %.1f%%" % (ok.mean() * 100), "tris", len(T))


def body_box(P):
    """مركز جسم الأناناس وأنصاف أبعاده، وارتفاع أعلاه تحت التاج."""
    lo, hi = P[:, 1].min(), P[:, 1].max(); y1 = lo + 0.50 * (hi - lo)
    q = P[(P[:, 1] > lo + 0.15 * (hi - lo)) & (P[:, 1] < lo + 0.36 * (hi - lo))]
    a, b = np.percentile(q, 1.5, axis=0), np.percentile(q, 98.5, axis=0); m, r = (a + b) / 2, (b - a) / 2
    print("BODY", r.round(3), "h", round((y1 - lo) / 2, 3))
    return np.array([m[0], (lo + y1) / 2, m[2]]), np.array([r[0], (y1 - lo) / 2, r[2]]), y1


for k in ARGS[4:]:
    run(k)
