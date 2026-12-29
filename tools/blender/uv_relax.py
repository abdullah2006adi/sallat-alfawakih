"""يوازن فرد السطح (ARAP): كل مثلث يقترب من مقاسه الحقيقي، فلا تنكمش الأطراف في الخامة.

python uv_relax.py <ملف npz فيه V وF وU (لكل ركن) وpart وgain>. يكتب U الجديدة في الملف نفسه.
"""
import sys

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import splu


def flat(P):
    """إحداثيات كل مثلث في مستواه."""
    e1 = P[:, 1] - P[:, 0]; e2 = P[:, 2] - P[:, 0]
    l1 = np.linalg.norm(e1, axis=1); x = e1 / np.maximum(l1, 1e-12)[:, None]
    a = (e2 * x).sum(1); b = np.linalg.norm(e2 - a[:, None] * x, axis=1)
    z = np.zeros(len(P))
    return np.stack([np.stack([z, z], 1), np.stack([l1, z], 1), np.stack([a, np.maximum(b, 1e-9)], 1)], 1)


def signed(u):
    return ((u[:, 1, 0] - u[:, 0, 0]) * (u[:, 2, 1] - u[:, 0, 1]) - (u[:, 1, 1] - u[:, 0, 1]) * (u[:, 2, 0] - u[:, 0, 0])) / 2


def relax(P, U, iters=60, lo=0.62, hi=1.35):
    """P: (مثلثات، 3، 3) في الفضاء، وU: (مثلثات، 3، 2)."""
    n = len(P)
    if signed(U).sum() < 0:
        U = U * np.array([-1, 1])
    key = np.round(np.concatenate([P.reshape(-1, 3), U.reshape(-1, 2)], 1), 6)
    _, first, idx = np.unique(key, axis=0, return_index=True, return_inverse=True); idx = idx.ravel().reshape(-1, 3)
    u = U.reshape(-1, 2)[first].copy(); m = len(u)
    X = flat(P); A = np.abs(signed(X)); u *= np.sqrt(A.sum() / np.abs(signed(u[idx])).sum())
    # أوزان ظل التمام، موجبة دائماً
    W = np.empty((n, 3))
    for k in range(3):
        a, b = X[:, (k + 1) % 3] - X[:, k], X[:, (k + 2) % 3] - X[:, k]
        W[:, k] = np.clip((a * b).sum(1) / np.maximum(np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]), 1e-12), 0.05, 20)
    I, J, S = [], [], []
    for k in range(3):
        i, j, w = idx[:, (k + 1) % 3], idx[:, (k + 2) % 3], W[:, k]
        I += [i, j, i, j]; J += [i, j, j, i]; S += [w, w, -w, -w]
    L = coo_matrix((np.concatenate(S), (np.concatenate(I), np.concatenate(J))), shape=(m, m)).tocsc()
    L = L + coo_matrix(([1e-6 * W.mean()] * m, (range(m), range(m))), shape=(m, m)).tocsc()
    lu = splu(L)
    best = u.copy()
    for it in range(iters):
        t = u[idx]
        C = np.zeros((n, 2, 2))
        for k in range(3):
            i, j = (k + 1) % 3, (k + 2) % 3
            C += W[:, k, None, None] * (t[:, i] - t[:, j])[:, :, None] * (X[:, i] - X[:, j])[:, None, :]
        Us, s, Vt = np.linalg.svd(C)
        sg = np.sign(np.linalg.det(Us @ Vt)); Us[:, :, 1] *= sg[:, None]
        R = Us @ Vt
        rhs = np.zeros((m, 2))
        for k in range(3):
            i, j = (k + 1) % 3, (k + 2) % 3
            v = W[:, k, None] * np.einsum("nab,nb->na", R, X[:, i] - X[:, j])
            np.add.at(rhs, idx[:, i], v); np.add.at(rhs, idx[:, j], -v)
        new = lu.solve(rhs); new -= new.mean(0)
        flips = (signed(new[idx]) <= 0).sum()
        # يتوقف قبل أن ينقلب مثلث
        if flips > (signed(u[idx]) <= 0).sum():
            for f in (0.5, 0.25, 0.1):
                mid = u + f * (new - u)
                if (signed(mid[idx]) <= 0).sum() <= (signed(u[idx]) <= 0).sum():
                    new = mid; break
            else:
                break
        u = new; best = u
    r = np.sqrt(np.abs(signed(best[idx])) / np.maximum(A, 1e-12))
    print("  مثلثات %d، تكرار %d، مقلوب %d، نسبة المقياس p5 %.2f p50 %.2f p95 %.2f" % (n, it + 1, (signed(best[idx]) <= 0).sum(), *np.percentile(r, [5, 50, 95])))
    return best[idx]


if __name__ == "__main__":
    z = dict(np.load(sys.argv[1]))
    V, F, U, part = z["V"], z["F"], z["U"].copy(), z["part"]
    x = 0.0
    for k in np.unique(part):
        m = part == k
        q = relax(V[F[m]], U[m]) * z["gain"][k]
        q -= q.reshape(-1, 2).min(0); q[..., 0] += x; x = q[..., 0].max() + 0.01
        U[m] = q
    z["U"] = U
    np.savez(sys.argv[1], **z)