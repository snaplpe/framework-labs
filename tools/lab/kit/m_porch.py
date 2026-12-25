"""The porch: a boarded floor on joists, a railing between posts, a step up to it, a mat at the door; and the piece that closes the point of a gable."""
import math
import numpy as np
import lib as L
from lib import *
from parts import *
from kit import kit

DECK = ('deck_a', 'deck_b', 'deck_c'); W, D, T = 2.4, 1.92, 0.026
def dot(x, y, z, r=0.0042): return lathe([(r, 0), (r * 0.8, 0.0007), (r * 0.36, 0.0008), (r * 0.30, 0.0001), (0, 0.0001)], 10, 60).move(x, y, z) if L.Q else None
def board(l, w, t, r, seed, along='x'):
    """A planed board: eased arrises, never quite flat, its grain its own."""
    m = box((l, t, w), 0.0042, 2, div=(5, 1, 2)); c, s = r.normal(0, 0.0011), r.normal(0, 0.0016)
    if L.Q: m = m.bend(lambda p: p + np.stack([0 * p[:, 0], (p[:, 1] > 0) * (-np.abs(c) * (2 * p[:, 2] / w) ** 2 * 0.55 + 0.35 * s * p[:, 2] / w * p[:, 0] / l), 0 * p[:, 0]], 1))
    m = m.tex(1, 0, (r.uniform(0, 3), r.uniform(0, 0.7))); return m if along == 'x' else m.rot('y', 90)

@kit('porch_deck', (W, 0.2, D), carry=60000, label='Porch floor', made='Cedar boards screwed to treated joists, on concrete pads')
def porch_deck(K):
    r = np.random.default_rng(31); n = 13; g = 0.005; w = (D + g) / n - g; y = 0.2 - T / 2; jy = 0.2 - T - 0.07; xs = np.linspace(-W / 2 + w + g + 0.028, W / 2 - w - g - 0.028, 5)
    f = K.p('frame', 'timber', 42); [f.add(box((0.045, 0.14, D - 0.13), 0.003, 1).tex(1, 0, (i * .4, i * .2)).move(x, jy, 0), 'timber_wet') for i, x in enumerate(xs)]; [f.add(box((W - 0.05, 0.14, 0.045), 0.003, 1).tex(1, 0, (.7 + s, .3)).move(0, jy, s * (D / 2 - 0.045)), 'timber_wet') for s in (-1, 1)]; [f.add(box((0.045, 0.14, D - 0.13), 0.003, 1).tex(1, 0, (s, .6)).move(s * (W / 2 - 0.0475), jy, 0), 'timber_wet') for s in (-1, 1)]
    pads = K.p('pads', 'precast', 20); [pads.add(box((0.22, 0.034, 0.22), 0.006, 2).move(x, 0.017, z), 'concrete') for x in (-0.95, 0, 0.95) for z in (-0.74, 0.74)]; K.join(pads, f, 5000, 9000, n=(0, 1, 0), reach=0.012)
    # the edge you see: two rails with a shadow gap, all the way round
    s = K.p('skirt', 'timber', 7.5); e = 0.019
    for i, (yy, h) in enumerate(((0.056, 0.066), (0.130, 0.066))):
        for sg in (-1, 1): s.add(board(W - 0.012, h, e, r, i).rot('x', 90).move(0, yy, sg * (D / 2 - e / 2 - 0.012)), DECK[(i + sg) % 3]); s.add(board(D - 0.064, h, e, r, i).rot('x', 90).rot('y', 90).move(sg * (W / 2 - e / 2 - 0.003), yy, 0), DECK[(i + sg + 1) % 3])
    if L.Q: [s.add(dot(0, 0, 0).rot('x', 90).move(x, yy, D / 2 - 0.0118), 'galv', False) for yy in (0.040, 0.072, 0.114, 0.146) for x in (*xs, -W / 2 + 0.045, W / 2 - 0.045)]
    K.join(f, s, 5000, 7000, reach=0.03)
    # the boards, between one that runs the other way at each end
    l = W - 2 * (w + g)
    for q in range(0, n, 2):
        k = [i for i in (q, q + 1) if i < n]; b = K.p(f'boards_{q // 2}', 'timber', 2.05 * len(k) * 1.85, 2)
        for i in k:
            z = -D / 2 + w / 2 + i * (w + g); b.add(board(l - r.uniform(0, 0.002), w, T, r, i).move(r.normal(0, 0.0005), y + r.normal(0, 0.0006), z), DECK[int(r.integers(3))])
            if L.Q: [b.add(dot(x + r.normal(0, 0.0012), 0.2 - 0.0012, z + a * w * 0.30 + r.normal(0, 0.001)), 'galv', False) for x in xs for a in (-1, 1)]
        K.join(f, b, 16000 * len(k) / 2, 22000 * len(k) / 2, n=(0, 1, 0), reach=0.02)
    for sg in (-1, 1):
        b = K.p('border_' + 'lr'[sg > 0], 'timber', 3.6, 2); b.add(board(D - 0.001, w, T, r, 40 + sg, 'z').move(sg * (W / 2 - w / 2), y, 0), DECK[1 + (sg > 0)])
        if L.Q: [b.add(dot(sg * (W / 2 - w / 2) + a * w * 0.30, 0.2 - 0.0010, z), 'galv', False) for z in np.linspace(-D / 2 + 0.06, D / 2 - 0.06, 5) for a in (-1, 1)]
        K.join(f, b, 12000, 16000, n=(0, 1, 0), reach=0.02)

