"""قطع الثمار: أجسام على شبكة منتظمة، وأعناق وأوراق، وأدوات تلوين الخامة. numpy فقط."""
import cv2
import numpy as np
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

from fruit_disc import N, STRIP, bilinear, disc_dirs, fold, uv_of
from weave import lin2srgb, normal_map, srgb2lin

LUM = np.array([0.2126, 0.7152, 0.0722])
# أماكن العنق والورقة وقطعة إضافية في الشريط السفلي: يسار، أعلى، يمين، أسفل
STEM = (0.020, 0.908, 0.235, 0.986)
LEAF = (0.262, 0.904, 0.640, 0.990)
EXTRA = (0.668, 0.908, 0.980, 0.986)
DIRS, INSIDE = disc_dirs(N)
lum = lambda c: c @ LUM
hexlin = lambda s: srgb2lin(np.array([int(s[i:i + 2], 16) for i in (1, 3, 5)]) / 255)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- الشكل

class Body:
    """سطح = الاتجاه × أنصاف الأبعاد × نصف القطر في خريطة القرص، ثم انحناء اختياري."""

    def __init__(self, R, ax, warp=None):
        self.R, self.ax, self.warp = fold(np.asarray(R, float)), np.asarray(ax, float), warp

    def pos(self, d):
        d = unit(d); uv = uv_of(d) * N - 0.5; p = d * self.ax * bilinear(self.R, uv[..., 0], uv[..., 1])[..., None]
        return self.warp(p) if self.warp else p

    def normal(self, d, e=0.02):
        d = unit(d); a = np.where(np.abs(d[..., :1]) < 0.8, [[1.0, 0, 0]], [[0, 1.0, 0]]); t = unit(np.cross(d, a)); b = np.cross(d, t)
        n = np.cross(self.pos(d + e * t) - self.pos(d - e * t), self.pos(d + e * b) - self.pos(d - e * b))
        return unit(n * np.sign((n * d).sum(-1, keepdims=True)))

    def part(self, d, F):
        return self.pos(d), self.normal(d), F, uv_of(d)


def azimuths(M, dense=0.0, width=28):
    """زوايا الحافة. dense يزيد الرؤوس قرب الأعلى."""
    t = np.linspace(0, 360, 3601); w = 1 + dense * np.exp(-(((t - 90 + 180) % 360 - 180) / width) ** 2)
    c = np.concatenate([[0], np.cumsum((w[1:] + w[:-1]) / 2)]); a = np.interp(np.arange(M) / M * c[-1], c, t)
    return np.radians(a)


def polar(az, th=(90, 81, 71, 59, 45, 30, 15), div=(1, 1, 1, 2, 2, 4, 8), back=((90, 76, 58, 38, 18), (1, 2, 2, 4, 8))):
    """شبكة قطبها نحو الناظر. الحافة مشتركة بين النصفين فلا درز، والخلف أخف لأنه لا يُرى إلا من بعيد."""
    D, F, rings = [], [], {}
    for side, (th, div) in ((1, (th, div)), (-1, back)):
        R = []
        for t, k in zip(np.radians(th), div):
            if t > 1.57 and side == -1:
                R.append(rings[0]); continue
            a = az[::k]; R.append(np.arange(len(a)) + len(D)); D += list(np.stack([np.sin(t) * np.cos(a), np.sin(t) * np.sin(a), np.full(len(a), side * np.cos(t))], 1))
        rings[0] = R[0]; c = len(D); D.append([0, 0, side]); f = []
        for o, i in zip(R[:-1], R[1:]):
            n = len(i); j = np.arange(n); q = (j + 1) % n
            if len(o) == n:
                f += [np.stack([o[j], o[q], i[q]], 1), np.stack([o[j], i[q], i[j]], 1)]
            else:
                a, b, e = o[2 * j], o[2 * j + 1], o[(2 * j + 2) % len(o)]; f += [np.stack([a, b, i[j]], 1), np.stack([b, i[q], i[j]], 1), np.stack([b, e, i[q]], 1)]
        r = R[-1]; f.append(np.stack([r, np.roll(r, -1), np.full(len(r), c)], 1)); f = np.vstack(f); F.append(f if side == 1 else f[:, ::-1])
    D = np.array(D, float); D[rings[0], 2] = 0
    return D, np.vstack(F)


