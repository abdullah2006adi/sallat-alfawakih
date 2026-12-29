"""المرحلة 2: ألوان المناطق المقصوصة والبقع، ومناطق الجسم، وأهمية كل جزء عند التخفيف. (بايثون عادي)
python tools/blender/men_fix.py <name> <src.glb> <work_dir>
الناتج <name>-fix.npz: col وalpha (لون بديل لكل رأس)، وgain (ضرب للون الخامة)، وsoft (تخفيف للناظم)،
وregion (0 جسم، 1 ذراع يسرى، 2 ذراع يمنى، 3 ما فوق الإبط)، وimp.
"""
import sys

import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree

from men_data import ARMPIT, BEARD, beard_plane
from men_mesh import adjacency, flood_fast, glb_images, grow, sample, smoothstep, vertex_normals

name, src, work = sys.argv[1:4]
d = np.load(f"{work}/{name}-high.npz")
V, F, UV, cut = d["V"], d["F"], d["UV"].astype(np.float64), d["cut"]
UV = np.stack([UV[..., 0], 1 - UV[..., 1]], -1)  # من عرف Blender إلى عرف glTF
n = len(V)
x, y, z = V.T
ax = np.abs(x)
A = adjacency(F, n)
img, _ = glb_images(src)

ok = cut == 0
col = np.zeros((n, 3))
cnt = np.zeros(n)
for k in range(3):
    np.add.at(col, F[ok, k], sample(img, UV[ok, k]))
    np.add.at(cnt, F[ok, k], 1)
col /= np.maximum(cnt, 1)[:, None]


def verts_of(mask):
    m = np.zeros(n, bool)
    m[F[mask].ravel()] = True
    return m


sleeve = verts_of(cut == 1)
web = verts_of(cut == 2)
slit = verts_of(cut == 3)
top = ARMPIT[name]

# الذراع: كل ما يتصل بأطراف الأصابع تحت مستوى الإبط
region = np.where(y > top - 0.0015, 3, 0)
for i, s in ((1, 1), (2, -1)):
    band = (y > 0.42) & (y < 0.44)
    seeds = band & (x * s > (x * s)[band].max() - 0.012)  # ظهر اليد أبعد ما في هذا الارتفاع عن الجسم
    region[flood_fast(A, seeds, y <= top - 0.0015)] = i
arms = (region == 1) | (region == 2)
print("FIX", name, "arm verts", int((region == 1).sum()), int((region == 2).sum()), "body", int((region == 0).sum()))
assert (region[(y < 0.3)] == 0).all(), "الذراع ما زالت ملتصقة بالجسم"
hand = arms & (y < 0.482)

mx, mn = col.max(1), col.min(1)
sat = (mx - mn) / np.maximum(mx, 1e-3)
warm = (col[:, 0] - col[:, 2]) / np.maximum(col[:, 0], 1e-3)
bad = np.zeros(n, bool)
if name == "elder":
    b = hand & (warm < 0.36) & (y > 0.395)
    bad |= grow(A, b, 3) & hand
    near = ~arms & (ax > 0.105) & (ax < 0.15) & (y > 0.385) & (y < 0.495) & (z > -0.05) & (z < 0.01)
    bad |= grow(A, near & (mx > 0.46) & (sat < 0.33), 4) & near
if name == "youth":
    b = hand & (warm < 0.30) & (y > 0.395) & (y < 0.47)
    bad |= grow(A, b, 3) & hand
    near = ~arms & (ax > 0.10) & (ax < 0.145) & (y > 0.40) & (y < 0.475) & (z > -0.02) & (z < 0.025)
    bad |= grow(A, near & (mx > 0.52), 3) & near
if name == "farmer":
    shoe = y < 0.07
    bad |= grow(A, shoe & (mx > 0.50) & (sat < 0.30), 4) & shoe
    fold = np.linalg.norm(V - [-0.0505, 0.8160, 0.0185], axis=1) < 0.011  # خامة مشوشة داخل ثنية الياقة
    bad |= fold & (col.mean(1) < 0.62) & (col[:, 0] < 1.3 * col[:, 1])
