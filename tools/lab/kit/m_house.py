"""What the older sort of house is made with: sash and cottage windows, a panelled door, shutters, a tiled hood over the door, dormers, barn doors, a picket fence, a turret for a barn roof."""
import math
import numpy as np
import lib as L
from lib import *
from parts import *
from kit import kit

WW = 'white_wood'
def moulded(w, d, l, along='y', step=0.006):
    """An architrave: a flat with a raised back band and a bead, w wide, d deep, l long; its back at z = 0, the back band on the side of -x."""
    k = [(-w / 2, 0), (w / 2, 0), (w / 2, d * 0.55), (w / 2 - 0.0045, d * 0.72), (w / 2 - 0.0105, d * 0.72), (w / 2 - 0.013, d * 0.60), (-w * 0.22, d * 0.66), (-w * 0.27, d * 0.95), (-w * 0.32, d), (-w / 2, d)] if L.Q else [(-w / 2, 0), (w / 2, 0), (w / 2, d * 0.62), (-w * 0.24, d * 0.66), (-w * 0.30, d), (-w / 2, d)]
    m = []; e = np.array(k); n = len(k)                       # its sides one after the other, each with its own normal, and the two ends
    for i in range(1, n): a, b = e[i], e[(i + 1) % n]; q = np.array([[(*a, -l / 2), (*b, -l / 2)], [(*a, l / 2), (*b, l / 2)]]); g = grid(q); o = np.array([b[1] - a[1], a[0] - b[0], 0.0]); m.append(g if (g.n.mean(0) @ o) > 0 else Mesh(g.p, -g.n, g.uv, g.t[:, ::-1]))
    return L.boxmap(merge([L.fix(x) for x in m]), 2)
def bars(w, h, nx, ny, t=0.018, d=0.020, both=True):
    """Glazing bars: moulded on the inside, puttied to a slope on the outside."""
    out = []; pr = [(-t / 2, -d / 2), (t / 2, -d / 2), (t / 2, -d * 0.1), (t * 0.16, d / 2), (-t * 0.16, d / 2), (-t / 2, -d * 0.1)]
    for i in range(1, nx): out.append(plate(pr, h, bevel=0.0004, axis='z').rot('x', -90).move(-w / 2 + w * i / nx, 0, 0))
    for j in range(1, ny): out.append(plate(pr, w, bevel=0.0004, axis='z').rot('x', -90).rot('z', 90).move(0, -h / 2 + h * j / ny, 0))
    return [L.boxmap(m) for m in out]
def leafframe(p, cx, cy, w, h, st, top, bot, d, z, fin, r=0.0025):
    """Stiles and rails of a leaf, its middle at (cx, cy)."""
    for s in (-1, 1): p.add(box((st, h, d), r, 2, along=1).tex(1, 0, (rnd() * 2, rnd())).move(cx + s * (w / 2 - st / 2), cy, z), fin)
    p.add(box((w - 2 * st, top, d), r, 2, along=0).tex(1, 0, (rnd() * 2, rnd())).move(cx, cy + h / 2 - top / 2, z), fin); p.add(box((w - 2 * st, bot, d), r, 2, along=0).tex(1, 0, (rnd() * 2, rnd())).move(cx, cy - h / 2 + bot / 2, z), fin)
def pane(K, name, cx, cy, w, h, z, t=0.004, fin='glass'): g = K.p(name, 'float', w * h * t * 2500); g.add(box((w, h, t), 0.0004, 1).move(cx, cy, z), fin); return g

