"""يجمع السلة: الخوص واليدان والعظام، ويحسب الضوء داخلها، ثم يصدّر المجسم الخام.

blender ... --python basket_build.py -- <مجلد tools/blender> <مجلد work/props/basket> <raw.glb> <basket.json> [keep]
keep: يستعمل الضوء المحفوظ من آخر بناء (light_*.npz) بلا حساب جديد، فلا تتغير ألوان الخوص.

لا ظلال ولا ضوء مرتد في عارض اللعبة، فتُحسب هنا بإضاءة اللعبة نفسها (src/render/light.ts) وتُحفظ نسبةً في ألوان الرؤوس:
الضوء الواصل فعلاً ÷ الضوء الذي سيحسبه العارض. فيظهر جوف السلة وتلامس الأصابع بعمقهما بلا كلفة.
"""
import json
import math
import sys

sys.path.insert(0, sys.argv[sys.argv.index("--") + 1])
import bpy
import numpy as np
from mathutils import Matrix, Vector

import basket_common as B
from common import ARGS, export, reset, select, tris

d, raw, js = ARGS[1], ARGS[2], ARGS[3]
KEEP = len(ARGS) > 4 and ARGS[4] == "keep"
s = reset()

SUN = np.array([-math.sin(math.radians(54)) * math.cos(math.radians(19)), math.sin(math.radians(19)), -math.cos(math.radians(54)) * math.cos(math.radians(19))])
SUN_E = 3.4 * np.array([1.0, 0.6939, 0.3515])
ENV = 0.95
LUM = np.array([0.2126, 0.7152, 0.0722])
KEY = np.array([-0.66, 0.3, 0.69]) / np.linalg.norm([-0.66, 0.3, 0.69])  # الوهج الأمامي في light.ts


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def radiance(v):
    """نسخة من radiance في light.ts. v: (..., 3) بمحاور glTF."""
    mix = lambda a, b, t: a + (b - a) * t[..., None]
    A = lambda *c: np.array(c) * np.ones(v.shape)
    k = v @ SUN; y, z = v[..., 1], v[..., 2]
    warm = step(-0.35, 0.95, k)
    c = mix(A(0.36, 0.52, 0.78), A(1.02, 0.8, 0.52), warm)
    c = mix(c, mix(A(0.2, 0.36, 0.68), A(0.5, 0.52, 0.56), warm), step(0.05, 0.8, y))
    c = np.where((y > 0.25)[..., None], mix(c, A(0.1, 0.13, 0.05), 0.55 * step(0.25, 0.75, y) * step(0.5, -0.4, z)), c)
    c = mix(c, mix(A(0.13, 0.14, 0.05), A(0.27, 0.23, 0.09), step(-0.6, 0.8, k)), step(0.03, -0.06, y))
    g = np.maximum(0, k) ** 40 * 5 + np.maximum(0, k) ** 6 * 0.9
    return np.where((y > -0.05)[..., None], c + g[..., None] * np.array([1, 0.8, 0.5]), c) * ENV


z = np.load(f"{d}/wicker_mesh.npz")
wicker = B.mesh_from("wicker", z["P"], z["F"], z["UV"], z["N"])
B.pbr(wicker, "wicker", f"{d}/wicker_albedo.png", None, 0.8)
a = np.load(f"{d}/arm_low.npz"); meta = json.load(open(f"{d}/arm.json"))
# اليد اليمنى مرآة اليسرى، مع إزاحة خفيفة على الحافة حتى لا تتطابقا
pivot = np.array([-0.108, 0, 0]); th = math.radians(2.0); lift = np.array([0, -0.002, 0])
Ry = np.array([[math.cos(th), 0, math.sin(th)], [0, 1, 0], [-math.sin(th), 0, math.cos(th)]])
M = np.array([-1, 1, 1])
wL, dL = np.array(meta["wrist"]), np.array(meta["arm"])
move = lambda p: ((p - pivot) @ Ry.T + pivot + lift) * M
wR, dR = move(wL), (dL @ Ry.T) * M
P = np.vstack([a["P"], move(a["P"])]); n = len(a["P"])
F = np.vstack([a["F"], a["F"][:, ::-1] + n]); UV = np.vstack([a["UV"], a["UV"][:, ::-1]])
Nn = np.vstack([a["N"], (a["N"] @ Ry.T) * M])
hands = B.mesh_from("hands", P, F, UV.reshape(-1, 2), Nn)
B.pbr(hands, "skin", f"{d}/skin_albedo.png", None, 0.6)

