"""أدوات الصوت المشتركة: قراءة، وترشيح، وقياس، ورسم طيفي. كل الإشارات مصفوفات (عينات، قنوات) بمعدل 44100."""
import os
import subprocess

import numpy as np
import soundfile as sf
from PIL import Image, ImageDraw, ImageFont
from scipy import signal
from scipy.ndimage import uniform_filter1d

SR = 44100


# ---------- قراءة وكتابة ----------

def load(path, mono=False, start=0.0, dur=None):
    info = sf.info(path)
    a = int(start * info.samplerate)
    n = -1 if dur is None else int(dur * info.samplerate)
    x, r = sf.read(path, start=a, frames=n, always_2d=True, dtype="float64")
    if mono:
        x = x.mean(1, keepdims=True)
    return resample(x, r)


def resample(x, r):
    if r == SR:
        return x
    g = np.gcd(int(r), SR)
    return signal.resample_poly(x, SR // g, int(r) // g, axis=0)


def save(path, x):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sf.write(path, x, SR, subtype="PCM_24")


def ffmpeg(*args):
    exe = r"C:\pinokio\bin\miniforge\Library\bin\ffmpeg.exe"
    subprocess.run([exe, "-hide_banner", "-loglevel", "error", "-y", *map(str, args)], check=True)


# ---------- معالجة ----------

def db(v):
    return 10 ** (v / 20)


def todb(v):
    return 20 * np.log10(np.maximum(v, 1e-9))


def filt(x, kind, f, order=2):
    """kind: low أو high أو band (بتردد أو ترددين)."""
    sos = signal.butter(order, f, kind if kind != "band" else "bandpass", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=0)


def shelf(x, f, gain, high=True):
    """رفّ علوي أو سفلي (RBJ)."""
    a = 10 ** (gain / 40)
    w = 2 * np.pi * f / SR
    al = np.sin(w) / 2 * np.sqrt(2)
    c = np.cos(w) * (1 if high else -1)
    b0, b1, b2 = a * ((a + 1) + (a - 1) * c + 2 * np.sqrt(a) * al), -2 * a * ((a - 1) + (a + 1) * c), a * ((a + 1) + (a - 1) * c - 2 * np.sqrt(a) * al)
    a0, a1, a2 = (a + 1) - (a - 1) * c + 2 * np.sqrt(a) * al, 2 * ((a - 1) - (a + 1) * c), (a + 1) - (a - 1) * c - 2 * np.sqrt(a) * al
    if not high:
        b1, a1 = -b1, -a1
    return signal.lfilter([b0 / a0, b1 / a0, b2 / a0], [1, a1 / a0, a2 / a0], x, axis=0)


def peak_eq(x, f, gain, q=1.0):
    a = 10 ** (gain / 40)
    w = 2 * np.pi * f / SR
    al = np.sin(w) / (2 * q)
    c = np.cos(w)
    a0 = 1 + al / a
    return signal.lfilter([(1 + al * a) / a0, -2 * c / a0, (1 - al * a) / a0], [1, -2 * c / a0, (1 - al / a) / a0], x, axis=0)


def pitch(x, ratio):
    """تغيير السرعة والدرجة معاً، كشريط يدور أسرع أو أبطأ."""
    n = int(len(x) / ratio)
    t = np.arange(n) * ratio
    i = np.clip(t.astype(int), 0, len(x) - 2)
    f = (t - i)[:, None]
    y = filt(x, "low", min(20000, 0.46 * SR / ratio), 4) if ratio > 1.02 else x
    p0, p1, p2, p3 = y[np.maximum(i - 1, 0)], y[i], y[i + 1], y[np.minimum(i + 2, len(x) - 1)]
    return p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)))


