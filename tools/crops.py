"""يقص مناظر لوحة الشخصيات 04 إلى صور مستقلة نظيفة بلا نصوص أو خطوط، في Reference/Crops.

ينظف الملابس من البقع، ويلبس الشاب صندل الشيخ، كما طلبت المواصفات (القسم 7.2).
"""
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SHEET = ROOT / "Reference" / "04-characters-basket.jpeg"
OUT = ROOT / "Reference" / "Crops"
K = 2720 / 2576  # الإحداثيات أدناه مقيسة على عرض مصغر للوحة

FIGURES = {
    "youth-front": (196, 66, 440, 684),
    "youth-side": (585, 66, 745, 684),
    "youth-back": (880, 66, 1126, 684),
    "farmer-front": (1412, 66, 1702, 688),
    "farmer-side": (1812, 66, 1986, 688),
    "farmer-back": (2082, 66, 2374, 688),
    "elder-front": (190, 762, 448, 1382),
    "elder-side": (553, 762, 756, 1382),
    "elder-back": (876, 762, 1130, 1382),
    "basket-top": (1404, 915, 1890, 1312),
    "basket-side": (1950, 1012, 2440, 1304),
}


def load(path):
    return np.asarray(Image.open(path).convert("RGB"))


def cut_mask(rgb, basket=False, greyish=False):
    """قناع الجسم: ما يختلف عن خلفية رمادية ناعمة نقدّرها من الصورة نفسها، ثم GrabCut لضبط الحد."""
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
    h, w = lab.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    yy, xx = yy / h - 0.5, xx / w - 0.5
    terms = np.stack([np.ones_like(xx), xx, yy, xx * yy, xx * xx, yy * yy], -1)
    free = np.zeros((h, w), bool)
    free[:, :9] = free[:, -9:] = free[:9] = True
    bg = np.zeros_like(lab)
    for _ in range(4):  # تقدير متكرر يستبعد ما ليس خلفية
        for c in range(3):
            coef, *_ = np.linalg.lstsq(terms[free], lab[..., c][free], rcond=None)
            bg[..., c] = terms @ coef
        d = np.abs(lab - bg)
        free = (d[..., 0] < 7) & (d[..., 1] < 1.6) & (d[..., 2] < 1.6)
        free &= cv2.erode(free.astype(np.uint8), np.ones((5, 5), np.uint8)) == 1
    soft = cv2.GaussianBlur(lab - bg, (0, 0), 0.8)
    chroma = np.hypot(soft[..., 1], soft[..., 2])
    light = np.abs(soft[..., 0])
    if basket:  # ظل السلة رمادي بلا لون، والخوص ملوّن
        sure, maybe = chroma > 13, chroma > 8
    else:
        sure, maybe = (chroma > 7) | (light > 62), (chroma > 2.6) | (light > 24)
    # الخطوط الإرشادية رفيعة وأفقية: فتح رأسي يحذفها ويبقي الجسم
    tall = np.ones((7, 1), np.uint8)
    sure = cv2.morphologyEx(sure.astype(np.uint8), cv2.MORPH_OPEN, tall) == 1
    maybe = cv2.morphologyEx(maybe.astype(np.uint8), cv2.MORPH_OPEN, tall) == 1
    mask = np.full((h, w), cv2.GC_BGD, np.uint8)
    near = cv2.dilate(sure.astype(np.uint8), np.ones((15, 15), np.uint8)) == 1
    mask[maybe & near] = cv2.GC_PR_FGD
    mask[cv2.erode(sure.astype(np.uint8), np.ones((3, 3), np.uint8)) == 1] = cv2.GC_FGD
    bgd, fgd = np.zeros((1, 65)), np.zeros((1, 65))
    cv2.grabCut(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), mask, None, bgd, fgd, 3, cv2.GC_INIT_WITH_MASK)
    m = ((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD)).astype(np.uint8)
    if greyish:  # القميص الأزرق الباهت يقارب الرمادي، فيُؤخذ كل ما يخالف الخلفية المقدرة فوق مستوى الظل
        fine = np.hypot(soft[..., 1], soft[..., 2])
        low = ((fine > 1.9) | (light > 11)).astype(np.uint8)
        low = cv2.morphologyEx(low, cv2.MORPH_OPEN, tall)
        low = cv2.morphologyEx(low, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        low[int(h * 0.86) :] = 0
        m |= cv2.erode(low, np.ones((3, 3), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, lbl, stats, _ = cv2.connectedComponentsWithStats(m)
    if n > 1:
        m = (lbl == 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))).astype(np.uint8)
    # سد الثقوب الصغيرة داخل الجسم، لا الفراغ بين الذراع والجذع
    n, lbl, stats, _ = cv2.connectedComponentsWithStats(1 - m)
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] < (2500 if basket else 160):
            m[lbl == i] = 1
    return m

