"""يفرد جلد موزة مصورة على مستطيل (الطول × الزاوية حول محورها المنحني)، مع نصف قطرها عند كل نقطة.

python fruit_banana.py <مجلد work/props/fruits> <أرقام المجسمات...>   (بعد fruit_dump.py)
"""
import sys

import cv2
import numpy as np
from scipy.ndimage import gaussian_filter, gaussian_filter1d


W = sys.argv[1]
TN, PN = 720, 360


def nearest(D, q, guess=None, half=110):
    """أقرب نقطة على المنحنى. بحث محلي حول تخمين، لأن شجرة البحث بطيئة جداً مع نقاط متساوية البعد."""
    if guess is None:
        c = D[::16]; g = np.empty(len(q), int)
        for s in range(0, len(q), 100000):
            g[s:s + 100000] = ((q[s:s + 100000, None] - c[None]) ** 2).sum(2).argmin(1) * 16
        guess, half = g, 16
    for st in (16, 4, 1) if half > 16 else (4, 1):
        o = np.arange(-(half // st), half // st + 1) * st; best = np.full(len(q), np.inf); b = guess.copy()
        for k in o:
            j = np.clip(guess + k, 0, len(D) - 1); e = ((q - D[j]) ** 2).sum(1); m = e < best; best[m] = e[m]; b[m] = j[m]
        guess, half = b, st
    return guess


def unroll(z, k):
    P, T, U, img = z["P"], z["T"][z["K"] == k], z["U"][z["K"] == k], z["img"].astype(np.float32); h, w = img.shape[:2]
    A = P[T]; area = np.linalg.norm(np.cross(A[:, 1] - A[:, 0], A[:, 2] - A[:, 0]), axis=1); rng = np.random.default_rng(0); n = 1200000
    i = rng.choice(len(T), n, p=area / area.sum()); u1, u2 = np.sqrt(rng.random(n)), rng.random(n); bw = np.stack([1 - u1, u1 * (1 - u2), u1 * u2], 1)
    p = (A[i] * bw[..., None]).sum(1); uv = (U[i] * bw[..., None]).sum(1); col = img[np.clip((uv[:, 1] % 1) * h, 0, h - 1).astype(int), np.clip((uv[:, 0] % 1) * w, 0, w - 1).astype(int)]
    m = p.mean(0); _, _, V = np.linalg.svd((p - m)[::50], full_matrices=False); q = (p - m) @ V.T  # المحوران 0 و1 في مستوى الانحناء، و2 عمودي عليه
    s = q[::20, :2]; sol = np.linalg.lstsq(np.c_[2 * s, np.ones(len(s))], (s ** 2).sum(1), rcond=None)[0]; c = sol[:2]
    a = np.arctan2(q[:, 1] - c[1], q[:, 0] - c[0]); a0 = np.arctan2(-c[1], -c[0]); a = (a - a0 + np.pi) % (2 * np.pi) - np.pi; lo, hi = np.percentile(a, [0.02, 99.98])
    b = np.linspace(lo, hi, 71); mid = []
    for x, y in zip(b[:-1], b[1:]):
        k_ = (a >= x) & (a < y); r = np.hypot(q[k_, 0] - c[0], q[k_, 1] - c[1]); mid.append([(np.percentile(r, 1) + np.percentile(r, 99)) / 2, (x + y) / 2, (np.percentile(q[k_, 2], 1) + np.percentile(q[k_, 2], 99)) / 2])
    mid = np.array(mid); C = np.stack([c[0] + mid[:, 0] * np.cos(mid[:, 1] + a0), c[1] + mid[:, 0] * np.sin(mid[:, 1] + a0), mid[:, 2]], 1)
    for it in range(4):
        C = gaussian_filter1d(C, 2.0, axis=0, mode="nearest"); d0, d1 = C[0] - C[2], C[-1] - C[-3]; C = np.vstack([C[0] + d0 * 1.5, C, C[-1] + d1 * 1.5]); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))]; t = np.linspace(0, L[-1], 1600)
        D = np.stack([np.interp(t, L, C[:, j]) for j in range(3)], 1); D = gaussian_filter1d(D, 12, axis=0, mode="nearest"); j = nearest(D, q); lo, hi = np.percentile(j, [0.03, 99.97]).astype(int); b = np.linspace(lo, hi, 71); C = []
        for x, y in zip(b[:-1], b[1:]):
            k_ = (j >= x) & (j < y); C.append((np.percentile(q[k_], 1, axis=0) + np.percentile(q[k_], 99, axis=0)) / 2 if k_.sum() > 50 else D[int((x + y) / 2)])
        C = np.array(C)
    T_ = np.gradient(D, axis=0); T_ /= np.linalg.norm(T_, axis=1, keepdims=True); up = np.array([0, 0, 1.0]); n1 = np.cross(up, T_); n1 /= np.linalg.norm(n1, axis=1, keepdims=True)
    if (n1[800] @ np.r_[D[800, :2] - c, 0]) < 0:
        n1 = -n1  # نحو الجهة المحدبة
    v = q - D[j]; x, y = (v * n1[j]).sum(1), v[:, 2]; ph = np.arctan2(y, x); r = np.hypot(x, y); tt = (j - lo) / (hi - lo)
    iy = np.clip((tt * TN).astype(int), 0, TN - 1); ix = ((ph / (2 * np.pi) + 0.5) * PN).astype(int) % PN; f = iy * PN + ix; cnt = np.bincount(f, minlength=TN * PN).reshape(TN, PN)
    im = np.dstack([np.bincount(f, weights=col[:, c_], minlength=TN * PN).reshape(TN, PN) for c_ in range(3)]); rad = np.bincount(f, weights=r, minlength=TN * PN).reshape(TN, PN); have = cnt > 0
    im[have] /= cnt[have][:, None]; rad[have] /= cnt[have]; g = gaussian_filter(have.astype(float), 3, mode=("nearest", "wrap")); rs = gaussian_filter(rad, 3, mode=("nearest", "wrap")) / np.maximum(g, 1e-6)
    im = cv2.inpaint(im.clip(0, 255).astype(np.uint8), (~have).astype(np.uint8), 3, cv2.INPAINT_TELEA); length = np.linalg.norm(np.diff(D[lo:hi], axis=0), axis=1).sum()
    # العنق في الأعلى: الطرف الأرفع
    ends = rs[int(TN * 0.06):int(TN * 0.16)].mean(), rs[int(TN * 0.84):int(TN * 0.94)].mean()
    if ends[0] > ends[1]:
        im, rs, T_ = im[::-1], rs[::-1], T_
    ang = np.degrees(np.arccos(np.clip(T_[lo + 60] @ T_[hi - 60], -1, 1))); print("موزة", k, "الطول", round(length, 4), "التغطية %.0f%%" % (have.mean() * 100), "الانحناء", round(ang), "نصف القطر/الطول", (rs.mean(1)[::72] / length).round(3))
    return im.copy(), rs.copy() / length


z = np.load(f"{W}/bananas_dump.npz"); out = {}
for n, k in enumerate(map(int, sys.argv[2:])):
    im, rad = unroll(z, k); out[f"img{n}"], out[f"rad{n}"] = im, rad; cv2.imwrite(f"{W}/banana_cyl_{k}.png", im[..., ::-1])
np.savez(f"{W}/banana_cyl.npz", **out)