def latlong(M, el, ph=None):
    """شبكة طولية حول المحور الرأسي. el زوايا الصفوف من الأعلى بلا القطبين، وph زوايا الأعمدة إن لم تتساوَ."""
    ph = 2 * np.pi * np.arange(M) / M if ph is None else np.asarray(ph); M = len(ph); D = [[0, 1, 0]]; F = []
    for e in np.radians(el):
        D += list(np.stack([np.cos(e) * np.sin(ph), np.full(M, np.sin(e)), np.cos(e) * np.cos(ph)], 1))
    D.append([0, -1, 0]); D = np.array(D, float); D[np.abs(D) < 1e-9] = 0; j = np.arange(M); q = (j + 1) % M
    F.append(np.stack([np.zeros(M, int), 1 + j, 1 + q], 1))
    for r in range(len(el) - 1):
        a, b = 1 + r * M, 1 + (r + 1) * M; F += [np.stack([a + j, b + j, b + q], 1), np.stack([a + j, b + q, a + q], 1)]
    a = 1 + (len(el) - 1) * M; F.append(np.stack([a + j, np.full(M, len(D) - 1), a + q], 1))
    return D, np.vstack(F)


def lathe(pts):
    """من نقاط (نصف عرض، ارتفاع) من الأسفل إلى الأعلى إلى نصف القطر بحسب زاوية الارتفاع."""
    p = np.array(pts, float); s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    q = CubicSpline(s, p)(np.linspace(0, s[-1], 800)); e = np.arctan2(q[:, 1], np.maximum(q[:, 0], 0)); o = np.argsort(e)
    return lambda el: np.interp(el, e[o], np.hypot(q[:, 0], q[:, 1])[o])


def tube(path, radii, seg, rect, cap=True, ridge=None):
    """أنبوب على مسار. rect مكانه في الخامة: العرض على طوله، والارتفاع حوله."""
    path = CubicSpline(np.linspace(0, 1, len(path)), np.array(path, float))(np.linspace(0, 1, len(radii))); K = len(path)
    T = unit(np.gradient(path, axis=0)); u = unit(np.cross(T[0], [0.3, 0.1, 1.0])); P, N_, UV = [], [], []
    for k in range(K):
        u = unit(u - T[k] * (u @ T[k])); w = np.cross(T[k], u); a = np.linspace(0, 2 * np.pi, seg + 1); r = radii[k] * (1 + (ridge(a, k / (K - 1)) if ridge else 0))
        n = np.cos(a)[:, None] * u + np.sin(a)[:, None] * w; P.append(path[k] + n * np.reshape(r, (-1, 1)) if np.ndim(r) else path[k] + n * r); N_.append(n)
        UV.append(np.stack([np.full(seg + 1, rect[0] + (rect[2] - rect[0]) * k / (K - 1) * (0.92 if cap else 1)), rect[1] + (rect[3] - rect[1]) * a / (2 * np.pi)], 1))
    k, j = np.meshgrid(np.arange(K - 1), np.arange(seg), indexing="ij"); i = (k * (seg + 1) + j).ravel(); d = seg + 1
    F = np.vstack([np.stack([i, i + 1, i + 1 + d], 1), np.stack([i, i + 1 + d, i + d], 1)])
    P, N_, UV = np.vstack(P), np.vstack(N_), np.vstack(UV)
    if cap:
        b = len(P); e = P[-(seg + 1):-1]; P = np.vstack([P, e, path[-1:] + T[-1] * radii[-1] * 0.15]); N_ = np.vstack([N_, np.tile(T[-1], (seg + 1, 1))])
        cx, cy = rect[2] - 0.03 * (rect[2] - rect[0]), (rect[1] + rect[3]) / 2; a = np.linspace(0, 2 * np.pi, seg + 1)[:-1]; s = 0.02 * (rect[2] - rect[0])
        UV = np.vstack([UV, np.stack([cx + s * np.cos(a), cy + s * np.sin(a)], 1), [[cx, cy]]]); j = np.arange(seg)
        F = np.vstack([F, np.stack([b + j, b + (j + 1) % seg, np.full(seg, b + seg)], 1)])
    return P, N_, F, UV


def leaf(base, along, up, L, W, bend, rect, rows=(0, 0.1, 0.26, 0.45, 0.65, 0.84, 1), vee=0.28, shape=None, twist=0.0, face=(0, 0, 0)):
    """ورقة من ثلاثة أعمدة مطوية قليلاً على عرقها الأوسط. الوجه الظاهر جهة up."""
    along, up = unit(np.array(along, float)), np.array(up, float); up = unit(up - along * (up @ along)); side = np.cross(along, up); P, UV = [], []
    shape = shape or (lambda s: np.sin(np.pi * s ** 0.82) ** 0.85)
    for s in rows:
        c = np.array(base) + along * L * s + up * bend * L * s * s; w = W * float(shape(np.clip(s, 0, 1))); a = twist * s; sd = side * np.cos(a) + up * np.sin(a); uu = up * np.cos(a) - side * np.sin(a)
        for k in (-1, 0, 1):
            P.append(c + sd * k * w + uu * abs(k) * w * vee); UV.append([rect[0] + (rect[2] - rect[0]) * s, (rect[1] + rect[3]) / 2 + (rect[3] - rect[1]) / 2 * k * w / W * 0.96])
    F = []
    for r in range(len(rows) - 1):
        for k in (0, 1):
            a, b, c, d = 3 * r + k, 3 * r + k + 1, 3 * r + 3 + k, 3 * r + 4 + k; F += [[a, b, d], [a, d, c]]
    P, F = np.array(P), np.array(F); n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); keep = np.linalg.norm(n, axis=1) > 1e-9; F, n = F[keep], n[keep]
    if (n.sum(0) @ up) < 0:
        F, n = F[:, ::-1], -n
    N_ = np.zeros_like(P); [np.add.at(N_, F[:, k], n) for k in range(3)]
    return P, unit(unit(N_) + np.array(face)), F, np.array(UV)