RL, RH = 1.8, 0.92
@kit('porch_rail', (RL, RH, 0.092), carry=2600, label='Porch railing', made='Cedar rails, black steel balusters')
def porch_rail(K):
    r = np.random.default_rng(5); top = K.p('handrail', 'timber', 3.6, 2); pr = [(0.046, -0.016), (0.046, 0.004), (0.041, 0.012), (0.026, 0.0175), (0.0, 0.019), (-0.026, 0.0175), (-0.041, 0.012), (-0.046, 0.004), (-0.046, -0.016), (-0.040, -0.019), (0.040, -0.019)]
    def bar(pr, l, y, turn): m = plate(poly_round(pr, 0.003, 3) if L.Q else pr, l, bevel=0.0008, axis='z').rot('y', 90); m = L.boxmap(m, 0); return m.tex(1, 0, (turn, turn * .37)).move(0, y, 0)
    top.add(bar(pr, RL - 0.004, RH - 0.019, 0.4), 'deck_b', box((RL - 0.004, 0.038, 0.092), 0, 0).move(0, RH - 0.019, 0)); sub = K.p('subrail', 'timber', 1.9, 2); sub.add(box((RL - 0.004, 0.024, 0.058), 0.003, 2).tex(1, 0, (1.3, .2)).move(0, RH - 0.050, 0), 'deck_a'); K.join(sub, top, 2600, 3600, n=(0, 1, 0), reach=0.012)
    bot = K.p('bottom', 'timber', 2.7, 2); bot.add(box((RL - 0.004, 0.038, 0.062), 0.004, 3).tex(1, 0, (2.1, .5)).move(0, 0.105, 0), 'deck_a')
    n = 17; h = RH - 0.062 - 0.124
    for i in range(n):
        x = (i - (n - 1) / 2) * 0.1035; b = K.p(f'bar_{i}', 'steel', 0.62); b.add(box((0.0165, h, 0.0165), 0.0012, 1).move(x, 0.124 + h / 2, 0), 'black_metal'); b.add(merge(box((0.030, 0.009, 0.030), 0.0012, 1).move(x, 0.1285, 0), box((0.030, 0.009, 0.030), 0.0012, 1).move(x, 0.124 + h - 0.0045, 0)), 'black_metal', False)
        K.join(bot, b, 1800, 2600, reach=0.012); K.join(b, sub, 1800, 2600, reach=0.012)
    foot = K.p('foot', 'timber', 0.25); foot.add(box((0.060, 0.085, 0.050), 0.004, 2).move(0, 0.0425, 0), 'deck_a'); K.join(foot, bot, 1500, 2500, n=(0, 1, 0), reach=0.012)
    for sg in (-1, 1):                                                                   # the plates it is screwed to the posts with
        for nm, y0, p in (('t', RH - 0.050, sub), ('b', 0.105, bot)):
            q = K.p(f'plate_{nm}{"lr"[sg > 0]}', 'steel', 0.24); q.add(box((0.0035, 0.084, 0.040), 0.001, 1).move(sg * (RL / 2 - 0.00175), y0 - 0.004, 0), 'black_metal'); q.add(box((0.048, 0.0035, 0.040), 0.001, 1).move(sg * (RL / 2 - 0.024), y0 - (0.0137 if nm == 't' else 0.0208), 0), 'black_metal'); q.add(merge(*[cyl(0.0042, 0.002, n=12, bevel=0.0005).rot('z', 90).move(sg * (RL / 2 - 0.0045), y0 - 0.004 + a, 0) for a in (-0.034, 0.030)]) if L.Q else None, 'galv', False); K.join(p, q, 2200, 3200, reach=0.02)

