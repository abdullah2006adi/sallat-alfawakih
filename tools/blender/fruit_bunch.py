"""ما لا يصلح له قرص واحد: عنقود العنب مبني كله بالقواعد، وقرط الموز أصابع مصفوفة بجلد موزة مصورة."""
import cv2
import numpy as np
from scipy.ndimage import gaussian_filter

from fruit_disc import N
from fruit_parts import hexlin, lum, noise, step, tube, unit
from weave import normal_map, srgb2lin

RECT = lambda x0, y0, x1, y1: (x0, y0, x1, y1)


def shade(P, N_, own, C, R, OWN, reach=0.9, rays=128, power=1.0, low=0.22):
    """انحجاب الضوء عند كل رأس بكرات جيرانه. own صاحب الرأس، وOWN صاحب الكرة."""
    k = np.arange(rays) + 0.5; z = np.sqrt(1 - k / rays); a = np.pi * (1 + 5 ** 0.5) * k; L = np.stack([np.sqrt(1 - z * z) * np.cos(a), np.sqrt(1 - z * z) * np.sin(a), z], 1)
    t = unit(np.cross(N_, np.where(np.abs(N_[:, :1]) < 0.8, [[1.0, 0, 0]], [[0, 1.0, 0]]))); b = np.cross(N_, t); out = np.zeros(len(P))
    for s in range(0, len(P), 200):
        p, n = P[s:s + 200], N_[s:s + 200]; d = np.einsum("rk,vkj->vrj", L, np.stack([t[s:s + 200], b[s:s + 200], n], 1)); oc = C[None] - p[:, None]; tc = np.einsum("vrj,vsj->vrs", d, oc)
        near = (oc ** 2).sum(-1)[:, None] - tc ** 2; hit = (tc > 0) & (near < R ** 2) & (tc < reach) & (OWN != own[s:s + 200, None])[:, None]; out[s:s + 200] = 1 - hit.any(2).mean(1)
    return low + (1 - low) * out ** power


# ---------------------------------------------------------------- الموز

def spine(C, a0, turn, L, z, n=80):
    t = np.linspace(0, 1, n); s = np.clip((t - 0.10) / 0.90, 0, 1); a = np.radians(a0 - turn * (s * 0.72 + 0.28 * s * s)); d = np.stack([np.cos(a), np.sin(a), np.zeros(n)], 1) * L / (n - 1)
    P = np.vstack([np.zeros(3), np.cumsum((d[1:] + d[:-1]) / 2, axis=0)]) + C; P[:, 2] += z * step(0.02, 0.45, t); return t, P


def finger(C, a0, turn, L, z, rad, rect, rows, cols, fat=1.12):
    """إصبع واحد: مقطعه من الموزة المصورة، ومحوره قوس في مستوى الصورة."""
    t, S = spine(C, a0, turn, L, z); T = unit(np.gradient(S, axis=0)); up = np.array([0, 0, 1.0]); out = unit(np.cross(up, T)) ; TN, PN = rad.shape
    ph = np.linspace(-np.pi, np.pi, cols + 1)

    def at(tt, pp):
        c = np.stack([np.interp(tt, t, S[:, k]) for k in range(3)], -1); n = unit(np.stack([np.interp(tt, t, out[:, k]) for k in range(3)], -1)); tg = unit(np.stack([np.interp(tt, t, T[:, k]) for k in range(3)], -1)); b = np.cross(tg, n)
        y = np.clip(tt * TN - 0.5, 0, TN - 1.001); x = (pp / (2 * np.pi) + 0.5) * PN - 0.5; y0 = np.floor(y).astype(int); x0 = np.floor(x).astype(int); fy, fx = y - y0, x - x0; g = lambda i, j: rad[i, np.mod(j, PN)]
        r = ((g(y0, x0) * (1 - fx) + g(y0, x0 + 1) * fx) * (1 - fy) + (g(y0 + 1, x0) * (1 - fx) + g(y0 + 1, x0 + 1) * fx) * fy) * L * fat; return c + (n * np.cos(pp)[..., None] + b * np.sin(pp)[..., None]) * r[..., None]
    R, F_ = np.meshgrid(rows, ph, indexing="ij"); P = at(R, F_); e = 0.012; q = 0.10; du = at(np.clip(R + e, 0, 1), F_) - at(np.clip(R - e, 0, 1), F_); dv = at(R, F_ + q) - at(R, F_ - q); N_ = unit(np.cross(dv, du)); ce = np.stack([np.interp(R, t, S[:, k]) for k in range(3)], -1)
    N_ = N_ * np.sign(((P - ce) * N_).sum(-1, keepdims=True)); tip = np.interp(1.0, t, np.arange(len(t))).astype(int); N_[-1] = unit(N_[-1] * 0.4 + T[tip])
    UV = np.stack([rect[0] + (rect[2] - rect[0]) * (F_ / (2 * np.pi) + 0.5), rect[1] + (rect[3] - rect[1]) * R], -1); w = cols + 1; k, j = np.meshgrid(np.arange(len(rows) - 1), np.arange(cols), indexing="ij"); i = (k * w + j).ravel()
    F = np.vstack([np.stack([i, i + w, i + w + 1], 1), np.stack([i, i + w + 1, i + 1], 1)]); P, N_, UV = P.reshape(-1, 3), N_.reshape(-1, 3), UV.reshape(-1, 2); m = len(P)
    P = np.vstack([P, S[-1:] + T[-1:] * 0.012]); N_ = np.vstack([N_, T[-1:]]); UV = np.vstack([UV, [[(rect[0] + rect[2]) / 2, rect[3] - 0.004]]]); j = np.arange(cols); a = (len(rows) - 1) * w; F = np.vstack([F, np.stack([a + j, np.full(cols, m), a + j + 1], 1)])
    n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); F = np.where(((n * N_[F].sum(1)).sum(1) < 0)[:, None], F[:, ::-1], F); ts = np.linspace(0.05, 1, 15)
    return (P, N_, F, UV), np.stack([np.interp(ts, t, S[:, k]) for k in range(3)], 1), np.array([rad[int(min(x * TN, TN - 1))].mean() for x in ts]) * L * fat


