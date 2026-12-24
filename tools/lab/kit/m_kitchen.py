"""Kitchen and dining room."""
import math
import numpy as np
import lib as L
from lib import *
from parts import *
from kit import kit

@kit('dining_table', (1.8, 0.832, 0.9), carry=6000, label='Dining table', made='Solid oak, seats six')
def dining_table(K):
    W, D, H, T = 1.8, 0.9, 0.75, 0.034; top = K.p('top', 'oak', 38, 4)
    for i in range(6): top.add(box((W, T, D / 6 - 0.0006), 0.005 if i in (0, 5) else 0.0012, 3).tex(1, 0, (i * 1.13, i * 0.47)).move(0, H - T / 2, -D / 2 + D / 6 * (i + 0.5)), 'oak')
    if L.Q:
        for sx in (-1, 1): top.add(box((0.0012, T + 0.0004, D - 0.012), 0, 0).move(sx * (W / 2 - 0.075), H - T / 2, 0), 'ply_edge', False)
    legs = {}
    for sx in (-1, 1):
        for sz in (-1, 1): g = legs[sx, sz] = K.p(f'leg_{sx}{sz}', 'oak', 2.7, 2); g.add(taper_leg(H - T, 0.082, 0.058, 0.004, (sx * 0.03, sz * 0.02)).tex(1, 0, (sx * 0.7, sz * 0.31)).move(sx * (W / 2 - 0.10), 0, sz * (D / 2 - 0.095)), 'oak'); g.add(cyl(0.018, 0.004, n=20).move(sx * (W / 2 - 0.07), 0.001, sz * (D / 2 - 0.075)), 'felt', False); K.join(top, g, 2600, 2600)
    for sz in (-1, 1): r = K.p(f'rail_x{sz}', 'oak', 2.2); r.add(box((W - 0.26, 0.085, 0.022), 0.002).tex(1, 0, (0.4, sz)).move(0, H - T - 0.0425, sz * (D / 2 - 0.095)), 'oak'); [K.join(r, legs[sx, sz], 2400, 3200) for sx in (-1, 1)]; K.join(top, r, 700, 1100)
    for sx in (-1, 1): r = K.p(f'rail_z{sx}', 'oak', 1.1); r.add(box((0.022, 0.085, D - 0.25), 0.002).tex(1, 0, (sx, 0.2)).move(sx * (W / 2 - 0.10), H - T - 0.0425, 0), 'oak'); [K.join(r, legs[sx, sz], 2400, 3200) for sz in (-1, 1)]
    b = K.p('bowl', 'ceramic', 1.3); b.add(lathe([(0, 0.004), (0.055, 0.004), (0.06, 0), (0.066, 0.004), (0.10, 0.022), (0.138, 0.052), (0.156, 0.082), (0.152, 0.083), (0.132, 0.056), (0.095, 0.030), (0.055, 0.014), (0, 0.012)], 72, 50).move(0.12, H, 0.02), 'ceramic_blue', False); b.bulk = ringwall([(0.09, 0.0), (0.152, 0.080)], 0.03, 6, (0.12, H, 0.02), 0.016); K.rest(top, b)
    for i, (x, z, f, r_) in enumerate([(-.052, -.02, 'orange', .036), (.028, .048, 'orange', .037), (.045, -.042, 'lemon', .031), (-.02, .058, 'apple', .035), (-.01, -.062, 'apple', .035)]):
        o = K.p(f'fruit_{i}', 'soil', 0.17); y = H + 0.028 + r_ + 0.10 * (x * x + z * z) ** 0.5 * 0.9
        o.add(lathe([(r_ * math.cos(t) * (1 - .10 * math.exp(-((abs(t) - math.pi / 2) / .28) ** 2)), r_ * math.sin(t) * (1 - .16 * math.exp(-((abs(t) - math.pi / 2) / .22) ** 2))) for t in np.linspace(-math.pi / 2, math.pi / 2, seg(18, 7))], 30, 180).rot('z', 20 * i).move(0.12 + x, y - 0.012, 0.02 + z), f); o.add(cyl(0.0013, 0.012, n=6, bevel=0).rot('z', 20 * i + 8).move(0.12 + x - r_ * math.sin(rad(20 * i)) * .85, y - 0.012 + r_ * math.cos(rad(20 * i)) * .9, 0.02 + z), 'bark', False); K.rest(b, o, 4, 5, reach=0.02)