@kit('porch_post', (0.114, 1.10, 0.114), carry=9000, label='Porch post with lantern', made='Cedar, black steel cap, warm light')
def porch_post(K):
    p = K.p('post', 'timber', 3.9); p.add(box((0.09, 0.985, 0.09), 0.004, 3, div=(1, 6, 1)).tex(1, 0, (.9, .1)).move(0, 0.4925, 0), 'deck_c')
    b = K.p('shoe', 'steel', 0.9); b.add(plate([(-0.057, -0.057), (0.057, -0.057), (0.057, 0.057), (-0.057, 0.057)], 0.005, bevel=0.001).move(0, 0.0025, 0), 'black_metal'); w = 0.0925
    b.add(merge(*[box((w + 0.006, 0.058, 0.003), 0.0008, 1).move(0, 0.031, sg * (w / 2 + 0.0015)) for sg in (-1, 1)], *[box((0.003, 0.058, w), 0.0008, 1).move(sg * (w / 2 + 0.0015), 0.031, 0) for sg in (-1, 1)]), 'black_metal', False); b.add(merge(*[cyl(0.0055, 0.004, n=6, bevel=0.0008).move(x, 0.007, z) for x in (-0.0505, 0.0505) for z in (-0.0505, 0.0505)]) if L.Q else None, 'galv', False); K.join(b, p, 5200, 5200, n=(0, 1, 0), reach=0.02)
    # a lantern on top: a glowing block in a little cage, under a hipped cap
    c = K.p('lantern', 'alu6063', 0.55); y = 0.985; c.add(box((0.098, 0.008, 0.098), 0.002, 2).move(0, y + 0.004, 0), 'black_metal'); c.add(box((0.060, 0.050, 0.060), 0.005, 3).move(0, y + 0.034, 0), 'lamp', False); c.add(merge(*[box((0.009, 0.056, 0.009), 0.0015, 1).move(x, y + 0.036, z) for x in (-0.043, 0.043) for z in (-0.043, 0.043)]), 'black_metal', False); c.add(merge(*[box((0.078, 0.0035, 0.004), 0.001, 1).move(0, y + 0.036, z) for z in (-0.043, 0.043)], *[box((0.004, 0.0035, 0.078), 0.001, 1).move(x, y + 0.036, 0) for x in (-0.043, 0.043)]), 'black_metal', False)
    sq = lambda a, h: [(-a, h, -a), (a, h, -a), (a, h, a), (-a, h, a)]; c.add(merge(box((0.112, 0.007, 0.112), 0.002, 2).move(0, y + 0.0675, 0), hull(sq(0.052, y + 0.070) + sq(0.010, y + 0.108)), cyl(0.0085, 0.008, n=20, bevel=0.002).move(0, y + 0.111, 0)), 'black_metal', box((0.10, 0.115, 0.10), 0, 0).move(0, y + 0.0575, 0)); K.join(p, c, 900, 1300, n=(0, 1, 0), reach=0.012)

