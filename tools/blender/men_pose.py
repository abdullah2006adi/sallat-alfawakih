"""وقفات الاختبار، ونسخة numpy من حل الهيكل في src/render/rig.ts (نفس المعادلات)، وتطبيق الجلد الخطي كما في three.js.
كل شيء هنا بأمتار glTF: x موجب يسار الرجل، وy إلى أعلى، وz أمامه.
"""
import math

import numpy as np

from men_data import BONES, PARENT

X, Y, Z = np.eye(3)
rad = math.radians


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def rot(axis, a):
    x, y, z = unit(axis)
    c, s = math.cos(a), math.sin(a)
    t = 1 - c
    return np.array([[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]])


def log(R):
    a = math.acos(max(-1, min(1, (np.trace(R) - 1) / 2)))
    if a < 1e-9:
        return X, 0.0
    return unit([R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1]]), a


def part(R, k):
    ax, a = log(R)
    return rot(ax, a * k)


def turn(e):
    return rot(Y, e[1]) @ rot(X, e[0]) @ rot(Z, e[2])


def basis(u, b):
    u = unit(u)
    y = np.asarray(b, float) - u * np.dot(b, u)
    y = unit(y)
    return np.stack([u, y, np.cross(u, y)], 1)


def smooth(t):
    t = min(1, max(0, t))
    return t * t * (3 - 2 * t)


class Hand:
    def __init__(self, palm, normal, fingers, pole, curl=0.0):
        self.palm, self.normal, self.fingers, self.pole, self.curl = map(lambda v: np.array(v, float), (palm, normal, fingers, pole, curl))


