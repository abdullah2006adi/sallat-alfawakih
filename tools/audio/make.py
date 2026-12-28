"""يصنع أصوات اللعبة كلها من تسجيلات CC0 في Assets/Source/audio.

  python tools/audio/make.py            كل شيء
  python tools/audio/make.py sfx        المؤثرات وحدها (وكذلك ambience وrhythm)

الناتج في src/assets/audio:
  sfx.mp3       كل المؤثرات القصيرة متتابعة، وفهرسها sfx.json
  ambience.mp3  نسيم وأوراق وطيور متفرقة، حلقة 36 ثانية
  rhythm.mp3    إيقاع بالدفوف والطبول، حلقة 44 ثانية، ملف مستقل قابل للاستبدال

الحلقتان دوريتان تماماً، وتُحفظ كل منهما مع زيادة PAD قبلها وبعدها من الدورة نفسها. لذلك لا يضر الوصلةَ
ما يضيفه ضغط MP3 من صمت في أول الملف، مهما كان مقداره في كل متصفح.
"""
import json
import os
import sys

import numpy as np
from scipy.ndimage import maximum_filter1d
from scipy.signal import fftconvolve

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import SR, db, env, envelope, fade, ffmpeg, filt, load, loudness, mix, momentary, pan, peak_eq, pitch, save, shelf, silence, trim  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(ROOT, "Assets", "Source", "audio")
WORK = os.path.join(ROOT, "work", "audio", "master")
OUT = os.path.join(ROOT, "src", "assets", "audio")

PAD = 0.15  # زيادة دورية على طرفي كل حلقة
AMBIENCE = 36.0  # ثانية. كل دورة من مضاعفات 1/300 فتكون عدداً صحيحاً من العينات عند 44100 و48000
RHYTHM = 44.0
SYNC = 0.04  # موضع نبضة المزامنة في أول ملف المؤثرات
GAP = 0.09  # صمت بين كل مؤثرين
CEILING = 0.6  # أعلى ذروة لأي مؤثر منفرد، حتى يبقى متسع لاجتماع عدة أصوات


# ---------- المصادر ----------

def bsb(n, a=0.0, d=None):
    return load(os.path.join(SRC, "bigsoundbank", f"{n}.wav"), mono=True, start=a, dur=d)


def vcsl(name):
    return load(os.path.join(SRC, "vcsl", f"{name}.wav"), mono=True)


class Bank:
    """يقرأ العينة عند أول استعمال فقط."""

    def __init__(self, fn, keys):
        self.fn, self.keys, self.c = fn, keys, {}

    def __getitem__(self, i):
        i %= len(self.keys)
        if i not in self.c:
            k = self.keys[i]
            self.c[i] = self.fn(*k) if isinstance(k, tuple) else self.fn(k)
        return self.c[i]


LOG_HI = Bank(vcsl, [f"Slit_Drum__LogDrumHi_MedM_v{v}_rr1_Sum" for v in (1, 2, 3)])
LOG_LO = Bank(vcsl, [f"Slit_Drum__LogDrumLo_MedM_v{v}_rr1_Sum" for v in (1, 2, 3)])
WOOD = Bank(vcsl, [f"Woodblock__wood_click_{k}" for k in ("pp_rr1", "pp_rr3", "mp", "pp_rr2")])
WOOD_F = Bank(vcsl, ["Woodblock__wood_click_f_rr1", "Woodblock__wood_click_f_rr2", "Woodblock__wood_click3_vl2"])
CAJON = Bank(vcsl, [f"Cajon__Cajon_hit{k}" for k in ("1_mp_rr1", "1_mp_rr2", "2_mp_rr1", "2_mp_rr2")])
DUM = Bank(vcsl, [f"Frame_Drum__HDrumL_Hit_v3_rr{k}_Sum" for k in (1, 2)])
DUM_MUTED = Bank(vcsl, [f"Frame_Drum__HDrumL_HitMuted_v3_rr{k}_Sum" for k in (1, 2)])
TAK = Bank(vcsl, [f"Frame_Drum__HDrumS_Hit_v3_rr{k}_Sum" for k in (1, 2)])
TAK_MUTED = Bank(vcsl, [f"Frame_Drum__HDrumS_HitMuted_v3_rr{k}_Sum" for k in (1, 2)])
KA = Bank(vcsl, [f"Darbuka__Darbuka_3_hit_{k}" for k in ("vl1_rr1", "vl2_rr1", "vl1_rr2", "vl2_rr2")])
SHAKE = Bank(vcsl, [f"Shaker_Small__Mid_ShakerLowFaster_{k}" for k in ("Up_rr1", "Down_rr1", "Up_rr2", "Down_rr2")])