@kit('sash_window', (0.96, 1.5, 0.15), base=(0, 0, 0), carry=9000, label='Sash window', made='Painted pine, two sliding sashes, a stone sill', rigid=[[[-.48, -.34], [-.02, .02], [.34, .48]], [[-.75, -.60], [-.05, .05], [.62, .75]], [[-.075, .075]]])
def sash_window(K):
    W, H = 0.96, 1.5; f = 0.052; z0 = -0.02; P = {}
    for n, s in (('left', -1), ('right', 1)):
        p = P[n] = K.p(n, 'timber', 3.4); p.add(box((f, H - 0.075, 0.115), 0.003, 2, along=1).tex(1, 0, (s, .3)).move(s * (W / 2 - f / 2), 0.075 + (H - 0.075) / 2, z0), WW); p.add(moulded(0.070, 0.022, H - 0.075).rot('x', -90).rot('y', 0 if s < 0 else 0).mat(np.diag([1 if s < 0 else -1, 1, 1])).move(s * (W / 2 - 0.035), 0.075 + (H - 0.075) / 2, z0 + 0.0575), WW, False)
        for z in (0.021, -0.018, -0.052): p.add(box((0.010, H - 0.16, 0.010), 0.002, 1, along=1).move(s * (W / 2 - f - 0.004), 0.075 + (H - 0.075) / 2, z0 + z), WW, False)
    p = P['head'] = K.p('head', 'timber', 2.6); p.add(box((W - 2 * f, f, 0.115), 0.003, 2, along=0).move(0, H - f / 2, z0), WW); p.add(moulded(0.078, 0.024, W - 0.0).rot('x', -90).rot('z', -90).move(0, H - 0.039, z0 + 0.0575), WW, False)
    p.add(merge(box((W + 0.05, 0.020, 0.050), 0.004, 3).move(0, H - 0.006, z0 + 0.080), box((W + 0.08, 0.012, 0.064), 0.004, 3).move(0, H + 0.008, z0 + 0.085)), WW, False)
    s = P['foot'] = K.p('sill', 'precast', 17); s.add(plate([(-0.078, 0.0), (0.105, 0.0), (0.105, 0.052), (0.094, 0.060), (-0.02, 0.078), (-0.078, 0.078)] if L.Q else [(-0.078, 0), (0.105, 0), (0.105, 0.058), (-0.078, 0.078)], W + 0.10, bevel=0.002, axis='z').rot('y', -90).mirror('x').move(0, 0, 0), 'stone', box((W, 0.072, 0.150), 0, 0).move(0, 0.036, 0))
    for a in ('left', 'right'): K.join(P[a], P['head'], 2200, 2600); K.join(P['foot'], P[a], 2400, 3000, n=(0, 1, 0), reach=0.012)
    iw, ih = W - 2 * f - 0.010, H - 0.078 - f; mid = 0.078 + ih / 2 + 0.004; st = 0.043
    for n, y0, y1, z, top, bot in (('top', mid - 0.018, H - f - 0.003, z0 + 0.002, 0.046, 0.032), ('low', 0.082, mid + 0.016, z0 - 0.037, 0.032, 0.066)):
        h = y1 - y0; cy = (y0 + y1) / 2; S = K.p('sash_' + n, 'timber', 3.2); leafframe(S, 0, cy, iw, h, st, top, bot, 0.036, z, WW); gw, gh = iw - 2 * st, h - top - bot; gy = cy + (bot - top) / 2
        for m in bars(gw + 0.002, gh + 0.002, 2, 1): S.add(m.move(0, gy, z + 0.004), WW, False)
        if L.Q: [S.add(plate([(0, 0), (0.010, 0), (0, 0.009)], l, bevel=0, axis='z').rot('x', -90).rot('z', a).move(x, gy + y, z + 0.005), WW, False) for l, a, x, y in ((gh, 0, -gw / 2, 0), (gw, 90, 0, -gh / 2))]
        g = pane(K, 'pane_' + n, 0, gy, gw + 0.012, gh + 0.012, z - 0.004); K.join(S, g, 900, 1100, at=(0, gy, z - 0.004), n=(0, 0, 1), size=(gh, gw))
        for a in ('left', 'right'): q = -1 if a == 'left' else 1; K.join(P[a], S, 1500, 1900, at=(q * (iw / 2), cy, z), n=(-q, 0, 0), size=(h * 0.9, 0.035))
        if n == 'top': [S.add(plate([(-0.012, 0), (0.012, 0), (0.012, -0.018), (0.004, -0.038), (-0.006, -0.044), (-0.012, -0.030)], 0.034, bevel=0.001, axis='z').move(q * (iw / 2 - st / 2), y0, z), WW, False) for q in (-1, 1)]      # the horns
        else:
            [S.add(merge(cyl(0.011, 0.004, n=20, along='z').move(q * iw * 0.27, y0 + 0.034, z - 0.020), tube(smooth([(q * iw * 0.27 - 0.022, y0 + 0.034, z - 0.021), (q * iw * 0.27 - 0.022, y0 + 0.030, z - 0.042), (q * iw * 0.27 + 0.022, y0 + 0.030, z - 0.042), (q * iw * 0.27 + 0.022, y0 + 0.034, z - 0.021)], 0.008, 5), 0.0036, 12)), 'brass', False) for q in (-1, 1)]
            S.add(merge(box((0.052, 0.006, 0.022), 0.002, 2).move(0, y1 + 0.003, z + 0.002), cyl(0.011, 0.010, n=22).move(-0.006, y1 + 0.011, z + 0.002), box((0.040, 0.005, 0.009), 0.002, 2).rot('y', 24).move(0.010, y1 + 0.014, z + 0.004)), 'brass', False)

@kit('cottage_window', (1.2, 1.05, 0.13), base=(0, 0, 0), carry=9000, label='Cottage window', made='Painted oak, two casements with small panes', rigid=[[[-.60, -.49], [-.09, .09], [.49, .60]], [[-.525, -.42], [.43, .525]], [[-.065, .065]]])
def cottage_window(K):
    W, H, f = 1.2, 1.05, 0.055; z0 = -0.015; P = {}
    for n, a, b in (('left', (-W / 2 + f / 2, 0.05), (-W / 2 + f / 2, H)), ('right', (W / 2 - f / 2, 0.05), (W / 2 - f / 2, H)), ('mullion', (0, 0.05), (0, H - f))): p = P[n] = K.p(n, 'timber', 2.0); p.add(box((f, b[1] - a[1], 0.085), 0.004, 3, along=1).tex(1, 0, (rnd(), rnd())).move(a[0], (a[1] + b[1]) / 2, z0), WW)
    p = P['head'] = K.p('head', 'timber', 2.4); p.add(box((W - 2 * f, f, 0.085), 0.004, 3, along=0).move(0, H - f / 2, z0), WW); p.add(box((W + 0.02, 0.012, 0.035), 0.003, 2, along=0).rot('x', 12).move(0, H - 0.004, z0 + 0.055), WW, False)
    s = P['foot'] = K.p('sill', 'timber', 3.4); s.add(plate([(-0.060, 0), (0.088, 0), (0.088, 0.026), (0.080, 0.034), (0.02, 0.052), (-0.060, 0.052)], W + 0.09, bevel=0.0015, axis='z').rot('y', -90).mirror('x'), WW, box((W, 0.05, 0.125), 0, 0).move(0, 0.025, 0))
    for a in ('left', 'right', 'mullion'): K.join(P[a], P['head'], 2200, 2600); K.join(P['foot'], P[a], 2200, 2800, n=(0, 1, 0), reach=0.012)
    iw, ih = (W - 3 * f) / 2 - 0.006, H - f - 0.052 - 0.006; cy = 0.055 + ih / 2
    for n, q in (('l', -1), ('r', 1)):
        cx = q * (f / 2 + iw / 2 + 0.003); S = K.p('leaf_' + n, 'timber', 2.7); st = 0.042; z = z0 + 0.018; leafframe(S, cx, cy, iw, ih, st, st, 0.052, 0.040, z, WW); gw, gh = iw - 2 * st, ih - st - 0.052; gy = cy + 0.005
        for m in bars(gw + 0.002, gh + 0.002, 2, 3, 0.020, 0.022): S.add(m.move(cx, gy, z + 0.004), WW, False)
        g = pane(K, 'pane_' + n, cx, gy, gw + 0.012, gh + 0.012, z - 0.005); K.join(S, g, 900, 1100, at=(cx, gy, z - 0.005), n=(0, 0, 1), size=(gh, gw)); side = P['left' if q < 0 else 'right']; ex = q * (W / 2 - f)
        for y in (0.20, H - 0.22): S.add(merge(plate([(0, -0.012), (0.012, -0.010), (0.14, -0.006), (0.155, -0.010), (0.165, 0), (0.155, 0.010), (0.14, 0.006), (0.012, 0.010), (0, 0.012)], 0.003, bevel=0.0006, axis='z').mat(np.diag([-q, 1, 1])).move(ex, y, z + 0.0215), cyl(0.0055, 0.045, n=14).move(ex, y, z + 0.022)), 'black_metal', False); K.join(side, S, 1500, 1900, at=(ex, y, z), n=(-q, 0, 0), size=(0.09, 0.04))
        K.join(P['mullion'], S, 1200, 1200, at=(q * f / 2, H / 2, z), n=(q, 0, 0), size=(0.4, 0.035)); S.add(merge(box((0.018, 0.070, 0.004), 0.001, 1).move(q * (f / 2 + 0.024), H / 2, z - 0.022), box((0.010, 0.085, 0.008), 0.003, 3).rot('z', q * 8).move(q * (f / 2 + 0.024), H / 2 - 0.028, z - 0.034)), 'black_metal', False)

