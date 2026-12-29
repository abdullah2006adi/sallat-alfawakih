"""يحوّل صورة الخلفية إلى أصلين للمتصفح:

  backdrop.webp : الصورة بأطراف ممدودة، حتى لا تنكشف حوافها عند التفات الكاميرا.
  maps.webp      : خريطة مساعدة. الأحمر مقدار تموج الورق والعشب، والأخضر قناع العشب
                  الذي يغطي أسفل الأقدام، والأزرق مقلوب العمق.

التشغيل: python tools/backdrop.py <الصورة> <مجلد الإخراج> [--preview مجلد]
"""
import json
import os
import sys

import cv2
import numpy as np

from quilt import Canvas, _cut

SRC, OUT = sys.argv[1], sys.argv[2]
PREVIEW = sys.argv[sys.argv.index("--preview") + 1] if "--preview" in sys.argv else None

# نسب المد من عرض الصورة الأصلية وارتفاعها
EXT_L = EXT_R = 0.12
EXT_T, EXT_B = 0.065, 0.045
OUT_W = 3072
AUX_W = 1536
NEAR, FAR = 1.4, 60.0  # مدى العمق بالمتر

# الكاميرا المرجعية، مطابقة لـ CAMERA في src/config.ts
CAM_H, PITCH, FOV = 1.12, np.deg2rad(-5.86), np.deg2rad(50)


def imread(p):
    return cv2.imdecode(np.fromfile(p, np.uint8), 1)


def imwrite(p, im, args=None):
    ok, buf = cv2.imencode(os.path.splitext(p)[1], im, args or [])
    assert ok
    buf.tofile(p)
    return len(buf)


im = imread(SRC)
H, W = im.shape[:2]
f = im.astype(np.float32) / 255
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
nx, ny = xx / W, yy / H
b, g, r = f[..., 0], f[..., 1], f[..., 2]
v = f.max(-1)
sat = (v - f.min(-1)) / np.maximum(v, 1e-3)
exg = 2 * g - r - b


def ramp(x, a, b_):
    return np.clip((x - a) / (b_ - a), 0, 1)


def poly(points, soft=0.0):
    m = np.zeros((H, W), np.uint8)
    p = np.array([[x * W, y * H] for x, y in points], np.int32)
    cv2.fillPoly(m, [p], 255)
    m = m.astype(np.float32) / 255
    if soft:
        k = int(soft * W) | 1
        m = cv2.GaussianBlur(m, (k * 2 + 1, k * 2 + 1), k / 2)
    return m


def P(*pts):  # إحداثيات القياس على صورة بعرض 1360
    return [(x / 1360, y / 765) for x, y in pts]


# ---------- الأقنعة ----------
horizon = 0.408
sky = ramp(v, 0.55, 0.66) * ramp(-exg, -0.13, -0.07) * ramp(-ny, -0.372, -0.352)
canopy_zone = poly(P((100, -5), (100, 100), (150, 205), (178, 222), (222, 206), (252, 205), (292, 250), (320, 252), (345, 212), (372, 250), (398, 232),
                     (432, 212), (470, 206), (500, 260), (512, 262), (560, 258), (585, 214), (640, 170), (720, 170), (775, 205), (800, 250), (862, 250), (884, 205),
                     (905, 240), (935, 256), (985, 240), (1003, 268), (1016, 250), (1050, 222), (1110, 215), (1152, 222), (1194, 196), (1254, 100), (1254, -5)))
trunk = poly(P((520, 130), (560, 160), (600, 212), (611, 262), (606, 292), (588, 322), (548, 350), (498, 364), (530, 372), (560, 378), (636, 372), (690, 382),
               (760, 366), (862, 366), (812, 340), (768, 322), (752, 290), (750, 240), (764, 196), (800, 172), (880, 172), (920, 190), (900, 150), (780, 130)), 0.002)
