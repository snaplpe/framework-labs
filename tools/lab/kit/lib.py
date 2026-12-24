"""The model maker: solid shapes with eased edges, turned and bent rods, cushions, cloth and leaves, put together into named pieces that can come apart.

Everything is in metres: x across, y up from the floor, z towards the front. A model is written once and made twice: Q = 1 is the Max version, Q = 0 the light one.
Every surface carries its texture coordinates in metres, laid along the longest way of the piece (so that the grain of wood runs along a leg or a rail).
"""
import ctypes, math, os, subprocess
import numpy as np
import mapbox_earcut as earcut
from scipy.spatial import ConvexHull

HERE = os.path.dirname(os.path.abspath(__file__))
_so = '/tmp/kit.so'
if not os.path.exists(_so) or os.path.getmtime(_so) < os.path.getmtime(f'{HERE}/kit.c'): subprocess.check_call(['gcc', '-O3', '-march=native', '-ffast-math', '-shared', '-fPIC', '-o', _so, f'{HERE}/kit.c', '-lm', '-lpthread'])
C = ctypes.CDLL(_so); _p = lambda a, t: a.ctypes.data_as(ctypes.POINTER(t))
Q = 1                                                                          # 1 Max, 0 light
def quality(q):
    global Q; Q = q
def seg(hi, lo=None): return hi if Q else (lo if lo is not None else max(3, hi // 4))
V = lambda *a: np.array(a, dtype=np.float64)
rad = math.radians
_rng = np.random.default_rng(7)
def reseed(n):
    global _rng; _rng = np.random.default_rng(n)
def rnd(a=0.0, b=1.0, n=None): return _rng.uniform(a, b, n)


class Mesh:
    """Points, a normal and a texture place for each, and triangles."""
    def __init__(s, p, n, uv, t): s.p, s.n, s.uv, s.t = np.asarray(p, float).reshape(-1, 3), np.asarray(n, float).reshape(-1, 3), np.asarray(uv, float).reshape(-1, 2), np.asarray(t, np.int64).reshape(-1, 3)
    def copy(s): return Mesh(s.p.copy(), s.n.copy(), s.uv.copy(), s.t.copy())
    def move(s, x=0, y=0, z=0): m = s.copy(); m.p += (x, y, z); return m
    def at(s, c): return s.move(*c)
    def mat(s, M):
        M = np.asarray(M, float); m = s.copy(); m.p = m.p @ M.T; N = np.linalg.inv(M); m.n = m.n @ N; m.n /= np.maximum(np.linalg.norm(m.n, axis=1, keepdims=True), 1e-12)
        if np.linalg.det(M) < 0: m.t = m.t[:, ::-1]
        return m
    def rot(s, axis, deg, about=(0, 0, 0)):
        a = {'x': (1, 0, 0), 'y': (0, 1, 0), 'z': (0, 0, 1)}.get(axis, axis); return s.move(*(-np.array(about))).mat(rotation(a, deg)).move(*about)
    def scale(s, x=1, y=1, z=1): return s.mat(np.diag((x, y, z)))
    def mirror(s, axis='x'): return s.mat(np.diag([-1 if a == axis else 1 for a in 'xyz']))
    def bend(s, fn):
        """Move every point by a function of where it is, and turn the normals with it."""
        m = s.copy(); m.p = fn(s.p); h = 1e-4; J = np.stack([(fn(s.p + np.eye(3)[k] * h) - fn(s.p - np.eye(3)[k] * h)) / (2 * h) for k in range(3)], 2); inv = np.linalg.inv(J); m.n = np.einsum('ij,ijk->ik', s.n, inv); m.n /= np.maximum(np.linalg.norm(m.n, axis=1, keepdims=True), 1e-12); return m
    def tex(s, k=1, turn=0, off=(0, 0)):
        m = s.copy(); a = rad(turn); c, d = math.cos(a), math.sin(a); m.uv = (m.uv @ np.array([[c, d], [-d, c]])) * k + off; return m
    def lo(s): return s.p.min(0)
    def hi(s): return s.p.max(0)
    def vol(s): a, b, c = s.p[s.t[:, 0]], s.p[s.t[:, 1]], s.p[s.t[:, 2]]; return abs(np.einsum('ij,ij->i', a, np.cross(b, c)).sum() / 6)
def rotation(a, deg):
    a = np.array(a, float); a /= np.linalg.norm(a); t = rad(deg); K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]]); return np.eye(3) + math.sin(t) * K + (1 - math.cos(t)) * K @ K
def merge(*ms):
    ms = [m for m in (ms[0] if len(ms) == 1 and isinstance(ms[0], (list, tuple)) else ms) if m is not None and len(m.t)]; o = np.cumsum([0] + [len(m.p) for m in ms]); return Mesh(np.vstack([m.p for m in ms]), np.vstack([m.n for m in ms]), np.vstack([m.uv for m in ms]), np.vstack([m.t + o[i] for i, m in enumerate(ms)]))
