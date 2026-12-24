"""The loads: cast and quarried blocks, bricks, weights, drums, bags and packs.

Those marked `look` are one solid thing: the physics keeps its own box or cylinder for them (and breaks concrete, stone and brick the way it always does), and only the
model comes from here. The packs come apart: slabs, bricks, boards and sheets, held together by their bands."""
import math
import numpy as np
import lib as L
from lib import box, cyl, lathe, tube, smooth, curve, plate, poly_round, sweep, cushion, merge, grid, noise, V, rad, seg, ball, csg, loft, oval, shade, boxmap, Mesh, fix
from kit import kit
from parts import pad, bolt

# ---------- helpers ----------
def worn(m, h, amt, reach, f, seed=0, flat=0.0):
    """Edges knocked about: material gone where two faces meet, in patches; and faces not quite flat."""
    h = np.array(h, float)
    def fn(p):
        d = h - np.abs(p); o = np.sort(d, -1); near = np.exp(-(np.maximum(o[..., 1], 0) / reach) ** 2) * np.exp(-(np.maximum(o[..., 0], 0) / reach) ** 2); n = noise(p, f, seed, 4); bite = np.clip(n - 0.22, 0, 1) * near * amt * 2.6
        q = p - np.sign(p) * bite[..., None] * (d < reach * 2.2)
        if flat: q = q - np.sign(p) * (d == o[..., :1]) * (flat * (0.5 + 0.5 * noise(p, f * 0.6, seed + 3, 3)))[..., None]
        return q
    return m.bend(fn)
def cast(s, c=0.012, div=None, amt=0.0042, seed=1, flat=0.0004, f=13):
    """A block out of a mould: struck corners (chamfered), a few of them chipped."""
    s = np.array(s, float); div = div or tuple(max(4, int(x / 0.016)) for x in s); return worn(box(s, c, 1, div if L.Q else (2, 2, 2)), s / 2, amt if L.Q else 0, c * 1.6, f, seed, flat if L.Q else 0)
def pocket_anchor(K, top, x, z, r=0.042, deep=0.026, fin='galv'):
    """A lifting anchor in its round recess: what a crane clutch takes hold of. The recess is cut by the caller."""
    p = K; p.add(lathe([(0, -deep), (0.012, -deep), (0.012, -0.012), (0.019, -0.006), (0.019, -0.0025), (0.0165, -0.001), (0, -0.001)], 26, 40).move(x, top, z), fin, False)
def vary(m, seed=0):
    """Every side of a block shows another place of its map."""
    r = np.random.default_rng(seed + 40); o = r.uniform(0.0, 0.9, (6, 2)); a = np.abs(m.n).argmax(1); k = a * 2 + (np.take_along_axis(m.n, a[:, None], 1)[:, 0] < 0); t = m.t; ka = k[t[:, 0]]; same = (k[t] == ka[:, None]).all(1)
    # (a triangle across an edge goes with its first corner: its points are doubled)
    n0 = len(m.p); p = np.concatenate([m.p, m.p[t[~same].ravel()]]); n = np.concatenate([m.n, m.n[t[~same].ravel()]]); uv = np.concatenate([m.uv + o[k], m.uv[t[~same].ravel()] + np.repeat(o[ka[~same]], 3, 0)]); t2 = t.copy(); t2[~same] = n0 + np.arange(3 * (~same).sum()).reshape(-1, 3); return Mesh(p, n, uv, t2)
def bowl(r, deep, n=36): return lathe([(0, -deep), (r * 0.55, -deep * 0.97), (r * 0.82, -deep * 0.7), (r, 0.0), (r * 1.02, 0.004), (0, 0.004)], n, 80)

STROKES = {'0': [[(0, .2), (0, .8), (.25, 1), (.5, .8), (.5, .2), (.25, 0), (0, .2)]], '1': [[(.08, .8), (.3, 1), (.3, 0)]], '2': [[(0, .78), (.08, .95), (.27, 1), (.46, .93), (.5, .72), (.36, .45), (0, 0), (.52, 0)]], '3': [[(0, .85), (.2, 1), (.45, .92), (.47, .68), (.2, .53), (.47, .4), (.5, .16), (.25, 0), (0, .13)]],
 '4': [[(.38, 0), (.38, 1), (0, .3), (.54, .3)]], '5': [[(.48, 1), (.06, 1), (.03, .55), (.26, .62), (.49, .5), (.5, .2), (.28, 0), (0, .1)]], '6': [[(.45, .95), (.2, .9), (.02, .5), (.04, .15), (.25, 0), (.48, .14), (.48, .42), (.26, .55), (.05, .42)]], '7': [[(0, 1), (.5, 1), (.18, 0)]], '8': [[(.25, .53), (.04, .7), (.07, .92), (.25, 1), (.43, .92), (.46, .7), (.25, .53), (.02, .33), (.04, .08), (.25, 0), (.46, .08), (.48, .33), (.25, .53)]], '9': [[(.45, .58), (.24, .45), (.02, .58), (.02, .86), (.25, 1), (.46, .85), (.48, .5), (.3, .1), (.05, .05)]],
 'K': [[(0, 0), (0, 1)], [(.48, 1), (.02, .42)], [(.17, .6), (.5, 0)]], 'G': [[(.48, .82), (.28, 1), (.05, .85), (0, .5), (.05, .15), (.28, 0), (.5, .15), (.5, .45), (.28, .45)]], 'T': [[(0, 1), (.54, 1)], [(.27, 1), (.27, 0)]], 'L': [[(0, 1), (0, 0), (.45, 0)]], ' ': [], '.': [[(.1, 0), (.12, .02)]], 'C': [[(.48, .82), (.28, 1), (.05, .85), (0, .5), (.05, .15), (.28, 0), (.48, .16)]], 'E': [[(.46, 1), (0, 1), (0, 0), (.46, 0)], [(0, .52), (.38, .52)]], 'M': [[(0, 0), (0, 1), (.3, .4), (.6, 1), (.6, 0)]], 'N': [[(0, 0), (0, 1), (.5, 0), (.5, 1)]]}
def words(t, h, r, at=None, n=8):
    """Raised letters as a pattern maker lays them: rounded beads, h high, standing out of the plane z = 0. `at(x)`: bends the line of writing."""
    out = []; x = 0; adv = []
    for ch in t:
        st = STROKES[ch]; w = 0.6 if ch == 'M' else 0.52; adv.append((ch, x)); x += (w + 0.24) if ch != ' ' else 0.42
    W = x - 0.24
    for ch, x0 in adv:
        for s in STROKES[ch]:
            q = np.array([(x0 + a - W / 2, b - 0.5, 0) for a, b in s]) * h; P = smooth(q, 0.12 * h, 5) if len(q) > 2 else q; out.append(tube(P if at is None else np.array([at(p) for p in P]), r, n, round_end=True))
    return merge(out)

# ---------- concrete ----------
def cube(K, s, r, c):
    b = K.p('block', 'concrete', s ** 3 * 2400); m = cast((s, s, s), c, seed=int(s * 100)); y = s / 2
    if L.Q: m = csg(m, bowl(r, 0.028).move(0, y, 0), angle=34)
    b.add(vary(m, int(s * 10)).move(0, y, 0), 'concrete')
    if L.Q: pocket_anchor(b, s, 0, 0)
@kit('block', (0.5, 0.5, 0.5), look=True)
def block(K): cube(K, 0.5, 0.045, 0.012)
@kit('cube300', (0.3, 0.3, 0.3), look=True)
def cube300(K): cube(K, 0.3, 0.036, 0.008)
@kit('cube750', (0.75, 0.75, 0.75), look=True)
def cube750(K): cube(K, 0.75, 0.05, 0.016)
@kit('barrier', (1.5, 0.75, 0.75), look=True)
def barrier(K):
    b = K.p('block', 'concrete', 2025); m = cast((1.5, 0.75, 0.75), 0.022, div=(70, 36, 36), seed=4)
    slot = lambda x: box((0.17, 0.12, 0.9), 0.012, 2).move(x, -0.375 + 0.03, 0); groove = lambda s: box((0.09, 0.9, 0.13), 0.018, 3).move(s * 0.75, 0, 0)
    m = csg(m, slot(-0.36), slot(0.36), groove(-1), groove(1), *([bowl(0.05, 0.03).move(x, 0.375, 0) for x in (-0.42, 0.42)] if L.Q else []), angle=34); b.add(vary(m, 3).move(0, 0.375, 0), 'precast_face')
    if L.Q: [pocket_anchor(b, 0.75, x, 0) for x in (-0.42, 0.42)]