print("FIX", name, "stains", int(bad.sum()), "sleeve", int(sleeve.sum()), "web", int(web.sum()))
bad |= grow(A, sleeve | web, 2) | slit
painted = np.zeros(n, bool)
if name in BEARD:  # جدار الرقبة خلف الشق جلد كله إلى قرب آخره، وجدار اللحية يأخذ لونها
    zm, half = beard_plane(BEARD[name], x, y)
    y0, y1 = BEARD[name][0][0], BEARD[name][-1][0]
    skinny = (col[:, 0] > 1.25 * col[:, 1]) & (mx > 0.35)
    ref = np.median(col[skinny & (ax < 0.03) & (y > y0 - 0.035) & (y < y0 + 0.004) & (z > 0) & (z < zm)], 0)
    wall = slit & (z < zm) & (y < y1 - 0.012)
    col[wall] = ref * (1 - 0.14 * smoothstep(y0, y1, y[wall]))[:, None]
    bad[wall] = False
    if name == "farmer":  # الجدار المقابل من اللحية شعر كله، وإلا ظهرت فيه رقعة جلد حين يلتفت
        thick = ~slit & (col.mean(1) < 0.2) & (y > y0) & (y < y1 + 0.01) & (z > zm)
        dark = np.median(col[thick], 0)
        wall = slit & (z >= zm) & (y < y1 - 0.004)
        under = ~slit & (z > zm) & (y > y0 - 0.002) & (y < 0.847) & (ax < half + 0.004) & (col.mean(1) > 0.2)
        col[wall | under] = dark
        rim = np.where(slit & (z < zm))[0]  # ظل خفيف على الرقبة تحت حافة اللحية
        t = 1 - smoothstep(0.0040, 0.0100, cKDTree(V[thick]).query(V[rim])[0])
        col[rim] *= 1 - t[:, None] * np.array([0.16, 0.20, 0.22])
        painted[wall | under] = True
        bad &= ~painted
        print("    beard wall", int(wall.sum()), "underside", int(under.sum()), "rim", int((t > 0.5).sum()))
    print("    throat", np.round(ref * 255), int(wall.sum()), "of", int(slit.sum()))

# ملء توافقي: لون كل رأس معيب هو متوسط جيرانه، والحدود ألوان سليمة
alpha = (bad | slit | painted).astype(np.float64)
ids = np.where(bad)[0]
if len(ids):
    sub = A[ids]
    deg = np.asarray(sub.sum(1)).ravel()
    good = ~bad
    rhs = sub[:, np.where(good)[0]] @ col[good]
    M = sp.diags(deg) - sub[:, ids] + sp.eye(len(ids)) * 1e-6
    lu = splu(M.tocsc())
    col[ids] = np.stack([lu.solve(rhs[:, c]) for c in range(3)], 1)

if name == "youth":  # طرفا الياقة عند الكتف مرسومان بلون الجلد في المصدر
    end = (ax > np.where(y > 0.820, 0.0515, 0.0560)) & (ax < 0.074) & (y > 0.806) & (y < 0.836) & (z > -0.045)
    odd = grow(A, end & (col[:, 0] > 1.04 * col[:, 1]), 1) & end
    cloth = np.where((col[:, 0] < 0.98 * col[:, 1]) & (y > 0.79) & (y < 0.83) & (ax > 0.045))[0]
    col[odd] = col[cloth][cKDTree(V[cloth]).query(V[odd], k=6)[1]].mean(1)
    alpha[grow(A, odd, 1) & end] = 1

# طيات خفيفة على قماش الإبط حتى لا يبدو أملس كالبلاستيك
rng = np.random.default_rng(7)
f = np.zeros(n)
for _ in range(10):
    k = rng.normal(size=3) * [70, 26, 90]
    f += np.sin(V @ k + rng.uniform(0, 6.28))
f /= 10 ** 0.5
fine = np.sin(x * 2300 + y * 900) * np.sin(y * 2600 - z * 800)
s = grow(A, sleeve, 2)
depth = smoothstep(top - 0.10, top, y)
col[s] *= (1 + 0.05 * f[s] + 0.02 * fine[s] - 0.12 * depth[s])[:, None]
col = np.clip(col, 0, 1)