# ---------- الضوء ----------
w = bpy.data.worlds.new("env"); s.world = w; w.use_nodes = True
W, H = 256, 128
lat = ((np.arange(H) + 0.5) / H - 0.5) * math.pi; lon = ((np.arange(W) + 0.5) / W - 0.5) * 2 * math.pi
LO, LA = np.meshgrid(lon, lat)
# مسقط Blender: مركز الصورة نحو -Y، والاتجاه الموجب إلى اليمين نحو +X... يُبنى بالاتجاه مباشرة
bx, by, bz = -np.cos(LA) * np.sin(-LO), -np.cos(LA) * np.cos(LO), np.sin(LA)
dirs = np.stack([bx, bz, -by], -1)
im = bpy.data.images.new("env", W, H, float_buffer=True, is_data=True)
im.pixels.foreach_set(np.dstack([radiance(dirs), np.ones((H, W))]).astype(np.float32).ravel())
nt = w.node_tree; e = nt.nodes.new("ShaderNodeTexEnvironment"); e.image = im; e.interpolation = "Linear"
nt.links.new(e.outputs[0], nt.nodes["Background"].inputs[0]); nt.nodes["Background"].inputs[1].default_value = 1
L = bpy.data.lights.new("sun", "SUN"); L.energy = 1; L.angle = 0.02; L.color = (1, 1, 1)
L.energy = float(SUN_E[0]); L.color = tuple(SUN_E / SUN_E[0])
lo = bpy.data.objects.new("sun", L); bpy.context.collection.objects.link(lo)
lo.rotation_euler = Vector((-SUN[0], SUN[2], -SUN[1])).to_track_quat("-Z", "Y").to_euler()

rest = B.rest_matrix()
for o in (wicker, hands):
    o.matrix_world = rest
# الضوء بلا حجب: تكامل السماء على نصف الكرة لكل ناظم
g = 24; la = (np.arange(g) + 0.5) / g * math.pi - math.pi / 2; lo_ = (np.arange(2 * g) + 0.5) / g * math.pi
LA2, LO2 = np.meshgrid(la, lo_, indexing="ij")
Q = np.stack([np.cos(LA2) * np.cos(LO2), np.sin(LA2), np.cos(LA2) * np.sin(LO2)], -1).reshape(-1, 3)
dw = (np.cos(LA2) * (math.pi / g) ** 2).ravel(); RQ = radiance(Q)
Rt = np.array(rest.to_3x3()); back = lambda v: np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1)


def light_ratio(o, NN):
    me = o.data
    ca = me.color_attributes.new("bake", "FLOAT_COLOR", "POINT"); me.color_attributes.active_color = ca
    s.cycles.samples = 512; s.cycles.use_denoising = False
    s.render.bake.use_selected_to_active = False; s.render.bake.target = "VERTEX_COLORS"
    s.render.bake.use_pass_direct = True; s.render.bake.use_pass_indirect = True; s.render.bake.use_pass_color = False
    select(o); bpy.ops.object.bake(type="DIFFUSE")
    ca = me.color_attributes["bake"]
    c = np.empty(len(me.vertices) * 4, np.float32); ca.data.foreach_get("color", c); got = c.reshape(-1, 4)[:, :3].astype(float)
    nw = back(B.to_blender(NN) @ Rt.T); nw /= np.linalg.norm(nw, axis=1, keepdims=True)
    env = np.zeros((len(nw), 3))
    for i in range(0, len(nw), 2000):
        env[i:i + 2000] = (np.maximum(0, nw[i:i + 2000] @ Q.T) * dw) @ RQ
    sun = np.maximum(0, nw @ SUN)[:, None] * SUN_E / math.pi; env = env / math.pi
    me.color_attributes.remove(ca)
    return got, sun, env


def shown(NN):
    """الضوء الذي يحسبه عارض اللعبة لليدين: الشمس بلا حجب، وسماء lightFigure في stage.ts بوهجها الأمامي (1.5) وشدتها (0.8)."""
    nw = back(B.to_blender(NN) @ Rt.T); nw /= np.linalg.norm(nw, axis=1, keepdims=True)
    sky = (RQ / ENV + 1.5 * np.maximum(0, Q @ KEY)[:, None] ** 3.2 * np.array([1, 0.8, 0.56])) * 0.8
    e_ = np.vstack([(np.maximum(0, nw[i:i + 2000] @ Q.T) * dw) @ sky for i in range(0, len(nw), 2000)])
    return (e_ + np.maximum(0, nw @ SUN)[:, None] * SUN_E) / math.pi