@kit('cylinder', (0.15, 0.3, 0.15), look=True)
def cylinder(K):
    b = K.p('body', 'concrete', 12.7); n = 40; pr = [(0, 0), (0.0725, 0), (0.0746, 0.0022)] + [(0.075, y) for y in np.linspace(0.004, 0.296, n if L.Q else 3)] + [(0.0742, 0.298), (0.0722, 0.3), (0.045, 0.3005), (0, 0.3)]
    m = lathe(pr, 96, 40); m = m.bend(lambda p: p - np.stack([p[..., 0], 0 * p[..., 0], p[..., 2]], -1) / 0.075 * (np.clip(noise(p, 90, 3, 3) - 0.45, 0, 1) * 0.0035 + 0.006 * np.clip(noise(p, 40, 5, 2) - 0.25, 0, 1) * np.exp(-(np.minimum(p[..., 1], 0.3 - p[..., 1]) / 0.006) ** 2))[..., None]) if L.Q else m; b.add(m, 'concrete')
@kit('blockwork', (0.44, 0.215, 0.1), look=True)
def blockwork(K):
    b = K.p('block', 'precast', 18.9); s = (0.44, 0.215, 0.1); m = box(s, 0.0025, 1, (74, 36, 18) if L.Q else (1, 1, 1)); h = np.array(s) / 2
    if L.Q: m = worn(m, h, 0.006, 0.007, 60, 2, 0.0012)
    b.add(vary(m, 5).move(0, h[1], 0), 'block_face')

# ---------- brick and stone ----------
def one_brick(seed, div=(30, 10, 15), frog=True):
    s = V(0.215, 0.065, 0.1025); m = box(s, 0.0022, 1, div if L.Q else (1, 1, 1))
    if L.Q: m = worn(m, s / 2, 0.0035 if frog else 0.0016, 0.004, 70, seed, 0.0009 if frog else 0.0004)
    if frog and L.Q:
        f = loft([oval(0.071, 0.024, 0.0205, 48, 6), oval(0.083, 0.034, 0.0345, 48, 6)]); m = csg(m, f, angle=30)
    return m
@kit('brick', (0.215, 0.065, 0.1025), look=True)
def brick(K): b = K.p('brick', 'brick', 2.87); m = one_brick(5, (54, 17, 26)); b.add(vary(m, 2).move(0, 0.0325, 0), 'brick_face')
@kit('granite', (0.5, 0.5, 0.5), look=True)
def granite(K):
    """Split from the bed: sawn above and below, rough at the sides, with the half-round marks of the drill holes it was split along."""
    b = K.p('block', 'granite', 337); g = 0.017; s = V(0.5 - 2 * g, 0.5, 0.5 - 2 * g); h = s / 2; m = box(s, 0.0035, 1, (58, 60, 58) if L.Q else (6, 6, 6))
    def rough(p):
        q = p.copy(); e = np.clip((h[1] - np.abs(p[..., 1])) / 0.022, 0, 1) ** 0.6
        for a in (0, 2):
            o = 2 - a; side = np.clip((np.abs(p[..., a]) - (h[a] - 0.0036)) / 0.0036, 0, 1); c = np.clip((h[o] - np.abs(p[..., o])) / 0.020, 0, 1) ** 0.6; bump = g * np.clip(0.52 + 0.75 * noise(p * (1, 1, 1), 8, 2 + a, 5) + 0.35 * np.clip(noise(p, 4, 7 + a, 2), 0, 1), 0, 1); q[..., a] = p[..., a] + np.sign(p[..., a]) * side * (bump * (0.25 + 0.75 * np.minimum(c, e)))
        return q
    m = m.bend(rough)
    if L.Q: m = csg(m, *[cyl(0.0085, 0.11, n=18).move(x, 0.215, s_ * (h[2] + 0.004)) for s_ in (-1, 1) for x in np.linspace(-0.19, 0.19, 5)], *[cyl(0.0085, 0.11, n=18).move(s_ * (h[0] + 0.004), 0.215, z) for s_ in (-1, 1) for z in np.linspace(-0.19, 0.19, 5)], angle=30)
    b.add(vary(m, 4).move(0, 0.25, 0), 'granite_face')
@kit('stone_block', (0.6, 0.4, 0.4), look=True)
def stone_block(K):
    """Rock-faced ashlar: a chiselled margin round every face and the middle left standing."""
    b = K.p('block', 'sandstone', 221); g = 0.020; s = V(0.6 - 2 * g, 0.4, 0.4 - 2 * g); h = s / 2; m = box(s, 0.003, 1, (78, 56, 52) if L.Q else (10, 8, 8))
    def face(p):
        q = p.copy()
        for a in (0, 2):
            o = 2 - a; side = np.clip((np.abs(p[..., a]) - (h[a] - 0.0031)) / 0.0031, 0, 1); e = np.minimum(h[1] - np.abs(p[..., 1]), h[o] - np.abs(p[..., o])); up = np.clip((e - 0.022) / 0.026, 0, 1); up = up * up * (3 - 2 * up)
            out = up * g * np.clip(0.60 + 0.55 * noise(p, 7, 3 + a, 5) + 0.25 * noise(p, 26, 5 + a, 3), 0.1, 1) + (1 - up) * np.clip(e / 0.012, 0, 1) * 0.0006 * np.sin((p[..., o] + 0.35 * p[..., 1]) * 620); q[..., a] = p[..., a] + np.sign(p[..., a]) * side * out
        return q
    b.add(vary(m.bend(face), 6).move(0, 0.2, 0), 'sandstone_face')

# ---------- steel, iron, lead ----------
@kit('steel_tonne', (0.5, 0.5, 0.5), look=True)
def steel_tonne(K):
    b = K.p('block', 's355', 981); m = box((0.5, 0.5, 0.5), 0.009, 1, (1, 1, 1))
    if L.Q: m = csg(m, box((0.17, 0.12, 0.085), 0.02, 4).move(0, 0.25, 0), *[cyl(0.012, 0.09, n=26).move(x, 0.25, z) for x in (-0.18, 0.18) for z in (-0.18, 0.18)], angle=30)
    b.add(m.move(0, 0.25, 0), 'steel_mill')
    if L.Q:
        b.add(cyl(0.0125, 0.176, n=26, along='x').move(0, 0.472, 0), 'steel_dark', False); b.add(box((0.12, 0.052, 0.0015), 0.0006, 1).move(0, 0.33, 0.2502), 'brass', False); [b.add(ball(0.003, 12, (1, 1, 0.6)).move(x, y, 0.2512), 'brass', False) for x in (-0.054, 0.054) for y in (0.31, 0.35)]; b.add(words('1000 KG', 0.021, 0.0011, n=6).move(0, 0.33, 0.2511), 'plate_ink', False)
@kit('steel_slab', (1.0, 0.05, 0.5), look=True)
def steel_slab(K):
    """Cut from plate with a torch: the drag lines of the flame down its edges, a little slag under the lower corner."""
    b = K.p('plate', 's355', 196); h = V(0.5, 0.025, 0.25); b.add(box((1.0, 0.05, 0.5), 0.0016, 2).move(0, 0.025, 0), 'steel_mill')
    if L.Q:
        # (the lines are a fraction of a millimetre deep: only the light sees them, so only the way the surface faces is changed)
        for a, o, n in ((2, 0, 420), (0, 2, 210)):
            for sg in (-1, 1):
                x = np.linspace(-(h[o] - 0.0018), h[o] - 0.0018, n + 1); y = np.linspace(-0.0232, 0.0232, 7); X, Y = np.meshgrid(x, y); P = np.zeros(X.shape + (3,)); P[..., o] = X; P[..., 1] = Y; P[..., a] = sg * (h[a] + 0.00006); lag = 0.0045 * ((0.0232 - Y) / 0.0464) ** 2; w = (X + lag) * 2 * math.pi / 0.0052 + 1.7 * noise(P, 14, 3, 2); N = np.zeros_like(P); N[..., a] = sg; k = 0.42 * np.cos(w); N[..., o] = k; N[..., 1] = -k * 0.0045 * 2 * (0.0232 - Y) / 0.0464 ** 2 + 0.10 * noise(P, 60, 5, 2); N /= np.linalg.norm(N, axis=2, keepdims=True); b.add(fix(grid(P, np.stack([X, Y], 2), normals=N)).move(0, 0.025, 0), 'steel_mill', False)