canopy = canopy_zone * (1 - sky)
brown = ramp(r - g, 0.0, 0.05) * ramp(-sat, -0.62, -0.5) * ramp(-v, -0.62, -0.5)
leaf = canopy * (1 - 0.92 * np.clip(trunk * ramp(-exg, -0.06, 0.0) + brown * 0.75, 0, 1))
far_trees = ramp(ny, 0.19, 0.22) * (1 - ramp(ny, 0.40, 0.45)) * (1 - sky) * (1 - canopy_zone)
ground = ramp(ny, 0.43, 0.47)
dirt = ramp(r - g, 0.02, 0.07) * ground
grass = ground * (1 - 0.85 * dirt) * (1 - poly(P((490, 345), (870, 345), (880, 392), (490, 392)), 0.01))

# ورق وسماء بلا ثمار: ما يصلح لسد مواضع الثمار المحذوفة
fruit_px = canopy_zone * ramp(sat, 0.5, 0.62) * ramp(r - g, 0.03, 0.09) * ramp(v, 0.3, 0.4)
fruit_px = np.maximum(fruit_px, canopy_zone * ramp(sat, 0.62, 0.72) * ramp(g - 1.02 * r, -0.12, -0.05) * ramp(-(g - r), -0.03, 0.0) * ramp(v, 0.6, 0.7))
fruitless = (cv2.dilate(cv2.morphologyEx(fruit_px.astype(np.float32), cv2.MORPH_OPEN, np.ones((5, 5))), np.ones((9, 9))) < 0.4).astype(np.uint8)

