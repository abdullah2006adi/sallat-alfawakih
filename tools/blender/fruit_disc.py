"""إسقاط الثمار: نصفها الأمامي قرص في الخامة، والخلفي مرآته، فلا يظهر درز في أي جهة.

القرص: البعد عن مركزه يساوي الزاوية عن محور Z (نحو الناظر)، وحافته عند 90 درجة. تحته شريط للعنق والورقة.
"""
import numpy as np

N = 1024
CX, CY, R0 = 0.5, 0.444, 0.430  # مركز القرص ونصف قطره بنسبة الخامة، والرأسي من الأعلى
STRIP = 0.893  # بداية الشريط السفلي


def disc_dirs(n=N):
    """اتجاه كل بكسل. خارج القرص يستمر إلى ما بعد 90 درجة، وهو مرآة الداخل."""
    x = (np.arange(n) + 0.5) / n - CX; y = CY - (np.arange(n) + 0.5) / n
    X, Y = np.meshgrid(x, y); rho = np.hypot(X, Y); th = rho / R0 * np.pi / 2
    k = np.sin(th) / np.maximum(rho, 1e-9)
    return np.stack([X * k, Y * k, np.cos(th)], -1), rho <= R0


def uv_of(d):
    """إحداثيات الخامة لاتجاه، والمصدر أعلى اليسار. الخلفي يُطوى على الأمامي."""
    d = d / np.linalg.norm(d, axis=-1, keepdims=True)
    th = np.arccos(np.clip(np.abs(d[..., 2]), 0, 1)); s = np.maximum(np.hypot(d[..., 0], d[..., 1]), 1e-9)
    r = th / (np.pi / 2) * R0
    return np.stack([CX + d[..., 0] / s * r, CY - d[..., 1] / s * r], -1)


def fold(img):
    """يملأ خارج القرص بمرآة داخله، فتستمر الخامة عبر الحافة."""
    n = img.shape[0]
    x = (np.arange(n) + 0.5) / n - CX; y = CY - (np.arange(n) + 0.5) / n
    X, Y = np.meshgrid(x, y); rho = np.hypot(X, Y); out = rho > R0
    r2 = np.clip(2 * R0 - rho[out], 0, R0); k = r2 / rho[out]
    u = (CX + X[out] * k) * n - 0.5; v = (CY - Y[out] * k) * n - 0.5
    res = img.copy(); res[out] = bilinear(img, u, v)
    return res


def bilinear(img, u, v):
    h, w = img.shape[:2]
    x0 = np.clip(np.floor(u).astype(int), 0, w - 2); y0 = np.clip(np.floor(v).astype(int), 0, h - 2)
    fx = np.clip(u - x0, 0, 1); fy = np.clip(v - y0, 0, 1)
    if img.ndim == 3:
        fx, fy = fx[..., None], fy[..., None]
    return (img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx) * (1 - fy) + (img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx) * fy