@kit('dining_chair', (0.43, 0.903, 0.475), carry=3800, label='Dining chair', made='Oak frame, woven seat pad')
def dining_chair(K):
    W, D, Hs = 0.43, 0.475, 0.45; posts, fr = {}, {}
    for sx in (-1, 1):
        x = sx * (W / 2 - 0.021); p = posts[sx] = K.p('post_' + 'lr'[sx > 0], 'oak', 0.95, 2); c = curve([(x, 0.0, -D / 2 + 0.021), (x, 0.22, -D / 2 + 0.050), (x, Hs, -D / 2 + 0.062), (x * 0.99, 0.68, -D / 2 + 0.047), (x * 0.985, 0.90, -D / 2 + 0.017)], 22)
        p.add(sweep([(-.017, -.016), (-.013, -.0195), (.013, -.0195), (.017, -.016), (.017, .016), (.013, .0195), (-.013, .0195), (-.017, .016)], c, up=(1, 0, 0)).tex(1, 90), 'oak')
        g = fr[sx] = K.p('leg_' + 'lr'[sx > 0], 'oak', 0.55); g.add(taper_leg(Hs - 0.022, 0.040, 0.028, 0.003, (sx * 0.004, 0.012)).move(x, 0, D / 2 - 0.036), 'oak')
    seat = K.p('seat', 'oak', 1.5); seat.add(box((W - 0.004, 0.020, D - 0.075), 0.008, 3).tex(1, 0, (0.3, 0.8)).move(0, Hs - 0.012, 0.030), 'oak')
    pd = K.p('pad', 'foam', 0.25); pd.add(cushion((W - 0.03, 0.045, D - 0.10), 0.35, piping=0.0025, crease=0.0025, seed=3, n=22).move(0, Hs + 0.017, 0.032), 'linen_blue'); K.join(seat, pd, 40, 60, n=(0, 1, 0))
    for n, y, h in (('low', 0.665, 0.045), ('mid', 0.752, 0.045), ('top', 0.853, 0.070)):
        s = K.p('back_' + n, 'oak', 0.35 if h < .05 else 0.5); k = seg(14, 4); zz = lambda y: np.interp(y, [Hs, .68, .90], [-D / 2 + .062, -D / 2 + .047, -D / 2 + .017]); xs = np.linspace(-(W / 2 - 0.036), W / 2 - 0.036, k + 1); path = [(q, y, zz(y) - 0.024 * (1 - (q / xs[-1]) ** 2)) for q in xs]
        s.add(sweep([(-.0055, -h / 2 + .003), (-.003, -h / 2), (.003, -h / 2), (.0055, -h / 2 + .003), (.0055, h / 2 - .003), (.003, h / 2), (-.003, h / 2), (-.0055, h / 2 - .003)], path, up=(0, 1, 0)), 'oak'); [K.join(s, posts[a], 1500, 1800) for a in posts]
    for sx in (-1, 1): r = K.p('side_' + 'lr'[sx > 0], 'oak', 0.4); r.add(box((0.018, 0.055, D - 0.115), 0.002).move(sx * (W / 2 - 0.021), Hs - 0.050, 0.005), 'oak'); K.join(r, posts[sx], 1900, 2300); K.join(r, fr[sx], 1900, 2300); K.join(seat, r, 700, 900); r2 = K.p('stretcher_' + 'lr'[sx > 0], 'oak', 0.22); r2.add(cyl(0.009, D - 0.10, n=18, along='z').move(sx * (W / 2 - 0.021), 0.19, 0.0), 'oak'); K.join(r2, posts[sx], 900, 900); K.join(r2, fr[sx], 900, 900)
    r = K.p('front', 'oak', 0.4); r.add(box((W - 0.07, 0.055, 0.018), 0.002).move(0, Hs - 0.050, D / 2 - 0.040), 'oak'); [K.join(r, fr[a], 1900, 2300) for a in fr]; K.join(seat, r, 700, 900); r = K.p('rear', 'oak', 0.4); r.add(box((W - 0.07, 0.050, 0.018), 0.002).move(0, Hs - 0.050, -D / 2 + 0.058), 'oak'); [K.join(r, posts[a], 1900, 2300) for a in posts]; K.join(seat, r, 700, 900)

@kit('base_unit', (0.62, 0.899, 0.63), carry=9000, label='Kitchen base unit', made='600 wide, painted door, oak worktop')
def base_unit(K):
    W, D = 0.60, 0.56; P = cabinet(K, W, 0.72, D, 0.14, 'white', (0.48,), -0.02); wt = K.p('worktop', 'oak', 11, 2)
    for i in range(9): wt.add(box((0.62, 0.036, 0.63 / 9 - 0.0004), 0.0035 if i in (0, 8) else 0.0004, 2).tex(1, 0, (i * 0.91, i * 0.35)).move(0, 0.899 - 0.018, -0.315 + 0.07 * (i + 0.5)), 'oak')
    K.join(P['side_l'], wt, 700, 900); K.join(P['side_r'], wt, 700, 900); K.join(P['top'], wt, 900, 1200)
    d = K.p('door', 'mdf', 5.0); d.add(shaker(W - 0.004, 0.716, 'sage').move(0, 0.14 + 0.36, D / 2 - 0.02 + 0.002), 'sage'); d.add(knob(0.016, 0.028).move(W / 2 - 0.045, 0.80, D / 2 - 0.02 + 0.022), 'brass', False)
    for y in (0.24, 0.76): K.join(P['side_l'], d, 520, 900, at=(-W / 2 + 0.02, y, D / 2 - 0.02), n=(0, 0, 1), size=(0.05, 0.03)); d.add(cyl(0.0175, 0.012, n=20, along='z').move(-W / 2 + 0.040, y, D / 2 - 0.022), 'brushed', False)
    q = K.p('plinth', 'mdf', 0.9); q.add(box((W, 0.135, 0.016), 0.001).move(0, 0.070, D / 2 - 0.075), 'sage'); K.join(P['bottom'], q, 200, 320, reach=0.02)
    for sx in (-1, 1):
        for sz in (-1, 1): f = K.p(f'foot_{sx}{sz}', 'pvc', 0.08); f.add(merge(cyl(0.019, 0.012, 0.016, n=20).move(0, 0.006, 0), cyl(0.0125, 0.125, n=16).move(0, 0.072, 0), cyl(0.026, 0.010, n=20).move(0, 0.136, 0)).move(sx * (W / 2 - 0.05), 0, -0.02 + sz * (D / 2 - 0.09)), 'plastic_black'); K.join(P['bottom'], f, 700, 900); K.join(P['side_' + 'lr'[sx > 0]], f, 160, 500, reach=0.03)

