"""Living room."""
import math
import numpy as np
import lib as L
from lib import *
from parts import *
from kit import kit

def seat_furniture(K, w, d, n, cloth, soft, throws):
    """A sofa or an armchair: timber frame, upholstered arms and back, loose cushions, turned oak feet."""
    arm = 0.17 if n > 1 else 0.155; hb = 0.12; base = K.p('frame', 'timber', 21 * w / 2.1); inner = w - 2 * arm; base.add(pad((inner + 0.02, 0.17, d - 0.10), 0.025, 0.004, 0.0015, 3).move(0, hb + 0.085, 0.03), cloth); base.add(box((w - 0.06, 0.03, d - 0.08), 0.004).move(0, hb - 0.01, 0), 'timber_dark')
    if L.Q:
        for i in range(int(w / 0.16)): base.add(box((0.05, 0.012, d - 0.14), 0.002, 1).move(-w / 2 + 0.12 + i * 0.16, hb - 0.03, 0), 'timber_raw', False)
    for sx in (-1, 1):
        a = K.p('arm_' + 'lr'[sx > 0], 'timber', 5.5); a.add(pad((arm - 0.012, 0.42, d - 0.035), 0.048, 0.008, 0.002, 5 + sx, 0.0042).move(sx * (w / 2 - arm / 2), hb + 0.21, 0.0), cloth); K.join(base, a, 5200, 5200)
    back = K.p('back', 'timber', 7.5 * w / 2.1); back.add(pad((inner + 0.03, 0.50, 0.16), 0.05, 0.008, 0.002, 9, 0.0042).rot('x', -7).move(0, hb + 0.305, -d / 2 + 0.118), cloth); K.join(base, back, 6500, 6500)
    for sx in (-1, 1): K.join(back, f'arm_{"lr"[sx > 0]}', 2600, 2600)
    cw = inner / n
    for i in range(n):
        x = -inner / 2 + cw * (i + 0.5); s = K.p(f'seat_{i}', 'foam', 3.4); s.add(pad((cw - 0.006, 0.145, d - 0.23), 0.042, 0.016, 0.0035, 20 + i, 0.0045).move(x, hb + 0.17 + 0.075, 0.10), soft); K.join(base, s, 60, 90, n=(0, 1, 0))
        b = K.p(f'cushion_{i}', 'foam', 1.7); b.add(cushion((cw - 0.03, 0.16, 0.345), 0.42, piping=0.0045, crease=0.006, seed=30 + i, n=30).rot('x', 90 - 14).move(x, hb + 0.17 + 0.145 + 0.160, -d / 2 + 0.272), soft); K.join(s, b, 25, 40, n=(0, 1, 0)); K.join(back, b, 25, 40)
    for j, (x, fin, sz, tz, ty) in enumerate(throws): t = K.p(f'throw_{j}', 'foam', 0.45); t.add(cushion((sz, 0.12, sz), 0.7, piping=0.003 if j % 2 else 0, crease=0.007, seed=40 + j).rot('x', 62).rot('z', tz).rot('y', ty).move(x, hb + 0.17 + 0.145 + sz * 0.445, -d / 2 + 0.44), fin); K.join(f'seat_{0 if x < 0 or n == 1 else n - 1}', t, 6, 9, n=(0, 1, 0), reach=0.03)
    for sx in (-1, 1):
        for sz in (-1, 1): g = K.p(f'leg_{sx}{sz}', 'oak', 0.22); g.add(lathe([(0.013, 0), (0.0155, 0.004), (0.022, hb * 0.85), (0.022, hb - 0.012), (0, hb - 0.012)], 28, 50).move(sx * (w / 2 - 0.09), 0, sz * (d / 2 - 0.085)), 'oak_dark'); g.add(cyl(0.028, 0.004, n=24).move(sx * (w / 2 - 0.09), hb - 0.018, sz * (d / 2 - 0.085)), 'char', False); K.join(base, g, 1500, 900)

