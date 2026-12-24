"""Windows, doors, the garage door, the solar panel. They can be made to any size: `rigid` says which stretches keep their thickness (from the middle of the model)."""
import math
import numpy as np
import lib as L
from lib import *
from parts import *
from kit import kit

def member(p, a, b, w, d, fin, r=0.003, z=0.0, hull=None):
    """A straight bar of a frame, from a to b in the plane of the opening."""
    a, b = np.array(a, float), np.array(b, float); e = b - a; l = abs(e).max(); up = abs(e[1]) > abs(e[0]); m = box((w, l, d) if up else (l, w, d), r, 3, along=1 if up else 0); c = (a + b) / 2; p.add(m.move(c[0], c[1], z), fin, hull); return m
def casing(K, W, H, f, d, fin, z=0.0, key='alu6063', rho=1.0, sill=True, T=2600):
    """The four sides of a frame, cleated together at the corners."""
    P = {}
    for n, a, b in (('left', (-W / 2 + f / 2, 0), (-W / 2 + f / 2, H)), ('right', (W / 2 - f / 2, 0), (W / 2 - f / 2, H)), ('head', (-W / 2 + f, H - f / 2), (W / 2 - f, H - f / 2)), ('foot', (-W / 2 + f, f / 2), (W / 2 - f, f / 2))):
        if n == 'foot' and not sill: continue
        p = P[n] = K.p(n, key, (math.dist(a, b) * 2.1 * rho)); member(p, a, b, f, d, fin, z=z); s = 1 if n in ('left', 'foot') else -1; c = (np.array(a) + b) / 2
        if L.Q: q = box((0.004, math.dist(a, b) - 0.01, 0.010) if n in ('left', 'right') else (math.dist(a, b) - 0.01, 0.004, 0.010), 0.001, 1); p.add(q.move(c[0] + (s * f / 2 if n in ('left', 'right') else 0), c[1] + (s * f / 2 if n not in ('left', 'right') else 0), z + d * 0.18), 'rubber', False)
    for x in ('left', 'right'):
        for y in ('head', 'foot'): K.join(P[x], P[y], T, T) if y in P else None
    return P
def glazing(K, name, x, y, w, h, z, gap=0.016, t=0.004, fin='glass', key='glass'):
    """A sealed unit: two panes, a bright spacer between them, a black seal round the edge."""
    g = K.p(name, key, w * h * 2 * t * 2500); [g.add(box((w, h, t), 0.0006, 1).move(x, y, z + s * (gap + t) / 2), fin) for s in (-1, 1)]
    for m in (box((w - 0.012, 0.009, gap), 0, 0).move(x, y + h / 2 - 0.0085, z), box((w - 0.012, 0.009, gap), 0, 0).move(x, y - h / 2 + 0.0085, z), box((0.009, h - 0.030, gap), 0, 0).move(x + w / 2 - 0.0085, y, z), box((0.009, h - 0.030, gap), 0, 0).move(x - w / 2 + 0.0085, y, z)): g.add(m, 'alu', False)
    g.bulk = [box((w, h, gap + 2 * t), 0, 0).move(x, y, z)]; g.parts = [(m, f, False) for m, f, _ in g.parts]; return g
def gasket(p, x, y, w, h, z, d=0.0, t=0.007):
    for s in (-1, 1): p.add(box((w, t, 0.006), 0.0015, 1).move(x, y + s * (h / 2 - t / 2), z), 'rubber', False); p.add(box((t, h, 0.006), 0.0015, 1).move(x + s * (w / 2 - t / 2), y, z), 'rubber', False)