def raised(w, h, d=0.012, b=0.030):
    """A raised and fielded panel standing off z = 0."""
    a = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]; ins = lambda q: [(x - math.copysign(q, x), y - math.copysign(q, y)) for x, y in a]; R = [[(x, y, z) for x, y in p] for p, z in ((a, 0.0), (ins(0.004), 0.0005), (ins(b), d * 0.72), (ins(b + 0.0015), d))]
    v = np.array([p for r in R for p in r], float); t = []
    for k in range(3):
        for i in range(4): j = (i + 1) % 4; q = 4 * k; t += [(q + i, q + j, q + 4 + j), (q + i, q + 4 + j, q + 4 + i)]
    t += [(12, 13, 14), (12, 14, 15)]; return L.boxmap(shade(v, np.array(t), 12), 1)
@kit('panel_door', (1.0, 2.1, 0.13), base=(0, 0, 0), carry=15000, label='Panelled front door', made='Six panels, painted; brass knob and letter plate', rigid=[[[-.50, -.40], [.40, .50]], [[-1.05, -.95], [.95, 1.05]], [[-.065, .065]]])
def panel_door(K):
    W, H, f = 1.0, 2.1, 0.060; z0 = -0.010; P = {}
    for n, s in (('left', -1), ('right', 1)): p = P[n] = K.p(n, 'timber', 5.2); p.add(box((f, H, 0.095), 0.004, 3, along=1).tex(1, 0, (s, .2)).move(s * (W / 2 - f / 2), H / 2, z0), WW); p.add(moulded(0.074, 0.024, H).rot('x', -90).mat(np.diag([1 if s < 0 else -1, 1, 1])).move(s * (W / 2 - 0.037), H / 2, z0 + 0.0475), WW, False)
    p = P['head'] = K.p('head', 'timber', 2.9); p.add(box((W - 2 * f, f, 0.095), 0.004, 3, along=0).move(0, H - f / 2, z0), WW); p.add(moulded(0.082, 0.026, W).rot('x', -90).rot('z', -90).move(0, H - 0.041, z0 + 0.0475), WW, False); [K.join(P[a], P['head'], 3000, 3400) for a in ('left', 'right')]
    t = K.p('step', 'precast', 9); t.add(box((W - 2 * f, 0.030, 0.125), 0.006, 3).move(0, 0.015, 0), 'stone'); [K.join(t, P[a], 2400, 3000, reach=0.012) for a in ('left', 'right')]
    lw, lh = W - 2 * f - 0.008, H - f - 0.040; y0 = 0.035; z = z0 + 0.012; d = K.p('leaf', 'timber', 33); fin = 'dgreen'; d.add(box((lw, lh, 0.030), 0.002, 1, along=1).move(0, y0 + lh / 2, z - 0.004), fin, box((lw, lh, 0.044), 0, 0).move(0, y0 + lh / 2, z)); st, mu = 0.108, 0.094; rails = [(0, 0.205), (0.80, 0.190), (1.50, 0.105), (lh - 0.112, 0.112)]
    for s in (-1, 1): d.add(box((st, lh, 0.044), 0.002, 2, along=1).move(s * (lw / 2 - st / 2), y0 + lh / 2, z), fin, False)
    for y, h in rails: d.add(box((lw - 2 * st, h, 0.044), 0.002, 2, along=0).move(0, y0 + y + h / 2, z), fin, False)
    for a, b in ((rails[0][1], rails[1][0]), (rails[1][0] + rails[1][1], rails[2][0]), (rails[2][0] + rails[2][1], rails[3][0])):
        d.add(box((mu, b - a, 0.044), 0.002, 2, along=1).move(0, y0 + (a + b) / 2, z), fin, False); pw = (lw - 2 * st - mu) / 2
        for s in (-1, 1): m = raised(pw - 0.004, b - a - 0.004, 0.010, min(0.036, (b - a) * 0.22)); d.add(m.move(s * (mu / 2 + pw / 2), y0 + (a + b) / 2, z + 0.0115), fin, False); d.add(m.rot('y', 180).move(s * (mu / 2 + pw / 2), y0 + (a + b) / 2, z - 0.0195), fin, False)
    d.add(box((lw - 0.02, 0.055, 0.034), 0.010, 4, along=0).move(0, y0 + 0.052, z + 0.030), fin, False)
    for y in (0.25, 1.05, 1.86): d.add(cyl(0.0065, 0.09, n=16).move(-lw / 2 - 0.002, y, z - 0.022), 'brass', False); K.join(P['left'], d, 2600, 3400, at=(-lw / 2, y, z), n=(1, 0, 0), size=(0.11, 0.045))
    K.join(P['right'], d, 4200, 3600, at=(lw / 2, 1.02, z), n=(-1, 0, 0), size=(0.9, 0.045)); kx = lw / 2 - st / 2
    k = K.p('knob', 'brass', 0.9); prof = [(0.034, 0), (0.034, 0.003), (0.028, 0.006), (0.012, 0.009), (0.010, 0.022), (0.016, 0.030), (0.029, 0.040), (0.033, 0.050), (0.029, 0.060), (0.014, 0.066), (0, 0.067)]; k.add(lathe(prof, 36).rot('x', 90).move(kx, 1.02, z + 0.022), 'brass'); k.add(lathe(prof, 36).rot('x', -90).move(kx, 1.02, z - 0.022), 'brass'); K.join(d, k, 900, 900, reach=0.03)
    d.add(merge(box((0.255, 0.070, 0.004), 0.0018, 2).move(0, y0 + 0.895, z + 0.0238), box((0.205, 0.036, 0.006), 0.0022, 3).move(0, y0 + 0.896, z + 0.0275)), 'brass', False); d.add(merge(cyl(0.019, 0.005, n=28, along='z', bevel=0.0015).move(kx, 1.30, z + 0.0245), box((0.003, 0.011, 0.007), 0, 0).move(kx, 1.299, z + 0.0245)), 'brass', False)
    # the knocker: a ring through a boss
    d.add(merge(lathe([(0.026, 0), (0.026, 0.004), (0.018, 0.010), (0.012, 0.020), (0, 0.022)], 28).rot('x', 90).move(0, y0 + 1.555, z + 0.022), L.fix(tube([(0.040 * math.sin(a), y0 + 1.512 + 0.040 * math.cos(a), z + 0.036) for a in np.linspace(0, 2 * math.pi, 37)[:-1]], 0.0052, 12, closed=True)), ball(0.009, 16).move(0, y0 + 1.472, z + 0.030)), 'brass', False)

