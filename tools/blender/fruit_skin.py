"""يبني كل ثمرة: شبكتها وخامتها ووصفها، من المسح أو من قواعد رياضية.

python fruit_skin.py <مجلد work/props/fruits> <أنواع...>
المخرج لكل نوع: <نوع>.npz و<نوع>_al.png و<نوع>_nm.png و<نوع>.json
"""
import json
import os
import sys

import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, gaussian_filter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fruit_bunch  # noqa: E402
from fruit_disc import N, bilinear, uv_of  # noqa: E402
from fruit_parts import (DIRS, EXTRA, INSIDE, LEAF, STEM, Body, azimuths, blur, finish, flatten, grade, heal, hexlin, latlong, lathe, leaf, lean, lum, merge, noise, paint_bark, paint_leaf, polar, rect_px,  # noqa: E402
                         scan, spots, step, tube, unit)
from weave import lin2srgb, srgb2lin  # noqa: E402

W = sys.argv[1]
D = np.where(DIRS[..., 2:] < 0, DIRS * [1, 1, -1], DIRS)  # خارج القرص مرآة داخله
UP = np.degrees(np.arccos(np.clip(D[..., 1], -1, 1)))  # البعد عن الأعلى
SIDE = np.degrees(np.arccos(np.clip(D[..., 0], -1, 1)))  # البعد عن اليمين
TOWARD = (0, 0.95, 0.15)  # الورقة شفافة قليلاً، فتُضاء من السماء لا من جهة الناظر
MADE = {}


def fruit(f):
    MADE[f.__name__] = f; return f


def membrane(R, bad):
    """يردم منطقة من خريطة نصف القطر بامتداد أملس لما حولها."""
    v = np.isfinite(R) & ~bad; r = np.where(v, np.nan_to_num(R), 0)
    for s in (60, 30, 15, 8, 4):
        r = np.where(v, r, blur(r, s, v if s == 60 else None))
    return r


def relief(c, s, amp):
    """ارتفاع دقيق من تفاوت اللون."""
    l = np.log(np.maximum(lum(c), 1e-3)); return amp * np.clip(l - blur(l, s), -0.6, 0.6)


def pit_mesh():
    """شبكة للتفاحتين: صفوف وأعمدة أكثر حول حفرة العنق."""
    return polar(azimuths(72, 1.6, 20), (90, 84, 76, 64, 49, 32, 15), (1, 1, 1, 2, 2, 4, 8), ((90, 83, 70, 52, 32, 14), (1, 1, 2, 2, 4, 8)))


@fruit
def apple():
    R, c, ax = scan(W, "apple"); near = UP < 15
    R = membrane(R, (UP < 9) | (near & (R > 0.86)) | (UP > 136)); R = blur(R, 9)
    c = heal(c, (UP < 7.5) | (UP > 156), 9)
    c = flatten(c, 120, 0.45); base = UP > 150; k = (step(140, 172, UP) * 0.55)[..., None]
    c = grade(c, "#c72a28", 0.85, 0.95); q = np.clip(lum(c) / max(np.median(lum(c)[base & INSIDE]), 1e-3), 0.55, 1.25)[..., None]; c = c * (1 - k) + hexlin("#b23a22") * q ** 0.5 * k; c[..., 2] = np.minimum(c[..., 2], 0.075 * c[..., 0] + 0.15 * c[..., 1])
    a = np.arctan2(D[..., 0], np.maximum(D[..., 2], 1e-6)); ray = np.stack([np.cos(a) * 3, np.sin(a) * 3, UP / 60], -1); k = np.clip(0.42 + 0.34 * noise(ray, 2.6, 41, 3), 0, 1) * step(46, 12, UP) * 0.62; k = k[..., None]; c = c * (1 - k) + hexlin("#dba03c") * k
    pit = step(17, 5, UP)[..., None]; c = c * (1 - 0.62 * pit) + hexlin("#6b5a24") * 0.10 * pit
    b = Body(R, ax / ax[0] * [1, 1.13, 1])
    h = np.zeros((N, N)); al = c; paint_bark(al, h)
    top = b.pos(np.array([[0, 1.0, 0]]))[0]
    parts = [b.part(*pit_mesh()), tube([top - [0, 0.05, 0], top + [0.01, 0.14, 0], top + [0.04, 0.28, 0.02], top + [0.11, 0.41, 0.03]], [0.034, 0.028, 0.026, 0.030, 0.046], 6, STEM)]
    return dict(al=al, h=h, nm=0, parts=parts, body=b, rough=0.36, tilt=17, label=(0, -0.06, 0.74, 0.42), stem=[0.11, top[1] + 0.41, 0.03], source="Poly Haven food_apple_01")


