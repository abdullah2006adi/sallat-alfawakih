"""يصوّر المجسمات من جهات متعددة للفحص بالعين. الوسائط: <مجلد الصور> <ملف glb> [ملفات أخرى]"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import ARGS, bounds, join, load_glb, reset, shoot, studio, tris  # noqa: E402

out = ARGS[0]
for path in ARGS[1:]:
    reset()
    studio()
    name = os.path.splitext(os.path.basename(path))[0]
    o = join(load_glb(path), name)
    lo, hi = bounds(o)
    c = (lo + hi) / 2
    size = max(hi - lo)
    print("MODEL", name, tris(o), "tris", [round(v, 3) for v in lo], [round(v, 3) for v in hi])
    for i, (yaw, pitch) in enumerate(((0, 0.05), (math.pi / 2, 0.05), (math.pi, 0.05), (-math.pi / 2, 0.05), (0.5, 0.5), (0, 1.35))):
        shoot(f"{out}/{name}-{i}.png", c, size * 4, yaw, pitch, (420, 520), ortho=size * 1.08)
