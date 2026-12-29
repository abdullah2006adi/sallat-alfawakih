"""يطبق وقفات الاختبار على الرجل ويصوره من الأمام ومن جانب بضعف حجمه في اللعبة.
blender ... --python tools/blender/pose_test.py -- <name> <work_dir> <out_prefix> [وقفات مفصولة بفواصل|all] [quick|glb] [زوايا بالدرجات] [ارتفاع الصورة] [س,ص,ع,ارتفاع للتقريب بالمتر]
quick يقرأ ملفات npz بألوان الرؤوس، وglb يقرأ <work_dir>/<name>.glb بخاماته وأوزانه كما ستُسلَّم للضغط.
وgame يصوّر لحظات الحركة الفعلية التي كتبها men_check.mjs frames من الملف المضغوط وشفرة اللعبة (run-<name>.*).
التشويه يُحسب هنا بنفس معادلة three.js ونواظمه، لا بمُعدِّل Blender.
"""
import json
import math
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from common import ARGS, reset, shoot, studio  # noqa: E402
from men_data import BONES, HEIGHT  # noqa: E402
from men_pose import Rig, poses  # noqa: E402

name, work, out = ARGS[0], os.path.abspath(ARGS[1]), os.path.abspath(ARGS[2])
which = ARGS[3] if len(ARGS) > 3 else "all"
mode = ARGS[4] if len(ARGS) > 4 else "quick"
yaws = [float(v) for v in ARGS[5].split(",")] if len(ARGS) > 5 else [0, 45]
tall = int(ARGS[6]) if len(ARGS) > 6 else 760
focus = [float(v) for v in ARGS[7].split(",")] if len(ARGS) > 7 and ARGS[7] != "-" else None
H = HEIGHT[name]


def read_glb(path):
    b = open(path, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + n])
    off = 28 + n

    def acc(i):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        dt = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[a["componentType"]]
        c = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
        return np.frombuffer(b, dt, a["count"] * c, off + v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(a["count"], c)

    def image(i):
        v = j["bufferViews"][j["images"][i]["bufferView"]]
        return b[off + v.get("byteOffset", 0):off + v.get("byteOffset", 0) + v["byteLength"]]

    return j, acc, image


s = reset()
s.cycles.samples = 20
studio(2.3, 0.85)
m = bpy.data.materials.new("m")
m.use_nodes = True
nt = m.node_tree
bs = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
bs.inputs["Roughness"].default_value = 0.85
meshes = []
if mode == "quick":
    lo, rg = np.load(f"{work}/{name}-low.npz"), np.load(f"{work}/{name}-rig.npz")
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    V, F, W, J = lo["V"] * H, lo["F"], rg["W"], rg["J"] * H
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    fn /= np.linalg.norm(fn, axis=1, keepdims=True) + 1e-20
    N = np.zeros_like(V)
    for k in range(3):
        a, b = V[F[:, (k + 1) % 3]] - V[F[:, k]], V[F[:, (k + 2) % 3]] - V[F[:, k]]
        c = (a * b).sum(1) / (np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1) + 1e-20)
        np.add.at(N, F[:, k], fn * np.arccos(np.clip(c, -1, 1))[:, None])
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-20
    joints = {b: J[i] for i, b in enumerate(BONES)}
    palm = {k: rg["palm"][i] * H for i, k in enumerate("LR")}
    normal = {k: rg["normal"][i] for i, k in enumerate("LR")}
    meshes.append((V, F, W, N, None, rg["col"]))
    a = nt.nodes.new("ShaderNodeVertexColor")
    a.layer_name = "col"
    nt.links.new(a.outputs["Color"], bs.inputs["Base Color"])
elif mode == "game":
    run = json.load(open(f"{work}/run-{name}.json", encoding="utf-8"))
    frames = np.fromfile(f"{work}/run-{name}.bin", np.float32).reshape(-1, run["count"], 6).astype(np.float64)
    tex = {k: f"{work}/run-{name}-{k}.webp" for k in ("albedo", "normal")}
