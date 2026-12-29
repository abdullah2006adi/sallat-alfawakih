"""يتحقق من ملفات الرجال بعد الضغط: الهيكل والمفاصل، وتطابق الجلد مع الملف الخام في كل وقفات الاختبار. (بايثون عادي)
python tools/blender/men_check.py <work_dir> [youth,farmer,elder]
الملف المضغوط يُحرَّك بـ GLTFLoader وsrc/render/rig.ts، والخام يُحرَّك بنسخة men_pose.py، ثم تُقارن المواضع رأساً برأس.
"""
import json
import subprocess
import sys

import numpy as np
from scipy.spatial import cKDTree

from men_data import BONES
from men_mesh import read_glb
from men_pose import Rig, poses

work = sys.argv[1]
men = sys.argv[2] if len(sys.argv) > 2 else "youth,farmer,elder"
rad = np.radians
for name in men.split(","):
    info = json.load(open(f"src/assets/models/men.json", encoding="utf-8"))[name]
    rig = Rig(info["joints"] | {"root": [0, 0, 0]}, {s: info["palm"][s]["pos"] for s in "LR"}, {s: info["palm"][s]["normal"] for s in "LR"})
    out = []
    for q in poses(rig).values():
        h = {s: None if s not in q else {k: getattr(q[s], k).tolist() for k in ("palm", "normal", "fingers", "pole", "curl")} for s in "LR"}
        for s in "LR":
            if h[s]:
                for k in ("normal", "fingers", "pole"):
                    h[s][k] = (np.array(h[s][k]) / np.linalg.norm(h[s][k])).tolist()
        out.append({"shift": list(q.get("shift", (0, 0, 0))), "hips": rad(q.get("hips", (0, 0, 0))).tolist(), "torso": rad(q.get("torso", (0, 0, 0))).tolist(),
                    "look": list(q.get("look", (0, 1.5, 5))), "nod": q.get("nod", 0), "tilt": q.get("tilt", 0), "shrug": q.get("shrug", 0),
                    "heelL": q.get("heelL", 0), "heelR": q.get("heelR", 0), **h})
    json.dump(out, open(f"{work}/poses-{name}.json", "w", encoding="utf-8"))
p = subprocess.run(["node", "tools/blender/men_check.mjs", "poses", work, men], capture_output=True, encoding="utf-8", errors="replace")
print(p.stdout, p.stderr[-1500:])
ok = p.returncode == 0
for name in men.split(","):
    info = json.load(open("src/assets/models/men.json", encoding="utf-8"))[name]
    c = json.load(open(f"{work}/check-{name}.json", encoding="utf-8"))
    P = np.fromfile(f"{work}/check-{name}.bin", np.float32).reshape(-1, c["count"], 6)
    g = read_glb(f"{work}/{name}.glb")
    b = g["body"]
    V, UV = b["POSITION"].astype(float), b["TEXCOORD_0"].astype(float)
    W = np.zeros((len(V), len(BONES)))
    wt = b["WEIGHTS_0"].astype(float)
    for k in range(4):
        np.add.at(W, (np.arange(len(V)), b["JOINTS_0"][:, k]), wt[:, k])
    d, m = cKDTree(np.c_[V, UV * 0.05]).query(np.c_[P[0, :, :3], np.array(c["uv"]).reshape(-1, 2) * 0.05])
    rest = np.linalg.norm(P[0, :, :3] - V[m], axis=1).max()
    rig = Rig(info["joints"] | {"root": [0, 0, 0]}, {s: info["palm"][s]["pos"] for s in "LR"}, {s: info["palm"][s]["normal"] for s in "LR"})
    worst = {}
    for i, (k, q) in enumerate(poses(rig).items()):
        rig.solve(q)
        a = rig.skin(V, W)[m]
        worst[k] = float(np.linalg.norm(a - P[i + 1, :, :3], axis=1).max() * 1000)
    good = not c["bad"] and c["far"] < 2e-4 and c["sum"] < 0.004 and rest < 0.001 and max(worst.values()) < 2 and c["tris"] + c["lidTris"] == info["tris"]
    ok &= good
    print(f"CHECK {name} {'سليم' if good else 'فيه خلل'}: مثلثات {c['tris']}+{c['lidTris']}، أبعد مفصل {c['far'] * 1000:.3f} مم، خطأ مجموع الأوزان {c['sum']:.4f}، الراحة {rest * 1000:.2f} مم، أسوأ وقفة {max(worst, key=worst.get)} {max(worst.values()):.2f} مم", c["bad"], c["types"])
sys.exit(0 if ok else 1)