@kit('wall_cabinet', (0.6, 0.72, 0.371), carry=2500, floats=1, label='Kitchen wall cabinet', made='600 wide, two painted doors')
def wall_cabinet(K):
    W, H, D = 0.60, 0.72, 0.325; P = cabinet(K, W, H, D, 0, 'white', (0.36, 0.68), 0, top=True); r = np.random.default_rng(3)
    for s in (-1, 1):
        d = K.p('door_' + 'lr'[s > 0], 'mdf', 2.6); d.add(shaker(W / 2 - 0.003, H - 0.004, 'sage', rail=0.058).move(s * W / 4, H / 2, D / 2 + 0.002), 'sage'); d.add(knob(0.013, 0.022).move(s * 0.030, 0.10, D / 2 + 0.022), 'brass', False)
        for y in (0.10, H - 0.10): K.join(P['side_' + 'lr'[s > 0]], d, 480, 800, at=(s * (W / 2 - 0.02), y, D / 2), n=(0, 0, 1), size=(0.05, 0.03)); d.add(cyl(0.0175, 0.012, n=20, along='z').move(s * (W / 2 - 0.040), y, D / 2 - 0.004), 'brushed', False)
    for i, (sh, y) in enumerate((('bottom', 0.018), ('shelf_0', 0.36 * H + 0.009), ('shelf_1', 0.68 * H + 0.009))):               # cups, plates and glasses that fall out when the doors go
        for j, x in enumerate((-0.17, 0.0, 0.17)):
            if (i, j) == (2, 1): continue
            c = K.p(f'ware_{i}{j}', 'ceramic' if i < 2 else 'float', 1.4 if i == 0 else 0.5)
            if i == 0:
                for k in range(5): c.add(lathe([(0, 0.002), (0.042, 0.002), (0.045, 0), (0.048, 0.002), (0.070, 0.014), (0.069, 0.016), (0.045, 0.006), (0, 0.005)], 40, 50).move(x, y + k * 0.0075, -0.02), 'ceramic', None if k in (0, 4) else False)
            elif i == 1: c.add(merge(lathe([(0, 0), (0.028, 0), (0.032, 0.004), (0.038, 0.05), (0.039, 0.085), (0.0365, 0.085), (0.035, 0.05), (0.028, 0.008), (0, 0.007)], 36, 50), tube(smooth([(0.036, 0.068, 0), (0.062, 0.066, 0), (0.060, 0.026, 0), (0.034, 0.024, 0)], 0.016, 6), 0.0045, 10)).rot('y', 40 * j).move(x, y, -0.02), 'ceramic_blue' if j == 1 else 'ceramic')
            else: c.add(lathe([(0, 0), (0.030, 0), (0.033, 0.003), (0.037, 0.115), (0.0355, 0.115), (0.031, 0.008), (0, 0.007)], 32, 50).move(x, y, -0.02), 'glass')
            K.rest(P[sh], c, 2, 3)

