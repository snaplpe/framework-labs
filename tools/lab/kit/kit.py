"""Puts a model together: named pieces with a material, a weight and joints, how much sky every point sees, and the files for the page and for the physics.

    python3 build.py chair table ...      makes the raw files in /tmp/kits, then `node pack.mjs` writes public/models/lab/{max,low}/*.bin and the physics table
"""
import ctypes, json, math, os
import numpy as np
from scipy.spatial import ConvexHull, cKDTree
import lib as L
from lib import Mesh, merge, C, _p

OUT = '/tmp/kits'; os.makedirs(OUT, exist_ok=True); REG = {}
# kg per cubic metre, for pieces that are not given a weight. The names are the physics materials (engine/parts.ts)
RHO = dict(float=2500, leather=900, oak=690, timber=450, plywood=600, chipboard=680, mdf=740, steel=7850, alu6063=2700, stainless=7900, castiron=7200, pvc=1400, glass=2500, ceramic=2400, brick=1900, clay=1900, precast=2350, granite=2700, foam=40, cloth=60, rubber=1150, leaf=120, soil=1300, gypsum=800, paper=750, water=1000, acrylic=1180, brass=8500, copper=8900)

class Piece:
    def __init__(s, kit, name, key, mass, split): s.kit, s.name, s.key, s.mass, s.split, s.parts, s.bulk = kit, name, key, mass, split, [], []; s.off = False          # off: never what the whole stands on, however low it hangs
    def add(s, m, fin, hull=None):
        """hull: False for small things nobody can bump into, a mesh to stand in for this one, or left out: decided by size."""
        if m is None: return s
        s.parts.append((m, fin, hull)); return s
    def mesh(s): return merge([m for m, _, _ in s.parts])

class Kit:
    def __init__(s, name): s.name, s.pieces, s.joints, s.note = name, [], [], {}
    def p(s, name, key, mass=None, split=1): q = Piece(s, name, key, mass, split); s.pieces.append(q); return q
    def join(s, a, b, T=800, V=None, at=None, n=None, size=None, reach=0.006): s.joints.append(dict(a=a, b=b, T=T, V=T * 1.3 if V is None else V, at=at, n=n, size=size, reach=reach))
    def rest(s, a, b, T=3, V=5, reach=0.012): s.join(a, b, T, V, n=(0, 1, 0), reach=reach)          # b just stands or lies on a: its own weight and friction keep it there

def kit(name, dims=None, **note):
    def deco(fn): REG[name] = (fn, dims, note); return fn
    return deco

def samples(m, k=5000):
    a, b, c = m.p[m.t[:, 0]], m.p[m.t[:, 1]], m.p[m.t[:, 2]]; w = np.linalg.norm(np.cross(b - a, c - a), axis=1); r = np.random.default_rng(1); mp = m.p if len(m.p) < 9000 else m.p[r.choice(len(m.p), 9000, replace=False)]; i = r.choice(len(w), k, p=w / w.sum()); u, v = r.random(k), r.random(k); f = u + v > 1; u[f], v[f] = 1 - u[f], 1 - v[f]; return np.vstack([mp, a[i] + (b[i] - a[i]) * u[:, None] + (c[i] - a[i]) * v[:, None]])
def reduced(P, most=20):
    """The corner points of the smallest convex body round these points, not too many of them."""
    P = np.unique(np.round(P, 4), axis=0); e = P.max(0) - P.min(0)
    if e.min() < 0.004: k = int(np.argmin(e)); P = np.vstack([P, P + np.eye(3)[k] * 0.002, P - np.eye(3)[k] * 0.002])
    H = P[ConvexHull(P).vertices]
    if len(H) <= 8: return H
    # keep the points that stick out furthest in evenly spread directions
    g = (1 + 5 ** 0.5) / 2; i = np.arange(most * 3) + 0.5; th = 2 * math.pi * i / g; z = 1 - 2 * i / (most * 3); d = np.stack([np.sqrt(1 - z * z) * np.cos(th), z, np.sqrt(1 - z * z) * np.sin(th)], 1); s = e / e.max(); idx = []; box = [(x, y, zz) for x in (-1, 1) for y in (-1, 1) for zz in (-1, 1)]
    put = lambda j: None if j in idx else idx.append(int(j)); low = np.flatnonzero(H[:, 1] < H[:, 1].min() + 8e-4)                    # what it stands on comes first: the four corners of its foot, and no more (the contact solver only looks at four points of a face)
    for a in np.linspace(0, 2 * math.pi, 5)[:-1] + math.pi / 4: put(low[np.argmax(H[low] @ (math.cos(a) / max(e[0], 1e-3), 0, math.sin(a) / max(e[2], 1e-3)))])
    foot = len(idx); drop = set(low.tolist()) - set(idx); keep = np.array([k for k in range(len(H)) if k not in drop]); G = H[keep]; put = lambda j: None if keep[j] in idx else idx.append(int(keep[j]))
    for q in np.vstack([[(1, 0, 0), (-1, 0, 0), (0, 0, 1), (0, 0, -1), (0, 1, 0)], box / np.sqrt(3), d]): put(np.argmax(G @ (q / np.maximum(s, 0.05))))
    return H[idx[:most]]