@kit('sofa', (2.1, 0.78, 0.9), label='Sofa', made='Timber frame, foam and wool')
def sofa(K): seat_furniture(K, 2.1, 0.90, 2, 'wool_grey', 'wool_grey', [(-0.62, 'linen_mustard', 0.34, 6, 14), (0.66, 'linen_sand', 0.35, -5, -16), (0.38, 'velvet_navy', 0.31, 4, -8)])
@kit('armchair', (0.9, 0.78, 0.85), label='Armchair', made='Timber frame, foam and velvet')
def armchair(K): seat_furniture(K, 0.9, 0.85, 1, 'velvet_navy', 'velvet_navy', [(0.02, 'linen_sand', 0.33, 5, 6)])

@kit('coffee_table', (1.1, 0.47, 0.6), label='Coffee table', made='Walnut on a steel frame')
def coffee_table(K):
    top = K.p('top', 'oak', 13.5, 3); W, D, T = 1.1, 0.6, 0.032
    for i in range(5): top.add(box((W, T, D / 5 - 0.0008), 0.0016 if 0 < i < 4 else 0.004, 2).tex(1, 0, (i * 1.37, i * 0.6)).move(0, 0.47 - T / 2, -D / 2 + D / 5 * (i + 0.5)), 'walnut')
    sh = K.p('shelf', 'oak', 4.6); sh.add(box((0.95, 0.018, 0.44), 0.003).tex(1, 0, (5.1, 2.2)).move(0, 0.135, 0), 'walnut')
    for sx in (-1, 1):
        f = K.p('frame_' + 'lr'[sx > 0], 'steel', 3.1); x = sx * 0.46; P = smooth([(x, 0.434, -0.25), (x + sx * 0.035, 0.012, -0.25), (x + sx * 0.035, 0.012, 0.25), (x, 0.434, 0.25)], 0.03, 6); f.add(sweep([(-.010, -.010), (.010, -.010), (.010, .010), (-.010, .010)], P, up=(1, 0.1, 0)), 'char'); f.add(box((0.05, 0.005, 0.54), 0.001).move(x, 0.4355, 0), 'char'); f.add(box((0.02, 0.02, 0.50), 0.002).move(x + sx * 0.024, 0.116, 0), 'char')
        for z in (-0.22, -0.1, 0.1, 0.22): f.add((lambda s: s and s.rot('x', 180).move(x, 0.433, z))(screw(0.005)), 'steel_dark', False)
        for z in (-0.2, 0.2): f.add(cyl(0.012, 0.006, n=18).move(x + sx * 0.035, 0.002, z), 'rubber', False)
        K.join(top, f, 4800, 5600); K.join(f, sh, 900, 1400)
    m = K.p('books', 'paper', 1.6)
    y = 0.144
    for i, (w, d, h, fin, a) in enumerate([(0.30, 0.23, 0.028, 'cloth_navy', 4), (0.27, 0.21, 0.022, 'cloth_rust', -7), (0.24, 0.17, 0.018, 'cloth_cream', 11)]): m.add(box((w, h - 0.006, d), 0.001, 1).rot('y', a).move(-0.2, y + h / 2, 0), 'paper', False if i else None); m.add(merge(box((w + .006, 0.0025, d + .006), 0.0008, 1).move(0, h / 2 - 0.0012, 0), box((w + .006, 0.0025, d + .006), 0.0008, 1).move(0, -h / 2 + 0.0012, 0), box((0.0025, h, d + .006), 0.0008, 1).move(-w / 2 - 0.002, 0, 0)).rot('y', a).move(-0.2, y + h / 2, 0), fin, False); y += h + 0.0004
    K.rest(sh, m)