@fruit
def greenApple():
    R, c, ax = scan(W, "greenApple"); near = UP < 18
    R = membrane(R, (UP < 9) | (near & (R > 0.9)) | (UP > 158)); R = blur(R, 9)
    l = lum(c); fine = np.clip(l / np.maximum(blur(l, 14), 1e-3), 0.75, 1.3)
    n1, n2 = noise(D, 1.6, 3), noise(D * [1, 0.25, 1], 7, 5); a = D[..., 1]
    t = np.clip(0.42 + 0.16 * n1 + 0.10 * n2 + 0.22 * a, 0, 1)[..., None]
    c = hexlin("#76a626") * (1 - t) + hexlin("#a5c845") * t
    dist, i = spots(D, 1100, 9); r = np.random.default_rng(2).uniform(0.005, 0.012, 1100)[i]; dot = np.exp(-(dist / r) ** 2)[..., None] * 0.5
    c = c * (1 - dot) + hexlin("#dbe59a") * dot; c = c * (fine ** 0.8)[..., None]
    c = heal(c, (UP < 10) | (UP > 166), 9); pit = step(17, 5, UP)[..., None]; c = c * (1 - 0.62 * pit) + hexlin("#7d6a30") * 0.12 * pit; k = (step(160, 174, UP) * 0.6)[..., None]; c = c * (1 - k) + hexlin("#7c8a34") * 0.7 * k
    b = Body(R, ax / ax[0]); h = np.zeros((N, N)); paint_bark(c, h, "#4b3a22", "#80643c"); paint_leaf(c, h, "#5d8c30")
    top = b.pos(np.array([[0, 1.0, 0]]))[0]
    parts = [b.part(*pit_mesh()), tube([top - [0, 0.05, 0], top + [-0.01, 0.14, 0], top + [-0.04, 0.28, 0.02], top + [-0.11, 0.41, 0.03]], [0.034, 0.028, 0.026, 0.030, 0.044], 6, STEM),
             leaf(top + [-0.02, 0.20, 0.01], [0.86, 0.50, 0.12], [-0.42, 0.72, 0.55], 0.72, 0.17, -0.22, LEAF, face=TOWARD)]
    return dict(al=c, h=h, nm=0, parts=parts, body=b, rough=0.38, tilt=15, label=(0, -0.06, 0.74, 0.42), stem=[-0.11, top[1] + 0.41, 0.03], source="Eydeet Apple")


@fruit
def orange():
    _, c, _ = scan(W, "orange")
    R = 1 + 0.010 * noise(D, 1.7, 3, 2) - 0.045 * np.exp(-(UP / 9) ** 2) - 0.02 * np.exp(-((180 - UP) / 8) ** 2) + 0.012 * np.exp(-((UP - 17) / 7) ** 2)
    c = flatten(c, 60, 0.9); l = lum(c); dev = np.abs(np.log(np.maximum(l, 1e-3) / np.maximum(blur(l, 26), 1e-3))); g = c[..., 1] / np.maximum(c[..., 0], 1e-3); dg = np.abs(np.log(g / np.maximum(blur(g, 30), 1e-3)))
    c = heal(c, (dev > 0.20) | (dg > 0.16) | (UP < 13) | (UP > 174), 9); low = blur(c, 34); c = c / np.maximum(low, 1e-3) * np.median(low[INSIDE], axis=0); c = grade(c, "#fa9a1c", 1.0, 0.7)
    n = noise(D, 1.4, 21); c = c * np.stack([1 + 0.02 * n, 1 + 0.07 * n, 1 + 0.05 * n], -1)
    dist, _ = spots(D, 5200, 5); pore = np.exp(-(dist / 0.0125) ** 2); c = c * (1 - 0.13 * pore)[..., None]
    h = -0.0040 * pore + 0.0009 * noise(D, 14, 8, 2)
    rays = np.cos(9 * np.arctan2(D[..., 0], D[..., 2])) * np.exp(-((UP - 13) / 7) ** 2); h = h + 0.006 * rays; c = c * (1 + 0.05 * rays)[..., None]
    b = Body(R, [1, 0.955, 1]); paint_bark(c, h, "#4d4a28", "#7f7a45", "#a59a64"); paint_leaf(c, h, "#4f842d"); star(c, h, "#6b7f35", "#8f9a55")
    top = b.pos(np.array([[0, 1.0, 0]]))[0]
    parts = [b.part(*polar(azimuths(72, 0.3))), calyx(b, 13.0, 0.012), tube([top - [0, 0.02, 0], top + [0, 0.07, 0], top + [0.02, 0.15, 0.01]], [0.050, 0.036, 0.040], 6, STEM),
             leaf(top + [0.01, 0.07, 0.01], [0.82, 0.50, 0.14], [-0.45, 0.74, 0.5], 0.84, 0.21, -0.30, LEAF, face=TOWARD)]
    return dict(al=c, h=h, nm=512, parts=parts, body=b, rough=0.5, tilt=17, label=(0, -0.05, 0.74, 0.42), stem=[0.02, top[1] + 0.15, 0.01], source="Meerschaum Mandarin Orange")


def star(al, hm, a, b):
    """كأس صغير خشن في مكان القطعة الإضافية."""
    ys, xs, (u, v) = rect_px(EXTRA); r = np.random.default_rng(3); f = gaussian_filter(r.standard_normal(u.shape), 2.2); f /= f.std()
    al[ys, xs] = (hexlin(a) * (1 - u[..., None]) + hexlin(b) * u[..., None]) * (1 + 0.16 * f)[..., None]; hm[ys, xs] = 0.003 * f