# ---------- درجة البشرة: خامة المولّد أشد حمرة من صورة المرجع، والأظفار مائلة إلى البنفسجي ----------
deg_all = np.asarray(A.sum(1)).ravel()
# جنب الجذع تحت الإبط كان ملتصقاً بالكم في المصدر، فلونه خليط باهت أو شق أسود، ويظهر حين تُرفع الذراع: يأخذ لون الثوب
r_, l_ = col[:, 0] / np.maximum(col[:, 1], 1e-3), col.mean(1)
like = {"youth": r_ < 0.97, "farmer": (r_ > 1.32) & (l_ < 0.46), "elder": (r_ > 1.02) & (r_ < 1.20)}[name]
side = (y > 0.60) & (ax > 0.070) & ((region == 0) | ((name != "farmer") & (region == 3) & (y < top + 0.03)))
goal = np.median(col[like & (region == 0) & (y > 0.62) & (y < 0.74) & (ax > 0.045) & (ax < 0.10)], 0)
wrong = side & (~like | (l_ < 0.62 * goal.mean()))
flank = (grow(A, wrong, 4) & side).astype(float)
low = l_.copy()
for i in range(15):
    low = 0.4 * low + 0.6 * (A @ low) / deg_all
    if i < 4:
        flank = 0.5 * flank + 0.5 * (A @ flank) / deg_all
flank = np.clip(flank * 1.3, 0, 1)
col += flank[:, None] * (goal * np.clip(l_ / np.maximum(low, 1e-3), 0.86, 1.14)[:, None] - col)
alpha = np.maximum(alpha, flank)
print("    flank", int(wrong.sum()), "of", int(side.sum()), "goal", np.round(goal * 255))
raw = col.copy()  # ألوان المصدر قبل الضبط، تعتمد عليها قواعد الأوزان
lum = col.mean(1)


def ratios(c):
    return c[:, 0] / np.maximum(c[:, 1], 1e-3), c[:, 1] / np.maximum(c[:, 2], 1e-3)


rg, gb = ratios(col)
skin = (rg > 1.25) & (gb < 1.5) & (gb > 1.0) & (lum > 0.28)
skin &= (arms & (y < 0.60)) | (y > 0.845) | ((y > 0.78) & (ax < 0.05)) | ((y < 0.17) & (name != "farmer"))
m = (skin | hand).astype(float)
for _ in range(8):
    m = 0.5 * m + 0.5 * (A @ m) / deg_all
tone = {"youth": (1.02, 1.03, 1.02), "farmer": (1.03, 1.08, 1.06), "elder": (1.05, 1.13, 1.10)}[name]
gain = 1 + m[:, None] * (np.array(tone) - 1)
rg, gb = ratios(col * gain)
f = 1 + m * (np.clip(rg / (1.60 if name == "farmer" else 1.52), 1, 1.25) - 1)
gain[:, 1] *= f
gain[:, 2] *= f
gain[:, 2] *= 1 + m * (np.clip(gb / 1.11, 0.8, 1) - 1)
# سمرة الشمس كما في صورة المرجع (قيم خطية محوّلة إلى sRGB)
tan = np.array({"youth": (1.0, 0.84, 0.70), "farmer": (1.0, 1.02, 1.10), "elder": (0.90, 0.75, 0.68)}[name]) ** (1 / 2.25)
gain *= 1 + m[:, None] * (tan - 1)
if name == "farmer":  # جبهته أفتح من المرجع قليلاً
    gain *= (1 - 0.075 * m * smoothstep(0.918, 0.938, y) * smoothstep(-0.01, 0.02, z))[:, None]
soft = np.zeros(n)
if name == "youth":  # شفتاه في الخامة بنيتان داكنتان كأن عليهما شارباً
    w = np.exp(-(ax / 0.0170) ** 8) * smoothstep(0.8595, 0.8630, y) * (1 - smoothstep(0.8755, 0.8785, y)) * (z > 0.02)
    dark = np.clip((0.575 - lum) / 0.42, 0, 1)
    gain *= 1 + (w * (0.12 + 0.55 * dark))[:, None] * [1.0, 0.86, 0.88]
    soft = w