class Rig:
    """joints بالأمتار، وpalm وnormal لكل يد."""

    def __init__(self, joints, palm, normal):
        self.rest = {k: np.array(v, float) for k, v in joints.items()}
        self.palm = {k: np.array(v, float) for k, v in palm.items()}
        self.normal = {k: unit(v) for k, v in normal.items()}
        self.pole = {s: self._pole(s) for s in "LR"}
        self.pos = {k: v.copy() for k, v in self.rest.items()}
        self.rot = {k: np.eye(3) for k in self.rest}

    def _pole(self, s):
        S, E, W = (self.rest[k + s] for k in ("upperArm", "foreArm", "hand"))
        d = unit(W - S)
        off = E - S
        off = off - d * off.dot(d)
        if np.linalg.norm(off) < 0.012:
            off = np.array([0.25 if s == "L" else -0.25, 0, -1]) + d * d[2]
        return unit(off)

    def fk(self, j):
        p = PARENT[j]
        self.pos[j] = self.pos[p] + self.rot[p] @ (self.rest[j] - self.rest[p])

    def hang(self, s, chest_pos, chest_rot):
        c = self.rest["chest"]
        return Hand(chest_pos + chest_rot @ (self.palm[s] - c), chest_rot @ self.normal[s],
                    chest_rot @ unit(self.rest["fingers" + s] - self.rest["hand" + s]), chest_rot @ self.pole[s])

    def solve(self, p):
        P, R, rest = self.pos, self.rot, self.rest
        P["root"], R["root"] = np.zeros(3), np.eye(3)
        P["pelvis"] = rest["pelvis"] + np.array(p.get("shift", (0, 0, 0)), float)
        R["pelvis"] = turn([rad(v) for v in p.get("hips", (0, 0, 0))])
        q = turn([rad(v) for v in p.get("torso", (0, 0, 0))])
        R["spine"] = R["pelvis"] @ part(q, 0.46)
        R["chest"] = R["pelvis"] @ q
        for j in ("spine", "chest", "neck"):
            self.fk(j)
        look = np.array(p.get("look", (0, 1.5, 5)), float)
        l = R["chest"].T @ (look - (P["neck"] + Y * 0.12))
        yaw = max(-1.05, min(1.05, math.atan2(l[0], max(0.05, l[2]))))
        pitch = max(-0.46, min(0.62, -math.atan2(l[1], math.hypot(l[0], l[2])))) + p.get("nod", 0)
        tilt = p.get("tilt", 0)
        R["neck"] = R["chest"] @ turn((pitch * 0.4, yaw * 0.42, tilt * 0.4))
        self.fk("head")
        R["head"] = R["chest"] @ turn((pitch, yaw, tilt))
        for s in "LR":
            h = p.get(s)
            self.arm(s, h if h else self.hang(s, P["chest"], R["chest"]), p.get("shrug", 0))
            self.leg(s, p.get("heel" + s, 0))
        return self

    def arm(self, s, h, shrug):
        P, R, rest = self.pos, self.rot, self.rest
        clav, up, fo, wr = "clav" + s, "upperArm" + s, "foreArm" + s, "hand" + s
        sg = 1 if s == "L" else -1
        self.fk(clav)
        R[clav] = R["chest"].copy()
        self.fk(up)
        want = R["chest"].T @ (h.palm - P[up])
        lift = smooth((want[1] + 0.25) / 0.85) * rad(27) + shrug * rad(9)
        swing = max(-0.8, min(1, want[2] / 0.6)) * rad(15)
        R[clav] = R[clav] @ rot(Z, sg * lift) @ rot(Y, -sg * swing)
        self.fk(up)
        fr = unit(rest["fingers" + s] - rest[wr])
        R[wr] = basis(h.fingers, h.normal) @ basis(fr, self.normal[s]).T
        target = h.palm - R[wr] @ (self.palm[s] - rest[wr])
        self.limb(up, fo, wr, target, h.pole, self.pole[s])
        ax = unit(rest[wr] - rest[fo])
        a, ang = log(R[fo].T @ R[wr])
        w, v = math.cos(ang / 2), a * math.sin(ang / 2)
        d = v.dot(ax)
        tw = 2 * math.atan2(d, w)
        tw = (tw + math.pi) % (2 * math.pi) - math.pi
        self.twist = getattr(self, "twist", {})
        self.twist[s] = math.degrees(tw)
        R[fo] = R[fo] @ rot(ax, tw * 0.55)
        hinge = unit(np.cross(fr, self.normal[s]))
        for f, k in (("fingers" + s, 0.95), ("thumb" + s, 0.35)):
            self.fk(f)
            R[f] = R[wr] @ rot(hinge, float(h.curl) * k)

    def leg(self, s, heel):
        P, R, rest = self.pos, self.rot, self.rest
        self.fk("thigh" + s)
        a = rest["foot" + s]
        toe = np.array([a[0], 0.02, a[2] + 0.13])
        R["foot" + s] = rot(X, heel)
        pole = np.array([0.22 if s == "L" else -0.22, 0, 1.0])
        self.limb("thigh" + s, "shin" + s, "foot" + s, toe + R["foot" + s] @ (a - toe), pole, pole, True)

    def limb(self, a, b, c, target, pole, pole_rest, leg=False):
        P, R, rest = self.pos, self.rot, self.rest
        l1, l2 = np.linalg.norm(rest[b] - rest[a]), np.linalg.norm(rest[c] - rest[b])
        d = target - P[a]
        far = np.linalg.norm(d)
        self.reach = getattr(self, "reach", {})
        self.reach[a] = far / (l1 + l2)
        D = min((l1 + l2) * (0.9995 if leg else 0.998), max(abs(l1 - l2) + 0.02, far))
        d = d / max(far, 1e-6)
        along = (l1 * l1 - l2 * l2 + D * D) / (2 * D)
        out = math.sqrt(max(0, l1 * l1 - along * along))
        side = unit(pole - d * np.dot(pole, d))
        P[b] = P[a] + d * along + side * out
        P[c] = P[a] + d * D
        for j, f, t in ((a, a, b), (b, b, c)):
            R[j] = basis(P[t] - P[f], side) @ basis(rest[t] - rest[f], pole_rest).T

    def skin(self, V, W, N=None):
        """W بترتيب BONES. يعيد المواضع والنواظم كما يحسبها three.js."""
        out = np.zeros_like(V)
        n = np.zeros_like(V)
        for i, b in enumerate(BONES):
            w = W[:, i:i + 1]
            k = w[:, 0] > 0
            if not k.any():
                continue
            out[k] += w[k] * ((V[k] - self.rest[b]) @ self.rot[b].T + self.pos[b])
            if N is not None:
                n[k] += w[k] * (N[k] @ self.rot[b].T)
        if N is None:
            return out
        return out, n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