def shade_palm(r, NN, got, lg):
    """باطن اليد اليمنى المقابل للجدار. السلة تحجب عنه الشمس ووهج الأمام، والعارض لا يعرف ذلك، ولمعانهما لا تخففه ألوان الرؤوس، فتظهر بقعة شاحبة.
    تُدار نواظمه عنهما كنواظم اليسرى، ويُعطى الضوء الظاهر على نظيره فيها."""
    f = a["F"]; nl, nr = NN[:n], NN[n:]; left, right = r[:n] * shown(nl), r[n:] * shown(nr)
    hid = 1 - step(0.10, 0.30, (got[n:] @ LUM) / (shown(nr) @ LUM)); m = smooth(hid[:, None], f, 6)
    # الميل نحو العين يمنع لمعة العشب عند الحافة
    t = nr * np.hstack([1 - 1.75 * m, np.ones((n, 2))]) + np.array([0, 0, 1.0]) * (0.45 * m + 0.6 * m * (1 - m)); t /= np.linalg.norm(t, axis=1, keepdims=True)
    want = left * (np.clip(lg[n:] / lg[:n], 0.6, 1.5) ** 0.8)[:, None]
    q = (right * (1 - m) + want * m) / shown(t); q = np.clip(q / np.maximum(q.max(1), 1)[:, None], 0.02, 1)
    print("باطن اليمنى المحجوب", int((m > 0.5).sum()), "رأساً")
    return np.vstack([r[:n], q]), np.vstack([nl, t])


def bowl_contact(P, N_):
    """الجدار الداخلي والقاع: ضوؤهما كله من العارض (src/render/bowl.ts) لأنه يتغير مع ميل السلة وما فيها، فلا يُحفظ هنا إلا ظل التلامس تحت الحافة وعند زاوية القاع."""
    t = json.load(open(f"{d}/basket.json"))["inner"]; a_, b_, floor = t[0]["a"], t[0]["b"], t[-1]["y"]; x, y, z_ = P.T
    radial = N_[:, 0] * x / a_ ** 2 + N_[:, 2] * z_ / b_ ** 2; q = np.hypot(x / a_, z_ / b_); inside = (y < -0.01) & (q < 1.03) & ((radial < 0) | (N_[:, 1] > 0.5))
    base = N_[:, 1] > 0.5; qe = np.hypot(x / t[-1]["a"], z_ / t[-1]["b"]); corner = np.where(base, np.maximum(1 - qe, 0) * t[-1]["b"], np.maximum(y - floor, 0))
    r = (1 - 0.40 * np.exp(-np.maximum(-y - 0.012, 0) / 0.011)) * (1 - 0.30 * np.exp(-corner / 0.016))
    return r, inside