@kit('tv', (1.6, 1.25, 0.41), label='Television and cabinet', made='Walnut veneer, 65 inch screen')
def tv(K):
    W, D = 1.6, 0.41; H0, H1 = 0.14, 0.50; c = K.p('cabinet', 'chipboard', 31)
    for y, t in ((H1 - 0.011, 0.022), (H0 + 0.011, 0.022)): c.add(box((W, t, D), 0.002, 2).tex(1, 0, (y, y * 3)).move(0, y, 0), 'walnut')
    for x in (-W / 2 + 0.011, W / 2 - 0.011, -0.265, 0.265): c.add(box((0.022 if abs(x) > 0.5 else 0.018, H1 - H0 - 0.044, D - 0.004), 0.001, 1, along=1).tex(1, 0, (x, 0)).move(x, (H0 + H1) / 2, -0.001), 'walnut')
    c.add(box((W - 0.03, H1 - H0 - 0.03, 0.006), 0, 0).move(0, (H0 + H1) / 2, -D / 2 + 0.01), 'black_board')
    for sx in (-1, 1):
        dr = K.p('door_' + 'lr'[sx > 0], 'mdf', 3.4); w, h = 0.505, H1 - H0 - 0.052; cx = sx * 0.531
        n = seg(26, 9); dr.add(merge([box((w / n * 0.62, h, 0.014), 0.0025, 2, along=1).tex(1, 0, (i * 0.31, i * 0.77)).move(cx - w / 2 + (i + 0.5) * w / n, (H0 + H1) / 2, D / 2 - 0.013) for i in range(n)]), 'walnut', False); dr.add(box((w, h, 0.008), 0.0008, 1).move(cx, (H0 + H1) / 2, D / 2 - 0.022), 'walnut'); K.join(c, dr, 420, 700)
    eq = K.p('player', 'alu6063', 4.2); eq.add(box((0.43, 0.075, 0.30), 0.004).move(0, H0 + 0.022 + 0.0465, 0.02), 'black_metal'); eq.add(box((0.10, 0.012, 0.001), 0).move(0, H0 + 0.07, 0.1705), 'screen_dark', False); eq.add(cyl(0.017, 0.012, n=36, along='z', bevel=0.0015).move(0.16, H0 + 0.068, 0.176), 'brushed', False)
    for x in (-0.17, 0.17): eq.add(cyl(0.014, 0.010, n=18).move(x, H0 + 0.027, 0.13), 'rubber', False)
    K.rest(c, eq)
    for sx in (-1, 1):
        for sz in (-1, 1): g = K.p(f'leg_{sx}{sz}', 'oak', 0.35); g.add(taper_leg(H0 + 0.006, 0.036, 0.022, splay=(sx * 0.03, sz * 0.012), round_=True).move(sx * (W / 2 - 0.16), 0, sz * (D / 2 - 0.075)), 'walnut'); K.join(c, g, 1300, 900)
    s = K.p('stand', 'steel', 3.4); y0 = H1; s.add(plate(poly_round([(-0.27, -0.13), (0.27, -0.13), (0.27, 0.13), (-0.27, 0.13)], 0.03, 5), 0.010, bevel=0.002).move(0, y0 + 0.005, 0.0), 'black_metal'); s.add(box((0.14, 0.09, 0.028), 0.004).move(0, y0 + 0.05, -0.03), 'black_metal', box((0.14, 0.05, 0.028), 0, 0).move(0, y0 + 0.030, -0.03)); K.rest(c, s, 60, 90)
    t = K.p('screen', 'float', 17.5); Y, w, h = 0.865, 1.45, 0.83 - 0.06; Z = -0.015
    t.add(box((w, h, 0.010), 0.003).move(0, Y, Z + 0.008), 'black_metal'); t.add(box((w * 0.62, h * 0.52, 0.040), 0.012, 3).move(0, Y - h * 0.17, Z - 0.016), 'plastic_black'); t.add(plate([(-w / 2 + 0.004, -h / 2 + 0.010), (w / 2 - 0.004, -h / 2 + 0.010), (w / 2 - 0.004, h / 2 - 0.004), (-w / 2 + 0.004, h / 2 - 0.004)], 0.001, bevel=0, axis='z').move(0, Y, Z + 0.0135), 'screen'); t.add(sweep([(-.0015, -.0035), (.0035, -.0035), (.0035, .0035), (-.0015, .0035)], [(-w / 2, Y - h / 2, Z + .0115), (w / 2, Y - h / 2, Z + .0115), (w / 2, Y + h / 2, Z + .0115), (-w / 2, Y + h / 2, Z + .0115)], True, up=(0, 0, 1)), 'black_metal', False)
    if L.Q: t.add(louvres(0.5, 0.05, 9, 0.004, 0.0015, 0).move(0, Y - 0.02, Z - 0.036), 'plastic_black', False)
    K.join(s, t, 700, 1100, reach=0.02)

