"""يجمع الثمار من ملفات npz في ملف GLB واحد.

blender --background --factory-startup --disable-autoexec --python fruit_build.py -- <مجلد tools/blender> <مجلد fruits> <خرج glb> [أنواع...]
"""
import sys

sys.path.insert(0, sys.argv[sys.argv.index("--") + 1])
import bpy  # noqa: E402
import numpy as np  # noqa: E402

from basket_common import mesh_from, pbr  # noqa: E402
from common import ARGS, export, reset, tris  # noqa: E402

KINDS = ["apple", "greenApple", "orange", "pomegranate", "mango", "pear", "lemon", "banana", "grapes", "watermelon", "melon", "pumpkin", "pineapple"]
W = ARGS[1]
reset(); objs = []; total = 0
for k in ARGS[3:] or KINDS:
    z = np.load(f"{W}/{k}.npz"); vc = bool(z["vc"])
    o = mesh_from(k, z["P"], z["F"], z["UV"], z["N"], z["C"] if vc else None)
    m = pbr(o, k, f"{W}/{k}_al.png", f"{W}/{k}_nm.png" if bool(z["nm"]) else None, float(z["rough"]), vcol=vc)
    m.use_backface_culling = False
    n = tris(o); total += n; objs.append(o); print("FRUIT", k, n)
export(objs, ARGS[2]); print("TOTAL", total)