@kit('island', (1.8, 1.251, 0.9), carry=12000, label='Kitchen island', made='Painted cabinets, stone top, sink')
def island(K):
    W, D, H = 1.62, 0.66, 0.74; y0 = 0.14; zc = -0.10; A = cabinet(K, W / 2, H, D, y0, 'white', (0.5,), zc, pre='l_', x0=-W / 4); B = cabinet(K, W / 2, H, D, y0, 'white', (), zc, pre='r_', x0=W / 4); K.join(A['side_r'], B['side_l'], 900, 1400); fz = zc + D / 2
    bk = K.p('panel', 'mdf', 11, 2); n = seg(24, 8)
    for i in range(n): bk.add(box((W / n - 0.004, H + 0.0, 0.012), 0.002, 1, along=1).move(-W / 2 + W / n * (i + 0.5), y0 + H / 2, zc - D / 2 - 0.008), 'sage', False)
    bk.add(box((W, H, 0.012), 0.001, 1).move(0, y0 + H / 2, zc - D / 2 - 0.003), 'sage'); [K.join(bk, q, 500, 800) for q in (A['side_l'], A['side_r'], B['side_r'])]
    for s, C_ in ((-1, A), (1, B)): e = K.p('end_' + 'lr'[s > 0], 'mdf', 6); e.add(shaker(D + 0.03, H + 0.12, 'sage', rail=0.09).rot('y', 90 * s).move(s * W / 2, y0 + H / 2 - 0.06, zc), 'sage'); K.join(C_['side_' + 'lr'[s > 0]], e, 600, 900)
    for j, (x, Cb) in enumerate(((-W * 3 / 8, A), (-W / 8, A))):
        d = K.p(f'door_{j}', 'mdf', 3.4); d.add(shaker(W / 4 - 0.004, H - 0.004, 'sage', rail=0.065).move(x, y0 + H / 2, fz + 0.002), 'sage'); d.add(knob(0.015, 0.026).move(x + (0.16 if j == 0 else -0.16), y0 + H - 0.10, fz + 0.022), 'brass', False); s = 'l' if j == 0 else 'r'
        for y in (y0 + 0.1, y0 + H - 0.1): K.join(Cb['side_' + s], d, 520, 900, at=(x + (-0.19 if j == 0 else 0.19), y, fz), n=(0, 0, 1), size=(0.05, 0.03))
    ys = [(0.0, 0.29), (0.294, 0.24), (0.538, 0.198)]
    for j, (a, h) in enumerate(ys):
        d = K.p(f'drawer_{j}', 'plywood', 6.5 - j); w = W / 2 - 0.004; y = y0 + a + h / 2 + 0.002; d.add(shaker(w, h - 0.002, 'sage', rail=0.055).move(W / 4, y, fz + 0.002), 'sage'); d.add(cup_handle(0.10, 0.036, 0.026).move(W / 4, y + h / 2 - 0.05, fz + 0.0135), 'brass', False)
        for m in (box((0.014, h - 0.06, 0.50), 0.001, 1).move(W / 4 - w / 2 + 0.035, y - 0.01, fz - 0.255), box((0.014, h - 0.06, 0.50), 0.001, 1).move(W / 4 + w / 2 - 0.035, y - 0.01, fz - 0.255), box((w - 0.08, h - 0.06, 0.014), 0.001, 1).move(W / 4, y - 0.01, fz - 0.50), box((w - 0.08, 0.010, 0.49), 0, 0).move(W / 4, y - h / 2 + 0.026, fz - 0.255)): d.add(m, 'birch')
        K.join(B['side_l'], d, 230, 620, reach=0.03); K.join(B['side_r'], d, 230, 620, reach=0.03)
    p = K.p('plinth', 'mdf', 3); [p.add(m, 'sage') for m in (box((W - 0.04, 0.138, 0.016), 0.001).move(0, 0.069, fz - 0.055), box((W - 0.04, 0.138, 0.016), 0.001).move(0, 0.069, zc - D / 2 + 0.05))]; K.join(A['bottom'], p, 500, 900, reach=0.03); K.join(B['bottom'], p, 500, 900, reach=0.03)
    for i, x in enumerate((-W / 2 + 0.06, -0.06, 0.06, W / 2 - 0.06)):
        f = K.p(f'feet_{i}', 'pvc', 0.2); [f.add(merge(cyl(0.02, 0.012, 0.016, n=20).move(0, 0.006, 0), cyl(0.0125, 0.125, n=16).move(0, 0.072, 0), cyl(0.026, 0.010, n=20).move(0, 0.136, 0)).move(x, 0, zc + z), 'plastic_black') for z in (-0.26, 0.24)]; K.join((A if i < 2 else B)['bottom'], f, 1400, 1600); K.join((A if i < 2 else B)['side_' + 'lr'[i % 2]], f, 320, 900, reach=0.045)
    T = 0.03; yt = 0.91; hole = poly_round([(-0.66, -0.29), (-0.14, -0.29), (-0.14, 0.11), (-0.66, 0.11)], 0.03, 5); t = K.p('top', 'granite', 118, 1); t.add(plate(poly_round([(-0.9, -0.45), (0.9, -0.45), (0.9, 0.45), (-0.9, 0.45)], 0.012, 4), T, [hole], 0.0025).move(0, yt - T / 2, 0), 'marble', box((1.8, T, 0.9), 0, 0).move(0, yt - T / 2, 0)); [K.join(q, t, 900, 1500) for q in (A['side_l'], A['side_r'], B['side_r'], A['top'], B['top'])]
    s = K.p('sink', 'stainless', 6.5); x0, z0 = -0.40, -0.09; o = poly_round([(-0.275, -0.215), (0.275, -0.215), (0.275, 0.215), (-0.275, 0.215)], 0.045, 6); rows = []
    for q, y in ((1.0, 0), (0.985, -0.012), (0.97, -0.16), (0.93, -0.183), (0.80, -0.19), (0.16, -0.196)): rows.append([(a * q, y, b * q) for a, b in np.vstack([o, o[:1]])])
    s.add(fix(grid(rows, flip=False)).move(x0, yt - T + 0.001, z0), 'brushed', box((0.55, 0.19, 0.43), 0, 0).move(x0, yt - T - 0.095, z0)); m = grid(rows, flip=True); s.add(m.move(x0, yt - T + 0.001, z0), 'brushed', False); s.add(merge(cyl(0.045, 0.004, n=28), cyl(0.030, 0.006, n=24)).move(x0, yt - T - 0.193, z0), 'chrome', False); K.join(t, s, 400, 700)
    f = K.p('tap', 'brass', 2.4); c = smooth([(0, 0, 0), (0, 0.33, 0), (0, 0.33, 0.19), (0, 0.20, 0.19)], 0.095, 12); f.add(merge(tube(c, 0.0125, 22), cyl(0.027, 0.007, n=36, bevel=0.002).move(0, 0.0035, 0), cyl(0.0175, 0.075, n=28).move(0, 0.04, 0), cyl(0.0155, 0.05, n=24).move(0, 0.215, 0.19), tube([(0.016, 0.055, 0), (0.052, 0.058, 0)], 0.0085, 16), tube([(0.046, 0.058, 0), (0.054, 0.125, 0.0)], 0.0042, 12, round_end=True)).move(x0, yt, z0 - 0.245), 'chrome'); K.join(t, f, 1500, 1500)
    b = K.p('board', 'oak', 1.6); b.add(box((0.40, 0.022, 0.26), 0.007, 3).tex(1, 0, (3, 1)).rot('y', 12).move(0.38, yt + 0.011, 0.05), 'walnut'); K.rest(t, b); l = K.p('loaf', 'foam', 0.6); l.add(lathe([(0, -.13), (.03, -.125), (.052, -.09), (.058, 0), (.052, .09), (.03, .125), (0, .13)], 30, 60).rot('z', 90).bend(lambda p: p * (1, 0.86, 1) + 0.004 * noise(p, 22, 4)[..., None] * (0, 1, 1)).rot('y', 12).move(0.36, yt + 0.022 + 0.047, 0.04), 'orange'); l.parts[-1] = (l.parts[-1][0], 'crust', None); K.rest(b, l)