@kit('window', (1.2, 1.2, 0.12), base=(0, 0, 0), carry=9000, label='Window', made='Aluminium frame, double glazed', rigid=[[[-.60, -.49], [-.09, .09], [.49, .60]], [[-.60, -.49], [.49, .60]], [[-.06, .06]]])
def window(K):
    W, H, f = 1.2, 1.2, 0.058; P = casing(K, W, H, f, 0.075, 'char', z=-0.012); m = K.p('mullion', 'alu6063', 2.3); member(m, (0, f), (0, H - f), f, 0.075, 'char', z=-0.012); K.join(P['head'], m, 2200, 2200); K.join(P['foot'], m, 2200, 2200)
    s = K.p('sill', 'alu6063', 1.6); s.off = True; s.add(box((W + 0.05, 0.004, 0.105), 0.0015, 2).rot('x', 5).move(0, 0.018, 0.070), 'char', False); s.add(box((W + 0.05, 0.026, 0.004), 0.0015, 2).move(0, 0.002, 0.120), 'char', False); [s.add(box((0.006, 0.034, 0.10), 0.002).move(q * (W / 2 + 0.024), 0.010, 0.070), 'char', False) for q in (-1, 1)]; s.bulk = [box((W, 0.020, 0.030), 0, 0).move(0, 0.012, 0.042)]; K.join(P['foot'], s, 700, 900, reach=0.03)
    iw = W / 2 - 1.5 * f; ih = H - 2 * f; cx = W / 4 + f / 4 - f / 4 + 0.0; cx = f / 2 + iw / 2; g = glazing(K, 'pane_l', -cx, H / 2, iw - 0.006, ih - 0.006, -0.006, key='float'); [K.join(q, g, 1400, 1600, reach=0.01) for q in (P['left'], m, P['head'], P['foot'])]; [gasket(P['left'], -cx, H / 2, iw, ih, z) for z in (0.0095, -0.0215)]
    sw = 0.044; S = K.p('sash', 'alu6063', 3.4)                                       # the half that opens: a frame of its own on hinges
    for a, b in (((cx - iw / 2 + sw / 2, f), (cx - iw / 2 + sw / 2, H - f)), ((cx + iw / 2 - sw / 2, f), (cx + iw / 2 - sw / 2, H - f)), ((cx - iw / 2 + sw, H - f - sw / 2), (cx + iw / 2 - sw, H - f - sw / 2)), ((cx - iw / 2 + sw, f + sw / 2), (cx + iw / 2 - sw, f + sw / 2))): member(S, a, b, sw - 0.003, 0.070, 'char', z=0.004)
    for y in (0.22, H - 0.22): S.add(cyl(0.0075, 0.075, n=16).move(cx + iw / 2 - 0.004, y, -0.036), 'black_metal', False); K.join(P['right'], S, 1500, 1900, at=(W / 2 - f, y, -0.01), n=(-1, 0, 0), size=(0.09, 0.05))
    K.join(m, S, 1500, 1300, at=(f / 2, H / 2, -0.01), n=(1, 0, 0), size=(0.5, 0.04)); g = glazing(K, 'pane_r', cx, H / 2, iw - 2 * sw + 0.012, ih - 2 * sw + 0.012, 0.002, key='float'); K.join(S, g, 2600, 2800, at=(cx, H / 2, 0.002), n=(0, 0, 1), size=(ih - 0.12, iw - 0.12)); [gasket(S, cx, H / 2, iw - 2 * sw + 0.010, ih - 2 * sw + 0.010, z) for z in (0.0175, -0.0135)]
    h = K.p('handle', 'alu6063', 0.2); hx = cx - iw / 2 + sw / 2; h.add(merge(box((0.026, 0.066, 0.008), 0.003, 3).move(hx, H / 2, -0.035), cyl(0.010, 0.018, n=22, along='z').move(hx, H / 2 + 0.012, -0.046), box((0.017, 0.115, 0.011), 0.005, 4).move(hx, H / 2 - 0.036, -0.056)), 'brushed', box((0.026, 0.12, 0.02), 0, 0).move(hx, H / 2 - 0.03, -0.045)); K.join(S, h, 500, 500, reach=0.02)

