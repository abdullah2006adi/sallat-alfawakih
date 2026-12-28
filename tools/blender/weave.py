"""مولّد الخوص: نسج متعرج (كل خيط فوق خيطين وتحت خيطين) وحافة حبلية مجدولة.

كله حساب على مستوى البكسل: ارتفاع الخيوط، ثم لونها وأليافها، ثم التظليل بينها، ثم خريطة الاتجاهات.
لا يحتاج Blender. يستعمله basket_wicker.py.
"""
import numpy as np
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates

RNG = np.random.default_rng(20261229)


def srgb2lin(c):
    c = np.asarray(c, float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin2srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def _streaks(across, along, s_across, s_along, seed):
    r = np.random.default_rng(seed)
    n = r.standard_normal((across, along))
    n = gaussian_filter1d(n, s_across, axis=0, mode="wrap")
    n = gaussian_filter1d(n, s_along, axis=1, mode="wrap")
    return n / n.std()


# ألياف القش: دقيقة عرضاً وطويلة امتداداً، بثلاث درجات
FIB = [_streaks(1024, 512, 0.8, 26, 1), _streaks(1024, 512, 2.6, 40, 2), _streaks(1024, 512, 9.0, 60, 3)]
BLOT = [_streaks(512, 512, 7, 7, 4), _streaks(512, 512, 26, 26, 5)]


def _sample(tex, a, b):
    return map_coordinates(tex, [np.mod(a, tex.shape[0]), np.mod(b, tex.shape[1])], order=1, mode="wrap")


def fibres(a, along, ident):
    """a: عرض الخيط من -1 إلى 1، وalong بالمتر، وident رقم الخيط."""
    oa = ident * 137.31
    ob = ident * 71.7
    f0 = _sample(FIB[0], a * 23 + oa, along * 2600 + ob)
    f1 = _sample(FIB[1], a * 25 + oa * 1.7, along * 2100 + ob * 1.3)
    f2 = _sample(FIB[2], a * 30 + oa * 0.6, along * 1500 + ob * 0.7)
    return f0, f1, f2


class Palette:
    """ألوان القش: ذهبي، وزيتوني، وبني محمر، وداكن، وباهت."""

    base = srgb2lin(np.array([[183, 144, 95], [170, 140, 95], [158, 106, 70], [118, 84, 56], [204, 168, 116]]) / 255)
    prob = np.array([0.50, 0.19, 0.14, 0.055, 0.115])

    def __init__(self, n, seed, spread=0.16):
        r = np.random.default_rng(seed)
        k = r.choice(5, size=n, p=self.prob)
        k2 = r.choice(5, size=n, p=self.prob)
        m = r.uniform(0, 0.45, (n, 1))
        c = self.base[k] * (1 - m) + self.base[k2] * m
        self.c = c * np.exp(r.normal(0, spread, (n, 1)))

    def __getitem__(self, i):
        return self.c[np.mod(i, len(self.c))]


def twill(U, V, n, ph, pv, seed, width=0.95, spread=0.16, warp=None):
    """
    U: موضع محيطي بعدد الخيوط (دوري كل n)، وV: موضع رأسي بعدد الصفوف.
    ph وpv: طول الوحدة بالمتر أفقياً ورأسياً. يعيد الارتفاع (0..1) واللون الخطي وقناع الفراغات.
    """
    r = np.random.default_rng(seed)
    if warp is not None:
        U = U + warp[0]
        V = V + warp[1]
    i = U - V
    j = U + V
    I = np.floor(i).astype(int)
    J = np.floor(j).astype(int)
    up = np.mod(I - J, 4) < 2  # الخيط الصاعد فوق
    # خيط صاعد: عرضه على محور i، وامتداده على محور j
    a = np.where(up, i - I, j - J) * 2 - 1
    # بداية الطفوة: أول خلية ظاهرة منها
    m = np.mod(I - J, 4)
    t = np.where(up, (j - J) + (1 - m), (i - I) + (m - 2))  # من 0 إلى 2
    ident = np.where(up, np.mod(I, n), n + np.mod(J, n))
    # رقم الطفوة، لتفاوت لونها عن بقية خيطها
    seg = np.floor((I - J) / 4).astype(int) + 200
    wj = r.normal(0, 0.022, 2 * n)[ident]
    cj = r.normal(0, 0.03, 2 * n)[ident]
    w = np.clip(width + wj, 0.86, 1.0)
    aa = (a - cj * 0.6) / w
    q = np.clip(np.abs(aa), 0, 1.3)
    cross = np.where(q < 1, np.power(np.clip(1 - np.power(q, 2.5), 0, 1), 0.60), 0)
    # طول كل طفوة يتفاوت قليلاً، فلا تصطف أطرافها كالبلاط
    jit = r.uniform(-0.05, 0.05, 4096)[np.mod(ident * 17 + seg * 5, 4096)]
    tt = np.clip((t / 2 - 0.5 + jit * 0.5) / (1 - np.abs(jit) * 0.4) + 0.5, 0, 1)
    ends = np.clip(np.minimum(tt, 1 - tt) / 0.5, 0, 1)
    arch = 0.08 + 0.92 * np.power(np.sin(ends * np.pi / 2), 0.55)
    h = cross * arch
    step = np.hypot(ph, pv) * 0.5  # طول الخلية على الخيط
    along = np.where(up, j, i) * step
    f0, f1, f2 = fibres(aa, along, ident + 0.0)
    # أخاديد طولية تفصل حزم الألياف داخل الخيط
    groove = np.clip(-f1 - 0.7, 0, 1.6)
    h = h + cross * (0.026 * f0 + 0.040 * f1 + 0.045 * f2 - 0.06 * groove)
    pal = Palette(2 * n, seed + 1, spread)
    pal2 = Palette(4096, seed + 2, spread)
    c = pal[ident] * 0.62 + pal2[ident * 13 + seg * 7] * 0.38
    tone = 1 + 0.095 * f0 + 0.115 * f1 + 0.10 * f2 - 0.17 * groove
    # أطراف الطفوة أغمق لأنها تدخل تحت غيرها، ووسطها مصقول بالاستعمال
    tone *= 0.62 + 0.42 * np.power(ends, 0.45)
    tone *= 1 - 0.30 * np.power(np.clip(q, 0, 1), 4)
    c = c * np.clip(tone, 0.35, 1.6)[..., None]
    gap = np.clip((q - 0.965) / 0.05, 0, 1)
    c = c * (1 - 0.72 * gap)[..., None]
    return h, c, gap


def rope(phase, across_len, n, seed, spread=0.13):
    """خيوط الحافة: phase بعدد الخيوط (دوري كل n)، وacross_len امتداد الخيط بالمتر."""
    K = np.floor(phase).astype(int)
    a = (phase - K) * 2 - 1
    ident = np.mod(K, n)
    r = np.random.default_rng(seed)
    a = np.clip(a / np.clip(0.985 + r.normal(0, 0.02, n)[ident], 0.92, 1.02), -1.05, 1.05)
    q = np.abs(a)
    cross = np.power(np.clip(1 - np.power(q, 2.1), 0, 1), 0.55)
    f0, f1, f2 = fibres(a, across_len, ident + 900.0)
    # الخيط حزمة ألياف، فيه أخاديد طولية واضحة
    groove = np.clip(-f1 - 0.55, 0, 2)
    h = cross + cross * (0.028 * f0 + 0.05 * f1 + 0.045 * f2) - 0.05 * groove * cross
    pal = Palette(n, seed + 1, spread)
    c = pal[ident] * 1.03
    tone = 1 + 0.09 * f0 + 0.12 * f1 + 0.10 * f2 - 0.13 * groove
    tone *= 1 - 0.30 * np.power(np.clip(q, 0, 1), 5)
    return h, c * np.clip(tone, 0.3, 1.6)[..., None], np.clip((q - 0.93) / 0.07, 0, 1)


def occlusion(h, px, wrap=(False, True)):
    """تظليل الشقوق من فرق الارتفاع عن محيطه. px: بكسل لكل متر."""
    mode = ["wrap" if w else "nearest" for w in wrap]
    ao = np.ones_like(h)
    for mm, k in ((1.6, 0.60), (4.0, 0.75), (9.0, 0.55)):
        b = gaussian_filter(h, mm * 1e-3 * px, mode=mode)
        ao *= np.clip(1 - k * np.clip(b - h, 0, 1), 0.12, 1)
    return ao


def normal_map(h, px, depth, wrap=(False, True)):
    """h: ارتفاع نسبي، وdepth سماكته بالمتر. الصف الأول أعلى الصورة. اتجاه glTF: الأخضر نحو الأعلى."""
    H = h * depth * px
    pad = np.pad(H, ((1, 1), (0, 0)), mode="wrap" if wrap[0] else "edge")
    pad = np.pad(pad, ((0, 0), (1, 1)), mode="wrap" if wrap[1] else "edge")
    dx = (pad[1:-1, 2:] - pad[1:-1, :-2]) / 2
    dy = (pad[2:, 1:-1] - pad[:-2, 1:-1]) / 2
    n = np.dstack([-dx, dy, np.ones_like(h)])
    return n / np.linalg.norm(n, axis=2, keepdims=True)


def wavy(shape, sigma, amp, seed, wrap=(False, True)):
    r = np.random.default_rng(seed)
    small = [max(8, int(s / max(1, sigma / 3))) for s in shape]
    g = gaussian_filter(r.standard_normal(small), 3, mode=["wrap" if w else "nearest" for w in wrap])
    g = g / g.std() * amp
    y = np.linspace(0, small[0] - 1, shape[0])[:, None] * np.ones((1, shape[1]))
    x = np.arange(shape[1])[None, :] * small[1] / shape[1] * np.ones((shape[0], 1))
    return map_coordinates(g, [y, x], order=1, mode="wrap" if wrap[1] else "nearest")


def shrink(a, k):
    """تصغير بمتوسط الخلايا."""
    H, W = a.shape[0] // k, a.shape[1] // k
    a = a[: H * k, : W * k]
    return a.reshape(H, k, W, k, *a.shape[2:]).mean(axis=(1, 3))