for _ in range(2):
    gain = 0.5 * gain + 0.5 * (A @ gain) / deg_all[:, None]


# ---------- القماش: مضبوط بقياس متوسط كل ثوب في لقطة اللعبة على نظيره في صورة المرجع. الضرب يحفظ النسيج، والتشبع يُخفَّض في الخبز ----------
def patch(mask):
    """حدود القماش ناعمة، وتُضم إليه الثقوب الصغيرة من طياته الداكنة."""
    m = mask.astype(float)
    for _ in range(6):
        m = 0.4 * m + 0.6 * (A @ m) / deg_all
    m = (m > 0.45).astype(float)
    for _ in range(3):
        m = 0.5 * m + 0.5 * (A @ m) / deg_all
    return m


rg, gb = ratios(col)
lum = col.mean(1)
if name == "youth":
    shirt = patch((rg < 1.05) & (gb < 1.06) & (y > 0.38) & (y < 0.85))
    pants = patch((rg < 1.26) & (gb > 1.05) & (y > 0.115) & (y < 0.44) & ~arms)
elif name == "farmer":
    chest = (y > 0.70) & (ax < 0.050) & (z > -0.035)  # جلد الصدر والرقبة في فتحة القميص
    shirt = patch((rg > 1.32) & (gb > 1.36) & (y > 0.545) & (y < 0.858) & (lum < 0.46) & (lum > 0.13) & ~arms & ~chest) * ~chest  # الصدرية
    pants = patch((rg > 1.18) & (rg < 1.46) & (lum < 0.33) & (y > 0.075) & (y < 0.45) & ~arms)
else:
    olive = (rg < 1.24) & (gb > 1.26) & (y > 0.40) & (y < 0.84) & (lum < 0.60)
    olive &= flood_fast(A, olive & (y < 0.74), olive)  # أطراف اللحية زيتونية في المصدر، وليست من القميص
    shirt = patch(olive)
    pants = patch((rg < 1.30) & (y > 0.115) & (y < 0.45) & ~arms & (lum < 0.5)) * (1 - shirt)
CLOTH = {  # (ضرب، تشبع) للقميص أو الصدرية، ثم للسروال
    "youth": ((0.965, 0.99, 1.01), 0.60, (0.915, 0.89, 0.885), 1.0),
    "farmer": ((1.205, 1.15, 1.06), 1.0, (0.975, 0.93, 0.90), 1.0),
    "elder": ((0.79, 0.80, 0.765), 0.88, (0.87, 0.86, 0.875), 1.0),
}[name]
gain *= 1 + shirt[:, None] * (np.array(CLOTH[0]) - 1)
gain *= 1 + pants[:, None] * (np.array(CLOTH[2]) - 1)
chroma = 1 + shirt * (CLOTH[1] - 1) + pants * (CLOTH[3] - 1)
# الشعر واللحية: في خامة المولّد خضرة تظهر كحافة زيتونية، فيُردّان إلى لون محايد دافئ
rg, gb = ratios(col)
hair = np.zeros(n)
if name == "farmer":
    hair = patch((lum < 0.27) & (y > 0.803) & ~shirt.astype(bool) & ((z > beard_plane(BEARD[name], x, y, 1.25)[0]) | (y > 0.862)))
    warm_hair = np.array([1.10, 1.0, 0.92])
elif name == "elder":
    hair = patch((rg < 1.24) & (y > 0.785) & (y < 0.925) & (np.hypot(x, z) < 0.09) & (shirt < 0.3) & ((z > beard_plane(BEARD[name], x, y, 1.25)[0]) | (y > 0.845)))
    warm_hair = np.array([1.035, 1.0, 0.935])
if hair.any():
    chroma = chroma * (1 - 0.88 * hair)
    after = 1 + hair[:, None] * (warm_hair - 1)
else:
    after = np.ones((n, 3))