@kit('bookshelf', (0.9, 1.9, 0.3), label='Bookshelf', made='Birch plywood, with books')
def bookshelf(K):
    W, H, D, T = 0.9, 1.9, 0.3, 0.018; r = np.random.default_rng(5); side = {}
    for sx in (-1, 1): s = side[sx] = K.p('side_' + 'lr'[sx > 0], 'plywood', 6.1, 2); s.add(box((T, H, D), 0.0012, 2, along=1).tex(1, 0, (sx, 0.4)).move(sx * (W / 2 - T / 2), H / 2, 0), 'birch'); s.add(merge(*[box((0.0022, H, 0.0006), 0, 0).move(sx * (W / 2 - T / 2) + (i - 2.5) * 0.003, H / 2, D / 2) for i in range(0, 6, 2)]) if L.Q else None, 'ply_edge', False)
    bk = K.p('back', 'plywood', 5.2, 2); bk.add(box((W - 0.01, H - 0.02, 0.006), 0.0005, 1, along=1).move(0, H / 2, -D / 2 + 0.004), 'birch'); [K.join(bk, side[s], 900, 1500) for s in side]
    ys = [0.045, 0.40, 0.755, 1.11, 1.465, 1.80]; pal = ['cloth_navy', 'cloth_rust', 'cloth_cream', 'cloth_green', 'cloth_black', 'cloth_sky', 'cloth_wine', 'cloth_sand']
    for k, y in enumerate(ys):
        sh = K.p(f'shelf_{k}', 'plywood', 2.9); sh.add(box((W - 2 * T, T, D - 0.012), 0.0010, 2, along=0).tex(1, 0, (k * 0.9, k * 0.3)).move(0, y, 0.002), 'birch')
        for s in side: K.join(sh, side[s], 1500, 2600, n=(s, 0, 0), at=(s * (W / 2 - T), y, 0.002), size=(0.26, 0.10))       # (on pins: they let the shelf bend without a fight)
        if k == 5: continue
        x = -W / 2 + T + 0.004; end = W / 2 - T - 0.01; y1 = y + T / 2; n = 0; stop = [0.30, 0.10, 0.36, -0.02, 0.22][k]; g = None; x0 = x; m = 0; j = 0
        def shut(last=False):                                                       # four or five books that will stay together, and what they weigh
            if g is None: return
            g.mass = m + (0.8 if last else 0); g.bulk = [box((x + (0.05 if last else 0) - x0 - 0.0006, 0.23, 0.19), 0, 0).move((x + (0.05 if last else 0) + x0) / 2, y1 + 0.115, 0.01)]; K.rest(sh, g)
        while True:
            w = r.uniform(0.014, 0.046); h = r.uniform(0.185, 0.29); d = min(r.uniform(0.13, 0.225), 0.23)
            if x + w > stop: break
            if n % 5 == 0: shut(); g = K.p(f'books_{k}_{j}', 'paper', 0); j += 1; x0 = x; m = 0
            book(w, h, d, pal[r.integers(8)], g, (x + w / 2, y1, D / 2 - 0.03 - d / 2 - r.uniform(0, 0.02)), seed=k * 40 + n); x += w + 0.0006; n += 1; m += w * h * d * 620
        w, h, d = 0.03, 0.22, 0.17; book(w, h, d, pal[r.integers(8)], g, (x + 0.055, y1, D / 2 - 0.03 - d / 2), lean=14, seed=99 + k); shut(True)
        ob = K.p(f'thing_{k}', 'ceramic', [0.9, 0.7, 1.1, 0.5, 0.6][k]); cx = (x + 0.10 + end) / 2; z = 0.01
        if k == 0: ob.add(box((0.15, 0.16, 0.2), 0.006).move(cx - 0.012, y1 + 0.08, z), 'linen_sand'); ob.add(tube(smooth([(cx - .03, y1 + .105, z + .103), (cx - .03, y1 + .125, z + .108), (cx + .03, y1 + .125, z + .108), (cx + .03, y1 + .105, z + .103)], .01), .003, 8), 'leather_tan', False)
        elif k == 1: ob.add(lathe([(0.03, 0), (0.05, 0.02), (0.062, 0.07), (0.052, 0.12), (0.026, 0.15), (0.022, 0.19), (0.028, 0.205), (0.024, 0.205), (0.018, 0.19), (0.0, 0.18)], 40).move(cx, y1, z), 'ceramic_blue')
        elif k == 2: ob.add(lathe([(0.045, 0), (0.05, 0.003), (0.06, 0.085), (0.055, 0.085), (0.05, 0.07), (0, 0.07)], 36).move(cx - 0.02, y1, z), 'terracotta'); plant(ob, 'leaf2', (cx - 0.03, y1 + 0.068, z - 0.01), 0.12, 0.05, 170, 0.032, 3, 0.7, 9, wide=0.42, r0=0.002, bush=True)
        elif k == 3: ob.add(merge(box((0.16, 0.21, 0.012), 0.002).rot('x', -9).move(cx, y1 + 0.105, z)), 'black_metal'); ob.add(plate([(-0.066, -0.09), (0.066, -0.09), (0.066, 0.09), (-0.066, 0.09)], 0.001, bevel=0, axis='z').rot('x', -9).move(cx, y1 + 0.1055, z + 0.0068), 'picture', False)
        else: ob.add(merge(ball(0.045, 36).move(cx, y1 + 0.075, z), cyl(0.03, 0.014, 0.02, 0.003, 28).move(cx, y1 + 0.007, z), cyl(0.008, 0.03, n=16).move(cx, y1 + 0.022, z)), 'brass')
        K.rest(sh, ob, reach=0.02)
    b = K.p('plinth', 'plywood', 0.6); b.add(box((W - 2 * T, 0.036, 0.016), 0.001, 1).move(0, 0.018, D / 2 - 0.03), 'birch'); K.join(b, 'shelf_0', 1200, 1800); [K.join(b, side[s], 900, 1500) for s in side]