@kit('shutter', (0.42, 1.2, 0.036), base=(0, 0, 0), carry=3000, label='Louvred shutter', made='Painted pine', rigid=[[[-.21, -.14], [.14, .21]], [[-.60, -.52], [-.04, .04], [.52, .60]], [[-.018, .018]]])
def shutter(K):
    W, H, d = 0.42, 1.2, 0.030; p = K.p('leaf', 'timber', 4.6); st = 0.050; fin = 'dgreen'; p.bulk = [box((W, H, d), 0, 0).move(0, H / 2, -0.003)]
    for s in (-1, 1): p.add(box((st, H, d), 0.0025, 2, along=1).tex(1, 0, (s, .4)).move(s * (W / 2 - st / 2), H / 2, -0.003), fin, False)
    for y, h in ((0.035, 0.070), (H / 2, 0.060), (H - 0.030, 0.060)): p.add(box((W - 2 * st, h, d), 0.0025, 2, along=0).move(0, y, -0.003), fin, False)
    for a, b in ((0.070, H / 2 - 0.030), (H / 2 + 0.030, H - 0.060)):
        n = int((b - a) / 0.031); [p.add(box((W - 2 * st + 0.006, 0.006, 0.040), 0.002, 1, along=0).rot('x', 40).tex(1, 0, (i * .3, 0)).move(0, a + (b - a) * (i + 0.5) / n, -0.003), fin, False) for i in range(n)]
    for y in (0.16, H - 0.16): p.add(merge(plate([(0, -0.011), (0.13, -0.007), (0.145, 0), (0.13, 0.007), (0, 0.011)], 0.003, bevel=0.0005, axis='z').move(-W / 2, y, 0.0135), cyl(0.0065, 0.040, n=14).move(-W / 2 + 0.004, y, 0.010)), 'black_metal', False)

def tiles(p, w, run, pitch, z0, y0, fin, side=1, size=(0.165, 0.265), gauge=0.10, seed=3):
    """Plain tiles laid on a slope: courses across x, run metres up the slope from (y0, z0), z falling away from the eaves as they climb. side 1: the slope faces +z."""
    r = np.random.default_rng(seed); n = max(2, int(run / gauge)); c, s = math.cos(math.radians(pitch)), math.sin(math.radians(pitch)); tw = size[0]; ms = []
    for i in range(n):
        u = gauge * i; m = int(w / tw) + 2; off = (i % 2) * tw / 2
        for k in range(m):
            x0, x1 = max(-w / 2, -w / 2 - tw / 2 + off + k * tw - 0.0), min(w / 2, -w / 2 - tw / 2 + off + (k + 1) * tw); q = x1 - x0 - 0.0025
            if q < 0.03: continue
            l = min(size[1], run - u + 0.02); b = box((q, 0.011, l), 0.0016 if L.Q else 0, 1).tex(1, 0, (r.random() * 2, r.random() * 2)).rot('x', pitch - 3.4 + r.normal(0, 0.25)).rot('y', r.normal(0, 0.3)); ms.append(b.move((x0 + x1) / 2, y0 + (u + l / 2) * s + 0.013, z0 - (u + l / 2) * c))
    m = merge(ms); return m if side > 0 else m.rot('y', 180)