def shade(p, t, angle=35, uv=None, along=None):
    """Triangles without normals: soft where the surface bends gently, crisp where it turns sharply; texture laid on from the six sides."""
    p = np.asarray(p, np.float32); t = np.asarray(t, np.int32); out = np.zeros((3 * len(t), 3), np.float32); C.soften(_p(np.ascontiguousarray(p), ctypes.c_float), _p(np.ascontiguousarray(t), ctypes.c_int), len(t), ctypes.c_float(math.cos(rad(angle))), _p(out, ctypes.c_float))
    P = p[t.ravel()].astype(float); m = Mesh(P, out, np.zeros((len(P), 2)) if uv is None else np.asarray(uv)[t.ravel()], np.arange(len(P)).reshape(-1, 3)); return m if uv is not None else boxmap(m, along)
def boxmap(m, along=None):
    """Texture places in metres from the six sides, u along `along` (or the longest way)."""
    e = m.hi() - m.lo(); a = int(np.argmax(e)) if along is None else along; o = [k for k in range(3) if k != a]; T = m.t; fn = np.cross(m.p[T[:, 1]] - m.p[T[:, 0]], m.p[T[:, 2]] - m.p[T[:, 0]]); d = np.argmax(np.abs(fn) * (1, 1, 1), 1); P = m.p[T.ravel()]; N = m.n[T.ravel()]; uv = np.zeros((len(P), 2)); dd = np.repeat(d, 3)
    for k in range(3): s = dd == k; uv[s] = P[s][:, [a, o[1] if k == o[0] else o[0]]] if k != a else P[s][:, o]
    return Mesh(P, N, uv, np.arange(len(P)).reshape(-1, 3))
