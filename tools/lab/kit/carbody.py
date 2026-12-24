"""Car bodies: a smooth outer skin worked out from a few curves (the side view, the plan, the ends), then cut into panels along lines drawn on it. Every panel has its edge
rolled over the way pressed steel is, and there is a gap round it that one can look into.

Along x a car faces +x, y is up from the road, and it is the same on both sides of z = 0. The skin is the place where a function of space is nought: so its normals
are exact, and the reflections in the paint run smoothly however few triangles there are.
"""
import math
import numpy as np
from scipy.interpolate import CubicSpline, splprep, splev
import lib as L
from lib import Mesh, merge, rad

def cur(pts, k=3):
    """A smooth curve through points, as a function of their first coordinate; it goes on straight beyond its ends."""
    P = np.array(pts, float)
    if len(P) == 2: (a, b), (c, d) = P; return lambda x: b + (np.asarray(x) - a) * (d - b) / (c - a)
    tck, _ = splprep(P.T, s=0, k=min(k, len(P) - 1)); x, y = splev(np.linspace(0, 1, 160), tck); i = np.argsort(x); x, y = np.array(x)[i], np.array(y)[i]; keep = np.concatenate([[True], np.diff(x) > 1e-5]); x, y = x[keep], y[keep]
    s = CubicSpline(x, y); x0, x1 = x[0], x[-1]; s0, s1 = float(s(x0, 1)), float(s(x1, 1)); y0, y1 = float(s(x0)), float(s(x1))
    def f(q): q = np.asarray(q, float); return np.where(q < x0, y0 + s0 * (q - x0), np.where(q > x1, y1 + s1 * (q - x1), s(np.clip(q, x0, x1))))
    return f
def line(pts): P = np.array(pts, float); return lambda x: np.interp(x, P[:, 0], P[:, 1])
def smax(a, b, k): h = np.maximum(k - np.abs(a - b), 0) / k; return np.maximum(a, b) + h * h * k * 0.25
def smin(a, b, k): return -smax(-a, -b, k)
def bell(x, w): return np.exp(-(x / w) ** 2)