@kit('floor_lamp', (0.4, 1.57, 0.4), label='Floor lamp', made='Brass and linen')
def floor_lamp(K):
    b = K.p('base', 'castiron', 4.6); b.add(lathe([(0, 0), (0.138, 0), (0.14, 0.002), (0.14, 0.014), (0.136, 0.020), (0.05, 0.026), (0.02, 0.032), (0.014, 0.045), (0, 0.045)], 72).move(0, 0, 0), 'brass'); b.add(cyl(0.132, 0.003, n=48).move(0, -0.0015 + 0.001, 0), 'felt', False)
    s = K.p('stem', 'brass', 1.3, 2); s.add(cyl(0.0085, 1.17, n=24).move(0, 0.045 + 0.585, 0), 'brass'); s.add(lathe([(0.0085, 0), (0.013, 0.004), (0.013, 0.016), (0.0085, 0.02)], 24).move(0, 0.62, 0), 'brass', False); s.add(tube(curve([(0.010, 0.05, -0.012), (0.02, 0.018, -0.10), (0.05, 0.006, -0.17), (0.02, 0.006, -0.195)], 20), 0.003, 8), 'cable', False); K.join(b, s, 1500, 1100)
    h = K.p('fitting', 'brass', 0.25); h.add(cyl(0.019, 0.055, n=28).move(0, 1.235, 0), 'brass'); h.add(merge(ball(0.032, 28, (1, 1.1, 1)).move(0, 1.312, 0), cyl(0.017, 0.03, 0.022, n=24).move(0, 1.273, 0)), 'glow'); K.join(s, h, 300, 260)
    d = K.p('shade', 'cloth', 0.42); n = seg(96, 32); r0, r1, y0, y1 = 0.2, 0.155, 1.23, 1.555; k = seg(10, 3)
    prof = [(r0 + (r1 - r0) * i / k, y0 + (y1 - y0) * i / k) for i in range(k + 1)]; d.add(lathe(prof, 96, 60), 'shade'); d.add(lathe([(r - 0.0014, y) for r, y in prof[::-1]], 96, 60), 'shade_in', False)
    for r, y in ((r0, y0 + 0.004), (r1, y1 - 0.004)): d.add(lathe([(r - 0.002, y - 0.005), (r + 0.0012, y - 0.004), (r + 0.0012, y + 0.004), (r - 0.002, y + 0.005)], 96), 'linen_sand', False)
    for i in range(3): a = 2 * math.pi * i / 3; d.add(tube([(0.0, 1.352, 0), (0.05 * math.cos(a), 1.37, 0.05 * math.sin(a)), (0.17 * math.cos(a), 1.47, 0.17 * math.sin(a))], 0.0018, 8), 'brass', False)
    d.add(cyl(0.012, 0.01, n=20).move(0, 1.352, 0), 'brass', False); d.add(box((0.012, 0.05, 0.012), 0).move(0, 1.33, 0), 'brass', False); K.join(h, d, 60, 45, at=(0, 1.35, 0), n=(0, 1, 0), size=(0.03, 0.03))

