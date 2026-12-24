"""Things many models share: upholstery, drawers and doors with their gaps, handles, turned legs, bolts, taps, plants, books."""
import math
import numpy as np
import lib as L
from lib import box, cyl, lathe, tube, smooth, curve, plate, poly_round, sweep, cushion, merge, grid, noise, screw, V, rad, seg, ball, csg

def pad(s, r=0.04, puff=0.012, wrinkle=0.0025, seed=1, piping=0.0, div=None):
    """Upholstery stretched over a block: soft edges, a little swell on every side, the cloth not quite even."""
    s = np.array(s, float); d = div or tuple(max(2, int(x / 0.045)) for x in s); m = box(s, r, 5 if L.Q else 2, d if L.Q else (2, 2, 2)); h = s / 2
    def f(p):
        q = np.clip(p / h, -1, 1); b = [(1 - q[..., (k + 1) % 3] ** 2) * (1 - q[..., (k + 2) % 3] ** 2) for k in range(3)]; n = q / np.maximum(np.linalg.norm(q ** 5, axis=-1, keepdims=True) ** 0.2, 1e-6); o = np.stack([np.sign(q[..., k]) * np.abs(q[..., k]) ** 6 * b[k] for k in range(3)], -1); w = noise(p, 5, seed, 3)[..., None] * wrinkle; return p + o * puff + q * w
    m = m.bend(f)
    if piping:
        c = []
        for y in (h[1] - r * 0.3, -h[1] + r * 0.3): c.append(tube(smooth([(x, y, z) for x, z in ((-h[0] + r * .3, -h[2] + r * .3), (h[0] - r * .3, -h[2] + r * .3), (h[0] - r * .3, h[2] - r * .3), (-h[0] + r * .3, h[2] - r * .3))], r, 5, True), piping, 8, closed=True))
        m = merge(m, *c)
    return m
def taper_leg(h, a, b, r=0.004, splay=(0, 0), round_=False):
    """A leg h high standing on 0: a wide at the top, b at the foot, leaning out by `splay` at the foot."""
    m = cyl(b / 2, h, a / 2, 0.003, 28, div=4) if round_ else box((a, h, a), r, div=(1, 4, 1), along=1)
    k = lambda p: np.stack([p[..., 0] * (1 if round_ else (b + (a - b) * np.clip(p[..., 1] / h + .5, 0, 1)) / a) + splay[0] * (0.5 - p[..., 1] / h), p[..., 1], p[..., 2] * (1 if round_ else (b + (a - b) * np.clip(p[..., 1] / h + .5, 0, 1)) / a) + splay[1] * (0.5 - p[..., 1] / h)], -1); return m.bend(k).move(0, h / 2, 0)
def front(w, h, t=0.019, r=0.0015, style='flat', rail=0.07, along=1):
    """A drawer or door front, its face at z = t: flat, or a shaker frame round a panel that sits back."""
    if style == 'flat': return box((w, h, t), r, along=along).move(0, 0, t / 2)
    a = box((rail, h, t), r, along=1); b = box((w - 2 * rail, rail, t), r, along=0); return merge(a.move(-(w - rail) / 2, 0, t / 2), a.move((w - rail) / 2, 0, t / 2), b.move(0, (h - rail) / 2, t / 2), b.move(0, -(h - rail) / 2, t / 2), box((w - 2 * rail + .002, h - 2 * rail + .002, t * 0.5), 0, 0, along=1).move(0, 0, t * 0.25), sweep([(0, 0), (.007, 0), (0, .007)], [(-(w / 2 - rail), -(h / 2 - rail), t * .5), ((w / 2 - rail), -(h / 2 - rail), t * .5), ((w / 2 - rail), (h / 2 - rail), t * .5), (-(w / 2 - rail), (h / 2 - rail), t * .5)], True, up=(0, 0, 1)) if L.Q else None)
def bar_handle(l, r=0.005, stand=0.032, along='x'):
    """A bar on two posts, standing out along +z from z = 0."""
    m = merge(cyl(r, l, along=along, n=20, bevel=0.0015).move(0, 0, stand), *[cyl(r * 0.8, stand, along='z', n=14).move(*(((s * l * 0.36), 0) if along == 'x' else (0, s * l * 0.36)), stand / 2) for s in (-1, 1)], *([cyl(r * 1.5, 0.002, along='z', n=16).move(*(((s * l * 0.36), 0) if along == 'x' else (0, s * l * 0.36)), 0.001) for s in (-1, 1)] if L.Q else [])); return m