def block_weight(K, w, h, d, t, kg):
    """The old pattern of block weight: a cast body with a trough across its top, and a bar through the trough to lift it by."""
    b = K.p('weight', 'castiron', kg); rx, rz = w / 2, d / 2; low = [oval(rx * (0.985 if y in (0.0, h) else 1), rz * (0.98 if y in (0.0, h) else 1), y, 72, 9) for y in (0.0, h * 0.05, h * 0.5, h * 0.95, h)]; m = loft(low)
    m = csg(m, box((w * 0.62, h * 1.0, d * 0.62), h * 0.13, 5).move(0, h * 1.02, 0), angle=34); b.add(m, 'cast_iron')
    b.add(cyl(h * 0.115, w * 0.66, n=30, along='x').move(0, h * 0.82, 0), 'cast_iron', False)
    if L.Q: b.add(words(t, h * 0.30, h * 0.021).move(0, h * 0.48, rz - 0.0006), 'cast_iron', False); b.add(words(t, h * 0.30, h * 0.021).rot('y', 180).move(0, h * 0.48, -rz + 0.0006), 'cast_iron', False); b.add(cyl(h * 0.075, 0.004, n=24, along='x', bevel=0.001).move(rx - 0.001, h * 0.45, 0), 'lead_grey', False)
@kit('weight20', (0.2, 0.1, 0.14), look=True)
def weight20(K): block_weight(K, 0.2, 0.1, 0.14, '20 KG', 20)
@kit('weight50', (0.26, 0.14, 0.19), look=True)
def weight50(K): block_weight(K, 0.26, 0.14, 0.19, '50 KG', 50)
@kit('plate20', (0.4, 0.022, 0.4), look=True)
def plate20(K):
    b = K.p('plate', 'castiron', 20); r = 0.2; T = 0.022; half = [(0.0258, 0.0095), (0.0275, 0.0108), (0.047, 0.0108), (0.0525, 0.0086), (0.058, 0.0052), (0.150, 0.0052), (0.158, 0.0072), (0.166, 0.0106), (0.170, 0.011), (0.193, 0.011), (0.1985, 0.009), (0.2, 0.0055)]
    pr = [(0.0258, -0.0095)] + [(x, -y) for x, y in half[1:]] + [(x, y) for x, y in half[::-1]] + [(0.0258, -0.0095)]; b.add(lathe(pr, 128, 36).move(0, T / 2, 0), 'cast_iron')
    if L.Q:
        for sg in (1, -1):
            for t, a0 in (('20 KG', 90), ('20 KG', 270)):
                arc = lambda p, a0=a0: V((0.104 + p[1]) * math.cos(rad(a0) - p[0] / 0.104), 0, -(0.104 + p[1]) * math.sin(rad(a0) - p[0] / 0.104)); w = words(t, 0.034, 0.0017, arc); w = w if sg > 0 else w.mirror('z'); b.add(w.move(0, T / 2 + sg * 0.0054, 0), 'cast_iron', False)
@kit('lead_ingot', (0.3, 0.08, 0.1), look=True)
def lead_ingot(K):
    b = K.p('ingot', 'lead', 27.2); n = 40; ys = [0, 0.003, 0.012, 0.045, 0.070, 0.0775, 0.08]; g = [0.955, 0.985, 1, 0.965, 0.935, 0.91, 0.86]; m = loft([oval(0.15 * k, 0.05 * (k * 1.3 - 0.3), y, 80, 9) for y, k in zip(ys, g)], cap1=False)
    k = seg(26, 8); t = np.linspace(-1, 1, k + 1); U, W = np.meshgrid(t, t); X, Z = U * np.sqrt(1 - W * W * 0.06) * 0.129, W * np.sqrt(1 - U * U * 0.03) * 0.0415; Y = 0.08 - 0.0075 * (1 - U ** 4) * (1 - W ** 2) - 0.0006 * (1 + noise(np.stack([X, 0 * X, Z], -1), 60, 2, 3)); top = fix(grid(np.stack([X, Y, Z], 2), np.stack([X, Z], 2), flip=True))
    b.add(merge(m, top), 'lead_grey')
    if L.Q: b.add(words('25 KG', 0.022, 0.0012).rot('x', 90).rot('x', 180).move(0, 0.0735, 0.003), 'lead_grey', False)

# ---------- drums and bottles ----------
def outward(m): return fix(m if (m.n * m.p * (1, 0, 1)).sum() > 0 else Mesh(m.p, -m.n, m.uv, m.t))
def drum(K, fin, kg, dents=()):
    """A 200 litre drum: rolled seams top and bottom, two swaged hoops, a sunk head with its two bungs."""
    b = K.p('drum', 'steel', kg); R, H = 0.2855, 0.88; q = lambda y, w=0.022: [(R + 0.0045 * math.exp(-((t) / 0.0085) ** 2) * 1.0, y + t) for t in np.linspace(-w, w, 15 if L.Q else 3)]
    seam = lambda y, s: [(0.279, y), (0.2835, y - s * 0.0), (0.2885, y + s * 0.002), (0.29, y + s * 0.0055), (0.2888, y + s * 0.0095), (0.2862, y + s * 0.0125), (R, y + s * 0.018)]
    wall = seam(0.0, 1) + q(H * 0.335) + q(H * 0.665) + [(x, 2 * H / 2 - y) for x, y in seam(0.0, 1)[::-1]]
    head = [(0.279, H), (0.2765, H - 0.003), (0.2755, H - 0.018), (0.27, H - 0.0205), (0.25, H - 0.0205), (0.242, H - 0.0185), (0.10, H - 0.0175), (0, H - 0.0172)]; foot = [(0, 0.0165), (0.24, 0.0175), (0.27, 0.0195), (0.2755, 0.017), (0.2765, 0.003), (0.279, 0)]
    m = lathe(foot + wall[1:-1] + head, 120, 40)
    if L.Q and dents:
        def push(p):
            q2 = p.copy(); r = np.hypot(p[..., 0], p[..., 2])
            for a, y, w, d in dents: c = V(math.cos(rad(a)) * R, y, -math.sin(rad(a)) * R); l = np.linalg.norm((p - c) * (1, 0.8, 1), axis=-1); k = d * np.exp(-(l / w) ** 2) * (1 + 0.3 * noise(p, 14, 3, 2)); s = np.where(r > 0.2, 1 - k / np.maximum(r, 1e-6), 1); q2[..., 0] *= s; q2[..., 2] *= s
            return q2
        m = m.bend(push)
    b.add(m, fin)
    if L.Q:
        y = H - 0.0178
        for x, r in ((0.205, 0.029), (-0.205, 0.0155)):
            b.add(lathe([(r * 1.32, 0), (r * 1.3, 0.004), (r * 1.12, 0.006), (r * 1.08, 0.009), (r * 0.98, 0.010), (r * 0.94, 0.0075), (r * 0.5, 0.0072), (0, 0.0072)], 44, 40).move(x, y, 0), 'galv', False); b.add(merge(box((r * 1.45, 0.005, r * 0.22), 0.0012, 1), box((r * 0.22, 0.005, r * 1.45), 0.0012, 1)).move(x, y + 0.0085, 0), 'galv', False)
        a = np.linspace(rad(58), rad(122), 25); ys = np.linspace(0.36, 0.52, 2); lab = lambda r, a0, a1, y0, y1, fi: b.add(outward(grid([[(r * math.cos(t), y, -r * math.sin(t) * -1) for t in np.linspace(a0, a1, 25)] for y in (y0, y1)], [[(t * r, y) for t in np.linspace(a0, a1, 25)] for y in (y0, y1)])), fi, False)
        for r, a0, a1, y0, y1, fi in ((R + 0.0006, 60, 120, 0.345, 0.545, 'label_white'), (R + 0.0009, 60, 120, 0.515, 0.545, 'label_blue'), (R + 0.0009, 64, 84, 0.375, 0.440, 'plate_ink'), (R + 0.0009, 89, 116, 0.46, 0.468, 'plate_ink'), (R + 0.0009, 89, 113, 0.44, 0.446, 'plate_ink'), (R + 0.0009, 89, 116, 0.42, 0.426, 'plate_ink'), (R + 0.0009, 89, 108, 0.40, 0.406, 'plate_ink')): lab(r, rad(a0), rad(a1), y0, y1, fi)
