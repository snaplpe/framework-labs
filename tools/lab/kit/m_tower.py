"""What tall buildings are made with: a storey-high bay of glass, one of brick with a deep window, the doors of a lobby, lights for its ceilings, desks, and what stands on the roof."""
import math
import numpy as np
import lib as L
from lib import *
from parts import *
from kit import kit

BZ = 'bronze_metal'
def frame_bar(a, b, w, d, z=0.0, r=0.002): a, b = np.array(a, float), np.array(b, float); e = b - a; l = abs(e).max(); up = abs(e[1]) > abs(e[0]); c = (a + b) / 2; return box((w, l, d) if up else (l, w, d), r, 2, along=1 if up else 0).move(c[0], c[1], z)

@kit('curtain_bay', (3.0, 3.6, 0.24), base=(0, 0, 0), carry=30000, solid=(2.994, 3.596, 0.15, 0, -0.002, -0.03), grips=(-1.466, 0, 1.466), label='Curtain wall bay', made='Aluminium, double glazed, one storey high', rigid=[[[-1.50, -1.40], [-.06, .06], [1.40, 1.50]], [[-1.80, -1.08], [1.70, 1.80]], [[-.12, .12]]])
def curtain_bay(K):
    # hung in front of the edge of a floor: the lower 0.62 m is opaque and hides the slab, the rest is window
    W, H = 3.0, 3.6; z0 = -0.03; m = 0.062; d = 0.15; ys = 0.62; F = {}
    for n, x in (('left', -W / 2 + m / 2 + 0.003), ('mid', 0), ('right', W / 2 - m / 2 - 0.003)):
        p = F[n] = K.p(n, 'alu6063', 9.5, 2); p.add(frame_bar((x, 0.004), (x, H - 0.004), m, d, z0), BZ); p.add(frame_bar((x, 0.004), (x, H - 0.004), 0.020, 0.125, z0 + d / 2 + 0.060, 0.0015), BZ, False); p.add(frame_bar((x, 0.004), (x, H - 0.004), 0.036, 0.012, z0 + d / 2 + 0.004, 0.0015), 'rubber', False)
    for n, y, h in (('foot', 0.035, 0.062), ('rail', ys, 0.075), ('head', H - 0.035, 0.062)):
        for k, (a, b) in enumerate(((-W / 2 + m, -m / 2), (m / 2, W / 2 - m))): p = F[n + str(k)] = K.p(f'{n}_{k}', 'alu6063', 3.6); p.add(frame_bar((a, y), (b, y), h, d - 0.02, z0 - 0.005), BZ); p.add(frame_bar((a, y), (b, y), h * 0.55, 0.030, z0 + d / 2 + 0.010, 0.0015), BZ, False); [K.join(F[q], p, 4200, 5600) for q in (('left', 'mid') if k == 0 else ('mid', 'right'))]
    for k, (a, b) in enumerate(((-W / 2 + m, -m / 2), (m / 2, W / 2 - m))):
        cx, w = (a + b) / 2, b - a; z = z0 + 0.055; y0, y1 = ys + 0.0375, H - 0.066
        g = K.p(f'pane_{k}', 'glass', w * (y1 - y0) * 0.014 * 2500 * 0.5); [g.add(box((w - 0.010, y1 - y0 - 0.010, 0.007), 0.0006, 1).move(cx, (y0 + y1) / 2, z + s * 0.0125), 'facade_glass') for s in (-1, 1)]; g.bulk = [box((w - 0.01, y1 - y0 - 0.01, 0.032), 0, 0).move(cx, (y0 + y1) / 2, z)]
        [g.add(frame_bar((cx - w / 2 + 0.012, y0 + 0.012), (cx - w / 2 + 0.012, y1 - 0.012), 0.012, 0.018, z, 0), 'steel_dark', False), g.add(frame_bar((cx + w / 2 - 0.012, y0 + 0.012), (cx + w / 2 - 0.012, y1 - 0.012), 0.012, 0.018, z, 0), 'steel_dark', False)] if L.Q else None
        sides = ('left', 'mid') if k == 0 else ('mid', 'right'); [K.join(F[q], g, 5200, 6800, reach=0.02) for q in (*sides, f'rail{k}', f'head{k}')]
        s = K.p(f'spandrel_{k}', 'alu6063', 15); s.add(box((w - 0.010, ys - 0.085, 0.010), 0.0008, 1).move(cx, (0.066 + ys - 0.0375) / 2, z + 0.008), 'spandrel', box((w - 0.01, ys - 0.085, 0.07), 0, 0).move(cx, (0.066 + ys - 0.0375) / 2, z - 0.025)); s.add(box((w - 0.016, ys - 0.090, 0.055), 0.002, 1).move(cx, (0.066 + ys - 0.0375) / 2, z - 0.032), 'galv', False); [K.join(F[q], s, 3200, 4600, reach=0.02) for q in (*sides, f'rail{k}', f'foot{k}')]
        # a roller blind behind the glass, let down as somebody left it
        q = K.p(f'blind_{k}', 'cloth', 1.6); q.off = True; drop = (0.55, 1.25)[k]; q.add(cyl(0.024, w - 0.05, n=22, along='x').move(cx, H - 0.105, z0 - 0.105), 'white_metal'); q.add(box((w - 0.07, drop, 0.0016), 0, 0).move(cx, H - 0.105 - drop / 2, z0 - 0.128), 'linen_white', False); q.add(cyl(0.008, w - 0.07, n=14, along='x').move(cx, H - 0.105 - drop, z0 - 0.128), 'alu', False); K.join(F[f'head{k}'], q, 300, 400, reach=0.09)