def cup_handle(w=0.09, h=0.032, d=0.024): k = seg(10, 4); n = seg(20, 8); return L.fix(grid([[((w / 2) * math.sin(a) * (0.35 + 0.65 * math.sin(b)), -h * 0.5 + h * math.cos(b) * (0.6 + 0.4 * math.cos(a)), d * math.sin(b) * math.cos(a) + 0.0005) for a in np.linspace(-math.pi / 2, math.pi / 2, n + 1)] for b in np.linspace(0, math.pi / 2 * 1.02, k + 1)]))
def knob(r=0.015, d=0.026): return lathe([(r * 0.62, 0), (r * 0.62, 0.002), (r * 0.36, 0.005), (r * 0.36, d * 0.45), (r * 0.8, d * 0.6), (r, d * 0.78), (r * 0.86, d * 0.95), (r * 0.4, d), (0, d)], 28, 50).rot('x', 90)
def bolt(r=0.006, h=0.004): return merge(cyl(r * 1.6, 0.0012, n=20, bevel=0.0003).move(0, 0.0006, 0), plate([(r * math.cos(a), r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 7)[:-1]], h, bevel=0.0006).move(0, h / 2 + 0.0012, 0)) if L.Q else None
def feet(K_piece, xs, zs, r=0.018, h=0.012, fin='rubber', y=0.0):
    for x in xs:
        for z in zs: K_piece.add(cyl(r, h, r * 0.85, 0.002, 20).move(x, y + h / 2, z), fin, False)
def book(w, h, d, fin, piece, at, lean=0, turn=0, seed=0):
    """A book standing on 0: w thick, h high, d deep; rounded back, boards that stand proud of the pages, a band or two on the back."""
    r = np.random.default_rng(seed); g = 0.003; M = lambda m: m.rot('z', lean, (w / 2, 0, 0)).rot('y', turn).move(*at)
    if not L.Q: piece.add(M(box((w, h, d), 0).move(0, h / 2, 0)), fin, False); return
    k = 5; a = np.linspace(-1, 1, 2 * k + 1); back = [(x * w / 2, d / 2 + 0.22 * w * (1 - x * x)) for x in a]; t = 0.0022; prof = back + [(-w / 2 + 0, -d / 2)][:0]
    boards = [box((t, h, d), 0.0008, 1).move(s * (w / 2 - t / 2), h / 2, 0) for s in (-1, 1)]; o = back[::-1] + [(x * (1 - 2 * t / w), z - t) for x, z in back]; spine = plate(o, h, bevel=0.0006, angle=40).move(0, h / 2, 0); piece.add(M(merge(*boards, spine)), fin, False)
    piece.add(M(box((w - 2 * t - 0.0004, h - 2 * g, d - g), 0.0005, 1).move(0, h / 2, -0.0 + g / 2)), 'paper', False)
    for y in ([0.16, 0.82] if r.random() < 0.6 else [0.75]): piece.add(M(grid([[(x, q, z + 0.0004) for x, z in back] for q in (h * y, h * y + h * 0.03 * (1 + 2 * r.random()))], flip=False)), 'gilt' if r.random() < 0.5 else 'paper', False)