CANVAS = Bank(bsb, [("0576", t, 0.3) for t in (0.06, 0.88, 1.74, 2.51, 3.33, 4.19, 5.08, 5.97, 6.93)])
CREAK = Bank(bsb, [("0865", a, d) for a, d in ((2.865, 0.29), (3.675, 0.3), (16.4, 0.31), (28.36, 0.32), (39.03, 0.38))])
WICKER = Bank(bsb, [("0865", a, d) for a, d in ((14.98, 0.2), (21.18, 0.2), (6.62, 0.28), (33.92, 0.21), (32.09, 0.26), (13.72, 0.3), (22.93, 0.22), (33.24, 0.23), (32.66, 0.22))])
TWIG = Bank(bsb, [("1299", a, 0.09) for a in (0.64, 0.76, 1.27, 1.62)])
BRANCH = Bank(bsb, [("1301", 0.585, 0.2), ("1301", 4.02, 0.32), ("1301", 13.72, 0.2), ("1301", 2.15, 0.2)])
LEAF = Bank(bsb, [("1813", 0.05, 1.3), ("1815", 3.0, 1.3), ("1812", 0.25, 1.3), ("1811", 0.4, 1.3)])
BREATH = Bank(bsb, [("1405", 2.0, 0.6), ("1103", 8.32, 0.5), ("1405", 2.12, 0.6), ("1103", 1.36, 0.55)])
SWING = Bank(bsb, [("1796",), ("1800",), ("1795",), ("1801",)])


# ---------- لبنات ----------

def hit(x, ratio=1.0, lp=None, hp=None, damp=None, lead=0.003):
    """ضربة تبدأ قبل صعودها بلحظة ثابتة فلا تتأخر عن الصورة، بدرجة وترشيح وإخماد (والسالب يطيل الرنين)، وذروتها 1."""
    e = envelope(x, 0.002)
    y = trim(x[max(0, int(np.argmax(e > e.max() * 0.5)) - int(lead * SR)) :], -60, 0.001, 0.05)
    if ratio != 1:
        y = pitch(y, ratio)
    if hp:
        y = filt(y, "high", hp)
    if lp:
        y = filt(y, "low", lp)
    if damp:
        y = y[: int(abs(damp) * 9 * SR)]
        y = y * np.exp(-np.arange(len(y)) / SR / damp)[:, None]
    y = fade(y, 0.0012, min(0.12, len(y) / SR * 0.3))
    return y / np.abs(y).max()


def wicker(seg, ratio=0.82, damp=None, bright=-9.0):
    """طقطقة الخوص: تُخفض حدتها العالية فتبدو أدفأ وأكبر."""
    y = filt(pitch(shelf(filt(seg, "high", 320), 4200, bright), ratio), "low", 9500)
    if damp:
        y = y * np.exp(-np.arange(len(y)) / SR / damp)[:, None]
    y = fade(y, 0.001, 0.04)
    return y / np.abs(y).max()


def rustle(i, up, down, hp=850, lp=7500):
    """حفيف أوراق يعلو ثم يخفت خفوتاً طبيعياً."""
    y = filt(filt(LEAF[i][: int((up + down) * SR)], "high", hp), "low", lp)
    t = np.arange(len(y)) / SR
    y = y / np.maximum(envelope(y, 0.12), 1e-6)[:, None] ** 0.7  # الغلاف لنا لا للتسجيل
    y = y * np.where(t < up, np.sin(np.pi / 2 * np.minimum(t / up, 1)) ** 2, np.exp(-(t - up) / (down / 4.2)))[:, None]
    return fade(y / np.abs(y).max(), 0.002, down * 0.3)


def room(x, wet=0.1, rt=0.3, seed=5, circular=False):
    """انعكاسات قصيرة مبكرة وذيل خافت، تربط الطبقات بعضها ببعض."""
    n = int(rt * 1.3 * SR)
    ch = x.shape[1]
    ir = np.random.default_rng(seed).standard_normal((n, ch)) * 10 ** (-3 * np.arange(n) / SR / rt)[:, None]
    ir[: int(0.005 * SR)] = 0
    ir = filt(filt(ir, "low", 3000, 1), "high", 220, 1)
    s = np.sqrt((ir ** 2).sum(0)).mean()
    for d, g in ((0.0071, 0.5), (0.0117, -0.4), (0.0183, 0.32), (0.0262, -0.24)):
        for c in range(ch):
            ir[int(d * (1 + 0.13 * c) * SR), c] += g * s
    ir /= np.sqrt((ir ** 2).sum(0))
    if circular:
        return x + wet * np.fft.irfft(np.fft.rfft(x, axis=0) * np.fft.rfft(ir, len(x), axis=0), len(x), axis=0)
    y = np.vstack([x, np.zeros((n, ch))])
    return y + wet * np.hstack([fftconvolve(y[:, c], ir[:, c])[: len(y), None] for c in range(ch)])