@kit('porch_step', (1.8, 0.1, 0.36), carry=30000, label='Porch step', made='Cedar boards on treated bearers')
def porch_step(K):
    r = np.random.default_rng(77); f = K.p('frame', 'timber', 6.5); [f.add(box((0.045, 0.070, 0.31), 0.003, 1).tex(1, 0, (i * .3, .1)).move(x, 0.037, -0.012), 'timber_wet') for i, x in enumerate(np.linspace(-0.855, 0.855, 4))]; w = (0.36 + 0.005) / 2 - 0.005
    for i in range(2):
        z = -0.18 + w / 2 + i * (w + 0.005); b = K.p(f'tread_{i}', 'timber', 3.6, 2); b.add(board(1.8, w, T, r, i).move(0, 0.1 - T / 2, z), DECK[i]); K.join(f, b, 5200, 8000, n=(0, 1, 0), reach=0.02)
        if L.Q: [b.add(dot(x, 0.1 - 0.0012, z + a * w * 0.32), 'galv', False) for x in np.linspace(-0.855, 0.855, 4) for a in (-1, 1)]
    s = K.p('riser', 'timber', 1.6); s.add(board(1.784, 0.060, 0.018, r, 9).rot('x', 90).move(0, 0.036, 0.152), 'deck_c'); [s.add(board(0.31, 0.060, 0.018, r, 9).rot('x', 90).rot('y', 90).move(sg * 0.883, 0.036, -0.014), 'deck_a') for sg in (-1, 1)]; K.join(f, s, 2600, 3600, reach=0.02)

@kit('doormat', (0.80, 0.022, 0.48), carry=20000, label='Doormat', made='Coir on rubber')
def doormat(K):
    r = np.random.default_rng(8); m = K.p('mat', 'rubber', 3.2); m.add(plate(poly_round([(-0.40, -0.24), (0.40, -0.24), (0.40, 0.24), (-0.40, 0.24)], 0.012, 5), 0.006, bevel=0.0015).move(0, 0.003, 0), 'rubber', box((0.80, 0.020, 0.48), 0, 0).move(0, 0.010, 0)); m.add(box((0.764, 0.012, 0.444), 0.005, 2).move(0, 0.011, 0), 'coir_dark' if L.Q else 'coir', False)
    if not L.Q: return
    # the pile: tufts of stiff fibre, black where the border and the word are
    import cv2; im = np.zeros((444, 764), np.uint8); (tw, th), _ = cv2.getTextSize('HOME', cv2.FONT_HERSHEY_TRIPLEX, 5.0, 26); cv2.putText(im, 'HOME', ((764 - tw) // 2, (444 + th) // 2), cv2.FONT_HERSHEY_TRIPLEX, 5.0, 255, 26, cv2.LINE_AA); cv2.rectangle(im, (26, 26), (764 - 27, 444 - 27), 255, 9)
    P = [[], []]; nx, nz = 108, 63
    for j in range(nz):
        for i in range(nx):
            x, z = (i + .5 + r.normal(0, .22)) / nx * 0.758 - 0.379, (j + .5 + r.normal(0, .22)) / nz * 0.438 - 0.219; dark = im[int(np.clip((z + 0.222) * 1000, 0, 443)), int(np.clip((x + 0.382) * 1000, 0, 763))] > 120; a = r.uniform(0, 6.283); lean = r.uniform(0.0004, 0.0026); R = 0.0044; h = 0.0215 - r.uniform(0, 0.0022); c = np.array([[x + R * math.cos(a + t), 0.0145, z + R * math.sin(a + t)] for t in (0, 2.09, 4.19)]); tip = np.array([x + lean * math.cos(a * 3), h, z + lean * math.sin(a * 3)])
            for k in range(3): P[int(dark)].append((c[k], tip, c[(k + 1) % 3]))
    for tr, fin in zip(P, ('coir', 'coir_dark')):
        t = np.array(tr); n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]); n /= np.linalg.norm(n, axis=1, keepdims=True); flip = n[:, 1] < 0; t[flip] = t[flip][:, ::-1]; n[flip] *= -1; nn = np.repeat(n[:, None], 3, 1); nn = nn * 0.55 + np.array([0, 0.75, 0]); nn /= np.linalg.norm(nn, axis=2, keepdims=True); m.add(Mesh(t.reshape(-1, 3), nn.reshape(-1, 3), t[..., [0, 2]].reshape(-1, 2), np.arange(len(t) * 3).reshape(-1, 3)), fin, False)