def plant(piece, fin, base, height, spread, leaves, size=0.06, seed=1, droop=0.3, stems=7, bark='bark', wide=0.5, r0=0.006, crown=(0.35, 1.0), bush=False):
    """Stems that fork, with leaves along them, each its own size and turn."""
    r = np.random.default_rng(seed); one = L.leaf(1, wide, 0.22, 0.22, 6); places = []; stem = []; per = leaves // stems if L.Q else max(6, leaves // stems // 5); big = 1 if L.Q else 2.0
    for s in range(stems):
        a = 2 * math.pi * (s + r.random() * 0.7) / stems; lean = spread * (0.35 + 0.65 * r.random()) * (0.2 if s == 0 and not bush else 1); h = height * (0.65 + 0.35 * r.random()) * (1 if s else 1.05); P = [np.array(base) + (0.02 * math.cos(a), 0, 0.02 * math.sin(a)), np.array(base) + (lean * 0.35 * math.cos(a), h * 0.45, lean * 0.35 * math.sin(a)), np.array(base) + (lean * 0.8 * math.cos(a + 0.2), h * 0.82, lean * 0.8 * math.sin(a + 0.2)), np.array(base) + (lean * math.cos(a + 0.3), h, lean * math.sin(a + 0.3))]; c = curve(P, 16); stem.append(tube(c, np.linspace(r0, r0 * 0.3, len(c)), 8, cap=False))
        for i in range(per):
            f = crown[0] + (crown[1] - crown[0]) * (i + r.random()) / per; x = f * (len(c) - 1); j = min(int(x), len(c) - 2); q = c[j] + (c[j + 1] - c[j]) * (x - j); t = c[j + 1] - c[j]; t = t / np.linalg.norm(t); w = r.random() * 6.28 if bush else i * 2.4 + s; side = np.array([math.cos(w), 0, math.sin(w)]); d = side * (0.9) + t * (0.5 - droop * r.random()) + (0, 0.25 - droop * r.random(), 0); k = size * (0.6 + 0.6 * r.random()) * (1.15 - 0.45 * f) * big; off = side * (0.004 + (r.random() * size * 1.3 if bush else 0)); places.append((q + off, L.aim(d, (0, 1, 0), (r.random() - 0.5) * 60, k)))
    piece.add(merge(stem), bark, False); piece.add(L.scatter(one, places), fin, False)
def tap(spout=0.16, h=0.18, r=0.011):
    """A mixer tap standing on 0, its spout towards +z."""
    p = smooth([(0, 0, 0), (0, h, 0), (0, h, spout), (0, h - 0.045, spout)], 0.05, 10); return merge(tube(p, r, 20), cyl(r * 2.0, 0.006, n=32, bevel=0.0015).move(0, 0.003, 0), cyl(r * 1.35, 0.05, n=28).move(0, 0.028, 0), cyl(r * 1.15, 0.012, n=24, bevel=0.0015).move(0, h - 0.048, spout), tube([(r * 1.2, 0.038, 0), (r * 1.2 + 0.03, 0.040, 0)], 0.007, 14), tube([(r * 1.2 + 0.024, 0.040, 0), (r * 1.2 + 0.030, 0.10, 0.012)], 0.0042, 12, round_end=True))
def shell_box(piece, w, h, d, t, fin, y0=0, z0=0, liner=None, front=0.0, r=0.012, hull=True):
    """A cabinet open at the front (towards +z), its back at -d/2: sides, top, bottom, back; `liner`: another skin inside. The physics takes it for a solid block unless told otherwise."""
    y = y0 + h / 2
    for m in (box((t, h, d), r, 3).move(-w / 2 + t / 2, y, z0), box((t, h, d), r, 3).move(w / 2 - t / 2, y, z0), box((w - 0.002, t, d - 0.002), r, 3).move(0, y0 + h - t / 2, z0), box((w - 0.002, t, d - 0.002), r, 3).move(0, y0 + t / 2, z0), box((w - 0.004, h - 0.004, t), 0.002).move(0, y, z0 - d / 2 + t / 2)): piece.add(m, fin, False)
    if liner:
        W, H, D = w - 2 * t, h - 2 * t, d - t; e = 0.0015
        for m in (box((e, H, D), 0, 0).move(-W / 2 + e / 2, y, z0 + t / 2), box((e, H, D), 0, 0).move(W / 2 - e / 2, y, z0 + t / 2), box((W, e, D), 0, 0).move(0, y + H / 2 - e / 2, z0 + t / 2), box((W, e, D), 0, 0).move(0, y - H / 2 + e / 2, z0 + t / 2), box((W, H, e), 0, 0).move(0, y, z0 - d / 2 + t + e / 2)): piece.add(m, liner, False)
    if hull: piece.bulk += panels(w, h, d, t, y0, z0)
def panels(w, h, d, t, y0=0, z0=0, front=False):
    """The bodies of an open box: two sides, back, bottom, top."""
    y = y0 + h / 2; out = [box((t, h, d), 0, 0).move(s * (w / 2 - t / 2), y, z0) for s in (-1, 1)] + [box((w - 2 * t, t, d), 0, 0).move(0, y0 + a, z0) for a in (t / 2, h - t / 2)] + [box((w - 2 * t, h - 2 * t, t), 0, 0).move(0, y, z0 - d / 2 + t / 2)]
    return out + ([box((w - 2 * t, h - 2 * t, t), 0, 0).move(0, y, z0 + d / 2 - t / 2)] if front else [])