else:
    j, acc, image = read_glb(f"{work}/{name}.glb")
    skin = j["skins"][0]
    order = [BONES.index(j["nodes"][i]["name"]) for i in skin["joints"]]
    ib = acc(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    joints = {j["nodes"][n]["name"]: -ib[k][:3, 3] for k, n in enumerate(skin["joints"])}
    info = json.load(open(f"{work}/men-{name}.json", encoding="utf-8"))
    palm = {k: info["palm"][k]["pos"] for k in "LR"}
    normal = {k: info["palm"][k]["normal"] for k in "LR"}
    for nd in j["nodes"]:
        if "mesh" not in nd or nd["name"] != "body" and "blink" not in which:
            continue
        p = j["meshes"][nd["mesh"]]["primitives"][0]
        at = p["attributes"]
        V, N, uv = (acc(at[k]).astype(np.float64) for k in ("POSITION", "NORMAL", "TEXCOORD_0"))
        jn, wt = acc(at["JOINTS_0"]), acc(at["WEIGHTS_0"]).astype(np.float64)
        wt = wt / wt.sum(1, keepdims=True)
        W = np.zeros((len(V), len(BONES)))
        for k in range(4):
            np.add.at(W, (np.arange(len(V)), np.array(order)[jn[:, k]]), wt[:, k])
        meshes.append((V, acc(p["indices"]).reshape(-1, 3).astype(np.int32), W, N, uv, None))
    mat = j["materials"][0]
    tex = {}
    for k, i in (("albedo", mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]), ("normal", mat["normalTexture"]["index"])):
        tex[k] = f"{work}/{name}-{k}-tmp.png"
        open(tex[k], "wb").write(image(j["textures"][i]["source"]))

def three_normal(color):
    """خامة الناظم في إطار three.js المشتق من الفرد (T3 وB3 لكل زاوية)، لا في إطار Blender، فتطابق الصورة ما في اللعبة."""
    def math_node(op, *links, scale=None):
        q = nt.nodes.new("ShaderNodeVectorMath")
        q.operation = op
        for i, l in enumerate(links):
            if isinstance(l, tuple):
                q.inputs[i].default_value = l
            else:
                nt.links.new(l, q.inputs[i])
        if scale is not None:
            nt.links.new(scale, q.inputs["Scale"])
        return q.outputs[0]

    xyz = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(math_node("MULTIPLY_ADD", color, (2, -2, 2), (-1, 1, -1)), xyz.inputs[0])
    total = None
    for i, a in enumerate(("T3", "B3", None)):
        s_ = nt.nodes.new("ShaderNodeAttribute" if a else "ShaderNodeNewGeometry")
        if a:
            s_.attribute_name = a
        v = math_node("SCALE", s_.outputs["Vector" if a else "Normal"], scale=xyz.outputs[i])
        total = v if total is None else math_node("ADD", total, v)
    nt.links.new(math_node("NORMALIZE", total), bs.inputs["Normal"])


def three_frame(P, Q, F, uv):
    p, u, q = P[F], uv[F], Q[F]
    q = q / (np.linalg.norm(q, axis=2, keepdims=True) + 1e-20)
    e0, e1 = np.repeat((p[:, 1] - p[:, 0])[:, None], 3, 1), np.repeat((p[:, 2] - p[:, 0])[:, None], 3, 1)
    s0, s1 = (u[:, 1] - u[:, 0])[:, None, None], (u[:, 2] - u[:, 0])[:, None, None]
    a, b = np.cross(e1, q), np.cross(q, e0)
    T, B = a * s0[..., 0] + b * s1[..., 0], a * s0[..., 1] + b * s1[..., 1]
    m = np.sqrt(np.maximum((T * T).sum(2), (B * B).sum(2)))[..., None] + 1e-20
    return (T / m).reshape(-1, 3), (B / m).reshape(-1, 3)


if mode != "quick":
    for k, f in tex.items():
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(f)
        if k == "albedo":
            nt.links.new(t.outputs[0], bs.inputs["Base Color"])
        else:
            t.image.colorspace_settings.name = "Non-Color"
            three_normal(t.outputs[0])

if mode == "game":
    allp = {f["label"]: i for i, f in enumerate(run["frames"])}
    s.cycles.samples = 14