def joined(sets):
    """Bodies that lie side by side (the planks of a table top) become one, wherever that fills in next to nothing."""
    def hv(P):
        e = P.max(0) - P.min(0); k = int(np.argmin(e)); return ConvexHull(P if e[k] > 1e-3 else np.vstack([P + np.eye(3)[k] * 5e-4, P - np.eye(3)[k] * 5e-4])).volume
    S = [reduced(P, 24) for P in sets]; V = [hv(P) for P in S]; go = True
    while go and len(S) > 1:
        go = False
        for i in range(len(S)):
            for j in range(i + 1, len(S)):
                U = np.vstack([S[i], S[j]]); v = hv(U)
                if v < 1.07 * (V[i] + V[j]) + 1e-7: S[i] = reduced(U, 24); V[i] = v; del S[j], V[j]; go = True; break
            if go: break
    return [S[i] for i in np.argsort(V)[::-1]]

def faces(H):
    """The flat faces of a convex body, as lists of its corners going anticlockwise seen from outside."""
    h = ConvexHull(H); out = []; used = np.zeros(len(h.simplices), bool); c = H[h.vertices].mean(0)
    def closed(fs): E = {(f[i], f[(i + 1) % len(f)]) for f in fs for i in range(len(f))}; return all((b, a) in E for a, b in E) and len(E) == sum(map(len, fs))
    for i, e in enumerate(h.equations):
        if used[i]: continue
        same = (h.equations @ np.append(e[:3], 0) > 0.9998) & (np.abs(h.equations[:, 3] - e[3]) < 4e-4) & ~used; used |= same; ids = np.unique(h.simplices[same]); n = e[:3]; m = H[ids].mean(0); t = H[ids[0]] - m; t -= n * (t @ n); t /= max(np.linalg.norm(t), 1e-9); b = np.cross(n, t); a = np.arctan2((H[ids] - m) @ b, (H[ids] - m) @ t); out.append([int(x) for x in ids[np.argsort(a)]])
    if closed(out): return out
    # (faces that are nearly but not quite flat did not fit together: then its triangles as they are)
    out = []
    for t, e in zip(h.simplices, h.equations): p, q, r = H[t]; out.append([int(x) for x in (t if np.cross(q - p, r - p) @ e[:3] > 0 else t[::-1])])
    return out