class Skin:
    """f(x, y, |z|) is nought on the skin, below nought inside. spine: the line along the middle that every point of the skin can be seen from: (x0, x1, y)."""
    def __init__(s, f, box, spine): s.f, s.box, s.spine = f, np.array(box, float), spine
    def at(s, p): return s.f(p[:, 0], p[:, 1], np.abs(p[:, 2]))
    def grad(s, p, h=3e-4):
        g = np.zeros_like(p)
        for k in range(3): d = np.zeros(3); d[k] = h; g[:, k] = (s.at(p + d) - s.at(p - d)) / (2 * h)
        return g
    def normal(s, p): g = s.grad(p); return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)
    def onto(s, p, n=5):
        p = p.copy()
        for _ in range(n): g = s.grad(p); g2 = np.maximum((g * g).sum(1), 0.05); d = np.clip(s.at(p) / g2, -0.03, 0.03); p -= g * d[:, None]
        return p
    def ray(s, a, b, n=44):
        """Where the way from a (inside) to b (outside) goes through the skin."""
        lo, hi = np.zeros(len(a)), np.ones(len(a))
        for _ in range(n): m = (lo + hi) / 2; q = s.at(a + (b - a) * m[:, None]) < 0; lo = np.where(q, m, lo); hi = np.where(q, hi, m)
        return a + (b - a) * hi[:, None]
    def side(s, x, y, sz=1):
        """The point of the flank at this place in the side view."""
        x, y = np.atleast_1d(np.asarray(x, float)), np.atleast_1d(np.asarray(y, float)); n = max(len(x), len(y)); x, y = np.broadcast_to(x, n), np.broadcast_to(y, n); p = s.ray(np.stack([x, y, np.zeros(n)], 1), np.stack([x, y, np.full(n, 1.8)], 1)); p[:, 2] *= sz; return p
    def above(s, x, z): x, z = np.atleast_1d(np.asarray(x, float)), np.atleast_1d(np.asarray(z, float)); n = max(len(x), len(z)); x, z = np.broadcast_to(x, n), np.broadcast_to(z, n); return s.ray(np.stack([x, np.full(n, s.spine[2]), z], 1), np.stack([x, np.full(n, s.box[1][1] + 0.3), z], 1))
    def ahead(s, y, z, sx=1): y, z = np.atleast_1d(np.asarray(y, float)), np.atleast_1d(np.asarray(z, float)); n = max(len(y), len(z)); y, z = np.broadcast_to(y, n), np.broadcast_to(z, n); e = s.spine[1] if sx > 0 else s.spine[0]; return s.ray(np.stack([np.full(n, e), y, z], 1), np.stack([np.full(n, e + 3 * sx), y, z], 1))
    def mesh(s, cell):
        """A first coarse net over all of it: a box's, drawn in along lines to the spine."""
        lo, hi = s.box - (0.12, 0, 0.12) * np.array([[1], [-1]]); lo[1] -= 0.05; hi[1] += 0.12; n = [max(2, int(round((hi[k] - lo[k]) / cell))) for k in range(3)]; ax = [np.linspace(lo[k], hi[k], n[k] + 1) for k in range(3)]; P, T, m = [], [], 0
        for a in range(3):
            u, v = [(1, 2), (2, 0), (0, 1)][a]; U, W = np.meshgrid(ax[u], ax[v], indexing='ij'); r, c = U.shape; i = (np.arange((r - 1) * c).reshape(r - 1, c)[:, :-1]).ravel(); q = np.stack([i, i + c, i + c + 1, i, i + c + 1, i + 1], 1).reshape(-1, 3)
            for e, sg in ((lo, -1), (hi, 1)): p = np.zeros((r * c, 3)); p[:, u] = U.ravel(); p[:, v] = W.ravel(); p[:, a] = e[a]; P.append(p); T.append((q if sg > 0 else q[:, ::-1]) + m); m += r * c
        P, T = np.vstack(P), np.vstack(T); _, first, inv = np.unique(np.round(P, 5), axis=0, return_index=True, return_inverse=True); P = P[first]; T = inv.reshape(-1)[T]; x0, x1, y0 = s.spine; c = np.stack([np.clip(P[:, 0], x0, x1), np.full(len(P), y0), np.zeros(len(P))], 1); return s.ray(c, P), T

# ---------- lines drawn on it ----------
def outline(pts, r=0.04, n=8):
    """A closed outline with rounded corners: each point (a, b) or (a, b, its own radius)."""
    R = [p[2] if len(p) > 2 else r for p in pts]; q = L.Q; L.Q = 1; o = L.smooth([(p[0], p[1], 0) for p in pts], R, n, True)[:, :2]; L.Q = q; return o
def dist(P, q):
    """How far places q (n x 2) are from a closed outline; below nought inside."""
    a, b = P, np.roll(P, -1, 0); e = b - a; l2 = np.maximum((e * e).sum(1), 1e-12); best = np.full(len(q), 1e9); ins = np.zeros(len(q), bool); lo, hi = P.min(0) - 0.25, P.max(0) + 0.25; near = ((q > lo) & (q < hi)).all(1); w = q[near]
    out = np.linalg.norm(np.maximum(np.maximum(P.min(0) - q, q - P.max(0)), 0), axis=1) + 0.0; out = np.maximum(out, 0.02)
    if len(w):
        d2 = np.full(len(w), 1e9); c = np.zeros(len(w), bool); ey = np.where(np.abs(e[:, 1]) > 1e-12, e[:, 1], 1e-12)
        for i in range(0, len(w), 20000):
            q_ = w[i:i + 20000]; vx, vy = q_[:, :1] - a[:, 0], q_[:, 1:] - a[:, 1]; t = np.clip((vx * e[:, 0] + vy * e[:, 1]) / l2, 0, 1); d2[i:i + 20000] = ((vx - t * e[:, 0]) ** 2 + (vy - t * e[:, 1]) ** 2).min(1); up = (a[:, 1] > q_[:, 1:]) != (b[:, 1] > q_[:, 1:]); c[i:i + 20000] = (up & (q_[:, :1] < a[:, 0] + vy * e[:, 0] / ey)).sum(1) % 2 == 1
        out[near] = np.where(c, -1, 1) * np.sqrt(d2)
    return out