@kit('door', (1.2, 2.1, 0.12), base=(0, 0, 0), carry=16000, label='Front door with sidelight', made='Oak-faced leaf, aluminium frame', rigid=[[[-.60, -.52], [.20, .32], [.52, .60]], [[-1.05, -.98], [-.16, .16], [.97, 1.05]], [[-.06, .06]]])
def door(K):
    W, H, f = 1.2, 2.1, 0.058; P = casing(K, W, H, f, 0.085, 'char', z=-0.010, sill=False, T=3200); xm = 0.262; m = K.p('post', 'alu6063', 4.2); member(m, (xm, 0.0), (xm, H - f), f, 0.085, 'char', z=-0.010); K.join(P['head'], m, 3000, 3000)
    t = K.p('threshold', 'alu6063', 3.0); t.add(box((W - 2 * f, 0.018, 0.115), 0.004, 3).move(0, 0.009, 0.0), 'brushed'); t.add(merge(*[box((W - 2 * f - 0.02, 0.002, 0.004), 0.0008, 1).move(0, 0.0186, -0.04 + i * 0.012) for i in range(8)]) if L.Q else None, 'brushed', False); [K.join(t, q, 2400, 2800) for q in (P['left'], P['right'], m)]
    xa, xb = -W / 2 + f + 0.004, xm - f / 2 - 0.004; lw = xb - xa; cx = (xa + xb) / 2; lh = H - f - 0.026; d = K.p('leaf', 'oak', 44, 1); y0 = 0.021; n = 6; z = 0.004
    d.add(box((lw, lh, 0.050), 0.003, 3, along=1).move(cx, y0 + lh / 2, z - 0.004), 'oak_dark', box((lw, lh, 0.058), 0, 0).move(cx, y0 + lh / 2, z))
    for i in range(n): w = lw / n; d.add(box((w - 0.005, lh - 0.002, 0.009), 0.0022, 2, along=1).tex(1, 0, (i * 0.71, i * 0.37)).move(xa + w * (i + 0.5), y0 + lh / 2, z + 0.0245), 'oak_dark', False)
    for y in (0.24, 1.02, 1.82): d.add(cyl(0.010, 0.11, n=18).move(xa - 0.004, y, z - 0.036), 'brushed', False); K.join(P['left'], d, 2600, 3400, at=(xa, y, z), n=(1, 0, 0), size=(0.11, 0.05))
    K.join(m, d, 4200, 3600, at=(xb, 1.0, z), n=(-1, 0, 0), size=(0.9, 0.05)); d.add(box((lw - 0.03, 0.022, 0.020), 0.006, 3).move(cx, y0 + 0.035, z + 0.036), 'brushed', False)
    b = K.p('bar', 'stainless', 2.1); bx = xb - 0.085; b.add(cyl(0.0145, 1.20, n=28, bevel=0.002).move(bx, 1.05, z + 0.090), 'brushed'); [b.add(cyl(0.009, 0.060, n=18, along='z').move(bx, 1.05 + s * 0.42, z + 0.056), 'brushed', False) for s in (-1, 1)]; K.join(d, b, 1900, 1900, reach=0.07); h = K.p('lever', 'stainless', 0.6); h.add(merge(box((0.036, 0.235, 0.010), 0.003, 3).move(xb - 0.050, 1.02, z - 0.034), tube(smooth([(xb - 0.050, 1.06, z - 0.034), (xb - 0.050, 1.06, z - 0.080), (xb - 0.175, 1.06, z - 0.080)], 0.012, 6), 0.0088, 16, round_end=True)), 'brushed', box((0.13, 0.05, 0.05), 0, 0).move(xb - 0.11, 1.05, z - 0.06)); K.join(d, h, 700, 700, reach=0.03); d.add(merge(cyl(0.024, 0.006, n=34, along='z', bevel=0.002).move(xb - 0.050, 1.02, z + 0.0315), box((0.003, 0.010, 0.0075), 0, 0).move(xb - 0.050, 1.02, z + 0.0315)), 'chrome', False)
    sx0, sx1 = xm + f / 2, W / 2 - f; g = glazing(K, 'sidelight', (sx0 + sx1) / 2, (H - f + 0.02) / 2, sx1 - sx0 - 0.004, H - f - 0.026, -0.006); [K.join(q, g, 1500, 1700, reach=0.012) for q in (P['right'], m, P['head'])]; [gasket(P['right'], (sx0 + sx1) / 2, (H - f + 0.02) / 2, sx1 - sx0, H - f - 0.020, z_) for z_ in (0.0095, -0.0215)]

