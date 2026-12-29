"""يستخرج جلد كمثرى واحدة من مجسم الكمثرى في السلة: خامة أسطوانية (ارتفاع × زاوية) ومنحنى نصف القطر.

python fruit_pear.py <مجلد work/props/fruits>   (بعد fruit_dump.py)
"""
import sys

import cv2
import numpy as np
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

W = sys.argv[1]
H_, W_, SPAN = 900, 1100, np.radians(105)


def main():
    z = np.load(f"{W}/pears_dump.npz"); P, T, U, img = z["P"], z["T"], z["U"], z["img"].astype(np.float32)
    h, w = img.shape[:2]
    tex = lambda uv: img[np.clip((uv[:, 1] % 1) * h, 0, h - 1).astype(int), np.clip((uv[:, 0] % 1) * w, 0, w - 1).astype(int)]
    r, g, b = tex(U.mean(1)).T
    green = np.nonzero((g > r * 0.86) & (g > b * 1.25))[0]
    k = np.round(P / np.ptp(P, axis=0).max() * 20000).astype(int); _, inv = np.unique(k, axis=0, return_inverse=True); G = inv.ravel()[T[green]]; n = G.max() + 1
    e = np.vstack([G[:, [0, 1]], G[:, [1, 2]]]); _, lab = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)), directed=False)
    # الكمثرى الأمامية اليسرى: قطعة واحدة ظاهرة كلها من الأعلى
    cen = P[T[green]].mean(1); lf = lab[G[:, 0]]; u, c = np.unique(lf, return_counts=True)
    best = min(u[c > 5000], key=lambda i: np.linalg.norm(cen[lf == i].mean(0) - np.array([-0.338, -0.272, 0.684])))
    seed = green[lf == best]
    ax = np.array([-0.88, 0.30, 0.38]); ax /= np.linalg.norm(ax)
    # تُضاف الأجزاء البنية المتصلة بها داخل غلافها، لأن قناع اللون الأخضر يُسقطها
    q = P[T].mean(1); mu = P[T[seed]].reshape(-1, 3).mean(0)
    for _ in range(3):
        f = np.array([0, 0, 1.0]); f -= ax * (f @ ax); f /= np.linalg.norm(f); s = np.cross(ax, f)  # f نحو الأعلى، وs جانباً
        Q = P[T[seed]].reshape(-1, 3) - mu; a, x, y = Q @ ax, Q @ s, Q @ f
        lo, hi = np.percentile(a, [0.2, 99.8]); ts = np.linspace(lo, hi, 60); C, R = [], []
        for t in ts:
            m = np.abs(a - t) < (hi - lo) / 50
            if m.sum() < 60:
                C.append([np.nan] * 2); R.append(np.nan); continue
            A = np.c_[2 * x[m], 2 * y[m], np.ones(m.sum())]; sol = np.linalg.lstsq(A, x[m] ** 2 + y[m] ** 2, rcond=None)[0]
            C.append(sol[:2]); R.append(np.sqrt(max(sol[2] + sol[0] ** 2 + sol[1] ** 2, 0)))
        C, R = np.array(C), np.array(R); ok = np.isfinite(R) & (R < 0.4)
        # يُقوَّم المحور على مراكز الدوائر
        pts = mu + ts[ok][:, None] * ax + C[ok][:, :1] * s + C[ok][:, 1:] * f; mid = (ts[ok] > lo + 0.15 * (hi - lo)) & (ts[ok] < hi - 0.1 * (hi - lo))
        m0 = pts[mid].mean(0); d = np.linalg.svd(pts[mid] - m0)[2][0]; ax = d * np.sign(d @ ax); mu = m0
    f = np.array([0, 0, 1.0]); f -= ax * (f @ ax); f /= np.linalg.norm(f); s = np.cross(ax, f)
    Q = P[T[seed]].reshape(-1, 3) - mu; a, x, y = Q @ ax, Q @ s, Q @ f; lo, hi = np.percentile(a, [0.05, 99.95])
    bins = np.linspace(lo, hi, 61); rr = np.hypot(x, y); prof = np.array([np.percentile(rr[(a >= p) & (a < q_)], 60) if ((a >= p) & (a < q_)).sum() > 20 else np.nan for p, q_ in zip(bins[:-1], bins[1:])])
    prof = np.interp(np.arange(60), np.nonzero(np.isfinite(prof))[0], prof[np.isfinite(prof)]); tc = (bins[1:] + bins[:-1]) / 2
    # كل ما يقع قرب الغلاف من أي لون
    C = q - mu; ca, cr = C @ ax, np.hypot(C @ s, C @ f)
    near = np.nonzero((ca > lo - 0.02) & (ca < hi + 0.02) & (np.abs(cr / np.interp(ca, tc, prof) - 1) < 0.16) & (C @ f > -0.35 * np.interp(ca, tc, prof)))[0]
    # نثر نقاط كثيفة على السطح وجمعها في الخامة الأسطوانية
    A3 = P[T[near]]; area = np.linalg.norm(np.cross(A3[:, 1] - A3[:, 0], A3[:, 2] - A3[:, 0]), axis=1); rng = np.random.default_rng(0)
    buf = np.zeros((H_, W_, 3)); cnt = np.zeros((H_, W_)); rad = np.zeros((H_, W_))
    for _ in range(6):
        i = rng.choice(len(near), 1500000, p=area / area.sum()); u1, u2 = np.sqrt(rng.random(len(i))), rng.random(len(i)); bw = np.stack([1 - u1, u1 * (1 - u2), u1 * u2], 1)
        p = (A3[i] * bw[..., None]).sum(1) - mu; col = tex((U[near][i] * bw[..., None]).sum(1))
        pa, px, py = p @ ax, p @ s, p @ f; ph = np.arctan2(px, py)
        iy = ((hi - pa) / (hi - lo) * H_).astype(int); ix = ((ph / SPAN * 0.5 + 0.5) * W_).astype(int); m = (iy >= 0) & (iy < H_) & (ix >= 0) & (ix < W_)
        for c_ in range(3):
            buf[..., c_] += np.bincount(iy[m] * W_ + ix[m], weights=col[m, c_], minlength=H_ * W_).reshape(H_, W_)
        cnt += np.bincount(iy[m] * W_ + ix[m], minlength=H_ * W_).reshape(H_, W_); rad += np.bincount(iy[m] * W_ + ix[m], weights=np.hypot(px, py)[m], minlength=H_ * W_).reshape(H_, W_)
    have = cnt > 0; im = np.zeros((H_, W_, 3), np.uint8); im[have] = (buf[have] / cnt[have][:, None]).clip(0, 255)
    cv2.imwrite(f"{W}/pear_cyl_raw.png", im[..., ::-1])
    np.savez(f"{W}/pear_cyl.npz", img=im, have=have, rad=np.where(have, rad / np.maximum(cnt, 1), np.nan), prof=prof / (hi - lo), span=SPAN)
    print("محور", ax.round(2), "الطول", round(hi - lo, 3), "نصف القطر/الطول", (prof / (hi - lo))[::6].round(3), "التغطية %.0f%%" % (have.mean() * 100))


main()
