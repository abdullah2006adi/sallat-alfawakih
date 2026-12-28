"""يستخرج اليد اليسرى مع الساعد من 02-scene-clean صورةً نظيفة على خلفية محايدة، للتوليد ثلاثي الأبعاد."""
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
K = 2720 / 2576
X0, Y0 = round(640 * K), round(1080 * K)
# محيط اليد مرسوم يدوياً على تكبير ثلاثة أضعاف
OUTLINE = [(905, 108), (921, 140), (918, 185), (905, 220), (885, 248), (850, 272), (820, 285), (790, 320), (772, 360), (768, 410), (775, 450), (788, 510), (800, 560), (806, 620), (806, 680), (800, 740), (793, 800), (791, 850), (802, 862), (830, 900), (860, 940), (878, 975), (882, 1000), (868, 1040), (838, 1080), (800, 1108), (760, 1138), (720, 1163), (715, 1173), (10, 1173), (55, 1118), (110, 1062), (170, 1006), (230, 942), (290, 882), (350, 838), (400, 798), (440, 745), (465, 690), (480, 640), (495, 580), (515, 510), (535, 450), (555, 400), (580, 370), (610, 330), (640, 285), (665, 245), (690, 205), (715, 180), (760, 165), (810, 150), (825, 120), (850, 102), (880, 97)]


def main():
    im = np.asarray(Image.open(ROOT / "Reference" / "02-scene-clean.jpeg").convert("RGB"))
    im = im[Y0:, X0 : X0 + 340]
    s = 6
    big = cv2.resize(im, None, fx=s, fy=s, interpolation=cv2.INTER_LANCZOS4)
    h, w = big.shape[:2]
    poly = np.array([(x * s / 3, y * s / 3) for x, y in OUTLINE], np.int32)
    m = np.zeros((h, w), np.uint8)
    cv2.fillPoly(m, [poly], 1)
    inner = cv2.erode(m, np.ones((25, 25), np.uint8))
    outer = cv2.dilate(m, np.ones((21, 21), np.uint8))
    gc = np.full((h, w), cv2.GC_BGD, np.uint8)
    gc[outer == 1] = cv2.GC_PR_BGD
    gc[m == 1] = cv2.GC_PR_FGD
    gc[inner == 1] = cv2.GC_FGD
    small = cv2.resize(big, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
    gcs = cv2.resize(gc, (small.shape[1], small.shape[0]), interpolation=cv2.INTER_NEAREST)
    cv2.grabCut(cv2.cvtColor(small, cv2.COLOR_RGB2BGR), gcs, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)
    g = ((gcs == cv2.GC_FGD) | (gcs == cv2.GC_PR_FGD)).astype(np.uint8)
    g = cv2.morphologyEx(g, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    g = cv2.morphologyEx(g, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)))
    n, lbl, st, _ = cv2.connectedComponentsWithStats(g)
    g = (lbl == 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))).astype(np.uint8)
    a = cv2.GaussianBlur(cv2.resize(g, (w, h), interpolation=cv2.INTER_LINEAR).astype(np.float32), (0, 0), 3)
    a = np.clip((a - 0.45) / 0.35, 0, 1)
    # تنعيم أثر الضغط، وحدّة خفيفة
    img = cv2.bilateralFilter(big, 9, 14, 9).astype(np.float32)
    img += (img - cv2.GaussianBlur(img, (0, 0), 5)) * 0.35
    # إزالة الظل الدافئ القوي قليلاً حتى لا يُخبز في الخامة
    lab = cv2.cvtColor(np.clip(img, 0, 255).astype(np.uint8), cv2.COLOR_RGB2LAB).astype(np.float32)
    low = cv2.GaussianBlur(lab[..., 0] * a, (0, 0), 70) / np.maximum(cv2.GaussianBlur(a, (0, 0), 70), 1e-3)
    lab[..., 0] += (np.average(lab[..., 0], weights=a) - low) * 0.45
    img = cv2.cvtColor(np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB).astype(np.float32)
    # يمتد لون الجلد خارج الحد حتى لا تظهر هالة خضراء
    solid = (a > 0.97).astype(np.uint8)
    ring = (cv2.dilate(solid, np.ones((31, 31), np.uint8)) - solid).astype(np.uint8)
    q = cv2.inpaint(cv2.cvtColor(np.clip(img, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR)[::3, ::3], ring[::3, ::3], 4, cv2.INPAINT_TELEA)
    q = cv2.cvtColor(cv2.resize(q, (w, h), interpolation=cv2.INTER_CUBIC), cv2.COLOR_BGR2RGB).astype(np.float32)
    img = np.where(solid[..., None] == 1, img, q)
    size = max(h, w) + 200
    out = np.zeros((size, size, 4), np.float32)
    out[..., :3] = 236
    oy, ox = (size - h) // 2, (size - w) // 2
    out[oy : oy + h, ox : ox + w, :3] = img * a[..., None] + 236 * (1 - a[..., None])
    out[oy : oy + h, ox : ox + w, 3] = a * 255
    pic = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).resize((1536, 1536), Image.LANCZOS)
    pic.save(ROOT / "Reference" / "Crops" / "hand-left.png")
    print(pic.size, float(a.mean()))


main()
