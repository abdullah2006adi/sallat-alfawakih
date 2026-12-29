"""تكملة ما خارج إطار الصورة، وسد مواضع الثمار المحذوفة، بقطع من الصورة نفسها.

الطريقة: لكل رقعة ناقصة تُطلب أقرب قطعة في الصورة إلى ما حولها، ثم يُقص الحد بينهما على أقل المسارات
فرقاً، فلا يظهر خط ولا تناظر كالذي يظهر عند قلب الصورة. وتُحفظ إحداثيات المصدر لكل بكسل، فتُمد بها
الخرائط المساعدة بالطريقة نفسها.
"""
import cv2
import numpy as np


def _cut(err):
    """أقل المسارات فرقاً من أعلى المصفوفة إلى أسفلها. يعيد عمود القص في كل صف."""
    e = err.astype(np.float64).copy()
    h, w = e.shape
    for y in range(1, h):
        up = e[y - 1]
        best = up.copy()
        best[1:] = np.minimum(best[1:], up[:-1])
        best[:-1] = np.minimum(best[:-1], up[1:])
        e[y] += best
    path = np.empty(h, np.int32)
    path[-1] = int(np.argmin(e[-1]))
    for y in range(h - 2, -1, -1):
        x = path[y + 1]
        a, b = max(0, x - 1), min(w, x + 2)
        path[y] = a + int(np.argmin(e[y, a:b]))
    return path


class Canvas:
    """لوحة أكبر من الصورة: im البكسلات، وknown المعلوم منها، وsx/sy إحداثيات مصدرها داخل الصورة."""

    def __init__(self, im, t, b, l, r, seed=5):
        h, w = im.shape[:2]
        self.src = im
        self.t, self.l = t, l
        self.im = np.zeros((h + t + b, w + l + r, 3), np.uint8)
        self.known = np.zeros(self.im.shape[:2], np.uint8)
        self.im[t : t + h, l : l + w] = im
        self.known[t : t + h, l : l + w] = 255
        yy, xx = np.mgrid[0 : self.im.shape[0], 0 : self.im.shape[1]].astype(np.float32)
        self.sx, self.sy = xx - l, yy - t
        self.rng = np.random.default_rng(seed)
        self.used = []

    def patch(self, x0, y0, w, h, rows=None, cols=None, ok=None, slack=1.06, feather=2.0, tight=False):
        """يملأ الناقص من الرقعة. rows وcols حدود البحث في الصورة، وok قناع المسموح نسخه منها.

        tight: يُملأ الناقص وحده ولا يُمس ما حوله، لسد ثقب صغير وسط صورة سليمة.
        """
        H, W = self.im.shape[:2]
        x1, y1 = min(W, x0 + w), min(H, y0 + h)
        x0, y0 = max(0, x0), max(0, y0)
        w, h = x1 - x0, y1 - y0
        know = self.known[y0:y1, x0:x1]
        if know.min() == 255 or w < 8 or h < 8:
            return
        tpl = self.im[y0:y1, x0:x1]
        sh, sw = self.src.shape[:2]
        ra, rb = rows or (0, sh)
        ca, cb = cols or (0, sw)
        ra, rb, ca, cb = max(0, int(ra)), min(sh, int(rb)), max(0, int(ca)), min(sw, int(cb))
        area = self.src[ra:rb, ca:cb]
        if area.shape[0] < h or area.shape[1] < w:
            raise ValueError(f"مجال البحث أصغر من الرقعة: {area.shape} < {(h, w)}")
        m = (know > 0).astype(np.float32)
        score = cv2.matchTemplate(area.astype(np.float32), tpl.astype(np.float32), cv2.TM_SQDIFF, mask=np.dstack([m] * 3))
        score = np.nan_to_num(score, nan=1e18, posinf=1e18)
        big = score.max() + 1
        if ok is not None:  # لا يُنسخ ما خارج القناع إلى الموضع الناقص
            bad = cv2.filter2D((ok[ra:rb, ca:cb] == 0).astype(np.float32), -1, (know == 0).astype(np.float32), anchor=(0, 0), borderType=cv2.BORDER_CONSTANT)[: score.shape[0], : score.shape[1]]
            score = score + big * (bad > (know == 0).sum() * 0.004)
        # لا تُنسخ قطعة من موضعها نفسه، ولا تتكرر قطعة واحدة في رقع متجاورة
        for ux, uy in self.used[-10:] + [(x0 - self.l, y0 - self.t)]:
            a, b = max(0, uy - ra - 26), max(0, uy - ra + 27)
            c, d = max(0, ux - ca - 26), max(0, ux - ca + 27)
            score[a:b, c:d] += big
        lo = score.min()
        near = np.argwhere(score <= lo * slack + 1)
        py, px = near[self.rng.integers(len(near))]
        ux, uy = ca + int(px), ra + int(py)
        self.used.append((ux, uy))
        new = self.src[uy : uy + h, ux : ux + w]
        # 1 حيث تؤخذ القطعة الجديدة. حدها داخل منطقة التداخل على أقل المسارات فرقاً
        take = np.ones((h, w), np.float32)
        err = ((new.astype(np.float32) - tpl.astype(np.float32)) ** 2).sum(-1)
        err = np.where(know > 0, err, 0)
        rowk, colk = know.min(1) > 0, know.min(0) > 0  # صفوف وأعمدة معلومة كلها

        def edge(flags):
            n = 0
            while n < len(flags) and flags[n]:
                n += 1
            return n

        top, bot, left, right = edge(rowk), edge(rowk[::-1]), edge(colk), edge(colk[::-1])
        if left > 3:
            c = _cut(err[:, :left])
            take *= (np.arange(w)[None] > c[:, None]).astype(np.float32)
        if right > 3:
            c = _cut(err[:, w - right :][:, ::-1])
            take *= (np.arange(w)[::-1][None] > c[:, None]).astype(np.float32)
        if top > 3:
            c = _cut(err[:top].T)
            take *= (np.arange(h)[:, None] > c[None]).astype(np.float32)
        if bot > 3:
            c = _cut(err[h - bot :][::-1].T)
            take *= (np.arange(h)[::-1][:, None] > c[None]).astype(np.float32)
        take = np.maximum(take * (not tight), (know == 0).astype(np.float32))
        soft = cv2.GaussianBlur(take, (0, 0), feather)
        soft = np.where(know > 0, soft, 1.0)
        out = tpl * (1 - soft[..., None]) + new * soft[..., None]
        self.im[y0:y1, x0:x1] = np.clip(out + 0.5, 0, 255).astype(np.uint8)
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        hard = soft > 0.5
        self.sx[y0:y1, x0:x1] = np.where(hard, ux + xx, self.sx[y0:y1, x0:x1])
        self.sy[y0:y1, x0:x1] = np.where(hard, uy + yy, self.sy[y0:y1, x0:x1])
        self.known[y0:y1, x0:x1] = 255

    def hole(self, cx, cy, r):
        """يعلّم قرصاً (بإحداثيات الصورة) على أنه ناقص."""
        cv2.circle(self.known, (int(cx + self.l), int(cy + self.t)), int(r), 0, -1)

    def sample(self, a):
        """يمد خريطة مساعدة بمصادر البكسلات نفسها."""
        return cv2.remap(a.astype(np.float32), self.sx, self.sy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
