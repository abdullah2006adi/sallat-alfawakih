"""يشكّل اليد اليسرى من مجسم Tripo لتلائم السلة البيضوية، ويمد ساعدها. حساب فقط بلا Blender.

python basket_hands.py <مجلد work/props/basket>
المدخل: basket_raw.npz وhand_seg.npz (اليد المفصولة). الخرج: arm_high.npz بالمتر في فضاء basket.glb.

كل نقطة قرب السلة تُعرَّف بثلاثة أرقام: موضعها على محيط الفوهة، وارتفاعها، وبعدها عن الجدار. فإذا صار
المحيط بيضوياً بقيت الأصابع بسماكتها وملامستها. وما بعد الرسغ يتحرك كتلة واحدة.
"""
import json
import os
import sys

import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import basket_wicker as B  # noqa: E402

K0 = 0.30 / 0.3159  # مقياس السلة
HAND = float(os.environ.get("HAND", 0.92))  # تصغير اليد عن مقاس Tripo
K = K0 * HAND
SHIFT = float(os.environ.get("SHIFT", -0.036))  # إزاحة اليد على المحيط نحو الرجال
LIFT = float(os.environ.get("LIFT", 0.0))
SPREAD = float(os.environ.get("SPREAD", 15))  # درجات يُفتح بها الساعد نحو الخارج عند الرسغ
C0 = np.array([-0.0018, -0.1080])
RIM_TOP = 0.3345
A0 = np.array([-0.36, 0.17, 0.05])  # مركز الرسغ
AX = np.array([-0.166, -0.311, 0.936]); AX = AX / np.linalg.norm(AX)
XU = np.cross([0, 1, 0], AX); XU /= np.linalg.norm(XU)
XV = np.cross(AX, XU)
D1, D_LO, D_END = 0.245, 0.02, 0.40  # القص، وأدنى ما يُنسخ من الساعد، ونهاية الجلد داخل الكم
SLEEVE_END = 0.90  # بالمتر من الرسغ
WALL_Y = np.array([0, .05, .08, .12, .16, .20, .24, .27, .40]); WALL_R = np.array([.255, .268, .2816, .2916, .2985, .3032, .3054, .3061, .3061])


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def clip_plane(P, F, UV, d, d0, keep_below):
    """يقص الشبكة عند المستوى d = d0 قصاً نظيفاً. UV لكل ركن."""
    s = (d - d0) * (1 if keep_below else -1)  # الباقي s <= 0
    inside = s[F] <= 0
    full = inside.all(1); cross = inside.any(1) & ~full
    nP, nd, cache = [], [], {}
    outF, outU = [F[full]], [UV[full]]
    base = len(P)

    def edge(i, j):
        key = (min(i, j), max(i, j))
        t = s[i] / (s[i] - s[j])
        if key not in cache:
            cache[key] = base + len(nP); nP.append(P[i] + t * (P[j] - P[i])); nd.append(d0)
        return cache[key], t

    for f, u, ins in zip(F[cross], UV[cross], inside[cross]):
        poly, puv = [], []
        for a in range(3):
            b = (a + 1) % 3
            if ins[a]:
                poly.append(f[a]); puv.append(u[a])
            if ins[a] != ins[b]:
                k, t = edge(f[a], f[b]); poly.append(k); puv.append(u[a] + t * (u[b] - u[a]))
        for m in range(1, len(poly) - 1):
            outF.append(np.array([[poly[0], poly[m], poly[m + 1]]])); outU.append(np.array([[puv[0], puv[m], puv[m + 1]]]))
    P2 = np.vstack([P] + ([np.array(nP)] if nP else [])); d2 = np.concatenate([d, np.array(nd)])
    F2 = np.vstack(outF); U2 = np.vstack(outU)
    used = np.unique(F2); mp = np.full(len(P2), -1); mp[used] = np.arange(len(used))
    return P2[used], mp[F2], U2, d2[used]