def lean(P, deg):
    """يميل القمة نحو الناظر، فتظهر حفرة العنق كما في الصورة المرجعية."""
    a = np.radians(deg); return np.stack([P[..., 0], P[..., 1] * np.cos(a) - P[..., 2] * np.sin(a), P[..., 1] * np.sin(a) + P[..., 2] * np.cos(a)], -1)


def merge(parts):
    P, N_, F, UV, C = [], [], [], [], []; off = 0
    for p in parts:
        P.append(p[0]); N_.append(p[1]); F.append(p[2] + off); UV.append(p[3]); C.append(p[4] if len(p) > 4 else np.ones(len(p[0]))); off += len(p[0])
    return np.vstack(P), np.vstack(N_), np.vstack(F), np.vstack(UV), np.concatenate(C)


# ---------------------------------------------------------------- الخامة

def lattice(seed):
    return np.random.default_rng(seed).standard_normal((32, 32, 32))


def noise(p, f, seed, octaves=4, gain=0.5):
    """ضجيج ناعم في الفضاء، فلا يتشوه عند حافة القرص."""
    out, amp, tot = 0, 1.0, 0.0
    for o in range(octaves):
        G = lattice(seed + o); q = p * f * 2 ** o + 11.3 * o; i = np.floor(q).astype(int); t = q - i; t = t * t * (3 - 2 * t); v = 0
        for c in range(8):
            b = np.array([c & 1, c >> 1 & 1, c >> 2 & 1]); w = np.prod(np.where(b, t, 1 - t), -1); j = np.mod(i + b, 32); v = v + w * G[j[..., 0], j[..., 1], j[..., 2]]
        out = out + amp * v; tot += amp * amp; amp *= gain
    return out / np.sqrt(tot) * 1.7


def spots(d, n, seed):
    """بعد كل اتجاه عن أقرب نقطة من n نقطة متفرقة على الكرة (بالراديان)، ورقمها."""
    r = np.random.default_rng(seed); k = np.arange(n) + 0.5; z = 1 - 2 * k / n; a = np.pi * (1 + 5 ** 0.5) * k
    q = unit(np.stack([np.sqrt(1 - z * z) * np.cos(a), np.sqrt(1 - z * z) * np.sin(a), z], 1) + r.standard_normal((n, 3)) * 1.1 / np.sqrt(n))
    q = np.vstack([q, q * [1, 1, -1]]) if False else q; dist, i = cKDTree(q).query(d.reshape(-1, 3)); return dist.reshape(d.shape[:-1]), i.reshape(d.shape[:-1])


def blur(img, s, valid=None):
    """تمويه يراعي الحافة: خارج القرص مرآة داخله."""
    v = (INSIDE if valid is None else valid & INSIDE).astype(float); sg = (s, s, 0) if img.ndim == 3 else s
    a = gaussian_filter(fold(np.nan_to_num(img) * (v[..., None] if img.ndim == 3 else v)), sg); b = np.maximum(gaussian_filter(fold(v), s), 1e-4)
    return a / (b[..., None] if img.ndim == 3 else b)


def heal(c, bad, r=7):
    """يملأ البقع من محيطها، ثم يعيد إليها حبيبات ما جاورها."""
    s = (lin2srgb(np.clip(fold(c), 0, 1)) * 255).astype(np.uint8); m = cv2.dilate((fold(bad.astype(float)) > 0.5).astype(np.uint8), np.ones((5, 5), np.uint8))
    out = srgb2lin(cv2.inpaint(s, m, r, cv2.INPAINT_TELEA) / 255.0); w = gaussian_filter(m.astype(float), 1.5)[..., None].clip(0, 1); g = np.random.default_rng(1).standard_normal(m.shape); g = gaussian_filter(g, 1.0) / 0.28
    return c * (1 - w) + out * (1 + 0.03 * g[..., None]) * w


def flatten(c, s=110, k=0.8, valid=None):
    """يزيل الظل المخبوز: يقسم على الإضاءة البطيئة."""
    v = INSIDE if valid is None else valid; low = blur(lum(c), s, v); m = np.median(low[INSIDE & (v > 0)]); return c * ((m / np.maximum(low, 0.02)) ** k)[..., None]


