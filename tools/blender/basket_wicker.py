"""يبني خوص السلة: الهندسة وخامتي اللون والاتجاهات، بلا Blender.

python basket_wicker.py <مجلد الخرج>
الإحداثيات كما في glTF: +Y أعلى، واللاعب عند +Z، والأصل مركز الفوهة عند منتصف سماكة الحافة. بالمتر.
u: يبدأ من أقصى اليسار (-X) ثم الجهة القريبة (+Z) ثم اليمين ثم البعيدة. الفواصل تحت اليدين فلا تُرى.
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import weave as W  # noqa: E402

SIZE = 2048
DEN = 2000  # بكسل لكل متر
DEN_FLOOR = 1290
SS = 2  # تكبير الحساب ثم التصغير
PAD = 6

RT = 0.0155  # نصف سماكة الحافة
AR, BR = 0.30 - RT, 0.24 - RT  # خط مركز الحافة
ROPE_N, ROPE_M, ROPE_A = 50, 6, 0.0034
PHI = np.radians(156)
AO_, BO_ = 0.2907, 0.2307  # الجدار الخارجي عند الأعلى
AI_, BI_ = 0.2765, 0.2165  # الجدار الداخلي عند الأعلى
OUTER = np.array([[0, 0.004], [0, -0.025], [0.0007, -0.055], [0.0026, -0.087], [0.0066, -0.120], [0.0128, -0.152], [0.0208, -0.178], [0.030, -0.195], [0.044, -0.2045], [0.058, -0.2065]])
INNER = np.array([[0, 0.004], [0, -0.018], [0.0011, -0.043], [0.0032, -0.069], [0.0060, -0.095], [0.0094, -0.120], [0.0142, -0.144], [0.0205, -0.163], [0.030, -0.177], [0.043, -0.1855], [0.058, -0.189]])
FLOOR_Y, FLOOR_MID = -0.189, -0.1845
BOTTOM_Y, BOTTOM_MID = -0.2065, -0.2010
N_WALL = 68
ROW = 0.021


def ell_table(a, b, n=8192):
    t = np.linspace(0, 2 * np.pi, n + 1)
    m = (t[1:] + t[:-1]) / 2
    ds = np.hypot(a * np.sin(m), b * np.cos(m)) * (t[1] - t[0])
    s = np.concatenate([[0], np.cumsum(ds)])
    return t, s / s[-1], s[-1]


T_, S_, PER_MID = ell_table((AO_ + AI_) / 2, (BO_ + BI_) / 2)


def t_of(u):
    """زاوية القطع الناقص عند نسبة u من المحيط، ممتدة خارج 0..1."""
    k = np.floor(u)
    return np.interp(u - k, S_, T_) + k * 2 * np.pi


def wobble(t):
    """عدم انتظام خفيف كأي سلة مشغولة باليد، وينعدم عند اليدين."""
    calm = np.sin(t) ** 2
    dr = 0.0013 * np.sin(3 * t + 0.7) + 0.0009 * np.sin(5 * t + 2.1)
    dy = 0.0015 * np.sin(2 * t + 1.1) + 0.0010 * np.sin(7 * t + 0.4)
    return dr * calm, dy * calm


def ring(t, a, b, y):
    dr, dy = wobble(t)
    return np.stack([-(a + dr) * np.cos(t), y + dy, (b + dr) * np.sin(t)], -1)


def outward(t, a, b):
    n = np.stack([-np.cos(t) / a, 0 * t, np.sin(t) / b], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


# ---------- الأطلس ----------
atlas_c = np.zeros((SIZE, SIZE, 3))
atlas_n = np.zeros((SIZE, SIZE, 3)); atlas_n[..., 2] = 1
used = np.zeros((SIZE, SIZE), bool)


def put(x, y, c, n):
    h, w = c.shape[:2]
    assert x + w <= SIZE and y + h <= SIZE, (x, y, w, h)
    assert not used[y:y + h, x:x + w].any(), "تداخل في الأطلس"
    atlas_c[y:y + h, x:x + w] = c
    atlas_n[y:y + h, x:x + w] = n
    used[y:y + h, x:x + w] = True


def finish(h, c, px, depth, resid=None, wrap=(False, False), dark=0.82, gap=None, limit=1.15):
    ao = W.occlusion(h, px, wrap)
    c = c * ((1 - dark) + dark * ao)[..., None]
    H = h * depth if resid is None else h * depth - resid
    n = W.normal_map(H, px, 1.0, wrap, limit)
    if gap is not None:
        n[..., :2] *= (1 - 0.85 * gap)[..., None]
    n = np.dstack([gaussian_filter(n[..., k], 0.9, mode=["wrap" if w else "nearest" for w in wrap]) for k in range(3)])
    c = W.shrink(c, SS)
    n = W.shrink(n, SS)
    return c, n / np.linalg.norm(n, axis=2, keepdims=True)


def grid(w_px, h_px, u0, du, v0, dv):
    """مراكز البكسل لرقعة مع هامشها. تعيد u وv بأبعاد (h, w) بعد التكبير."""
    W2, H2 = (w_px + 2 * PAD) * SS, (h_px + 2 * PAD) * SS
    x = ((np.arange(W2) + 0.5) / SS - PAD) / w_px
    y = ((np.arange(H2) + 0.5) / SS - PAD) / h_px
    X, Y = np.meshgrid(x, y)
    return u0 + X * du, v0 + Y * dv


verts, uvs, normals, faces = [], [], [], []


def add_grid(P, N, UV, flip=False):
    """P: (صفوف، أعمدة، 3). يضيف شبكة مربعات مقسومة إلى مثلثات."""
    base = sum(len(v) for v in verts)
    R, C = P.shape[:2]
    verts.append(P.reshape(-1, 3)); normals.append(N.reshape(-1, 3)); uvs.append(UV.reshape(-1, 2))
    i = np.arange(R - 1)[:, None] * C + np.arange(C - 1)[None, :] + base
    a, b, c, d = i, i + 1, i + C, i + C + 1
    # القطر الأقصر، فلا تظهر أسنان على المنحنيات
    p = P.reshape(-1, 3)
    d1 = np.linalg.norm(p[a - base] - p[d - base], axis=-1); d2 = np.linalg.norm(p[b - base] - p[c - base], axis=-1)
    s = (d1 <= d2)
    t1 = np.where(s[..., None], np.stack([a, c, d], -1), np.stack([a, c, b], -1)).reshape(-1, 3)
    t2 = np.where(s[..., None], np.stack([a, d, b], -1), np.stack([b, c, d], -1)).reshape(-1, 3)
    f = np.vstack([t1, t2])
    faces.append(f[:, ::-1] if flip else f)


def profile(table, L_steps):
    d = np.hypot(np.diff(table[:, 0]), np.diff(table[:, 1])); s = np.concatenate([[0], np.cumsum(d)])
    return s


def wall(table, a0, b0, y0_px, seed, sign, v_phase, reuse=False):
    """الجدار الداخلي أو الخارجي بنصفين: القريب ثم البعيد."""
    s = profile(table, None); L = s[-1]
    w_px = int(round(PER_MID / 2 * DEN)); h_px = int(round(L * DEN))
    full_w = w_px * 2 * SS
    px = DEN * SS
    # خامة المحيط كله أولاً حتى لا يظهر الفاصل في التظليل
    H2 = (h_px + 2 * PAD) * SS
    u = (np.arange(full_w) + 0.5) / full_w
    v = ((np.arange(H2) + 0.5) / SS - PAD) / h_px * L
    U, V = np.meshgrid(u, v)
    warp = (W.wavy(U.shape, 0.035 * px, 0.055, seed + 50), W.wavy(U.shape, 0.035 * px, 0.050, seed + 51))
    h, c, gap = W.twill(U * N_WALL, -V / ROW + v_phase, N_WALL, PER_MID / N_WALL, ROW, seed, warp=warp)
    c = c * (1 + 0.06 * W.wavy(U.shape, 0.12 * px, 1.0, seed + 52))[..., None]
    cc, nn = finish(h, c, px, 0.0030, wrap=(False, True), gap=gap)
    x0 = 8
    cols = N_WALL
    rows = len(table) - 1
    for half in (0, 1):
        idx = np.mod(np.arange(-PAD, w_px + PAD) + half * w_px, w_px * 2)
        # النصف البعيد من الجدار الخارجي لا يراه اللاعب، فيستعمل رقعة القريب نفسها
        y = y0_px + (0 if reuse else half) * (h_px + 2 * PAD)
        if not (reuse and half):
            put(x0, y, cc[:, idx], nn[:, idx])
        uu = np.linspace(0, 1, cols + 1)
        t = t_of(half * 0.5 + uu * 0.5)
        P = np.stack([ring(t, a0 - table[r, 0], b0 - table[r, 0], table[r, 1]) for r in range(rows + 1)])
        # الناظم من المقطع
        dd = np.gradient(table, axis=0); tang = dd / np.linalg.norm(dd, axis=1)[:, None]
        N = np.stack([outward(t, a0 - table[r, 0], b0 - table[r, 0]) * (-tang[r, 1]) + np.array([0, 1.0, 0]) * (-tang[r, 0]) for r in range(rows + 1)]) * sign
        N /= np.linalg.norm(N, axis=-1, keepdims=True)
        X = x0 + PAD + uu * w_px
        Y = y + PAD + s / L * h_px
        UV = np.stack(np.meshgrid(X, Y), -1) / SIZE
        add_grid(P, N, UV, flip=sign < 0)
    return y0_px + (1 if reuse else 2) * (h_px + 2 * PAD)


def rim(y0_px):
    cir = 2 * PHI * RT
    per = ell_table(AR, BR)[2]
    shear = ROPE_M * (2 * PHI / (2 * np.pi)) / ROPE_N  # نصيب الانحراف من المحيط
    px = DEN * SS
    lay = ROPE_M * per / ROPE_N
    ang = np.arctan2(2 * np.pi * RT, lay)
    h_px = int(round(cir * DEN))
    span = 0.5 + shear
    w_px = int(round(span * per * DEN))
    ph = np.array([0.0, 0.10, 0.24, 0.41, 0.59, 0.76, 0.90])  # من الشق إلى القمة إلى الشق
    rows = 12
    phi = np.linspace(-PHI, PHI, rows + 1)
    bump = lambda p: 0.5 - 0.5 * np.cos(2 * np.pi * p)
    for half in (0, 1):
        u0 = half * 0.5 - shear / 2
        U, F = grid(w_px, h_px, u0, span, -PHI, 2 * PHI)
        phase = ROPE_N * U + ROPE_M * F / (2 * np.pi)
        along = U * per * np.cos(ang) - F * RT * np.sin(ang)
        wv = 0.05 * W.wavy(U.shape, 0.03 * px, 1.0, 70 + half * 0, wrap=(False, False))
        h, c, gap = W.rope(phase + wv, along, ROPE_N, 31)
        # أسفل الحافة أغمق حيث تلتقي بالجدار
        under = np.clip((np.abs(F) - np.radians(95)) / np.radians(55), 0, 1)
        c = c * (1 - 0.55 * under)[..., None]
        cc, nn = finish(h, c, px, 0.0046, resid=ROPE_A * bump(phase), dark=0.80, gap=gap, limit=1.0)
        y = y0_px + half * (h_px + 2 * PAD)
        put(8, y, cc, nn)
        # أعمدة الشبكة تتبع خيوط الحبل
        k = (np.arange(ROPE_N // 2)[:, None] + ph[None, :]).reshape(-1)
        k = np.concatenate([k, [ROPE_N / 2]]) + half * ROPE_N / 2
        K, Fv = np.meshgrid(k, phi)
        Uv = (K - ROPE_M * Fv / (2 * np.pi)) / ROPE_N
        t = t_of(Uv)
        C = ring(t, AR, BR, 0.0)
        o = outward(t, AR, BR)
        r = RT - ROPE_A * 0.5 + ROPE_A * bump(K)
        up = np.array([0, 1.0, 0])
        rad = np.sin(Fv)[..., None] * o + np.cos(Fv)[..., None] * up
        P = C + r[..., None] * rad
        # الناظم التحليلي مع انتفاخ الخيوط
        tan_u = np.gradient(C, axis=1); tan_u /= np.linalg.norm(tan_u, axis=-1, keepdims=True)
        tan_f = np.cos(Fv)[..., None] * o - np.sin(Fv)[..., None] * up
        db = ROPE_A * np.pi * np.sin(2 * np.pi * K)  # مشتقة الانتفاخ على الطور
        dUm = ROPE_N / per; dFm = ROPE_M / (2 * np.pi) / RT
        N = rad - (db * dUm)[..., None] * tan_u - (db * dFm)[..., None] * tan_f
        N /= np.linalg.norm(N, axis=-1, keepdims=True)
        X = 8 + PAD + (Uv - u0) / span * w_px
        Y = y + PAD + (Fv + PHI) / (2 * PHI) * h_px
        add_grid(P, N, np.stack([X, Y], -1) / SIZE)
    return y0_px + 2 * (h_px + 2 * PAD)


def disc_texture(a, b, w_px, h_px, px, x0, y0, seed):
    """ضفائر متتابعة حول المركز، كل ضفيرة صفان."""
    Z, X = grid(w_px, h_px, -b, 2 * b, -a, 2 * a)
    # البعد عن الحافة على منحنيات موازية
    lo = np.full(X.shape, -0.02); hi = np.full(X.shape, b - 1e-5)
    for _ in range(26):
        m = (lo + hi) / 2
        inside = (X / (a - m)) ** 2 + (Z / (b - m)) ** 2 < 1
        lo = np.where(inside, m, lo); hi = np.where(inside, hi, m)
    d = (lo + hi) / 2
    w = b / 4.5
    k = np.clip(np.floor(d / w), 0, 4).astype(int)
    h = np.zeros(X.shape); c = np.zeros(X.shape + (3,)); gap = np.zeros(X.shape)
    t = np.arctan2(Z / np.maximum(b - d, 1e-4), -X / (a - d))
    for r in range(5):
        dm = (r + 0.5) * w if r < 4 else (r + 0.2) * w
        tt, ss, per = ell_table(a - dm, max(b - dm, 0.004))
        n = max(6, int(round(per / 0.0225)))
        s = np.interp(np.mod(t, 2 * np.pi), tt, ss)
        v = (d - r * w) / (w / 2)
        wa = 0.045 * W.wavy(X.shape, 0.03 * px, 1.0, seed + 60 + r, wrap=(False, False))
        hh, cc, gg = W.twill(s * n + wa, -v * (1 if r % 2 else 1) + 0.25, n, per / n, w / 2, seed + r * 3)
        edge = np.clip(np.minimum(d - r * w, (r + 1) * w - d) / 0.0035, 0, 1)
        edge = np.where(r == 4, np.clip((d - r * w) / 0.0035, 0, 1), edge)
        hh = hh * (0.35 + 0.65 * np.sqrt(edge)); cc = cc * (0.55 + 0.45 * edge)[..., None]
        m = k == r
        h[m] = hh[m]; c[m] = cc[m]; gap[m] = gg[m]
    cc, nn = finish(h, c, px, 0.0030, gap=gap)
    put(x0, y0, cc, nn)


def disc(a, b, y_edge, y_mid, x0, y0, seed, sign, rows, tex=True):
    """القاع: ضفائر متتابعة حول المركز. يوضع في الأطلس مقلوباً ليناسب العمود الضيق."""
    px = DEN_FLOOR * SS
    fa, fb = AI_ - INNER[-1, 0], BI_ - INNER[-1, 0]
    w_px, h_px = int(round(2 * fb * DEN_FLOOR)), int(round(2 * fa * DEN_FLOOR))
    if tex:
        disc_texture(a, b, w_px, h_px, px, x0, y0, seed)
    cols = N_WALL * 2
    tv = t_of(np.linspace(0, 1, cols + 1))
    q = np.linspace(0, 1, rows + 1)[:-1]
    P, N, UV = [], [], []
    for f in list(q) + [1.0]:
        dd = f * (b - 0.0008)
        y = y_edge + (y_mid - y_edge) * (1 - (1 - f) ** 2)
        dr, dy = wobble(tv); dr = dr * (1 - f)
        p = np.stack([-(a - dd + dr) * np.cos(tv), y + dy * (1 - f), (b - dd + dr) * np.sin(tv)], -1)
        P.append(p); N.append(np.tile([0, sign, 0], (cols + 1, 1)).astype(float))
        UV.append(np.stack([x0 + PAD + (p[:, 2] + b) / (2 * b) * w_px, y0 + PAD + (p[:, 0] + a) / (2 * a) * h_px], -1) / SIZE)
    add_grid(np.stack(P), np.stack(N), np.stack(UV), flip=sign > 0)
    return y0 + h_px + 2 * PAD


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    y = rim(4)
    y_strips = y + 4
    y = wall(OUTER, AO_, BO_, y_strips, 11, +1, 0.10, reuse=True)
    y = wall(INNER, AI_, BI_, y, 211, -1, 0.35)
    x_col = 8 + int(round(PER_MID / 2 * DEN)) + 2 * PAD + 4
    fa, fb = AI_ - INNER[-1, 0], BI_ - INNER[-1, 0]
    ba, bb = AO_ - OUTER[-1, 0], BO_ - OUTER[-1, 0]
    y2 = disc(fa, fb, FLOOR_Y, FLOOR_MID, x_col, y_strips, 401, +1, 6)
    y3 = disc(ba, bb, BOTTOM_Y, BOTTOM_MID, x_col, y_strips, 501, -1, 3, tex=False)
    P = np.vstack(verts); N = np.vstack(normals); UV = np.vstack(uvs); F = np.vstack(faces)
    # اتجاه الأوجه يوافق النواظم
    fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    area = np.linalg.norm(fn, axis=1)
    good = area > 1e-12
    F, fn = F[good], fn[good]
    flip = (fn * N[F].mean(1)).sum(1) < 0
    F[flip] = F[flip][:, ::-1]
    print("مثلثات", len(F), "رؤوس", len(P), "وجوه مقلوبة صُححت", int(flip.sum()), "| أسفل الشرائط", y, "| عمود القاع", x_col, y2, y3, "| استعمال الأطلس %.0f%%" % (used.mean() * 100))
    # ملء الفراغ بلون القش حتى لا تتسرب ألوان غريبة عند التصغير
    mean = atlas_c[used].mean(0); atlas_c[~used] = mean
    Image.fromarray((W.lin2srgb(atlas_c) * 255 + 0.5).astype(np.uint8)).save(f"{out}/wicker_albedo.png")
    Image.fromarray(((atlas_n * 0.5 + 0.5) * 255 + 0.5).clip(0, 255).astype(np.uint8)).save(f"{out}/wicker_normal.png")
    np.savez(f"{out}/wicker_mesh.npz", P=P, N=N, UV=UV, F=F)
    print("متوسط اللون", (W.lin2srgb(mean) * 255).round())


if __name__ == "__main__":
    main()