def calyx(b, deg, lift, points=5):
    """نجمة خماسية ملتصقة بأعلى الثمرة."""
    k = points * 2; a = np.arange(k) / k * 2 * np.pi + 0.3; e = np.radians(np.where(np.arange(k) % 2, deg * 0.55, deg)); d = np.stack([np.sin(e) * np.cos(a), np.cos(e), np.sin(e) * np.sin(a)], 1); d = np.vstack([d, [[0, 1, 0]]])
    n = b.normal(d); P = b.pos(d) + n * lift; P[-1] += [0, lift, 0]; F = np.stack([np.arange(k), np.full(k, k), (np.arange(k) + 1) % k], 1); x0, y0, x1, y1 = EXTRA
    s = np.degrees(np.arccos(np.clip(d[:, 1], -1, 1))) / deg; UV = np.stack([x0 + (x1 - x0) * (0.1 + 0.8 * s), y0 + (y1 - y0) * (0.5 + 0.35 * np.sin(np.r_[a, 0]))], 1)
    nf = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); F = F if nf[:, 1].sum() > 0 else F[:, ::-1]
    return P, unit(n * 0.6 + [0, 0.4, 0]), F, UV


@fruit
def pomegranate():
    R, c, ax = scan(W, "pomegranate"); R = membrane(R, UP < 15); R = R + 0.05 * np.exp(-(UP / 17) ** 2); R = blur(R, 12)
    c = flatten(c, 90, 0.75); g = c[..., 1] / np.maximum(c[..., 0], 1e-3); c = heal(c, (UP < 12), 9)
    rust = np.clip((g - blur(g, 5)) * 0 + (g - 0.22) / 0.30, 0, 1)[..., None] * 0.55; c = c * (1 - rust) + hexlin("#b8432f") * (lum(c) / np.median(lum(c)[INSIDE]))[..., None] ** 0.7 * rust
    c = grade(c, "#c22d30", 0.9, 0.85); w = step(26, 8, UP)[..., None] * 0.55; c = c * (1 - w) + hexlin("#c9663c") * w
    b = Body(R, ax / ax[0] * [1, 1, 1]); h = relief(c, 8, 0.004); crown_skin(c, h)
    top = b.pos(np.array([[0, 1.0, 0]]))[0]; parts = [b.part(*polar(azimuths(72, 0.4))), crown(top)]
    return dict(al=c, h=h, nm=512, parts=parts, body=b, rough=0.46, tilt=10, label=(0, -0.06, 0.74, 0.42), stem=[0, top[1] + 0.24, 0], source="Poly Haven food_pomegranate_01")


def crown_skin(al, hm):
    ys, xs, (u, v) = rect_px((STEM[0], STEM[1], LEAF[2], STEM[3])); r = np.random.default_rng(5); f = gaussian_filter(r.standard_normal(u.shape), (3, 7)); f /= f.std()
    k = step(0.25, 0.95, u)[..., None]; al[ys, xs] = (hexlin("#a83a2c") * (1 - k) + hexlin("#bf7a48") * k) * (1 + 0.08 * f)[..., None] * (1 - 0.35 * step(0.12, 0.0, u))[..., None]; hm[ys, xs] = 0.0015 * f


def crown(top, lobes=6):
    """تاج الرمان: أنبوب قصير يتفتح إلى فصوص مدببة، وله باطن داكن."""
    k = lobes * 4; a = np.arange(k + 1) / k * 2 * np.pi; tip = np.abs(((np.arange(k + 1) / 4) % 1) - 0.5) * 2; x0, y0, x1, y1 = STEM[0], STEM[1], LEAF[2], STEM[3]; P, N_, UV = [], [], []
    rows = [(0.0, 0.270, -0.075, 0), (0.35, 0.185, 0.03, 0), (0.60, 0.190, 0.10, 0), (1.0, 0.0, 0.0, 1)]
    for s, r, y, end in rows:
        rr = np.where(end, 0.20 + 0.13 * tip, r); yy = np.where(end, 0.12 + 0.15 * tip, y); P.append(np.stack([rr * np.cos(a), top[1] + yy, rr * np.sin(a)], 1)); N_.append(np.stack([np.cos(a), np.full(k + 1, 0.15 - 0.4 * end), np.sin(a)], 1)); UV.append(np.stack([np.full(k + 1, x0 + (x1 - x0) * s), y0 + (y1 - y0) * (0.04 + 0.92 * a / (2 * np.pi))], 1))
    n = k + 1; i = (np.arange(3)[:, None] * n + np.arange(k)).ravel(); F = np.vstack([np.stack([i, i + n + 1, i + 1], 1), np.stack([i, i + n, i + n + 1], 1)]); P, N_, UV = np.vstack(P), unit(np.vstack(N_)), np.vstack(UV)
    # الباطن: صف الفصوص نفسه ينزل إلى قاع داكن
    m = len(P); up = P[-n:]; P = np.vstack([P, up, [[0, top[1] + 0.03, 0]]]); N_ = np.vstack([N_, unit(np.stack([-np.cos(a), np.full(n, 0.8), -np.sin(a)], 1)), [[0, 1, 0]]]); UV = np.vstack([UV, np.stack([np.full(n, x0 + (x1 - x0) * 0.9), UV[:n, 1]], 1), [[x0 + 0.004, (y0 + y1) / 2]]])
    j = np.arange(k); F = np.vstack([F, np.stack([m + j, np.full(k, m + n), m + j + 1], 1)]); return P, N_, F, UV