def boundary(F):
    e = np.vstack([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); s = np.sort(e, 1)
    u, inv, c = np.unique(s, axis=0, return_inverse=True, return_counts=True)
    return e[c[inv.ravel()] == 1]


def folds(th, s):
    """تموّج القماش بالمتر على (زاوية 0..1، امتداد): دوري حول الذراع."""
    a = 2 * np.pi * th
    f = np.sin(2 * a + 9 * s + 0.6) * 0.45 + np.sin(3 * a - 17 * s + 2.0) * 0.32 + np.sin(5 * a + 26 * s + 4.1) * 0.20 + np.sin(a + 13 * s) * 0.35
    return f


def sleeve(out, P, D, wrist, arm):
    """كم كتان مطوي فوق المرفق: طيتان ثم أنبوب يتسع قليلاً، مفتوح من نهايته."""
    m = (D > 0.29) & (D < 0.335); c = (P[m] - wrist) - ((P[m] - wrist) @ arm)[:, None] * arm; mid = (c.max(0) + c.min(0)) / 2
    r0 = np.percentile(np.linalg.norm(c - mid, axis=1), 90)
    side = np.cross(arm, [0, 1, 0]); side /= np.linalg.norm(side); up = np.cross(side, arm)
    prof = np.array([[0.296, 0.0015], [0.2965, 0.0085], [0.304, 0.0132], [0.322, 0.0140], [0.335, 0.0112], [0.339, 0.0072], [0.345, 0.0100], [0.362, 0.0112], [0.374, 0.0078], [0.42, 0.0098], [0.56, 0.0130], [0.72, 0.0155], [SLEEVE_END, 0.0180]])
    seg = 14; th = np.arange(seg + 1) / seg
    st = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(prof, axis=0).T))])
    rows = []
    for (d, o), s in zip(prof, st):
        a = 2 * np.pi * th
        loose = np.clip((d - 0.30) / 0.12, 0.25, 1)
        r = r0 + o + folds(th, s) * 0.0032 * loose
        dd = d + 0.006 * np.cos(a - 0.8) * np.clip(1 - (d - 0.296) / 0.09, 0, 1)
        # الدرز أسفل الذراع
        n = -np.cos(a)[:, None] * up + np.sin(a)[:, None] * side
        rows.append(wrist + mid + dd[:, None] * arm + r[:, None] * n)
    G = np.stack(rows); R, C = G.shape[:2]
    i = np.arange(R - 1)[:, None] * C + np.arange(C - 1)[None, :]
    F = np.vstack([np.stack([i, i + 1, i + C + 1], -1).reshape(-1, 3), np.stack([i, i + C + 1, i + C], -1).reshape(-1, 3)])
    V = G.reshape(-1, 3); fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); q = V[F].mean(1) - wrist - mid; q -= (q @ arm)[:, None] * arm
    if (fn * q).sum() < 0:
        F = F[:, ::-1]
    TH, SS = np.meshgrid(th, st)
    np.savez(f"{out}/sleeve.npz", P=V, F=F, ST=np.stack([TH, SS], -1).reshape(-1, 2), circ=2 * np.pi * (r0 + 0.012), length=st[-1], steps=st)
    print("الكم: نصف قطر الساعد %.1f مم، مثلثات %d، من %.3f إلى %.3f م" % (r0 * 1000, len(F), prof[0, 0], SLEEVE_END))