def grade(c, target, gamma=1.0, chroma=1.0, valid=None):
    """ينقل وسيط اللون إلى الهدف، ويضبط تباين الضوء وتنوع اللون."""
    v = INSIDE if valid is None else valid & INSIDE; m = np.median(c[v], axis=0); t = hexlin(target); l = lum(c) / (m @ LUM); ch = (c / m) / np.maximum(l, 1e-4)[..., None]
    return t * np.power(np.clip(l, 0.01, 6), gamma)[..., None] * np.power(np.clip(ch, 0.05, 8), chroma)


def scan(folder, kind):
    z = np.load(f"{folder}/{kind}_scan.npz"); return z["rad"].astype(float), srgb2lin(z["col"] / 255.0), z["ax"]


def rect_px(rect):
    x0, y0, x1, y1 = (int(round(v * N)) for v in rect); return slice(y0, y1), slice(x0, x1), np.meshgrid((np.arange(x1 - x0) + 0.5) / (x1 - x0), (np.arange(y1 - y0) + 0.5) / (y1 - y0) * 2 - 1)


def paint_leaf(al, hm, base="#4f7d2c", rect=LEAF, seed=4):
    ys, xs, (u, v) = rect_px(rect); r = np.random.default_rng(seed); g = gaussian_filter(r.standard_normal(u.shape), 5); g /= g.std(); f = gaussian_filter(r.standard_normal(u.shape), 1.0); f /= f.std()
    a = np.abs(v); vein = np.abs(((u * 8.5 - a * 1.5) % 1) - 0.5) * 2; vein = np.exp(-((1 - vein) / 0.10) ** 2) * step(0.02, 0.12, a) * (1 - step(0.75, 1.0, a)); mid = np.exp(-(v / 0.055) ** 2) * (1 - 0.6 * u)
    c = hexlin(base) * (1 + 0.16 * g + 0.05 * f - 0.18 * np.cos(vein * 0) * step(0.0, 0.5, 0.25 - np.abs(((u * 8.5 - a * 1.5) % 1) - 0.5)) + 0.25 * (v > 0) * 0.35)[..., None]
    c = c * (1 - 0.30 * vein[..., None]) + hexlin("#9fb95a") * 0.30 * vein[..., None]; c = c * (1 - 0.8 * mid[..., None]) + hexlin("#b3c777") * 0.8 * mid[..., None]
    e = step(0.86, 1.0, a) * 0.35; al[ys, xs] = c * (1 - e[..., None]) + hexlin("#8a8a3a") * e[..., None]; hm[ys, xs] = 0.006 * (-0.9 * vein - 1.4 * mid + 0.15 * g)


def paint_bark(al, hm, dark="#4a3524", light="#8b6a45", cut="#b9986a", rect=STEM, seed=6, green=None):
    ys, xs, (u, v) = rect_px(rect); r = np.random.default_rng(seed); g = gaussian_filter(r.standard_normal(u.shape), (1.3, 14)); g /= g.std(); f = gaussian_filter(r.standard_normal(u.shape), 2.0); f /= f.std()
    k = np.clip(0.45 + 0.22 * g + 0.08 * f, 0, 1)[..., None]; c = hexlin(dark) * (1 - k) + hexlin(light) * k
    if green:
        w = (step(0.75, 0.15, u) * 0.75)[..., None]; c = c * (1 - w) + hexlin(green) * (1 + 0.2 * g[..., None]) * w
    e = step(0.925, 0.94, u)[..., None]; al[ys, xs] = c * (1 - e) + hexlin(cut) * (1 + 0.12 * f[..., None]) * e; hm[ys, xs] = 0.003 * g


def finish(al, h, n_size, depth=1.0, margin=1.05):
    """طيّ الحافة، وتمويه الأركان، وتحويل الارتفاع (بوحدة الثمرة) إلى اتجاهات."""
    top = int(STRIP * N); keep = al[top:].copy(); al = fold(al); x = (np.arange(N) + 0.5) / N - 0.5; y = 0.444 - (np.arange(N) + 0.5) / N; X, Y = np.meshgrid(x, y); w = step(0.430 * margin, 0.430 * (margin + 0.03), np.hypot(X, Y))[..., None]
    al = al * (1 - w) + gaussian_filter(al, (14, 14, 0)) * w; al[top:] = keep; nm = None
    if n_size:
        H = fold(h); H[top:] = h[top:]; H = H.reshape(n_size, N // n_size, n_size, N // n_size).mean((1, 3)); nm = normal_map(H, 0.43 * n_size / (np.pi / 2), depth, (False, False))
    return np.clip(al, 0, 1), nm