@kit('gable_apex', (0.62, 0.46, 0.05), carry=4000, label='Gable apex', made='Planed boards, painted')
def gable_apex(K):
    """Covers the joint where two bargeboards meet, at 32 degrees."""
    t = math.tan(math.radians(32)); w = 0.31; h = 0.46; p = [(-w, h - w * t - 0.10), (-w + 0.05, h - w * t - 0.17), (-0.05, 0.0), (0.05, 0.0), (w - 0.05, h - w * t - 0.17), (w, h - w * t - 0.10), (w, h - w * t), (0, h), (-w, h - w * t)]; b = K.p('board', 'timber', 1.7); b.add(L.boxmap(plate(p, 0.024, bevel=0.0025, axis='z'), 1).move(0, 0, -0.013), 'char_wood')
    q = [(-0.17, h - 0.17 * t - 0.055), (0.0, h - 0.055), (0.17, h - 0.17 * t - 0.055), (0.03, 0.10), (-0.03, 0.10)]; b.add(L.boxmap(plate(q, 0.018, bevel=0.004, axis='z'), 1).move(0, 0, 0.008), 'char_wood', False); b.add(lathe([(0.0, 0.0), (0.016, 0.001), (0.018, 0.004), (0.012, 0.008), (0, 0.009)], 28).rot('x', 90).move(0, 0.235, 0.0165) if L.Q else None, 'galv', False)

@kit('swan_neck', (0.079, 0.60, 0.583), carry=1500, floats=1, label='Swan neck', made='PVC bends from a gutter to its downpipe', rigid=[[[-.0395, .0395]], [[-.30, -.22], [.22, .30]], [[-.2915, -.205], [.205, .2915]]])
def swan_neck(K):
    """From the outlet under the gutter, in and down to the pipe on the wall. The wall is behind it (-z)."""
    g = K.p('pipe', 'pvc', 0.95); r = 0.034; y1, z1 = 0.60, 0.252; z0 = -0.252; P = [(0, y1, z1), (0, 0.535, z1), (0, 0.06 + 0.0, z0), (0, 0.0, z0)]; path = smooth(P, 0.085, 10); g.add(tube(path, r, 30), 'plastic_black')
    ring = lambda y, z, h, R: lathe([(r, 0), (R, 0.0015), (R + 0.0008, 0.004), (R + 0.0008, h - 0.004), (R, h - 0.0015), (r, h)], 36, 40).move(0, y, z); g.add(merge(ring(0.545, z1, 0.050, 0.0385), ring(0.0, z0, 0.045, 0.0385)), 'plastic_black', False)
    d = np.array([0, 0.06 - 0.535, z0 - z1]); d /= np.linalg.norm(d); a = math.degrees(math.atan2(-d[2], -d[1])); band = lathe([(r, 0), (0.0375, 0.0012), (0.0380, 0.004), (0.0380, 0.032), (0.0375, 0.0348), (r, 0.036)], 36, 40).move(0, -0.018, 0).rot('x', a); g.add(merge(*[band.move(0, 0.535 + d[1] * t, z1 + d[2] * t) for t in (0.10, 0.60)]), 'plastic_black', False)
    g.bulk = [box((0.066, 0.07, 0.066), 0, 0).move(0, 0.565, z1), box((0.066, 0.07, 0.066), 0, 0).move(0, 0.035, z0), hull([(x, y + b, z + c) for x in (-0.033, 0.033) for y, z in ((0.535, z1), (0.06, z0)) for b, c in ((0.024, -0.024), (-0.024, 0.024))])]