@kit('door_hood', (1.5, 0.92, 0.85), base=(0, 0, 0), carry=5000, label='Tiled door hood', made='Oak brackets, plain clay tiles')
def door_hood(K):
    W, D, H = 1.5, 0.85, 0.92; zb = -D / 2; a = 40; w = W / 2 - 0.02; rise = (W / 2 - 0.05) * math.tan(math.radians(a)); ye = 0.30; B = {}
    for s in (-1, 1):                                       # gallows brackets: a post on the wall, a beam, a curved brace
        b = B[s] = K.p('bracket_' + 'lr'[s > 0], 'oak', 6.4); x = s * (W / 2 - 0.16); b.add(box((0.075, 0.62 - 0.32, 0.070), 0.005, 3, along=1).move(x, 0.15, zb + 0.035), 'oak_dark'); b.add(box((0.075, 0.075, D - 0.10), 0.005, 3, along=2).move(x, ye - 0.0375, zb + (D - 0.10) / 2), 'oak_dark')
        pts = [(x, 0.035 + 0.20 * math.sin(t) , zb + 0.06 + 0.50 * (1 - math.cos(t))) for t in np.linspace(0.05, math.pi / 2 * 0.98, 12)]; b.add(sweep([(-0.028, -0.026), (0.028, -0.026), (0.028, 0.026), (-0.028, 0.026)], pts, up=(1, 0, 0)), 'oak_dark')
    t = K.p('tie', 'oak', 3.2); t.add(box((W - 0.18, 0.060, 0.060), 0.004, 3, along=0).move(0, ye + 0.012, zb + D - 0.13), 'oak_dark'); [K.join(B[s], t, 2600, 3000, reach=0.03) for s in (-1, 1)]; ln = W / 2 / math.cos(math.radians(a))
    kp = K.p('king', 'oak', 1.4); kp.add(box((0.070, rise * 0.86, 0.050), 0.004, 2, along=1).move(0, ye + 0.04 + rise * 0.43, zb + D - 0.13), 'oak_dark'); K.join(t, kp, 1800, 2200, n=(0, 1, 0), reach=0.02)
    for s in (-1, 1):                                       # each side of the roof: boards, tiles, a barge board
        r = K.p('roof_' + 'lr'[s > 0], 'timber', 21); m = box((ln, 0.020, D - 0.02), 0.002, 1).rot('z', -s * a).move(s * (W / 4), ye + 0.05 + rise * 0.52, 0); r.add(m, 'timber_dark'); g = tiles(None, D - 0.012, ln + 0.02, a, 0, 0, 'terracotta', 1, seed=5 + s); g = g.rot('y', 90 * s).move(s * (W / 2 + 0.012), ye + 0.062 - 0.018, 0); r.add(g, 'terracotta', False)
        r.add(box((ln + 0.01, 0.105, 0.022), 0.003, 2, along=0).rot('z', -s * a).move(s * (W / 4 + 0.004), ye + 0.034 + rise * 0.52, D / 2 - 0.016), 'oak_dark', False); K.join(B[s], r, 3000, 3600, at=(s * (W / 2 - 0.16), ye + 0.02, 0), n=(0, 1, 0), size=(0.6, 0.06)); K.join(kp, r, 1500, 1900, at=(0, ye + rise * 0.95, D / 2 - 0.13), n=(s, 0, 0), size=(0.05, 0.05))
    rd = K.p('ridge', 'clay', 6.5); n = 3
    for i in range(n): rd.add(L.fix(grid([[(0.092 * math.sin(q) * (1 + 0.03 * (u > 0.9)), ye + 0.040 + rise + 0.075 * math.cos(q) + 0.012 * (u > 0.9), -D / 2 + D / n * (i + u)) for q in np.linspace(-1.75, 1.75, seg(17, 7))] for u in (0, 0.9, 0.901, 1.0)])), 'terracotta', box((0.17, 0.06, D / n), 0, 0).move(0, ye + rise + 0.07, -D / 2 + D / n * (i + 0.5)))
    [K.join('roof_' + q, rd, 900, 1200, reach=0.05) for q in 'lr']; K.join('roof_l', 'roof_r', 1500, 1800, at=(0, ye + 0.06 + rise, 0), n=(1, 0, 0), size=(0.7, 0.02))