def main():
    out = sys.argv[1]
    z = np.load(f"{out}/basket_raw.npz"); h = np.load(f"{out}/hand_seg.npz")
    inv, keep, pw = h["inv"], h["keep"], h["pw"]
    Fw = inv[z["F"]]; ok = keep[Fw].all(1)
    # زوايا متطابقة بعد اللحام
    Fk = Fw[ok]; Uk = z["T"][z["F"][ok]].astype(float)
    dg = (Fk[:, 0] != Fk[:, 1]) & (Fk[:, 1] != Fk[:, 2]) & (Fk[:, 2] != Fk[:, 0]); Fk, Uk = Fk[dg], Uk[dg]
    used = np.unique(Fk); mp = np.full(len(pw), -1); mp[used] = np.arange(len(used)); P = pw[used]; F = mp[Fk]; UV = Uk
    d = (P - A0) @ AX

    # مقطع الساعد: مركزه ونصفا عرضيه على امتداده
    ds = np.arange(-0.10, 0.2601, 0.01); cu, cv, hu, hv = [], [], [], []
    for a in ds:
        m = np.abs(d - a) < 0.008; u = (P[m] - A0) @ XU; v = (P[m] - A0) @ XV
        cu.append((u.max() + u.min()) / 2); cv.append((v.max() + v.min()) / 2); hu.append(np.ptp(u) / 2); hv.append(np.ptp(v) / 2)
    ker = np.array([1, 2, 3, 2, 1]) / 9
    sm = lambda a: np.convolve(np.pad(a, 2, mode="edge"), ker, "valid")
    cu, cv, hu, hv = map(sm, (np.array(cu), np.array(cv), np.array(hu), np.array(hv)))
    fcu, fcv, fhu, fhv = (lambda x, a=a: np.interp(x, ds, a) for a in (cu, cv, hu, hv))

    # الساعد: الأصل ثم نسخة معكوسة منه، فتستمر الخامة بلا فاصل إلى ما تحت الكم
    P1, F1, U1, d1 = clip_plane(P, F, UV, d, D1, True)
    seg = clip_plane(P1, F1, U1, d1, D_LO, False)
    SP, SF, SU, SD = seg
    # إبقاء قطعة الساعد وحدها، إذ قد يبقى من اليد ما هو تحت المستوى
    parts = [(P1, F1, U1, d1, d1)]
    L = D1 - D_LO
    parts.append((SP, SF[:, ::-1], SU[:, ::-1], SD, 2 * D1 - SD))

    Ps, Fs, Us, Ds = [], [], [], []
    n = 0
    grow = lambda x: 1 + 0.07 * smooth(D1, D1 + 0.20, x)
    slim = lambda x: 1 - 0.06 * smooth(-0.075, 0.03, x) - 0.07 * smooth(0.03, 0.26, x)
    for p, f, uv, dsrc, dnew in parts:
        rel = p - A0; u, v = rel @ XU, rel @ XV
        base = dsrc if dnew is dsrc else None
        g = np.where(dnew > D1, 1.0, 0.0)
        cs = np.minimum(dsrc, D1); cn = np.minimum(dnew, D1)
        su = np.where(g > 0, fhu(cn) / fhu(cs) * grow(dnew), 1.0); sv = np.where(g > 0, fhv(cn) / fhv(cs) * grow(dnew), 1.0)
        cu_n, cv_n = fcu(cn), fcv(cn)
        k = slim(dnew)
        # مركز التنحيف يتبع محور الساعد، ويخف تدريجياً داخل الكف
        uu = cu_n + (u - fcu(cs)) * su * k; vv = cv_n + (v - fcv(cs)) * sv * k
        near = dnew < -0.10
        uu = np.where(near, u, uu); vv = np.where(near, v, vv)
        Ps.append(A0 + uu[:, None] * XU + vv[:, None] * XV + dnew[:, None] * AX)
        Fs.append(f + n); Us.append(uv); Ds.append(dnew); n += len(p)
    P = np.vstack(Ps); F = np.vstack(Fs); UV = np.vstack(Us); D = np.concatenate(Ds)
    # لحام الوصلات
    tree = cKDTree(P); pairs = tree.query_pairs(2e-5, output_type="ndarray"); root = np.arange(len(P))
    for a, b in pairs:
        ra, rb = root[a], root[b]
        while root[ra] != ra: ra = root[ra]
        while root[rb] != rb: rb = root[rb]
        root[max(ra, rb)] = min(ra, rb)
    for i in range(len(root)):
        r = i
        while root[r] != r: r = root[r]
        root[i] = r
    F = root[F]; good = (F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 2] != F[:, 0]); F, UV = F[good], UV[good]
    used = np.unique(F); mp = np.full(len(P), -1); mp[used] = np.arange(len(used)); P, D, F = P[used], D[used], mp[F]
    P, F, UV, D = clip_plane(P, F, UV, D, D_END, True)
    be = boundary(F); far = D[be].min(1) > 0.3
    print("رؤوس", len(P), "وجوه", len(F), "| حافة مفتوحة: عند اليد", (~far).sum(), "عند نهاية الساعد", far.sum())
    # ---------- إلى فضاء السلة ----------
    T, S, per = B.ell_table(B.AO_, B.BO_)
    inset = lambda y: np.interp(-y, -B.OUTER[:, 1], B.OUTER[:, 0])

    def wrap(p):
        rel = p[:, [0, 2]] - C0; r = np.hypot(rel[:, 0], rel[:, 1]); al = np.arctan2(rel[:, 1], -rel[:, 0])
        nn = (r - np.interp(p[:, 1], WALL_Y, WALL_R)) * K
        s = (al * 0.306 * K + SHIFT) / per
        t = np.interp(np.mod(s, 1), S, T); y = B.RT + (p[:, 1] - RIM_TOP) * K + LIFT
        nn = nn + (1 - HAND) * 0.0093 * np.exp(-((y - 0.0) / 0.014) ** 2)
        N = np.stack([-np.cos(t) / B.AO_, 0 * t, np.sin(t) / B.BO_], 1); N /= np.linalg.norm(N, axis=1, keepdims=True)
        i = inset(np.minimum(y, 0))
        W = np.stack([-(B.AO_ - i) * np.cos(t), y, (B.BO_ - i) * np.sin(t)], 1)
        return W, N, nn, al, t

    W, N, nn, al, t = wrap(P)
    # الحافة المقصوصة تدخل في الجدار فلا يظهر فراغ
    bi = np.unique(be[~far]); tr = cKDTree(P[bi]); dist, ni = tr.query(P); dist *= K
    gap = np.clip(nn[bi][ni], 0, 0.03); reach = np.maximum(0.007, gap * 1.6)
    w = 1 - smooth(0, 1, dist / reach)
    near = D < 0.10
    print("بعد الحافة المقصوصة عن الجدار (مم):", np.percentile(nn[bi] * 1000, [0, 25, 50, 75, 100]).round(1))
    nn = np.where(near, nn * (1 - w) + (-0.007) * w, nn)
    Pw = W + N * nn[:, None]
    # الرسغ وما بعده كتلة واحدة
    Wr, Nr, nr, alr, tr_ = wrap(A0[None]); Prw = (Wr + Nr * nr[:, None])[0]
    phi = np.arctan2(Nr[0, 2], -Nr[0, 0]) - alr[0]
    c_, s_ = np.cos(phi), np.sin(phi)
    # دوران حول المحور الرأسي: الزاوية تزيد من -X نحو +Z
    R = np.array([[c_, 0, s_], [0, 1, 0], [-s_, 0, c_]])
    v0 = np.array([-np.cos(alr[0]), 0, np.sin(alr[0])]); assert np.allclose(R @ v0, Nr[0], atol=1e-6), (R @ v0, Nr[0])
    # الساعد يُفتح تدريجياً حول الرسغ، فينثني الجلد ولا ينكسر
    sp = np.radians(SPREAD) * smooth(-0.06, 0.075, D)
    q = (P - A0) * K @ R.T
    q = np.stack([q[:, 0] * np.cos(sp) - q[:, 2] * np.sin(sp), q[:, 1], q[:, 0] * np.sin(sp) + q[:, 2] * np.cos(sp)], 1)
    Pr = Prw + q
    b = smooth(-0.07, 0.05, D)
    Pn = Pw * (1 - b[:, None]) + Pr * b[:, None]
    # الجلد الداخل في الجدار يُملَّس، فلا تبقى فيه ثنية تلتقط الضوء
    E = np.vstack([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); E = np.vstack([E, E[:, ::-1]]); deg = np.maximum(np.bincount(E[:, 0], minlength=len(Pn)), 1)[:, None]
    k = ((1 - smooth(0.006, 0.020, dist)) * near)[:, None] * 0.6; k[bi] = 0
    for _ in range(40):
        avg = np.stack([np.bincount(E[:, 0], weights=Pn[E[:, 1], c], minlength=len(Pn)) for c in range(3)], 1) / deg
        Pn = Pn + k * (avg - Pn)
    arm = R @ AX; m_ = np.radians(SPREAD)
    arm = np.array([arm[0] * np.cos(m_) - arm[2] * np.sin(m_), arm[1], arm[0] * np.sin(m_) + arm[2] * np.cos(m_)])
    # كم يدخل في الجدار أو يبعد عنه، بعيداً عن الحافة المقصوصة
    print("زاوية الدوران", np.degrees(phi).round(1), "| الرسغ", Prw.round(4), "| اتجاه الساعد", arm.round(3))
    print("حدود اليد", Pn[D < 0.05].min(0).round(3), Pn[D < 0.05].max(0).round(3), "| حتى", Pn.max(0).round(3), Pn.min(0).round(3))
    np.savez(f"{out}/arm_high.npz", P=Pn, F=F, UV=UV, D=D * K, wrist=Prw, arm=arm, bnd=bi)
    json.dump({"wrist": Prw.tolist(), "arm": arm.tolist()}, open(f"{out}/arm.json", "w"))
    sleeve(out, Pn, D * K, Prw, arm)


if __name__ == "__main__":
    main()