@fruit
def mango():
    R, c, ax = scan(W, "mango"); R = blur(membrane(R, SIDE < 6), 12); c = heal(c, SIDE < 6, 9); c = flatten(c, 130, 0.35); g = noise(D, 1.3, 12)
    c = grade(c, "#eb9a2e", 0.85, 1.05); w = np.clip(0.10 + 0.25 * step(120, 175, SIDE) + 0.08 * g, 0, 0.5)[..., None]; c = c * (1 - w) + hexlin("#ccc040") * w * 1.05
    b = Body(R, np.array([1.1, 1.1 * ax[1] / ax[0] * 0.98, 1.1 * ax[2] / ax[0]])); h = np.zeros((N, N)); paint_bark(c, h)
    e = b.pos(np.array([[1.0, 0.06, 0]]))[0]; parts = [b.part(*polar(azimuths(72))), tube([e - [0.05, 0, 0], e + [0.04, 0.01, 0], e + [0.11, 0.03, 0]], [0.05, 0.036, 0.040], 6, STEM)]
    return dict(al=c, h=h, nm=0, parts=parts, body=b, rough=0.42, label=(-0.02, -0.02, 0.84, 0.41), stem=None, source="STUDIO DUCKBILL Mango")


@fruit
def lemon():
    R, c, ax = scan(W, "lemon"); R = blur(R, 13); c = flatten(c, 70, 0.9); c = heal(c, (SIDE > 171) | (SIDE < 4), 8); l = lum(c); c = heal(c, np.abs(np.log(l / blur(l, 22))) > 0.16, 7)
    c = grade(c, "#fccb2f", 0.8, 0.35); n = noise(D, 1.5, 31); c = c * np.stack([1 + 0.01 * n, 1 + 0.035 * n, 1 + 0.08 * n], -1); w = (step(16, 2, SIDE) * 0.22 + step(168, 178, SIDE) * 0.5)[..., None]; c = c * (1 - w) + hexlin("#a8ae35") * w
    dist, _ = spots(D, 3800, 7); pit = np.exp(-(dist / 0.017) ** 2); h = -0.0050 * pit + 0.0024 * noise(D, 9, 14, 3); c = c * (1 - 0.07 * pit)[..., None]
    b = Body(R, np.array([1.1, 1.1 * 0.735, 1.1 * 0.735])); paint_bark(c, h, "#5a5a2c", "#8d8a4c", "#b0a468"); paint_leaf(c, h, "#558a2e")
    e = b.pos(np.array([[-1.0, 0.02, 0]]))[0]; parts = [b.part(*polar(azimuths(72))), tube([e + [0.05, 0, 0], e - [0.05, -0.01, 0], e - [0.12, -0.04, 0]], [0.055, 0.036, 0.038], 6, STEM), leaf(e + [-0.05, 0.01, 0.01], [0.34, 0.92, 0.20], [-0.60, 0.10, 0.75], 0.76, 0.19, -0.24, LEAF, face=TOWARD)]
    return dict(al=c, h=h, nm=512, parts=parts, body=b, rough=0.44, label=(0, 0, 0.80, 0.39), stem=None, source="Poly Haven lemon")


@fruit
def watermelon():
    R, c, ax = scan(W, "watermelonB"); R = blur(R, 20); c = flatten(c, 170, 0.5); g = c[..., 1] / np.maximum(c[..., 0], 1e-3); m = np.median(lum(c)[INSIDE])
    l = lum(c); t = step(0.35, 1.5, l / m)[..., None]; fine = np.clip(l / np.maximum(blur(l, 5), 1e-4), 0.6, 1.5)[..., None] ** 0.8; n = noise(D, 2.2, 6)[..., None]
    c = (hexlin("#23552a") * (1 - t) + hexlin("#93bd4a") * t) * fine * (1 + 0.07 * n)
    b = Body(R, np.array([1.1, 1.1 * 0.90, 1.1 * 0.90])); h = np.zeros((N, N)); paint_bark(c, h, "#5a5b2e", "#8f8d50", "#a79b62")
    e = b.pos(np.array([[1.0, 0.03, 0]]))[0]; parts = [b.part(*polar(azimuths(72))), tube([e - [0.05, 0, 0], e + [0.05, 0.02, 0], e + [0.11, 0.10, 0.01], e + [0.09, 0.20, 0.03]], [0.062, 0.036, 0.030, 0.030, 0.036], 6, STEM)]
    return dict(al=c, h=h, nm=0, parts=parts, body=b, rough=0.40, label=(0, 0, 0.90, 0.44), stem=None, source="Lassi Kaukonen Watermelon")