def knock(f, i=0, damp=0.015):
    """نقرة ثمرة على ثمرة: خشبية مكتومة قصيرة."""
    return hit(WOOD_F[i], f / 1330, lp=f * 2.4, damp=damp)


def squash(x, ceiling):
    """يخفض الذروات الحادة وحدها بنظرة مسبقة قصيرة، فلا يُرهق المحدِّد أثناء اللعب."""
    w = int(0.002 * SR) * 2 + 1
    need = np.minimum(1, ceiling / np.maximum(maximum_filter1d(np.abs(x).max(1), w), 1e-9))
    k = np.hanning(w + 2)[1:-1]
    return x * np.convolve(np.pad(need, w // 2, "edge"), k / k.sum(), "valid")[:, None]


# ---------- المؤثرات ----------

def pluck(i):
    """قطف: ورق يُشد، ثم ينقطع العنق، ثم يهتز الغصن."""
    o = silence(0.4)
    o = mix(o, rustle(i, 0.06, 0.4, 900, 6000), 0, 0.2)
    o = mix(o, hit(TWIG[i], (0.8, 0.88, 0.75, 0.84)[i], hp=450, lp=5000, damp=0.02), 0.045, 0.7)
    o = mix(o, hit(LOG_LO[i], (2.6, 2.8, 2.45, 2.7)[i], hp=200, lp=1800, damp=0.022), 0.046, 0.75)
    return room(o, 0.05)


def crack(i):
    """طقطقة غصن خفيفة مع حفيف."""
    o = silence(0.5)
    o = mix(o, shelf(hit(BRANCH[i], (0.86, 0.9, 0.82, 0.88)[i], hp=220), 5000, -6), 0.02, 0.9)
    o = mix(o, hit(CANVAS[i], 1.9, hp=300, lp=2200, damp=0.018), 0.02, 0.5)
    o = mix(o, rustle(i, 0.09, 0.5, 800, 6000), 0, 0.15)
    return room(o, 0.05)


def effort(i):
    """زفرة قصيرة عند الرمي، بلا صوت من الحنجرة."""
    y = shelf(filt(pitch(BREATH[i], (0.96, 0.92, 1.06, 1.0)[i]), "high", 260), 3500, -4)
    d = (0.34, 0.36, 0.3, 0.38)[i]
    y = y[: int(d * SR)]
    y = y * env(len(y), [(0, 0), (0.035, 1), (0.09, 0.85), (d * 0.6, 0.35), (d, 0)])
    return room(y / np.abs(y).max(), 0.05)


def whoosh(i):
    """من لحظة الانطلاق إلى الوصول بعد 1.7 ثانية: لفحة الذراع، ثم هواء يعلو وتشتد حدته كلما اقتربت الثمرة."""
    T = 1.7
    n = int((T + 0.07) * SR)
    t = np.arange(n) / SR
    u = np.clip(t / T, 0, 1)
    r = np.random.default_rng(40 + i)
    white = r.standard_normal((n, 1))
    centre = np.log((360, 330, 390, 345)[i]) + np.log(3.1) * u ** 1.5
    y = np.zeros((n, 1))
    for f in np.geomspace(240, 3600, 12):
        y += filt(white, "band", (f / 1.28, f * 1.28)) * np.exp(-(((np.log(f) - centre) / 0.36) ** 2) / 2)[:, None]
    spin = np.cumsum((7 + 4 * u) * (1 + 0.12 * np.interp(t, np.linspace(0, T + 0.1, 9), r.standard_normal(9)))) / SR
    y *= (1 - 0.32 * (0.5 + 0.5 * np.sin(2 * np.pi * spin)))[:, None]
    y *= ((0.9 / (4.6 * (1 - u) + 0.9)) ** 0.75 * np.interp(t, [0, 0.12, T - 0.03, T + 0.07], [0, 1, 1, 0]))[:, None]
    s = SWING[i]
    p = int(np.abs(s).argmax())
    s = fade(filt(s[max(0, p - int(0.07 * SR)) : p + int(0.28 * SR)], "high", 170), 0.05, 0.2)
    return mix(y / np.abs(y).max(), s / np.abs(s).max(), 0, 0.5)


def creak(i):
    y = wicker(CREAK[i], (0.84, 0.8, 0.86, 0.82, 0.8)[i], bright=-10)
    d = len(y) / SR
    return room(y * env(len(y), [(0, 1), (d * 0.55, 0.85), (d, 0.25)]), 0.05)


def land(k):
    """وقع الثمرة: السلة الفارغة جوفاء ويطقطق خوصها، ثم يغلب تلامس الثمار، ثم تصير الدقة قصيرة مصمتة."""
    state, i = divmod(k, 4)
    r = (1.0, 1.06, 0.95, 1.1)[i]
    c, w, w2 = CANVAS[state * 4 + i], WICKER[state * 3 + i], WICKER[state * 3 + i + 4]
    o = silence(0.2)
    if state == 0:
        o = mix(o, hit(c, 0.95 * r, hp=90, lp=2800, damp=0.09), 0, 0.8)
        o = mix(o, hit(CAJON[i], 1.4 * r, hp=110, lp=2200, damp=0.1), 0, 0.75)
        o = mix(o, wicker(w, 0.8, 0.08), 0.004, 0.36)
        o = mix(o, hit(c, 1.2 * r, hp=150, lp=2000, damp=0.04), 0.1 + 0.017 * i, 0.26)
        o = mix(o, wicker(w2, 0.9, 0.05), 0.105 + 0.017 * i, 0.16)
    elif state == 1:
        o = mix(o, hit(c, 1.05 * r, hp=120, lp=2400, damp=0.055), 0, 0.8)
        o = mix(o, hit(CAJON[i + 1], 1.9 * r, hp=150, lp=2000, damp=0.045), 0, 0.4)
        o = mix(o, knock(480 * r, i), 0.001, 0.55)
        o = mix(o, knock(560 * r, i + 1), 0.056 + 0.009 * i, 0.32)
        o = mix(o, hit(CANVAS[i + 1], 1.5 * r, hp=250, lp=2000, damp=0.02), 0.056 + 0.009 * i, 0.25)
        o = mix(o, wicker(w, 0.85, 0.05), 0.005, 0.22)
    else:
        o = mix(o, hit(c, 1.2 * r, hp=190, lp=2400, damp=0.035), 0, 0.75)
        o = mix(o, hit(c, 1.9 * r, hp=350, lp=3000, damp=0.02), 0, 0.5)
        o = mix(o, knock(640 * r, i, 0.012), 0.001, 0.55)
        o = mix(o, knock(740 * r, i + 1, 0.011), 0.034 + 0.006 * i, 0.3)
        o = mix(o, wicker(w, 0.9, 0.035), 0.008, 0.13)
    return room(o, 0.05)


def rim(i):
    r = (1.0, 1.08, 0.93)[i]
    o = silence(0.2)
    o = mix(o, hit(LOG_LO[i], 2.4 * r, hp=170, lp=2600, damp=0.045), 0, 0.85)
    o = mix(o, hit(CANVAS[i + 5], 1.3 * r, hp=160, lp=3000, damp=0.035), 0, 0.5)
    o = mix(o, wicker(WICKER[i + 2], 0.95, 0.045, -6), 0.001, 0.55)
    return room(o, 0.06)


def good(i):
    """نقرة خشب دافئة تسبقها لمسة أخفض منها، فيشعر السامع بارتفاع لطيف."""
    main, grace, gap = [(3.4, 2.7, 0.07), (3.46, 2.74, 0.076), (3.34, 2.66, 0.066), (3.42, 2.72, 0.073)][i]
    o = silence(0.4)
    o = mix(o, hit(LOG_HI[1], grace, lp=3800, damp=0.05), 0, 0.4)
    o = mix(o, hit(LOG_HI[1 + i % 2], main, hp=320, lp=5500, damp=-0.12), gap, 1.0)
    o = mix(o, hit(LOG_HI[0], main / 2, lp=1400, damp=0.06), gap, 0.2)
    o = mix(o, hit(WOOD[i], 0.72, lp=2800, damp=0.025), gap, 0.2)
    return room(o, 0.1)


def bad(i):
    """دقتان خشبيتان مكتومتان هابطتان بلا رنين."""
    r = (1.0, 1.05, 0.96)[i]
    o = silence(0.3)
    o = mix(o, hit(LOG_LO[1], 1.6 * r, lp=1200, damp=0.05), 0, 0.9)
    o = mix(o, knock(430 * r, i, 0.022), 0, 0.75)
    o = mix(o, hit(TAK_MUTED[i], 1.0, lp=1200, damp=0.05), 0, 0.4)
    o = mix(o, hit(LOG_LO[0], 1.28 * r, lp=900, damp=0.055), 0.11, 0.5)
    o = mix(o, knock(345 * r, i + 1, 0.022), 0.11, 0.42)
    return room(o, 0.06)


def vanish(i):
    """الثمرة الفائتة: بريق ورق يخفت."""
    k = (3, 0, 2)[i]
    o = mix(rustle(k, 0.07, 0.75, 1900, 9000), rustle(k + 1, 0.12, 0.7, 700, 2600), 0, 0.5)
    for n, at in enumerate(((0.10, 0.21, 0.35), (0.08, 0.25, 0.33), (0.12, 0.2, 0.4))[i]):
        o = mix(o, hit(TWIG[n + i], 1.2 + 0.1 * n, hp=1800, lp=7000, damp=0.008), at, 0.22)
    return room(o, 0.12)


def question(i):
    """نقرات خشبية خفيفة تتسارع ثم تستقر على دقة رخيمة: سؤال جديد."""
    o = silence(0.9)
    at = 0.0
    for k, s in enumerate((0.092, 0.08, 0.07, 0.061, 0.054, 0.05)):
        o = mix(o, hit(WOOD[k + i], 0.6 + 0.012 * k + 0.015 * i, lp=2300, damp=0.024), at, 0.22 + 0.075 * k)
        at += s
    o = mix(o, hit(LOG_HI[1], (2.0, 2.04, 1.97)[i], lp=3200, damp=0.17), at, 0.95)
    o = mix(o, hit(TAK[i], 1.0, lp=2200, damp=0.13), at, 0.42)
    o = mix(o, rustle(i, 0.4, 0.5), 0, 0.2)
    return room(o, 0.12)


def question_end(i):
    """عكس السؤال الجديد: دقة رخيمة على الخشب والدف، ثم نقرات تتباعد وتخفت."""
    o = silence(0.9)
    o = mix(o, hit(LOG_HI[2], (1.7, 1.74, 1.66)[i], lp=2800, damp=0.2), 0, 0.85)
    o = mix(o, hit(TAK[i], 0.94, lp=2000, damp=0.18), 0, 0.5)
    at = 0.16
    for k, s in enumerate((0.07, 0.088, 0.11, 0.137, 0.17)):
        o = mix(o, hit(WOOD[k + i], 0.58 - 0.014 * k, lp=2100, damp=0.024), at, 0.36 - 0.06 * k)
        at += s
    o = mix(o, rustle(i + 1, 0.12, 0.6), 0.03, 0.2)
    return room(o, 0.14)


def drums(events, length, wet=0.14):
    """events: (زمن، نوع، شدة، درجة). الحرف الكبير ضربة مفتوحة، والصغير مكتومة، وw خشب."""
    kit = {"D": (DUM, 5200, 0.5), "T": (TAK, 6500, 0.32), "t": (TAK_MUTED, 5500, 0.16)}
    o = silence(length)
    for n, (at, kind, v, r) in enumerate(events):
        if kind == "w":
            y = hit(LOG_HI[1 + n % 2], r, lp=4800, damp=0.15)
        else:
            bank, lp, damp = kit[kind]
            y = hit(bank[n], r, lp=lp, damp=damp)
        o = mix(o, y, at, v)
    return room(o, wet)


def mastery(i):
    """إتقان السؤال: احتفال قصير بالدف والخشب والأوراق."""
    q = (0.150, 0.146, 0.154)[i]
    p = (
        [(0, "D", 0.7, 1), (1, "t", 0.4, 1), (2, "T", 0.7, 1), (3, "w", 0.5, 2.7), (4, "D", 0.6, 1), (5, "t", 0.45, 1), (6, "T", 0.75, 1), (6.5, "t", 0.5, 1.05), (7, "T", 0.7, 1.04), (8, "D", 0.95, 1), (8, "w", 0.9, 3.4)],
        [(0, "D", 0.7, 1), (1.5, "t", 0.45, 1), (2, "T", 0.7, 1), (3, "T", 0.55, 1), (3, "w", 0.45, 2.7), (4, "D", 0.65, 1), (6, "T", 0.7, 1), (6.5, "T", 0.6, 1), (7, "T", 0.75, 1.04), (8, "D", 0.95, 1), (8, "w", 0.9, 3.46)],
        [(0, "D", 0.75, 1), (2, "T", 0.65, 1), (2, "w", 0.45, 2.7), (3, "t", 0.5, 1), (4, "D", 0.55, 1), (5, "T", 0.6, 1), (6, "t", 0.5, 1), (6.33, "t", 0.55, 1.03), (6.66, "t", 0.6, 1.05), (7, "T", 0.75, 1.05), (8, "D", 0.95, 1), (8, "w", 0.9, 3.34)],
    )[i]
    o = drums([(s * q, *e) for s, *e in p], 2.0)
    return mix(o, rustle(i, 0.3, 0.95, 900, 8000), 6.6 * q, 0.42)


def count(i):
    o = silence(0.35)
    o = mix(o, hit(TAK[i], (1.0, 1.01, 0.99)[i], lp=5000, damp=0.12), 0, 0.6)
    o = mix(o, hit(LOG_HI[1], (2.7, 2.715, 2.685)[i], lp=4200, damp=0.11), 0, 0.85)
    return room(o, 0.12)


def go(_):
    o = drums([(0, "D", 0.8, 1), (0, "T", 0.6, 1), (0, "w", 1.0, 3.4), (0, "w", 0.3, 1.7), (0.11, "t", 0.35, 1.05)], 0.7)
    return mix(o, rustle(1, 0.08, 0.6, 900, 7500), 0, 0.22)


def tick(i):
    return room(mix(silence(0.09), hit(WOOD[i], (0.8, 0.82, 0.785)[i], lp=3200, damp=0.03), 0, 1), 0.04)


def end(_):
    """ختام الجولة: تدرّج على الدف ينتهي بدقتين واثقتين وأوراق."""
    e = [(k * 0.075, "t" if k % 2 else "T", 0.22 + 0.055 * k, 1 + 0.004 * k) for k in range(8)]
    e += [(0.62, "D", 0.9, 1), (0.62, "w", 0.65, 2.7), (0.86, "t", 0.45, 1), (0.98, "T", 0.6, 1), (0.98, "w", 0.6, 3.03), (1.16, "T", 0.6, 1.02)]
    e += [(1.34, "D", 0.95, 1), (1.34, "T", 0.5, 1), (1.34, "w", 1.0, 3.4), (1.34, "w", 0.35, 1.7)]
    return mix(drums(e, 2.5, 0.18), rustle(0, 0.25, 1.0, 900, 8000), 1.2, 0.42)


def click(i):
    return room(mix(silence(0.06), hit(WOOD[i + 1], (0.56, 0.58, 0.54)[i], lp=2000, damp=0.02), 0, 1), 0.03)


# الاسم: (الدالة، عدد التنويعات، الجهارة، تفاوت السرعة، خصائص أخرى للمحرك)
# الجهارة: LUFS لأعلى 400 جزء من الألف، والصوت قريب وبكامل مستواه
SFX = {
    "pluck": (pluck, 4, -17.5, 0.04, {}),
    "crack": (crack, 4, -19, 0.05, {}),
    "effort": (effort, 4, -21.5, 0.03, {}),
    "whoosh": (whoosh, 4, -28, 0.02, {"roll": 0}),  # بعدها محسوب في الصوت نفسه
    "creak": (creak, 5, -27, 0.04, {}),
    "land": (land, 12, -18.5, 0.03, {"steps": 3}),
    "rim": (rim, 3, -20.5, 0.04, {}),
    "good": (good, 4, -17, 0.008, {}),
    "bad": (bad, 3, -20.5, 0.012, {}),
    "fade": (vanish, 3, -29, 0.04, {}),
    "question": (question, 3, -20, 0.01, {}),
    "questionEnd": (question_end, 3, -20.5, 0.01, {"duck": 1}),
    "mastery": (mastery, 3, -17, 0.005, {"duck": 1}),
    "count": (count, 3, -18.5, 0, {}),
    "go": (go, 1, -17, 0, {}),
    "tick": (tick, 3, -24, 0, {}),
    "end": (end, 1, -16.5, 0, {"duck": 1}),
    "click": (click, 3, -26, 0.02, {}),
}


def dual(x):
    """يُسمع الصوت الأحادي من السماعتين معاً، فيُقاس كذلك."""
    return np.repeat(x, 2, 1) if x.shape[1] == 1 else x


def finish(x, target):
    """يزيل الانحراف الثابت وما تحت السمع، ويقص الذيل حين يخفت، ثم يضبط الجهارة تحت سقف الذروة."""
    x = filt(x, "high", 55)
    e = np.abs(x).max(1)
    last = np.where(e > e.max() * db(-46))[0][-1]
    x = fade(x[: last + int(0.03 * SR)], 0.0008, min(0.05, len(x) / SR / 3))
    for _ in range(4):
        x = squash(x * db(target - momentary(dual(x))), CEILING)
    return x


def build_sfx():
    index = {}
    marker = fade(np.sin(2 * np.pi * 2000 * np.arange(int(0.004 * SR)) / SR)[:, None], 0.0002, 0.0005) * 0.7
    out = mix(silence(0.25), marker, SYNC)
    for name, (fn, n, target, vary, extra) in SFX.items():
        ys = [finish(fn(i), target) for i in range(n)]
        g = 0.8 / max(np.abs(y).max() for y in ys)  # يُحفظ عالياً فلا تأكله ضوضاء الضغط، ويعيده المحرك إلى مستواه
        at = []
        for i, y in enumerate(ys):
            save(os.path.join(WORK, f"{name}-{i}.wav"), y * g)
            at.append([round(len(out) / SR, 4), round(len(y) / SR, 4)])
            out = np.vstack([out, y * g, silence(GAP)])
        index[name] = {"gain": round(float(1 / g), 4), "vary": vary, **extra, "at": at}
    return out, index


# ---------- الحلقات ----------

def cmix(base, x, at, gain=1.0):
    """إضافة دائرية: ما يتجاوز آخر الحلقة يعود إلى أولها."""
    i = (int(round(at * SR)) + np.arange(len(x))) % len(base)
    np.add.at(base, i, x * gain)
    return base


def calm(x):
    """يخفض خبطات الريح المنخفضة على اللاقط ولا يمس الحفيف."""
    low = filt(x, "low", 600, 1)
    e = envelope(low, 0.25)
    return x - low + low * np.minimum(1, 1.5 * np.median(e) / np.maximum(e, 1e-9))[:, None]


def build_ambience():
    n = int(AMBIENCE * SR)
    f = int(3 * SR)
    # الوسط من لحظة والجانبان من لحظة أخرى في التسجيل نفسه، فيتسع النسيم بلا صدى ولا تلوين
    mid, side = (calm(filt(bsb("0659", a, AMBIENCE + 3)[: n + f], "high", 170)) for a in (37.0, 76.0))
    shrub = filt(load(os.path.join(SRC, "bigsoundbank", "0907.mp3"), start=122, dur=AMBIENCE + 3)[: n + f], "high", 500)
    wind = shelf(np.hstack([mid + 0.6 * side, mid - 0.6 * side]), 2500, 3.5)
    y = wind / np.sqrt((wind ** 2).mean()) + 0.25 * shrub / np.sqrt((shrub ** 2).mean())
    slow = envelope(y, 2.0)
    y *= ((np.median(slow) / slow) ** 0.45)[:, None]  # هبّات أهدأ
    w = np.sqrt(np.linspace(0, 1, f))[:, None]
    y = np.vstack([y[:f] * w + y[n : n + f] * w[::-1], y[f:n]])
    y *= db(-30 - loudness(y))

    # طيور متفرقة بعيدة: (التسجيل، من، طوله، موضعه في الحلقة، يمين/يسار، البعد 0..1، الجهارة)
    birds = [
        ("3499", 0.12, 1.75, 2.4, -0.55, 0.45, -28), ("1670", 0.05, 1.45, 8.3, 0.65, 0.7, -31), ("3490", 0.4, 2.3, 13.9, -0.15, 0.85, -31),
        ("1672", 0.25, 1.75, 20.2, 0.8, 0.5, -30), ("3478", 0.45, 1.5, 26.1, 0.3, 0.8, -30), ("3468", 1.75, 1.8, 31.6, -0.8, 0.95, -32),
    ]
    for k, (name, a, d, at, p, far, level) in enumerate(birds):
        x = fade(filt(filt(bsb(name, a, d), "high", 1500, 3), "low", 7500 - 3700 * far), 0.06, 0.25)
        x = room(pan(x / np.abs(x).max(), p), 0.35 + 0.9 * far, 0.9, seed=20 + k)
        cmix(y, x * db(level - momentary(x)), at)
    return y


def build_rhythm():
    """مقسوم هادئ بنحو 87 نبضة في الدقيقة، 16 مازورة: دف كبير ودف صغير ولمسات دربكة خافتة وهسيس خفيف."""
    bars, steps = 16, 16
    step = RHYTHM / (bars * steps)
    r = np.random.default_rng(7)
    A, B, C, E = "D.T...T.D...T...", "D.T..kT.D..kT.k.", "D.....T...k.T...", "D..k..T...k.T.k."
    plan = [A, B, A, "D.T...T.D.T.tkT.", B, A, B, "D.T..kT.D.t.T.tt", C, E, C, "D.....T.d.t.T.k.", B, A, B, "D.T.d.T.TktkT.t."]
    # العينات، الشدة، الترشيح، الإخماد، الموضع بين الأذنين
    kit = {
        "D": (DUM, 0.85, 4500, 0.36, -0.1), "d": (DUM_MUTED, 0.6, 3500, 0.22, -0.1), "T": (TAK, 0.72, 5200, 0.24, 0.28),
        "t": (TAK_MUTED, 0.52, 4800, 0.12, 0.28), "k": (KA, 0.34, 4200, 0.09, -0.34),
    }
    y = np.zeros((int(RHYTHM * SR), 2))
    m = 0
    for b, bar in enumerate(plan):
        for s, c in enumerate(bar):
            at = (b * steps + s) * step + (0.014 if s % 2 else 0) + float(r.normal(0, 0.0045))
            if s % 2 == 0:  # هسيس على أنصاف النبضات، أهدأ في المقطع الأوسط
                g = (0.085 if s % 4 == 2 else 0.05) * (0.6 if 8 <= b < 12 else 1) * float(r.uniform(0.85, 1.15))
                cmix(y, pan(hit(SHAKE[m], 0.86, hp=2500, lp=9000, lead=0.02), 0.45), at - 0.02, g)
            if c == ".":
                continue
            bank, g, lp, damp, p = kit[c]
            x = hit(bank[m], 1 + float(r.normal(0, 0.006)), hp=50, lp=lp, damp=damp)
            if c == "D":
                x = shelf(peak_eq(x, 300, 6, 0.6), 110, -4, high=False)  # أوضح في سماعة الجوال
            cmix(y, pan(x, p), at, g * (1.0 if s == 0 else 0.86 if s in (6, 12) else 0.78) * float(r.uniform(0.9, 1.1)))
            m += 1
    return room(y, 0.2, 0.55, circular=True)


# ---------- الحفظ ----------

def encode(name, x, rate, channels):
    """يضغط إلى MP3: صيغة يفكها كل متصفح، ومنها سفاري."""
    wav = os.path.join(WORK, f"{name}.wav")
    save(wav, x)
    os.makedirs(OUT, exist_ok=True)
    dst = os.path.join(OUT, f"{name}.mp3")
    ffmpeg("-i", wav, "-ac", channels, "-ar", 32000, "-c:a", "libmp3lame", "-b:a", f"{rate}k", "-compression_level", 0, "-map_metadata", -1, "-id3v2_version", 0, "-write_id3v1", 0, dst)
    print(f"{name} {len(x) / SR:.1f}s {os.path.getsize(dst) / 1024:.0f} KB")
    return dst


def replaced(name, period):
    """ملف وضعه صاحب المشروع مكان الأصل، ويُعرف بطوله كما يعرفه المحرك."""
    path = os.path.join(OUT, f"{name}.mp3")
    return os.path.exists(path) and abs(len(load(path)) / SR - period - 2 * PAD) > 0.2


def main():
    want = sys.argv[1:] or ["sfx", "ambience", "rhythm"]
    path = os.path.join(OUT, "sfx.json")
    index = json.load(open(path, encoding="utf-8")) if os.path.exists(path) else {}
    if "sfx" in want:
        x, index["sounds"] = build_sfx()
        head = np.abs(load(encode("sfx", x, 56, 1), mono=True, dur=0.2)[:, 0])
        index["sync"] = round(float(np.argmax(head > head.max() / 2) / SR), 5)
    for name, fn, period, target, rate in (("ambience", build_ambience, AMBIENCE, -37.0, 64), ("rhythm", build_rhythm, RHYTHM, -31.0, 48)):
        if name not in sys.argv[1:] and replaced(name, period):
            print(f"{name}.mp3 ملف بديل فلم يُكتب فوقه. لاستعادة الأصل: python tools/audio/make.py {name}")
        elif name in want:
            y = fn()
            y *= 0.7 / np.abs(y).max()
            p = int(PAD * SR)
            encode(name, np.vstack([y[-p:], y, y[:p]]), rate, 2)
            g = float(db(target - loudness(y)))
            # rms: قوة الحلقة بعد الكسب، ليقيس عليها المحرك أي ملف بديل
            index[name] = {"period": period, "pad": PAD, "gain": round(g, 4), "rms": round(g * float(np.sqrt((y[:, 0] ** 2).mean())), 5)}
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(index, f, separators=(",", ":"))


if __name__ == "__main__":
    main()