def neighbours(F, n):
    e = np.vstack([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); return np.vstack([e, e[:, ::-1]])


def smooth(v, F, it):
    E = neighbours(F, len(v)); deg = np.bincount(E[:, 0], minlength=len(v))[:, None]
    for _ in range(it):
        a_ = np.stack([np.bincount(E[:, 0], weights=v[E[:, 1], k], minlength=len(v)) for k in range(v.shape[1])], 1) / np.maximum(deg, 1)
        v = v * 0.5 + a_ * 0.5
    return v


for o, NN, FF, it in ((wicker, z["N"], z["F"], 1), (hands, Nn, F, 1)):
    got, sun, env = (np.load(f"{d}/light_{o.name}.npz")[k] for k in ("got", "sun", "env")) if KEEP else light_ratio(o, NN); full = sun + env
    r = got / np.maximum(full, 1e-4)
    print("ضوء", o.name, "الوسيط", np.median(r, 0).round(2), "p5", np.percentile(r, 5, axis=0).round(2), "p95", np.percentile(r, 95, axis=0).round(2))
    if not KEEP:
        np.savez(f"{d}/light_{o.name}.npz", got=got, sun=sun, env=env, P=z["P"] if o is wicker else P, N=NN)
    # يُخفَّف التعتيم قليلاً لأن تدريج العارض يزيده
    r = np.clip(r, 0.06, 1.0)
    if o is hands:
        # خط التلامس محجوب دائماً، ولا يُترك فيه مثلث يلمع
        r = smooth(r, FF, 10); q = np.concatenate([a["near"], a["near"]]); r = r * (0.30 + 0.70 * step(0.001, 0.013, q))[:, None]
    r = r ** 0.72 * (1 - 0.40 * (1 - r) ** 3)
    r = smooth(r, FF, it)
    if o is wicker:
        cr, inside = bowl_contact(z["P"], z["N"]); print("الجوف", int(inside.sum()), "رأساً")
    # لا يُبالغ في اللون المرتد: نصفه فقط
    g_ = r @ LUM
    if o is hands:
        # ظل الجلد دافئ لأن الضوء ينفذ فيه، والساعد المكشوف للشمس لا يُترك ساطعاً
        # يُنعَّم الضوء نفسه لا نسبته، وإلا بقيت بقعة داكنة بين جانب تضيئه الشمس في العارض وجانب مكشوف للسماء
        lg = smooth((np.clip(got, 0, 4) @ LUM)[:, None], FF, 5)[:, 0] * (0.32 + 0.68 * step(0.001, 0.013, np.concatenate([a["near"], a["near"]]))); lt = 0.42 * (np.maximum(lg, 0.02) / 0.42) ** 0.80
        # وتُنعَّم صبغته على سطح الجلد، فلا تبقى بقعة خضراء من العشب بجانب بقعة برتقالية من الشمس
        c1 = smooth(full / (full @ LUM)[:, None], FF, 60); c2 = smooth(got + 0.02, FF, 60); ch = c1 * 0.8 + c2 / (c2 @ LUM)[:, None] * 0.2; ch = ch / (ch @ LUM)[:, None]
        r = lt[:, None] * ch / np.maximum(full, 1e-4); r = np.clip(r / np.maximum(r.max(1), 1)[:, None], 0.02, 1); r = r * (1 - 0.12 * step(-0.02, 0.10, np.concatenate([a["D"], a["D"]])))[:, None]
        r, nv = shade_palm(r, NN, got, np.maximum(lg, 0.02)); o.data.normals_split_custom_set_from_vertices([tuple(v) for v in B.to_blender(nv)])
    else:
        # الوجه الخارجي: ضوء العشب أخضر، فيُقرَّب من لون القش
        ch = smooth(full / (full @ LUM)[:, None], FF, 6); tone = ch * 0.72 + np.array([1.13, 0.97, 0.88]) * 0.28; tone = tone / (tone @ LUM)[:, None]
        ro = g_[:, None] * tone / ch; ro = ro / np.maximum(ro.max(1), 1)[:, None]; low = step(0.004, -0.03, z["P"][:, 1])[:, None]
        ro = ro * low + (r * 0.6 + g_[:, None] * 0.4) * (1 - low)
        r = np.where(inside[:, None], cr[:, None], ro)
    ca = o.data.color_attributes.new("Color", "BYTE_COLOR", "POINT")
    ca.data.foreach_set("color", np.hstack([r, np.ones((len(r), 1))]).astype(np.float32).ravel())
    o.data.color_attributes.active_color = ca; o.data.color_attributes.render_color_index = 0
for o in (wicker, hands):  # بعد حساب الاثنين، وإلا فقدت اليدان ظل السلة عليهما
    o.matrix_world = Matrix.Identity(4)

# ---------- المواد والعظام ----------
for o, al, nm, rough in ((wicker, "wicker_albedo", "wicker_normal", 0.8), (hands, "skin_albedo", "skin_normal_f", 0.6)):
    name = o.data.materials[0].name; o.data.materials[0].name = "old"
    B.pbr(o, name, f"{d}/{al}.png", f"{d}/{nm}.png", rough, vcol=True)
ad = bpy.data.armatures.new("basketRig"); arm = bpy.data.objects.new("basketRig", ad); bpy.context.collection.objects.link(arm)
select(arm); bpy.ops.object.mode_set(mode="EDIT")
root = ad.edit_bones.new("basketRoot"); root.head = (0, 0, 0); root.tail = (0, 0, 0.1)
for nme, w0, dr in (("foreArmL", wL, dL), ("foreArmR", wR, dR)):
    b = ad.edit_bones.new(nme); h = Vector(B.to_blender(w0)); b.head = h; b.tail = h + Vector(B.to_blender(dr)).normalized() * 0.3; b.parent = root
bpy.ops.object.mode_set(mode="OBJECT")
DD = np.concatenate([a["D"], a["D"]]); wt = step(-0.035, 0.050, DD)
for nme in ("basketRoot", "foreArmL", "foreArmR"):
    hands.vertex_groups.new(name=nme)
for i in range(len(P)):
    x = float(wt[i])
    if x > 0:
        hands.vertex_groups["foreArmL" if i < n else "foreArmR"].add([i], x, "REPLACE")
    if x < 1:
        hands.vertex_groups["basketRoot"].add([i], 1 - x, "REPLACE")
md = hands.modifiers.new("arm", "ARMATURE"); md.object = arm; hands.parent = arm
print("TRIS wicker", tris(wicker), "hands", tris(hands))
export([wicker, hands, arm], raw, True)

r4 = lambda v: [round(float(x), 4) for x in v]
json.dump({"tilt": B.TILT, "drop": B.DROP, "wrist": {"L": r4(wL), "R": r4(wR)}, "arm": {"L": r4(dL), "R": r4(dR)}}, open(js, "w"))