@kit('brick_bay', (3.0, 3.6, 0.34), base=(0, 0, 0), carry=600000, label='Brick bay with a window', made='Brick-faced precast panel, deep aluminium window', rigid=[[[-1.50, -.95], [-.06, .06], [.95, 1.50]], [[-1.80, -.62], [1.20, 1.80]], [[-.17, .17]]])
def brick_bay(K):
    W, H, D = 3.0, 3.6, 0.30; ww, y0, y1 = 1.86, 1.10, 3.08; zf = D / 2 + 0.02; zb = zf - D; P = {}; c = 0.075
    # the panel, cast round its window: two piers, the breast under it, the head over it. Real brick slips on the outside, their joints raked
    def slab(name, x0, x1, a, b, mass):
        p = P[name] = K.p(name, 'rc', mass, 2 if (x1 - x0) * (b - a) > 1.2 else 1); p.add(box((x1 - x0, b - a, D - 0.045), 0.003, 1).tex(1, 0, (x0, a)).move((x0 + x1) / 2, (a + b) / 2, zb + (D - 0.045) / 2), 'concrete', box((x1 - x0, b - a, D), 0, 0).move((x0 + x1) / 2, (a + b) / 2, (zf + zb) / 2)); return p
    g = 0.004; slab('pier_l', -W / 2 + g, -ww / 2, 0.004, H - 0.004, 900); slab('pier_r', ww / 2, W / 2 - g, 0.004, H - 0.004, 900); slab('breast', -ww / 2, ww / 2, 0.004, y0, 1100); slab('head', -ww / 2, ww / 2, y1, H - 0.004, 560)
    r = np.random.default_rng(23); fins = ('brick_face', 'brick_dark', 'brick_light', 'brick_face'); bl, bh, j = 0.215, 0.065, 0.010; n = int(round(H / c)); z = zf - 0.022; soldier = (y1, y1 + 0.225)
    owner = lambda x, y: 'pier_l' if x < -ww / 2 else 'pier_r' if x > ww / 2 else 'breast' if y < y0 else 'head'
    if L.Q:
        ms = {}
        def brick(x, y, w, h, t=0.024): q = box((w, h, t), 0.0028, 1).tex(1, 0, (r.random() * 3, r.random() * 3)); q.p += r.normal(0, 0.0006, 3); ms.setdefault((owner(x, y), fins[int(r.integers(4))]), []).append(q.move(x, y, z + r.normal(0, 0.0007)))
        for i in range(n):
            y = c * i + j / 2 + bh / 2; off = (i % 2) * (bl + j) / 2; x = -W / 2 + g + 0.002 - off
            while x < W / 2 - g:
                a, b = max(x, -W / 2 + g + 0.002), min(x + bl, W / 2 - g - 0.002); x += bl + j
                segs = [(a, b)] if not (y0 - 0.002 < y < soldier[1] - 0.004) else [q for q in ((a, min(b, -ww / 2 - 0.002)), (max(a, ww / 2 + 0.002), b)) if q[1] > q[0]]
                [brick((u + v) / 2, y, v - u, bh) for u, v in segs if v - u > 0.03]
        k = int(ww / c); [brick(-ww / 2 + (i + 0.5) * ww / k, (soldier[0] + soldier[1]) / 2 + 0.003, ww / k - j, 0.215) for i in range(k)]
        for (o, f), l in ms.items(): P[o].add(merge(l), f, False)
        for o, a, b, u, v in (('pier_l', -W / 2 + g, -ww / 2, 0.004, H - 0.004), ('pier_r', ww / 2, W / 2 - g, 0.004, H - 0.004), ('breast', -ww / 2, ww / 2, 0.004, y0), ('head', -ww / 2, ww / 2, y1, H - 0.004)): P[o].add(box((b - a, v - u, 0.036), 0, 0).move((a + b) / 2, (u + v) / 2, z - 0.0125), 'mortar', False)
    else:
        for o, a, b, u, v in (('pier_l', -W / 2 + g, -ww / 2, 0.004, H - 0.004), ('pier_r', ww / 2, W / 2 - g, 0.004, H - 0.004), ('breast', -ww / 2, ww / 2, 0.004, y0), ('head', -ww / 2, ww / 2, y1, H - 0.004)): P[o].add(box((b - a, v - u, 0.046), 0, 0).tex(1, 0, (a, u)).move((a + b) / 2, (u + v) / 2, z - 0.011), 'brick_wall', False)
    for a, b in (('pier_l', 'breast'), ('pier_l', 'head'), ('pier_r', 'breast'), ('pier_r', 'head')): K.join(P[a], P[b], 200000, 260000)
    s = K.p('sill', 'precast', 62); s.add(plate([(-0.26, 0), (0.055, 0), (0.055, 0.048), (0.045, 0.058), (-0.26, 0.075)], ww + 0.10, bevel=0.002, axis='z').rot('y', -90).mirror('x').move(0, y0, zf - 0.005), 'concrete', box((ww, 0.07, 0.26), 0, 0).move(0, y0 + 0.035, zf - 0.13)); K.join(P['breast'], s, 9000, 14000, n=(0, 1, 0), reach=0.02)
    w = K.p('frame', 'alu6063', 26); a, b = y0 + 0.072, y1 - 0.004; f = 0.060; zw = zf - 0.185; rv = ww / 2 - 0.004
    for q in (frame_bar((-rv + f / 2, a), (-rv + f / 2, b), f, 0.085, zw), frame_bar((rv - f / 2, a), (rv - f / 2, b), f, 0.085, zw), frame_bar((-rv + f, a + f / 2), (rv - f, a + f / 2), f, 0.085, zw), frame_bar((-rv + f, b - f / 2), (rv - f, b - f / 2), f, 0.085, zw), frame_bar((0.22, a + f), (0.22, b - f), f, 0.085, zw)): w.add(q, BZ)
    for sg in (-1, 1): w.add(box((0.006, b - a, 0.150), 0.001, 1).move(sg * (rv - 0.003), (a + b) / 2, zw + 0.115), BZ, False)       # metal lining of the reveal
    w.add(box((2 * rv, 0.006, 0.150), 0.001, 1).move(0, b - 0.003, zw + 0.115), BZ, False); [K.join(P[q], w, 14000, 18000, reach=0.012) for q in ('pier_l', 'pier_r', 'head')]; K.join(s, w, 9000, 12000, n=(0, 1, 0), reach=0.02)
    for nm, x0, x1 in (('pane_l', -rv + f, 0.22 - f / 2), ('pane_r', 0.22 + f / 2, rv - f)):
        gl = K.p(nm, 'glass', (x1 - x0) * (b - a - 2 * f) * 30); [gl.add(box((x1 - x0 + 0.004, b - a - 2 * f + 0.004, 0.006), 0.0005, 1).move((x0 + x1) / 2, (a + b) / 2, zw + 0.006 + q * 0.011), 'facade_glass') for q in (-1, 1)]; gl.bulk = [box((x1 - x0, b - a - 2 * f, 0.028), 0, 0).move((x0 + x1) / 2, (a + b) / 2, zw + 0.006)]; K.join(w, gl, 7600, 9000, at=((x0 + x1) / 2, (a + b) / 2, zw), n=(0, 0, 1), size=(b - a - 2 * f, x1 - x0))
        gl.parts = [(m, fi, False) for m, fi, _ in gl.parts]

