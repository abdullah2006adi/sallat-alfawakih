"""يحفظ مثلثات مجسم وألوانها في ملف npz لتحليلها خارج Blender (للكمثرى والموز).

blender ... --python fruit_dump.py -- <مجلد tools/blender> <ملف المصدر> <الخرج npz> [جزء من اسم المجسم]
"""
import sys

sys.path.insert(0, sys.argv[sys.argv.index("--") + 1])
import numpy as np  # noqa: E402

from common import ARGS, base_image, load_glb, reset  # noqa: E402

reset()
objs = [o for o in load_glb(ARGS[1]) if len(ARGS) < 4 or ARGS[3] in o.name]
P, T, U, K = [], [], [], []
off = 0
for i, o in enumerate(objs):
    me = o.data; me.calc_loop_triangles()
    p = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", p); p = p.reshape(-1, 3)
    t = np.empty(len(me.loop_triangles) * 3, int); me.loop_triangles.foreach_get("vertices", t)
    l = np.empty(len(me.loop_triangles) * 3, int); me.loop_triangles.foreach_get("loops", l)
    uv = np.empty(len(me.loops) * 2); me.uv_layers[0].data.foreach_get("uv", uv)
    P.append(p); T.append(t.reshape(-1, 3) + off); U.append(uv.reshape(-1, 2)[l].reshape(-1, 3, 2)); off += len(p)
    K.append(np.full(len(me.loop_triangles), i))
    print("DUMP", i, o.name, len(me.loop_triangles), "size", np.ptp(p, axis=0).round(3))
im = base_image(objs[0]); w, h = im.size
if max(w, h) > 4096:
    im.scale(4096, 4096 * h // w); w, h = im.size
a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a)
np.savez(ARGS[2], P=np.vstack(P), T=np.vstack(T), U=np.vstack(U), K=np.concatenate(K), img=(a.reshape(h, w, 4)[..., :3] * 255 + 0.5).astype(np.uint8), names=[o.name for o in objs])
print("DUMP ok", w, h)