@kit('dormer', (1.7, 2.05, 1.75), base=(0, 0, 0), carry=14000, label='Dormer window', made='Timber frame, lead cheeks, tiled roof: for a roof of 45 degrees')
def dormer(K):
    # it stands on a slope of 45 degrees that climbs towards -z: its foot is at y = 0 in front (z = D / 2) and y = D at the back
    W, H, D = 1.7, 2.05, 1.75; zf = D / 2 - 0.12; w = 1.30; b0 = 0.225; hw = 1.075; a = 42; ln = (W / 2) / math.cos(math.radians(a)); rise = (W / 2) * math.tan(math.radians(a)); ey = b0 + hw; P = {}
    for n, s in (('left', -1), ('right', 1)): p = P[n] = K.p(n, 'timber', 6.5); p.add(box((0.075, hw, 0.10), 0.003, 2, along=1).move(s * (w / 2 - 0.0375), b0 + hw / 2, zf - 0.05), WW)
    for n, y, h in (('foot', b0 + 0.045, 0.09), ('head', ey - 0.045, 0.09)): p = P[n] = K.p(n, 'timber', 4.4); p.add(box((w - 0.15, h, 0.10), 0.003, 2, along=0).move(0, y, zf - 0.05), WW); [K.join(P[q], p, 2600, 3000) for q in ('left', 'right')]
    P['foot'].add(plate([(-0.02, 0), (0.075, 0), (0.075, 0.022), (-0.02, 0.040)], w + 0.06, bevel=0.0012, axis='z').rot('y', -90).mirror('x').move(0, b0 + 0.085, zf), WW, False); P['foot'].add(box((w - 0.004, b0 - 0.115, 0.020), 0.001, 1).move(0, (0.118 + b0) / 2, zf - 0.016), WW, False); P['foot'].add(box((w + 0.10, 0.004, 0.24), 0.001, 1).rot('x', 45).move(0, 0.055, zf + 0.055), 'galv', False); P['foot'].add(box((w - 0.002, 0.075, 0.003), 0.0008, 1).move(0, 0.165, zf - 0.004), 'galv', False)
    iw, ih = (w - 0.15 - 0.05) / 2, hw - 0.18; cy = b0 + 0.09 + ih / 2; m = K.p('mullion', 'timber', 1.7); m.add(box((0.05, ih, 0.08), 0.003, 2, along=1).move(0, cy, zf - 0.05), WW); [K.join(P[q], m, 1800, 2200) for q in ('foot', 'head')]
    for n, q in (('l', -1), ('r', 1)):
        cx = q * (0.025 + iw / 2); S = K.p('leaf_' + n, 'timber', 3.1); st = 0.044; z = zf - 0.028; leafframe(S, cx, cy, iw - 0.006, ih - 0.006, st, st, 0.056, 0.040, z, WW); gw, gh = iw - 0.006 - 2 * st, ih - 0.006 - st - 0.056; gy = cy + 0.006; [S.add(b.move(cx, gy, z + 0.004), WW, False) for b in bars(gw + 0.002, gh + 0.002, 2, 3, 0.020, 0.022)]
        g = pane(K, 'pane_' + n, cx, gy, gw + 0.012, gh + 0.012, z - 0.005); K.join(S, g, 900, 1100, at=(cx, gy, z - 0.005), n=(0, 0, 1), size=(gh, gw)); K.join(P['left' if q < 0 else 'right'], S, 2400, 2600, at=(q * (w / 2 - 0.075), cy, z), n=(-q, 0, 0), size=(0.7, 0.04)); K.join(m, S, 1500, 1500, at=(q * 0.025, cy, z), n=(q, 0, 0), size=(0.5, 0.04))
    # the cheeks: triangles from the front post back to where the roof meets them
    for n, s in (('left', -1), ('right', 1)):
        y1 = ey; zq = zf - 0.10; back = zf - (y1 - 0.12) - 0.0; c = K.p('cheek_' + n, 'plywood', 9); o = [(zq, 0.12 + 0.10), (zq, y1), (back + 0.02, y1)]; t = 0.030; c.add(plate([(z, y) for z, y in o], t, bevel=0.001, axis='z').rot('y', -90).mirror('x').mat(np.diag([1, 1, 1])).move(s * (w / 2 - 0.02), 0, 0), 'steel_dark'); K.join(P[n], c, 3000, 3600, at=(s * (w / 2 - 0.02), 0.75, zq), n=(0, 0, -1), size=(0.8, 0.03))
        for i in range(1, 4): zz = zq - 0.25 * i; y0 = 0.12 + (zf - zz); c.add(cyl(0.010, max(0.05, y1 - y0 - 0.02), n=14).move(s * (w / 2 - 0.004), (y0 + y1) / 2 + 0.01, zz), 'steel_dark', False) if y1 - y0 > 0.12 else None
    # the timbers it stands on, lying along the slope inside the cheeks, with the lead dressed over them
    for n, s in (('left', -1), ('right', 1)):
        za, zb = zf - 0.03, -0.42; L_ = (za - zb) * math.sqrt(2); zm = (za + zb) / 2; ym = D / 2 - zm; q = 0.0175 * math.sqrt(0.5); so = K.p('sole_' + n, 'timber', 3.2); so.add(box((0.070, 0.035, L_), 0.002, 1, along=2).rot('x', 45).move(s * (w / 2 - 0.040), ym + q, zm + q), 'timber_dark'); so.add(box((0.16, 0.0035, L_ + 0.10), 0.001, 1).rot('x', 45).move(s * (w / 2 + 0.075), ym + 0.006, zm + 0.006), 'galv', False); K.join(so, 'cheek_' + n, 9000, 9000, at=(s * (w / 2 - 0.03), ym + 0.03, zm), n=(0, 0.7071, 0.7071), size=(1.2, 0.03)); K.join(so, P[n], 6000, 6000, at=(s * (w / 2 - 0.04), 0.25, zf - 0.06), n=(0, 1, 0), size=(0.07, 0.09))
    # its own little roof
    for n, s in (('left', -1), ('right', 1)):
        r = K.p('roof_' + n, 'timber', 34); front = D / 2; pts = lambda d: [(s * (W / 2), ey - 0.02 + d, front), (0, ey - 0.02 + rise + d, front), (0, ey - 0.02 + rise + d, zf - (ey - 0.02 + rise - 0.12) + 0.03), (s * (W / 2), ey - 0.02 + d, zf - (ey - 0.02 - 0.12) + 0.03)]; r.add(hull(pts(0) + pts(0.026), 20), 'timber_dark'); run = ln + 0.02
        back = lambda u: zf - (ey - 0.02 + u * math.sin(math.radians(a)) - 0.12) + 0.03; nr = int(run / 0.10); rg = np.random.default_rng(9 + s); ms = []; ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        for i in range(nr):
            u = 0.10 * i; L0 = front + 0.012 - back(u + 0.12); tw = 0.165; off = (i % 2) * tw / 2; k = 0; l = min(0.265, run - u + 0.03)
            while True:
                z1 = front + 0.012 - max(0, k * tw - off); z2 = front + 0.012 - ((k + 1) * tw - off); z2 = max(z2, front + 0.012 - L0); k += 1
                if z1 - z2 < 0.03: break
                b = box((l, 0.011, z1 - z2 - 0.0025), 0.0016 if L.Q else 0, 1).tex(1, 0, (rg.random() * 2, rg.random() * 2)).rot('z', -s * (a - 3.4) + rg.normal(0, 0.25)); ms.append(b.move(s * (W / 2 + 0.012 - (u + l / 2) * ca), ey - 0.02 + 0.026 + (u + l / 2) * sa + 0.012, (z1 + z2) / 2))
                if z2 <= front + 0.012 - L0 + 1e-6: break
        r.add(merge(ms), 'terracotta', False); r.add(box((ln + 0.02, 0.120, 0.024), 0.003, 2, along=0).rot('z', -s * a).move(s * (W / 4 + 0.004), ey - 0.045 + rise / 2, D / 2 - 0.010), WW, False); K.join(P['head'], r, 3000, 3600, at=(s * (w / 4), ey, zf - 0.05), n=(0, 1, 0), size=(0.5, 0.08)); K.join(P[n], r, 2600, 3200, at=(s * (w / 2 - 0.04), ey, zf - 0.05), n=(0, 1, 0), size=(0.07, 0.09)); K.join('cheek_' + n, r, 2600, 3200, at=(s * (w / 2 - 0.02), ey, zf - 0.5), n=(0, 1, 0), size=(0.03, 0.6))
    p = P['head']; p.add(plate([(-w / 2, 0), (w / 2, 0), (0, w / 2 * math.tan(math.radians(a)))], 0.030, bevel=0.001, axis='z').move(0, ey, zf - 0.03), WW, False); K.join('roof_left', 'roof_right', 1800, 2200, at=(0, ey + rise, 0.2), n=(1, 0, 0), size=(1.0, 0.025))
    rd = K.p('ridge', 'clay', 9); zb_ = zf - (ey + rise - 0.12) + 0.05; n = 4; l = (D / 2 + 0.01 - zb_) / n
    for i in range(n): rd.add(L.fix(grid([[(0.092 * math.sin(q), ey + 0.012 + rise + 0.066 * math.cos(q) + 0.010 * (u > 0.9), zb_ + l * (i + u)) for q in np.linspace(-1.75, 1.75, seg(17, 7))] for u in (0, 0.9, 0.901, 1.0)])), 'terracotta', box((0.17, 0.05, l), 0, 0).move(0, ey + rise + 0.045, zb_ + l * (i + 0.5)))
    [K.join('roof_' + q, rd, 900, 1200, reach=0.06) for q in ('left', 'right')]