def make(name, q, only=False):
    """One version of one model: arrays for the page, and (from the Max one) the table for the physics."""
    fn, dims, note = REG[name]; L.quality(q); L.reseed(sum(map(ord, name)) * 7 + 1); K = Kit(name); fn(K); lo = np.min([m.lo() for p in K.pieces for m, _, _ in p.parts], 0); hi = np.max([m.hi() for p in K.pieces for m, _, _ in p.parts], 0); size = hi - lo; mid = (lo + hi) / 2; sc = np.ones(3); note = {**note, **K.note}
    if 'base' in note: size = np.array(dims, float); mid = np.array(note.pop('base'), float) + (0, size[1] / 2, 0)                  # a sill or a handle may stand out beyond the size it goes by
    elif dims is not None:
        sc = np.array(dims) / size
        if q and (np.abs(sc - 1) > 0.03).any(): print(f'   {name}: made {np.round(size, 3)}, wanted {dims}; furthest out: ' + ' '.join(f'{"-+"[g]}{"xyz"[k]} {max(K.pieces, key=lambda p: (p.mesh().hi()[k] if g else -p.mesh().lo()[k])).name}' for k in range(3) if abs(sc[k] - 1) > 0.03 for g in (0, 1)))
    if note.get('look'): table = lambda: dict(dims=[round(float(x), 4) for x in size * sc], look=True, rigid=note.get('rigid'))
    else: table = lambda: physics(K, mid, sc, size * sc, note)
    if only: json.dump(table(), open(f'{OUT}/{name}.phys.json', 'w')); return 0, 0, [], size * sc
    size = size * sc; P, N, UV, T, FI, PI, n = [], [], [], [], [], [], 0; fins = []
    for i, p in enumerate(K.pieces):
        for m, f, _ in p.parts:
            if f not in fins: fins.append(f)
            P.append((m.p - mid) * sc); nn = m.n / sc; N.append(nn / np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)); UV.append(m.uv); T.append(m.t + n); FI.append(np.full(len(m.t), fins.index(f))); PI.append(np.full(len(m.t), i)); n += len(m.p)
    P, N, UV, T, FI, PI = map(np.concatenate, (P, N, UV, T, FI, PI)); ground = -size[1] / 2 - (0.001 if not (note.get('floats') or note.get('look')) else 9)
    # the light a point gets from all round, from a tree over the whole model; and how sharply the surface turns outwards there
    ao = np.zeros(len(P), np.uint8); pf, tf, nf = P.astype(np.float32), T.astype(np.int32), N.astype(np.float32); C.sky(_p(pf, ctypes.c_float), _p(tf, ctypes.c_int), len(tf), _p(pf, ctypes.c_float), _p(nf, ctypes.c_float), len(pf), 128 if q else 64, ctypes.c_float(0.45), ctypes.c_float(ground if ground > -8 else -1e9), _p(ao, ctypes.c_ubyte))
    _, w = np.unique(np.round(P * 1e5).astype(np.int64), axis=0, return_inverse=True); w = w.reshape(-1); e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); d = P[e[:, 1]] - P[e[:, 0]]; l = np.linalg.norm(d, axis=1); ok = l > 1e-6; e, d, l = e[ok], d[ok], l[ok]; s = np.zeros(w.max() + 1); c = np.zeros(w.max() + 1); np.add.at(s, w[e[:, 0]], -(N[e[:, 0]] * d).sum(1) / l); np.add.at(c, w[e[:, 0]], 1); np.add.at(s, w[e[:, 1]], (N[e[:, 1]] * d).sum(1) / l); np.add.at(c, w[e[:, 1]], 1); edge = np.clip(s / np.maximum(c, 1) * 2.4, 0, 1)[w]
    order = np.lexsort((PI, FI)); T, FI, PI = T[order], FI[order], PI[order]; cut = np.flatnonzero(np.diff(FI * 1000 + PI)) + 1; a = np.concatenate([[0], cut]); b = np.concatenate([cut, [len(T)]])
    # quantised, equal points made one
    U = max(1.0, np.abs(UV).max()); at = np.abs(N).sum(1); ox, oy = N[:, 0] / at, N[:, 1] / at; f = N[:, 2] < 0; sx, sy = np.where(ox >= 0, 1, -1), np.where(oy >= 0, 1, -1); ox, oy = np.where(f, (1 - np.abs(oy)) * sx, ox), np.where(f, (1 - np.abs(ox)) * sy, oy)
    Vx = np.zeros(len(P), np.dtype([('p', '<i2', 3), ('a', 'u1'), ('e', 'u1'), ('n', '<i2', 2), ('u', '<i2', 2)])); reach = np.maximum(np.abs(P).max(0) * 2, size); Vx['p'] = np.round(P / (reach / 2) * 32767).clip(-32767, 32767); Vx['a'] = ao; Vx['e'] = np.round(edge * 255); Vx['n'] = np.round(np.stack([ox, oy], 1) * 32767); Vx['u'] = np.round(UV / U * 32767)
    raw = Vx.view('u1').reshape(len(P), 16); who = np.zeros(len(P), np.uint8); who[T.ravel()] = np.repeat(FI, 3) + 1; raw = np.hstack([raw, who[:, None]]).copy(); _, first, inv = np.unique(raw.view('V17'), return_index=True, return_inverse=True); Vq = raw[first][:, :16]; Tq = inv.reshape(-1)[T].astype(np.uint32); base = f"{OUT}/{name}.{'max' if q else 'low'}"
    Vq.tofile(base + '.v'); Tq.tofile(base + '.i'); json.dump(dict(dims=[round(float(x), 4) for x in size], reach=[float(x) for x in reach], uv=float(U), nv=len(Vq), nt=len(Tq), ranges=[[fins[FI[x]], int(x), int(y - x), int(PI[x])] for x, y in zip(a, b)], pieces=[p.name for p in K.pieces]), open(base + '.json', 'w'))
    if q: json.dump(dict(dims=[round(float(x), 4) for x in size], look=True, rigid=note.get('rigid')) if note.get('look') else physics(K, mid, sc, size, note), open(f'{OUT}/{name}.phys.json', 'w'))
    return len(Vq), len(Tq), fins, size