@fruit
def melon():
    R, c, ax = scan(W, "melonB"); R = blur(R, 16); c = heal(c, (UP < 7) | (UP > 170), 9); l = lum(c); low = blur(l, 7); net = np.clip(np.log(np.maximum(l, 1e-3) / low), -0.5, 0.5)
    bad = binary_dilation(gaussian_filter((net < -0.45).astype(float), 2) > 0.5, iterations=4); c = heal(c, bad, 9); l = lum(c); net = np.clip(np.log(np.maximum(l, 1e-3) / blur(l, 7)), -0.5, 0.5)
    n = noise(D, 1.6, 9)[..., None]; k = step(-0.16, 0.20, net)[..., None]; gw = np.clip(0.45 + 0.35 * n, 0, 1); skin = (hexlin("#cfa24a") * (1 - gw) + hexlin("#a9ab4e") * gw) * (1 + 0.06 * n); rope = hexlin("#f8e7ae") * (1 + 0.05 * n)
    c = skin * (1 - k) + rope * k; p = np.degrees(np.arctan2(D[..., 0], np.maximum(D[..., 2], 1e-6))); seam = np.abs(((p + 18) % 36) - 18); s = np.exp(-(seam / 2.6) ** 2) * step(6, 20, UP) * step(174, 160, UP); c = c * (1 - 0.62 * s[..., None]) + hexlin("#7f9440") * 0.62 * s[..., None]
    h = 0.015 * gaussian_filter(k[..., 0], 1.0) - 0.016 * s
    b = Body(R * (1 - 0.012 * np.exp(-(seam / 4) ** 2) * step(8, 30, UP) * step(172, 150, UP)), np.array([1.1, 1.0, 1.06])); paint_bark(c, h, "#7d7446", "#aaa06c", "#c0b27e")
    top = b.pos(np.array([[0, 1.0, 0]]))[0]; parts = [b.part(*polar(azimuths(72))), tube([top - [0, 0.04, 0], top + [0, 0.05, 0], top + [0.04, 0.15, 0], top + [0.12, 0.21, 0]], [0.10, 0.056, 0.048, 0.050, 0.058], 6, STEM)]
    return dict(al=c, h=h, nm=512, parts=parts, body=b, rough=0.66, tilt=13, label=(0, -0.02, 0.88, 0.43), stem=[0.12, top[1] + 0.21, 0], source="ramus.kaulitzke Cantaloupe Melon")


# مواضع أخاديد اليقطين بالدرجات: رقم الضلع يزيد واحداً بين أخدودين
GAP = [-90, -77, -48, -17, 14, 46, 75, 90]
RIB = [-3, -2.5, -1.5, -0.5, 0.5, 1.5, 2.5, 3]


@fruit
def pumpkin():
    prof = lathe([(0.0, -0.74), (0.24, -0.79), (0.55, -0.80), (0.86, -0.64), (1.05, -0.32), (1.10, 0.0), (1.06, 0.31), (0.88, 0.62), (0.58, 0.80), (0.28, 0.80), (0.0, 0.62)])
    _, src, _ = scan(W, "pumpkin"); l = lum(src); fine = np.clip(l / np.maximum(blur(l, 16), 1e-3), 0.8, 1.2)
    ph = np.arctan2(D[..., 0], np.maximum(D[..., 2], 1e-6)); el = np.arcsin(np.clip(D[..., 1], -1, 1)); wob = 0.02 * noise(D, 1.5, 3, 2); u = np.interp(np.degrees(ph + wob * np.cos(el)), GAP, RIB); q = np.abs(np.cos(np.pi * u)); rib = q ** 0.62; pole = np.cos(el) ** 0.35
    R = prof(el) * (1 - (0.092 + 0.018 * np.sin(2.3 * u + 1)) * (1 - rib) * np.clip(pole * 1.15, 0, 1))
    groove = np.exp(-(q / 0.20) ** 2); n1, n2 = noise(D, 1.4, 8), noise(D * [1, 0.22, 1], 11, 15, 3); c = hexlin("#f78e22") * np.stack([1 + 0.03 * n1, 1 + 0.10 * n1 + 0.06 * n2, 1 + 0.08 * n1], -1)
    c = c * (1 + 0.10 * (rib - 0.7))[..., None]; w = (0.55 * groove)[..., None]; c = c * (1 - w) + hexlin("#b9540f") * w; c = c * (fine ** 0.7)[..., None]
    dist, i = spots(D, 1400, 4); r = np.random.default_rng(5).uniform(0.004, 0.011, 1400)[i]; dot = (0.35 * np.exp(-(dist / r) ** 2))[..., None]; c = c * (1 - dot) + hexlin("#f0b868") * dot
    pit = step(17, 5, UP)[..., None]; c = c * (1 - 0.45 * pit)
    b = Body(R, [1, 1, 1]); h = 0.004 * noise(D * [1, 0.5, 1], 6, 17, 3) + 0.05 * (rib - blur(rib, 40)) * 0.4; stem_skin(c, h)
    top = b.pos(np.array([[0, 1.0, 0]]))[0]; ridge = lambda a, t: 0.16 * np.cos(5 * a) * (1 - 0.4 * t)
    cols = np.radians(np.interp(np.arange(-12, 13) / 4, RIB, GAP)); cols = np.concatenate([cols, np.pi - cols[-3:0:-2]])
    parts = [b.part(*latlong(0, (72, 61, 51, 42, 33, 24, 14, 4, -6, -16, -26, -36, -47, -59, -73), cols)), tube([top - [0, 0.05, 0], top + [0, 0.16, 0], top + [0.04, 0.34, 0.02], top + [0.17, 0.48, 0.04]], [0.215, 0.125, 0.100, 0.100, 0.125], 10, STEM, ridge=ridge)]
    return dict(al=c, h=h, nm=512, parts=parts, body=b, rough=0.52, tilt=13, label=(0, -0.05, 0.90, 0.44), stem=[0.17, top[1] + 0.48, 0.04], source="نموذج مبني، وتفاصيل من Meerschaum Pumpkin")