def clean_skin(im):
    """يمحو الخدوش الكبيرة والكدمات، ويبقي النمش الصغير والأطراف الداكنة."""
    H, W_ = im.shape[:2]; c = srgb2lin(im / 255.0); wide = np.concatenate([c] * 3, 1); l = lum(wide); low = gaussian_filter(l, 16); t = (np.arange(H) / H)[:, None]; body = (t > 0.115) & (t < 0.968)
    bad = ((l < low * 0.72) & body).astype(np.uint8); n, lab, st, _ = cv2.connectedComponentsWithStats(bad, connectivity=8); big = np.isin(lab, np.nonzero(st[:, 4] > 26)[0][1:]) if n > 1 else bad > 0
    m = cv2.dilate((big & (bad > 0)).astype(np.uint8), np.ones((7, 7), np.uint8)); src = (np.concatenate([im] * 3, 1)).astype(np.uint8); out = srgb2lin(cv2.inpaint(src, m, 5, cv2.INPAINT_TELEA) / 255.0)
    # تسوية الضوء المخبوز على الطول والمحيط
    l = lum(out); low = gaussian_filter(l, (70, 40)); med = np.median(l[(body & (t > 0.3))[:, 0]]); k = np.where(body, 0.75, 0.0); k = gaussian_filter(np.broadcast_to(k, l.shape).astype(float), (6, 0)); out = out * ((med / np.maximum(low, 0.02)) ** k)[..., None]
    return out[:, W_:2 * W_]


