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


def knee(c, a=0.72, b=0.24):
    """يضغط الفاتح جداً بقنواته كلها، فلا تُقص قناة الأحمر وحدها ويخضرّ القش الفاتح."""
    m = c.max(-1)
    return c * np.where(m > a, (a + b * np.tanh((m - a) / b)) / np.maximum(m, 1e-6), 1)[..., None]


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


def cracks(f1, f2, width=0.16):
    """خطوط رفيعة داكنة تفصل الألياف، عند تقاطعات الضجيج المتوسط مع الصفر."""
    return np.exp(-((f1 + 0.25 * f2) / width) ** 2) * np.clip(0.75 + 0.45 * f2, 0.15, 1.3)


def fibres(a, along, ident):
    """a: عرض الخيط من -1 إلى 1، وalong بالمتر، وident رقم الخيط."""
    oa = ident * 137.31
    ob = ident * 71.7
    f0 = _sample(FIB[0], a * 15 + oa, along * 1900 + ob)
    f1 = _sample(FIB[1], a * 26 + oa * 1.7, along * 1500 + ob * 1.3)
    f2 = _sample(FIB[2], a * 30 + oa * 0.6, along * 1500 + ob * 0.7)
    return f0, f1, f2


class Palette:
    """ألوان القش: ذهبي، وزيتوني، وبني محمر، وداكن، وباهت."""

    base = srgb2lin(np.array([[194, 140, 94], [182, 134, 92], [170, 114, 78], [136, 92, 64], [208, 160, 112]]) / 255)
    prob = np.array([0.46, 0.22, 0.17, 0.06, 0.09])

    def __init__(self, n, seed, spread=0.12):
        r = np.random.default_rng(seed)
        k = r.choice(5, size=n, p=self.prob)
        k2 = r.choice(5, size=n, p=self.prob)
        m = r.uniform(0, 0.55, (n, 1))
        c = self.base[k] * (1 - m) + self.base[k2] * m
        self.c = c * np.exp(r.normal(0, spread, (n, 1)))

    def __getitem__(self, i):
        return self.c[np.mod(i, len(self.c))]


def twill(U, V, n, ph, pv, seed, width=0.985, spread=0.20, warp=None):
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
    # طول كل طفوة يتفاوت قليلاً، فلا تصطف أطرافها كالبلاط
    jit = r.uniform(-0.05, 0.05, 4096)[np.mod(ident * 17 + seg * 5, 4096)]
    tt = np.clip((t / 2 - 0.5 + jit * 0.5) / (1 - np.abs(jit) * 0.4) + 0.5, 0, 1)
    ends = np.clip(np.minimum(tt, 1 - tt) / 0.5, 0, 1)
    dip = np.clip(np.minimum(tt, 1 - tt) / 0.20, 0, 1)  # الخيط شريط منبسط، لا ينحني إلا قرب طرفيه
    # يضيق الخيط قليلاً عند طرفيه حيث يدخل تحت جاره
    wide = np.clip(width + wj, 0.90, 1.0) * (0.91 + 0.09 * np.power(np.sin(dip * np.pi / 2), 0.80))
    bend = r.normal(0, 0.05, 4096)[np.mod(ident * 29 + seg * 3, 4096)] * np.sin(np.pi * 2 * tt)
    aa = (a - cj * 0.6 - bend) / wide
    q = np.clip(np.abs(aa), 0, 1.3)
    cross = np.where(q < 1, np.power(np.clip(1 - np.power(q, 4.6), 0, 1), 0.55), 0)
    arch = 0.20 + 0.66 * np.power(np.sin(dip * np.pi / 2), 0.75) + 0.14 * np.sin(ends * np.pi / 2)
    h = cross * arch
    step = np.hypot(ph, pv) * 0.5  # طول الخلية على الخيط
    along = np.where(up, j, i) * step
    f0, f1, f2 = fibres(aa, along, ident + 0.0)
    # أخاديد طولية تفصل حزم الألياف داخل الخيط
    groove = np.clip(-f1 - 0.7, 0, 1.6)
    crk = cracks(f1, f2, 0.13)
    h = h + cross * (0.040 * f0 + 0.038 * f1 + 0.045 * f2 - 0.05 * groove - 0.085 * crk)
    pal = Palette(2 * n, seed + 1, spread)
    pal2 = Palette(4096, seed + 2, spread)
    c = pal[ident] * 0.62 + pal2[ident * 13 + seg * 7] * 0.38
    tone = 1.27 + 0.36 * f0 + 0.22 * f1 + 0.15 * f2 - 0.19 * groove - 0.50 * crk
    # أطراف الطفوة أغمق لأنها تدخل تحت غيرها، ووسطها مصقول بالاستعمال
    tone *= 0.60 + 0.36 * np.power(dip, 0.55) + 0.07 * ends
    tone *= 1 - 0.34 * np.power(np.clip(q, 0, 1), 7)
    c = knee(c * np.clip(tone, 0.32, 1.75)[..., None])
    gap = np.clip((q - 0.95) / 0.06, 0, 1)
    c = c * (1 - 0.86 * gap)[..., None]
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
    crk = cracks(f1, f2, 0.20)
    h = cross + cross * (0.022 * f0 + 0.034 * f1 + 0.055 * f2 - 0.04 * groove - 0.07 * crk)
    pal = Palette(n, seed + 1, spread)
    c = (pal[ident] * 0.6 + pal.c.mean(0) * 0.4) * np.array([1.42, 1.44, 1.50])  # الحافة أفتح من الجدار لأن الشمس والأيدي صقلتها
    tone = 1.24 + 0.38 * f0 + 0.27 * f1 + 0.18 * f2 - 0.24 * groove - 0.64 * crk
    tone *= 1 - 0.55 * np.power(np.clip(q, 0, 1), 4)
    return h, knee(c * np.clip(tone, 0.3, 1.6)[..., None]), np.clip((q - 0.93) / 0.07, 0, 1)


def occlusion(h, px, wrap=(False, True)):
    """تظليل الشقوق من فرق الارتفاع عن محيطه. px: بكسل لكل متر."""
    mode = ["wrap" if w else "nearest" for w in wrap]
    ao = np.ones_like(h)
    for mm, k in ((0.8, 0.55), (2.2, 0.75), (6.0, 0.45)):
        b = gaussian_filter(h, mm * 1e-3 * px, mode=mode)
        ao *= np.clip(1 - k * np.clip(b - h, 0, 1), 0.12, 1)
    return ao


def normal_map(h, px, depth, wrap=(False, True), limit=None):
    """h: ارتفاع نسبي، وdepth سماكته بالمتر. الصف الأول أعلى الصورة. اتجاه glTF: الأخضر نحو الأعلى."""
    H = h * depth * px
    pad = np.pad(H, ((1, 1), (0, 0)), mode="wrap" if wrap[0] else "edge")
    pad = np.pad(pad, ((0, 0), (1, 1)), mode="wrap" if wrap[1] else "edge")
    dx = (pad[1:-1, 2:] - pad[1:-1, :-2]) / 2
    dy = (pad[2:, 1:-1] - pad[:-2, 1:-1]) / 2
    if limit is not None:
        # حافة الخيط لا تكون جداراً قائماً، وإلا لمعت خطاً منقطاً تحت الشمس المنخفضة
        k = 1 / np.sqrt(1 + (dx * dx + dy * dy) / limit ** 2); dx = dx * k; dy = dy * k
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