print("    cloth", int((shirt > 0.5).sum()), "trousers", int((pants > 0.5).sum()))
# باطن الكم وجنب القميص أسودان في المصدر لأن الذراع كانت مسدلة، ويظهران كاملين حين تُرفع: يُردّان إلى سطوع ظاهر الكم
N = vertex_normals(V, F)
fabric = ((m < 0.3) & (y > 0.585) & (y < top + 0.03) & (ax > 0.065) & ((shirt < 0.3) if name == "farmer" else (shirt > 0.3))).astype(float)
if name == "farmer":
    fabric *= (raw[:, 0] < 1.42 * raw[:, 1]) & (arms | ((y > top) & (ax > 0.10)))
outer = (fabric > 0) & (N[:, 0] * np.sign(x) > 0.55) & (arms | (y > top)) & (y > 0.64)
goal = np.median(raw[outer], 0)
low, wide = raw * fabric[:, None], fabric.copy()
for _ in range(45):
    low, wide = 0.4 * low + 0.6 * (A @ low) / deg_all[:, None], 0.4 * wide + 0.6 * (A @ wide) / deg_all
lift = np.clip(goal * 0.95 / np.maximum(low / np.maximum(wide, 1e-6)[:, None], 0.02), 1, 5) ** 0.94
soft_edge = fabric.copy()
for _ in range(4):
    soft_edge = 0.5 * soft_edge + 0.5 * (A @ soft_edge) / deg_all
lift = 1 + np.minimum(soft_edge, 1)[:, None] * (lift - 1)
if name == "farmer":  # قميصه الأبيض مع كميه
    linen = patch((ratios(raw)[0] < 1.22) & (raw.mean(1) > 0.40) & (y > 0.38) & (y < 0.862))
    linen = np.maximum(linen, np.minimum(soft_edge, 1)) * (1 - np.clip(m, 0, 1)) * (1 - shirt)
    gain *= 1 + linen[:, None] * (np.array([0.86, 0.89, 0.95]) - 1)
    print("    linen", int((linen > 0.5).sum()))
print("    sleeve lift", int((lift.mean(1) > 1.3).sum()), "of", int(fabric.sum()), "goal", np.round(goal * 255), "max", lift.max(0).round(2))
gain *= lift
col = col * gain
grey = col @ [0.2126, 0.7152, 0.0722]
col = np.clip((grey[:, None] + (col - grey[:, None]) * chroma[:, None]) * after, 0, 1)
if name == "elder":  # ما تحت الشارب واللحية يضيئه العشب من أسفل فيخضرّ: ظل دافئ كلون الشفة والجلد تحت الشعر
    m2 = smoothstep(0.10, 0.55, -N[:, 1]) * smoothstep(0.80, 0.81, y) * (1 - smoothstep(0.868, 0.872, y)) * (np.maximum(hair, 0) > 0.05)
    line = (raw.mean(1) < 0.33) & (raw[:, 0] > 1.35 * raw[:, 1]) & (ax < 0.022) & (y > 0.844) & (y < 0.866) & (z > 0.03)
    off = cKDTree(V[line]).query(V)[0]
    lip = (1 - smoothstep(0.0012, 0.0036, off)) * smoothstep(-0.05, 0.35, -N[:, 1]) * (y > 0.8455)
    for _ in range(2):
        m2, lip = 0.5 * m2 + 0.5 * (A @ m2) / deg_all, 0.5 * lip + 0.5 * (A @ lip) / deg_all
    roll = smoothstep(0.10, 0.50, -N[:, 1]) * (y > 0.8455) * (y < 0.870) * (ax < 0.031) * (z > 0.03) * (hair > 0.05)  # باطن الشارب
    for _ in range(2):
        roll = 0.5 * roll + 0.5 * (A @ roll) / deg_all
    shade = 1 + m2[:, None] * (np.array([0.92, 0.76, 0.76]) - 1)
    after = after * shade
    col = col * shade
    roll = np.clip(roll * 1.1, 0, 0.88)
    col = col + roll[:, None] * (np.array([0.37, 0.205, 0.18]) - col)
    alpha = np.maximum(alpha, roll)
    lip = np.clip(lip * 1.25, 0, 1)
    col = col + lip[:, None] * (np.array([0.29, 0.165, 0.125]) - col)
    alpha = np.maximum(alpha, lip)