@kit('drum_full', (0.58, 0.88, 0.58), look=True)
def drum_full(K): drum(K, 'drum_blue', 235)
@kit('drum_empty', (0.58, 0.88, 0.58), look=True)
def drum_empty(K): drum(K, 'drum_red', 18, ((200, 0.30, 0.055, 0.016), (318, 0.60, 0.075, 0.012), (30, 0.12, 0.05, 0.010)))
@kit('gas_cylinder', (0.23, 1.46, 0.23), look=True)
def gas_cylinder(K):
    b = K.p('bottle', 'steel', 80); R = 0.1125; body = [(0, 0.022), (0.05, 0.020), (0.082, 0.012), (0.098, 0.003), (0.106, 0.004), (R, 0.018)] + [(R, y) for y in np.linspace(0.03, 1.16, 6)]; dome = [(R * math.cos(t) ** 0.8 if t < 1.55 else 0.03, 1.16 + 0.115 * math.sin(t)) for t in np.linspace(0.05, 1.28, 14)]; b.add(lathe(body + dome + [(0.034, 1.278), (0.033, 1.292)], 72, 34), 'gas_grey')
    b.add(outward(lathe([(R + 0.0006, 1.02), (R + 0.0006, 1.10)], 72, 180)), 'gas_green', False); b.add(lathe([(0.033, 1.285), (0.036, 1.288), (0.036, 1.312), (0.033, 1.315), (0.02, 1.315)], 40, 34), 'steel_dark', False)
    # the valve: a body with its outlet to one side and a hand wheel on top, inside an open guard
    b.add(merge(lathe([(0.015, 1.31), (0.015, 1.325), (0.019, 1.33), (0.019, 1.362), (0.013, 1.368), (0.012, 1.385), (0.008, 1.388), (0.008, 1.402)], 30, 34), cyl(0.0125, 0.040, n=26, along='x').move(0.030, 1.346, 0), cyl(0.0155, 0.012, n=6, along='x').move(0.046, 1.346, 0)), 'brass', False)
    a = np.linspace(0, 2 * math.pi, 49)[:-1]; w = tube(np.stack([0.026 * np.cos(a) * (1 + 0.035 * np.cos(7 * a)), 0 * a + 1.402, 0.026 * np.sin(a) * (1 + 0.035 * np.cos(7 * a))], 1), 0.0045, 10, closed=True); b.add(merge(w, *[tube([(0, 1.402, 0), (0.026 * math.cos(t), 1.402, 0.026 * math.sin(t))], 0.0034, 8) for t in (0, 2.094, 4.189)], cyl(0.009, 0.010, n=20).move(0, 1.402, 0)), 'black_metal', False)
    ring = lambda y, r=0.0075: tube(np.stack([0.079 * np.cos(a), 0 * a + y, 0.079 * np.sin(a)], 1), r, 10, closed=True); b.add(merge(ring(1.452), *[tube(smooth([(0.079 * math.cos(t), 1.452, 0.079 * math.sin(t)), (0.080 * math.cos(t), 1.33, 0.080 * math.sin(t)), (0.076 * math.cos(t), 1.262, 0.076 * math.sin(t))], 0.03, 5), 0.0068, 10) for t in (0.6, 2.54, 3.74, 5.68)]), 'gas_grey', False)
    a2 = np.linspace(0, 2 * math.pi, 5)[:-1]; b.add(lathe([(0.1075, 0), (0.1135, 0.0), (0.115, 0.004), (0.115, 0.052), (0.1135, 0.055), (0.1125, 0.055)], 72, 34), 'black_metal', False)
    if L.Q: b.add(words('G20', 0.03, 0.0008, lambda p: V((R + 0.0004) * math.sin(p[0] / R), p[1] + 0.92, (R + 0.0004) * math.cos(p[0] / R)), 6), 'plate_white', False)

# ---------- bags ----------
def sack(s, flat=0.55, seed=1, wr=0.006, n=46, lumps=0.0):
    """A filled sack lying down: a slab with rounded sides, sunk where it lies, creased towards its ends."""
    h = np.array(s, float) / 2; k = seg(n, 10); t = np.linspace(-1, 1, k + 1); t = np.sign(t) * np.abs(t) ** 0.86; U, W = np.meshgrid(t, t); pin = 0.045; X = U * (1 - pin * (1 - W ** 2)); Z = W * (1 - pin * 1.2 * (1 - U ** 2)); out = []
    e = 1 - np.maximum(np.abs(U) ** 3.2, np.abs(W) ** 2.6); prof = np.clip(e, 0, 1) ** 0.42; prof = flat * np.minimum(prof * 1.25, 1) + (1 - flat) * prof
    for sg in (1, -1):
        P = np.stack([X * h[0], sg * h[1] * prof, Z * h[2]], 2); end = np.exp(-((1 - np.abs(U)) / 0.30) ** 2); w = wr * noise(P * (1, 0.1, 1), 14, seed + (sg < 0), 4) * (0.3 + 0.7 * prof) + wr * 1.5 * end * np.sin(W * 21 + 3 * noise(P, 6, seed + 9)) * prof
        P[..., 1] += sg * w * (1 if sg > 0 else 0.25) + (lumps * noise(P * (1, 0, 1), 7, seed + 4, 2) * prof if sg > 0 else 0); P[..., 1] = np.clip(P[..., 1], -h[1], None); out.append(fix(grid(P, np.stack([X * h[0] + 0.3, Z * h[2] + (0.2 if sg > 0 else 0.7)], 2), flip=sg > 0)))
    return merge(out)
@kit('sandbag', (0.6, 0.12, 0.3), look=True)
def sandbag(K):
    b = K.p('bag', 'cloth', 25); m = sack((0.53, 0.12, 0.3), 0.45, 3, 0.0055, 60, 0.008).move(-0.035, 0.06, 0); b.add(m, 'hessian')
    # the neck, gathered and tied, and the frayed end beyond the string
    k = 40; a = np.linspace(0, 2 * math.pi, (k if L.Q else 14) + 1)[:-1]; ring = lambda x, ry, rz, y, f: np.stack([np.full(len(a), x) + (0.006 * np.sin(5 * a + 1) if f > 0.4 else 0), y + ry * np.sin(a) * (1 + f * 0.24 * np.cos(9 * a)), rz * np.cos(a) * (1 + f * 0.24 * np.cos(9 * a + 1))], 1)
    R = [ring(0.205, 0.036, 0.088, 0.056, 0.05), ring(0.225, 0.030, 0.060, 0.055, 0.3), ring(0.240, 0.018, 0.028, 0.054, 0.7), ring(0.250, 0.014, 0.018, 0.054, 0.6), ring(0.262, 0.017, 0.030, 0.053, 0.8), ring(0.283, 0.021, 0.052, 0.050, 1), ring(0.300, 0.020, 0.060, 0.046, 1)]; P = np.array(R); P = np.concatenate([P, P[:, :1]], 1); g = grid(P, wrap_u=True); b.add(merge(fix(g if (g.n[:, 1] * (g.p[:, 1] - 0.053)).mean() > 0 else Mesh(g.p, -g.n, g.uv, g.t)), fix(Mesh(g.p, -g.n if (g.n[:, 1] * (g.p[:, 1] - 0.053)).mean() > 0 else g.n, g.uv, g.t))), 'hessian', False)
    b.add(merge(*[tube(np.stack([0 * a + 0.2475 + i * 0.0036, 0.054 + 0.0165 * np.sin(a), 0.0205 * np.cos(a)], 1), 0.0021, 7, closed=True) for i in range(3)], tube(curve([(0.25, 0.070, 0.006), (0.262, 0.082, 0.02), (0.275, 0.074, 0.045), (0.28, 0.055, 0.066)], 20), 0.002, 7)), 'twine', False)