def region(lab, m, y0, y1, test):
    h = m.shape[0]
    band = np.zeros_like(m)
    band[int(h * y0) : int(h * y1)] = 1
    return (m == 1) & (band == 1) & test(lab)


def clean_cloth(rgb, sel, keep=0.18):
    """يوحد لون القماش ويحذف البقع الواسعة، ويبقي ثنياته ونسيجه."""
    if sel.sum() < 200:
        return rgb
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
    med = np.median(lab[sel], axis=0)
    soft = cv2.GaussianBlur(sel.astype(np.float32), (0, 0), 1.2)[..., None]
    out = lab.copy()
    out[..., 1:] = med[1:] + (lab[..., 1:] - med[1:]) * keep
    # البقع تغمق القماش: يُرفع ما بدا منها أغمق بالنسبة إلى لونه البني
    warm = np.clip((lab[..., 2] - med[2]) / 14, 0, 1)
    out[..., 0] = lab[..., 0] + warm * 5
    mix = lab * (1 - soft) + out * soft
    return cv2.cvtColor(np.clip(mix, 0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB)


def on_canvas(rgb, m, size=1024, fill=0.93, bg=(236, 236, 236), trim=1):
    ys, xs = np.where(m)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    rgb, m = rgb[y0:y1, x0:x1], m[y0:y1, x0:x1]
    s = size * fill / max(rgb.shape[:2])
    w, h = round(rgb.shape[1] * s), round(rgb.shape[0] * s)
    a = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 0.7)
    # لون الجسم يمتد خارج حده قبل التكبير، فلا تظهر هالة رمادية
    solid = cv2.erode(m, np.ones((1 + 2 * trim, 1 + 2 * trim), np.uint8))
    fillrgb = cv2.inpaint(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), (cv2.dilate(m, np.ones((7, 7), np.uint8)) - solid).astype(np.uint8), 3, cv2.INPAINT_TELEA)
    fillrgb = cv2.cvtColor(fillrgb, cv2.COLOR_BGR2RGB)
    big = cv2.resize(fillrgb, (w, h), interpolation=cv2.INTER_LANCZOS4).astype(np.float32)
    big += (big - cv2.GaussianBlur(big, (0, 0), 1.6)) * 0.35
    a = np.clip((cv2.resize(a, (w, h), interpolation=cv2.INTER_CUBIC) - 0.42) / 0.3, 0, 1)[..., None]
    canvas = np.full((size, size, 4), 0, np.float32)
    canvas[..., :3] = bg
    oy, ox = (size - h) // 2, (size - w) // 2
    canvas[oy : oy + h, ox : ox + w, :3] = big * a + np.array(bg) * (1 - a)
    canvas[oy : oy + h, ox : ox + w, 3:] = a * 255
    return np.clip(canvas, 0, 255).astype(np.uint8)