@kit('barn_doors', (2.4, 2.3, 0.13), base=(0, 0, 0), carry=15000, label='Barn doors', made='Boarded larch, ledged and braced, on strap hinges', rigid=[[[-1.20, -1.08], [-.06, .06], [1.08, 1.20]], [[-1.15, -1.02], [1.02, 1.15]], [[-.065, .065]]])
def barn_doors(K):
    W, H, f = 2.4, 2.3, 0.085; z0 = -0.012; P = {}; r = np.random.default_rng(17)
    for n, s in (('left', -1), ('right', 1)): p = P[n] = K.p(n, 'timber', 9); p.add(box((f, H, 0.10), 0.005, 3, along=1).tex(1, 0, (s, .2)).move(s * (W / 2 - f / 2), H / 2, z0), 'timber_dark')
    p = P['head'] = K.p('head', 'timber', 9); p.add(box((W - 2 * f, f, 0.10), 0.005, 3, along=0).move(0, H - f / 2, z0), 'timber_dark'); [K.join(P[a], p, 3600, 4200) for a in ('left', 'right')]; lw, lh = (W - 2 * f) / 2 - 0.006, H - f - 0.03
    for n, q in (('l', -1), ('r', 1)):
        cx = q * (lw / 2 + 0.003); y0 = 0.018; S = K.p('door_' + n, 'timber', 34, 1); S.bulk = [box((lw, lh, 0.055), 0, 0).move(cx, y0 + lh / 2, z0 + 0.018)]; nb = 7; bw = lw / nb; z = z0 + 0.034
        for i in range(nb): S.add(box((bw - 0.005, lh - r.uniform(0, 0.004), 0.022), 0.003, 2, along=1).tex(1, 0, (r.random() * 3, r.random())).move(cx - lw / 2 + bw * (i + 0.5), y0 + lh / 2, z + r.normal(0, 0.0008)), DECKS[int(r.integers(3))], False)
        for y in (0.22, lh / 2, lh - 0.20): S.add(box((lw - 0.03, 0.125, 0.026), 0.004, 2, along=0).tex(1, 0, (r.random(), r.random())).move(cx, y0 + y, z - 0.024), 'deck_b', False)
        for a, b in ((0.22, lh / 2), (lh / 2, lh - 0.20)): dx, dy = lw - 0.20, b - a - 0.125; l = math.hypot(dx, dy) - 0.06; S.add(box((l, 0.11, 0.024), 0.004, 2, along=0).rot('z', -q * math.degrees(math.atan2(dy, dx))).move(cx, y0 + (a + b) / 2, z - 0.024), 'deck_a', False)
        for y in (0.24, lh - 0.18):
            ex = q * (W / 2 - f); S.add(merge(plate([(0, -0.020), (0.10, -0.018), (0.66, -0.010), (0.70, -0.018), (0.735, 0), (0.70, 0.018), (0.66, 0.010), (0.10, 0.018), (0, 0.020)], 0.005, bevel=0.0008, axis='z').mat(np.diag([-q, 1, 1])).move(ex, y0 + y, z + 0.014), cyl(0.011, 0.07, n=18).move(ex, y0 + y, z + 0.016), *[lathe([(0.009, 0), (0.007, 0.003), (0, 0.005)], 12).rot('x', 90).move(ex - q * u, y0 + y, z + 0.0165) for u in (0.10, 0.28, 0.46, 0.62)]), 'black_metal', False); K.join(P['left' if q < 0 else 'right'], S, 3200, 3800, at=(ex, y0 + y, z), n=(-q, 0, 0), size=(0.10, 0.05))
    K.join('door_l', 'door_r', 1500, 1500, at=(0, 1.1, z0 + 0.03), n=(1, 0, 0), size=(0.3, 0.05)); b = K.p('bolt', 'steel', 1.4); b.add(merge(box((0.34, 0.034, 0.012), 0.002, 2).move(0, 1.12, z0 + 0.054), cyl(0.0085, 0.05, n=14, along='z').move(0.10, 1.12, z0 + 0.075)), 'black_metal'); [b.add(box((0.020, 0.066, 0.022), 0.003, 2).move(x, 1.12, z0 + 0.054), 'black_metal', False) for x in (-0.11, 0.11)]; K.join('door_r', b, 900, 900, reach=0.02)
DECKS = ('deck_a', 'deck_b', 'deck_c')