@kit('fridge', (0.6, 1.791, 0.664), carry=9000, label='Fridge-freezer', made='Brushed steel, 68 kg')
def fridge(K):
    W, D, H = 0.6, 0.55, 1.76; y0 = 0.03; b = K.p('body', 'steel', 44); mid = 0.62; zf = D / 2 - 0.05
    shell_box(b, W, H, D, 0.045, 'grey_metal', y0, -0.05, 'plastic_white'); b.add(box((W - 0.08, 0.05, D - 0.05), 0, 0).move(0, y0 + mid, -0.03), 'plastic_white', False); b.bulk.append(box((W - 0.09, 0.05, D - 0.05), 0, 0).move(0, y0 + mid, -0.03)); b.add(box((W - 0.04, 0.03, 0.02), 0.002).move(0, 0.022, zf - 0.02), 'plastic_black', False)
    for x in (-0.24, 0.24):
        for z in (-0.28, 0.17): b.add(cyl(0.018, 0.03, n=18).move(x, 0.015, z), 'rubber', False)
    if L.Q: b.add(box((W * 0.8, 1.2, 0.001), 0, 0).move(0, 0.8, -D / 2 - 0.0505), 'black_metal', False); [b.add(tube(smooth([(-0.22, 0.5 + i * 0.06, -D / 2 - 0.058), (0.22, 0.5 + i * 0.06, -D / 2 - 0.058)], 0.01), 0.002, 6), 'black_metal', False) for i in range(16)]
    for i, y in enumerate((0.92, 1.17, 1.42)): s = K.p(f'shelf_{i}', 'glass', 1.6); s.add(box((W - 0.10, 0.005, 0.38), 0.001, 1).move(0, y, -0.06), 'glass'); s.add(box((W - 0.10, 0.014, 0.008), 0.002).move(0, y, 0.132), 'plastic_white', False); K.join(b, s, 120, 300, reach=0.02)
    food = [('milk', 'milk', -0.17, 0, 0.09, 0.24, 0.09), ('jar', 'ceramic_blue', 0.02, 0, 0.08, 0.12, 0), ('box', 'cloth_rust', 0.16, 0, 0.12, 0.10, 0.16), ('tub', 'milk', -0.12, 1, 0.13, 0.08, 0), ('beer', 'bottle', 0.08, 1, 0.062, 0.21, 0), ('beer2', 'bottle', 0.17, 1, 0.062, 0.21, 0), ('melon', 'leaf_dark', -0.10, 2, 0.17, 0.17, -1), ('cake', 'cloth_cream', 0.12, 2, 0.2, 0.09, 0.2)]
    for n, f, x, sh, w, h, d in food:
        y = (0.92, 1.17, 1.42)[sh] + 0.0025; p = K.p(n, 'soil' if d < 0 else 'glass' if f == 'bottle' else 'pvc', 0.8); m = box((w, h, d), 0.006, 3).move(x, y + h / 2, -0.05) if d > 0 else ball(w / 2, 30).move(x, y + h / 2, -0.05) if d < 0 else lathe([(0, 0), (w / 2 * .92, 0), (w / 2, 0.006), (w / 2, h * .55), (w * .2, h * .78), (w * .2, h), (0, h)] if f == 'bottle' else [(0, 0), (w / 2 * .92, 0), (w / 2, 0.006), (w / 2, h * .86), (w * .44, h * .9), (w * .44, h), (0, h)], 28, 40).move(x, y, -0.05); p.add(m, f if f != 'leaf_dark' else 'dgreen'); K.rest(f'shelf_{sh}', p)
    for n, ya, yb in (('top', y0 + mid + 0.004, y0 + H), ('low', y0 + 0.035, y0 + mid - 0.004)):
        d = K.p('door_' + n, 'steel', 11 if n == 'top' else 8); h = yb - ya; y = (ya + yb) / 2; z = zf + 0.004; d.add(box((W, h, 0.055), 0.012, 4, along=1).move(0, y, z + 0.0315), 'brushed'); d.add(box((W - 0.03, h - 0.03, 0.006), 0.002).move(0, y, z + 0.002), 'rubber', False); hl = min(0.62, h * 0.66); hy = ya + hl / 2 + 0.05 if n == 'top' else yb - hl / 2 - 0.05
        d.add(cyl(0.0095, hl, n=22, bevel=0.002).move(-W / 2 + 0.045, hy, z + 0.103), 'chrome'); [d.add(cyl(0.007, 0.045, n=16, along='z').move(-W / 2 + 0.045, hy + s * (hl / 2 - 0.05), z + 0.080), 'chrome', False) for s in (-1, 1)]
        if n == 'top': d.add(box((0.075, 0.030, 0.002), 0.0005, 1).move(0.19, yb - 0.09, z + 0.0592), 'screen_dark', False); d.add(box((0.030, 0.008, 0.001), 0, 0).move(0.19, yb - 0.09, z + 0.0606), 'dial', False)
        for y1 in (ya + 0.03, yb - 0.03): K.join(b, d, 1500, 2600, at=(W / 2 - 0.03, y1, zf), n=(0, 0, 1), size=(0.05, 0.03))