SOFT = ('foam', 'cloth', 'leaf', 'leather', 'paper')
def clipped(H, n, c):
    """What is left of a convex body on the near side of a plane."""
    d = H @ n - c; i, o = np.flatnonzero(d <= 0), np.flatnonzero(d > 0)
    if not len(o): return H
    if not len(i): return None
    t = d[i][:, None] / (d[i][:, None] - d[o][None]); X = (H[i][:, None] + (H[o][None] - H[i][:, None]) * t[..., None]).reshape(-1, 3); P = np.vstack([H[i], X]); e = P.max(0) - P.min(0)
    if e.min() < 0.0015: return None
    try: return P[ConvexHull(P).vertices]
    except Exception: return None

def apart(A, B):
    """How deep two convex bodies are inside each other, and the way out: (depth, direction from A to B, where A ends, where B starts)."""
    if (A.max(0) < B.min(0)).any() or (B.max(0) < A.min(0)).any(): return None
    ha, hb = ConvexHull(A), ConvexHull(B); lone = lambda D: D[np.unique(np.round(D * np.sign(D[np.arange(len(D)), np.abs(D).argmax(1)])[:, None], 2), axis=0, return_index=True)[1]]
    edges = lambda h, P: lone((lambda E: E / np.maximum(np.linalg.norm(E, axis=1, keepdims=True), 1e-9))(np.vstack([P[h.simplices[:, 1]] - P[h.simplices[:, 0]], P[h.simplices[:, 2]] - P[h.simplices[:, 1]]])))
    X = np.cross(edges(ha, A)[:, None], edges(hb, B)[None]).reshape(-1, 3); l = np.linalg.norm(X, axis=1); X = X[l > 0.05] / l[l > 0.05][:, None]; D = np.vstack([ha.equations[:, :3], -hb.equations[:, :3], X, -X]); a, b = (A @ D.T).max(0), (B @ D.T).min(0); i = int(np.argmin(a - b)); return a[i] - b[i], D[i], a[i], b[i]

def carve(pcs, hulls, name='', names=()):
    """Pieces that bulge into each other (a cushion between two arms, a leg let into a rail) are cut back to where they meet, or they would burst apart the moment a joint lets go."""
    vol = lambda H: ConvexHull(H).volume; soft = [k in SOFT for k in pcs]
    for i, hs in enumerate(hulls):
        if not soft[i]: continue
        for j, H in enumerate(hs): e = H.max(0) - H.min(0); c = (H.max(0) + H.min(0)) / 2; q = np.minimum(0.012, 0.08 * e.min()) * (2.5 if pcs[i] == 'leaf' else 1); hs[j] = c + (H - c) * np.maximum(0.6, 1 - 2 * q / np.maximum(e, 1e-3))
    left = []
    for go in range(4):
        n = 0
        for i in range(len(hulls)):
            for j in range(i + 1, len(hulls)):
                for a in range(len(hulls[i])):
                    for b in range(len(hulls[j])):
                        A, B = hulls[i][a], hulls[j][b]; r = apart(A, B)
                        if r is None or r[0] < 0.0008: continue
                        d, u, ea, eb = r; g = 0.0004; va, vb = vol(A), vol(B)
                        def cut(end):                       # A is kept up to `end`, B from there on
                            P, Q = clipped(A, u, end - g), clipped(B, -u, -end - g); return P, Q, 0 if P is None else vol(P) / va, 0 if Q is None else vol(Q) / vb
                        tries = [cut((ea + eb) / 2)] if d < 0.012 and soft[i] == soft[j] else []; tries += [cut(eb)] if soft[i] and not soft[j] else [cut(ea)] if soft[j] and not soft[i] else [cut(ea), cut(eb)]; best = max(tries, key=lambda t: min(t[2], t[3]))
                        if min(best[2], best[3]) < 0.45:
                            if go == 0: left.append(f'{names[i]}/{names[j]} {r[0] * 1000:.0f} mm')
                            continue
                        hulls[i][a], hulls[j][b] = reduced(best[0], 24), reduced(best[1], 24); n += 1
        if not n: break
    if left: print(f'   {name}: inside each other: {", ".join(left)}')