@kit('fireplace', (0.8, 1.11, 0.6), label='Wood-burning stove', made='Cast iron and steel, 110 kg')
def fireplace(K):
    W, D = 0.8, 0.6; y0 = 0.16; b = K.p('body', 'castiron', 78); w, h, d = 0.74, 0.50, 0.50
    # a firebox one can look into: five walls and a front with an opening
    b.bulk = [box((w, h, d), 0, 0).move(0, y0 + h / 2, 0)]; t_ = 0.022
    for q in (box((w, h, t_), 0.008, 3).move(0, y0 + h / 2, -d / 2 + t_ / 2), box((t_, h, d - 0.01), 0.008, 3).move(-w / 2 + t_ / 2, y0 + h / 2, 0), box((t_, h, d - 0.01), 0.008, 3).move(w / 2 - t_ / 2, y0 + h / 2, 0), box((w - 0.01, t_, d - 0.01), 0.002).move(0, y0 + 0.055, 0)): b.add(q, 'stove', False)
    b.add(plate([(-w / 2, y0), (w / 2, y0), (w / 2, y0 + h), (-w / 2, y0 + h)], t_, [[(-0.26, y0 + 0.10), (0.26, y0 + 0.10), (0.26, y0 + 0.45), (-0.26, y0 + 0.45)]], 0.004, axis='z').move(0, 0, d / 2 - t_ / 2), 'stove', False); b.add(box((0.56, 0.42, 0.01), 0, 0).move(0, y0 + 0.28, -0.12), 'mortar', False)
    b.add(box((W, 0.028, D), 0.009, 3).move(0, y0 + h + 0.014, 0), 'stove'); b.add(box((W - 0.02, 0.022, D - 0.02), 0.006).move(0, y0 - 0.004, 0), 'stove')
    if L.Q:
        for sx in (-1, 1): b.add(sweep([(0, 0), (.006, .001), (.006, .007), (0, .008)], [(sx * w / 2, y0 + .06, -.19), (sx * w / 2, y0 + h - .06, -.19), (sx * w / 2, y0 + h - .06, .19), (sx * w / 2, y0 + .06, .19)], True, up=(sx, 0, 0)), 'stove', False)
        for i in range(12): b.add(box((0.03, 0.004, 0.005), 0.001, 1).move(-0.20 + i * 0.036, y0 + 0.045, d / 2 + 0.001), 'black_board', False)
    dr = K.p('door', 'castiron', 14); dw, dh = 0.60, 0.385; cy = y0 + 0.28; o = poly_round([(-dw / 2, -dh / 2), (dw / 2, -dh / 2), (dw / 2, dh / 2), (-dw / 2, dh / 2)], 0.02); i_ = poly_round([(-dw / 2 + .06, -dh / 2 + .06), (dw / 2 - .06, -dh / 2 + .06), (dw / 2 - .06, dh / 2 - .06), (-dw / 2 + .06, dh / 2 - .06)], 0.035); dr.add(plate(o, 0.026, [i_], 0.006, axis='z').move(0, cy, d / 2 + 0.014), 'stove')
    gl = K.p('window', 'glass', 1.9); gl.add(plate(i_ * 1.02, 0.004, axis='z').move(0, cy, d / 2 + 0.010), 'glass_smoked'); K.join(dr, gl, 900, 900); f = K.p('fire', 'timber', 5)
    f.add(box((0.5, 0.012, 0.30), 0.002).move(0, y0 + 0.075, 0.075), 'ember', False)
    for j, (x, z, a, r) in enumerate([(-0.02, 0.10, 6, 0.042), (0.03, 0.02, -9, 0.047), (0.0, 0.065, 22, 0.036)]): f.add(cyl(r, 0.40, r * 0.93, 0.004, 22, along='x', div=5).bend(lambda p, j=j: p + 0.007 * noise(p, 14, j)[..., None] * (0, 1, 1)).rot('y', a).rot('z', (j == 2) * 13).move(x, y0 + 0.12 + (0.075 if j == 2 else 0), z), 'log', None)
    f.add(L.scatter(leaf(1, 0.42, -0.1, 0.1), [((x, y0 + 0.12 + 0.02 * k, z), L.aim((0.1 * math.sin(k * 7), 1, 0.05), (0, 0, 1), 50 * math.sin(k * 3), s)) for k, (x, z, s) in enumerate([(-.15, .07, .17), (-.08, .1, .23), (-.02, .05, .28), (.05, .09, .25), (.11, .06, .2), (.17, .09, .13), (.0, .12, .18), (-.11, .03, .2)])]), 'flame', False)
    K.rest(b, f, 20, 20, reach=0.05); K.join(b, dr, 2600, 3400)
    dr.add(tube(smooth([(dw / 2 - .03, cy + .06, d / 2 + .026), (dw / 2 - .03, cy + .06, d / 2 + .055), (dw / 2 - .03, cy - .06, d / 2 + .055), (dw / 2 - .03, cy - .06, d / 2 + .026)], .012), .006, 14), 'brushed', False); dr.add(tube([(dw / 2 - .03, cy + .045, d / 2 + .055), (dw / 2 - .03, cy - .045, d / 2 + .055)], .0095, 20), 'oak_dark', False)
    for y in (cy - .13, cy + .13): dr.add(cyl(.009, .05, n=20).move(-dw / 2 - .006, y, d / 2 + .012), 'stove', False)
    for sx in (-1, 1):
        for sz in (-1, 1): g = K.p(f'leg_{sx}{sz}', 'castiron', 1.6); g.add(curve_leg(y0 + 0.002).rot('y', 45 if sx * sz > 0 else -45).mat(np.diag([1, 1, 1])).rot('y', {(1, 1): -90, (1, -1): 0, (-1, 1): 180, (-1, -1): 90}[(sx, sz)] + (0 if sx * sz > 0 else 90)).move(sx * 0.32, 0, sz * 0.22), 'stove'); K.join(b, g, 5000, 4000)
    p = K.p('flue', 'steel', 5.5, 2); p.add(lathe([(0.078, 0), (0.078, 0.02), (0.075, 0.022), (0.075, 0.422), (0.071, 0.422), (0.071, 0.2)], 56).move(0, y0 + h + 0.028, -0.10), 'stove'); p.add(lathe([(0.075, 0), (0.079, 0.003), (0.079, 0.012), (0.075, 0.015)], 56).move(0, y0 + h + 0.24, -0.10), 'stove', False); K.join(b, p, 1500, 1200)
def curve_leg(h):
    P = curve([(0.0, h, 0), (0.012, h * 0.6, 0), (0.0, h * 0.25, 0), (0.028, 0.012, 0)], 14); return merge(tube(P, np.interp(np.linspace(0, 1, len(P)), [0, .3, .7, 1], [.03, .026, .017, .02]), 18), cyl(0.026, 0.012, n=22, bevel=0.003).move(0.028, 0.006, 0))
