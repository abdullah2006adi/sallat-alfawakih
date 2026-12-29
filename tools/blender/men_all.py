"""يشغل مراحل بناء الرجال الثلاثة بالترتيب، كل رجل في مسار مستقل. (بايثون عادي فيه numpy وscipy وpillow)
python tools/blender/men_all.py [المراحل مفصولة بفواصل] [الرجال مفصولين بفواصل]

المراحل: prep قص وتنظيف، fix ألوان ومناطق، low تخفيف، rig مفاصل وأوزان، uv فرد الخامة، bake خبز، build كتابة GLB،
pack ضغط إلى src/assets/models مع men.json. وبلا وسائط تُشغَّل كلها.
يلزم أن يكون node في المسار لمرحلة pack، ومسار Blender في المتغير BLENDER إن اختلف عن الافتراضي.
"""
import json
import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
WORK = "work/men"
OUT = "src/assets/models"
BLENDER = os.environ.get("BLENDER", r"D:\UnrealProjects\StreetCrossing_Tools\blender\Blender Foundation\Blender 4.5\blender.exe")
STAGES = ["prep", "fix", "low", "rig", "uv", "bake", "build", "pack"]
MEN = ["youth", "farmer", "elder"]
KEEP = ("PREP", "FIX", "LOW", "RIG", "CHARTS", "UV", "APART", "BAKE", "BUILD", "    ", "src")


def run(name, tag, cmd):
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1")
    p = subprocess.run(cmd, cwd=ROOT, env=env, capture_output=True, encoding="utf-8", errors="replace")
    with open(os.path.join(ROOT, WORK, f"log-{tag}-{name}.txt"), "w", encoding="utf-8") as f:
        f.write(p.stdout + "\n--- stderr ---\n" + p.stderr)
    out = [l for l in p.stdout.splitlines() if l.startswith(KEEP)]
    if p.returncode or "Traceback" in p.stderr + p.stdout:
        raise RuntimeError(f"{name} {tag} failed\n" + "\n".join((p.stdout + p.stderr).splitlines()[-14:]))
    return out


def plain(name, script, *args):
    return run(name, script[4:], [sys.executable, f"tools/blender/{script}.py", name, *args])


def blend(name, script, *args):
    return run(name, script[4:], [BLENDER, "--background", "--factory-startup", "--disable-autoexec", "--python", f"tools/blender/{script}.py", "--", name, *args])


def unwrap(name):
    """يفرد الرقع، ويشق أو يقسم ما لم يُفرد جيداً، ثم يعيد حتى تستوي كلها. وفي آخر المطاف يرصها كما هي."""
    out = plain(name, "men_charts", WORK)
    for i in range(16):
        r = blend(name, "men_uv", WORK, *(["pack"] if i == 15 else []))
        if not any("needs split" in l for l in r):
            return out[-1:] + r + [f"    {name}: rounds {i + 1}"]
        out = plain(name, "men_charts", WORK, "split")


def stage(name, s):
    src = f"Assets/Source/tripo/{name}.glb"
    if s == "prep":
        return blend(name, "men_prep", src, WORK)[-1:]
    if s in ("fix", "bake"):
        return plain(name, f"men_{s}", src, WORK)
    if s == "low":
        return blend(name, "men_low", WORK)
    if s in ("rig", "build"):
        return plain(name, f"men_{s}", WORK)
    if s == "uv":
        return unwrap(name) + plain(name, "men_apart", WORK)
    os.makedirs(os.path.join(ROOT, OUT), exist_ok=True)
    return run(name, "pack", ["node", "tools/pack.mjs", f"{WORK}/{name}.glb", f"{OUT}/{name}.glb", "--color", "1024", "--normal", "1024"])


def man(name, stages):
    lines = []
    for s in stages:
        t = time.time()
        lines += [f"[{s} {time.time() - t:.0f}s]"] + stage(name, s)
        lines[-1] += f"   ({time.time() - t:.0f}s)"
    return lines


if __name__ == "__main__":
    a = sys.argv[1:]
    stages = a[0].split(",") if a and a[0] != "all" else STAGES
    men = a[1].split(",") if len(a) > 1 else MEN
    with ThreadPoolExecutor(3) as ex:
        jobs = {n: ex.submit(man, n, stages) for n in men}
    ok = True
    for n, j in jobs.items():
        try:
            print(f"== {n}", *j.result(), sep="\n")
        except RuntimeError as e:
            ok = False
            print(f"!! {e}")
    if ok and "pack" in stages:
        path = os.path.join(ROOT, OUT, "men.json")
        info = {n: json.load(open(os.path.join(ROOT, WORK, f"men-{n}.json"), encoding="utf-8")) for n in MEN}
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            json.dump(info, f, ensure_ascii=False, indent=1)
        print("wrote", os.path.relpath(path, ROOT))
    sys.exit(0 if ok else 1)