@kit('lobby_doors', (3.0, 3.6, 0.30), base=(0, 0, 0), carry=30000, label='Lobby entrance', made='Sliding glass doors in a steel portal', rigid=[[[-1.50, -1.36], [1.36, 1.50]], [[-1.80, -1.70], [.50, .75], [1.55, 1.80]], [[-.15, .15]]])
def lobby_doors(K):
    W, H = 3.0, 3.6; f = 0.12; P = {}
    for n, s in (('left', -1), ('right', 1)): p = P[n] = K.p(n, 'steel', 44); p.add(box((f, H - 0.004, 0.28), 0.004, 2, along=1).move(s * (W / 2 - f / 2 - 0.002), H / 2, 0), BZ)
    p = P['head'] = K.p('head', 'steel', 48); p.add(box((W - 2 * f - 0.004, 0.24, 0.28), 0.004, 2, along=0).move(0, H - 0.122, 0), BZ); [K.join(P[q], p, 9000, 12000) for q in ('left', 'right')]; yt = 2.42; t = K.p('transom', 'alu6063', 22); t.add(box((W - 2 * f - 0.004, 0.17, 0.20), 0.004, 2, along=0).move(0, yt, 0), 'brushed'); [K.join(P[q], t, 7000, 9000) for q in ('left', 'right')]
    iw = W - 2 * f - 0.01; top = K.p('light', 'glass', 58); top.add(box((iw, H - 0.242 - yt - 0.085, 0.012), 0.0008, 1).move(0, (H - 0.242 + yt + 0.085) / 2, 0.02), 'facade_glass'); [K.join(q, top, 6000, 8000, reach=0.012) for q in (P['left'], P['right'], P['head'], t)]; tr = K.p('track', 'stainless', 12); tr.add(box((iw, 0.014, 0.20), 0.003, 2, along=0).move(0, 0.007, 0), 'brushed'); [K.join(tr, P[q], 4000, 5000, reach=0.012) for q in ('left', 'right')]; pw = iw / 4
    for i, (z, nm) in enumerate(((0.030, 'fixed_l'), (-0.030, 'slide_l'), (-0.030, 'slide_r'), (0.030, 'fixed_r'))):
        x = -iw / 2 + pw * (i + 0.5); g = K.p(nm, 'glass', pw * 2.3 * 0.012 * 2500); g.add(box((pw + (0.03 if 'slide' in nm else 0) - 0.006, yt - 0.085 - 0.075, 0.012), 0.0008, 1).move(x, 0.055 + (yt - 0.085 - 0.075) / 2, z), 'facade_glass'); [g.add(box((pw - 0.004, 0.060, 0.034), 0.003, 2, along=0).move(x, y, z), 'brushed', False) for y in (0.046, yt - 0.118)]
        if 'slide' in nm: s = 1 if nm == 'slide_l' else -1; g.add(merge(cyl(0.014, 1.0, n=24, bevel=0.002).move(x + s * (pw / 2 - 0.075), 1.12, z + 0.055), *[cyl(0.007, 0.05, n=14, along='z').move(x + s * (pw / 2 - 0.075), 1.12 + q * 0.38, z + 0.030) for q in (-1, 1)]), 'brushed', False); g.add(box((0.010, 2.2, 0.018), 0.002, 1).move(x + s * (pw / 2 + 0.008), 1.18, z), 'rubber', False)
        K.join(tr, g, 3000, 4000, at=(x, 0.03, z), n=(0, 1, 0), size=(pw * 0.9, 0.03)); K.join(t, g, 3000, 4000, at=(x, yt - 0.085, z), n=(0, -1, 0), size=(pw * 0.9, 0.03))
        if 'fixed' in nm: K.join(P['left' if i == 0 else 'right'], g, 4000, 5000, at=((-1 if i == 0 else 1) * iw / 2, 1.2, z), n=((1 if i == 0 else -1), 0, 0), size=(2.0, 0.02))