@kit('slider', (2.4, 2.1, 0.14), base=(0, 0, 0), carry=16000, label='Sliding glass door', made='Aluminium, two panes on tracks', rigid=[[[-1.20, -1.08], [-.11, .11], [1.08, 1.20]], [[-1.05, -.93], [.93, 1.05]], [[-.07, .07]]])
def slider(K):
    W, H, f = 2.4, 2.1, 0.056; P = casing(K, W, H, f, 0.138, 'char', T=3600, rho=1.5); P['foot'].add(merge(*[box((W - 2 * f - 0.01, 0.012, 0.006), 0.002).move(0, f + 0.004, z) for z in (0.034, -0.034)]), 'brushed', False); sw = 0.050; pw = (W - 2 * f) / 2 + sw / 2; ph = H - 2 * f - 0.010
    for n, s, z in (('fixed', -1, 0.034), ('slide', 1, -0.034)):
        S = K.p('panel_' + n, 'alu6063', 7.5); cx = s * ((W / 2 - f) - pw / 2); y0 = f + 0.006
        for a, b in (((cx - pw / 2 + sw / 2, y0), (cx - pw / 2 + sw / 2, y0 + ph)), ((cx + pw / 2 - sw / 2, y0), (cx + pw / 2 - sw / 2, y0 + ph)), ((cx - pw / 2 + sw, y0 + ph - sw / 2), (cx + pw / 2 - sw, y0 + ph - sw / 2)), ((cx - pw / 2 + sw, y0 + sw * 0.75), (cx + pw / 2 - sw, y0 + sw * 0.75))): member(S, a, b, sw * (1.5 if a[1] == b[1] and a[1] < 1 else 1), 0.046, 'char', z=z)
        g = glazing(K, 'pane_' + n, cx, y0 + ph / 2 + sw * 0.25, pw - 2 * sw + 0.012, ph - 2.5 * sw + 0.012, z, 0.014, 0.005); K.join(S, g, 4200, 4600, at=(cx, H / 2, z), n=(0, 0, 1), size=(1.7, 0.9)); [gasket(S, cx, y0 + ph / 2 + sw * 0.25, pw - 2 * sw + 0.010, ph - 2.5 * sw + 0.010, z + q) for q in (0.0135, -0.0135)]
        side = P['left' if s < 0 else 'right']; K.join(side, S, 2600, 3000, at=(s * (W / 2 - f), H / 2, z), n=(-s, 0, 0), size=(1.6, 0.04)); K.join(P['foot'], S, 2600, 3200, at=(cx, f, z), n=(0, 1, 0), size=(0.9, 0.04)); K.join(P['head'], S, 2600, 3200, at=(cx, H - f, z), n=(0, -1, 0), size=(0.9, 0.04))
    h = K.p('handle', 'stainless', 0.6); hx = -sw / 2 + 0.004 + sw / 2 - 0.0; z = -0.034; [h.add(merge(cyl(0.0095, 0.36, n=22, bevel=0.002).move(hx, 1.05, z + q * 0.062), *[cyl(0.0065, 0.036, n=14, along='z').move(hx, 1.05 + s * 0.15, z + q * 0.042) for s in (-1, 1)]), 'brushed', None if q < 0 else False) for q in (-1,)]; K.join('panel_slide', h, 900, 900, reach=0.04)

@kit('garage', (2.4, 2.1, 0.12), base=(0, 0, 0), carry=12000, label='Garage door', made='Four insulated steel sections on rollers', rigid=[[[-1.20, -1.02], [-.14, .14], [1.02, 1.20]], [[-1.05, -.95], [.95, 1.05]], [[-.06, .06]]])
def garage(K):
    W, H, f = 2.4, 2.1, 0.070; P = casing(K, W, H, f, 0.105, 'char', z=0.004, key='steel', sill=False, T=3600, rho=1.7); T = {}
    for s in (-1, 1): t = T[s] = K.p('track_' + 'lr'[s > 0], 'steel', 3.6, 2); x = s * (W / 2 - f - 0.012); t.add(sweep([(-.026, 0), (-.026, .024), (-.023, .024), (-.023, .003), (.023, .003), (.023, .024), (.026, .024), (.026, 0)], [(x + s * 0.012, 0.0, -0.036), (x + s * 0.012, H - f, -0.036)], up=(-s, 0, 0)), 'galv', box((0.020, H - f, 0.050), 0, 0).move(x + s * 0.002, (H - f) / 2, -0.036)); K.join(P['left' if s < 0 else 'right'], t, 2600, 2600, reach=0.02)
    iw = W - 2 * f - 0.008; ih = H - f - 0.012; n = 4; h = ih / n; prev = None
    for i in range(n):
        y = 0.008 + h * (i + 0.5); S = K.p(f'section_{i}', 'steel', 11.5, 2); S.add(box((iw, h - 0.005, 0.040), 0.004, 3).tex(1, 0, (i * 0.4, 0)).move(0, y, 0.008), 'char', box((iw, h - 0.003, 0.040), 0, 0).move(0, y, 0.008))
        for q in (-0.25, 0.25): S.add(box((iw - 0.0, 0.010, 0.0035), 0.0015, 2).move(0, y + q * h, 0.0275), 'black_metal', False)
        for s in (-1, 1): S.add(cyl(0.021, 0.016, n=28, along='x', bevel=0.003).move(s * (iw / 2 - 0.004), y - h / 2 + 0.05, -0.036), 'plastic_white', False); S.add(cyl(0.005, 0.09, n=12, along='x').move(s * (iw / 2 - 0.05), y - h / 2 + 0.05, -0.036), 'galv', False); S.add(box((0.07, 0.10, 0.004), 0.001, 1).move(s * (iw / 2 - 0.09), y - h / 2 + 0.05, -0.0145), 'galv', False); K.join(T[s], S, 900, 1500, at=(s * (iw / 2), y - h / 2 + 0.05, -0.030), n=(-s, 0, 0), size=(0.06, 0.05))
        if L.Q: S.add(box((iw - 0.10, h - 0.08, 0.002), 0.0005, 1).move(0, y, -0.0128), 'white_metal', False)
        if prev: K.join(prev, S, 2600, 2600, at=(0, y - h / 2, -0.004), n=(0, 1, 0), size=(iw * 0.8, 0.03)); [S.add(merge(cyl(0.006, 0.07, n=12, along='x').move(x, y - h / 2, -0.0165), box((0.07, 0.07, 0.003), 0.0008, 1).move(x, y - h / 2, -0.0135)), 'galv', False) for x in (-0.62, 0, 0.62)]
        prev = S
    g = K.p('handle', 'alu6063', 0.5); y = 0.008 + h * 1.5; g.add(merge(box((0.17, 0.045, 0.007), 0.003, 3).move(0, y, 0.031), box((0.125, 0.014, 0.012), 0.005, 4).move(0, y - 0.002, 0.046), *[box((0.013, 0.013, 0.014), 0.002).move(s * 0.05, y - 0.002, 0.038) for s in (-1, 1)]), 'brushed'); K.join('section_1', g, 900, 900, reach=0.02); s = K.p('seal', 'rubber', 0.9); s.add(box((iw, 0.016, 0.030), 0.006, 3).move(0, 0.008, 0.008), 'rubber'); K.join('section_0', s, 500, 700, reach=0.02)