@kit('picket_fence', (1.8, 0.95, 0.07), carry=2500, label='Picket fence', made='Painted pine')
def picket_fence(K):
    W, H = 1.8, 0.95; R = {}
    for s in (-1, 1): p = R[s] = K.p('post_' + 'lr'[s > 0], 'timber', 2.6); x = s * (W / 2 - 0.035); p.add(box((0.070, H - 0.048, 0.070), 0.004, 2, along=1).move(x, (H - 0.048) / 2, 0), WW); p.add(lathe([(0.035, 0), (0.035, 0.006), (0.022, 0.011), (0.018, 0.016), (0.029, 0.028), (0.027, 0.040), (0.014, 0.048), (0, 0.050)], 20).move(x, H - 0.050, 0), WW, False)
    for n, y in (('low', 0.24), ('high', 0.66)): b = K.p('rail_' + n, 'timber', 1.7); b.add(box((W - 0.14, 0.062, 0.030), 0.003, 2, along=0).move(0, y, -0.012), WW); R[n] = b; [K.join(R[s], b, 1500, 1900) for s in (-1, 1)]
    n = 13; pw = 0.068
    for g in range(4):
        idx = [i for i in range(n) if i * 4 // n == g]; q = K.p(f'pales_{g}', 'timber', 0.62 * len(idx))
        for i in idx: x = -W / 2 + 0.07 + 0.075 + (W - 0.14 - 0.15) * i / (n - 1); h = 0.84; q.add(plate([(-pw / 2, 0.055), (pw / 2, 0.055), (pw / 2, h - 0.05), (pw * 0.30, h - 0.018), (0, h), (-pw * 0.30, h - 0.018), (-pw / 2, h - 0.05)], 0.018, bevel=0.0015, axis='z').tex(1, 0, (i * .37, i * .2)).move(x, 0, 0.013), WW)
        for m in ('low', 'high'): K.join(R[m], q, 700, 900, n=(0, 0, 1), reach=0.012)

@kit('cupola', (0.95, 2.4, 0.95), base=(0, 0, 0), carry=9000, label='Roof turret', made='Louvred turret with a copper roof and a weathervane: for a ridge of 40 degrees')
def cupola(K):
    W = 0.95; u = 0.30; b = K.p('base', 'timber', 24); t4 = math.tan(math.radians(40)); q = 0.155; hs = (W / 2 - q) * t4      # it sits astride the ridge, along x
    b.add(plate([(-W / 2, 0), (-q, hs), (-q, 0.34 + u), (-W / 2, 0.34 + u)], W, bevel=0.003, axis='x'), WW); b.add(plate([(q, hs), (W / 2, 0), (W / 2, 0.34 + u), (q, 0.34 + u)], W, bevel=0.003, axis='x'), WW); b.add(plate([(-q, 0.44), (q, 0.44), (q, 0.34 + u), (-q, 0.34 + u)], W, bevel=0.003, axis='x'), WW)
    b.add(box((W + 0.03, 0.035, W + 0.03), 0.008, 3).move(0, 0.345 + u, 0), WW, False); d = K.p('drum', 'timber', 26); s = 0.76; h = 0.56; y0 = 0.36 + u; d.bulk = [box((s, h, s), 0, 0).move(0, y0 + h / 2, 0)]
    for a in range(4):
        for q in (-1, 1): d.add(box((0.075, h, 0.030), 0.003, 2, along=1).move(q * (s / 2 - 0.0375), y0 + h / 2, s / 2 - 0.015).rot('y', 90 * a), WW, False)
        [d.add(box((s - 0.15, k, 0.030), 0.003, 2, along=0).move(0, y0 + y, s / 2 - 0.015).rot('y', 90 * a), WW, False) for y, k in ((0.035, 0.07), (h - 0.035, 0.07))]; n = 9; [d.add(box((s - 0.15, 0.007, 0.052), 0.002, 1, along=0).rot('x', 42).move(0, y0 + 0.07 + (h - 0.14) * (i + 0.5) / n, s / 2 - 0.022).rot('y', 90 * a), WW, False) for i in range(n)]
    c = K.p('cornice', 'timber', 8); y1 = y0 + h; c.add(merge(box((s + 0.06, 0.03, s + 0.06), 0.006, 3).move(0, y1 + 0.015, 0), box((s + 0.13, 0.03, s + 0.13), 0.010, 4).move(0, y1 + 0.045, 0), box((s + 0.18, 0.020, s + 0.18), 0.004, 2).move(0, y1 + 0.070, 0)), WW); K.join(b, d, 5000, 6000, n=(0, 1, 0), reach=0.02); K.join(d, c, 4000, 5000, n=(0, 1, 0), reach=0.02)
    r = K.p('roof', 'copper', 13); y2 = y1 + 0.08; R = s / 2 + 0.085; prof = [(1.0, 0.0), (0.90, 0.045), (0.74, 0.12), (0.56, 0.21), (0.40, 0.30), (0.27, 0.37), (0.17, 0.43), (0.08, 0.50)]; rings = [[(q * R * sx, y2 + y, q * R * sz) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for q, y in prof]
    for k in range(4): r.add(L.fix(grid([[rings[i][k], rings[i][(k + 1) % 4]] for i in range(len(prof))])), 'copper', False); [r.add(box((0.012, 0.012, 0.012), 0.002).move(0, -9, 0), 'copper', False)] if False else None
    r.bulk = [hull([p for ring in (rings[0], rings[3], rings[-1]) for p in ring])]; K.join(c, r, 3600, 4200, n=(0, 1, 0), reach=0.03); yt = y2 + 0.50; r.add(lathe([(0.045, 0), (0.05, 0.02), (0.030, 0.045), (0.050, 0.075), (0.052, 0.10), (0.030, 0.13), (0.012, 0.15), (0.010, 0.20), (0, 0.20)], 28).move(0, yt - 0.02, 0), 'copper', False)
    v = K.p('vane', 'steel', 2.4); v.add(cyl(0.0085, 0.50, n=16).move(0, yt + 0.33, 0), 'black_metal'); [v.add(merge(cyl(0.005, 0.32, n=10, along=ax).move(0, yt + 0.28, 0), *[ball(0.012, 12).move(*(np.array((1, 0, 0) if ax == 'x' else (0, 0, 1)) * q * 0.16 + (0, yt + 0.28, 0))) for q in (-1, 1)]), 'black_metal', False) for ax in 'xz']
    v.add(merge(plate([(-0.24, 0.006), (0.12, 0.006), (0.12, 0.030), (0.21, 0), (0.12, -0.030), (0.12, -0.006), (-0.17, -0.006), (-0.24, -0.045), (-0.215, 0), (-0.24, 0.045)], 0.005, bevel=0.0006, axis='z').move(0, yt + 0.46, 0), plate([(-0.10, 0.02), (-0.03, 0.02), (0.02, 0.02), (0.05, 0.05), (0.075, 0.11), (0.095, 0.125), (0.075, 0.145), (0.045, 0.14), (0.03, 0.10), (-0.02, 0.085), (-0.07, 0.10), (-0.12, 0.16), (-0.145, 0.14), (-0.13, 0.07)], 0.004, bevel=0.0006, axis='z').move(0, yt + 0.455, 0)).rot('y', 28), 'black_metal', False); K.join(r, v, 700, 900, at=(0, yt + 0.14, 0), n=(0, 1, 0), size=(0.02, 0.02))