else:
    rig = Rig(joints, palm, normal)
    allp = poses(rig)
names = list(allp) if which == "all" else which.split(",")
bl = lambda q: np.stack([q[:, 0], -q[:, 2], q[:, 1]], 1)  # noqa: E731
fruit = bpy.data.materials.new("fruit")
fruit.use_nodes = True
next(n for n in fruit.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (0.55, 0.06, 0.04, 1)

for pn in names:
    if not pn or pn not in allp:
        continue
    objs, ball = [], None
    if mode == "game":
        f = run["frames"][allp[pn]]
        q = frames[allp[pn]]
        draw = [(q[:, :3], q[:, 3:], np.array(run["index"], np.int32).reshape(-1, 3), np.array(run["uv"]).reshape(-1, 2), None)]
        if f["held"]:
            ball = (f["held"], f["r"])
    else:
        rig.solve(allp[pn])
        draw = [(*rig.skin(V, W, N), F, uv, col) for V, F, W, N, uv, col in meshes]
        if pn[0] in "abcdeg" and not pn.endswith(("release", "end")):  # ثمرة بحجم تفاحة في الراحة
            R = 0.036
            ball = (rig.pos["handR"] + rig.rot["handR"] @ (rig.palm["R"] - rig.rest["handR"] + rig.normal["R"] * R), R)
    for i, (P, Q, F, uv, col) in enumerate(draw):
        if i and pn != "blink":  # الجفنان لوقفة الرمش وحدها
            continue
        me = bpy.data.meshes.new("p")
        me.vertices.add(len(P))
        me.vertices.foreach_set("co", bl(P).astype(np.float32).ravel())
        me.loops.add(F.size)
        me.loops.foreach_set("vertex_index", F.ravel())
        me.polygons.add(len(F))
        me.polygons.foreach_set("loop_start", np.arange(0, F.size, 3, dtype=np.int32))
        me.polygons.foreach_set("loop_total", np.full(len(F), 3, np.int32))
        me.update()
        me.shade_smooth()
        if uv is not None:
            l = me.uv_layers.new(name="uv")
            q = uv[F.ravel()].copy()
            q[:, 1] = 1 - q[:, 1]
            l.data.foreach_set("uv", q.astype(np.float32).ravel())
            for k, v in zip(("T3", "B3"), three_frame(P, Q, F, uv)):
                me.attributes.new(k, "FLOAT_VECTOR", "CORNER").data.foreach_set("vector", bl(v).astype(np.float32).ravel())
        if col is not None:
            c = me.color_attributes.new("col", "FLOAT_COLOR", "POINT")
            lin = np.where(col <= 0.04045, col / 12.92, ((col + 0.055) / 1.055) ** 2.4)
            c.data.foreach_set("color", np.c_[lin, np.ones(len(lin))].astype(np.float32).ravel())
        me.normals_split_custom_set_from_vertices(bl(Q).tolist())
        me.materials.append(m)
        o = bpy.data.objects.new("p", me)
        bpy.context.collection.objects.link(o)
        objs.append(o)
    if ball:
        c, R = ball
        bpy.ops.mesh.primitive_uv_sphere_add(radius=R, segments=24, ring_count=16, location=(c[0], -c[2], c[1]))
        o = bpy.context.object
        o.data.materials.append(fruit)
        objs.append(o)
    for yw in yaws:
        if focus:
            shoot(f"{out}-{pn}-{int(yw)}.png", (focus[0], -focus[2], focus[1]), 6.5, math.radians(yw), 0.0, (tall, tall), ortho=focus[3])
            continue
        hgt = 2.25 if pn[0] in "abt" else 1.9
        shoot(f"{out}-{pn}-{int(yw)}.png", (0, 0, hgt / 2 - 0.05), 6.5, math.radians(yw), 0.06, (int(tall * 0.72), tall), ortho=hgt)
    for o in objs:
        bpy.data.objects.remove(o)
    if mode != "game":
        print("POSE", name, pn, "twist", {k: round(v) for k, v in rig.twist.items()}, "reach", {k: round(v, 2) for k, v in rig.reach.items() if v > 0.995}, flush=True)
