"""يقيس أصوات اللعبة بعد فك ضغطها، كما تصل إلى أذن اللاعب، ويرسم أطيافها في work/audio.

  python tools/audio/check.py

LUFS   جهارة أعلى 400 جزء من الألف بعد كسب المحرك
جوال   الجهارة نفسها بعد إسقاط ما تحت 500 هرتز، كسماعة جوال صغيرة
هبوط   الزمن من الذروة إلى أن ينخفض الصوت 20 ديسيبل
تشابه  أعلى ارتباط بين تنويعين من الاسم نفسه: 1 يعني أنهما متطابقان
يخرج برمز 1 إن خالف شيء الحدود.
"""
import json
import os
import sys

import numpy as np
from scipy.signal import fftconvolve

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import SR, attack_decay, centroid, dominant, filt, load, loudness, momentary, sheet, spec_image, todb, true_peak  # noqa: E402
from make import CEILING, OUT, ROOT, SFX, dual, replaced  # noqa: E402

bad = []


def need(ok, text):
    if not ok:
        bad.append(text)


def likeness(a, b):
    c = fftconvolve(a[:, 0], b[::-1, 0])
    return float(np.abs(c).max() / np.sqrt((a ** 2).sum() * (b ** 2).sum()))


def sounds(index):
    x = load(os.path.join(OUT, "sfx.mp3"), mono=True)
    head = np.abs(x[: int(0.2 * SR), 0])
    shift = np.argmax(head > head.max() / 2) / SR - index["sync"]
    need(abs(shift) < 0.001, "نبضة المزامنة في غير موضعها")
    print(f"{'الصوت':12s} {'عدد':>4s} {'مدة':>5s} {'LUFS':>6s} {'هدف':>6s} {'جوال':>6s} {'ذروة':>6s} {'صعود':>5s} {'هبوط':>5s} {'مركز':>6s} {'غالب':>6s} {'DC':>7s} {'تشابه':>6s}")
    images = []
    for name, s in index["sounds"].items():
        ys = [x[int((a + shift) * SR) : int((a + shift + d) * SR)] * s["gain"] for a, d in s["at"]]
        steps = s.get("steps", 1)
        for k in range(steps):
            g = ys[k * len(ys) // steps : (k + 1) * len(ys) // steps]
            label = name + (f" {k + 1}/{steps}" if steps > 1 else "")
            lufs = [momentary(dual(y)) for y in g]
            peak = max(np.abs(y).max() for y in g)
            ad = np.mean([attack_decay(y) for y in g], 0)
            like = max([likeness(a, b) for i, a in enumerate(g) for b in g[:i]] or [0])
            dc = max(abs(y.mean()) for y in g)
            phone = np.mean([momentary(dual(filt(y, "high", 500))) for y in g])
            print(
                f"{label:14s} {len(g):3d} {np.mean([len(y) for y in g]) / SR:6.2f} {np.mean(lufs):6.1f} {SFX[name][2]:6.1f} {phone:6.1f} {todb(peak):6.1f}"
                f" {ad[0]:5.0f} {ad[1]:5.0f} {np.mean([centroid(y) for y in g]):6.0f} {np.median([dominant(y) for y in g]):6.0f} {dc:7.5f} {like:6.2f}"
            )
            need(abs(np.mean(lufs) - SFX[name][2]) < 1.5, f"جهارة {label}")
            need(peak < CEILING * 1.2, f"ذروة {label}")
            need(dc < 0.01 * peak, f"انحراف ثابت في {label}")
            need(like < 0.95 or len(g) == 1, f"تنويعات {label} متشابهة")
            need(len(g) >= 3 or name in ("go", "end"), f"تنويعات {label} قليلة")
            for i, y in enumerate(g):
                images.append(spec_image(y, f"{label} #{i + 1}  {len(y) / SR:.2f}s  {lufs[i]:.1f} LUFS  {centroid(y):.0f} Hz", w=300, h=170))
    half = len(images) // 2
    sheet(images[:half], 7, os.path.join(ROOT, "work", "audio", "sheet-1.jpg"))
    sheet(images[half:], 7, os.path.join(ROOT, "work", "audio", "sheet-2.jpg"))


def loop(name, m):
    """يحاكي تكرار المحرك مع تأخيرات مختلفة لفك الضغط، ويقارن موضع الوصل بما حوله."""
    if replaced(name, m["period"]):
        print(f"\n{name}: ملف بديل، يكرره المحرك كله ويضبط قوته على الأصل، فلا تُفحص وصلته")
        return []
    x = load(os.path.join(OUT, f"{name}.mp3"))
    g = m["gain"]
    p = int(m["period"] * SR)
    body = x[int(m["pad"] * SR) :][:p] * g
    short = [loudness(body[i : i + 3 * SR], gate=False, block=2.9) for i in range(0, p - 3 * SR, SR)]
    phone = loudness(filt(body, "high", 500))
    peak = todb(true_peak(body))
    print(
        f"\n{name}: {len(x) / SR:.2f} ث، {loudness(body):.1f} LUFS، جوال {phone:.1f}، مدى 3 ثوانٍ {min(short):.1f} إلى {max(short):.1f}، ذروة {peak:.1f} dBTP،"
        f" DC {np.abs(body.mean(0)).max():.5f}، مركز {centroid(body):.0f} هرتز، ترابط الأذنين {np.corrcoef(body.T)[0, 1]:.2f}"
    )
    images = [spec_image(body, name, w=900, h=230)]
    for late in (0, 1105, 1105 + 1152, 4096):  # عينات صمت يضيفها فك الضغط في أول الملف
        y = np.vstack([np.zeros((late, 2)), x])
        a = int(m["pad"] * SR)
        seam = np.vstack([y[a + p - SR : a + p], y[a : a + SR]])  # ما يُسمع قبل الوصلة وبعدها
        k = SR // 20
        true = y[a + p : a + p + k]  # الامتداد الطبيعي بلا وصل
        error = todb(np.sqrt(((seam[SR : SR + k] - true) ** 2).mean() / max((true ** 2).mean(), (y[a : a + p] ** 2).mean())))
        jump = np.abs(seam[SR] - seam[SR - 1]).max() / np.quantile(np.abs(np.diff(y[a : a + p], axis=0)).max(1), 0.999)
        print(f"  تأخير {late:4d} عينة: فرق الوصلة عن الامتداد الطبيعي {error:6.1f} dB تحت مستوى الحلقة، والقفزة {jump:.2f} من أكبر حركة معتادة")
        need(error < -6 and jump < 1, f"وصلة {name} عند تأخير {late}")
        if late == 1105:
            images.append(spec_image(seam, f"{name}: الوصلة في الوسط", w=900, h=230))
    return images


def main():
    index = json.load(open(os.path.join(OUT, "sfx.json"), encoding="utf-8"))
    sounds(index)
    sheet(loop("ambience", index["ambience"]) + loop("rhythm", index["rhythm"]), 2, os.path.join(ROOT, "work", "audio", "sheet-3.jpg"))
    size = {f: os.path.getsize(os.path.join(OUT, f)) / 1024 for f in sorted(os.listdir(OUT))}
    print("\n" + "، ".join(f"{k} {v:.0f}" for k, v in size.items()), f"= {sum(size.values()):.0f} KB")
    need(sum(size.values()) <= 1150, "الحجم فوق 1150 كيلوبايت")
    print("\n".join(["", "مخالفات:"] + bad) if bad else "\nكل الحدود محققة")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