@kit('cement_bag', (0.5, 0.1, 0.3), look=True)
def cement_bag(K):
    b = K.p('bag', 'paper', 25); h = V(0.25, 0.05, 0.15); k = seg(64, 12); t = np.linspace(-1, 1, k + 1); t = np.sign(t) * np.abs(t) ** 0.8; U, W = np.meshgrid(t, t); wall = lambda q, p: np.clip(1 - np.abs(q) ** p, 0, 1)
    def top(X, Z, sg): u, w = X / h[0], Z / h[2]; e = (wall(u, 9) ** 0.36) * (wall(w, 6) ** 0.40); p = np.stack([X, 0 * X, Z], -1); cr = 0.0022 * noise(p, 16, 4 if sg > 0 else 8, 4) + 0.0026 * np.exp(-((1 - np.abs(u)) / 0.24) ** 2) * np.sin(w * 13 + 3 * noise(p, 7, 2)) + 0.0014 * np.exp(-((1 - np.abs(w)) / 0.2) ** 2) * np.sin(u * 30 + 4 * noise(p, 7, 5)); return sg * h[1] * np.minimum(e * 1.02, 1) + sg * cr * e * (1 if sg > 0 else 0.2)
    X, Z = U * h[0], W * h[2]
    for sg in (1, -1): Y = np.clip(top(X, Z, sg), -h[1], None); b.add(fix(grid(np.stack([X, Y + h[1], Z], 2), np.stack([X + 0.25, Z + 0.15], 2), flip=sg > 0)), 'kraft')
    # the glued flaps at its ends, and what is printed on it
    for s_ in (-1, 1): b.add(box((0.0012, 0.066, 0.235), 0.0004, 1).rot('z', 4 * s_).move(s_ * 0.2475, 0.05, 0), 'kraft', False)
    def ink(x0, x1, z0, z1, fi, nx=30, nz=20, shape=None):
        x, z = np.meshgrid(np.linspace(x0, x1, seg(nx, 6) + 1), np.linspace(z0, z1, seg(nz, 4) + 1)); x, z = (x, z) if shape is None else shape(x, z); b.add(fix(grid(np.stack([x, top(x, z, 1) + h[1] + 0.0009, z], 2), np.stack([x, z], 2), flip=True)), fi, False)
    ink(-0.215, 0.215, -0.108, -0.070, 'ink_blue', 44, 6); ink(-0.215, 0.215, 0.088, 0.108, 'ink_red', 44, 4); ink(-0.205, -0.095, -0.045, 0.065, 'ink_blue', 14, 14, lambda x, z: (-0.15 + (x + 0.15) * (z + 0.045) / 0.11, z))
    if L.Q:
        up = lambda w, x, z: Mesh(np.stack([w.p[:, 0] + x, top(w.p[:, 0] + x, w.p[:, 1] * -1 + z, 1) + h[1] + 0.0008 + np.maximum(w.p[:, 2], 0) * 0.12, w.p[:, 1] * -1 + z], 1), np.tile((0, 1.0, 0), (len(w.p), 1)), w.uv, w.t); f = lambda w: fix(w)
        b.add(f(up(words('CEMENT', 0.052, 0.0052, n=6), 0.055, -0.012)), 'ink_blue', False); b.add(f(up(words('25 KG', 0.034, 0.0034, n=6), 0.02, 0.050)), 'ink_blue', False)
