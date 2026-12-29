"""خامة اليدين النهائية خارج Blender: لون الجلد وتفاصيله، وقماش الكم، وملء الفراغ حول الجزر.

python basket_finish.py <مجلد work/props/basket>
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, distance_transform_edt, gaussian_filter, median_filter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from basket_hands import folds  # noqa: E402
from weave import lin2srgb, normal_map, srgb2lin  # noqa: E402

SKIN = np.array([234, 168, 131])  # سمرة دافئة. أفتح من لون الصورة لأن عارض اللعبة يغمّق الدرجات الوسطى
LINEN = np.array([222, 205, 172])
LUM = np.array([0.2126, 0.7152, 0.0722])


def raster(UV, n, attr=None):
    """قناع ما تغطيه المثلثات، ومعه قيمة attr لكل بكسل إن أُعطيت."""
    m = np.zeros((n, n), bool)
    out = np.zeros((n, n, attr.shape[-1])) if attr is not None else None
    for k, t in enumerate(UV * n):
        x0, y0 = np.maximum(np.floor(t.min(0)).astype(int) - 1, 0); x1, y1 = np.minimum(np.ceil(t.max(0)).astype(int) + 1, n)
        if x1 <= x0 or y1 <= y0:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        a, b, c = t
        den = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(den) < 1e-9:
            continue
        w1 = ((X - a[0]) * (c[1] - a[1]) - (Y - a[1]) * (c[0] - a[0])) / den
        w2 = ((b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])) / den
        w0 = 1 - w1 - w2
        ok = (w0 >= -1e-3) & (w1 >= -1e-3) & (w2 >= -1e-3)
        m[y0:y1, x0:x1] |= ok
        if out is not None:
            v = w0[..., None] * attr[k, 0] + w1[..., None] * attr[k, 1] + w2[..., None] * attr[k, 2]
            out[y0:y1, x0:x1][ok] = v[ok]
    return (m, out) if attr is not None else m


def fill(img, mask):
    idx = distance_transform_edt(~mask, return_distances=False, return_indices=True)
    return img[idx[0], idx[1]]


def noise(shape, sy, sx, seed):
    r = np.random.default_rng(seed).standard_normal(shape)
    r = gaussian_filter(r, (sy, sx), mode="wrap")
    return r / r.std()


def hairs(n, mask, info, seed=11):
    """شعيرات قصيرة على ظهر الكف والساعد، مائلة قليلاً عن اتجاه الذراع. info: امتداد الذراع، والاتجاه في الخامة، والكثافة، والجهة."""
    D, gx, gy, px, side = (info[..., k] for k in range(5))
    r = np.random.default_rng(seed)
    want = mask * np.clip((D + 0.075) / 0.06, 0, 1) * np.clip((side + 0.25) / 0.5, 0, 1) * (px / 2000) ** 2
    ys, xs = np.nonzero(want > 0); p = want[ys, xs]; k = r.choice(len(ys), 5200, p=p / p.sum())
    x = xs[k] + r.random(len(k)); y = ys[k] + r.random(len(k))
    L = r.uniform(0.006, 0.013, len(k)); a = r.uniform(0.25, 1.0, len(k)); tilt = r.normal(0.35, 0.28, len(k)); curl = r.normal(0, 0.5, len(k))
    buf = np.zeros((n, n))
    for s in np.linspace(0, 1, 34):
        i, j = np.clip(y.astype(int), 0, n - 1), np.clip(x.astype(int), 0, n - 1)
        ok = mask[i, j]
        dx, dy = gx[i, j], gy[i, j]; th = tilt + curl * s; c, sn = np.cos(th), np.sin(th)
        x = x + (dx * c - dy * sn) * L * px[i, j] / 34; y = y + (dx * sn + dy * c) * L * px[i, j] / 34
        fx, fy = x - np.floor(x), y - np.floor(y); xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
        w = a * (1 - s) ** 0.5 * ok * 34 ** -1 * 34 / np.maximum(L * px[i, j], 4) * 1.1
        for ox, oy, q in ((0, 0, (1 - fx) * (1 - fy)), (1, 0, fx * (1 - fy)), (0, 1, (1 - fx) * fy), (1, 1, fx * fy)):
            X, Y = np.clip(xi + ox, 0, n - 1), np.clip(yi + oy, 0, n - 1); np.add.at(buf, (Y, X), w * q * L * px[i, j] / 34)
    return np.clip(buf, 0, 1)


def broad(img, mask, UV, F, nv, it=45):
    """اللون العريض محسوباً على سطح المجسم نفسه لا في الخامة، فلا يختلف على جانبي الدرز."""
    n = img.shape[0]; w = gaussian_filter(mask.astype(float), 5) + 1e-6
    b = np.dstack([gaussian_filter(np.where(mask, img[..., k], 0), 5) / w for k in range(3)])
    q = np.clip((UV * n).astype(int), 0, n - 1); s = b[q[..., 1], q[..., 0]].reshape(-1, 3); f = F.ravel()
    cnt = np.maximum(np.bincount(f, minlength=nv), 1); v = np.stack([np.bincount(f, weights=s[:, k], minlength=nv) / cnt for k in range(3)], 1)
    e = np.vstack([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); e = np.vstack([e, e[:, ::-1]]); deg = np.maximum(np.bincount(e[:, 0], minlength=nv), 1)
    for _ in range(it):
        v = 0.4 * v + 0.6 * np.stack([np.bincount(e[:, 0], weights=v[e[:, 1], k], minlength=nv) / deg for k in range(3)], 1)
    return fill(raster(UV, n, v[F])[1], mask)


def skin(al, nm, mask, info, UV, F, nv):
    n = al.shape[0]
    inner = ~binary_dilation(~mask, iterations=1)
    c = fill(srgb2lin(al), inner)
    # خدوش سوداء قصيرة تركها التوليد
    lum = c @ LUM
    med = np.dstack([median_filter(c[..., k], 13) for k in range(3)]); ml = med @ LUM
    bad = binary_dilation(lum < ml * 0.80, iterations=2) & (ml > 0.18)
    w = gaussian_filter(bad.astype(float), 1.0)[..., None].clip(0, 1); c = c * (1 - w) + med * w
    # إبراز الثنيات والشعيرات الموجودة أصلاً في الجلد
    for s, k in ((2.0, 0.9), (7.0, 0.55)):
        lum = c @ LUM; b = gaussian_filter(lum, s)
        c = c * np.clip(1 + k * (lum - b) / np.maximum(b, 0.03), 0.6, 1.4)[..., None]
    lum = c @ LUM
    m = np.median(c[inner & (lum > 0.15)], axis=0); t = srgb2lin(SKIN / 255)
    l = lum / (m @ LUM); ch = (c / m) / np.maximum(l, 1e-4)[..., None]
    out = t * np.power(np.clip(l, 0.02, 3), 0.94)[..., None] * np.power(np.clip(ch, 0.2, 4), 0.62)
    # المصدر يحمل ظلالاً واسعة من صورته، فيُسوّى اللون العريض ويبقى الدقيق
    lo = broad(out, mask, UV, F, nv); med_ = np.median(out[inner], axis=0)
    out = out * np.clip(np.power(med_ / np.maximum(lo, 1e-4), 0.78), 0.8, 1.4)
    calm = np.clip(distance_transform_edt(mask) / 18, 0, 1)  # التبقّع يخفت عند الدرز
    # تبقّع طبيعي خفيف: حمرة هنا وصفرة هناك، ومسام دقيقة
    red = noise((n, n), 26, 26, 1) * 0.6 + noise((n, n), 9, 9, 2) * 0.4
    tone = noise((n, n), 40, 40, 3) * 0.5 + noise((n, n), 13, 13, 4) * 0.5
    pore = noise((n, n), 1.1, 1.1, 5)
    red, tone = red * calm, tone * calm
    out = out * (1 + 0.040 * tone + 0.040 * pore)[..., None] * np.stack([1 + 0.015 * red, 1 - 0.045 * red, 1 - 0.040 * red], -1)
    # ظفر الإبهام: وردي أدكن من الجلد حوله، وله حد خفيف، فلا يبيضّ تحت ضوء السماء
    Y, X = np.mgrid[0:n, 0:n] / n * 1024; q = np.hypot((X - 117) / 21, (Y - 230) / 29); k = np.clip((1.12 - q) / 0.24, 0, 1)[..., None]; edge = np.exp(-((q - 1.04) / 0.10) ** 2)[..., None]
    out = out * (1 - k * np.array([0.12, 0.27, 0.30])) * (1 - 0.22 * edge)
    hair = hairs(n, mask, info)
    out = out * (1 - 0.50 * hair)[..., None]
    # الاتجاهات: تقوية ما خُبز، وتحبيب جلد دقيق
    v = fill(nm, inner) / 127.5 - 1
    hp = v[..., :2] - np.dstack([gaussian_filter(v[..., k], 14) for k in range(2)])
    v[..., :2] = v[..., :2] + 0.8 * np.clip(hp, -0.25, 0.25)
    # أوتار الساعد في المصدر حادة تلمع خطوطاً، وحواف الجزر فيها اتجاهات شاذة
    arm = np.clip((fill(info, mask)[..., 0] + 0.03) / 0.06, 0, 1); v[..., :2] *= (1 - 0.55 * arm)[..., None]
    m2 = np.maximum(np.hypot(v[..., 0], v[..., 1]), 1e-6); v[..., :2] *= (0.55 * np.tanh(m2 / 0.55) / m2)[..., None]
    bump = noise((n, n), 1.3, 1.3, 7) * 0.5 + noise((n, n), 2.6, 1.5, 8) * 0.5
    g = normal_map(bump, 1.0, 0.13, (True, True)); v[..., :2] += g[..., :2]
    v[..., 2] = np.sqrt(np.clip(1 - (v[..., :2] ** 2).sum(-1), 0.05, 1)); v /= np.linalg.norm(v, axis=2, keepdims=True)
    print("متوسط الجلد", (lin2srgb(np.median(c[inner], axis=0)) * 255).round(), "→", (lin2srgb(np.median(out[inner], axis=0)) * 255).round(), "| بكسلات منظفة", int(bad.sum()))
    return out, v


def cloth(ST, steps, px):
    """كتان مطوي: خيوط، وتموجات، وظل تحت كل طية. ST: زاوية وامتداد بالمتر."""
    th, s = ST[..., 0], ST[..., 1]
    n = th.shape[0]
    rng = np.random.default_rng(3)
    A = gaussian_filter(rng.standard_normal((1024, 1024)), (0.7, 16), mode="wrap"); A /= A.std()
    pick = lambda u, v: A[np.mod((u).astype(int), 1024), np.mod((v).astype(int), 1024)]
    warp = pick(th * 900, s * 1500); weft = pick(s * 1700 + 300, th * 700)
    big = folds(th, s)
    # تجعدات أحدّ من الشكل: قمم ضيقة
    a = 2 * np.pi * th
    cre = 1 - np.abs(np.sin(1.5 * np.sin(2 * a + 1.3) + 21 * s + 0.8 * np.sin(3 * a))) ** 0.7
    cre = cre * (0.35 + 0.65 * np.clip(np.sin(a * 1.0 + 4 * s + 1.0), 0, 1))
    body = np.clip((s - steps[8]) / 0.03, 0, 1)
    h = 0.0011 * big + 0.0016 * cre * body + 0.00005 * (warp + weft)
    dark = np.ones_like(s)
    # ظل عند حافتي الطيتين ودرزتهما
    for e, wd, k in ((steps[1], 0.0025, 0.35), (steps[5], 0.006, 0.55), (steps[8], 0.007, 0.50)):
        dark *= 1 - k * np.exp(-((s - e) / wd) ** 2)
    for e in (steps[2] + 0.004, steps[6] + 0.005):
        dark *= 1 - 0.16 * np.exp(-((s - e) / 0.0011) ** 2) * (0.6 + 0.4 * np.sign(np.sin(th * 2 * np.pi * 90)))
    occ = np.clip(1 - 0.10 * np.clip(-big, 0, 1.5) - 0.16 * (1 - cre) * body, 0.6, 1)
    c = srgb2lin(LINEN / 255) * ((1 + 0.045 * warp + 0.055 * weft + 0.03 * big) * dark * occ)[..., None]
    return c, normal_map(h, px, 1.0, (False, False))


def main():
    d = sys.argv[1]
    z = np.load(f"{d}/arm_low.npz"); k = int(z["skin"]); UV = z["UV"]
    al = np.asarray(Image.open(f"{d}/skin_albedo_raw.png").convert("RGB")).astype(float) / 255
    nm = np.asarray(Image.open(f"{d}/skin_normal.png").convert("RGB")).astype(float)
    n = al.shape[0]
    mask = raster(UV[:k], n)
    # اتجاه الذراع داخل الخامة لكل مثلث، وكثافة البكسل، ومدى ميله إلى الخارج
    F = z["F"][:k]; P3 = z["P"][F]; T = UV[:k] * n; DD = z["D"][F]
    e1, e2 = T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]; d1, d2 = DD[:, 1] - DD[:, 0], DD[:, 2] - DD[:, 0]
    det = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]; det = np.where(np.abs(det) < 1e-9, 1e-9, det)
    gx = (d1 * e2[:, 1] - d2 * e1[:, 1]) / det; gy = (d2 * e1[:, 0] - d1 * e2[:, 0]) / det; g = np.maximum(np.hypot(gx, gy), 1e-9)
    dens = np.sqrt(np.abs(det) / np.maximum(np.linalg.norm(np.cross(P3[:, 1] - P3[:, 0], P3[:, 2] - P3[:, 0]), axis=1), 1e-12))
    N3 = z["N"][F]; side = N3 @ np.array([-0.85, 0.5, -0.15])
    per = lambda a: np.repeat(a[:, None], 3, 1)
    _, info = raster(UV[:k], n, np.stack([DD, per(gx / g), per(gy / g), per(dens), side], -1))
    c, v = skin(al, nm, mask, info, UV[:k], F, len(z["P"]))
    cm, ST = raster(UV[k:], n, z["ST"][k:])
    P = z["P"][z["F"][k:]]; a3 = np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1).sum() / 2
    u = UV[k:] * n; a2 = np.abs((u[:, 1, 0] - u[:, 0, 0]) * (u[:, 2, 1] - u[:, 0, 1]) - (u[:, 1, 1] - u[:, 0, 1]) * (u[:, 2, 0] - u[:, 0, 0])).sum() / 2
    # امتداد خارج الجزيرة بضع بكسلات حتى لا يظهر الدرز
    ST = fill(ST, cm); near = binary_dilation(cm, iterations=9) & ~mask
    cc, cv = cloth(ST, np.load(f"{d}/sleeve.npz")["steps"], np.sqrt(a2 / a3))
    zone = near | cm
    c[zone] = cc[zone]; v[zone] = cv[zone]
    Image.fromarray((lin2srgb(c) * 255 + 0.5).clip(0, 255).astype(np.uint8)).save(f"{d}/skin_albedo.png")
    Image.fromarray(((v * 0.5 + 0.5) * 255 + 0.5).clip(0, 255).astype(np.uint8)).save(f"{d}/skin_normal_f.png")
    print("الكم %.0f بكسل/م، تغطية الجلد %.0f%% والكم %.0f%%" % (np.sqrt(a2 / a3), mask.mean() * 100, cm.mean() * 100))


if __name__ == "__main__":
    main()