@kit('cooker', (0.6, 1.05, 0.65), carry=9000, label='Cooker', made='Electric oven and ceramic hob, a pan on it')
def cooker(K):
    W, D, H = 0.6, 0.58, 0.88; b = K.p('body', 'steel', 38); y0 = 0.03; zf = 0.26; shell_box(b, W, H - 0.02, D, 0.03, 'brushed', y0, -0.03, 'black_metal', r=0.004); b.add(box((W, 0.13, 0.03), 0.004).move(0, H - 0.075, zf - 0.005), 'brushed', False); b.add(box((W - 0.04, 0.03, 0.02), 0.002).move(0, 0.022, zf - 0.03), 'plastic_black', False)
    for x in (-0.24, 0.24):
        for z in (-0.28, 0.2): b.add(cyl(0.018, 0.03, n=18).move(x, 0.015, z), 'rubber', False)
    for i in range(3): b.add(merge(*[cyl(0.0022, 0.44, n=8, along='x', bevel=0).move(0, 0.38 + i * 0.12, -0.24 + k * 0.05) for k in range(9)], *[cyl(0.003, 0.42, n=8, along='z', bevel=0).move(s * 0.22, 0.38 + i * 0.12, -0.03) for s in (-1, 1)]), 'chrome', False)
    b.add(lathe([(0, 0), (0.05, 0), (0.105, 0.004), (0.105, 0.006), (0, 0.006)], 32).rot('x', 90).move(0, 0.52, -0.285), 'steel_dark', False)
    h = K.p('hob', 'glass', 7.5); h.add(box((W, 0.012, 0.59), 0.004, 3).move(0, H + 0.004, -0.025), 'glass_dark'); h.parts[-1] = (h.parts[-1][0], 'screen_dark', None); K.join(b, h, 900, 1500)
    for x, z, r in ((-0.15, 0.10, 0.075), (0.15, 0.10, 0.10), (-0.15, -0.16, 0.10), (0.15, -0.16, 0.075)): h.add(merge(*[lathe([(q, 0), (q + 0.0016, 0), (q + 0.0016, 0.0003), (q, 0.0003)], 56) for q in (r, r - 0.012)]).move(x, H + 0.0101, z), 'grey_metal', False)
    for i, x in enumerate((-0.22, -0.13, 0.13, 0.22)): k = K.p(f'knob_{i}', 'pvc', 0.06); k.add(merge(lathe([(0, -0.003), (0.021, -0.003), (0.021, 0.004), (0.0175, 0.006), (0.0165, 0.024), (0.015, 0.026), (0, 0.026)], 32, 40), box((0.003, 0.002, 0.026), 0.0006, 1).move(0, 0.0262, 0)).rot('x', 90).move(x, H - 0.07, zf + 0.010), 'black_metal'); K.join(b, k, 90, 120)
    b.add(box((0.15, 0.045, 0.002), 0.0005, 1).move(0, H - 0.07, zf + 0.011), 'screen_dark', False); b.add(merge(*[box((0.012, 0.004, 0.001), 0, 0).move(-0.036 + i * 0.024, H - 0.07 + s * 0.008, zf + 0.0125) for i in range(4) for s in (-1, 1)]), 'dial', False)
    d = K.p('door', 'steel', 7.5); dw, dh = W - 0.008, 0.46; cy = 0.515; d.add(plate(poly_round([(-dw / 2, -dh / 2), (dw / 2, -dh / 2), (dw / 2, dh / 2), (-dw / 2, dh / 2)], 0.006), 0.034, [poly_round([(-0.21, -0.15), (0.21, -0.15), (0.21, 0.12), (-0.21, 0.12)], 0.018)], 0.003, axis='z').move(0, cy, zf + 0.020), 'brushed', box((dw, dh, 0.034), 0, 0).move(0, cy, zf + 0.02)); d.add(merge(bar_handle(0.50, 0.0095, 0.042)).move(0, cy + dh / 2 - 0.045, zf + 0.037), 'chrome', False); K.join(b, d, 1100, 2000, at=(0, cy - dh / 2 + 0.01, zf), n=(0, 0, 1), size=(0.5, 0.03)); K.join(b, d, 160, 900, at=(0, cy + dh / 2 - 0.02, zf), n=(0, 0, 1), size=(0.3, 0.03))
    g = K.p('window', 'glass', 1.7); g.add(plate(poly_round([(-0.225, -0.165), (0.225, -0.165), (0.225, 0.135), (-0.225, 0.135)], 0.02), 0.005, bevel=0.0008, axis='z').move(0, cy, zf + 0.0305), 'glass_dark'); K.join(d, g, 700, 700)
    w = K.p('drawer', 'steel', 4); w.add(box((dw, 0.20, 0.034), 0.003).move(0, 0.175, zf + 0.020), 'brushed'); w.add(box((0.20, 0.010, 0.012), 0.004).move(0, 0.25, zf + 0.042), 'chrome', False); K.join(b, w, 260, 700, reach=0.02)
    p = K.p('pan', 'stainless', 1.9); x, z = 0.15, 0.10; y = H + 0.0105; p.add(lathe([(0, 0), (0.092, 0), (0.098, 0.004), (0.100, 0.010), (0.100, 0.112), (0.103, 0.115), (0.103, 0.118), (0.0975, 0.117), (0.0970, 0.012), (0, 0.010)], 64, 40).move(x, y, z), 'brushed'); [p.add(tube(smooth([(x + s * 0.098, y + 0.092, z - 0.030), (x + s * 0.135, y + 0.096, z - 0.026), (x + s * 0.135, y + 0.096, z + 0.026), (x + s * 0.098, y + 0.092, z + 0.030)], 0.016, 6), 0.0048, 12), 'chrome', False) for s in (-1, 1)]; K.rest(h, p)
    l = K.p('lid', 'glass', 0.6); l.add(lathe([(0.099, 0.0), (0.104, 0.001), (0.104, 0.004), (0.085, 0.017), (0.045, 0.027), (0, 0.030), (0, 0.026), (0.045, 0.023), (0.084, 0.013)], 64, 40).move(x, y + 0.118, z), 'glass'); l.add(lathe([(0, 0.028), (0.009, 0.028), (0.007, 0.036), (0.017, 0.041), (0.016, 0.049), (0, 0.052)], 28, 40).move(x, y + 0.118, z), 'plastic_black'); K.rest(p, l, 2, 3)