def stem_skin(al, hm):
    ys, xs, (u, v) = rect_px(STEM); r = np.random.default_rng(6); g = gaussian_filter(r.standard_normal(u.shape), (1.4, 16)); g /= g.std(); f = gaussian_filter(r.standard_normal(u.shape), 2.0); f /= f.std(); s = 0.5 + 0.5 * np.cos(5 * np.pi * (v + 1))
    c = (hexlin("#5f6b2e") * (1 - s[..., None]) + hexlin("#8d8f4d") * s[..., None]) * (1 + 0.15 * g + 0.08 * f)[..., None]; e = step(0.925, 0.94, u)[..., None]; al[ys, xs] = c * (1 - e) + hexlin("#8f8150") * e; hm[ys, xs] = 0.004 * g


@fruit
def pear():
    # الحبيبات والبقع من الصورة (الجزء النظيف منها)، واللون العام مبني، لأن أسفل الثمرة في الصورة مغطى بالظل
    im = srgb2lin(np.load(f"{W}/pear_cyl.npz")["img"][96:520, 30:1070] / 255.0); l = lum(im); low = cv2.GaussianBlur(l, (0, 0), 26, borderType=cv2.BORDER_REFLECT); r = l / low; bad = cv2.dilate((r < 0.66).astype(np.uint8), np.ones((9, 9), np.uint8))
    s = cv2.inpaint((lin2srgb(im) * 255).astype(np.uint8), bad, 6, cv2.INPAINT_TELEA); im = srgb2lin(s / 255.0); soft = np.dstack([cv2.GaussianBlur(im[..., k], (0, 0), 26, borderType=cv2.BORDER_REFLECT) for k in range(3)]); fine = np.clip(im / soft, 0.55, 1.5); H_, W_ = fine.shape[:2]
    prof = lathe([(0.0, -0.88), (0.20, -0.955), (0.50, -0.88), (0.735, -0.63), (0.80, -0.34), (0.745, -0.05), (0.60, 0.22), (0.455, 0.46), (0.36, 0.66), (0.25, 0.82), (0.10, 0.895), (0.0, 0.885)])
    el = np.arcsin(np.clip(D[..., 1], -1, 1)); R = prof(el) * (1 + 0.010 * noise(D, 1.6, 2, 2)); P = D * R[..., None]; tri = lambda x: np.abs((x + 1) % 2 - 1)
    u, v = tri(np.arctan2(P[..., 0], np.maximum(P[..., 2], 1e-6)) / np.pi * 0.86 + 0.5 + 0.04 * P[..., 1]), tri((0.885 - P[..., 1]) * 0.98); g = bilinear(fine, u * (W_ - 1), v * (H_ - 1))
    n1, n2 = noise(D, 1.5, 2), noise(D * [1, 0.7, 1], 4.5, 7); k = step(-1.4, 1.4, n1)[..., None]; c = hexlin("#ddd24a") * (1 - k) + hexlin("#c3c944") * k; y = P[..., 1]
    k = (np.clip(step(-0.2, 1.1, P[..., 0] * 0.9 + 0.25 * y + 0.25 * n1), 0, 1) * 0.24)[..., None]; c = c * (1 - k) + hexlin("#d99a35") * k  # خد دافئ
    k = np.clip(step(0.55, 0.92, y) * 0.42 + step(-0.72, -0.96, y) * 0.35 + 0.14 * step(0.5, 1.8, n2), 0, 0.6)[..., None]; c = c * (1 - k) + hexlin("#a5813a") * k
    dist, i = spots(D, 1500, 12); r = np.random.default_rng(3).uniform(0.004, 0.010, 1500)[i]; dot = (np.exp(-(dist / r) ** 2) * 0.42)[..., None]; c = c * (1 - dot) + hexlin("#7d6a2c") * dot; c = c * np.clip(g, 0.6, 1.4) ** 0.75
    bend = lambda p: np.stack([p[..., 0] + 0.075 * step(-0.1, 1.0, p[..., 1]) ** 1.2, p[..., 1], p[..., 2]], -1)
    b = Body(R, [1, 1, 1], bend); h = np.zeros((N, N)); paint_bark(c, h, "#4b3822", "#7d6038"); top = b.pos(np.array([[0, 1.0, 0]]))[0]
    parts = [b.part(*polar(azimuths(72, 1.2, 24))), tube([top - [0.0, 0.04, 0], top + [0.01, 0.10, 0], top + [0.05, 0.22, 0.01], top + [0.12, 0.31, 0.02]], [0.050, 0.034, 0.030, 0.033, 0.045], 6, STEM)]
    return dict(al=c, h=h, nm=0, parts=parts, body=b, rough=0.5, label=(0, -0.36, 0.64, 0.37), stem=[top[0] + 0.12, top[1] + 0.31, 0.02], source="Lassi Kaukonen Pears in a basket")