class Cut:
    """One panel: g(p) is how far a place is from its edge, below nought inside. gap: between it and its neighbours; roll: the radius its edge is bent to; deep: how far the edge goes in."""
    def __init__(s, name, g, gap=0.004, roll=0.0025, deep=0.014, near=0.06, true=0.0004, mark=False): s.name, s.g, s.gap, s.roll, s.deep, s.near, s.true, s.mark = name, g, gap, roll, deep, near, true, mark          # near, true: how long the sides of the triangles along the line may be, and how far they may stray from it; mark: not a gap, only where one finish ends and another begins
def seen(P, view, *gates):
    """An outline as it is seen from the side ('xy'), from above ('xz'), from the ends ('zy') or through a view of one's own; gates: functions that must be below nought too."""
    k = {'xy': (0, 1), 'xz': (0, 2), 'zy': (2, 1)}.get(view) if isinstance(view, str) else None
    def g(p): d = dist(P, p[:, k] if k else view(p)); return np.max([d] + [h(p) for h in gates], 0)
    return g
right = lambda p: 0.25 - p[:, 2]
left = lambda p: 0.25 + p[:, 2]
def flip(g): return lambda p: g(p * (1, 1, -1))

class Net:
    def __init__(s, skin, cell): s.skin = skin; s.p, s.t = skin.mesh(cell); s.n = skin.normal(s.p); s.a = np.zeros((len(s.p), 0)); s.held = np.zeros(len(s.p), bool)           # held: on a line already, not to be moved any more
    def lines(s, cuts): s.cuts = cuts; s.a = np.stack([c.g(s.p) for c in cuts], 1) if cuts else np.zeros((len(s.p), 0))
    def edges(s): e = np.sort(np.concatenate([s.t[:, [0, 1]], s.t[:, [1, 2]], s.t[:, [2, 0]]]), 1); u, inv = np.unique(e, axis=0, return_inverse=True); return u, inv.reshape(3, -1).T
    def refine(s, bend=8.0, least=0.006, most=0.10, rounds=9, dense=None):
        """Edges are halved until the skin turns less than `bend` degrees along any of them, and until they are short along the lines."""
        for _ in range(rounds):
            e, of = s.edges(); d = np.linalg.norm(s.p[e[:, 0]] - s.p[e[:, 1]], axis=1); turn = (s.n[e[:, 0]] * s.n[e[:, 1]]).sum(1); mark = (d > most) | ((turn < math.cos(rad(bend))) & (d > (least((s.p[e[:, 0]] + s.p[e[:, 1]]) / 2) if callable(least) else least)))
            mid = None
            for k, c in enumerate(s.cuts):
                g = s.a[e, k]; i = np.flatnonzero(~mark & (d > 0.004) & ((np.abs(g).min(1) < 0.006) | (g[:, 0] * g[:, 1] < 0)))
                if not len(i): continue
                if mid is None: mid = (s.p[e[:, 0]] + s.p[e[:, 1]]) / 2
                mark[i] = (np.abs(c.g(mid[i]) - g[i].mean(1)) > c.true) | (d[i] > c.near)
            if dense is not None: mark |= d > dense((s.p[e[:, 0]] + s.p[e[:, 1]]) / 2)
            if not mark.any(): break
            for _ in range(12):                                                    # (a triangle that is split at all is split along its longest side)
                m = mark[of]; any_ = m.any(1); long = of[np.arange(len(of)), np.argmax(d[of], 1)]; new = mark.copy(); new[long[any_]] = True
                if (new == mark).all(): break
                mark = new
            s.halve(e, of, mark)
    def halve(s, e, of, mark):
        mid = np.full(len(e), -1); k = np.flatnonzero(mark); mid[k] = len(s.p) + np.arange(len(k)); q = s.skin.onto((s.p[e[k, 0]] + s.p[e[k, 1]]) / 2, 3); s.p = np.vstack([s.p, q]); s.n = np.vstack([s.n, s.skin.normal(q)]); s.a = np.vstack([s.a, np.stack([c.g(q) for c in s.cuts], 1) if s.cuts else np.zeros((len(q), 0))]); s.held = np.append(s.held, np.zeros(len(q), bool))
        m = mid[of]; t = s.t; n = (m >= 0).sum(1); out = [t[n == 0]]
        for i in range(3):                                                         # one side split
            w = (n == 1) & (m[:, i] >= 0); a, b, c = t[w][:, i], t[w][:, (i + 1) % 3], t[w][:, (i + 2) % 3]; x = m[w][:, i]; out += [np.stack([a, x, c], 1), np.stack([x, b, c], 1)]
            w = (n == 2) & (m[:, i] < 0); a, b, c = t[w][:, i], t[w][:, (i + 1) % 3], t[w][:, (i + 2) % 3]; x, y = m[w][:, (i + 1) % 3], m[w][:, (i + 2) % 3]; out += [np.stack([x, c, y], 1), np.stack([a, b, x], 1), np.stack([a, x, y], 1)]
        w = n == 3; a, b, c = t[w].T; x, y, z = m[w].T; out += [np.stack(v, 1) for v in ((a, x, z), (x, b, y), (z, y, c), (x, y, z))]; s.t = np.vstack(out)
    def split(s, k, level):
        """Cuts the triangles along the line where the distance to outline k is `level`."""
        held = np.zeros(len(s.p), bool)                                            # (what a panel further up the list has already taken is left alone)
        for q, c in enumerate(s.cuts[:k]):
            if not c.mark and not s.cuts[k].mark: held |= s.a[:, q] < -(c.gap / 2 + c.roll) - 1e-5
        def crossed(): G = g[s.t]; return np.flatnonzero((G.min(1) < 0) & (G.max(1) > 0) & ~(held[s.t].any(1) if len(held) == len(s.p) else np.append(held, np.zeros(len(s.p) - len(held), bool))[s.t].any(1)))
        def sides(T): e = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1); u, inv = np.unique(e, axis=0, return_inverse=True); return u, inv.reshape(3, -1).T
        g = s.a[:, k] - level; g[np.abs(g) < 2e-5] = 0; hit = crossed()
        if not len(hit): return
        e, _ = sides(s.t[hit]); x = g[e[:, 0]] * g[e[:, 1]] < 0; E = e[x]
        # a point close to the line is moved onto it, so that no slivers are left
        t = g[E[:, 0]] / (g[E[:, 0]] - g[E[:, 1]]); L_ = np.linalg.norm(s.p[E[:, 0]] - s.p[E[:, 1]], axis=1); who = np.concatenate([E[:, 0], E[:, 1]]); far = np.concatenate([t, 1 - t]); to = np.concatenate([E[:, 1], E[:, 0]]); ok = (far < 0.25) & (far * np.concatenate([L_, L_]) < 0.006); who, far, to = who[ok], far[ok], to[ok]
        if len(who):
            o = np.lexsort((far, who)); who, far, to = who[o], far[o], to[o]; f = np.concatenate([[True], np.diff(who) > 0]); who, far, to = who[f], far[f], to[f]; fixed = s.held[who]; who, far, to = who[~fixed], far[~fixed], to[~fixed]
            q = s.p[who] + (s.p[to] - s.p[who]) * far[:, None]; s.a[who] += (s.a[to] - s.a[who]) * far[:, None]; s.p[who] = s.skin.onto(q, 2); s.n[who] = s.skin.normal(s.p[who]); s.a[who, k] = level; s.held[who] = True; g = s.a[:, k] - level; g[np.abs(g) < 2e-5] = 0
        hit = crossed()
        if not len(hit): return
        e, of = sides(s.t[hit]); x = g[e[:, 0]] * g[e[:, 1]] < 0; mid = np.full(len(e), -1); i = np.flatnonzero(x)
        if len(i):
            E = e[i]; t = (g[E[:, 0]] / (g[E[:, 0]] - g[E[:, 1]]))[:, None]; mid[i] = len(s.p) + np.arange(len(i)); q = s.skin.onto(s.p[E[:, 0]] + (s.p[E[:, 1]] - s.p[E[:, 0]]) * t, 2); a = s.a[E[:, 0]] + (s.a[E[:, 1]] - s.a[E[:, 0]]) * t; a[:, k] = level
            s.p = np.vstack([s.p, q]); s.n = np.vstack([s.n, s.skin.normal(q)]); s.a = np.vstack([s.a, a]); s.held = np.append(s.held, np.ones(len(q), bool)); m = mid[of]; T = s.t[hit]; n = (m >= 0).sum(1); rest = np.ones(len(s.t), bool); rest[hit] = False; out = [s.t[rest], T[n == 0]]
            for j in range(3):
                w = (n == 1) & (m[:, j] >= 0); A, B, C = T[w][:, j], T[w][:, (j + 1) % 3], T[w][:, (j + 2) % 3]; y = m[w][:, j]; out += [np.stack([A, y, C], 1), np.stack([y, B, C], 1)]
                w = (n == 2) & (m[:, j] < 0); A, B, C = T[w][:, j], T[w][:, (j + 1) % 3], T[w][:, (j + 2) % 3]; y, z = m[w][:, (j + 1) % 3], m[w][:, (j + 2) % 3]; out += [np.stack([y, C, z], 1), np.stack([A, B, y], 1), np.stack([A, y, z], 1)]
            s.t = np.vstack(out)
    def panels(s, rolled=True, paint=()):
        """Cuts it up. The first outline in the list that holds a place gets it; what none of them holds is the body. Gives {name: (points, normals, triangles, edge loops)}. paint: extra lines, (outline, level), that only part two finishes."""
        for k, c in enumerate(s.cuts):
            if c.mark: s.split(k, 0.0); continue
            h = c.gap / 2; r = c.roll if rolled else 0
            for lv in ([-(h + r), -h, h, h + r] if r else [-h, h] if c.gap else [0.0]): s.split(k, lv)
        G = s.a[s.t].mean(1) if s.cuts else np.zeros((len(s.t), 0)); own = np.full(len(s.t), -1); gone = np.zeros(len(s.t), bool); free = np.ones(len(s.t), bool)
        for k, c in enumerate(s.cuts):
            if c.mark: continue
            g = G[:, k]; h = c.gap / 2 - 1e-6; gone |= free & (np.abs(g) < h); free &= np.abs(g) >= h; own[free & (g < 0)] = k; free &= g >= 0
        out = {}
        for k in range(-1, len(s.cuts)):
            T = s.t[(own == k) & ~gone]
            if not len(T): continue
            ids, inv = np.unique(T, return_inverse=True); T = inv.reshape(-1, 3); p, n, a = s.p[ids], s.n[ids], s.a[ids]; tilt = np.zeros_like(p); sink = np.zeros(len(p)); sine = np.zeros(len(p))
            if rolled:
                for q, c in enumerate(s.cuts):
                    if c.mark or c.roll <= 0 or (k >= 0 and q > k): continue
                    if q == k: d, sg = -a[:, q] - c.gap / 2, 1
                    else: d, sg = a[:, q] - c.gap / 2, -1
                    w = (d > -1e-4) & (d < c.roll); i = np.flatnonzero(w)
                    if not len(i): continue
                    x = np.clip(1 - d[i] / c.roll, 0, 0.985); g = np.zeros((len(i), 3)); H = 4e-4
                    for j in range(3): e = np.zeros(3); e[j] = H; g[:, j] = (c.g(p[i] + e) - c.g(p[i] - e)) / (2 * H)
                    g = g * sg; g -= n[i] * (g * n[i]).sum(1, keepdims=True); g /= np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9); better = x > sine[i]; i, x, g = i[better], x[better], g[better]; sine[i] = x; tilt[i] = g; sink[i] = c.roll * (1 - np.sqrt(1 - x * x))
            P = p - n * sink[:, None]; N = n * np.sqrt(1 - sine ** 2)[:, None] + tilt * sine[:, None]; out['body' if k < 0 else s.cuts[k].name] = Panel(P, N, T, n, tilt, a, s.cuts, k)
        return out