@kit('solar', (1.7, 0.035, 1.0), base=(0, 0, 0), floats=1, carry=5500, label='Solar panel', made='60 cells, 330 W, glass on an aluminium frame', rigid=[[[-.85, -.81], [.81, .85]], [[-.0175, .0175]], [[-.50, -.46], [.46, .50]]])
def solar(K):
    W, D, H = 1.7, 1.0, 0.035; f = K.p('frame', 'alu6063', 3.4); w = 0.030
    for s in (-1, 1): f.add(box((W, H, 0.012), 0.0012, 2).move(0, H / 2, s * (D / 2 - 0.006)), 'alu', False); f.add(box((0.012, H, D - 0.024), 0.0012, 2).move(s * (W / 2 - 0.006), H / 2, 0), 'alu', False); f.add(box((W - 0.03, 0.002, w), 0, 0).move(0, 0.001, s * (D / 2 - 0.012 - w / 2)), 'alu', False); f.add(box((w, 0.002, D - 0.03), 0, 0).move(s * (W / 2 - 0.012 - w / 2), 0.001, 0), 'alu', False)
    f.bulk = [box((W, H - 0.010, D), 0, 0).move(0, (H - 0.010) / 2, 0)]
    g = K.p('laminate', 'glass', 14.5); g.add(box((W - 0.024, 0.0050, D - 0.024), 0.0006, 1).move(0, H - 0.0045, 0), 'solar'); g.add(box((W - 0.026, 0.0012, D - 0.026), 0, 0).move(0, H - 0.0082, 0), 'plastic_white', False); K.join(f, g, 5200, 5200, at=(0, H - 0.006, 0), n=(0, 1, 0), size=(1.6, 0.9)); nx, nz = 10, 6; cw, cd = (W - 0.055) / nx, (D - 0.050) / nz; y = H - 0.0019; grid_, bars = [], []
    for i in range(1, nx): grid_.append(box((0.0032, 0.0002, D - 0.040), 0, 0).move(-W / 2 + 0.0275 + cw * i, y, 0))
    for j in range(1, nz): grid_.append(box((W - 0.045, 0.0002, 0.0032), 0, 0).move(0, y, -D / 2 + 0.025 + cd * j))
    if L.Q:
        for i in range(nx + 1):
            for j in range(nz + 1): grid_.append(box((0.0125, 0.0002, 0.0125), 0, 0).rot('y', 45).move(-W / 2 + 0.0275 + cw * i, y + 0.00005, -D / 2 + 0.025 + cd * j)) if 0 < i < nx and 0 < j < nz else None
        for j in range(nz):
            for k in range(4): bars.append(box((W - 0.055, 0.0002, 0.0011), 0, 0).move(0, y + 0.0001, -D / 2 + 0.025 + cd * (j + (k + 0.5) / 4)))
    g.add(merge(grid_), 'white_metal', False); g.add(merge(bars) if bars else None, 'alu', False); b = f; b.add(box((0.11, 0.020, 0.09), 0.004, 3).move(W / 2 - 0.22, H - 0.0195, 0), 'plastic_black', False); [b.add(tube(curve([(W / 2 - 0.22, 0.014, s * 0.04), (W / 2 - 0.26, 0.010, s * 0.10), (W / 2 - 0.42, 0.007, s * 0.14)], 12), 0.003, 8), 'cable', False) for s in (-1, 1)]