@kit('strip_light', (1.5, 0.075, 0.26), base=(0, 0, 0), carry=1500, label='Ceiling light', made='Steel tray, frosted diffuser')
def strip_light(K):
    p = K.p('tray', 'steel', 2.6); p.add(box((1.5, 0.052, 0.26), 0.004, 3).move(0, 0.049, 0), 'white_metal'); d = K.p('diffuser', 'acrylic', 0.9); pr = [(-0.118, 0.026), (-0.112, 0.010), (-0.08, 0.002), (0.08, 0.002), (0.112, 0.010), (0.118, 0.026)]; d.add(plate([(x, y) for x, y in pr], 1.484, bevel=0.0006, axis='z').rot('y', 90), 'panel_light', box((1.48, 0.024, 0.23), 0, 0).move(0, 0.014, 0)); K.join(p, d, 500, 700, n=(0, -1, 0), reach=0.012)

@kit('desk_bench', (3.196, 1.21, 2.05), carry=14000, label='Office desks for four', made='White tops on steel legs, screens, chairs')
def desk_bench(K):
    f = K.p('frame', 'steel', 38); W, D = 3.2, 1.64
    for x in (-W / 2 + 0.05, 0, W / 2 - 0.05): f.add(merge(*[box((0.05, 0.70, 0.05), 0.004, 2).move(x, 0.35, z) for z in (-D / 2 + 0.10, D / 2 - 0.10)], box((0.05, 0.05, D - 0.25), 0.004, 2).move(x, 0.675, 0)), 'black_metal')
    f.add(merge(*[box((W - 0.15, 0.045, 0.045), 0.003, 2).move(0, 0.678, z) for z in (-0.18, 0.18)]), 'black_metal', False); r = np.random.default_rng(8)
    for i, (x, s) in enumerate(((-W / 4, -1), (W / 4, -1), (-W / 4, 1), (W / 4, 1))):
        t = K.p(f'top_{i}', 'chipboard', 21); t.add(box((W / 2 - 0.004, 0.026, D / 2 - 0.02), 0.002, 2).move(x, 0.715, s * (D / 4 + 0.005)), 'white'); K.join(f, t, 3000, 5000, n=(0, 1, 0), reach=0.02)
        m = K.p(f'screen_{i}', 'alu6063', 5.5); zc = s * 0.22; sc = box((0.62, 0.365, 0.022), 0.006, 3).move(0, 0.30, 0); face = box((0.602, 0.340, 0.003), 0.001, 1).move(0, 0.303, 0.0115); st = merge(box((0.19, 0.008, 0.16), 0.004, 3).move(0, 0.004, -0.01), box((0.045, 0.24, 0.018), 0.006, 3).move(0, 0.125, -0.028)); yaw = r.normal(0, 7) + (0 if s > 0 else 180)
        for q, fi in ((sc, 'plastic_black'), (face, 'desk_screen'), (st, 'alu')): m.add(q.rot('y', yaw).move(x + r.normal(0, 0.06), 0.728, zc), fi, None if fi != 'desk_screen' else False)
        K.join(t, m, 90, 110, n=(0, 1, 0), reach=0.012); t.add(box((0.43, 0.014, 0.125), 0.004, 3).rot('y', yaw + r.normal(0, 4)).move(x - 0.05, 0.735, s * 0.50), 'plastic_white', False); t.add(ball(0.03, 18, (1, 0.55, 1.6)).move(x + s * 0.30, 0.738, s * 0.50), 'plastic_black', False)
        if r.random() < 0.6: t.add(lathe([(0.034, 0), (0.040, 0.09), (0.037, 0.09), (0.031, 0.006), (0, 0.006)], 28).move(x + 0.52, 0.728, s * 0.40), ('ceramic', 'ceramic_blue')[i % 2], False)
        if r.random() < 0.7: t.add(box((0.21, 0.012, 0.297), 0.001, 1).rot('y', r.uniform(-25, 25)).move(x - 0.52, 0.734, s * 0.52), ('paper', 'cloth_navy', 'cloth_rust', 'cloth_green')[i], False)
        c = K.p(f'chair_{i}', 'alu6063', 13); cz = s * (D / 2 + 0.02 - 0.12); y = r.uniform(-28, 28) + (180 if s > 0 else 0); base = merge(*[box((0.26, 0.028, 0.045), 0.008, 3).move(0.15, 0.075, 0).rot('z', -4).rot('y', a) for a in range(0, 360, 72)], cyl(0.026, 0.36, n=20).move(0, 0.26, 0)); [c.add(q, fi, h) for q, fi, h in ((base.rot('y', y).move(x + r.normal(0, .08), 0, cz), 'black_metal', box((0.5, 0.42, 0.5), 0, 0).move(x, 0.23, cz)),)]; cx = c.parts[0][0].p.mean(0)[0]
        [c.add(ball(0.027, 14, (1, 1, 0.7)).move(0.27, 0.027, 0).rot('y', a + y).move(cx, 0, cz), 'plastic_black', False) for a in range(0, 360, 72)]; c.add(pad((0.47, 0.075, 0.46), 0.030, 0.012, 0.0).move(0, 0.44, 0).rot('y', y).move(cx, 0, cz), 'seat_cloth', False); back = grid([[(0.21 * u, 0.56 + 0.50 * v, -0.23 - 0.05 * v + 0.05 * u * u) for u in np.linspace(-1, 1, seg(14, 6))] for v in np.linspace(0, 1, seg(14, 6))]); c.add(L.fix(merge(back, Mesh(back.p + (0, 0, -0.014), -back.n, back.uv, back.t[:, ::-1]))).rot('y', y).move(cx, 0, cz), 'canvas_grey', False); c.add(box((0.05, 0.34, 0.022), 0.006, 3).rot('x', -8).move(0, 0.58, -0.235).rot('y', y).move(cx, 0, cz), 'black_metal', False); K.join(f, c, 1300, 1300, at=(cx, 0.3, cz - s * 0.3), n=(0, 0, s), size=(0.3, 0.3))
    s = K.p('divider', 'timber', 9); s.add(box((W - 0.1, 0.40, 0.030), 0.010, 4).move(0, 0.94, 0), 'wool_grey'); K.join(f, s, 1500, 2000, reach=0.08)