LUM_ = np.array([0.2126, 0.7152, 0.0722])
PINE_C, PINE = np.array([0, -0.33, 0]), np.array([0.60, 0.74, 0.60])


@fruit
def pineapple():
    R, c, ax = scan(W, "pineappleB"); bad = ~np.isfinite(R) | (UP < 13); med = np.nanmedian(R); R = np.where(bad, med, R); c = heal(c, bad, 9)
    # القاع المقطوع والأعلى تحت التاج لا يؤخذ لونهما: تُضغط زاوية الارتفاع نحو الوسط
    el = np.degrees(np.arcsin(np.clip(D[..., 1], -1, 1))); s = np.abs(el) / 90; k = np.where(el < 0, 0.42, 0.22); e2 = np.radians(np.sign(el) * 90 * (s - k * s ** 3)); az = np.arctan2(D[..., 0], np.maximum(D[..., 2], 1e-6))
    d2 = np.stack([np.cos(e2) * np.sin(az), np.sin(e2), np.cos(e2) * np.cos(az)], -1); uv = uv_of(d2) * N - 0.5
    # قرب القاع تتقارب خطوط الطول فتتمدد الحراشف إلى أشعة. فتُؤخذ من وسط الثمرة بعرضها الطبيعي، ثم قرص القطع في الأسفل
    e3 = np.radians(np.clip(el + 32, -42, 0)); a3 = az * np.cos(np.radians(el)) / np.cos(e3); uv3 = uv_of(np.stack([np.cos(e3) * np.sin(a3), np.sin(e3), np.cos(e3) * np.cos(a3)], -1)) * N - 0.5; k = step(-38, -44, el)
    f = np.clip(R - blur(R, 26), -0.06, 0.05); det = bilinear(f, uv[..., 0], uv[..., 1]) * (1 - k) + bilinear(f, uv3[..., 0], uv3[..., 1]) * k; c = bilinear(c, uv[..., 0], uv[..., 1]) * (1 - k)[..., None] + bilinear(c, uv3[..., 0], uv3[..., 1]) * k[..., None]
    c = flatten(c, 100, 0.8)
    # أخضر الحراشف يميل إلى الذهبي كما في الصورة المرجعية
    g = np.clip((c[..., 1] / np.maximum(c[..., 0], 1e-3) - 0.75) / 0.9, 0, 1)[..., None]; c = grade(c, "#d39a36", 0.82, 0.85); c = c * (1 - 0.55 * g) + hexlin("#958a28") * (lum(c) / np.median(lum(c)[INSIDE]))[..., None] ** 0.8 * 0.55 * g
    c = c * (1 + 2.2 * det)[..., None]
    cut = (el + 90) / 20; fib = noise(np.stack([np.cos(az) * 5, np.sin(az) * 5, cut * 1.3], -1), 2.2, 17, 3); q = np.clip(cut, 0, 1)[..., None] ** 1.6; disc = (hexlin("#b8935a") * (1 - q) + hexlin("#6d4c2a") * q) * (1 + 0.30 * fib)[..., None]
    c = c * (1 - 0.5 * np.exp(-((cut - 1.1) / 0.22) ** 2))[..., None]; k = step(1.12, 0.98, cut); c = c * (1 - k)[..., None] + disc * k[..., None]; det = det * (1 - k) + 0.02 * fib * k
    prof = lathe([(0.0, -1.0), (0.45, -0.985), (0.80, -0.82), (0.97, -0.42), (1.0, 0.0), (0.95, 0.42), (0.78, 0.78), (0.48, 0.95), (0.0, 0.98)]); b0 = Body(prof(np.arcsin(np.clip(D[..., 1], -1, 1))) + 0.6 * blur(det, 5), PINE); b0.warp = lambda p: p + PINE_C
    h = 0.55 * det; blade_skin(c, h); parts = [b0.part(*latlong(36, (70, 55, 41, 28, 14, 0, -14, -28, -41, -54, -67)))] + blades(PINE_C + [0, PINE[1] * 0.93, 0])
    return dict(al=c, h=h, nm=512, parts=parts, body=b0, rough=0.58, half=[0.60, 1.05, 0.60], label=(0, -0.33, 0.76, 0.37), tagZ=0.40, stem=[0, 1.1, 0], source="Lassi Kaukonen Pineapple")


def blade_skin(al, hm):
    rect = (STEM[0], STEM[1], EXTRA[2], STEM[3]); ys, xs, (u, v) = rect_px(rect); r = np.random.default_rng(8); g = gaussian_filter(r.standard_normal(u.shape), (1.0, 40)); g /= g.std(); f = gaussian_filter(r.standard_normal(u.shape), 6); f /= f.std()
    k = step(0.0, 0.38, u)[..., None]; c = (hexlin("#8fa35a") * (1 - k) + hexlin("#4f7f4a") * k) * (1 + 0.10 * g + 0.07 * f)[..., None]; m = np.exp(-(v / 0.22) ** 2)[..., None] * 0.18; c = c * (1 + m); e = (step(0.80, 1.0, np.abs(v)) * 0.35)[..., None]; c = c * (1 - e) + hexlin("#8fa07a") * e
    t = step(0.93, 1.0, u)[..., None] * 0.6; c = c * (1 - t) + hexlin("#9a7d4e") * t; al[ys, xs] = c * (0.42 + 0.58 * step(0.0, 0.30, u))[..., None]; hm[ys, xs] = 0.004 * g - 0.006 * np.exp(-(v / 0.15) ** 2)