# ---------- العمق ----------
vv = (0.5 - ny) * 2 * np.tan(FOV / 2)
dy = np.cos(PITCH) * vv + np.sin(PITCH)
dz = np.sin(PITCH) * vv - np.cos(PITCH)
t = np.where(dy < -1e-3, -CAM_H / np.minimum(dy, -1e-3), 1e6)
plane = np.clip(-dz * t, NEAR, FAR)  # عمق الأرض المستوية على محور النظر الأفقي
depth = np.where(ny > horizon, plane, FAR)
depth = np.where((far_trees > 0.5) & (ny <= 0.45), np.minimum(depth, 26), depth)
trunk_d = 12.0
depth = depth * (1 - trunk) + np.minimum(depth, trunk_d) * trunk
canopy_d = 7.2 + 4.0 * np.exp(-(((nx - 0.5) / 0.16) ** 2)) + 1.2 * ramp(-ny, -0.12, 0.0)
depth = np.where(canopy_zone * (1 - sky) * (1 - trunk) > 0.5, canopy_d, depth)
inv = ((1 / depth - 1 / FAR) / (1 / NEAR - 1 / FAR)).astype(np.float32)
# حافة الجذع والأغصان تحتفظ بعمقها كاملاً، ويقع الانتقال إلى البعيد خارجها في السماء الملساء.
# ولولا ذلك لتعرجت الحافة وتفلطحت الثمار المرسومة كلما التفتت الكاميرا.
cell = W * (1 + EXT_L + EXT_R) / 128  # خلية من شبكة العرض: GRID_X في src/render/backdrop.ts
solid = np.where(np.maximum(trunk, canopy_zone * (1 - sky)) > 0.5, inv, 0)
k = 2 * round(2 * cell) + 1
spread = cv2.dilate(solid, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
inv = np.where(depth > 15, np.maximum(inv, spread), inv)
inv = cv2.GaussianBlur(inv, (0, 0), cell * 0.45)

# ---------- مقدار التموج ----------
# الأطراف السفلى والخارجية من الأغصان أكثر حركة من وسط الشجرة
edge = np.clip(np.hypot((nx - 0.5) / 0.42, (ny + 0.05) / 0.36), 0, 1.15)
sway = leaf * (0.35 + 0.65 * edge ** 1.5) * 0.75
sway += far_trees * 0.16
sway += grass * (0.1 + 0.9 * ramp(ny, 0.5, 1.0) ** 0.8) * 0.8
# الجذع والأرض العارية ثابتان
sway *= 1 - 0.97 * trunk * (1 - ramp(exg, 0.05, 0.12))
# تنعيم واسع: الثمرة المرسومة والورق حولها يتحركان معاً، فلا تتموج أشكالها
sway = cv2.GaussianBlur(np.clip(sway, 0, 1).astype(np.float32), (0, 0), W * 0.0055)

# ---------- ما يمر أمام الرجال ----------
rng = np.random.default_rng(7)
front = np.zeros((H, W), np.float32)
# سنابل عشب صغيرة تغطي أسفل الأقدام
feet = [(0.2905 + 0.0355, 0.571, 0.052), (0.5055, 0.5835, 0.055), (0.66, 0.5755, 0.052)]
for fx, fy, fw in feet:
    n = cv2.GaussianBlur(rng.standard_normal((1, W)).astype(np.float32), (0, 0), 2.2)
    n = (n - n.min()) / (n.max() - n.min())
    top = fy - 0.0125 * n ** 1.6
    band = ramp(ny - top, 0.0, 0.0022) * ramp(-(ny - fy), -0.03, -0.012) * np.exp(-(((nx - fx) / fw) ** 4))
    front = np.maximum(front, band * grass)

# ---------- مد الأطراف ----------
el, er = int(W * EXT_L), int(W * EXT_R)
et, eb = int(H * EXT_T), int(H * EXT_B)


canvas = Canvas(im, et, eb, el, er)
FH, FW = canvas.known.shape
OV = 46  # تداخل القطع بالبكسل
inside = canvas.known > 0

# السماء تُقلب عند الحافة، فهي ملساء ولا يظهر فيها تناظر
mirror = cv2.copyMakeBorder(im, et, eb, el, er, cv2.BORDER_REFLECT_101)
sky_m = cv2.copyMakeBorder(cv2.erode(sky, np.ones((9, 9))), et, eb, el, er, cv2.BORDER_REFLECT_101)
row = np.arange(FH)[:, None]
use = ~inside & (sky_m > 0.75) & (row < et + H * 0.3)
# طرفا التاج عند أعلى الصورة يُقلبان مؤقتاً، وتحل مكانهما قطع مختارة بعد المد
col = (np.arange(FW)[None] - el) / W
use |= ~inside & (row < et) & ((col < 0.165) | (col > 0.862))
canvas.im[use] = mirror[use]
canvas.known[use] = 255
xs = np.arange(FW)[None].repeat(FH, 0).astype(np.float32) - el
ys = np.arange(FH)[:, None].repeat(FW, 1).astype(np.float32) - et
xs, ys = np.abs(xs), np.abs(ys)
canvas.sx[use] = np.where(xs > W - 1, 2 * (W - 1) - xs, xs)[use]
canvas.sy[use] = ys[use]

# الأعلى: ورق وثمار فقط، فلا تُنسخ قطعة من الجذع أو الأغصان الغليظة
leafy_ok = ((canopy_zone > 0.5) & (cv2.dilate(brown * canopy, np.ones((5, 5))) < 0.75) | (sky > 0.5)).astype(np.uint8)
leafy_ok = cv2.morphologyEx(leafy_ok, cv2.MORPH_CLOSE, np.ones((7, 7)))
step = 150
for x in range(el - 20, el + W + 20, step):
    first = x == el - 20
    canvas.patch(x - (0 if first else OV), 0, step + (0 if first else OV), et + OV, rows=(0, H * 0.24), cols=(W * 0.1, W * 0.9), ok=leafy_ok)
# الأسفل: عشب من أسفل الصورة
for x in range(el, el + W, 190):
    canvas.patch(x - (OV if x > el else 0), et + H - OV, 190 + OV, eb + OV, rows=(H * 0.8, H), cols=(x - el - 900, x - el + 900))
# الجانبان: من الصفوف نفسها، فيستمر الأفق والعشب على ارتفاعهما
cw = el // 2 + 1
for left in (True, False):
    for col in range(2):
        for y in range(0, FH, 150):
            y0 = y - (OV if y else 0)
            h = 150 + (OV if y else 0)
            top_ = y0 - et
            rows = (max(0, top_ - 7), min(H, top_ + h + 7))
            if rows[1] - rows[0] < h:
                rows = (0, h + 14) if top_ < 0 else (H - h - 14, H)
            x0 = max(0, el - (col + 1) * cw) if left else el + W + col * cw - OV
            canvas.patch(x0, y0, cw + OV, h, rows=rows, cols=(30, W * 0.42) if left else (W * 0.58, W - 30))
# ثمار مرسومة في مواضع القطف الحية: يحل مكانها ورق، حتى لا يبقى رسم ما قُطف
for cx, cy, rad_ in ((828, 381, 23), (764, 463, 23)):
    sx_, sy_ = cx * W / 2720, cy * H / 1530
    canvas.hole(sx_, sy_, rad_)
    canvas.patch(int(sx_ + el) - 40, int(sy_ + et) - 40, 80, 80, rows=(H * 0.12, H * 0.36), cols=(W * 0.16, W * 0.46), ok=fruitless, slack=1.0, tight=True)


class Flank:
    """ما خارج إطار الصورة يميناً ويساراً من الأفق إلى أسفلها: سماء صافية، وتتمة الشجرة البعيدة المقصوصة
    عند الحافة، ثم قطع كبيرة من البستان والعشب. والقطع الصغيرة هنا كانت تقص الأشجار وتترك غصيناً طافياً في
    السماء وتكرر الزهور كل بضعة أشبار.

    الجانب الأيمن يُعالج مقلوباً، فتُحسب الأعمدة كلها من حافة الصورة إلى داخلها.
    """

    def __init__(self, right):
        turn = (lambda a: a[:, ::-1]) if right else (lambda a: a)
        self.im, self.sx, self.sy = turn(canvas.im), turn(canvas.sx), turn(canvas.sy)
        self.src, self.sky = turn(im), turn(sky).astype(np.float32)
        self.real = (lambda x: W - 1 - x) if right else (lambda x: x)
        # ما غيّرته القطع الصغيرة داخل إطار الصورة يعود إلى أصله
        at = np.s_[et : et + H, el : el + OV + 8]
        self.im[at] = self.src[:, : OV + 8]
        yy, xx = np.mgrid[0:H, 0 : OV + 8].astype(np.float32)
        self.sx[at], self.sy[at] = self.real(xx), yy

    def horizon(self, tree, last):
        """السماء والشجرة البعيدة حتى الصف last. وtree عرض الظاهر من الشجرة داخل الصورة."""
        n = el
        yy, xx = np.mgrid[0:last, 0:n].astype(np.float32)
        away = n - xx  # البعد عن حافة الصورة
        # السماء مقلوبة حيث هي صافية، وممزوجة مما حولها حيث كان ورق
        clear = cv2.remap(cv2.erode(self.sky, np.ones((5, 5))), away, yy, cv2.INTER_LINEAR)
        w = ((clear > 0.97) & (yy < 430)).astype(np.float32)
        M = cv2.remap(self.src, away, yy, cv2.INTER_LINEAR).astype(np.float32)
        fill, have = np.zeros_like(M), np.zeros_like(w)
        for sig in (18, 50, 140):
            k = cv2.GaussianBlur(w, (0, 0), sig)
            near = cv2.GaussianBlur(M * w[..., None], (0, 0), sig) / np.maximum(k, 1e-4)[..., None]
            a = np.clip(k / 0.25, 0, 1) * (1 - have)
            fill, have = fill + near * a[..., None], have + a
        fill /= np.maximum(have, 1e-3)[..., None]
        keep = cv2.GaussianBlur(cv2.erode(w, np.ones((9, 9))), (0, 0), 4)[..., None]
        base = M * keep + fill * (1 - keep)
        # تتمة الشجرة: نصفها الظاهر أضيق ومموَّجاً، فلا يتناظر النصفان
        wave = [cv2.GaussianBlur(np.random.default_rng(k).standard_normal((last, n)).astype(np.float32), (0, 0), 30) for k in (21, 22)]
        wave = [b_ / b_.std() * 5 * np.clip(away / 40, 0, 1) for b_ in wave]
        tx, ty = 1.32 * away + wave[0], yy + 0.1 * away + wave[1]
        T = cv2.remap(self.src, tx, ty, cv2.INTER_CUBIC).astype(np.float32)
        a = np.clip((tree - tx) / 26, 0, 1) * np.clip((ty - 245) / 40, 0, 1)
        out = base * (1 - a[..., None]) + T * a[..., None]
        down = np.clip((yy - 60) / 60, 0, 1)  # أعلى السماء يبقى كما هو
        at = np.s_[et : et + last, :n]
        self.im[at] = np.clip(self.im[at] * (1 - down[..., None]) + out * down[..., None] + 0.5, 0, 255).astype(np.uint8)
        # مواضع السماء الممزوجة تأخذ عمقها وثباتها من سماء صافية
        self.sx[at] = np.where(down < 0.5, self.sx[at], self.real(np.where(a > 0.5, tx, np.where(w > 0.5, away, 60))))
        self.sy[at] = np.where(down < 0.5, self.sy[at], np.where(a > 0.5, ty, np.where(w > 0.5, yy, 150)))

    def piece(self, s, top, bot, zt, zb, ov, trees=False):
        """قطعة من الصفوف نفسها، أول أعمدتها s، تُقص حدودها الثلاثة على أقل المسارات فرقاً.
        zt وzb وov عرض التداخل من الأعلى والأسفل ومن جهة الصورة."""
        n, h_ = el, bot - top
        at = np.s_[et + top : et + bot, 0 : n + ov]
        new, old = self.src[top:bot, s : s + n + ov].astype(np.float32), self.im[at].astype(np.float32)
        # يُسوَّى ضوؤها بما يجاورها: الأشجار بفرق يتلاشى كلما ابتعدت، فالضباب يزيد وينقص، والعشب بنسبة تحفظ تباينه
        level = lambda a: cv2.GaussianBlur(a[:, n:].mean(1, keepdims=True), (1, 0), 0, sigmaY=30, borderType=cv2.BORDER_REPLICATE)
        if trees:
            new += (level(old) - level(new)) * np.clip((np.arange(n + ov)[None, :, None] - n * 0.2) / (n * 0.8), 0, 1)
        else:
            new *= np.clip(level(old) / np.maximum(level(new), 1), 0.55, 1.5)
        err = ((new - old) ** 2).sum(-1)
        take = np.ones((h_, n + ov), np.float32)
        take[:zt] *= np.arange(zt)[:, None] > _cut(err[:zt].T)[None]
        take[h_ - zb :] *= np.arange(zb)[:, None] < _cut(err[h_ - zb :].T)[None]
        take[:, n:] *= np.arange(ov)[None] < _cut(err[:, n:])[:, None]
        soft = cv2.GaussianBlur(take, (0, 0), 1.6)
        self.im[at] = np.clip(old * (1 - soft[..., None]) + new * soft[..., None] + 0.5, 0, 255).astype(np.uint8)
        yy, xx = np.mgrid[top:bot, s : s + n + ov].astype(np.float32)
        self.sx[at] = np.where(soft > 0.5, self.real(xx), self.sx[at])
        self.sy[at] = np.where(soft > 0.5, yy, self.sy[at])


left_, right_ = Flank(False), Flank(True)
left_.horizon(236, 530)
left_.piece(146, 420, 900, 110, 70, 110, trees=True)
left_.piece(300, 830, H - 2, 70, 60, 110)
right_.horizon(200, 535)
right_.piece(185, 425, 760, 110, 70, 110, trees=True)
right_.piece(60, 690, H - 2, 70, 60, 110)

# طرفا التاج: قطعة من حافة التاج نفسها، يُقص حدها بين الأوراق وتُسوَّى سماؤها بما حولها.
# والقلب هنا يصنع ورقاً متناظراً كالمرآة، يراه اللاعب في الشاشات العالية كلما مال إلى الطرف.
JOIN, SIDE = 64, 90
for x0, w_, ux, uy in ((int(W * 0.03), int(W * 0.18), 41, 34), (int(W * 0.81), int(W * 0.17), 2258, 30)):
    h_ = et + JOIN
    at = np.s_[0:h_, el + x0 : el + x0 + w_]
    piece = im[uy : uy + h_, ux : ux + w_].astype(np.float32)
    old = canvas.im[at].astype(np.float32)
    clear = sky[uy : uy + h_, ux : ux + w_]
    both = ((clear > 0.95) & (sky_m[at] > 0.95)).astype(np.float32)[..., None]
    shift = cv2.GaussianBlur((old - piece) * both, (0, 0), 45) / np.maximum(cv2.GaussianBlur(np.dstack([both] * 3), (0, 0), 45), 1e-3)
    piece += shift * cv2.GaussianBlur(clear, (0, 0), 1.2)[..., None]
    err = ((piece - old) ** 2).sum(-1)
    take = np.ones((h_, w_), np.float32)
    take[et:] *= np.arange(JOIN)[:, None] < _cut(err[et:].T)[None]
    if x0 < W / 2:  # الحد الداخلي عن يمين القطعة اليسرى، وعن يسار اليمنى
        take[:, w_ - SIDE :] *= np.arange(SIDE)[None] < _cut(err[:, w_ - SIDE :])[:, None]
    else:
        take[:, :SIDE] *= np.arange(SIDE)[None] > _cut(err[:, :SIDE])[:, None]
    soft = cv2.GaussianBlur(take, (0, 0), 1.5)
    soft *= 1 - cv2.erode(both[..., 0], np.ones((15, 15)))  # السماء الصافية من الجهتين تبقى كما هي
    canvas.im[at] = np.clip(old * (1 - soft[..., None]) + piece * soft[..., None] + 0.5, 0, 255).astype(np.uint8)
    yy_, xx_ = np.mgrid[0:h_, 0:w_].astype(np.float32)
    canvas.sx[at] = np.where(soft > 0.5, ux + xx_, canvas.sx[at])
    canvas.sy[at] = np.where(soft > 0.5, uy + yy_, canvas.sy[at])
assert canvas.known.min() == 255
extend = canvas.sample
full = canvas.im
out_h = round(OUT_W * FH / FW)
final = cv2.resize(full, (OUT_W, out_h), interpolation=cv2.INTER_AREA)
blur = cv2.GaussianBlur(final, (0, 0), 1.1)
final = cv2.addWeighted(final, 1.22, blur, -0.22, 0)
aux = np.dstack([extend(inv), extend(front), extend(sway)])  # ترتيب OpenCV: أزرق، أخضر، أحمر
aux_h = round(AUX_W * FH / FW)
aux = cv2.resize(aux, (AUX_W, aux_h), interpolation=cv2.INTER_AREA)
aux8 = np.clip(aux * 255 + 0.5, 0, 255).astype(np.uint8)

os.makedirs(OUT, exist_ok=True)
n1 = imwrite(os.path.join(OUT, "backdrop.webp"), final, [cv2.IMWRITE_WEBP_QUALITY, 82])
n2 = imwrite(os.path.join(OUT, "maps.webp"), aux8, [cv2.IMWRITE_WEBP_QUALITY, 101])
# مستطيل الصورة الأصلية داخل الخامة الممدودة
meta = {"l": el / FW, "r": (el + W) / FW, "t": et / FH, "b": (et + H) / FH, "near": NEAR, "far": FAR}
with open(os.path.join(OUT, "backdrop.json"), "w", encoding="utf-8") as fh:
    json.dump({k: round(x, 6) for k, x in meta.items()}, fh)
print("backdrop", final.shape[1], "x", final.shape[0], n1 // 1024, "KB; aux", aux8.shape[1], "x", aux8.shape[0], n2 // 1024, "KB", meta)

if PREVIEW:
    sheet = np.vstack([np.hstack([cv2.resize(x, (900, round(900 * FH / FW))) for x in row]) for row in (
        (final, cv2.cvtColor(aux8[..., 2], cv2.COLOR_GRAY2BGR)),
        (cv2.cvtColor(aux8[..., 1], cv2.COLOR_GRAY2BGR), cv2.applyColorMap(aux8[..., 0], cv2.COLORMAP_TURBO)))])
    imwrite(os.path.join(PREVIEW, "aux_preview.jpg"), sheet)