@kit('chiller', (3.189, 1.965, 1.791), carry=20000, solid=1, label='Rooftop cooling unit', made='Galvanised casing, two fans, copper pipes')
def chiller(K):
    W, D = 3.2, 1.8; b = K.p('skid', 'steel', 120); [b.add(box((W - 0.05, 0.12, 0.08), 0.004, 2).move(0, 0.06, z), 'galv') for z in (-D / 2 + 0.10, D / 2 - 0.10)]; [b.add(box((0.08, 0.10, D - 0.2), 0.004, 2).move(x, 0.07, 0), 'galv', False) for x in (-1.3, 0, 1.3)]; c = K.p('case', 'steel', 520); h = 1.46; c.add(box((W - 0.10, h, D - 0.10), 0.010, 3).move(0, 0.12 + h / 2, 0), 'white_metal')
    for x in (-1.02, 0, 1.02):
        for s in (-1, 1): c.add(box((0.92, 1.22, 0.014), 0.003, 2).move(x, 0.88, s * (D / 2 - 0.046)), 'grey_metal', False); n = 26; [c.add(box((0.84, 0.007, 0.036), 0.001, 1).rot('x', s * 38).move(x, 0.34 + 1.08 * (i + 0.5) / n, s * (D / 2 - 0.032)), 'galv', False) for i in range(n if L.Q else 0)]
    for s in (-1, 1): c.add(box((0.012, 1.24, D - 0.36), 0.003, 2).move(s * (W / 2 - 0.047), 0.86, 0), 'grey_metal', False); [c.add(cyl(0.011, 0.020, n=16, along='x').move(s * (W / 2 - 0.038), y, z), 'black_metal', False) for y in (0.32, 1.40) for z in (-0.66, 0.66)]
    K.join(b, c, 30000, 40000, n=(0, 1, 0), reach=0.02); yt = 0.12 + h
    for i, x in enumerate((-0.76, 0.76)):
        f = K.p(f'fan_{i}', 'steel', 46); R = 0.60; f.add(lathe([(R + 0.09, 0), (R + 0.06, 0.03), (R + 0.02, 0.10), (R, 0.24), (R + 0.02, 0.36), (R + 0.045, 0.38), (R + 0.03, 0.385), (R - 0.01, 0.36), (R - 0.02, 0.24), (R - 0.01, 0.02)], 64).move(x, yt, 0), 'white_metal', cyl(R + 0.05, 0.38, n=20, bevel=0).move(x, yt + 0.19, 0)); f.add(cyl(0.12, 0.16, n=36, bevel=0.01).move(x, yt + 0.16, 0), 'black_metal', False)
        for k in range(7): f.add(L.fix(grid([[(0.11 + 0.46 * u, 0.02 * v * (1 + u) + (0.10 - 0.05 * u) * (v - 0.5), (0.26 - 0.08 * u) * (v - 0.5) + 0.05 * u * u) for u in np.linspace(0, 1, seg(10, 4))] for v in np.linspace(0, 1, seg(6, 3))])).rot('y', 360 / 7 * k).move(x, yt + 0.17, 0), 'plastic_grey', False)
        ms = [L.fix(tube([(r_ * math.cos(a), 0, r_ * math.sin(a)) for a in np.linspace(0, 2 * math.pi, seg(65, 25))[:-1]], 0.0028, 6, closed=True)) for r_ in np.linspace(0.10, R - 0.01, 11 if L.Q else 4)] + [cyl(0.0035, 2 * R - 0.02, n=8, along='x').rot('y', a) for a in (0, 45, 90, 135)]; f.add(merge(ms).move(x, yt + 0.378, 0), 'galv', False); K.join(c, f, 6000, 9000, n=(0, 1, 0), reach=0.02)
    p = K.p('pipes', 'copper', 15); [p.add(tube(smooth([(W / 2 - 0.06, y, z), (W / 2 + 0.0 - 0.012, y, z), (W / 2 - 0.012, 0.03, z)], 0.05, 6), 0.026, 18), 'copper') for y, z in ((0.60, -0.40), (0.42, -0.28))]; K.join(c, p, 2500, 3000, reach=0.03); e = K.p('panel', 'steel', 18); e.add(box((0.62, 0.86, 0.045), 0.006, 3).move(0.0, 0.98, D / 2 - 0.0225), 'char'); e.add(merge(cyl(0.022, 0.014, n=22, along='z').move(-0.20, 1.22, D / 2 + 0.0), box((0.05, 0.11, 0.012), 0.003, 2).move(0.22, 1.0, D / 2)), 'red', False); K.join(c, e, 2500, 3000, reach=0.03)