def poses(rig):
    """وقفات الاختبار الست وما يلزمها. كل الأرقام نسبةً إلى الكتف وطول الذراع حتى تصلح للرجال الثلاثة."""
    r = rig.rest
    S = {s: r["upperArm" + s] for s in "LR"}
    n = np.linalg.norm
    A = n(r["foreArmR"] - S["R"]) + n(r["handR"] - r["foreArmR"]) + n(rig.palm["R"] - r["handR"])
    H = r["head"]

    def at(s, x, y, z):  # نسبةً إلى الكتف، بوحدة طول الذراع، وx موجب إلى الخارج
        sg = 1 if s == "L" else -1
        return S[s] + np.array([sg * x, y, z]) * A

    def v(s, x, y, z):
        return unit([x if s == "L" else -x, y, z])

    out = {}
    out["rest"] = {}
    out["blink"] = {}
    out["a-reach"] = {"torso": (-5, 8, -8), "look": (-0.5, 2.6, 1.2), "heelR": 0.4, "heelL": 0.3, "shift": (0, 0.045, 0.03), "shrug": 0.6,
                      "R": Hand(at("R", 0.04, 1.16, 0.26), v("R", -0.1, 0.8, 0.5), v("R", -0.2, 0.75, 0.6), v("R", 0.8, -0.6, 0.15), 0.35)}
    out["b-windup"] = {"hips": (-3, -14, 0), "torso": (-10, -30, -4), "look": (0, 1.5, 5),
                       "R": Hand(H + np.array([-0.24, 0.16, -0.20]), v("R", 0.0, 0.2, 1), v("R", 0.1, 0.75, -0.65), v("R", 1, 0.15, -0.35), 0.45),
                       "L": Hand(at("L", 0.0, -0.05, 0.86), v("L", -0.3, -0.9, 0.1), v("L", -0.1, 0.1, 1), v("L", 0.7, -0.7, 0), 0.1)}
    out["b-release"] = {"hips": (6, 10, 0), "torso": (10, 16, 2), "look": (0, 1.3, 5),
                        "R": Hand(at("R", -0.05, 0.72, 0.62), v("R", 0, -0.45, 0.9), v("R", 0, 0.8, 0.6), v("R", 1, 0.0, 0.3), 0.05)}
    out["c-side"] = {"hips": (0, -16, 0), "torso": (4, -26, -8), "look": (0, 1.5, 5),
                     "R": Hand(at("R", 0.78, -0.12, -0.50), v("R", 0.1, 0.1, 1), v("R", 1, 0, -0.2), v("R", 0.1, -1, -0.5), 0.45)}
    out["c-side-end"] = {"hips": (2, 16, 0), "torso": (8, 24, 4), "look": (0, 1.4, 5),
                         "R": Hand(at("R", -0.30, -0.10, 0.88), v("R", -0.9, 0.2, 0.3), v("R", -0.35, 0, 1), v("R", 0.8, -0.6, 0.1), 0.05)}
    out["d-under"] = {"hips": (6, -8, 0), "torso": (14, -14, 0), "look": (0, 1.3, 5), "shift": (0, -0.04, 0),
                      "R": Hand(at("R", 0.12, -0.62, -0.72), v("R", 0, -0.45, 0.9), v("R", 0.05, -0.85, -0.5), v("R", 0.3, 0.2, -1), 0.45)}
    out["d-under-end"] = {"hips": (2, 8, 0), "torso": (2, 10, 0), "look": (0, 1.5, 5),
                          "R": Hand(at("R", -0.08, 0.16, 0.92), v("R", 0, 0.85, 0.1), v("R", -0.05, 0.3, 1), v("R", 0.4, -1, 0.1), 0.1)}
    e = {"shift": (-0.04, -0.43, -0.13), "hips": (36, 6, 0), "torso": (40, 14, 8), "look": (-0.1, 0.0, 0.75), "heelR": 0.42, "heelL": 0.14,
         "R": Hand((-0.24, 0.11, 0.40), v("R", -0.45, -0.85, 0.1), v("R", 0.05, -0.45, 0.88), v("R", 0.85, 0.3, -0.4), 0.45)}
    rig.solve(e)
    e["L"] = Hand(rig.pos["shinL"] + np.array([0.01, 0.062, 0.05]), v("L", -0.1, -0.85, -0.5), v("L", -0.25, -0.5, 0.85), v("L", 0.9, 0.25, -0.4), 0.15)
    out["e-pick"] = e  # اليمنى إلى ثمرة على الأرض، واليسرى على الركبة المثنية
    out["f-twistL"] = {"torso": (0, 45, 0), "look": (5, 1.5, 3)}
    out["f-twistR"] = {"torso": (0, -45, 0), "look": (-5, 1.5, 3)}
    out["g-hold"] = {"look": (0, 1.4, 5), "R": Hand(at("R", -0.18, -0.36, 0.56), v("R", -0.35, 0.9, 0.0), v("R", -0.35, 0.2, 1), v("R", 0.7, -0.6, -0.4), 0.7)}
    return out