@kit('washer', (0.6, 0.91, 0.617), carry=9000, label='Washing machine', made='Front loader, 68 kg')
def washer(K):
    W, D, H = 0.6, 0.55, 0.862; y0 = 0.014; b = K.p('body', 'steel', 36); zf = 0.24; cy = 0.44
    for m in (box((0.02, H, D), 0.008, 3).move(-W / 2 + 0.01, y0 + H / 2, -0.03), box((0.02, H, D), 0.008, 3).move(W / 2 - 0.01, y0 + H / 2, -0.03), box((W - 0.01, H - 0.01, 0.012), 0.002).move(0, y0 + H / 2, -0.03 - D / 2 + 0.006), box((W - 0.02, 0.03, D - 0.02), 0.002).move(0, y0 + 0.02, -0.03)): b.add(m, 'enamel', False)
    a = np.linspace(0, 2 * math.pi, seg(72, 28) + 1)[:-1]; circ = lambda r: [(r * math.cos(t), r * math.sin(t)) for t in a]; b.add(plate(poly_round([(-W / 2, -H / 2), (W / 2, -H / 2), (W / 2, H / 2 - 0.13), (-W / 2, H / 2 - 0.13)], 0.012), 0.020, [[(x, y + cy - y0 - H / 2) for x, y in circ(0.185)]], 0.006, axis='z').move(0, y0 + H / 2, zf - 0.010), 'enamel', False); b.bulk = [box((W, H, D), 0, 0).move(0, y0 + H / 2, -0.03)]
    b.add(box((W, 0.130, 0.024), 0.006, 3).move(0, y0 + H - 0.065, zf - 0.008), 'enamel', False); b.add(box((W - 0.003, 0.032, D + 0.03), 0.008, 3).move(0, y0 + H + 0.016, -0.02), 'enamel')
    for x in (-0.24, 0.24):
        for z in (-0.26, 0.18): b.add(cyl(0.022, 0.014, n=20).move(x, 0.007, z), 'rubber', False)
    b.bulk = panels(W, H + 0.032, D, 0.022, y0, -0.03) + [box((W, 0.20, 0.022), 0, 0).move(0, y0 + 0.10, zf - 0.008), box((W, 0.20, 0.022), 0, 0).move(0, y0 + H - 0.10, zf - 0.008)]
    dr = K.p('drum', 'stainless', 17); dr.bulk = [cyl(0.245, 0.05, n=16, along='z').move(0, cy, -0.155)]; dr.add(lathe([(0.24, -0.20), (0.245, -0.19), (0.245, 0.12), (0.20, 0.155), (0.185, 0.158), (0.184, 0.152), (0.198, 0.148), (0.241, 0.115), (0.241, -0.186), (0, -0.19), (0, -0.20)], 64, 40).rot('x', 90).move(0, cy, 0.02), 'brushed', False); K.join(b, dr, 2600, 2600, reach=0.05)
    if L.Q: dr.add(L.scatter(cyl(0.0028, 0.0012, n=8, bevel=0).rot('x', 90), [((0.236 * math.cos(t) , cy + 0.236 * math.sin(t), -0.12 + 0.03 * k), L.rotation((0, 0, 1), math.degrees(t) + 90) @ L.rotation((1, 0, 0), 90)) for k in range(8) for t in np.linspace(0, 2 * math.pi, 41)[:-1] + 0.04 * (k % 2)]), 'black_board', False)
    for i in range(3): t = 2 * math.pi * i / 3 + 0.4; dr.add(box((0.05, 0.05, 0.26), 0.02, 4).rot('z', math.degrees(t)).move(0.215 * math.cos(t), cy + 0.215 * math.sin(t), 0.0), 'brushed', False)
    b.add(lathe([(0.183, 0), (0.196, 0), (0.196, 0.012), (0.188, 0.030), (0.172, 0.036), (0.166, 0.030), (0.178, 0.016)], 72, 60).rot('x', 90).move(0, cy, zf - 0.034), 'rubber', False)
    d = K.p('door', 'pvc', 2.4); d.add(lathe([(0.150, 0.030), (0.158, 0.006), (0.176, 0), (0.198, 0), (0.205, 0.006), (0.203, 0.022), (0.190, 0.034), (0.168, 0.038), (0.152, 0.036)], 80, 55).rot('x', 90).move(0, cy, zf + 0.001), 'chrome'); d.add(box((0.030, 0.085, 0.012), 0.005, 3).move(0.178, cy, zf + 0.040), 'black_metal', False); K.join(b, d, 700, 1000, at=(-0.20, cy, zf), n=(0, 0, 1), size=(0.10, 0.03)); K.join(b, d, 260, 500, at=(0.20, cy, zf), n=(0, 0, 1), size=(0.04, 0.03))
    g = K.p('glass', 'glass', 1.9); g.add(lathe([(0, -0.075), (0.09, -0.066), (0.135, -0.030), (0.152, 0.020), (0.156, 0.034), (0.10, 0.052), (0, 0.062)], 72, 60).rot('x', 90).move(0, cy, zf), 'glass_dark'); g.parts[-1] = (g.parts[-1][0], 'lens', None); K.join(d, g, 500, 500)
    b.add(box((0.17, 0.085, 0.004), 0.003).move(-0.195, y0 + H - 0.066, zf + 0.0055), 'plastic_white', False); b.add(box((0.10, 0.012, 0.006), 0.003).move(-0.195, y0 + H - 0.042, zf + 0.008), 'grey_metal', False); k = K.p('dial', 'pvc', 0.05); k.add(lathe([(0, 0), (0.030, 0), (0.030, 0.003), (0.026, 0.005), (0.0245, 0.022), (0.022, 0.025), (0, 0.025)], 44, 40).rot('x', 90).move(0.015, y0 + H - 0.066, zf + 0.004), 'chrome'); K.join(b, k, 90, 120)
    b.add(box((0.17, 0.040, 0.002), 0.0005, 1).move(0.18, y0 + H - 0.060, zf + 0.0045), 'screen_dark', False); b.add(merge(*[box((0.011, 0.004, 0.001), 0, 0).move(0.15 + i * 0.020, y0 + H - 0.060 + s * 0.008, zf + 0.0058) for i in range(4) for s in (-1, 1)]), 'dial', False)
    c = K.p('washing', 'cloth', 2.2); c.add(cushion((0.30, 0.20, 0.24), 0.8, crease=0.028, seed=11, n=30).move(0, cy - 0.135, -0.01), 'cotton_blue'); c.add(cushion((0.20, 0.14, 0.20), 0.8, crease=0.028, seed=15, n=26).rot('z', 18).move(0.07, cy - 0.06, 0.03), 'towel'); K.rest(dr, c, 2, 3, reach=0.05)