# نقاط على لوحة 1024: يرفع طرفا الفم قليلاً، وتنبسط عقدة الحاجبين. (الموضع، والإزاحة، والاتساع)
SMILE = {
    "youth-front": [((497, 159), (-1.8, -3.8), 5.5), ((527.5, 159), (1.8, -3.8), 5.5), ((512, 161), (0, 1.0), 6), ((489, 147), (0, -1.6), 9), ((536, 147), (0, -1.6), 9)],
    "farmer-front": [((493, 156), (-1.6, -4.0), 5.5), ((529, 156), (1.6, -4.0), 5.5), ((511, 159), (0, 1.0), 6), ((503, 104), (-0.6, -3.0), 5), ((518.5, 104), (0.6, -3.0), 5), ((489, 141), (0, -1.6), 9), ((534, 141), (0, -1.6), 9)],
    "elder-front": [((494.5, 175), (-1.6, -4.0), 5.5), ((532, 175), (1.6, -4.0), 5.5), ((513, 178), (0, 1.0), 6), ((503, 120), (-0.6, -2.6), 5), ((521, 120), (0.6, -2.6), 5), ((488, 152), (0, -1.6), 9), ((539, 152), (0, -1.6), 9)],
}
CREASE = {"farmer-front": (510.5, 101, 5), "elder-front": (512, 116, 5)}