def fade(x, a=0.002, b=0.02):
    y = x.copy()
    n = min(int(a * SR), len(y))
    m = min(int(b * SR), len(y))
    if n:
        y[:n] *= (0.5 - 0.5 * np.cos(np.pi * np.arange(n) / n))[:, None]
    if m:
        y[-m:] *= (0.5 + 0.5 * np.cos(np.pi * np.arange(1, m + 1) / m))[:, None]
    return y


def env(n, points):
    """غلاف من نقاط (ثانية، قيمة)."""
    t, v = zip(*points)
    return np.interp(np.arange(n) / SR, t, v)[:, None]


def silence(sec, ch=1):
    return np.zeros((int(sec * SR), ch))


def mix(base, x, at=0.0, gain=1.0):
    """يضيف صوتاً في موضعه، ويمد القاعدة إن احتاج."""
    i = int(at * SR)
    if x.shape[1] != base.shape[1]:
        x = np.repeat(x.mean(1, keepdims=True), base.shape[1], 1)
    if i + len(x) > len(base):
        base = np.vstack([base, np.zeros((i + len(x) - len(base), base.shape[1]))])
    base[i:i + len(x)] += x * gain
    return base


def pan(x, p):
    """توزيع متساوي القدرة: -1 يسار، و1 يمين."""
    m = x.mean(1, keepdims=True)
    a = (p + 1) * np.pi / 4
    return np.hstack([m * np.cos(a), m * np.sin(a)]) * np.sqrt(2) * 0.7071


def trim(x, thresh=-45.0, pre=0.002, post=0.05):
    """يقص الصمت من الطرفين نسبةً إلى الذروة."""
    e = np.abs(x).max(1)
    k = np.where(e > e.max() * db(thresh))[0]
    a = max(0, k[0] - int(pre * SR))
    b = min(len(x), k[-1] + int(post * SR))
    return x[a:b]


# ---------- قياس ----------

def _kweight(x):
    # معاملات BS.1770 محسوبة لمعدل 44100
    b1, a1 = [1.5308412300503478, -2.6509799951547297, 1.169079079921587], [1.0, -1.6636551132560204, 0.7125954280732254]
    b2, a2 = [1.0, -2.0, 1.0], [1.0, -1.9891696736297957, 0.9891990357870394]
    return signal.lfilter(b2, a2, signal.lfilter(b1, a1, x, axis=0), axis=0)