def physics(K, mid, sc, size, note):
    pcs, tot = [], 0; whole = [Mesh((m.p - mid) * sc, m.n, m.uv, m.t) for p in K.pieces for m in [p.mesh()]]
    for p, W in zip(K.pieces, whole):
        ms = [((m.p - mid) * sc, m, h) for m, _, h in p.parts]; ext = W.hi() - W.lo(); big = []
        for P, m, h in ms:
            if h is False: continue
            if isinstance(h, Mesh): P = (h.p - mid) * sc
            v = np.prod(np.maximum(P.max(0) - P.min(0), 0.004)); big.append((v, P))
        big += [(np.prod(np.maximum(b.hi() - b.lo(), 0.004)), (b.p - mid) * sc) for b in p.bulk]; big.sort(key=lambda x: -x[0]); big = [(1, q) for q in joined([P for v, P in big if v > 0.03 * big[0][0]][:16])][:8] if big else [(1, W.p)]; hulls = [reduced(P, 24 if len(big) < 3 else 18) for _, P in big]
        vol = sum(ConvexHull(h).volume for h in hulls); mass = p.mass if p.mass is not None else sum(m.vol() for _, m, _ in ms) * float(np.prod(sc)) * RHO.get(p.key, 1000); tot += mass; pcs.append(dict(n=p.name, k=p.key, m=round(float(mass), 3), split=p.split, h=hulls))
    H = [q['h'] for q in pcs]; carve([q['k'] for q in pcs], H, K.name, [q['n'] for q in pcs])
    # little feet too small to have bodies of their own: what stands on them reaches down to the floor; and what is a hair's breadth off the floor stands on it too, or the whole thing rocks
    low = min(h[:, 1].min() for hs in H for h in hs); gap = low + size[1] / 2
    if gap < (0.008 if note.get('floats') else 0.036):
        for p, hs in zip(K.pieces, H):
            for i, h in enumerate(hs):
                if p.off: h[:, 1] = np.maximum(h[:, 1], -size[1] / 2 + 0.003); continue
                k = (h[:, 1] < low + 0.0025) | ((h[:, 1] < low + 0.004) & (gap > 0.0008))
                if k.any() and np.abs(h[k, 1] + size[1] / 2).max() > 1e-5: h[k, 1] = -size[1] / 2; hs[i] = reduced(h, 24)
    for q, hs in zip(pcs, H): hs = [np.round(h, 4) for h in hs]; q['h'] = [[[float(x) for x in h.ravel()], faces(h)] for h in hs]
    js = []; kept = {}
    for j in K.joints:
        a, b = (K.pieces.index(x) if isinstance(x, Piece) else next(i for i, p in enumerate(K.pieces) if p.name == x) for x in (j['a'], j['b'])); A, B = (kept.setdefault(x, None) if kept.get(x) is not None else kept.__setitem__(x, samples(whole[x])) or kept[x] for x in (a, b))
        if j['at'] is None:
            d, _ = cKDTree(B).query(A); r = j['reach']; near = A[d < r]
            while len(near) < 4: r *= 1.8; near = A[d < r]
            if r > j['reach'] * 4: print(f"   {K.name}: {K.pieces[a].name} and {K.pieces[b].name} are {d.min() * 1000:.0f} mm apart")
            at = (near.max(0) + near.min(0)) / 2; X = near - near.mean(0); w, v = np.linalg.eigh(X.T @ X); n = v[:, 0]; ln, wd = np.ptp(near @ v[:, 2]), np.ptp(near @ v[:, 1]); t = v[:, 2]
        else: at = (np.array(j['at'], float) - mid) * sc; n = np.array(j['n'], float); ln, wd = j['size']; t = np.cross(n, (0, 1, 0)); t = t if np.linalg.norm(t) > 0.1 else np.cross(n, (1, 0, 0)); t = t / np.linalg.norm(t)
        if j['n'] is not None: n = np.array(j['n'], float)
        n = n / np.linalg.norm(n); ca, cb = whole[a].p.mean(0), whole[b].p.mean(0)
        if j['n'] is None and n @ (cb - ca) < 0: n = -n                 # (from a towards b; given by hand it is taken as it is)
        r4 = lambda x: [round(float(y), 4) for y in x]; js.append([a, b, r4(at), r4(n), r4(t), round(float(max(ln, 0.012)), 4), round(float(max(wd, 0.012)), 4), j['T'], round(j['V'])])
    seen = {0}; go = True
    while go:
        go = False
        for j in js:
            if (j[0] in seen) != (j[1] in seen): seen |= {j[0], j[1]}; go = True
    if len(seen) < len(pcs): print(f"   {K.name}: not joined to the rest: {[p['n'] for i, p in enumerate(pcs) if i not in seen]}")
    return dict(dims=[round(float(x), 4) for x in size], mass=round(float(tot), 2), pieces=pcs, joints=js, **note)