def grid(P, uv=None, flip=False, wrap_u=False, wrap_v=False, normals=None):
    """A sheet of points, rows x columns x 3."""
    P = np.asarray(P, float); r, c = P.shape[:2]; du = np.gradient(P, axis=1) if c > 1 else P * 0; dv = np.gradient(P, axis=0) if r > 1 else P * 0
    if wrap_u: d = P[:, 1] - P[:, -2]; du[:, 0] = du[:, -1] = d
    if wrap_v: d = P[1] - P[-2]; dv[0] = dv[-1] = d
    n = np.cross(du, dv) if normals is None else np.asarray(normals, float); L = np.linalg.norm(n, axis=2, keepdims=True); bad = L[..., 0] < 1e-12; n = n / np.maximum(L, 1e-12)
    if bad.any():                                                                  # (a pole: the mean of the ring next to it)
        for i in range(r):
            if bad[i].all(): q = n[min(i + 1, r - 1) if i == 0 else i - 1]; m = q.mean(0); n[i] = m / max(np.linalg.norm(m), 1e-9)
    if uv is None: lu = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P[r // 2], axis=0), axis=1))]); lv = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P[:, c // 2], axis=0), axis=1))]); uv = np.stack(np.meshgrid(lu, lv), 2)
    i = np.arange((r - 1) * c).reshape(r - 1, c)[:, :-1].ravel(); t = np.concatenate([np.stack([i, i + 1, i + c + 1], 1), np.stack([i, i + c + 1, i + c], 1)]); m = Mesh(P.reshape(-1, 3), n.reshape(-1, 3), np.asarray(uv).reshape(-1, 2), t)
    a, b, d = m.p[t[:, 0]], m.p[t[:, 1]], m.p[t[:, 2]]; m.t = t[np.linalg.norm(np.cross(b - a, d - a), axis=1) > 1e-13]
    if flip: m.t = m.t[:, ::-1]; m.n = -m.n
    return m

# ---------- solids ----------
def box(s, r=0.003, n=None, div=(1, 1, 1), along=None):
    """A block with rounded edges, its middle at 0. n: steps in the rounding. div: extra cuts, for bending it afterwards."""
    h = np.array(s, float) / 2; n = (3 if r > 0.004 else 2 if r > 0.0012 else 1) if n is None else n; n = n if Q else (1 if r > 0.006 else 0); r = min(r, h.min() * 0.98); along = int(np.argmax(h)) if along is None else along; out = []
    if n == 0 or r <= 1e-6: r = 0; n = 0
    def line(k):                                                                   # places along one axis: on the cube, on the inner box, unrolled
        d = max(1, div[k]) if Q else max(1, (div[k] + 1) // 2); m = np.linspace(-(h[k] - r), h[k] - r, d + 1); th = np.linspace(math.pi / 4, 0, n + 1)[:-1] if n else np.zeros(0); return np.concatenate([-(h[k] - r) - r * np.tan(th), m, (h[k] - r) + r * np.tan(th[::-1])]), np.concatenate([-(h[k] - r) - r * th, m, (h[k] - r) + r * th[::-1]])
    for a in range(3):
        u, v = [(1, 2), (2, 0), (0, 1)][a]; (pu, au), (pv, av) = line(u), line(v); U, W = np.meshgrid(pu, pv)
        for sg in (1, -1):
            q = np.zeros(U.shape + (3,)); q[..., u] = U; q[..., v] = W; q[..., a] = sg * h[a]
            if r > 0: inner = np.clip(q, -(h - r), h - r); d = q - inner; d /= np.maximum(np.linalg.norm(d, axis=2, keepdims=True), 1e-12); p = inner + r * d
            else: d = np.zeros_like(q); d[..., a] = sg; p = q
            AU, AV = np.meshgrid(au, av); at = {u: AU, v: AV}; g = along if along != a else u; w = [k for k in (u, v) if k != g][0]; out.append(grid(p, np.stack([at[g], at[w]], 2), flip=sg < 0, normals=d * sg if sg < 0 else d))
    return merge(out)
def cyl(r, h, r2=None, bevel=0.001, n=32, steps=2, along='y', div=1):
    """A round bar standing on end (or lying along x or z), its middle at 0; r2: its radius at the top."""
    r2 = r if r2 is None else r2; b = min(bevel, min(r, r2) * 0.6, h * 0.45); st = steps if Q else (1 if b > 0.004 else 0); arc = [(b * (1 - math.sin(t)), b * (1 - math.cos(t))) for t in np.linspace(0, math.pi / 2, st + 1)] if st else [(0, 0)]
    pr = [(0, -h / 2)] + [(r - x, -h / 2 + y) for x, y in arc] + [(r + (r2 - r) * i / div, -h / 2 + h * i / div) for i in range(1, div)] + [(r2 - x, h / 2 - y) for x, y in arc[::-1]] + [(0, h / 2)]
    return stand(lathe(pr, n), along)
def stand(m, along):
    return m if along == 'y' else m.rot('z', -90) if along == 'x' else m.rot('x', 90)
def lathe(pr, n=48, angle=32, turn=360):
    """Turned on a lathe: a profile of (radius, height) from the bottom up (its right side is outside)."""
    n = seg(n, max(8, n // 3)); pr = np.array(pr, float); keep = np.concatenate([[True], np.linalg.norm(np.diff(pr, axis=0), axis=1) > 1e-7]); pr = pr[keep]; d = np.diff(pr, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True); fn = np.stack([d[:, 1], -d[:, 0]], 1); rows = []; lim = math.cos(rad(angle)); L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))])
    runs, cur = [], [(0, fn[0])]                                                  # split where the profile has a corner
    for i in range(1, len(pr) - 1):
        if fn[i - 1] @ fn[i] >= lim: m = fn[i - 1] + fn[i]; cur.append((i, m / np.linalg.norm(m)))
        else: cur.append((i, fn[i - 1])); runs.append(cur); cur = [(i, fn[i])]
    cur.append((len(pr) - 1, fn[-1])); runs.append(cur); a = np.linspace(0, rad(turn), n + 1); c, s = np.cos(a), np.sin(a); R = max(pr[:, 0].max() * 0.8, 1e-4)
    for run in runs:
        i = [x[0] for x in run]; N = np.array([x[1] for x in run]); P = np.stack([pr[i, 0][:, None] * c, np.repeat(pr[i, 1][:, None], n + 1, 1), -pr[i, 0][:, None] * s], 2); NN = np.stack([N[:, :1] * c, np.repeat(N[:, 1:], n + 1, 1), -N[:, :1] * s], 2); flat = abs(N[:, 1]).min() > 0.9
        uv = np.stack([P[..., 0], P[..., 2]], 2) if flat else np.stack([np.repeat(L[i][:, None], n + 1, 1), np.repeat((a * R)[None], len(i), 0)], 2); rows.append(grid(P, uv, normals=NN))
    return merge(rows)
def ball(r, n=32, squash=(1, 1, 1)): k = seg(n // 2, 6); return lathe([(r * math.cos(t), r * math.sin(t)) for t in np.linspace(-math.pi / 2, math.pi / 2, k + 1)], n, 180).scale(*squash)
def smooth(path, r=0.03, n=6, closed=False):
    """A path of straight runs with its corners rounded to radius r (a number, or one for every point)."""
    P = [np.array(p, float) for p in path]; k = len(P); R = [r] * k if np.isscalar(r) else r; n = seg(n, 2); out = []
    for i in range(k):
        if not closed and i in (0, k - 1): out.append(P[i]); continue
        a, b, c = P[i - 1], P[i], P[(i + 1) % k]; u, v = a - b, c - b; lu, lv = np.linalg.norm(u), np.linalg.norm(v); u, v = u / lu, v / lv; ang = math.acos(np.clip(u @ v, -1, 1))
        if ang > math.pi - 1e-3 or R[i] <= 0: out.append(b); continue
        d = min(R[i] / math.tan(ang / 2), 0.49 * lu, 0.49 * lv); rr = d * math.tan(ang / 2); m = (u + v) / np.linalg.norm(u + v); o = b + m * rr / math.sin(ang / 2); s, e = b + u * d - o, b + v * d - o; w = math.pi - ang
        for t in np.linspace(0, 1, n + 1): out.append(o + (math.sin((1 - t) * w) * s + math.sin(t * w) * e) / math.sin(w))
    return np.array(out)
def curve(pts, n=24, closed=False):
    """A smooth line through points (Catmull-Rom)."""
    P = np.array(pts, float); k = len(P); m = seg(n, max(6, n // 3)); t = np.linspace(0, k if closed else k - 1, m + 1); out = []
    for x in t:
        i = min(int(x), k - 1 if closed else k - 2); f = x - i; g = (lambda j: P[j % k]) if closed else (lambda j: P[j] if 0 <= j < k else (2 * P[0] - P[1] if j < 0 else 2 * P[-1] - P[-2])); a, b, c, d = g(i - 1), g(i), g(i + 1), g(i + 2); out.append(0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3))
    return np.array(out)
def frames(P, closed=False, up=None):
    P = np.asarray(P, float); T = np.gradient(P, axis=0)
    if closed: T[0] = T[-1] = P[1] - P[-2]
    T /= np.maximum(np.linalg.norm(T, axis=1, keepdims=True), 1e-12); N = np.zeros_like(P)
    if up is not None: up = np.array(up, float); N = np.cross(up, T); N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    else:
        a = np.array([0, 1, 0.0]) if abs(T[0][1]) < 0.9 else np.array([1.0, 0, 0]); n = np.cross(a, T[0]); N[0] = n / np.linalg.norm(n)
        for i in range(1, len(P)): v = N[i - 1] - T[i] * (N[i - 1] @ T[i]); N[i] = v / max(np.linalg.norm(v), 1e-9)
        if closed: ang = math.atan2(np.cross(N[-1], N[0]) @ T[0], N[-1] @ N[0]); N = np.array([rotation(T[i], math.degrees(ang) * i / (len(P) - 1)) @ N[i] for i in range(len(P))])
    return T, N, np.cross(T, N)
def tube(path, r, n=16, closed=False, cap=True, round_end=False):
    """A round bar or pipe along a path. r: its radius, or one for every point."""
    P = np.array(path, float); n = seg(n, max(5, n // 3)); R = np.full(len(P), r, float) if np.isscalar(r) else np.asarray(r, float)
    if closed and np.linalg.norm(P[0] - P[-1]) > 1e-9: P = np.vstack([P, P[:1]]); R = np.append(R, R[0])
    T, N, B = frames(P, closed); a = np.linspace(0, 2 * math.pi, n + 1); c, s = np.cos(a), np.sin(a); d = N[:, None] * c[None, :, None] + B[:, None] * s[None, :, None]; L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]); uv = np.stack([np.repeat(L[:, None], n + 1, 1), np.repeat((a * R.max())[None], len(P), 0)], 2); g = [grid(P[:, None] + d * R[:, None, None], uv, normals=d)]
    if not closed and cap:
        for i, sg in ((0, -1), (-1, 1)):
            if round_end: k = seg(4, 2); th = np.linspace(0, math.pi / 2, k + 1); q = P[i] + (d[i][None] * np.cos(th)[:, None, None] + sg * T[i] * np.sin(th)[:, None, None]) * R[i]; nn = d[i][None] * np.cos(th)[:, None, None] + sg * T[i] * np.sin(th)[:, None, None]
            else: q = np.stack([P[i] + d[i] * R[i], np.repeat(P[i][None], n + 1, 0)]); nn = np.broadcast_to(sg * T[i], q.shape)
            g.append(grid(q, np.stack([q[..., 0], q[..., 2]], 2), flip=sg < 0, normals=nn * (-1 if sg < 0 else 1)))
    m = merge(g); return fix(m)
def fix(m):
    """Triangles that face the other way from their normals are turned round."""
    a, b, c = m.p[m.t[:, 0]], m.p[m.t[:, 1]], m.p[m.t[:, 2]]; f = np.einsum('ij,ij->i', np.cross(b - a, c - a), m.n[m.t].mean(1)) < 0; m.t[f] = m.t[f][:, ::-1]; return m
def poly_round(pts, r, n=4):
    """A flat outline with rounded corners."""
    return smooth([(x, y, 0) for x, y in pts], r, n, True)[:, :2]
def plate(outline, t, holes=(), bevel=0.001, angle=30, axis='y'):
    """A flat shape of any outline, t thick, with holes and eased edges. The outline is in x and z (axis y), x and y (axis z) or z and y (axis x)."""
    def ccw(p): p = np.array(p, float); x, y = p[:, 0], p[:, 1]; return p if (x * np.roll(y, -1) - np.roll(x, -1) * y).sum() > 0 else p[::-1]
    loops = [ccw(outline)] + [ccw(h)[::-1] for h in holes]; b = min(bevel, t * 0.45) if Q else 0; ms = []; caps = []
    for lp in loops:
        k = len(lp); e = np.roll(lp, -1, 0) - lp; L = np.linalg.norm(e, axis=1); e = e / np.maximum(L, 1e-12)[:, None]; en = np.stack([e[:, 1], -e[:, 0]], 1); pn = np.roll(en, 1, 0); dots = np.clip((en * pn).sum(1), -0.9, 1); mit = (en + pn) / (1 + dots)[:, None]; inner = lp - mit * b; caps.append(inner); u = np.concatenate([[0], np.cumsum(L)])
        for i in range(k):
            j = (i + 1) % k; na = en[i] if dots[i] < math.cos(rad(angle)) else (en[i] + pn[i]) / np.linalg.norm(en[i] + pn[i]); nb = en[i] if dots[j] < math.cos(rad(angle)) else (en[i] + en[j]) / np.linalg.norm(en[i] + en[j]); A, B2 = lp[i], lp[j]; a1, b1 = inner[i], inner[j]; h = t / 2
            rows = [(a1, b1, -h, 0.7), (A, B2, -h + b, 0), (A, B2, h - b, 0), (a1, b1, h, 0.7)] if b > 0 else [(A, B2, -h, 0), (A, B2, h, 0)]
            P = [[(x[0], y, x[1]), (w[0], y, w[1])] for x, w, y, _ in rows]; N = [[(na[0], 0, na[1]), (nb[0], 0, nb[1])] for _ in rows]
            if b > 0: N[0] = [(na[0] * .7, -.7, na[1] * .7), (nb[0] * .7, -.7, nb[1] * .7)]; N[3] = [(na[0] * .7, .7, na[1] * .7), (nb[0] * .7, .7, nb[1] * .7)]
            ms.append(grid(P, [[(u[i], y), (u[i + 1], y)] for _, _, y, _ in rows], normals=N))
    flat = np.vstack(caps); tr = earcut.triangulate_float64(flat, np.cumsum([len(c) for c in caps]).astype(np.uint32)).reshape(-1, 3)
    for sg in (1, -1): P = np.stack([flat[:, 0], np.full(len(flat), sg * t / 2), flat[:, 1]], 1); ms.append(Mesh(P, np.tile((0, sg, 0), (len(P), 1)), flat.copy(), tr))
    m = fix(merge(ms)); return m if axis == 'y' else m.mat([[1, 0, 0], [0, 0, 1], [0, 1, 0]]) if axis == 'z' else m.mat([[0, 1, 0], [0, 0, 1], [1, 0, 0]])
def sweep(profile, path, closed=False, up=(0, 1, 0), angle=30, caps=True):
    """An outline (across, up) carried along a path: mouldings, frames, rails, gaskets."""
    pr = np.array(profile, float); x, y = pr[:, 0], pr[:, 1]
    if (x * np.roll(y, -1) - np.roll(x, -1) * y).sum() < 0: pr = pr[::-1]
    P = np.array(path, float)
    if closed: P = np.vstack([P, P[:1]])
    k = len(pr); T = np.diff(P, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True); up = np.array(up, float); rows = []; e = np.roll(pr, -1, 0) - pr; L = np.linalg.norm(e, axis=1); en = np.stack([e[:, 1], -e[:, 0]], 1) / np.maximum(L, 1e-12)[:, None]; m = len(P)
    ring = []
    for i in range(m):                                                             # mitred corners
        a = T[i - 1] if i > 0 else (T[-1] if closed else T[0]); b = T[i] if i < m - 1 else (T[0] if closed else T[-1]); t = a + b; t /= np.linalg.norm(t); s = np.cross(up, a); s /= np.linalg.norm(s); u = np.cross(a, s); q = P[i] + s * pr[:, :1] * -1 + u * pr[:, 1:]; d = -((q - P[i]) @ t) / (a @ t); ring.append(q + a * d[:, None])
    ring = np.array(ring); out = []; run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]); per = np.concatenate([[0], np.cumsum(L)])
    for i in range(m - 1):
        s = np.cross(up, T[i]); s /= np.linalg.norm(s); u = np.cross(T[i], s); wn = -s * en[:, :1] + u * en[:, 1:]
        for j in range(k):
            jn = (j + 1) % k; na = wn[j] if en[j] @ en[j - 1] < math.cos(rad(angle)) else wn[j] + wn[j - 1]; nb = wn[j] if en[j] @ en[jn] < math.cos(rad(angle)) else wn[j] + wn[jn]; na, nb = na / np.linalg.norm(na), nb / np.linalg.norm(nb); out.append(grid([[ring[i][j], ring[i][jn]], [ring[i + 1][j], ring[i + 1][jn]]], [[(run[i], per[j]), (run[i], per[j + 1])], [(run[i + 1], per[j]), (run[i + 1], per[j + 1])]], normals=[[na, nb], [na, nb]]))
    if caps and not closed:
        tr = earcut.triangulate_float64(pr, np.array([k], np.uint32)).reshape(-1, 3)
        for i, sg in ((0, -1), (m - 1, 1)): out.append(Mesh(ring[i], np.tile(T[0 if sg < 0 else -1] * sg, (k, 1)), pr.copy(), tr))
    return fix(merge(out))
def hull(pts, angle=20): h = ConvexHull(np.asarray(pts, float)); return fix_out(shade(np.asarray(pts, float), h.simplices, angle))
def fix_out(m): c = m.p.mean(0); a, b, d = m.p[m.t[:, 0]], m.p[m.t[:, 1]], m.p[m.t[:, 2]]; f = np.einsum('ij,ij->i', np.cross(b - a, d - a), a - c) < 0; m.t[f] = m.t[f][:, ::-1]; return shade(m.p, m.t, 20)
def csg(a, *cuts, angle=32, along=None):
    """A solid with others cut out of it (Manifold)."""
    import manifold3d as M
    def solid(m): P = np.round(m.p, 7); u, i = np.unique(P, axis=0, return_inverse=True); t = i.reshape(-1)[m.t]; t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]; return M.Manifold(M.Mesh(vert_properties=u.astype(np.float32), tri_verts=t.astype(np.uint32)))
    r = solid(a)
    for c in cuts: r = r - solid(c)
    q = r.to_mesh(); return shade(np.array(q.vert_properties)[:, :3], np.array(q.tri_verts), angle, along=along)

# ---------- soft things ----------
def noise(p, f=6.0, seed=0, octaves=3):
    """Smooth random numbers between about -1 and 1 for places in space."""
    p = np.asarray(p, float); out = np.zeros(p.shape[:-1]); a, s = 1.0, 0
    for o in range(octaves):
        q = p * f * 2 ** o + 17.3 * (o + seed * 3.7); i = np.floor(q).astype(np.int64); w = q - i; w = w * w * w * (w * (w * 6 - 15) + 10); v = 0
        for c in range(8): d = [(c >> k) & 1 for k in range(3)]; h = (i[..., 0] + d[0]) * 374761393 + (i[..., 1] + d[1]) * 668265263 + (i[..., 2] + d[2]) * 2147483647 + o * 1274126177; h = (h ^ (h >> 13)) * 1274126177; h = (h ^ (h >> 16)) & 0xffffff; g = 1.0; [None for _ in ()]; g = np.prod([w[..., k] if d[k] else 1 - w[..., k] for k in range(3)], 0); v = v + g * (h / 0x7fffff - 1)
        out += a * v; s += a; a *= 0.5
    return out / s
def cushion(s, puff=0.45, r=0.03, piping=0.0, crease=0.004, seed=1, n=26, corner=0.35, sag=0.0):
    """A filled cushion lying flat (y up), its middle at 0. puff: how round it is; piping: the cord round its seam; crease: how much the cloth wrinkles."""
    h = np.array(s, float) / 2; k = seg(n, 7); t = np.linspace(-1, 1, k + 1); t = np.sign(t) * np.abs(t) ** 0.8; U, W = np.meshgrid(t, t); out = []
    # the outline pulls in between the corners, the middle swells
    pin = 0.05 * puff; X = U * (1 - pin * (1 - W ** 2)); Z = W * (1 - pin * (1 - U ** 2)); rim = np.clip(1 - np.maximum(np.abs(U), np.abs(W)) ** (2 + 5 * (1 - puff)), 0, 1) ** 0.5; flat = (1 - np.abs(U) ** 2.6) ** 0.5 * (1 - np.abs(W) ** 2.6) ** 0.5; prof = (1 - puff) * rim + puff * flat ** 0.8
    for sg in (1, -1):
        P = np.stack([X * h[0], sg * h[1] * prof, Z * h[2]], 2); w = noise(P * (1, 0.2, 1), 9 / max(s[0], s[2]), seed + (sg < 0), 4) * crease * (0.25 + prof); edge = np.exp(-((1 - np.maximum(np.abs(U), np.abs(W))) / 0.12) ** 2); ang = np.arctan2(W, U); w = w + crease * 1.1 * edge * np.sin(ang * 26 + 3 * noise(P, 5, seed + 5)) * prof; P[..., 1] += sg * w
        if sag and sg > 0: P[..., 1] -= sag * (1 - U ** 2) * (1 - W ** 2)
        out.append(grid(P, np.stack([X * h[0], Z * h[2]], 2), flip=sg > 0))
    m = [fix(x) for x in out]; g = merge(m)
    if piping: c = np.concatenate([np.stack([X[0], Z[0]], 1), np.stack([X[1:, -1], Z[1:, -1]], 1), np.stack([X[-1, ::-1][1:], Z[-1, ::-1][1:]], 1), np.stack([X[::-1, 0][1:-1], Z[::-1, 0][1:-1]], 1)]) * (h[0], h[2]); g = merge(g, tube(np.stack([c[:, 0], np.zeros(len(c)), c[:, 1]], 1), piping, 8, closed=True))
    return g
def loft(rings, cap0=True, cap1=True, smooth_=60):
    """A skin over a stack of closed outlines (each the same number of points, in 3D, going round anticlockwise seen from above, from the bottom up)."""
    R = np.array(rings, float); k = R.shape[1]; P = np.concatenate([R, R[:, :1]], 1); m = fix_grid(grid(P, wrap_u=True), R.mean(1)); out = [m]
    for i, on, up in ((0, cap0, -1), (-1, cap1, 1)):
        if on: c = R[i].mean(0); q = np.stack([P[i], np.repeat(c[None], k + 1, 0)]); g = grid(q, np.stack([q[..., 0], q[..., 2]], 2)); n = np.cross(R[i][k // 4] - c, R[i][0] - c); n = n / max(np.linalg.norm(n), 1e-9); n = n * up if n[1] >= 0 else -n * up; g.n[:] = n; out.append(fix(g))
    return merge(out)
def fix_grid(m, centres):
    """Turns a skin inside out if it faces its own axis."""
    c = centres[np.argmin(np.abs(m.p[:, 1:2] - centres[None, :, 1]), 1)]; o = ((m.p - c) * (1, 0, 1) * m.n).sum(1).mean(); m = m if o >= 0 else Mesh(m.p, -m.n, m.uv, m.t); return fix(m)
def oval(rx, rz, y=0.0, n=40, power=2.0, z=0.0, back=None, x=0.0):
    """An outline between an ellipse (power 2) and a box (higher), rx by rz about (x, y, z); `back`: another depth for the half behind."""
    n = seg(n, max(10, n // 3)); a = np.linspace(0, 2 * math.pi, n + 1)[:-1]; c, s = np.cos(a), np.sin(a); f = lambda v: np.sign(v) * np.abs(v) ** (2 / power); X, Z = f(c) * rx, -f(s) * rz; Z = np.where(Z < 0, Z * ((back if back is not None else rz) / rz), Z); return np.stack([X + x, np.full(n, y), Z + z], 1)
def fabric(name, tex=None):
    """A piece of cloth that was dropped in Blender (cloth.py): x across, y up, z towards the front."""
    d = np.load(f'{HERE}/cloth/{name}.npz'); v, t = (d['v'], d['t']) if Q else (d['vl'], d['tl']); m = shade(v, t, 178); m.uv = m.p[:, [0, 2]] + np.stack([m.p[:, 1] * 0.7 * np.sign(m.p[:, 0]), m.p[:, 1] * 0.7 * np.sign(m.p[:, 2])], 1) if tex is None else tex(m.p); return m
def leaf(l=0.06, w=0.03, curl=0.2, fold=0.25, n=6, tip=1.6):
    """One leaf from 0 along +x, its face up. Texture: 0..1 along, 0..1 across."""
    n = seg(n, 2); t = np.linspace(0, 1, n + 1); a = np.sin(np.pi * t ** 0.8) ** 0.8 * (1 - t ** 6 * 0.3); a[0] = 0.04; a[-1] = 0; rows = []
    for i, x in enumerate(t): y = -curl * l * x * x; hw = w / 2 * a[i]; rows.append([(x * l, y + fold * hw, -hw), (x * l, y, 0), (x * l, y + fold * hw, hw)])
    uv = [[(x, 0.5 - 0.5 * a[i]), (x, 0.5), (x, 0.5 + 0.5 * a[i])] for i, x in enumerate(t)]; m = grid(rows, uv, flip=True); return fix(m) if (m.n[:, 1].mean() > 0) else Mesh(m.p, -m.n, m.uv, m.t[:, ::-1])
def scatter(m, places):
    """Copies of a small mesh at many places: (position, 3 x 3 turning and size)."""
    P = np.array([p for p, _ in places]); M = np.array([x for _, x in places]); k = len(P); p = np.einsum('kij,nj->kni', M, m.p) + P[:, None]; N = np.linalg.inv(M).transpose(0, 2, 1); n = np.einsum('kij,nj->kni', N, m.n); n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-9); return Mesh(p.reshape(-1, 3), n.reshape(-1, 3), np.tile(m.uv, (k, 1)), (m.t[None] + (np.arange(k) * len(m.p))[:, None, None]).reshape(-1, 3))
def aim(d, up=(0, 1, 0), roll=0, size=1.0):
    """The turning that takes +x to d with +y as near `up` as it goes."""
    d = np.array(d, float); d /= np.linalg.norm(d); u = np.array(up, float); u = u - d * (u @ d); l = np.linalg.norm(u); u = u / l if l > 1e-6 else np.cross(d, (1, 0, 0.3)); u /= np.linalg.norm(u); R = np.stack([d, u, np.cross(d, u)], 1); return (R @ rotation((1, 0, 0), roll)) * size

# ---------- small hardware ----------
def screw(r=0.004, h=0.0016, kind='torx', turn=0):
    """A screw head, its top at y = h, facing up."""
    if not Q: return None
    dome = lathe([(r, 0), (r * 0.97, h * 0.35), (r * 0.8, h * 0.8), (r * 0.52, h)], 20, 60); k = 6 if kind == 'torx' else 4; a = np.linspace(0, 2 * math.pi, 25)[:-1]; rr = r * 0.40 * (1 + 0.17 * np.cos(k * a)) if kind == 'torx' else r * 0.36 * np.where(np.abs(np.sin(2 * a)) < 0.42, 1.25, 0.42); o = np.stack([rr * np.cos(a), rr * np.sin(a)], 1); ring = np.stack([r * 0.52 * np.cos(a), r * 0.52 * np.sin(a)], 1)
    top = grid(np.stack([np.stack([np.append(q[:, 0], q[0, 0]), np.full(25, y), np.append(q[:, 1], q[0, 1])], 1) for q, y in ((ring, h), (o, h))])); wall = grid(np.stack([np.stack([np.append(o[:, 0], o[0, 0]), np.full(25, y), np.append(o[:, 1], o[0, 1])], 1) for y in (h, -h * 0.4)])); floor = grid(np.stack([np.stack([np.append(o[:, 0], o[0, 0]), np.full(25, -h * 0.4), np.append(o[:, 1], o[0, 1])], 1), np.stack([np.zeros(25), np.full(25, -h * 0.4), np.zeros(25)], 1)]))
    up = lambda m: Mesh(m.p, np.where((m.n[:, 1:2] < 0), -m.n, m.n), m.uv, m.t); w = Mesh(wall.p, np.where(((wall.n * wall.p)[:, [0, 2]].sum(1) > 0)[:, None], -wall.n, wall.n), wall.uv, wall.t); return fix(merge(dome, fix(up(top)), fix(w), fix(up(floor)))).rot('y', turn)
def louvres(w, h, n, d=0.012, t=0.0012, tilt=35, along='x'):
    """Slats across an opening w wide and h high, facing +z."""
    p = h / n; one = box((w, t, d), 0.0004, 1).rot('x', tilt); return merge([one.move(0, -h / 2 + (i + 0.5) * p, 0) for i in range(n)])
def mesh_grille(w, h, pitch=0.02, r=0.0012, frame=0.003, round_=False):
    """Wire guard, facing +z."""
    out = []; n = max(2, int(w / pitch)); m = max(2, int(h / pitch))
    for i in range(1, n): x = -w / 2 + w * i / n; y = math.sqrt(max(0, 1 - (2 * x / w) ** 2)) * h / 2 if round_ else h / 2; out.append(tube([(x, -y, 0), (x, y, 0)], r, 6, cap=False))
    for j in range(1, m): y = -h / 2 + h * j / m; x = math.sqrt(max(0, 1 - (2 * y / h) ** 2)) * w / 2 if round_ else w / 2; out.append(tube([(-x, y, r * 1.6), (x, y, r * 1.6)], r, 6, cap=False))
    return merge(out)
def rings(rad_, n, r=0.0012, spokes=8, wire=6):
    """A round fan guard of wires, facing +z."""
    a = np.linspace(0, 2 * math.pi, seg(48, 18) + 1)[:-1]; out = [tube(np.stack([q * np.cos(a), q * np.sin(a), 0 * a], 1), r, wire, closed=True) for q in np.linspace(rad_ * 0.16, rad_, n)]
    for i in range(spokes): b = 2 * math.pi * i / spokes; out.append(tube([(rad_ * 0.16 * math.cos(b), rad_ * 0.16 * math.sin(b), -r * 1.8), (rad_ * math.cos(b), rad_ * math.sin(b), -r * 1.8)], r * 1.2, wire, cap=False))
    return merge(out)