# ظل تماس على الجلد بمحاذاة الشعر والياقة، فلا تظهر عند التقائهما حافة باهتة
hairy = (raw.mean(1) < 0.30) & (y > 0.845) & ~((ax < 0.038) & (y < 0.936) & (z > 0.015)) & (name != "elder")
collar = (y > 0.70) & (y < 0.86) & (ax < 0.085) & ((shirt > 0.5) | ((raw[:, 0] < 1.24 * raw[:, 1]) & (raw.mean(1) > 0.42) & (name == "farmer")))
flesh = (m > 0.4) & (y > 0.70) & ~hairy & ~collar
off = cKDTree(V[hairy | collar]).query(V[flesh])[0]
touch = np.zeros(n)
touch[flesh] = 1 - smoothstep(0.0010, 0.0055, off)
for _ in range(2):
    touch = 0.5 * touch + 0.5 * (A @ touch) / deg_all
shade = 1 + (touch * np.clip(m, 0, 1))[:, None] * (np.array([0.80, 0.74, 0.72]) - 1)
after = after * shade
col = col * shade
if name != "elder":  # حافة الشعر في خامة المصدر متقطعة بنقاط باهتة، فيؤخذ هناك لون الرؤوس الناعم
    edge = (y > (0.885 if name == "youth" else 0.925)) & ((touch > 0.25) | (hairy & (cKDTree(V[flesh]).query(V)[0] < 0.0025)))
    edge = edge.astype(float)
    for _ in range(2):
        edge = 0.5 * edge + 0.5 * (A @ edge) / deg_all
    alpha = np.maximum(alpha, np.clip(edge * 1.3, 0, 1))
if name == "youth":  # باطن الياقة يواجه العنق وتبلغه الشمس من فوق الكتف فيبدو بقعاً بيضاء: يُعتم كأن العنق يحجبه
    tuck = (shirt > 0.4) & (y > 0.795) & (y < 0.840) & (ax > 0.036) & (ax < 0.068) & (-np.sign(x) * N[:, 0] > 0.12)
    tuck = (tuck & (cKDTree(V[flesh]).query(V)[0] < 0.010)).astype(float)
    for _ in range(3):
        tuck = 0.5 * tuck + 0.5 * (A @ tuck) / deg_all
    shade = 1 - np.clip(tuck * 1.3, 0, 1)[:, None] * np.array([0.82, 0.78, 0.70])
    after = after * shade
    col = col * shade
    print("    inner collar", int((tuck > 0.5).sum()))

# الأهمية عند التخفيف: الوجه واليدان أدق، ثم الأذنان والشعر والقدمان
imp = np.full(n, 0.0)
face = (y > (0.80 if name == "elder" else 0.83)) & (z > 0.012) & (ax < 0.056)
if name == "elder":
    face &= y < 0.935
imp = np.maximum(imp, np.where(face, 1.0, 0))
imp = np.maximum(imp, np.where(hand, 0.85, 0))
imp = np.maximum(imp, np.where(y > 0.84, 0.35, 0))
imp = np.maximum(imp, np.where(y < 0.075, 0.25, 0))
imp = np.maximum(imp, np.where((y > 0.70) & (y < 0.83) & (ax > 0.07), 0.12, 0))
for _ in range(6):
    imp = 0.5 * imp + 0.5 * (A @ imp) / np.asarray(A.sum(1)).ravel()
np.savez(f"{work}/{name}-fix.npz", raw=raw.astype(np.float32), after=after.astype(np.float32), hair=hair.astype(np.float32), skin=m.astype(np.float32), chroma=chroma.astype(np.float32), shirt=shirt.astype(np.float32), pants=pants.astype(np.float32), gain=gain.astype(np.float32), soft=soft.astype(np.float32), col=col.astype(np.float32), alpha=alpha.astype(np.float32), region=region.astype(np.int8), imp=imp.astype(np.float32), hand=hand)