def blades(base):
    """تاج الأناناس: نصال في لوالب، القصيرة في الخارج والطويلة في الوسط."""
    out = []; rect = (STEM[0], STEM[1], EXTRA[2], STEM[3]); r = np.random.default_rng(11); n = 38; shp = lambda s: (1 - s ** 2.2) * (0.75 + 0.5 * s * (1 - s) * 2)
    for i in range(n):
        t = i / (n - 1); a = i * 2.39996 + 0.4; tilt = np.radians(74 - 62 * t ** 0.8 + r.uniform(-5, 5)); L = 0.36 + 0.40 * t ** 0.7 + r.uniform(-0.03, 0.03); rr = 0.17 * (1 - t) + 0.02; hd = np.array([np.cos(a), 0, np.sin(a)])
        along = hd * np.sin(tilt) + np.array([0, 1, 0]) * np.cos(tilt); up = np.array([0, 1, 0]) * np.sin(tilt) - hd * np.cos(tilt); out.append(leaf(base + hd * rr + [0, 0.10 * t - 0.02, 0], along, up, L, 0.128 - 0.040 * t, -0.42 * (1 - t) - 0.10, rect, (0, 0.3, 0.62, 1), 0.55, shp, face=(0, 0.45, 0.10)))
    return out


def label_colour(al, b, label, tilt=0):
    x, y, w, h = label; X, Y = np.meshgrid(np.linspace(-w, w, 40), np.linspace(-h, h, 24)); g = np.stack(np.meshgrid(np.linspace(-1.2, 1.2, 160), np.linspace(1.2, -1.2, 160)), -1); d = unit(np.dstack([g, np.sqrt(np.clip(1.44 - (g ** 2).sum(-1), 0.01, None))])).reshape(-1, 3)
    p = lean(b.pos(d), tilt); m = (np.abs(p[:, 0] - x) < w) & (np.abs(p[:, 1] - y) < h); uv = uv_of(d[m]) * N - 0.5; return bilinear(al, uv[:, 0], uv[:, 1]).mean(0)


def save(kind, r):
    if r.get("flat"):  # العنب والموز: خامتهما ليست قرصاً
        al, nm, P, N_, F, UV, C = r["al"], None, r["P"], r["N"], r["F"], r["UV"], r["C"]; nb = 0; Q = P; r["colour"] = np.median(al[: N // 2, : N // 2], axis=(0, 1))
    else:
        al, nm = finish(r["al"], r["h"], r["nm"]); P, N_, F, UV, C = merge(r["parts"]); nb = len(r["parts"][0][0]); Q = r["parts"][0][0]
    if r.get("tilt"):
        P, N_, Q = (lean(v, r["tilt"]) for v in (P, N_, Q)); r["stem"] = lean(np.array(r["stem"], float), r["tilt"])
    Image.fromarray((lin2srgb(al) * 255 + 0.5).clip(0, 255).astype(np.uint8)).save(f"{W}/{kind}_al.png")
    if nm is not None:
        Image.fromarray(((nm * 0.5 + 0.5) * 255 + 0.5).clip(0, 255).astype(np.uint8)).save(f"{W}/{kind}_nm.png")
    np.savez(f"{W}/{kind}.npz", P=P, N=N_, F=F, UV=UV, C=C, rough=r["rough"], nm=nm is not None, vc=bool(C.min() < 0.999))
    half = r.get("half") or [float(np.abs(Q[:, 0]).max()), float(-Q[:, 1].min()), float(np.abs(Q[:, 2]).max())]; col = r["colour"] if "colour" in r else label_colour(al, r["body"], r["label"], r.get("tilt", 0)); f = lambda v: round(float(v), 4)

    j = dict(half=[f(v) for v in half], label=dict(zip("xywh", map(f, r["label"]))), color="#%02x%02x%02x" % tuple(int(v) for v in (lin2srgb(col) * 255).clip(0, 255)), stem=[f(v) for v in (r["stem"] if r["stem"] is not None else [0, half[1], 0])], tris=len(F), source=r["source"])
    if "tagZ" in r:
        j["tagZ"] = r["tagZ"]
    json.dump(j, open(f"{W}/{kind}.json", "w", encoding="utf-8"), ensure_ascii=False)
    print(kind, "tris", len(F), "verts", len(P), "body verts", nb, "x %.2f..%.2f y %.2f..%.2f z %.2f..%.2f" % (*np.stack([P.min(0), P.max(0)], 1).ravel(),), j["color"])


MADE["banana"] = lambda: fruit_bunch.banana(W)
MADE["grapes"] = lambda: fruit_bunch.grapes(W)

if __name__ == "__main__":
    for k in sys.argv[2:]:
        save(k, MADE[k]())