@kit('louvre_screen', (3.0, 2.2, 0.16), carry=9000, label='Louvred screen', made='Anodised aluminium', rigid=[[[-1.50, -1.38], [1.38, 1.50]], [[-1.10, -1.02], [1.02, 1.10]], [[-.08, .08]]])
def louvre_screen(K):
    W, H = 3.0, 2.2; P = {}
    for n, x in (('left', -W / 2 + 0.035), ('right', W / 2 - 0.035)): p = P[n] = K.p(n, 'alu6063', 9); p.add(box((0.070, H, 0.10), 0.003, 2, along=1).move(x, H / 2, -0.02), BZ); p.add(box((0.14, 0.012, 0.14), 0.002, 1).move(x * 0.985, 0.006, -0.01), BZ, False)
    n = 14; h = (H - 0.10) / n
    for g in range(4):
        q = K.p(f'blades_{g}', 'alu6063', 11, 2); idx = [i for i in range(n) if i * 4 // n == g]; [q.add(box((W - 0.146, 0.006, 0.150), 0.002, 2, along=0).rot('x', 36).move(0, 0.10 + h * (i + 0.5), 0.012), BZ, False) for i in idx]; [q.add(box((W - 0.146, 0.020, 0.012), 0.002, 1, along=0).move(0, 0.10 + h * (i + 0.5) - 0.046, 0.071), BZ, False) for i in idx]; q.bulk = [box((W - 0.146, h * len(idx) - 0.02, 0.11), 0, 0).move(0, 0.10 + h * (idx[0] + len(idx) / 2), 0.012)]; [K.join(P[a], q, 3500, 4500, reach=0.02) for a in ('left', 'right')]

@kit('mast', (0.7, 6.4, 0.7), base=(0, 0, 0), carry=3000, label='Roof mast', made='Galvanised lattice, aerials and a red light')
def mast(K):
    p = K.p('base', 'steel', 34); p.add(box((0.7, 0.03, 0.7), 0.004, 2).move(0, 0.015, 0), 'galv'); prev = p; R = 0.20; n = 3; H = 4.8; h = H / n
    for i in range(n):
        s = K.p(f'section_{i}', 'steel', 24); y0 = 0.03 + h * i; [s.add(cyl(0.019, h, n=16).move(R * math.cos(a), y0 + h / 2, R * math.sin(a)), 'galv', False) for a in (math.pi / 2, math.pi * 7 / 6, math.pi * 11 / 6)]; s.bulk = [box((0.34, h, 0.32), 0, 0).move(0, y0 + h / 2, 0)]; m = 4
        for k in range(m):
            for a, b in ((math.pi / 2, math.pi * 7 / 6), (math.pi * 7 / 6, math.pi * 11 / 6), (math.pi * 11 / 6, math.pi / 2)): A = (R * math.cos(a), y0 + h * k / m, R * math.sin(a)); B = (R * math.cos(b), y0 + h * (k + 1) / m, R * math.sin(b)); s.add(tube([A, B], 0.0085, 10), 'galv', False); s.add(tube([B, (A[0], B[1], A[2])], 0.0085, 10), 'galv', False)
        K.join(prev, s, 22000, 26000, n=(0, 1, 0), reach=0.02); prev = s
    t = K.p('top', 'alu6063', 9); y = 0.03 + H; t.add(cyl(0.022, 1.35, n=20).move(0, y + 0.62, 0), 'white_metal'); [t.add(merge(cyl(0.034, 0.95, n=22, bevel=0.01).move(0.30 * math.cos(a), y - 0.35, 0.30 * math.sin(a)), box((0.16, 0.03, 0.03), 0.004, 2).move(0.22, y - 0.35, 0).rot('y', -math.degrees(a))), 'white_metal', False) for a in (0.3, 2.4, 4.5)]; t.add(lathe([(0.0, 0.0), (0.045, 0.0), (0.055, 0.03), (0.055, 0.09), (0.038, 0.125), (0, 0.135)], 28).move(0, y + 1.29, 0), 'warning_light', False); K.join(prev, t, 6000, 8000, n=(0, 1, 0), reach=0.05)

@kit('steel_rail', (1.5, 1.05, 0.06), carry=3500, label='Steel railing', made='Black steel, upright bars', rigid=[[[-.75, -.68], [.68, .75]], [[-.525, -.40], [.45, .525]], [[-.03, .03]]])
def steel_rail(K):
    W, H = 1.5, 1.05; P = {}
    for n, s in (('left', -1), ('right', 1)): p = P[n] = K.p(n, 'steel', 2.4); p.add(box((0.040, H - 0.02, 0.040), 0.002, 2, along=1).move(s * (W / 2 - 0.020), (H - 0.02) / 2, 0), 'black_metal'); p.add(box((0.060 if False else 0.044, 0.010, 0.060), 0.001, 1).move(s * (W / 2 - 0.022), 0.005, 0), 'black_metal', False)
    for n, y, h, d in (('top', H - 0.014, 0.028, 0.060), ('low', 0.115, 0.024, 0.030)): p = P[n] = K.p(n, 'steel', 3.0); p.add(box((W - (0.082 if n == 'low' else 0.0), h, d), 0.004 if n == 'top' else 0.002, 3, along=0).move(0, y, 0), 'black_metal'); [K.join(P[q], p, 3800, 4600) for q in ('left', 'right')]
    n = 13; b = K.p('bars', 'steel', 9.5); [b.add(box((0.014, H - 0.028 - 0.127, 0.014), 0.001, 1, along=1).move(-W / 2 + 0.04 + (W - 0.08) * (i + 1) / (n + 1), 0.127 + (H - 0.155) / 2, 0), 'black_metal', False) for i in range(n)]; b.bulk = [box((W - 0.10, H - 0.16, 0.014), 0, 0).move(0, 0.127 + (H - 0.155) / 2, 0)]; [K.join(P[q], b, 5200, 6400, reach=0.012) for q in ('top', 'low')]