def banana(W):
    z = np.load(f"{W}/banana_cyl.npz"); al = np.zeros((N, N, 3)); al[:] = hexlin("#d8b030"); rects = [(0.004, 0.0, 0.496, 0.86), (0.504, 0.0, 0.996, 0.86)]; rads = []
    for k in (0, 1):
        c = clean_skin(z[f"img{k}"]); rad = gaussian_filter(z[f"rad{k}"], (5, 5), mode=("nearest", "wrap")); rads.append(rad); x0, y0, x1, y1 = (int(round(v * N)) for v in rects[k]); t = (np.arange(c.shape[0]) / c.shape[0])[:, None, None]
        m = np.median(c[250:620], axis=(0, 1)); l = (lum(c) / (m @ [0.2126, 0.7152, 0.0722]))[..., None]; ch = (c / m) / np.maximum(l, 1e-4); body = step(0.10, 0.20, t) * step(0.985, 0.955, t)
        g = hexlin("#ffcd30") * l ** 0.95 * ch ** 0.7; neck = step(0.36, 0.15, t) * 0.60; g = g * (1 - neck) + hexlin("#b3b83e") * l ** 0.9 * neck; tipg = step(0.90, 0.965, t) * 0.35; g = g * (1 - tipg) + hexlin("#b9ac3c") * l * tipg
        dark = np.minimum(c, 0.30) * [0.75, 0.62, 0.50]; c = g * body + dark * (1 - body); al[y0:y1, x0:x1] = cv2.resize(c.astype(np.float32), (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA)
        pad = al[y0:y1].copy(); al[y0:y1, max(x0 - 4, 0):x0] = pad[:, x0:x0 + 1]; al[y0:y1, x1:min(x1 + 4, N)] = pad[:, x1 - 1:x1]
    crown = (0.02, 0.885, 0.60, 0.985); x0, y0, x1, y1 = (int(round(v * N)) for v in crown); r = np.random.default_rng(3); f = gaussian_filter(r.standard_normal((y1 - y0 + 24, x1 - x0 + 24)), (3, 9)); f /= f.std(); u = np.linspace(-0.02, 1.02, x1 - x0 + 24)[None, :, None]; k = step(0.30, 0.95, u)
    al[y0 - 12:y1 + 12, x0 - 12:x1 + 12] = (hexlin("#b3a840") * (1 - k) + hexlin("#5a4327") * k) * (1 + 0.16 * f)[..., None]
    C = np.array([0.40, 0.80, 0.0]); rows = np.array([0.055, 0.15, 0.235, 0.30, 0.38, 0.49, 0.61, 0.73, 0.84, 0.925, 0.975, 0.997]); short = np.array([0.055, 0.20, 0.30, 0.42, 0.58, 0.74, 0.90, 0.997])
    plan = [(291, 80, 1.66, 0.17, 0, rows, 10), (272, 78, 1.70, 0.05, 1, rows, 10), (253, 74, 1.66, -0.07, 0, rows, 10), (234, 68, 1.56, -0.19, 1, rows, 10), (281, 76, 1.52, -0.24, 1, short, 7), (258, 70, 1.52, -0.34, 0, short, 7)]
    parts, own, SC, SR, SO = [], [], [], [], []
    for i, (a, tr, L, zz, v, rw, cl) in enumerate(plan):
        p, s, sr = finger(C, a, tr, L, zz, rads[v], rects[v], rw, cl); parts.append(p); own.append(np.full(len(p[0]), i)); SC.append(s); SR.append(sr); SO.append(np.full(len(s), i))
    p = tube([C + [-0.05, -0.26, 0.0], C + [-0.02, -0.16, 0.0], C + [0.0, -0.05, -0.005], C + [0.02, 0.06, -0.01], C + [0.05, 0.16, -0.02], C + [0.09, 0.25, -0.03]], [0.02, 0.095, 0.145, 0.142, 0.120, 0.110], 12, crown, ridge=lambda a, t: 0.10 * np.cos(4 * a + 0.6) * (1 - t)); parts.append(p); own.append(np.full(len(p[0]), 99))
    return pack(parts, own, np.vstack(SC), np.concatenate(SR), np.concatenate(SO), al, 1.08, dict(rough=0.5, label=(0, -0.08, 0.80, 0.39), tagZ=0.26, stem="top", source="Poly Haven bananas"))


# ---------------------------------------------------------------- العنب

def ball(c, r, o, seg, th, rect_c, rect_r, spin):
    """حبة قطبها نحو الخارج."""
    a = np.array([1.0, 0, 0]) if abs(o[0]) < 0.8 else np.array([0, 1.0, 0]); u = unit(np.cross(o, a)); w = np.cross(o, u); D = [o]; UV = [rect_c]; F = []
    for i, t in enumerate(np.radians(th)):
        p = np.arange(seg) / seg * 2 * np.pi + (np.pi / seg) * (i % 2); D += list(np.cos(t) * o + np.sin(t) * (np.cos(p)[:, None] * u + np.sin(p)[:, None] * w)); UV += list(np.array(rect_c) + rect_r * t / np.radians(110) * np.stack([np.cos(p + spin), np.sin(p + spin)], 1))
    j = np.arange(seg); q = (j + 1) % seg; F.append(np.stack([np.zeros(seg, int), 1 + j, 1 + q], 1))
    for i in range(len(th) - 1):
        A, B = 1 + i * seg, 1 + (i + 1) * seg
        F += [np.stack([A + j, B + j, A + q], 1), np.stack([A + q, B + j, B + q], 1)] if i % 2 == 0 else [np.stack([A + j, B + j, B + q], 1), np.stack([A + j, B + q, A + q], 1)]
    D = np.array(D); F = np.vstack(F); P = c + D * r * [1, 1.05, 1]; n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    return P, D, np.where(((n * D[F].sum(1)).sum(1) < 0)[:, None], F[:, ::-1], F), np.array(UV)


PROF = ([-1.0, -0.86, -0.55, -0.15, 0.25, 0.52, 0.68], [0.03, 0.17, 0.34, 0.50, 0.60, 0.54, 0.26])


def cluster(n, seed=5):
    """نقاط متباعدة على غلاف مخروطي مستدير الأعلى."""
    rng = np.random.default_rng(seed); prof = lambda y: np.interp(y, *PROF); ys = np.linspace(-1.0, 0.68, 200); c = np.cumsum(prof(ys) + 0.05); y = np.interp((np.arange(n) + rng.random(n)) / n, c / c[-1], ys); a = rng.uniform(0, 2 * np.pi, n)
    pos = lambda y, a: np.stack([prof(y) * np.sin(a), y, 0.82 * prof(y) * np.cos(a)], 1)
    for it in range(500):
        P = pos(y, a); d = P[:, None] - P[None]; l = np.linalg.norm(d, axis=2) + np.eye(n) * 9; f = (d / l[..., None] ** 4).sum(1); f *= 0.0022 * (1 - it / 600); g = np.clip(np.linalg.norm(f, axis=1, keepdims=True), 1e-9, None); f = f / g * np.minimum(g, 0.05)
        y = np.clip(y + f[:, 1], -1.0, 0.68); a = a + (f[:, 0] * np.cos(a) - f[:, 2] * np.sin(a)) / np.maximum(prof(y), 0.12)
    return pos(y, a)


def vine_leaf(centre, x, y, size, rect):
    """ورقة عنب خماسية الفصوص. المركز موضع اتصالها بالعنق."""
    x, y = unit(np.array(x, float)), np.array(y, float); y = unit(y - x * (x @ y)); n = np.cross(x, y); Q = LOBES; P = [np.array(centre, float)]; UV = [[0, -0.32]]
    for q in Q:
        P.append(centre + size * (x * q[0] + y * (q[1] + 0.32)) + n * size * (0.10 - 0.34 * (q[0] ** 2 + q[1] ** 2) + 0.07 * np.sin(5 * np.arctan2(q[1] + 0.32, q[0])))); UV.append(q)
    k = len(Q); j = np.arange(k - 1); F = np.stack([np.zeros(k - 1, int), 1 + j, 2 + j], 1); P = np.array(P); f = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    if (f.sum(0) @ n) < 0:
        F, f = F[:, ::-1], -f
    N_ = np.zeros_like(P); [np.add.at(N_, F[:, c], f) for c in range(3)]; UV = np.array(UV); UV = np.stack([(rect[0] + rect[2]) / 2 + UV[:, 0] * (rect[2] - rect[0]) * 0.47, (rect[1] + rect[3]) / 2 - UV[:, 1] * (rect[3] - rect[1]) * 0.47], 1); return P, unit(N_), F, UV


def _lobes():
    """محيط ورقة العنب بالإحداثيات المحلية: خمسة فصوص مدببة، لكل منها كتفان، وبينها تجاويف."""
    tips = [(-120, 0.72), (-58, 0.96), (0, 1.0), (58, 0.96), (120, 0.72)]; hollow = [(-90, 0.60), (-29, 0.72), (29, 0.72), (90, 0.60)]; pts = [(-158, 0.30)]
    for i, (a, r) in enumerate(tips):
        pts += [(a - 14, r * 0.86), (a, r), (a + 14, r * 0.86)] + ([hollow[i]] if i < 4 else [])
    pts.append((158, 0.30)); a, r = np.radians([p[0] for p in pts]), np.array([p[1] for p in pts]); return np.stack([np.sin(a) * r, np.cos(a) * r - 0.32], 1)


LOBES = _lobes()

def paint_vine(al, rect):
    x0, y0, x1, y1 = (int(round(v * N)) for v in rect); X, Y = np.meshgrid(((np.arange(x1 - x0) + 0.5) / (x1 - x0) * 2 - 1) / 0.94, -((np.arange(y1 - y0) + 0.5) / (y1 - y0) * 2 - 1) / 0.94); r = np.random.default_rng(4); f = gaussian_filter(r.standard_normal(X.shape), 7); f /= f.std(); g = gaussian_filter(r.standard_normal(X.shape), 1.2); g /= g.std()
    vein = np.zeros_like(X); px, py = X, Y + 0.32
    for q in LOBES[[2, 6, 10, 14, 18]]:
        d = np.array([q[0], q[1] + 0.32]); L = np.linalg.norm(d); d /= L; s = px * d[0] + py * d[1]; w = np.abs(px * -d[1] + py * d[0]); on = step(-0.02, 0.03, s) * step(L * 1.02, L * 0.9, s); vein = np.maximum(vein, np.exp(-(w / (0.022 * (1.2 - 0.8 * s / L))) ** 2) * on); near = step(0.42, 0.12, w / np.maximum(s, 0.05)); side = np.exp(-(((s * 7 - w * 5.5) % 1 - 0.5) / 0.085) ** 2) * near * on * 0.5; vein = np.maximum(vein, side)
    c = hexlin("#6b9a35") * (1 + 0.13 * f + 0.05 * g)[..., None]; c = c * (1 - 0.6 * vein[..., None]) + hexlin("#b9c974") * 0.6 * vein[..., None]; rim = step(0.72, 1.05, np.hypot(X, Y))[..., None] * 0.35; al[y0:y1, x0:x1] = c * (1 - rim) + hexlin("#93983c") * rim


def paint_berry(al, cx, cy, R, base, warm, seed):
    s = int(R * N) + 6; X, Y = np.meshgrid(np.arange(-s, s) + 0.5, np.arange(-s, s) + 0.5); rho = np.hypot(X, Y) / (R * N); th = np.minimum(rho, 1.06) * np.radians(110); a = np.arctan2(Y, X); d = np.stack([np.sin(th) * np.cos(a), np.sin(th) * np.sin(a), np.cos(th)], -1)
    n1, n2, n3 = noise(d, 1.4, seed), noise(d, 4.5, seed + 9), noise(d, 16, seed + 17, 2); k = np.clip(0.45 + 0.25 * n1, 0, 1)[..., None]; c = hexlin(base) * (1 - k) + hexlin(warm) * k
    bloom = np.clip(0.36 + 0.16 * n1 + 0.07 * n2 + 0.025 * n3, 0, 0.8)[..., None]; rub = np.clip(1 - 0.5 * np.clip(n2 - 1.0, 0, 1), 0.4, 1)[..., None]; c = c * (1 - bloom * rub * 0.62) + hexlin("#b7a0b4") * bloom * rub * 0.62
    scar = np.exp(-(np.degrees(th) / 4.2) ** 2)[..., None]; c = c * (1 - 0.75 * scar) + hexlin("#6b4a2c") * 0.75 * scar; x, y = int(cx * N), int(cy * N); al[max(y - s, 0):y + s, max(x - s, 0):x + s] = c[max(s - y, 0):, max(s - x, 0):][: al[max(y - s, 0):y + s].shape[0], : al[:, max(x - s, 0):x + s].shape[1]]


def grapes(W):
    al = np.zeros((N, N, 3)); al[:] = hexlin("#4a2c58"); skins = [((0.25, 0.25), "#64223f", "#963448"), ((0.75, 0.25), "#4e2142", "#7c2c48")]
    for i, (c, b, w) in enumerate(skins):
        paint_berry(al, *c, 0.235, b, w, 30 + 7 * i)
    LF, ST = (0.01, 0.51, 0.49, 0.99), (0.52, 0.53, 0.98, 0.60); paint_vine(al, LF); x0, y0, x1, y1 = (int(round(v * N)) for v in ST); r = np.random.default_rng(6); g = gaussian_filter(r.standard_normal((y1 - y0 + 16, x1 - x0 + 16)), (1.5, 16)); g /= g.std(); al[y0 - 8:y1 + 8, x0 - 8:x1 + 8] = hexlin("#7a7a3a") * (1 + 0.20 * g)[..., None]
    P0 = cluster(57); rng = np.random.default_rng(8); R0 = rng.uniform(0.176, 0.204, len(P0)) * np.interp(P0[:, 1], [-0.98, -0.5, 0.4], [0.84, 0.96, 1.0]); parts, own = [], []
    for i, (c, r) in enumerate(zip(P0, R0)):
        front = c[2] > -0.10; o = unit(c * [1, 0.35, 1.0] + [0, 0.02, 0.22 if front else 0] + rng.normal(0, 0.06, 3)); k = rng.integers(2); p = ball(c, r, o, 10 if front else 6, (46, 90) if front else (56, 105), skins[k][0], 0.235, rng.uniform(0, 6.28)); parts.append(p); own.append(np.full(len(p[0]), i))
    # ما دفن داخل حبة أخرى لا يُرسم
    for i, (P, D, F, UV) in enumerate(parts):
        inside = np.zeros(len(P), bool)
        for j, (c, r) in enumerate(zip(P0, R0)):
            if j != i:
                inside |= np.linalg.norm((P - c) / [1, 1.05, 1], axis=1) < r * 0.90
        F = F[~inside[F].all(1)]; used = np.unique(F); m = np.full(len(P), -1); m[used] = np.arange(len(used)); parts[i] = (P[used], D[used], m[F], UV[used]); own[i] = own[i][used]
    tint = [rng.normal(1, 0.10) * (1 + rng.normal(0, 0.07, 3)) for _ in parts]
    # قلب داكن يسد ما بين الحبات
    y = np.array([-0.80, -0.45, -0.05, 0.30, 0.56]); q = np.interp(y, *PROF) * 0.92; p = tube(np.stack([y * 0, y, y * 0], 1), q, 7, (0.60, 0.70, 0.90, 0.80), ridge=None); P, D_, F, UV = p; P = P * [1, 1, 0.80]; parts.append((P, unit(np.stack([D_[:, 0] * 0.1, np.full(len(P), -0.25), np.where(P[:, 2] >= -0.02, 1.0, -1.0)], 1)), F, UV)); own.append(np.full(len(P), 997)); tint.append(np.full(3, 0.10))
    top = np.array([0, 0.70, 0]); p = tube([top - [0, 0.18, 0], top, top + [0.01, 0.20, 0.0], top + [0.06, 0.40, -0.02]], [0.034, 0.036, 0.034, 0.046], 6, ST); parts.append(p); own.append(np.full(len(p[0]), 998)); tint.append(np.ones(3))
    p = vine_leaf(top + [0.10, 0.17, 0.24], [0.20, -0.95, 0.16], [0.95, 0.20, 0.02], 0.52, LF); p = (p[0], unit(p[1] + [0, 0.9, 0.1]), p[2], p[3]); parts.append(p); own.append(np.full(len(p[0]), 999)); tint.append(np.ones(3))
    return pack(parts, own, P0, R0, np.arange(len(P0)), al, 1.10, dict(rough=0.46, label=(0, -0.12, 0.76, 0.37), tagZ=0.42, stem="top", source="نموذج مبني بالكامل"), tint, power=1.15, low=0.10)


def pack(parts, own, SC, SR, SO, al, fit, r, tint=None, power=1.0, low=0.22):
    n = [len(p[0]) for p in parts]; off = np.cumsum([0] + n[:-1]); P = np.vstack([p[0] for p in parts]); N_ = np.vstack([p[1] for p in parts]); F = np.vstack([p[2] + o for p, o in zip(parts, off)]); UV = np.vstack([p[3] for p in parts]); own = np.concatenate(own)
    a = shade(P, N_, own, SC, SR, SO, power=power, low=low); C = np.repeat(a[:, None], 3, 1)
    if tint is not None:
        C = C * np.vstack([np.tile(t, (k, 1)) for t, k in zip(tint, n)])
    C = C / max(1.0, np.percentile(C, 99.8))
    # أصغر دائرة تحيط بالشكل من الأمام تصير نصف قطرها fit حول الأصل
    c = (P[:, :2].min(0) + P[:, :2].max(0)) / 2
    for _ in range(300):
        d = P[:, :2] - c; k = np.linalg.norm(d, axis=1).argmax(); c = c + d[k] * 0.02
    s = fit / np.linalg.norm(P[:, :2] - c, axis=1).max(); z0 = (P[:, 2].min() + P[:, 2].max()) / 2 if r["source"].startswith("Poly") else 0; P = (P - [c[0], c[1], z0]) * s
    top = P[P[:, 1].argmax()] if isinstance(r["stem"], str) else np.array(r["stem"]); r["stem"] = [float(top[0]), float(P[:, 1].max()), float(top[2])]; half = [float(np.abs(P[:, i]).max()) for i in range(3)]; half[1] = float(-P[:, 1].min())
    print("المقياس", round(s, 3), "أمام المركز z", P[(np.abs(P[:, 0]) < 0.8) & (np.abs(P[:, 1] + 0.1) < 0.4), 2].max().round(3)); return dict(r, flat=True, P=P, N=N_, F=F, UV=UV, C=np.clip(C, 0, 1), al=np.clip(al, 0, 1), half=half)