def smile(img, name):
    if name not in SMILE:
        return img
    h, w = img.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    mx, my = xx.copy(), yy.copy()
    for (px, py), (dx, dy), s in SMILE[name]:
        g = np.exp(-((xx - px) ** 2 + (yy - py) ** 2) / (2 * s * s))
        mx -= dx * g
        my -= dy * g
    out = cv2.remap(img, mx, my, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    if name in CREASE:
        px, py, s = CREASE[name]
        g = np.exp(-(((xx - px) / 0.8) ** 2 + ((yy - py) / 1.5) ** 2) / (2 * s * s))[..., None] * 0.75
        out = np.clip(out * (1 - g) + cv2.GaussianBlur(out, (0, 0), 3.2) * g, 0, 255).astype(np.uint8)
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    sheet = load(SHEET)
    cut = {}
    for name, box in FIGURES.items():
        x0, y0, x1, y1 = [round(v * K) for v in box]
        rgb = sheet[y0:y1, x0:x1].copy()
        cut[name] = [rgb, cut_mask(rgb, 'basket' in name, 'youth' in name)]

    for view in ("front", "side", "back"):
        rgb, m = cut[f"youth-{view}"]
        lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)
        # القميص هو كل ما في منطقة الجذع عدا البشرة والحبل، فتدخل فيه البقع البنية
        h = m.shape[0]
        torso = np.zeros_like(m)
        torso[int(h * 0.175) : int(h * 0.6)] = 1
        a_, b_, l_ = lab[..., 1].astype(int), lab[..., 2].astype(int), lab[..., 0].astype(int)
        skin = ((a_ > 139) & (l_ > 70)).astype(np.uint8)
        skin = cv2.dilate(cv2.morphologyEx(skin, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)), np.ones((3, 3), np.uint8)) == 1
        neck = np.zeros_like(m)
        ys_, xs_ = np.where(m)
        mid = int(np.median(xs_[ys_ < h * 0.2]))
        half = int(m.shape[1] * (0.15 if view != 'side' else 0.3))
        neck[int(h * 0.12) : int(h * (0.27 if view == 'front' else 0.2)), max(0, mid - half) : mid + half] = 1
        skin |= (neck == 1) & (a_ > 130) & (b_ > 131)
        rope = np.zeros_like(m)
        rope[int(h * 0.415) : int(h * 0.47)] = 1  # الحزام الملفوف
        tail = np.zeros_like(m)
        tail[int(h * 0.42) : int(h * 0.56)] = 1  # طرفه المتدلي
        core = cv2.morphologyEx(((b_ > 138) & (l_ < 125)).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
        keep = cv2.dilate(core, np.ones((3, 3), np.uint8)) & (rope | (tail & cv2.morphologyEx(core, cv2.MORPH_OPEN, np.ones((9, 1), np.uint8))))
        shirt = (torso == 1) & (m == 1) & ~skin & (keep == 0)
        rgb = clean_cloth(rgb, shirt, 0.12)
        lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)
        trousers = region(lab, m, 0.585, 0.83, lambda q: q[..., 1] < 137)
        rgb = clean_cloth(rgb, trousers, 0.25)
        # الصندل: قدما الشيخ في المنظر نفسه، بلون بشرة الشاب
        ergb, em = cut[f"elder-{view}"]
        ys, xs = np.where(m)
        eys, exs = np.where(em)
        foot, efoot = ys.max(), eys.max()
        cutline = int(0.075 * (ys.max() - ys.min()))
        src, sm = ergb[efoot - cutline : efoot + 1], em[efoot - cutline : efoot + 1]
        # محاذاة كل قدم على حدة
        rgb, m = rgb.copy(), m.copy()
        zone = m[foot - cutline : foot + 1]
        parts = lambda q: [(int(s[0]), int(s[2])) for i, s in enumerate(cv2.connectedComponentsWithStats(q)[2]) if i and s[4] > 150]
        dst_parts, src_parts = sorted(parts(zone.copy())), sorted(parts(sm.copy()))
        if view != "side" and len(dst_parts) == 2 and len(src_parts) == 2:
            m[foot - cutline : foot + 1] = 0
            for (dx, dw), (sx, sw) in zip(dst_parts, src_parts):
                piece, pm = src[:, sx : sx + sw], sm[:, sx : sx + sw]
                x = max(0, min(rgb.shape[1] - sw, round(dx + dw / 2 - sw / 2)))
                t = pm[..., None]
                rgb[foot - cutline : foot + 1, x : x + sw] = piece * t + rgb[foot - cutline : foot + 1, x : x + sw] * (1 - t)
                m[foot - cutline : foot + 1, x : x + sw] |= pm
        elif view == "side":
            sx, sw = exs.min(), exs.max() - exs.min() + 1
            sxs = np.where(sm.any(0))[0]
            dxs = np.where(zone.any(0))[0]
            sx, sw = sxs.min(), sxs.max() - sxs.min() + 1
            x = max(0, min(rgb.shape[1] - sw, round((dxs.min() + dxs.max()) / 2 - sw / 2)))
            m[foot - cutline : foot + 1] = 0
            t = sm[:, sx : sx + sw][..., None]
            rgb[foot - cutline : foot + 1, x : x + sw] = src[:, sx : sx + sw] * t + rgb[foot - cutline : foot + 1, x : x + sw] * (1 - t)
            m[foot - cutline : foot + 1, x : x + sw] |= sm[:, sx : sx + sw]
        cut[f"youth-{view}"] = [rgb, m]

        rgb, m = cut[f"elder-{view}"]
        lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)
        rgb = clean_cloth(rgb, region(lab, m, 0.585, 0.83, lambda q: q[..., 1] < 137), 0.25)
        cut[f"elder-{view}"] = [rgb, m]

    tiles = []
    for name, (rgb, m) in cut.items():
        img = smile(on_canvas(rgb, m, fill=0.93 if "basket" not in name else 0.86, trim=2 if "youth" in name else 1), name)
        Image.fromarray(img).save(OUT / f"{name}.png")
        flat = Image.fromarray(img[..., :3])
        flat.save(OUT / f"{name}-flat.jpg", quality=96)
        tiles.append(np.asarray(flat.resize((512, 512), Image.LANCZOS)))
    while len(tiles) < 12:
        tiles.append(np.full((512, 512, 3), 236, np.uint8))
    rows = [np.concatenate(tiles[i : i + 6], 1) for i in range(0, 12, 6)]
    contact = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT / "contact.jpg"
    Image.fromarray(np.concatenate(rows, 0)).save(contact, quality=92)
    print("ok", {k: v[1].sum() for k, v in cut.items()})


main()