class Panel:
    def __init__(s, p, n, t, base, out, a, cuts, k): s.p, s.n, s.t, s.base, s.out, s.a, s.cuts, s.k = p, n, t, base, out, a, cuts, k
    def rim(s):
        """The free edges, in the direction of their triangles."""
        e = np.concatenate([s.t[:, [0, 1]], s.t[:, [1, 2]], s.t[:, [2, 0]]]); key = np.sort(e, 1); _, inv, cnt = np.unique(key, axis=0, return_inverse=True, return_counts=True); return e[cnt[inv.reshape(-1)] == 1]
    def mesh(s, deep=None, sel=None, uv=(0, 1)):
        """The panel, with its edges turned in by `deep`."""
        T = s.t if sel is None else s.t[sel]; m = [Mesh(s.p, s.n, s.p[:, list(uv)], T)]
        if deep:
            e = s.rim(); ok = np.linalg.norm(s.out[e], axis=2).min(1) > 0.5; e = e[ok]
            if len(e):
                a, b = e[:, 0], e[:, 1]; A, B = s.p[a], s.p[b]; A1, B1 = A - s.base[a] * deep, B - s.base[b] * deep; k = len(e); P = np.concatenate([A, B, B1, A1]); N = np.concatenate([s.out[a], s.out[b], s.out[b], s.out[a]]); i = np.arange(k); t = np.concatenate([np.stack([i, i + 3 * k, i + 2 * k], 1), np.stack([i, i + 2 * k, i + k], 1)]); f = Mesh(P, N, P[:, list(uv)], t); m.append(L.fix(f))
        return merge(m)
    def folds(s, deep):
        """Only the turned-in edges: their mesh (two triangles to each free edge) and, for each of them, the distances of its place from every line."""
        e = s.rim(); ok = np.linalg.norm(s.out[e], axis=2).min(1) > 0.5; e = e[ok]
        if not len(e): return None, None
        a, b = e[:, 0], e[:, 1]; A, B = s.p[a], s.p[b]; A1, B1 = A - s.base[a] * deep, B - s.base[b] * deep; k = len(e); i = np.arange(k); P = np.concatenate([A, B, B1, A1]); return L.fix(Mesh(P, np.concatenate([s.out[a], s.out[b], s.out[b], s.out[a]]), P[:, :2], np.concatenate([np.stack([i, i + 3 * k, i + 2 * k], 1), np.stack([i, i + 2 * k, i + k], 1)]))), np.tile((s.a[a] + s.a[b]) / 2, (2, 1))
    def inside(s, name):
        """Which triangles lie within one of the lines (a mark, or another panel's outline)."""
        k = [c.name for c in s.cuts].index(name); return s.a[s.t][:, :, k].mean(1) < 0
    def where(s, f):
        """Which triangles have their middle where f(p) < 0."""
        return f(s.p[s.t].mean(1)) < 0
    def moved(s, d): q = Panel(s.p - s.base * d, s.n, s.t, s.base, s.out, s.a, s.cuts, s.k); return q