def loudness(x, gate=True, block=0.4):
    """الجهارة المتكاملة LUFS. للأصوات القصيرة تُقاس أعلى كتلة 400 جزء من الألف."""
    y = _kweight(x)
    n = int(block * SR)
    if len(y) < n:
        y = np.vstack([y, np.zeros((n - len(y), y.shape[1]))])
    p = np.array([(y[i:i + n] ** 2).mean(0).sum() for i in range(0, len(y) - n + 1, n // 4)])
    l = -0.691 + 10 * np.log10(np.maximum(p, 1e-12))
    if not gate:
        return float(l.max())
    k = l > -70
    if not k.any():
        return -99.0
    rel = -0.691 + 10 * np.log10(p[k].mean()) - 10
    k &= l > rel
    return float(-0.691 + 10 * np.log10(p[k].mean()))


def momentary(x):
    return loudness(x, gate=False)


def true_peak(x):
    return float(np.abs(signal.resample_poly(x, 4, 1, axis=0)).max())


def centroid(x):
    m = x.mean(1)
    s = np.abs(np.fft.rfft(m * np.hanning(len(m)))) ** 2
    f = np.fft.rfftfreq(len(m), 1 / SR)
    return float((s * f).sum() / max(s.sum(), 1e-20))


def dominant(x, lo=40, hi=6000):
    m = x.mean(1)
    n = max(len(m), SR // 2)
    s = np.abs(np.fft.rfft(m * np.hanning(len(m)), n))
    f = np.fft.rfftfreq(n, 1 / SR)
    k = (f > lo) & (f < hi)
    return float(f[k][s[k].argmax()])


def envelope(x, win=0.005):
    return np.sqrt(np.maximum(uniform_filter1d((x ** 2).mean(1), max(1, int(win * SR)), mode="constant"), 0))


def attack_decay(x):
    """زمن الصعود إلى الذروة، وزمن الهبوط 20 ديسيبل بعدها، بالألف من الثانية."""
    e = envelope(x)
    p = e.argmax()
    a = np.where(e[:p + 1] > e[p] * 0.1)[0]
    d = np.where(e[p:] < e[p] * 0.1)[0]
    return (p - a[0]) / SR * 1000 if len(a) else 0.0, (d[0] / SR * 1000 if len(d) else (len(e) - p) / SR * 1000)


# ---------- رسم طيفي ----------

_font = None


def font(size=13):
    global _font
    if _font is None:
        _font = ImageFont.truetype(r"C:\Windows\Fonts\segoeui.ttf", size)
    return _font


def _palette():
    k = np.linspace(0, 1, 256)[:, None]
    pts = np.array([[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]], float)
    x = np.linspace(0, 1, len(pts))
    return np.hstack([np.interp(k, x, pts[:, c]) for c in range(3)]).astype(np.uint8)


PAL = _palette()


def spec_image(x, title="", w=460, h=230, fmin=40, fmax=18000, floor=-90, seconds=None):
    """صورة واحدة: طيف لوغاريتمي في الأعلى، وغلاف السعة في الأسفل."""
    m = x.mean(1)
    if seconds:
        m = np.pad(m, (0, max(0, int(seconds * SR) - len(m))))[:int(seconds * SR)]
    n = 2048
    hop = max(1, (len(m)) // w)
    pad = np.pad(m, (n // 2, n))
    win = np.hanning(n)
    cols = np.stack([np.abs(np.fft.rfft(pad[i * hop:i * hop + n] * win)) for i in range(w)], 1) / (n / 4)
    f = np.geomspace(fmax, fmin, h)
    bins = f / (SR / n)
    lo = np.floor(bins).astype(int)
    s = todb(cols[lo] * (1 - (bins - lo))[:, None] + cols[lo + 1] * (bins - lo)[:, None])
    img = PAL[np.clip((s - floor) / -floor * 255, 0, 255).astype(int)]
    im = Image.new("RGB", (w + 44, h + 78), (18, 18, 22))
    im.paste(Image.fromarray(img), (44, 18))
    d = ImageDraw.Draw(im)
    d.text((46, 0), title, font=font(), fill=(255, 255, 255))
    for t in (50, 100, 200, 500, 1000, 2000, 5000, 10000):
        y = 18 + int(np.log(fmax / t) / np.log(fmax / fmin) * h)
        d.text((2, y - 8), f"{t if t < 1000 else str(t // 1000) + 'k'}", font=font(), fill=(170, 170, 170))
        d.line((40, y, 44, y), fill=(170, 170, 170))
    dur = len(m) / SR
    step = next(s for s in (0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 60) if dur / s <= 9)
    for k in range(int(dur / step) + 1):
        px = 44 + int(k * step / dur * w)
        d.line((px, h + 18, px, h + 22), fill=(170, 170, 170))
        d.text((px + 2, h + 60), f"{k * step:g}", font=font(), fill=(170, 170, 170))
    e = np.array([np.abs(m[i * hop:(i + 1) * hop]).max() if (i * hop) < len(m) else 0 for i in range(w)])
    ed = np.clip((todb(e) + 60) / 60, 0, 1) * 40
    for i in range(w):
        d.line((44 + i, h + 62, 44 + i, h + 62 - ed[i]), fill=(110, 190, 230))
    return im


def sheet(images, cols, path):
    w = max(i.width for i in images)
    h = max(i.height for i in images)
    rows = -(-len(images) // cols)
    s = Image.new("RGB", (w * cols, h * rows), (18, 18, 22))
    for k, i in enumerate(images):
        s.paste(i, ((k % cols) * w, (k // cols) * h))
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    s.save(path, quality=88)
    return s.size