@kit('bulk_bag', (0.9, 0.9, 0.9), look=True)
def bulk_bag(K):
    """A big woven bag of sand: square corners pulled round, creases running up from its foot, a skirt gathered on top and four lifting loops lying over it."""
    b = K.p('bag', 'cloth', 1090); n = 144 if L.Q else 28; k = 44 if L.Q else 9; a = np.linspace(0, 2 * math.pi, n + 1)[:-1]; rows = []
    for i, v in enumerate(np.linspace(0, 1, k + 1)):
        y = 0.79 * v; belly = 0.90 + 0.10 * math.sin(math.pi * min(1, v * 0.92 + 0.06)) ** 0.7; edge = 1 - 0.10 * math.exp(-(v / 0.055) ** 2) - 0.16 * math.exp(-((1 - v) / 0.05) ** 2); p = 4.6 - 1.2 * v; c, s = np.cos(a), np.sin(a); f = lambda x: np.sign(x) * np.abs(x) ** (2 / p); X, Z = f(c), -f(s); P = np.stack([X * 0.45 * belly * edge, np.full(n, y), Z * 0.45 * belly * edge], 1); r = np.hypot(X, Z)
        w = 0.007 * noise(P, 6, 3, 4) + 0.006 * np.sin(a * 4 * 6 + 5 * noise(P * (1, 0.25, 1), 3.5, 5)) * (0.25 + 0.75 * abs(2 * v - 1) ** 1.5) * np.clip(r, 0.7, 1.5); P[:, 0] *= 1 + w; P[:, 2] *= 1 + w; rows.append(P)
    R = np.array(rows); R[..., 0] = np.clip(R[..., 0], -0.45, 0.45); R[..., 2] = np.clip(R[..., 2], -0.45, 0.45); PP = np.concatenate([R, R[:, :1]], 1); u = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(PP[k // 2], axis=0), axis=1))]); b.add(L.fix_grid(grid(PP, np.stack(np.meshgrid(u, PP[:, 0, 1]), 2), wrap_u=True), R.mean(1)), 'wovenpp')
    q = 30 if L.Q else 8; t = np.linspace(-1, 1, q + 1); U, W = np.meshgrid(t, t); X, Z = U * 0.385, W * 0.385; Y = 0.785 + 0.040 * (1 - U ** 2) * (1 - W ** 2) + 0.010 * noise(np.stack([X, 0 * X, Z], -1), 6, 7, 4); b.add(fix(grid(np.stack([X, Y, Z], 2), np.stack([X, Z], 2), flip=True)), 'wovenpp', False)
    # the skirt: gathered to a neck and tied
    A = np.linspace(0, 2 * math.pi, (96 if L.Q else 18) + 1)[:-1]; sk = [np.stack([r * np.cos(A) * (1 + g * np.cos(13 * A + i)), np.full(len(A), y) + 0.006 * np.sin(6 * A + i), r * np.sin(A) * (1 + g * np.cos(13 * A + i))], 1) for i, (r, y, g) in enumerate([(0.30, 0.80, 0.03), (0.20, 0.822, 0.08), (0.10, 0.845, 0.16), (0.055, 0.858, 0.2), (0.050, 0.866, 0.2), (0.085, 0.878, 0.24), (0.125, 0.886, 0.26), (0.150, 0.880, 0.28)])]
    S = np.array(sk); S = np.concatenate([S, S[:, :1]], 1); g = grid(S, wrap_u=True); b.add(merge(fix(g), fix(Mesh(g.p, -g.n, g.uv, g.t[:, ::-1]))), 'wovenpp', False); b.add(tube(np.stack([0.056 * np.cos(A), 0 * A + 0.862, 0.056 * np.sin(A)], 1), 0.0045, 8, closed=True), 'twine', False)
    # lifting loops: webbing sewn to the corners, standing up and falling over
    for sx in (-1, 1):
        for sz in (-1, 1):
            c0 = V(sx * 0.405, 0.60, sz * 0.30); path = curve([(sx * 0.4445, 0.50, sz * 0.27), (sx * 0.4465, 0.66, sz * 0.285), (sx * 0.425, 0.80, sz * 0.30), (sx * 0.36, 0.893, sz * 0.315), (sx * 0.315, 0.893, sz * 0.36), (sx * 0.30, 0.80, sz * 0.425), (sx * 0.285, 0.66, sz * 0.4465), (sx * 0.27, 0.50, sz * 0.4445)], 60); T = np.gradient(path, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True); mid = path.mean(0) * (0, 0, 0); O = path * (1, 0, 1); O /= np.linalg.norm(O, axis=1, keepdims=True); up = np.where((path[:, 1:2] > 0.86), (0, 1.0, 0), O); N = up - T * (up * T).sum(1, keepdims=True); N /= np.linalg.norm(N, axis=1, keepdims=True); B = np.cross(T, N); w = 0.026; prof = [(-w, -0.0014), (w, -0.0014), (w, 0.0014), (-w, 0.0014)]; ring = np.array([[path[i] + B[i] * x + N[i] * (y + 0.0022) for x, y in prof] for i in range(len(path))]); ring = np.concatenate([ring, ring[:, :1]], 1); parts = [fix_out_strip(ring, j) for j in range(4)]; b.add(merge(parts), 'webbing', False)
def fix_out_strip(r, j):
    P = r[:, [j, j + 1]]; g = grid(P); c = r[:, :4].mean(1); d = (P.mean(1) - c); s = np.einsum('ij,ij->i', g.n.reshape(P.shape).mean(1), d).mean(); return fix(g if s > 0 else Mesh(g.p, -g.n, g.uv, g.t))

@kit('water_tank', (1.2, 1.16, 1.0), look=True)
def water_tank(K):
    """An intermediate bulk container: a blown plastic bottle in a cage of welded tube on a steel pallet, with a screw cap above and a tap below."""
    b = K.p('tank', 'steel', 1060); ys = [0.155, 0.17, 0.20] + list(np.linspace(0.25, 1.00, 22 if L.Q else 4)) + [1.045, 1.072, 1.085]; g = [0.93, 0.975, 0.99] + [1] * (22 if L.Q else 4) + [0.985, 0.95, 0.90]; rib = lambda y: 1 - 0.006 * (0.5 + 0.5 * math.cos(y * 2 * math.pi / 0.17)) if L.Q else 1
    b.add(loft([oval(0.565 * k * rib(y), 0.467 * k * rib(y), y, 120, 11) for y, k in zip(ys, g)], cap1=False), 'hdpe'); q = seg(24, 6); t = np.linspace(-1, 1, q + 1); U, W = np.meshgrid(t, t); X, Z = U * 0.510, W * 0.421; b.add(fix(grid(np.stack([X, 1.084 + 0.014 * (1 - U ** 2) * (1 - W ** 2), Z], 2), np.stack([X, Z], 2), flip=True)), 'hdpe', False)
    b.add(lathe([(0.118, 1.09), (0.116, 1.098), (0.094, 1.106), (0.090, 1.112)], 64, 40), 'hdpe', False); cap = [(0.0, 1.150), (0.060, 1.150), (0.083, 1.147), (0.0865, 1.142), (0.0865, 1.112), (0.084, 1.110)]; m = lathe(cap[::-1], 96, 34)
    if L.Q: m = m.bend(lambda p: p + p * (1, 0, 1) * np.where((np.hypot(p[..., 0], p[..., 2]) > 0.082) & (p[..., 1] < 1.141), 0.012 * np.sign(np.sin(np.arctan2(p[..., 2], p[..., 0]) * 40)), 0)[..., None])
    b.add(m, 'cap_red', False); b.add(merge(box((0.12, 0.010, 0.016), 0.003, 2), box((0.016, 0.010, 0.12), 0.003, 2)).move(0, 1.152, 0), 'cap_red', False)
    # the cage
    r = 0.0088; X0, Z0 = 0.584, 0.484; ring = lambda y, rr=r: tube(smooth([(-X0, y, -Z0), (X0, y, -Z0), (X0, y, Z0), (-X0, y, Z0)], 0.07, 6, True), rr, 10, closed=True); tubes = [ring(y) for y in ((0.20, 0.36, 0.52, 0.68, 0.84, 0.98) if L.Q else (0.20, 0.52, 0.84))] + [ring(1.075, 0.0112)]
    for x in np.linspace(-0.47, 0.47, 7 if L.Q else 5):
        for s_ in (-1, 1): tubes.append(tube([(x, 0.14, s_ * (Z0 + 0.0115)), (x, 1.082, s_ * (Z0 + 0.0115))], r, 10))
    for z in np.linspace(-0.37, 0.37, 6 if L.Q else 4):
        for s_ in (-1, 1): tubes.append(tube([(s_ * (X0 + 0.0115), 0.14, z), (s_ * (X0 + 0.0115), 1.082, z)], r, 10))
    for x in (-0.24, 0.24): tubes.append(tube(smooth([(x, 1.07, -Z0), (x, 1.108, -Z0 + 0.05), (x, 1.108, Z0 - 0.05), (x, 1.07, Z0)], 0.03, 5), r, 10))
    b.add(merge(tubes), 'galv', False)
    # the pallet: a pressed tray on nine feet and three skids
    b.add(box((1.19, 0.016, 0.99), 0.005, 2).move(0, 0.137, 0), 'galv', False); feet = [box((0.13 if abs(x) > 0.1 else 0.15, 0.108, 0.10), 0.012, 2).move(x, 0.074, z) for x in (-0.525, 0, 0.525) for z in (-0.44, 0, 0.44)]; b.add(merge(feet), 'galv', False); b.add(merge([box((1.2, 0.020, 0.10), 0.004, 2).move(0, 0.010, z) for z in (-0.44, 0, 0.44)]), 'galv', False)
    # the tap, its lever and its cap; the plate that says what is in it
    b.add(merge(cyl(0.040, 0.05, n=40, along='x').move(0.585, 0.205, 0), lathe([(0.0, -0.045), (0.034, -0.043), (0.038, -0.03), (0.038, 0.03), (0.030, 0.04), (0.012, 0.045), (0.012, 0.062)], 34, 40).move(0.560, 0.205, 0)), 'plastic_black', False); b.add(cyl(0.036, 0.018, n=40, along='x').move(0.590, 0.205, 0), 'cap_red', False); b.add(box((0.020, 0.010, 0.13), 0.004, 2).move(0.560, 0.272, 0.045), 'cap_red', False)
    b.add(box((0.30, 0.21, 0.0016), 0.0006, 1).move(0.12, 0.60, Z0 + 0.0225), 'label_white', False)
    if L.Q: b.add(words('1000 L', 0.05, 0.0035, n=6).scale(1, 1, 0.3).move(0.12, 0.645, Z0 + 0.0235), 'plate_ink', False); [b.add(box((w, 0.007, 0.0004), 0, 0).move(0.12 - (0.25 - w) / 2, y, Z0 + 0.0236), 'plate_ink', False) for w, y in ((0.25, 0.595), (0.21, 0.575), (0.25, 0.555), (0.16, 0.535))]

# ---------- packs that come apart ----------
def band(pts, w, t=0.0008, along=2):
    """A flat strap along a run of points (in the plane across `along`), w wide."""
    P = np.array(pts, float); return P
def strap_run(a, b, w, out, t=0.0010):
    """A straight piece of banding from a to b, lying on a face that looks `out`."""
    a, b, out = V(*a), V(*b), V(*out); d = b - a; l = np.linalg.norm(d); d /= l; s = np.cross(out, d); M = np.stack([d, out, s], 1); m = box((l, t, w), 0.0002 if L.Q else 0, 1); return m.mat(M).move(*((a + b) / 2 + out * t * 0.5))
@kit('slab_stack', (0.6, 0.5, 0.6), carry=60000, label='Stack of paving slabs', made='Ten pressed slabs, banded')
def slab_stack(K):
    T = 0.05; P = []; r = np.random.default_rng(4)
    for i in range(10):
        dx, dz, a = (r.uniform(-0.0012, 0.0012), r.uniform(-0.0012, 0.0012), r.uniform(-0.12, 0.12)); p = K.p(f'slab_{i}', 'precast', 43.2, 2); s = V(0.597, T - 0.0006, 0.597); m = box(s, 0.004, 1, (36, 3, 36) if L.Q else (2, 1, 2)); m = worn(m, s / 2, 0.0018, 0.004, 26, i, 0.0004) if L.Q else m; p.add(m.tex(1, 0, (0.31 * i, 0.17 * i)).rot('y', a).move(dx, T * (i + 0.5), dz), 'precast_face'); P.append(p); y0, y1 = T * i, T * (i + 1)
        for x in (-0.17, 0.17):
            for s_ in (-1, 1): p.add(strap_run((x, y0, s_ * 0.2995), (x, y1, s_ * 0.2995), 0.016, (0, 0, s_), 0.0008), 'strap_black', False)
            if i == 9: p.add(strap_run((x, y1 - 0.0004, -0.2995), (x, y1 - 0.0004, 0.2995), 0.016, (0, 1, 0), 0.0004), 'strap_black', False)
        if i == 7 and L.Q: [p.add(box((0.020, 0.030, 0.0024), 0.0006, 1).move(x, y0 + 0.025, 0.2998), 'galv', False) for x in (-0.17, 0.17)]
    for a, b in zip(P, P[1:]): K.join(a, b, 1500, 1500, n=(0, 1, 0), reach=0.004)
@kit('brick_pack', (0.9, 0.78, 0.65), carry=90000, label='Pack of bricks', made='Facing bricks, banded')
def brick_pack(K):
    """288 bricks on their beds, headers and stretchers as the setting machine leaves them; they come away in handfuls of six."""
    r = np.random.default_rng(9); bl, bh, bw = 0.215, 0.065, 0.1025; gx, gz = 0.9 / 4, 0.65 / 6; kinds = [one_brick(i, (7, 2, 4), False) if L.Q else box((bl, bh, bw), 0) for i in range(5 if L.Q else 1)]; G = {}
    for ix in range(4):
        for iz in range(2):
            for iy in range(6): G[ix, iy, iz] = K.p(f'b_{ix}{iy}{iz}', 'brick', 6 * 2.87)
    for ix in range(4):
        for jz in range(6):
            for jy in range(12):
                k = int(r.integers(len(kinds))); m = kinds[k]; m = m.rot('y', 180) if r.random() < 0.5 else m; m = m.tex(1, 0, (r.uniform(0, 0.43), r.uniform(0, 0.215))).rot('y', r.uniform(-0.5, 0.5)); d = r.uniform(-0.0025, 0.0025, 2); fin = ('brick_face', 'brick_dark', 'brick_light')[int(r.choice(3, p=(0.62, 0.22, 0.16)))]; G[ix, jy // 2, jz // 3].add(m.move((ix - 1.5) * gx + d[0], (jy + 0.5) * bh, (jz - 2.5) * gz + d[1] * 0.6), fin)
    for (x, y, z), p in G.items():
        for d in ((1, 0, 0), (0, 1, 0), (0, 0, 1)):
            q = G.get((x + d[0], y + d[1], z + d[2]))
            if q: K.join(p, q, 5200, 6000, n=d, reach=0.02, at=((x - 1.5 + d[0] / 2) * gx, (y + 0.5 + d[1] / 2) * 2 * bh, (z - 0.5 + d[2] / 2) * 3 * gz), size=(0.12, 0.10))
    for x in (-0.24, 0.24):                                                        # two bands over the top and down the sides, in a length for every handful they pass
        ix = 0 if x < 0 else 3; ix = min(3, max(0, int((x + 0.45) / gx)))
        for iy in range(6):
            for s_, iz in ((-1, 0), (1, 1)): G[ix, iy, iz].add(strap_run((x, iy * 0.13, s_ * 0.3245), (x, (iy + 1) * 0.13, s_ * 0.3245), 0.018, (0, 0, s_), 0.0005), 'strap_black', False)
        for iz in (0, 1): G[ix, 5, iz].add(strap_run((x, 0.7793, (iz - 1) * 0.3245), (x, 0.7793, iz * 0.3245), 0.018, (0, 1, 0), 0.0006), 'strap_black', False)
def board(s, seed, ends='wood_end', face='wood_face', r=0.002):
    """A sawn board along x: its long faces in one finish and its two sawn ends in another."""
    s = V(*s); m = box(s, r, 1, along=0); e = np.abs(m.n[m.t].mean(1)[:, 0]) > 0.7; a = Mesh(m.p, m.n, m.uv, m.t[~e]); b = Mesh(m.p, m.n, np.stack([m.p[:, 2], m.p[:, 1]], 1), m.t[e]); return a, b
@kit('timber_pack', (2.4, 0.75, 1.2), carry=60000, label='Pack of timber', made='Banded pack of softwood')
def timber_pack(K):
    """Ninety carcassing boards, five wide and eighteen deep with thin laths between the layers; two boards go together."""
    r = np.random.default_rng(3); nx, ny = 6, 15; w, h = 1.2 / nx, 0.75 / ny; G = {}
    for i in range(nx):
        for j in range(0, ny, 2): G[i, j // 2] = K.p(f't_{i}_{j // 2}', 'timber', 1, 3)
    for i in range(nx):
        for j in range(ny):
            q = G[i, j // 2]; d = r.uniform(-0.006, 0.006); bow = r.uniform(-0.0015, 0.0015); a, e = board((2.386, h - 0.0012, w - 0.003), j); o = (r.uniform(0, 3), r.uniform(0, 0.7)); f = lambda p: p + np.stack([0 * p[..., 0], 0 * p[..., 0], bow * np.sin(p[..., 0] * 1.3)], -1); at = (d, (j + 0.5) * h, (i - 2.5) * w); q.add(a.tex(1, 0, o).move(*at), 'wood_face'); q.add(e.tex(1, 0, (r.uniform(0, 0.3), r.uniform(0, 0.05))).move(*at), 'wood_end')
    for (i, j), p in G.items():
        p.mass = 972 / 90 * (2 if j < 7 else 1)
        for d in ((1, 0), (0, 1)):
            q = G.get((i + d[0], j + d[1]))
            if q: K.join(p, q, 1100, 1300, n=(0, d[1], d[0]), at=(0, (j * 2 + (2 if d[1] else 1)) * h, (i - 2.5 + d[0] / 2) * w), size=(2.0, 0.09 if d[0] else 0.18))
    for x in (-0.85, 0, 0.85):
        for j in range(8):
            y0, y1 = 2 * j * h, min(0.75, (2 * j + 2) * h)
            for s_, i in ((-1, 0), (1, nx - 1)): G[i, j].add(strap_run((x, y0, s_ * 0.5992), (x, y1, s_ * 0.5992), 0.019, (0, 0, s_), 0.0008), 'strap_steel', False)
        for i in range(nx): G[i, 7].add(strap_run((x, 0.7492, (i - 3) * w), (x, 0.7492, (i - 2) * w), 0.019, (0, 1, 0), 0.0008), 'strap_steel', False)
@kit('ply_pack', (2.4, 0.3, 1.2), carry=60000, label='Stack of plywood', made='Sixteen sheets of 18 mm birch plywood, banded')
def ply_pack(K):
    r = np.random.default_rng(6); n = 16; h = 0.3 / n; P = []
    for i in range(n):
        if i % 2 == 0: p = K.p(f's_{i // 2}', 'plywood', 73.4, 3); P.append(p)
        s = V(2.396, h - 0.0005, 1.196); m = box(s, 0.0006, 1, along=0); top = np.abs(m.n[m.t].mean(1)[:, 1]) > 0.7; d = r.uniform(-0.0018, 0.0018, 2); at = (d[0], (i + 0.5) * h, d[1]); a = Mesh(m.p, m.n, np.stack([m.p[:, 0], m.p[:, 2]], 1), m.t[top]); e = Mesh(m.p, m.n, np.stack([np.where(np.abs(m.n[:, 2]) > 0.5, m.p[:, 0], m.p[:, 2]), (m.p[:, 1] / s[1] + 0.5) * 0.018], 1), m.t[~top]); p.add(a.tex(1, 0, (r.uniform(0, 2.4), r.uniform(0, 1.2))).move(*at), 'ply_face'); p.add(e.tex(1, 0, (r.uniform(0, 2.4), 0)).move(*at), 'ply_side')
    for a, b in zip(P, P[1:]): K.join(a, b, 1300, 1300, n=(0, 1, 0), reach=0.004)
    for x in (-0.8, 0.8):
        for j, p in enumerate(P):
            for s_ in (-1, 1): p.add(strap_run((x, j * 2 * h, s_ * 0.5996), (x, (j * 2 + 2) * h, s_ * 0.5996), 0.016, (0, 0, s_), 0.0006), 'strap_black', False)
        P[-1].add(strap_run((x, 0.2996, -0.5996), (x, 0.2996, 0.5996), 0.016, (0, 1, 0), 0.0005), 'strap_black', False)
        if L.Q: [P[-1].add(plate([(0, 0), (0.05, 0), (0.05, -0.0015), (0.0015, -0.0015), (0.0015, -0.03), (0, -0.03)], 0.05, bevel=0.0003, axis='x').mat([[1, 0, 0], [0, 1, 0], [0, 0, 1]]).move(x, 0.3, s_ * 0.6) , 'plastic_black', False) for s_ in ()]

# ---------- two that turn up uninvited ----------
def blend(prims, res, k=0.03, pad_=0.04):
    """A smooth skin over a handful of ellipsoids that melt into one another. prims: (centre, radii, turn about z in degrees)."""
    from skimage.measure import marching_cubes
    lo = np.min([np.array(c) - max(r) for c, r, _ in prims], 0) - pad_; hi = np.max([np.array(c) + max(r) for c, r, _ in prims], 0) + pad_; st = (hi - lo).max() / res; ax = [np.arange(lo[i], hi[i] + st, st) for i in range(3)]; P = np.stack(np.meshgrid(*ax, indexing='ij'), -1)
    def dist(P):
        out = None
        for c, r, t in prims:
            q = P - np.array(c); a = rad(t); q = np.stack([q[..., 0] * math.cos(a) + q[..., 1] * math.sin(a), -q[..., 0] * math.sin(a) + q[..., 1] * math.cos(a), q[..., 2]], -1); r = np.array(r, float); k0 = np.linalg.norm(q / r, axis=-1); k1 = np.linalg.norm(q / (r * r), axis=-1); d = k0 * (k0 - 1) / np.maximum(k1, 1e-9); d = np.where(k0 < 1e-6, -r.min(), d)
            out = d if out is None else -k * np.log(np.exp(np.clip(-out / k, -60, 60)) + np.exp(np.clip(-d / k, -60, 60)))
        return out
    v, f, _, _ = marching_cubes(dist(P), 0.0, spacing=(st, st, st)); v = v + lo; e = st * 0.5; n = np.stack([dist(v + np.eye(3)[i] * e) - dist(v - np.eye(3)[i] * e) for i in range(3)], 1); n /= np.linalg.norm(n, axis=1, keepdims=True); return fix(Mesh(v, n, np.stack([v[:, 0] + v[:, 2] * 0.3, v[:, 1]], 1), f))
@kit('duck', (0.62, 0.56, 0.5), look=True)
def duck(K):
    """The bath duck: a fat body with a turned-up tail, folded wings, a round head; bill and eyes painted on."""
    b = K.p('duck', 'rubber', 29); res = 118 if L.Q else 30
    body = [((-0.02, 0.165, 0), (0.262, 0.160, 0.215), 0), ((-0.215, 0.225, 0), (0.115, 0.070, 0.100), -38), ((-0.275, 0.292, 0), (0.050, 0.030, 0.052), -52), ((0.135, 0.205, 0), (0.120, 0.120, 0.135), 0), ((0.145, 0.405, 0), (0.137, 0.137, 0.135), 0)]
    m = blend(body, res, 0.022); b.add(m, 'duck_yellow')
    for s_ in (-1, 1): b.add(blend([((-0.035, 0.205, s_ * 0.190), (0.150, 0.075, 0.042), 12), ((-0.145, 0.250, s_ * 0.180), (0.070, 0.030, 0.028), 28)], 80 if L.Q else 20, 0.014), 'duck_yellow', False)
    b.add(blend([((0.292, 0.384, 0), (0.062, 0.018, 0.062), 6), ((0.262, 0.390, 0), (0.05, 0.03, 0.05), 0)], 74 if L.Q else 18, 0.010), 'duck_orange', False); b.add(blend([((0.283, 0.360, 0), (0.050, 0.012, 0.050), -8)], 60 if L.Q else 16, 0.01), 'duck_orange', False)
    for s_ in (-1, 1): c = V(0.232, 0.452, s_ * 0.075); d = c - V(0.145, 0.405, 0); d /= np.linalg.norm(d); o = V(0.145, 0.405, 0) + d * 0.1335; e = ball(0.021, 30, (0.42, 1.18, 1)); b.add(e.mat(L.aim(d)).move(*o), 'eye_white', False); b.add(ball(0.0145, 28, (0.42, 1.15, 1)).mat(L.aim(d)).move(*(o + d * 0.0038 + V(0.004, -0.001, 0))), 'gloss_black', False); b.add(ball(0.0042, 14, (0.4, 1, 1)).mat(L.aim(d)).move(*(o + d * 0.0088 + V(0.002, 0.007, 0))), 'eye_white', False)
@kit('boulder', (1.0, 1.0, 1.0), look=True)
def boulder(K):
    """A block off a rock face: planes where it broke along its joints, their edges knocked off on the way down, a rough skin."""
    b = K.p('rock', 'granite', 1410); k = 74 if L.Q else 13; t = np.tan(np.linspace(-math.pi / 4, math.pi / 4, k + 1)); U, W = np.meshgrid(t, t); r = np.random.default_rng(21); C = r.normal(size=(15, 3)); C /= np.linalg.norm(C, axis=1, keepdims=True); cut = r.uniform(0.40, 0.475, 15); J = r.normal(size=(4, 3)); J /= np.linalg.norm(J, axis=1, keepdims=True); jh = r.uniform(-0.25, 0.25, 4); S = []
    def skin(d):
        R = np.full(d.shape[:-1], 0.5)
        for c, h in zip(C, cut): q = d @ c; R = np.minimum(R, np.where(q > 1e-3, h / np.maximum(q, 1e-3), 9))
        P = d * R[..., None]; s = 0
        s = 0.034 * noise(P, 3.0, 4, 3) + 0.020 * noise(P, 10, 9, 5) - 0.016 * np.abs(noise(P, 5.5, 2, 4)) + 0.007 * noise(P * (1, 5, 1), 9, 6, 3)
        for c, h in zip(J, jh): s = s - 0.022 * np.exp(-((P @ c - h + 0.012 * noise(P, 6, 15, 2)) / 0.007) ** 2) * np.clip(0.5 + noise(P, 4, 17, 2), 0, 1)          # joints that have opened, more or less straight through it
        return P * (1 + s)[..., None]
    for a in range(3):
        for sg in (1, -1):
            u, v = [(1, 2), (2, 0), (0, 1)][a]; d = np.zeros(U.shape + (3,)); d[..., u] = U; d[..., v] = W; d[..., a] = sg; d /= np.linalg.norm(d, axis=-1, keepdims=True); h = 2e-3; e1 = np.zeros(3); e1[u] = 1; e2 = np.zeros(3); e2[v] = 1; P = skin(d); nm = lambda x: x / np.linalg.norm(x, axis=-1, keepdims=True); du = skin(nm(d + h * e1)) - skin(nm(d - h * e1)); dv = skin(nm(d + h * e2)) - skin(nm(d - h * e2)); n = nm(np.cross(du, dv)) * sg; uv = np.stack([P[..., u], P[..., v]], -1); S.append(fix(grid(P, uv, flip=sg < 0, normals=n * (1 if sg > 0 else -1) if sg > 0 else -n)))
    m = merge(S); m = m.scale(*(1.0 / (m.hi() - m.lo()))); b.add(m.move(*(-(m.hi() + m.lo()) / 2 + (0, 0.5, 0))), 'rock')