def ringwall(prof, t, k=8, at=(0, 0, 0), base=None):
    """The bodies of something round and hollow: `prof` a few (radius, height) going up the outside, its wall t thick, cut into k staves; base: the height of its floor."""
    out = []; q = 1 / math.cos(math.pi / k)
    for i in range(k):
        a = [2 * math.pi * (i + j) / k for j in (0, 1)]; pts = [(R * q * math.cos(b), y, R * q * math.sin(b)) for r, y in (prof[0], prof[-1]) for R in (r, max(0.002, r - t)) for b in a]; out.append(L.hull(pts).move(*at))
    if base is not None: out.append(cyl(prof[0][0] * 0.98, base - prof[0][1], n=16, bevel=0).move(0, (base + prof[0][1]) / 2, 0).move(*at))
    return out
def shaker(w, h, fin, t=0.02, rail=0.075, r=0.0018):
    """A framed door or drawer front, its back at z = 0."""
    a, b = box((rail, h, t), r, 2, along=1), box((w - 2 * rail + 0.0006, rail, t), r, 2, along=0); q = sweep([(0, 0), (.006, 0), (0, .007)], [(-(w / 2 - rail), -(h / 2 - rail), t * .55), ((w / 2 - rail), -(h / 2 - rail), t * .55), ((w / 2 - rail), (h / 2 - rail), t * .55), (-(w / 2 - rail), (h / 2 - rail), t * .55)], True, up=(0, 0, 1)) if L.Q else None
    return merge(a.move(-(w - rail) / 2, 0, t / 2), a.move((w - rail) / 2, 0, t / 2), b.move(0, (h - rail) / 2, t / 2), b.move(0, -(h - rail) / 2, t / 2), box((w - 2 * rail + .004, h - 2 * rail + .004, t * 0.55), 0, 0, along=1).move(0, 0, t * 0.275), q)
def cabinet(K, w, h, d, y0, fin='white', shelves=(0.5,), z0=0.0, T=1800, t=0.018, pre='', x0=0.0, top=False):
    """A chipboard cabinet that comes apart into its boards. Its pieces by name."""
    P = {}
    for s in (-1, 1): p = P['side_' + 'lr'[s > 0]] = K.p(f"{pre}side_{'lr'[s > 0]}", 'chipboard', None, 2 if h > 1.2 else 1); p.add(box((t, h, d), 0.0008, 1, along=1).move(x0 + s * (w / 2 - t / 2), y0 + h / 2, z0), fin)
    b = P['bottom'] = K.p(pre + 'bottom', 'chipboard'); b.add(box((w - 2 * t, t, d - 0.002), 0.0006, 1).move(x0, y0 + t / 2, z0), fin)
    k = P['back'] = K.p(pre + 'back', 'plywood', w * h * 0.006 * 700); k.add(box((w - 0.01, h - 0.01, 0.006), 0, 0).move(x0, y0 + h / 2, z0 - d / 2 + 0.012), fin)
    if top: u = P['top'] = K.p(pre + 'top', 'chipboard'); u.add(box((w - 2 * t, t, d - 0.002), 0.0006, 1).move(x0, y0 + h - t / 2, z0), fin)
    else:
        u = P['top'] = K.p(pre + 'rails', 'chipboard')
        for z in (-d / 2 + 0.06, d / 2 - 0.05): u.add(box((w - 2 * t, t, 0.09), 0.0006, 1).move(x0, y0 + h - t / 2, z0 + z), fin)
    for i, f in enumerate(shelves): s = P[f'shelf_{i}'] = K.p(f'{pre}shelf_{i}', 'chipboard'); s.add(box((w - 2 * t - 0.001, t, d - 0.05), 0.0006, 1).move(x0, y0 + h * f, z0 - 0.012), fin); [K.join(P[q], s, 260, 700) for q in ('side_l', 'side_r')]
    for q in ('side_l', 'side_r'): K.join(P[q], b, T, T * 2.2); K.join(P[q], u, T * 0.9, T * 2); K.join(P[q], k, 700, 2200)          # (each corner two cam locks and two dowels; the back is let into a groove)
    return P
