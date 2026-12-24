"""Vehicles. Front towards +x, wheels on y = 0. The skin of each comes from its curves (carbody.py); wheels, lights, seats and the rest are put on and in it."""
import math
import numpy as np
import lib as L
from lib import *
from parts import *
from kit import kit
from carbody import *

def shape(P):
    """The skin of a car with a bonnet and a cabin."""
    front, rear, top, half, sh, sill = cur(P['front']), cur(P['rear']), cur(P['top']), cur(P['half']), cur(P['shoulder']), cur(P['sill']); ws, rw, roof, cab, belt = cur(P['ws']), cur(P['rw']), cur(P['roof']), cur(P['cab']), cur(P['belt']); W2 = P['W'] / 2; lean = P.get('lean', 0.34); tilt = cur(P['tilt']); (xf, xr), r = P['axles'], P['wheel']; ra = r + P.get('arch', 0.045)
    crown = cur(P['crown']); k = dict(corner=0.20, nose=0.07, edge=0.05, tail=0.12, join=0.028, pillar=0.085, roof=0.10, hem=0.05); k.update(P.get('k', {})); bow, bowr = P.get('bow', (0.09, 0.17)), P.get('bowr', (0.06, 0.10)); wb, rb = P.get('wsbow', 0.17), P.get('rwbow', 0.12); low = P.get('low', 0.030); crease = P.get('crease', 0.024); scallop = P.get('scallop', (0.013, 0.30, 0.10)); step = P.get('step', 0.0)
    def f(x, y, a):
        w, ys = half(x), sh(x); t = np.maximum(ys - y, 0); u = a / W2
        up = w - lean * (y - ys); dn = w - 0.075 * (ys - y) + step - low * np.clip(t / 0.5, 0, 2) ** 2; W = smin(up, dn, crease)
        mid = 1 / (1 + np.exp(-(x - (xr + ra + 0.10)) / 0.09)) / (1 + np.exp((x - (xf - ra - 0.10)) / 0.09)); W = W - scallop[0] * mid * bell(y - scallop[1] - (ys - 0.75) * 0.6, scallop[2]) * 1.0       # the hollow along the bottom of the doors
        for q in (xf, xr): d = np.hypot(x - q, y - r); W = W + P.get('flare', 0.016) * np.exp(-np.maximum(np.abs(d - ra - 0.012) - 0.012, 0) ** 2 / 0.0032) * (y > 0.02)
        side = (a - W) * 0.97; T = top(x) - crown(x) * u ** 2.4 - P.get('dome', 0.0) * 0; nose = (x - front(y) + bow[0] * u ** 2 + bow[1] * u ** 5) * 0.9; tail = (rear(y) + bowr[0] * u ** 2 + bowr[1] * u ** 6 - x) * 0.95
        B = smax(smax(nose, side, k['corner']), tail, k['tail']); B = smax(B, (y - T) * 0.96, k['edge'] + (k['nose'] - k['edge']) * np.clip((x - xf) / 0.4, 0, 1)); B = smax(B, sill(x) - y, k['hem'])
        h = np.maximum(y - belt(x), -0.12); wc = cab(x) - tilt(x) * h - 0.16 * h * np.abs(h); gs = (a - wc) * 0.92; v = a / 0.7
        G = smax(smax((x - ws(y) + wb * v ** 2.3) * P.get('wsn', 0.56), gs, k['pillar']), (rw(y) + rb * v ** 2.6 - x) * P.get('rwn', 0.62), k.get('cpillar', 0.10)); G = smax(G, y - (roof(x) - P.get('rcrown', 0.045) * (a / 0.55) ** 2.4), k['roof']); G = np.maximum(G, belt(x) - 0.14 - y); return smin(B, G, k['join'])
    bx = [(rear(0.5) - 0.02, 0.0, -W2), (front(0.45) + 0.02, P['H'], W2)]; return Skin(f, bx, (rear(0.5) + 0.62, front(0.45) - 0.72, P.get('eye', 0.56)))

HATCH = dict(W=1.72, H=1.45, axles=(1.175, -1.375), wheel=0.312, arch=0.040,
    front=[(0.10, 1.77), (0.17, 1.875), (0.25, 1.935), (0.38, 1.972), (0.50, 1.970), (0.60, 1.940), (0.68, 1.895), (0.76, 1.80), (0.84, 1.55)], rear=[(0.15, -1.86), (0.26, -1.935), (0.42, -1.972), (0.56, -1.968), (0.66, -1.930), (0.80, -1.912), (0.90, -1.885), (0.98, -1.835), (1.06, -1.73)],
    top=[(2.0, 0.66), (1.86, 0.725), (1.60, 0.805), (1.25, 0.868), (0.95, 0.915), (0.60, 0.95), (0.0, 0.965), (-0.8, 0.985), (-1.5, 1.01), (-2.0, 1.02)], crown=[(2.0, 0.05), (1.2, 0.062), (0.8, 0.05), (0, 0.03), (-2, 0.03)],
    half=[(2.0, 0.735), (1.7, 0.800), (1.35, 0.842), (0.95, 0.855), (0.3, 0.858), (-0.6, 0.858), (-1.1, 0.853), (-1.5, 0.832), (-1.8, 0.790), (-2.0, 0.745)], shoulder=[(2.0, 0.70), (1.4, 0.755), (0.8, 0.795), (0.0, 0.822), (-0.9, 0.852), (-1.5, 0.878), (-2.0, 0.895)],
    sill=[(2.0, 0.16), (1.4, 0.165), (0.8, 0.185), (0, 0.185), (-1.0, 0.19), (-1.5, 0.21), (-2.0, 0.24)], ws=[(0.80, 1.115), (0.92, 0.930), (1.10, 0.640), (1.25, 0.400), (1.36, 0.225), (1.44, 0.10)], rw=[(0.80, -1.780), (0.92, -1.850), (1.02, -1.828), (1.10, -1.785), (1.25, -1.690), (1.36, -1.610), (1.45, -1.54)],
    roof=[(0.9, 1.21), (0.55, 1.320), (0.25, 1.392), (-0.10, 1.437), (-0.45, 1.450), (-0.95, 1.434), (-1.40, 1.395), (-1.70, 1.358)], cab=[(1.2, 0.735), (0.8, 0.775), (0.2, 0.796), (-0.6, 0.796), (-1.2, 0.775), (-1.7, 0.725), (-2, 0.69)], belt=[(1.2, 0.90), (0.6, 0.925), (-0.3, 0.945), (-1.2, 0.975), (-1.8, 1.0)], tilt=[(1.0, 0.36), (0, 0.33), (-1.0, 0.33), (-1.8, 0.38)])

# ---------- the lines every car has ----------
def arc(c, r, a0, a1, n=7): return [(c[0] + r * math.cos(rad(a)), c[1] + r * math.sin(rad(a)), 0.0) for a in np.linspace(a0, a1, n)]
def nose_view(p): return np.stack([np.abs(p[:, 2]) - p[:, 0], p[:, 1]], 1)                                   # unrolled round the front corners: from the middle out and back along the flank
def tail_view(p): return np.stack([np.abs(p[:, 2]) + p[:, 0], p[:, 1]], 1)
def slope_view(a, b):
    """Flat on a sloping screen: across, and up along it from a (x, y) to b."""
    d = np.array([b[0] - a[0], b[1] - a[1]]); d /= np.linalg.norm(d); return lambda p: np.stack([p[:, 2], (p[:, 0] - a[0]) * d[0] + (p[:, 1] - a[1]) * d[1]], 1)
def both(name, P, view='xy', side=0.25, **kw):
    g = seen(P, view); return [Cut(f'{name}_{q}', (lambda s: lambda p: np.maximum(g(p), side - s * p[:, 2]))(sg), **kw) for q, sg in (('l', -1), ('r', 1))]
def mir(P): return [(a, b, *r) for a, b, *r in P] + [(-a, b, *r) for a, b, *r in P[::-1]]

def lines_of(P):
    """All the cuts in the skin, the ones that win first: glass and lamps, then lids and doors, then bumpers; and last the lines between two finishes."""
    (xf, xr), r = P['axles'], P['wheel']; ra = r + P['arch']; X = P['lines']; c = []; hi = L.Q
    glass = dict(gap=0.007, roll=0.0016, deep=0.005)
    for n, o, rr in X['windows']: c += both(n, outline(o, rr), **glass)
    a, b = X['screen_axis']; c.append(Cut('windscreen', seen(outline(mir(X['screen']), 0.05), slope_view(a, b), lambda p: -p[:, 0] + X.get('screen_gate', -0.05)), **glass))
    if len(X.get('back', ())) > 1: a, b = X['back_axis']; c.append(Cut('backlight', seen(outline(mir(X['back']), 0.05), slope_view(a, b), lambda p: p[:, 0] + X.get('back_gate', 0.7)), **glass))
    lamp = dict(gap=0.0045, roll=0.002, deep=0.012); q = both('lamp', outline(X['lamp'], 0.018), nose_view, 0.1, **lamp) + both('tail', outline(X['tail'], 0.018), tail_view, 0.1, **lamp)
    for k, u in enumerate(q): u.g = (lambda g, sg: lambda p: np.maximum(g(p), 0.6 - sg * p[:, 0]))(u.g, 1 if k < 2 else -1)
    c += q
    for n, o, rr in X.get('mouths', []): c.append(Cut(n, seen(outline(mir(o), rr), 'zy', lambda p: 0.6 - p[:, 0]), gap=0, roll=0.005, deep=0.045))
    for n, q in (('arch_f', xf), ('arch_b', xr)): t = np.linspace(0, 2 * math.pi, 73)[:-1]; o = np.stack([q + ra * np.cos(t), r + ra * np.sin(t)], 1); c += both(n, o, 'xy', 0.42, gap=0, roll=0.004, deep=0.05)
    c.append(Cut('bonnet', seen(outline(mir(X['bonnet'])[::1], 0.06), lambda p: p[:, [2, 0]], lambda p: X.get('bonnet_low', 0.60) - p[:, 1])))
    for n, o, rr in X['doors']: c += both(n, outline(o, rr))
    for n, o in X.get('gates', []): c.append(Cut(n, seen(outline(o, 0.03), 'zy', lambda p: p[:, 0] + P['L_end'])))
    if 'bed' in X: c.append(Cut('bed_hole', seen(outline(mir(X['bed']), 0.02), lambda p: p[:, [2, 0]], lambda p: 1.0 - p[:, 1]), gap=0, roll=0.006, deep=0.06))
    if 'gate' in X: c.append(Cut('gate', seen(outline(mir(X['gate']), 0.05), 'zy', X['gate_gate'])))
    if 'boot' in X: c.append(Cut('boot', seen(outline(mir(X['boot']), 0.05), lambda p: p[:, [2, 0]], lambda p: X['boot_low'] - p[:, 1])))
    if X.get('flap') and X['flap'][2]: fx, fy, fr = X['flap']; t = np.linspace(0, 2 * math.pi, 41)[:-1]; o = np.stack([fx + fr * np.cos(t), fy + fr * np.sin(t)], 1); c.append(both('flap', o)[1])
    if 'bed' in X: c.insert(-1 if X.get('flap') else len(c), Cut('bed_side', lambda p: np.maximum(p[:, 0] + 1.03, 0.36 - p[:, 1]), gap=0.012, roll=0.004)); c.append(c.pop(-1))
    c.append(Cut('bumper_f', seen(outline(X['bumper_f'], 0.03), 'xy'))); c.append(Cut('bumper_b', seen(outline(X['bumper_b'], 0.03), 'xy')))
    for n, o, rr in X.get('marks', []): c.append(Cut(n, seen(outline(o, rr), 'xy'), mark=True))
    for n, o, rr in X.get('nose_marks', []): c.append(Cut(n, seen(outline(mir(o), rr), 'zy', lambda p: 0.6 - p[:, 0]), mark=True))
    for n, o, rr in X.get('tail_marks', []): c.append(Cut(n, seen(outline(mir(o), rr), 'zy', lambda p: 0.6 + p[:, 0]), mark=True))
    for n, o, rr in X.get('top_marks', []): c.append(Cut(n, seen(outline(mir(o), rr), lambda p: p[:, [2, 0]], lambda p: 0.6 - p[:, 1]), mark=True))
    if not hi:
        for q in c: q.gap = max(q.gap, 0.006) if q.gap else 0; q.near = 0.3; q.true = 0.004; q.roll = 0
    return c

HATCH['lines'] = dict(
    windows=[('glass_f', [(0.605, 0.975, 0.012), (0.010, 1.306, 0.06), (-0.150, 1.330, 0.02), (-0.160, 0.990, 0.012)], 0.02), ('glass_b', [(-0.262, 0.992, 0.012), (-0.252, 1.339, 0.02), (-0.86, 1.320, 0.07), (-1.125, 1.165, 0.06), (-1.100, 1.018, 0.02)], 0.02)],
    screen_axis=((0.92, 0.930), (0.225, 1.36)), screen=[(0.70, 0.035, 0.03), (0.545, 0.735, 0.06)], back_axis=((-1.862, 0.95), (-1.61, 1.36)), back=[(0.64, 0.045, 0.05), (0.525, 0.385, 0.05)], back_gate=1.3,
    lamp=[(-1.50, 0.615), (-1.50, 0.668), (-1.15, 0.700), (-0.72, 0.762, 0.008), (-0.86, 0.672), (-1.20, 0.618)], tail=[(-1.42, 0.800), (-1.42, 0.880), (-1.05, 0.905), (-0.745, 0.925, 0.02), (-0.80, 0.80), (-1.05, 0.765)],
    mouths=[('grille', [(0.40, 0.608), (0.43, 0.660)], 0.02), ('intake', [(0.60, 0.255), (0.50, 0.420)], 0.035)],
    bonnet=[(0.25, 1.690, 0.8), (0.60, 1.640, 0.09), (0.735, 1.20, 0.3), (0.752, 0.86, 0.03), (0.35, 0.945, 0.3)],
    doors=[('door_f', [(0.835, 0.262, 0.05), (0.862, 0.56, 0.2), (0.800, 0.90, 0.10), (0.665, 0.985, 0.05), (0.040, 1.346, 0.09), (-0.200, 1.378, 0.012), (-0.212, 0.262, 0.03)], 0.03), ('door_b', [(-0.218, 0.262, 0.03), (-0.206, 1.378, 0.012), (-0.885, 1.360, 0.09), (-1.180, 1.195, 0.08), (-1.195, 0.93, 0.10)] + arc((-1.375, 0.312), 0.410, 66, 12, 6) + [(-0.965, 0.262, 0.03)], 0.03)],
    gate=[(0.56, 0.612, 0.06), (0.695, 0.70, 0.08), (0.705, 0.96, 0.10), (0.585, 1.378, 0.05)], gate_gate=lambda p: p[:, 0] + 1.50, flap=(-1.44, 0.79, 0.078),
    bumper_f=[(1.500, 0.05), (2.3, 0.05), (2.3, 0.95), (1.595, 0.95, 0.01), (1.590, 0.72, 0.02), (1.44, 0.635)], bumper_b=[(-1.70, 0.05), (-2.3, 0.05), (-2.3, 0.612), (-1.90, 0.622), (-1.66, 0.655)],
    marks=[('frame', [(0.70, 0.957, 0.01), (0.655, 0.992, 0.02), (0.037, 1.348, 0.08), (-0.200, 1.381, 0.1), (-0.885, 1.363, 0.09), (-1.183, 1.197, 0.06), (-1.198, 0.999, 0.01)], 0.05), ('skirt', [(-2.4, 0.0), (2.4, 0.0), (2.4, 0.232), (0.8, 0.246), (-0.9, 0.246), (-2.4, 0.33)], 0.02)],
    top_marks=[('cowl', [(0.72, 0.60, 0.02), (0.72, 0.853, 0.02), (0.35, 0.94, 0.3)], 0.02)])

# ---------- what goes on and in it ----------
def letters(t, h, thick=0.0016):
    """Raised letters standing on y = 0, their middle at x = 0, facing +z."""
    if not L.Q: return None
    from matplotlib.textpath import TextPath
    from matplotlib.font_manager import FontProperties
    import shapely.geometry as G
    from shapely.ops import unary_union
    T = TextPath((0, 0), t, size=h * 1.37, prop=FontProperties(family='DejaVu Sans', weight='bold')); P = [G.Polygon(q) for q in T.to_polygons() if len(q) > 3]; P.sort(key=lambda q: -q.area); solid = []
    for q in P:
        q = q.buffer(0); k = next((i for i, x in enumerate(solid) if x.contains(q.representative_point())), None)
        if k is None: solid.append(q)
        else: solid[k] = solid[k].difference(q)
    w = T.get_extents(); m = []
    for q in solid:
        for g in (q.geoms if hasattr(q, 'geoms') else [q]): m.append(plate(np.array(g.exterior.simplify(h * 0.004).coords)[:-1], thick, [np.array(i.simplify(h * 0.004).coords)[:-1] for i in g.interiors], 0.0003, axis='z'))
    return merge(m).move(-(w.x0 + w.x1) / 2, 0, thick / 2)

def sector(a0, a1, r0, r1, c=0.012, w0=None, w1=None):
    """A window between two spokes: from angle a0 to a1, from radius r0 to r1, its corners rounded; w0, w1: how much narrower it is near the hub and at the rim (radians)."""
    w0, w1 = w0 or 0, w1 or 0; k = seg(6, 2); out = [(r1 * math.cos(a), r1 * math.sin(a), c if i in (0, k) else 0) for i, a in enumerate(np.linspace(a0 + w1, a1 - w1, k + 1))]; inn = [(r0 * math.cos(a), r0 * math.sin(a), c * 0.8 if i in (0, 2) else 0) for i, a in enumerate(np.linspace(a1 - w0, a0 + w0, 3))]; q = L.Q; o = outline(out + inn, c, 5 if q else 1); return o

def wheel(P, name, style='twin', cap='gloss_black'):
    """Tyre, rim, brake: its axle along z at the middle of the tyre, its outer face towards +z."""
    r, w = P['wheel'], P.get('tyre', 0.205); hw = w / 2; rr = P.get('rim', r - 0.105); K, out = P['K'], None; m = K.p(name, 'rubber', P.get('wheel_kg', 18.0)); g = 0.0065; d = 0.007 if L.Q else 0
    tread = [(r, 0.0)]; half = [(r, hw * 0.10), (r - d, hw * 0.10), (r - d, hw * 0.10 + g), (r, hw * 0.10 + g), (r - 0.0008, hw * 0.44), (r - d, hw * 0.44), (r - d, hw * 0.44 + g), (r - 0.001, hw * 0.44 + g), (r - 0.0045, hw * 0.74)] if L.Q else [(r - 0.002, hw * 0.6)]
    wall = [(r - 0.013, hw * 0.88), (r - 0.026, hw * 0.955), (r - 0.045, hw * 1.0), ((r + rr) / 2, hw * 1.02), (rr + 0.026, hw * 0.985), (rr + 0.013, hw * 0.92), (rr + 0.006, hw * 0.90), (rr - 0.002, hw * 0.86)] if L.Q else [(r - 0.022, hw * 0.95), ((r + rr) / 2, hw * 1.02), (rr, hw * 0.86)]
    pr = [(a, -b) for a, b in wall[::-1] + half[::-1]] + tread[:0] + half + wall; t = lathe(pr, 84 if L.Q else 26, 40); m.add(t.rot('x', 90), 'tyre', cyl(r, w * 0.96, n=18, bevel=0.02, along='z'))
    if L.Q:
        n = 62; lug = box((0.0165, 0.0080, hw * 0.36), 0, 0); q_ = r - 0.0078 + P.get('lug', 0.0); m.add(L.scatter(lug, [((q_ * math.cos(a), q_ * math.sin(a), sg * hw * 0.80), rotation((0, 0, 1), math.degrees(a) - 90 + 0) @ rotation((1, 0, 0), sg * 20) @ rotation((0, 1, 0), sg * 14)) for i in range(n) for sg in (-1, 1) for a in [2 * math.pi * (i + (0.5 if sg > 0 else 0)) / n]]), 'tyre', False)
        for q in (0.5,): a = np.linspace(0, 2 * math.pi, 73)[:-1]; m.add(tube(np.stack([(rr + 0.030) * np.cos(a), (rr + 0.030) * np.sin(a), 0 * a + hw * 0.985], 1), 0.0012, 5, closed=True), 'tyre', False)
    # the rim: a barrel, and a face cut out between its spokes and dished
    lip = rr + 0.004; m.add(lathe([(rr - 0.016, -hw * 0.90), (lip, -hw * 0.92), (lip, -hw * 0.86), (rr - 0.012, -hw * 0.80), (rr - 0.024, -hw * 0.30), (rr - 0.020, hw * 0.45), (rr - 0.010, hw * 0.80), (rr - 0.004, hw * 0.93), (lip - 0.002, hw * 0.955), (lip, hw * 0.93), (lip, hw * 0.86), (rr - 0.004, hw * 0.80), (rr - 0.014, hw * 0.45), (rr - 0.018, -hw * 0.30), (rr - 0.006, -hw * 0.80)] if L.Q else [(rr - 0.02, -hw * 0.9), (rr - 0.02, hw * 0.7), (rr, hw * 0.93), (lip, hw * 0.86)], 72 if L.Q else 24, 28).rot('x', 90), 'rim', False)
    R = rr - 0.006; hub = 0.062; n = P.get('spokes', 5); holes = []
    for i in range(n):
        a = 2 * math.pi * i / n + math.pi / 2; s_ = 2 * math.pi / n
        if style == 'twin': holes += [sector(a - 0.115, a + 0.115, hub + 0.045, R - 0.020, 0.008, 0.055, 0.012), sector(a + 0.215, a + s_ - 0.215, hub + 0.022, R - 0.018, 0.016, 0.10, -0.02)]
        elif style == 'five': holes += [sector(a + 0.16, a + s_ - 0.16, hub + 0.020, R - 0.018, 0.018, 0.10, -0.03)]
        elif style == 'steel': holes += [sector(a + 0.20, a + s_ - 0.20, hub + 0.060, R - 0.045, 0.014, 0.02, 0.0)]
        else: holes += [sector(a + 0.075, a + s_ - 0.075, hub + 0.030, R - 0.017, 0.012, 0.09, -0.01)]
    disc = plate(circle(R, 72 if L.Q else 20), 0.022, holes, 0.0045 if L.Q else 0, axis='z'); dish = P.get('dish', 0.020); z0 = hw * 0.80 - 0.012
    def bend(p): q = np.hypot(p[..., 0], p[..., 1]) / R; o = p.copy(); o[..., 2] = p[..., 2] * (1.25 - 0.45 * q) + z0 - dish * (1 - q ** 2) + 0.010 * bell(q, 0.30); return o
    m.add(disc.bend(bend), 'rim' if style != 'steel' else 'grey_metal', False); zc = z0 - dish + 0.010 + 0.0137; m.add(lathe([(0, 0.010), (0.024, 0.009), (0.029, 0.005), (0.030, -0.004)], 32).rot('x', 90).move(0, 0, zc), 'rim', False)
    if L.Q:
        m.add(lathe([(0, 0.0112), (0.017, 0.0104), (0.0185, 0.009)], 28).rot('x', 90).move(0, 0, zc), cap, False)
        for i in range(5): a = 2 * math.pi * (i + 0.5) / 5 + math.pi / 2; m.add(merge(cyl(0.0105, 0.012, n=6, bevel=0.0015, along='z').move(0.046 * math.cos(a), 0.046 * math.sin(a), zc - 0.006), cyl(0.0068, 0.004, n=14, bevel=0.0012, along='z').move(0.046 * math.cos(a), 0.046 * math.sin(a), zc + 0.001)), 'steel_dark', False)
    br = min(0.148, rr - 0.045); m.add(lathe([(0.055, -0.004), (br, -0.004), (br, 0.004), (0.060, 0.004), (0.058, 0.020), (0, 0.020)] if L.Q else [(0.05, 0), (br, 0), (br, 0.006), (0, 0.006)], 56 if L.Q else 14).rot('x', 90).move(0, 0, 0.010), 'brushed', False)
    if L.Q:
        c = merge(box((0.115, 0.052, 0.062), 0.010, 3), box((0.075, 0.020, 0.066), 0.006, 2).move(0, 0.022, 0)); m.add(c.rot('z', -72).move(br * 0.86 * math.cos(rad(18)), br * 0.86 * math.sin(rad(18)), 0.012), P.get('caliper', 'steel_dark'), False)
    return m
def circle(r, n): a = np.linspace(0, 2 * math.pi, n + 1)[:-1]; return np.stack([r * np.cos(a), r * np.sin(a)], 1)

def place(piece, at, turn=None):
    """Sets everything a piece is made of at a place, turned."""
    f = lambda m: (m.rot(*turn) if turn else m).move(*at); piece.parts = [(f(m), a, h if not isinstance(h, Mesh) else f(h)) for m, a, h in piece.parts]; return piece

def seat(cloth='seat_dark', w=0.50, back=0.60, rake=-20, head=True, side='plastic_black'):
    """A car seat facing +x, its cushion's front edge at x = 0.25, its foot at y = 0."""
    hi = L.Q; n = 3 if hi else 1; soft = lambda d, r: box(d, r, n, (2, 1, 2) if hi else (1, 1, 1)).bend(lambda p: p * (1 + 0.10 * (1 - np.clip(np.abs(p[:, [1, 2, 0]] / (np.array(d)[[1, 2, 0]] / 2)), 0, 1) ** 2) * (1 - np.clip(np.abs(p[:, [2, 0, 1]] / (np.array(d)[[2, 0, 1]] / 2)), 0, 1) ** 2)))
    m = [(soft((0.50, 0.13, w * 0.66), 0.035).move(0, 0.235, 0), cloth)]; m += [(soft((0.48, 0.17, w * 0.20), 0.045).rot('x', -s * 12).move(0, 0.245, s * w * 0.41), cloth) for s in (-1, 1)]
    b = [(soft((0.11, back, w * 0.62), 0.035).move(0, back / 2, 0), cloth)] + [(soft((0.16, back * 0.86, w * 0.19), 0.045).rot('y', s * 14).move(0.022, back * 0.43, s * w * 0.40), cloth) for s in (-1, 1)] + [(box((0.05, back * 0.9, w * 0.86), 0.02, 1).move(-0.055, back * 0.47, 0), side)]
    if head: b += [(soft((0.10, 0.17, 0.25), 0.04).move(0.012, back + 0.125, 0), cloth)] + ([(cyl(0.006, 0.12, n=12).move(0, back + 0.03, s * 0.06), 'chrome') for s in (-1, 1)] if hi else [])
    m += [(q.rot('z', -rake).move(-0.235, 0.27, 0), f) for q, f in b]; m.append((box((0.42, 0.10, w * 0.80), 0.01, 1).move(-0.02, 0.10, 0), side)); return m

class Car:
    """One vehicle in the making: its skin cut into panels, and helpers that find places on it."""
    def __init__(s, K, P, shape_=shape):
        hi = L.Q; s.K, s.P = K, dict(P, K=K); s.skin = shape_(P); n = Net(s.skin, 0.10 if hi else 0.20); n.lines(lines_of(P)); n.refine(*((9, 0.012, 0.13) if hi else (26, 0.06, 0.4))); s.pan = n.panels(bool(hi)); s.paint = P['paint']; s.made = {}
    def flank(s, x, y, off=0.0, sg=1): p = s.skin.side(x, y); n = s.skin.normal(p); p = p + n * off; p[:, 2] *= sg; return p
    def nose(s, u, y, tail=False):
        """The place of the front (or the tail) where the unrolled view has (u, y)."""
        sx = -1 if tail else 1; e = s.skin.spine[0 if tail else 1]; t = np.linspace(0, math.pi * 0.62, 90); a = np.tile((e - 0.35 * sx, y, 0.0), (90, 1)); b = a + np.stack([sx * np.cos(t), 0 * t, np.sin(t)], 1) * 3; p = s.skin.ray(a, b); q = p[:, 2] - sx * p[:, 0]; o = np.argsort(q); k = np.array([np.interp(u, q[o], p[o, i]) for i in range(3)]); return s.skin.onto(k[None], 3)[0]
    def nose_path(s, pts, off, tail=False): p = np.array([s.nose(u, y, tail) for u, y in pts]); return p + s.skin.normal(p) * off
    def face(s, y, zw, off, n=24, tail=False): z = np.linspace(-zw, zw, seg(n, 5) + 1); p = s.skin.ahead(y, z, -1 if tail else 1); return p + s.skin.normal(p) * off
    def piece(s, name, key, mass, split=1): q = s.K.p(name, key, mass, split); s.made[name] = q; return q
    def panel(s, piece, name, fin, deep=0.014, marks=()):
        """Puts a panel on a piece. marks: (line, finish) for what lies inside a line."""
        if name not in s.pan: return
        p = s.pan[name]; rest = np.ones(len(p.t), bool)
        for ln, f2 in marks: w = p.inside(ln) & rest; rest &= ~w; w.any() and piece.add(p.mesh(None, w), f2, None if w.sum() > 0.5 * len(w) else False)
        m = Panel(p.p, p.n, p.t, p.base, p.out, p.a, p.cuts, p.k); piece.add(m.mesh(None, rest), fin); 
        if deep and L.Q: e = p.mesh(deep); k = len(p.p); f = e.t[(e.t >= k).all(1)]; piece.add(Mesh(e.p, e.n, e.uv, f) if len(f) else None, fin, False)
    def lining(s, d=0.028, holes=('glass', 'windscreen', 'backlight', 'arch', 'grille', 'intake', 'lamp', 'tail')):
        """The dark inside of the shell, seen through the gaps from outside and through the windows from within."""
        cuts = [Cut(c.name, c.g, gap=0, roll=0, near=0.3, true=0.004) for c in lines_of(s.P) if any(c.name.startswith(h) for h in holes) and not c.mark]; n = Net(s.skin, 0.16 if L.Q else 0.3); n.lines(cuts); n.refine(18 if L.Q else 34, 0.05, 0.25 if L.Q else 0.5); b = n.panels(False)['body']; m = Mesh(b.p - b.base * d, b.base, b.p[:, :2], b.t); return m

def car(K, P, shape_=shape):
    c = Car(K, P, shape_); X = P['lines']; hi = L.Q; W2 = P['W'] / 2; paint = P['paint']; (xf, xr), r = P['axles'], P['wheel']; ra = r + P['arch']; kg = P['kg']; dark = 'trim_dark'; blk = 'gloss_black'; clad = P.get('clad', 'plastic_black')
    # ---- the shell: skin, lining, floor, arches
    b = c.piece('shell', 'steel', kg['shell']); c.panel(b, 'body', paint, 0.016, [('cowl', clad), ('frame', blk)] + ([('skirt', clad)] if P.get('skirt') else [])); c.panel(b, 'flap_r', paint, 0.008); m = c.lining(); b.add(m, dark, False); b.add(Mesh(m.p, -m.n, m.uv, m.t[:, ::-1]), P.get('headlining', 'cabin_grey'), False)
    ho = P['H']; hy = lambda x: float(c.skin.side(x, 0.55)[0][2]); y0 = float(cur(P['sill'])(0.0)); yb = float(cur(P['belt'])(-0.4)); x0, x1 = c.skin.box[0][0], c.skin.box[1][0]
    b.bulk = [box((x1 - 0.62 - (xf - 0.15), 0.42, W2 * 1.55), 0, 0).move((x1 - 0.62 + xf - 0.15) / 2, 0.50, 0), box((xf - xr - 2 * ra + 0.10, yb - y0 - 0.25, W2 * 1.80), 0, 0).move((xf + xr) / 2, (yb + y0) / 2 - 0.10, 0), box((xr + ra - x0 - 0.35, 0.50, W2 * 1.50), 0, 0).move((xr + ra + x0 + 0.35) / 2, 0.55, 0), box((P['roof_len'][0] - P['roof_len'][1], 0.05, W2 * 1.15), 0, 0).move(sum(P['roof_len']) / 2, ho - 0.055, 0)]
    b.add(box((xf - xr - 2 * ra + 0.25, 0.05, W2 * 1.72), 0.01, 1).move((xf + xr) / 2, y0 + 0.035, 0), 'carpet', False); b.add(box((x1 - x0 - 0.65, 0.03, W2 * 1.35), 0.01, 1).move((x0 + x1) / 2, y0 + 0.015, 0), 'plastic_black', False)
    zo = W2 - 0.05
    for q in (xf, xr):
        for sg in (-1, 1):
            t = np.linspace(rad(-14), rad(194), seg(28, 9) + 1); zi = W2 - 0.36; row = [[(q + (ra + 0.006) * math.cos(a), r + (ra + 0.006) * math.sin(a), sg * z) for a in t] for z in (zi, zo - 0.02)]; g = grid(row); ctr = np.array((q, r, 0)); g = g if ((ctr - g.p) * (1, 1, 0) * g.n).sum(1).mean() > 0 else Mesh(g.p, -g.n, g.uv, g.t); b.add(L.fix(g), 'plastic_black', False)
            pts = np.array([(q + (ra + 0.006) * math.cos(a), r + (ra + 0.006) * math.sin(a)) for a in t]); b.add(L.fix(Mesh(np.vstack([[(q, r, sg * zi)], np.column_stack([pts, np.full(len(pts), sg * zi)])]), np.tile((0, 0, sg), (len(pts) + 1, 1)), np.zeros((len(pts) + 1, 2)), np.array([(0, i + 1, i + 2) for i in range(len(pts) - 1)]))), 'plastic_black', False)
        b.add(cyl(0.032, 2 * W2 - 0.36, n=16, along='z').move(q, r, 0), 'steel_dark', False)
    # ---- the cabin: dashboard, wheel, seats
    cab = P['cabin']; xd, yd = cab['dash']; wd = cab.get('width', 1.30); D = merge(box((0.46, 0.16, wd), 0.05, 4).rot('z', -8).move(xd + 0.05, yd - 0.05, 0), box((0.24, 0.24, wd * 0.98), 0.05, 3).move(xd + 0.10, yd - 0.22, 0)); b.add(D, 'dash', False); b.add(box((0.055, 0.05, 0.34), 0.018, 3).move(xd - 0.10, yd + 0.048, -cab['drive']), 'dash', False); b.add(box((0.012, 0.150, 0.27), 0.004, 2).rot('z', 12).move(xd - 0.17, yd + 0.055, 0), 'screen_dark', False); b.add(box((0.010, 0.085, 0.26), 0.003, 1).rot('z', 18).move(xd - 0.13, yd + 0.052, -cab['drive']), 'screen_dark', False)
    if hi:
        b.add(merge([box((0.012, 0.045, 0.13), 0.003, 1).rot('z', 4).move(xd - 0.178, yd - 0.05, z) for z in (-wd / 2 + 0.10, -0.075, 0.075, wd / 2 - 0.10)]), 'plastic_black', False); b.add(box((0.62, 0.16, 0.19), 0.03, 3).move(xd - 0.42, y0 + 0.17, 0), 'dash', False); b.add(cyl(0.018, 0.10, 0.024, n=20, bevel=0.01).rot('z', 12).move(xd - 0.36, y0 + 0.30, 0), 'plastic_black', False); b.add(tube([(xd - 0.36, y0 + 0.24, 0), (xd - 0.36, y0 + 0.30, 0)], 0.02, 12), 'leather_black', False)
    zd = -cab['drive']; a = np.linspace(0, 2 * math.pi, seg(48, 14) + 1)[:-1]; sw = [(tube(np.stack([0 * a, 0.182 * np.sin(a), 0.182 * np.cos(a)], 1), 0.0155, 12, closed=True), 'leather_black'), (merge(ball(0.062, 22, (0.45, 1, 1.15)), box((0.018, 0.034, 0.33), 0.006, 2), box((0.018, 0.17, 0.034), 0.006, 2).move(0, -0.085, 0)), 'plastic_black')]
    for m, f in sw: b.add(m.rot('z', 24).move(xd - 0.30, yd - 0.055, zd), f, False)
    b.add(cyl(0.030, 0.26, n=14, along='x').rot('z', -24).move(xd - 0.17, yd - 0.10, zd), 'plastic_black', False)
    for x, z, kw in cab['seats']:
        for m, f in seat(cab.get('cloth', 'seat_dark'), **kw): b.add(m.move(x, y0 + cab.get('floor', 0.06), z), f, False)
    # ---- glass
    for n in ('windscreen', 'backlight'):
        if n in c.pan: q = c.piece(n, 'float' if n == 'windscreen' else 'glass', kg[n]); c.panel(q, n, 'car_glass', 0.005); K.join(b if n == 'windscreen' or 'gate' not in c.pan else 'gate', q, 5200, 5200, reach=0.05)
    # ---- doors with their glass, handles and mirrors
    for n, _, _ in X['doors']:
        for s_, sg in (('l', -1), ('r', 1)):
            d = c.piece(f'{n}_{s_}', 'steel', kg['door']); c.panel(d, f'{n}_{s_}', paint, 0.018, [('frame', blk)] + ([('skirt', clad)] if P.get('skirt') else [])); gate_x = X['doors'][0 if n == 'door_f' else -1]
            K.join(b, d, 9000, 9500, reach=0.05); hx, hyy = X['handles'][n]; p = c.flank([hx], [hyy], 0.0, sg)[0]; nn = c.skin.normal(c.flank([hx], [hyy]))[0]; tilt_ = math.degrees(math.atan2(nn[1], nn[2]))
            if hi: cup = plate(circle(0.036, 36) * (1.45, 0.62), 0.0016, bevel=0.0006, axis='z').rot('x', -tilt_); d.add((cup if sg > 0 else cup.mirror('z')).move(*(p + nn * (1, 1, sg) * 0.0004)), blk, False)
            h = box((0.185, 0.026, 0.014), 0.0065, 3).rot('x', -tilt_).move(0, 0, 0.026); h = h if sg > 0 else h.mirror('z'); d.add(h.move(*p), P.get('handle', paint), False); d.add(merge([(lambda q: q if sg > 0 else q.mirror('z'))(box((0.018, 0.016, 0.026), 0.003, 1).move(x, 0, 0.012)) for x in (-0.078, 0.078)]).move(*p), blk, False)
            for w, _, _ in X['windows']:
                if X['window_of'].get(w) == n: g = c.piece(f'{w}_{s_}', 'glass', kg['pane']); c.panel(g, f'{w}_{s_}', 'car_glass', 0.005); K.join(d, g, 900, 900, reach=0.05)
            if n == 'door_f':
                mx, my, mz = X['mirror']; mm = c.piece(f'mirror_{s_}', 'pvc', 1.1); q = box((0.115, 0.125, 0.205), 0.048, 5); f = lambda p: np.stack([p[:, 0] * (1 - 0.9 * p[:, 2]) + 0.035 * np.clip(p[:, 2] / 0.1, -1, 1), p[:, 1] * (1 - 1.1 * p[:, 2]), p[:, 2]], 1); q = q.bend(f); arm = tube(curve([(0.045, -0.075, -0.16), (0.03, -0.062, -0.10), (0.0, -0.045, -0.04)], 8), 0.017, 14); face = plate(poly_round([(-0.066, -0.040), (0.064, -0.034), (0.064, 0.034), (-0.066, 0.041)], 0.024, 5), 0.003, bevel=0.0008, axis='x').move(-0.0565, 0.0, 0.0)
                for g_, fn in ((q, paint), (arm, blk), (face, 'mirror')): g_ = g_ if sg > 0 else g_.mirror('z'); mm.add(g_.move(mx, my, sg * mz), fn, None if fn == paint else False)
                if hi: ind = box((0.010, 0.012, 0.10), 0.004, 2).rot('y', -14).move(0.055, 0.004, 0.020); mm.add((ind if sg > 0 else ind.mirror('z')).move(mx, my, sg * mz), 'amber', False)
                K.join(d, mm, 420, 420, reach=0.05)
        if hi and n == 'door_f':
            for sg in (-1, 1): bx = np.linspace(*X['belt_trim'], 40); by = cur(X['belt_y'])(bx); b.add(tube(c.flank(bx, by, 0.0015, sg), 0.0034, 6), P.get('trim', 'chrome'), False)
    # ---- lids
    q = c.piece('bonnet', 'steel', kg['bonnet']); c.panel(q, 'bonnet', paint, 0.02, [('cowl', clad)]); K.join(b, q, 5200, 7000, reach=0.05)
    for n in ('gate', 'boot'):
        if n in c.pan: q = c.piece(n, 'steel', kg['gate']); c.panel(q, n, paint, 0.02); K.join(b, q, 5000, 6000, reach=0.05)
    # ---- bumpers, with the mouths in the front one
    f = c.piece('bumper_f', 'pvc', kg['bumper']); c.panel(f, 'bumper_f', paint, 0.02, [('lip', clad)] if any(m[0] == 'lip' for m in X.get('nose_marks', [])) else ([('skirt', clad)])); K.join(b, f, 2300, 3000, reach=0.05); e = c.piece('bumper_b', 'pvc', kg['bumper'] * 0.9); c.panel(e, 'bumper_b', paint, 0.02, [('valance', clad)] if any(m[0] == 'valance' for m in X.get('tail_marks', [])) else [('skirt', clad)]); K.join(b, e, 2300, 3000, reach=0.05)
    for n, o, rr in X.get('mouths', []):
        if n not in c.pan: continue
        g = c.pan[n]; f.add(Mesh(g.p - g.base * 0.05, g.base, g.p[:, :2], g.t), 'black_board', False); ys = [p[1] for p in o]; lo, hi_ = min(ys), max(ys)
        for y in np.linspace(lo, hi_, X.get('slats', {}).get(n, 3) + 2)[1:-1]: zw = np.interp(y, [lo, hi_], [o[0][0], o[-1][0]]) - 0.008; f.add(tube(c.face(y, zw, -0.018), X.get('slat_r', 0.005), 8), P.get('grille', blk), False)
        if hi and n in X.get('mesh', ()): f.add(merge([tube(np.vstack([c.skin.ahead(np.linspace(lo + 0.004, hi_ - 0.004, 5), z)]) - (0.026, 0, 0), 0.0024, 5, cap=False) for z in np.arange(-o[0][0] + 0.03, o[0][0] - 0.02, 0.026)]), blk, False)
    # ---- lamps
    for s_, sg in (('l', -1), ('r', 1)):
        side = (lambda m: m if sg > 0 else m.mirror('z')); n = c.piece(f'lamp_{s_}', 'acrylic', 2.4); pn = c.pan[f'lamp_{s_}']; n.add(pn.mesh(0.004 if hi else None), 'clear_lens'); n.add(Mesh(pn.p - pn.base * 0.042, pn.base, pn.p[:, :2], pn.t), blk, False); K.join(b, n, 700, 700, reach=0.06)
        if hi: w = pn.mesh(0.046); k = len(pn.p); q = w.t[(w.t >= k).all(1)]; n.add(L.fix(Mesh(w.p, -w.n, w.uv, q)), blk, False)
        for u, y, rr in X['beams']: p = c.nose(u, y); nn = c.skin.normal(p[None])[0]; q = p - nn * 0.030; q[2] *= 1; m1 = lathe([(rr * 0.80, -0.020), (rr, 0.004), (rr * 1.10, 0.007), (rr * 1.10, 0.0), (rr * 1.02, -0.020)], 36).rot('z', -90); m2 = lathe([(0, 0.012), (rr * 0.4, 0.0105), (rr * 0.74, 0.004), (rr * 0.82, -0.004)], 32, 60).rot('z', -90); n.add(side(m1.move(*q)), 'chrome', False); n.add(side(m2.move(*q)), 'beam', False)
        n.add(side(tube(c.nose_path(X['drl'], -0.010), X.get('drl_r', 0.0052), 8)), 'drl', False); t = c.piece(f'tail_{s_}', 'acrylic', 1.4); pn = c.pan[f'tail_{s_}']; t.add(pn.mesh(0.004 if hi else None), 'red_lens'); t.add(Mesh(pn.p - pn.base * 0.030, pn.base, pn.p[:, :2], pn.t), 'tail_house', False); K.join(b, t, 700, 700, reach=0.06)
        for path in X['tail_lines']: t.add(side(tube(c.nose_path(path, -0.006, True), 0.0045, 7)), 'tail_glow', False)
    # ---- small things
    if hi:
        a, d = X['screen_axis']; sl = np.array([d[0] - a[0], d[1] - a[1]]); sl /= np.linalg.norm(sl)
        for z0, z1, ln in X['wipers']:                                              # an arm and its blade, lying at the foot of the screen
            t = np.linspace(0, 1, 14); z = z0 + (z1 - z0) * t; up = 0.03 + ln * t; pp = c.skin.ray(np.stack([np.full(14, 0.3), np.full(14, 0.62), z], 1), np.stack([a[0] + sl[0] * up + 0.60, a[1] + sl[1] * up + 0.60, z], 1)); nn = c.skin.normal(pp); b.add(tube(pp + nn * 0.010, 0.0035, 6), 'plastic_black', False); b.add(tube(pp[::3] + nn[::3] * 0.022, np.linspace(0.008, 0.004, len(pp[::3])), 8), 'plastic_black', False)
        fx = X.get('fin')
        if fx: p = c.skin.above(fx, 0.0)[0]; fin = plate(poly_round([(-0.075, 0.0), (0.075, 0.0), (-0.030, 0.052), (-0.062, 0.050)], 0.012, 5), 0.030, bevel=0.011, axis='z').bend(lambda q: np.stack([q[:, 0], q[:, 1], q[:, 2] * (1 - 11 * np.clip(q[:, 1], 0, 0.06))], 1)); b.add(fin.move(*(p - (0, 0.003, 0))), paint, False)
        bx, by = X['badge']; p = c.skin.ahead(by, 0.0)[0]; nn = c.skin.normal(p[None])[0]; tl = math.degrees(math.atan2(nn[1], nn[0])); bad = [(lathe([(0.031, 0), (0.041, 0), (0.041, 0.004), (0.038, 0.007), (0.034, 0.007), (0.031, 0.003)], 44), 'chrome'), (lathe([(0, 0.002), (0.031, 0.002), (0.031, 0)], 32), blk), (merge(plate([(-0.026, -0.006), (0.0, 0.026), (0.026, -0.006), (0.017, -0.006), (0.0, 0.014), (-0.017, -0.006)], 0.005, bevel=0.001), box((0.007, 0.005, 0.020), 0.001, 1).move(0, 0, -0.016)).move(0, 0.004, -0.004), 'chrome')]
        for m, fn in bad: f.add(m.rot('y', 90).rot('z', -90 + tl).move(*(p + nn * 0.0005)), fn, False)
    for sg, who, at in ((1, f, X['plate_f']), (-1, 'gate' if X.get('plate_on') == 'gate' and 'gate' in c.made else e, X['plate_b'])):
        who = c.made[who] if isinstance(who, str) else who; y = at; p = c.skin.ahead(y, 0.0, sg)[0]; nn = c.skin.normal(p[None])[0]; tl = math.degrees(math.atan2(nn[1], abs(nn[0]))); g = [(box((0.520, 0.112, 0.007), 0.003, 1), 'plate_white'), (box((0.534, 0.126, 0.030), 0.004, 1).move(0, 0, -0.014), 'plastic_black')] + ([(letters(P.get('reg', 'LAB 2612'), 0.072).move(0, -0.036, 0.0032), 'plate_ink')] if hi else [])
        for m, fn in g: who.add(m.rot('x', -min(12, tl) * 0.6).rot('y', 90 * sg).move(*(p + (0.012 * sg, 0, 0))), fn, False)
    # ---- wheels, engine, pipe
    z = P['track'] / 2
    for n, q, s_ in (('wheel_fl', xf, -1), ('wheel_fr', xf, 1), ('wheel_bl', xr, -1), ('wheel_br', xr, 1)):
        w = wheel(c.P, n, P.get('rims', 'twin')); c.made[n] = w; place(w, (q, r, s_ * z), None if s_ > 0 else ('y', 180)); K.join(b, w, 26000, 32000, at=(q, r, s_ * (z - 0.12)), n=(0, 0, s_), size=(0.16, 0.16))
    en = c.piece('engine', 'castiron', kg['engine']); ex = P.get('engine_at', (xf + 0.12, 0.47)); en.add(merge(box((0.46, 0.44, 0.52), 0.03, 2).move(ex[0], ex[1], 0.10), box((0.34, 0.34, 0.40), 0.03, 2).move(ex[0] - 0.04, ex[1] - 0.06, -0.34)), 'steel_dark'); hi and en.add(box((0.40, 0.05, 0.42), 0.02, 3).move(ex[0], ex[1] + 0.24, 0.10), 'plastic_black', False); K.join(b, en, 42000, 42000, reach=0.2)
    if P.get('pipe', True):
        t = c.piece('exhaust', 'stainless', 13); zp = P.get('pipe_z', 0.42); yy = y0 - 0.012; t.add(tube(smooth([(xf - 0.45, yy, 0.12), (xr + 0.60, yy, 0.12), (xr + 0.28, yy + 0.02, 0.05), (xr - 0.12, yy + 0.05, 0.20), (x0 + 0.40, yy + 0.05, zp)], 0.08, 5), 0.026, 14), 'galv', False); t.add(cyl(0.085, 0.36, n=26, bevel=0.012, along='z').scale(1.25, 0.8, 1).move(x0 + 0.42, yy + 0.05, zp - 0.12), 'galv'); t.add(lathe([(0.030, 0), (0.030, 0.19), (0.027, 0.19), (0.026, 0.02), (0, 0.02)], 26).rot('z', 90).move(x0 + 0.21, yy + 0.035, zp), 'chrome', False); K.join(b, t, 1500, 1500, reach=0.3)
    return c

HATCH.update(paint='car_paint', track=1.50, roof_len=(0.2, -1.45), rims='twin', arch=0.040, cabin=dict(dash=(0.63, 0.865), drive=0.36, seats=[(-0.18, -0.36, {}), (-0.18, 0.36, {}), (-1.02, -0.40, dict(w=0.46, back=0.54, rake=-24)), (-1.02, 0.40, dict(w=0.46, back=0.54, rake=-24)), (-1.02, 0.0, dict(w=0.34, back=0.50, rake=-24, head=False))]),
    kg=dict(shell=640, windscreen=11.5, backlight=5.5, door=21, pane=3.6, bonnet=13, gate=19, bumper=7, engine=205))
HATCH['lines'].update(handles=dict(door_f=(-0.075, 0.842), door_b=(-1.035, 0.872)), window_of=dict(glass_f='door_f', glass_b='door_b'), mirror=(0.585, 1.010, 0.90), belt_trim=(0.625, -1.16), belt_y=[(0.70, 0.957), (-0.15, 0.972), (-1.25, 1.004)],
    beams=[(-1.36, 0.643, 0.026), (-1.18, 0.655, 0.026)], drl=[(-1.470, 0.628), (-1.22, 0.631), (-0.98, 0.676), (-0.79, 0.742)], tail_lines=[[(-1.40, 0.818), (-1.10, 0.800), (-0.84, 0.822)], [(-1.40, 0.862), (-1.10, 0.882), (-0.80, 0.905)]], wipers=[(-0.52, 0.02, 0.05), (0.04, 0.56, 0.05)], fin=-1.30, badge=(0, 0.700), plate_f=0.520, plate_b=0.745, plate_on='gate', slats=dict(grille=1, intake=2), mesh=('intake',))

@kit('car_hatch', (3.95, 1.45, 1.72), base=(0, 0, 0), carry=60000, label='Hatchback', made='Pressed steel, 1.15 tonnes')
def hatch(K): car(K, HATCH)

# ---------- saloon ----------
SEDAN = dict(W=1.85, H=1.44, axles=(1.505, -1.315), wheel=0.335, arch=0.036, tyre=0.225, rim=0.232, eye=0.58,
    front=[(0.10, 2.13), (0.17, 2.255), (0.25, 2.325), (0.37, 2.368), (0.49, 2.372), (0.60, 2.350), (0.68, 2.300), (0.76, 2.180), (0.84, 1.90)], rear=[(0.15, -2.22), (0.26, -2.315), (0.42, -2.365), (0.58, -2.372), (0.70, -2.345), (0.86, -2.330), (0.98, -2.335), (1.05, -2.29), (1.12, -2.0)],
    top=[(2.4, 0.64), (2.25, 0.722), (1.95, 0.812), (1.55, 0.880), (1.20, 0.925), (0.8, 0.955), (0.0, 0.970), (-0.8, 0.995), (-1.35, 1.032), (-1.80, 1.055), (-2.15, 1.058), (-2.4, 1.045)], crown=[(2.4, 0.05), (1.5, 0.062), (1.0, 0.05), (0, 0.03), (-1.6, 0.040), (-2.4, 0.045)],
    half=[(2.4, 0.790), (2.05, 0.866), (1.65, 0.908), (1.2, 0.922), (0.4, 0.924), (-0.8, 0.924), (-1.4, 0.916), (-1.9, 0.886), (-2.2, 0.846), (-2.4, 0.800)], shoulder=[(2.4, 0.68), (1.7, 0.755), (1.0, 0.800), (0.0, 0.832), (-0.9, 0.868), (-1.6, 0.905), (-2.4, 0.925)],
    sill=[(2.4, 0.155), (1.7, 0.160), (1.0, 0.180), (0, 0.180), (-1.0, 0.185), (-1.7, 0.205), (-2.4, 0.245)], ws=[(0.80, 1.350), (0.93, 1.130), (1.10, 0.800), (1.25, 0.505), (1.36, 0.285), (1.44, 0.12)], rw=[(0.86, -1.90), (1.02, -1.865), (1.12, -1.640), (1.25, -1.300), (1.36, -1.000), (1.44, -0.76)], k=dict(cpillar=0.12, tail=0.10),
    roof=[(1.2, 1.13), (0.80, 1.285), (0.45, 1.375), (0.05, 1.428), (-0.30, 1.440), (-0.75, 1.422), (-1.20, 1.370), (-1.70, 1.27)], cab=[(1.5, 0.76), (1.0, 0.815), (0.3, 0.846), (-0.6, 0.846), (-1.3, 0.805), (-1.9, 0.730), (-2.2, 0.69)], belt=[(1.4, 0.905), (0.8, 0.930), (-0.2, 0.952), (-1.1, 0.985), (-1.9, 1.03)], tilt=[(1.2, 0.38), (0.2, 0.37), (-0.8, 0.38), (-1.8, 0.44)], wsn=0.52, rwn=0.42)
SEDAN['lines'] = dict(
    windows=[('glass_f', [(0.830, 0.976, 0.012), (0.190, 1.300, 0.06), (-0.010, 1.332, 0.02), (-0.020, 0.992, 0.012)], 0.02), ('glass_b', [(-0.115, 0.995, 0.012), (-0.105, 1.333, 0.02), (-0.60, 1.314, 0.10), (-1.045, 1.150, 0.08), (-1.150, 1.030, 0.012)], 0.02)],
    screen_axis=((1.13, 0.930), (0.285, 1.36)), screen=[(0.735, 0.040, 0.03), (0.565, 0.850, 0.06)], back_axis=((-1.80, 1.045), (-1.0, 1.36)), back=[(0.660, 0.055, 0.05), (0.545, 0.720, 0.06)], back_gate=0.9,
    lamp=[(-1.86, 0.600), (-1.86, 0.648), (-1.50, 0.682), (-1.04, 0.742, 0.008), (-1.16, 0.672), (-1.52, 0.606)], tail=[(-1.98, 0.845), (-1.98, 0.905), (-1.45, 0.930), (-1.08, 0.940, 0.012), (-1.14, 0.865), (-1.45, 0.810)],
    mouths=[('grille', [(0.36, 0.500), (0.44, 0.650)], 0.045), ('intake', [(0.60, 0.235), (0.54, 0.345)], 0.030)], nose_marks=[], slats=dict(grille=5, intake=1), slat_r=0.0045, mesh=(),
    bonnet=[(0.25, 2.045, 0.9), (0.62, 1.985, 0.09), (0.765, 1.50, 0.3), (0.790, 1.09, 0.03), (0.35, 1.170, 0.3)], boot=[(0.745, -2.40, 0.02), (0.755, -1.98, 0.05), (0.715, -1.885, 0.03), (0.3, -1.915, 0.4)], boot_low=0.735,
    doors=[('door_f', [(1.085, 0.262, 0.05), (1.110, 0.56, 0.2), (1.045, 0.90, 0.10), (0.895, 0.985, 0.05), (0.222, 1.334, 0.09), (-0.060, 1.374, 0.012), (-0.072, 0.262, 0.03)], 0.03), ('door_b', [(-0.078, 0.262, 0.03), (-0.066, 1.374, 0.012), (-0.62, 1.356, 0.12), (-1.090, 1.180, 0.10), (-1.205, 0.99, 0.10)] + arc((-1.315, 0.335), 0.432, 72, 10, 6) + [(-0.870, 0.262, 0.03)], 0.03)],
    flap=(-1.60, 0.865, 0.078), bumper_f=[(1.850, 0.05), (2.7, 0.05), (2.7, 0.95), (1.935, 0.95, 0.01), (1.930, 0.70, 0.02), (1.79, 0.635)], bumper_b=[(-1.66, 0.05), (-2.7, 0.05), (-2.7, 0.728), (-2.2, 0.735), (-1.92, 0.750), (-1.60, 0.70)],
    marks=[('frame', [(0.935, 0.958, 0.01), (0.885, 0.992, 0.02), (0.219, 1.336, 0.08), (-0.060, 1.377, 0.1), (-0.62, 1.359, 0.12), (-1.093, 1.183, 0.08), (-1.206, 1.008, 0.01)], 0.05), ('skirt', [(-2.6, 0.0), (2.6, 0.0), (2.6, 0.218), (1.0, 0.200), (-1.0, 0.200), (-2.6, 0.345)], 0.02)], top_marks=[('cowl', [(0.755, 0.86, 0.02), (0.755, 1.083, 0.02), (0.35, 1.165, 0.3)], 0.02)],
    handles=dict(door_f=(0.055, 0.852), door_b=(-0.985, 0.885)), window_of=dict(glass_f='door_f', glass_b='door_b'), mirror=(0.800, 1.015, 0.965), belt_trim=(0.85, -1.17), belt_y=[(0.90, 0.958), (0.0, 0.974), (-1.25, 1.012)],
    beams=[(-1.72, 0.626, 0.024), (-1.55, 0.632, 0.024), (-1.40, 0.645, 0.022)], drl=[(-1.835, 0.613), (-1.52, 0.617), (-1.24, 0.668), (-1.08, 0.732)], tail_lines=[[(-1.96, 0.858), (-1.45, 0.830), (-1.16, 0.878)], [(-1.96, 0.893), (-1.45, 0.915), (-1.12, 0.927)]], wipers=[(-0.56, 0.02, 0.05), (0.04, 0.60, 0.05)], fin=-0.95, badge=(0, 0.700), plate_f=0.425, plate_b=0.575)
SEDAN.update(paint='car_paint', track=1.62, roof_len=(0.35, -1.0), rims='multi', spokes=10, wheel_kg=21, cabin=dict(dash=(0.86, 0.875), drive=0.38, width=1.40, seats=[(-0.02, -0.38, {}), (-0.02, 0.38, {}), (-0.84, -0.44, dict(w=0.50, back=0.46, rake=-26)), (-0.84, 0.44, dict(w=0.50, back=0.46, rake=-26)), (-0.84, 0.0, dict(w=0.36, back=0.44, rake=-26, head=False))]),
    kg=dict(shell=905, windscreen=13, backlight=8, door=25, pane=3.8, bonnet=17, gate=16, bumper=8, engine=275), engine_at=(1.62, 0.48))
@kit('car_sedan', (4.75, 1.44, 1.85), base=(0, 0, 0), carry=70000, label='Saloon car', made='Pressed steel, 1.55 tonnes')
def sedan(K): car(K, SEDAN)

# ---------- SUV ----------
SUV = dict(W=1.96, H=1.78, axles=(1.500, -1.340), wheel=0.375, arch=0.045, tyre=0.245, rim=0.255, eye=0.72, lug=0.0015, skirt=True,
    front=[(0.18, 2.10), (0.26, 2.27), (0.34, 2.355), (0.48, 2.412), (0.64, 2.422), (0.78, 2.410), (0.90, 2.375), (0.99, 2.28), (1.06, 2.05)], rear=[(0.26, -2.24), (0.36, -2.345), (0.52, -2.415), (0.70, -2.420), (0.84, -2.375), (1.00, -2.350), (1.10, -2.325), (1.18, -2.27), (1.26, -2.15)],
    top=[(2.45, 0.86), (2.30, 0.955), (2.0, 1.035), (1.55, 1.085), (1.15, 1.110), (0.8, 1.120), (0.0, 1.130), (-0.8, 1.150), (-1.6, 1.180), (-2.4, 1.200)], crown=[(2.45, 0.045), (1.5, 0.050), (1.0, 0.045), (0, 0.03), (-2.4, 0.03)],
    half=[(2.45, 0.860), (2.1, 0.930), (1.7, 0.968), (1.2, 0.978), (0.4, 0.979), (-0.9, 0.979), (-1.5, 0.970), (-2.0, 0.935), (-2.45, 0.870)], shoulder=[(2.45, 0.86), (1.7, 0.930), (1.0, 0.965), (0.0, 0.990), (-0.9, 1.015), (-1.6, 1.040), (-2.45, 1.060)],
    sill=[(2.45, 0.255), (1.7, 0.250), (1.0, 0.255), (0, 0.255), (-1.0, 0.260), (-1.7, 0.285), (-2.45, 0.34)], ws=[(1.00, 1.235), (1.12, 1.075), (1.28, 0.835), (1.45, 0.580), (1.62, 0.330), (1.75, 0.13)], rw=[(1.00, -2.20), (1.10, -2.300), (1.20, -2.285), (1.35, -2.215), (1.52, -2.120), (1.66, -2.030), (1.78, -1.93)],
    roof=[(1.2, 1.46), (0.75, 1.625), (0.45, 1.710), (0.05, 1.765), (-0.40, 1.780), (-1.10, 1.768), (-1.70, 1.732), (-2.15, 1.690)], cab=[(1.4, 0.80), (1.0, 0.862), (0.3, 0.894), (-0.7, 0.894), (-1.5, 0.872), (-2.1, 0.815), (-2.4, 0.78)], belt=[(1.4, 1.075), (0.7, 1.095), (-0.4, 1.112), (-1.4, 1.150), (-2.2, 1.185)], tilt=[(1.2, 0.27), (0, 0.24), (-1.2, 0.24), (-2.2, 0.28)], flare=0.022, scallop=(0.018, 0.50, 0.12), k=dict(corner=0.17, nose=0.08, tail=0.11, pillar=0.09, roof=0.10))
SUV['lines'] = dict(
    windows=[('glass_f', [(0.700, 1.140, 0.012), (0.215, 1.545, 0.08), (0.060, 1.612, 0.08), (-0.075, 1.630, 0.02), (-0.085, 1.152, 0.012)], 0.02), ('glass_b', [(-0.190, 1.155, 0.012), (-0.180, 1.632, 0.02), (-0.98, 1.612, 0.04), (-1.040, 1.185, 0.02)], 0.02), ('glass_q', [(-1.130, 1.190, 0.02), (-1.080, 1.608, 0.03), (-1.56, 1.582, 0.10), (-1.790, 1.420, 0.08), (-1.740, 1.240, 0.03)], 0.03)],
    screen_axis=((1.075, 1.12), (0.330, 1.62)), screen=[(0.790, 0.035, 0.03), (0.640, 0.860, 0.06)], back_axis=((-2.30, 1.18), (-2.05, 1.63)), back=[(0.720, 0.040, 0.05), (0.630, 0.440, 0.05)], back_gate=1.75,
    lamp=[(-1.86, 0.835), (-1.86, 0.880), (-1.45, 0.930), (-1.04, 0.968, 0.010), (-1.16, 0.878), (-1.50, 0.820)], tail=[(-1.95, 0.995), (-1.95, 1.060), (-1.50, 1.085), (-1.06, 1.110, 0.014), (-1.12, 0.985), (-1.50, 0.950)],
    mouths=[('grille', [(0.38, 0.640), (0.46, 0.880)], 0.040), ('intake', [(0.62, 0.375), (0.58, 0.505)], 0.030)], slats=dict(grille=4, intake=1), slat_r=0.007, mesh=('grille',),
    bonnet=[(0.25, 2.085, 0.9), (0.68, 2.025, 0.09), (0.830, 1.50, 0.3), (0.845, 1.04, 0.03), (0.35, 1.115, 0.3)], bonnet_low=0.80,
    doors=[('door_f', [(1.045, 0.345, 0.05), (1.070, 0.70, 0.2), (1.010, 1.050, 0.08), (0.790, 1.150, 0.06), (0.255, 1.590, 0.10), (0.070, 1.668, 0.08), (-0.125, 1.682, 0.012), (-0.137, 0.345, 0.03)], 0.03), ('door_b', [(-0.143, 0.345, 0.03), (-0.131, 1.682, 0.012), (-1.020, 1.662, 0.05), (-1.130, 1.20, 0.10), (-1.140, 1.02, 0.10)] + arc((-1.340, 0.375), 0.478, 74, 10, 6) + [(-0.860, 0.345, 0.03)], 0.03)],
    gate=[(0.64, 0.742, 0.06), (0.780, 0.84, 0.08), (0.800, 1.15, 0.10), (0.690, 1.660, 0.05)], gate_gate=lambda p: p[:, 0] + 1.88, flap=(-1.62, 1.00, 0.085),
    bumper_f=[(1.880, 0.05), (2.8, 0.05), (2.8, 1.20), (1.965, 1.20, 0.01), (1.960, 0.90, 0.02), (1.78, 0.77)], bumper_b=[(-1.72, 0.05), (-2.8, 0.05), (-2.8, 0.745), (-2.3, 0.752), (-1.90, 0.775), (-1.64, 0.74)],
    marks=[('frame', [(0.850, 1.122, 0.01), (0.786, 1.156, 0.02), (0.252, 1.592, 0.09), (0.068, 1.671, 0.08), (-0.125, 1.685, 0.1), (-1.022, 1.665, 0.05), (-1.60, 1.625, 0.10), (-1.860, 1.430, 0.09), (-1.800, 1.180, 0.02)], 0.05), ('skirt', [(-2.8, 0.0), (2.8, 0.0), (2.8, 0.345), (1.965, 0.345, 0.01)] + arc((1.500, 0.375), 0.475, 24, 160, 30) + [(1.04, 0.40, 0.05), (-0.88, 0.40, 0.05)] + arc((-1.340, 0.375), 0.475, 20, 156, 30) + [(-2.8, 0.455)], 0.02)], top_marks=[('cowl', [(0.810, 0.80, 0.02), (0.810, 1.033, 0.02), (0.35, 1.110, 0.3)], 0.02)],
    handles=dict(door_f=(0.0, 1.010), door_b=(-0.965, 1.035)), window_of=dict(glass_f='door_f', glass_b='door_b'), mirror=(0.690, 1.190, 1.035), belt_trim=(0.76, -1.78), belt_y=[(0.80, 1.122), (-0.4, 1.138), (-1.80, 1.196)],
    beams=[(-1.71, 0.862, 0.028), (-1.50, 0.872, 0.028)], drl=[(-1.825, 0.848), (-1.50, 0.834), (-1.18, 0.890), (-1.07, 0.955)], tail_lines=[[(-1.93, 1.010), (-1.50, 0.970), (-1.14, 1.005)], [(-1.93, 1.045), (-1.50, 1.068), (-1.11, 1.090)]], wipers=[(-0.60, 0.02, 0.05), (0.04, 0.64, 0.05)], fin=-1.62, badge=(0, 0.925), plate_f=0.565, plate_b=0.900, plate_on='gate')
SUV.update(paint='car_paint', track=1.68, roof_len=(0.3, -1.95), rims='five', spokes=5, wheel_kg=28, rails=True, cabin=dict(dash=(0.80, 1.040), drive=0.40, width=1.52, floor=0.16, cloth='seat_tan', seats=[(-0.08, -0.40, {}), (-0.08, 0.40, {}), (-0.98, -0.46, dict(w=0.52, back=0.58, rake=-22)), (-0.98, 0.46, dict(w=0.52, back=0.58, rake=-22)), (-0.98, 0.0, dict(w=0.38, back=0.54, rake=-22, head=False))]),
    kg=dict(shell=1385, windscreen=16, backlight=8, door=31, pane=4.4, bonnet=22, gate=34, bumper=11, engine=380), engine_at=(1.60, 0.62))
@kit('car_suv', (4.85, 1.78, 1.96), base=(0, 0, 0), carry=90000, label='SUV', made='Pressed steel, 2.2 tonnes')
def suv(K):
    c = car(K, SUV); b = c.made['shell']
    for sg in (-1, 1):
        q = c.piece('glass_q_' + 'lr'[sg > 0], 'glass', 2.6); c.panel(q, 'glass_q_' + 'lr'[sg > 0], 'car_glass', 0.005); K.join(b, q, 900, 900, reach=0.05)
        if L.Q:                                                                    # rails along the roof
            x = np.linspace(0.05, -1.72, 24); z = np.interp(x, [-1.8, -0.4, 0.1], [0.575, 0.625, 0.595]); p = c.skin.above(x, z); lift = 0.034 * np.clip(np.minimum((0.05 - x) / 0.10, (x + 1.72) / 0.10), 0, 1) ** 0.6; p[:, 1] += lift; p[:, 2] *= sg; b.add(tube(p, 0.0125, 10, round_end=True), 'brushed', False)

# ---------- pickup ----------
PICKUP = dict(W=2.03, H=1.92, axles=(1.905, -1.700), wheel=0.400, arch=0.055, tyre=0.265, rim=0.250, eye=0.80, lug=0.0035, skirt=True,
    front=[(0.30, 2.62), (0.38, 2.78), (0.48, 2.880), (0.62, 2.918), (0.80, 2.920), (0.95, 2.905), (1.06, 2.875), (1.14, 2.80), (1.20, 2.55)], rear=[(0.40, -2.80), (0.50, -2.885), (0.66, -2.915), (0.85, -2.912), (1.05, -2.905), (1.22, -2.900), (1.30, -2.86)],
    top=[(2.95, 1.010), (2.80, 1.090), (2.45, 1.160), (2.0, 1.200), (1.55, 1.225), (1.1, 1.240), (0.4, 1.250), (-0.9, 1.255), (-1.6, 1.258), (-2.95, 1.262)], crown=[(2.95, 0.035), (2.0, 0.040), (1.2, 0.035), (0.0, 0.02), (-3.0, 0.008)],
    half=[(2.95, 0.930), (2.6, 0.985), (2.1, 1.006), (1.5, 1.012), (0.4, 1.013), (-1.2, 1.013), (-2.2, 1.010), (-2.95, 1.000)], shoulder=[(2.95, 1.00), (2.1, 1.060), (1.0, 1.090), (0.0, 1.105), (-1.0, 1.120), (-2.95, 1.140)],
    sill=[(2.95, 0.375), (2.2, 0.360), (1.2, 0.340), (0, 0.340), (-1.0, 0.345), (-1.9, 0.400), (-2.95, 0.46)], ws=[(1.12, 1.720), (1.24, 1.545), (1.40, 1.300), (1.58, 1.010), (1.75, 0.740), (1.88, 0.52)], rw=[(1.10, -1.000), (1.30, -0.985), (1.50, -0.960), (1.70, -0.905), (1.85, -0.84)],
    roof=[(1.4, 1.62), (1.0, 1.775), (0.70, 1.858), (0.30, 1.908), (-0.10, 1.920), (-0.55, 1.908), (-0.95, 1.870)], cab=[(1.8, 0.80), (1.4, 0.878), (0.6, 0.915), (-0.4, 0.915), (-1.0, 0.895)], belt=[(1.8, 1.195), (1.1, 1.215), (0, 1.232), (-1.0, 1.245)], tilt=[(1.6, 0.27), (0.4, 0.23), (-0.9, 0.23)], flare=0.034, scallop=(0.016, 0.58, 0.13), rwbow=0.05, wsbow=0.16, k=dict(corner=0.13, nose=0.07, tail=0.05, pillar=0.085, roof=0.09, cpillar=0.09, edge=0.035), rwn=0.95, bow=(0.07, 0.11), bowr=(0.015, 0.02))
PICKUP['lines'] = dict(
    windows=[('glass_f', [(1.165, 1.262, 0.012), (0.700, 1.655, 0.08), (0.520, 1.745, 0.08), (0.255, 1.768, 0.02), (0.245, 1.272, 0.012)], 0.02), ('glass_b', [(0.140, 1.275, 0.012), (0.150, 1.770, 0.02), (-0.61, 1.758, 0.05), (-0.720, 1.62, 0.05), (-0.730, 1.290, 0.02)], 0.02)],
    screen_axis=((1.545, 1.24), (0.780, 1.725)), screen=[(0.800, 0.035, 0.03), (0.650, 0.880, 0.06)], screen_gate=0.4, back_axis=((-0.99, 1.24), (-0.93, 1.65)), back=[(0.700, 0.060, 0.05), (0.640, 0.420, 0.05)], back_gate=0.70,
    lamp=[(-2.32, 0.925), (-2.32, 1.055), (-1.95, 1.075), (-1.60, 1.080, 0.012), (-1.62, 0.960), (-1.95, 0.905)], tail=[(-2.02, 0.780), (-2.02, 1.190), (-1.86, 1.195, 0.02), (-1.79, 1.180, 0.02), (-1.80, 0.785, 0.02)],
    mouths=[('grille', [(0.52, 0.800), (0.56, 1.050)], 0.040), ('intake', [(0.62, 0.505), (0.58, 0.620)], 0.030)], slats=dict(grille=3, intake=1), slat_r=0.012, mesh=('grille',),
    bonnet=[(0.25, 2.640, 0.9), (0.72, 2.590, 0.09), (0.880, 2.0, 0.3), (0.890, 1.52, 0.03), (0.35, 1.585, 0.3)], bonnet_low=0.95,
    doors=[('door_f', [(1.445, 0.430, 0.05), (1.470, 0.80, 0.2), (1.430, 1.150, 0.08), (1.245, 1.275, 0.06), (0.735, 1.700, 0.10), (0.530, 1.802, 0.08), (0.205, 1.822, 0.012), (0.193, 0.430, 0.03)], 0.03), ('door_b', [(0.187, 0.430, 0.03), (0.199, 1.822, 0.012), (-0.650, 1.808, 0.06), (-0.815, 1.60, 0.06), (-0.845, 1.10, 0.05), (-0.855, 0.430, 0.05)], 0.03)],
    gate=[(0.785, 0.735, 0.03), (0.785, 1.40, 0.02)], gate_gate=lambda p: p[:, 0] + 2.70, bed=[(0.800, -2.845, 0.02), (0.800, -1.085, 0.02)], flap=(-1.18, 1.10, 0.085),
    bumper_f=[(2.400, 0.05), (3.4, 0.05), (3.4, 1.40), (2.505, 1.40, 0.01), (2.500, 1.08, 0.02), (2.36, 0.88)], bumper_b=[(-2.62, 0.05), (-3.4, 0.05), (-3.4, 0.715), (-2.62, 0.705)],
    marks=[('frame', [(1.310, 1.243, 0.01), (1.241, 1.281, 0.02), (0.732, 1.703, 0.09), (0.528, 1.805, 0.08), (0.205, 1.825, 0.1), (-0.650, 1.811, 0.05), (-0.818, 1.602, 0.05), (-0.838, 1.262, 0.02)], 0.05), ('skirt', [(-3.4, 0.0), (3.4, 0.0), (3.4, 0.460), (2.46, 0.460, 0.01)] + arc((1.905, 0.400), 0.525, 26, 162, 30) + [(1.36, 0.47, 0.03), (-1.14, 0.47, 0.03)] + arc((-1.700, 0.400), 0.525, 18, 156, 30) + [(-3.4, 0.560)], 0.02)], top_marks=[('cowl', [(0.860, 1.28, 0.02), (0.860, 1.513, 0.02), (0.35, 1.580, 0.3)], 0.02)],
    handles=dict(door_f=(0.335, 1.130), door_b=(-0.700, 1.145)), window_of=dict(glass_f='door_f', glass_b='door_b'), mirror=(1.150, 1.330, 1.085), belt_trim=(1.23, -0.80), belt_y=[(1.25, 1.244), (0.2, 1.258), (-0.85, 1.275)],
    beams=[(-2.18, 0.985, 0.034), (-1.96, 0.985, 0.034)], drl=[(-2.29, 0.938), (-1.95, 0.920), (-1.645, 0.970), (-1.625, 1.066)], tail_lines=[[(-1.985, 0.81), (-1.985, 1.16)], [(-1.83, 0.815), (-1.82, 1.165)]], wipers=[(-0.60, 0.02, 0.05), (0.04, 0.64, 0.05)], fin=-0.62, badge=(0, 1.085), plate_f=0.70, plate_b=0.585)
PICKUP.update(paint='car_paint', track=1.72, roof_len=(0.65, -0.75), rims='five', spokes=6, wheel_kg=34, pipe_z=0.55, cabin=dict(dash=(1.24, 1.165), drive=0.42, width=1.60, floor=0.17, seats=[(0.36, -0.42, {}), (0.36, 0.42, {}), (-0.42, -0.46, dict(w=0.52, back=0.58, rake=-14)), (-0.42, 0.46, dict(w=0.52, back=0.58, rake=-14))]),
    kg=dict(shell=1410, windscreen=17, backlight=6, door=33, pane=4.8, bonnet=24, gate=32, bumper=14, engine=460, bed=230), engine_at=(1.98, 0.76))
@kit('car_pickup', (5.85, 1.92, 2.03), base=(0, 0, 0), carry=120000, label='Pickup truck', made='Pressed steel on a ladder frame, 2.6 tonnes')
def pickup(K):
    c = car(K, PICKUP); b = c.made['shell']; e = c.piece('bed', 'steel', PICKUP['kg']['bed']); c.panel(e, 'bed_side', 'car_paint', 0.016, [('skirt', 'plastic_black')]); K.join(b, e, 32000, 32000, reach=0.06); K.join(e, 'gate', 5200, 5200, reach=0.06); K.join(e, 'bumper_b', 5200, 5200, reach=0.06)
    y = 0.80; x0, x1 = -2.83, -1.085; w = 0.785; t = 'bed_liner'; X = (x0 + x1) / 2; W = x1 - x0; e.bulk = [box((W, 0.05, 2 * w), 0, 0).move(X, y - 0.02, 0)] + [box((W + 0.1, 0.42, 0.12), 0, 0).move(X, 1.03, s * 0.93) for s in (-1, 1)] + [box((0.06, 0.42, 2 * w), 0, 0).move(x1, 1.03, 0)]
    e.add(box((W, 0.02, 2 * w + 0.03), 0.004, 1).move(X, y - 0.01, 0), t, False); e.add(merge(*[box((W, 0.46, 0.02), 0.004, 1).move(X, y + 0.22, s * (w + 0.012)) for s in (-1, 1)], box((0.02, 0.46, 2 * w), 0.004, 1).move(x1 + 0.0, y + 0.22, 0)), t, False); c.made['gate'].add(box((0.03, 0.44, 2 * w - 0.02), 0.005, 1).move(-2.865, 1.00, 0), t, False)
    e.add(merge([box((0.92, 0.26, 0.23), 0.05, 3).move(-1.70, y + 0.12, s * (w - 0.10)) for s in (-1, 1)]), t, False)
    if L.Q: e.add(merge([box((W - 0.06, 0.012, 0.045), 0.005, 1).move(X, y + 0.005, z) for z in np.linspace(-0.66, 0.66, 12)]), t, False)
    b.add(merge([box((5.1, 0.15, 0.08), 0.01, 1).move(-0.05, 0.50, s * 0.42) for s in (-1, 1)]), 'steel_dark', False)

# ---------- van ----------
VAN = dict(W=2.02, H=2.35, axles=(1.795, -1.600), wheel=0.345, arch=0.050, tyre=0.225, rim=0.215, eye=0.90, skirt=True,
    front=[(0.18, 2.40), (0.26, 2.560), (0.36, 2.645), (0.50, 2.692), (0.64, 2.698), (0.78, 2.680), (0.92, 2.640), (1.02, 2.565), (1.12, 2.40)], rear=[(0.24, -2.60), (0.32, -2.672), (0.46, -2.700), (0.70, -2.698), (1.0, -2.694), (1.4, -2.690), (1.8, -2.67)],
    top=[(2.7, 0.93), (2.55, 1.020), (2.3, 1.115), (2.05, 1.185), (1.8, 1.235), (1.4, 1.26), (0, 1.29), (-2.7, 1.32)], crown=[(2.7, 0.06), (2.1, 0.07), (1.5, 0.05), (0, 0.02), (-2.7, 0.02)],
    half=[(2.7, 0.880), (2.4, 0.955), (2.0, 0.998), (1.5, 1.008), (0.4, 1.009), (-1.8, 1.009), (-2.7, 0.995)], shoulder=[(2.7, 0.93), (2.0, 1.03), (1.4, 1.09), (0.0, 1.12), (-2.7, 1.14)],
    sill=[(2.7, 0.225), (2.0, 0.215), (1.0, 0.215), (-1.0, 0.220), (-1.9, 0.25), (-2.7, 0.30)], ws=[(1.10, 2.190), (1.22, 2.060), (1.45, 1.810), (1.70, 1.540), (1.95, 1.285), (2.15, 1.09), (2.32, 0.94)], rw=[(1.0, -2.660), (1.30, -2.684), (1.60, -2.675), (1.95, -2.655), (2.20, -2.625), (2.35, -2.59)],
    roof=[(1.7, 1.93), (1.4, 2.105), (1.1, 2.225), (0.75, 2.300), (0.30, 2.338), (-0.5, 2.350), (-1.6, 2.346), (-2.7, 2.325)], cab=[(2.2, 0.86), (1.8, 0.935), (1.2, 0.976), (0.4, 0.986), (-1.6, 0.986), (-2.7, 0.966)], belt=[(2.2, 1.15), (1.6, 1.225), (0.6, 1.255), (-2.7, 1.30)], tilt=[(1.8, 0.135), (1.0, 0.085), (0, 0.07), (-2.7, 0.075)], flare=0.014, scallop=(0.012, 0.52, 0.16), lean=0.16, wsbow=0.20, rwbow=0.03, bow=(0.10, 0.19), bowr=(0.02, 0.05), rcrown=0.035, wsn=0.70, rwn=0.97, k=dict(corner=0.20, nose=0.09, tail=0.08, pillar=0.11, roof=0.14, cpillar=0.08, join=0.05))
VAN['lines'] = dict(
    windows=[('glass_f', [(1.625, 1.262, 0.02), (1.190, 1.800, 0.10), (1.040, 1.905, 0.08), (0.690, 1.925, 0.03), (0.680, 1.262, 0.03)], 0.03)],
    screen_axis=((2.06, 1.22), (1.27, 1.965)), screen=[(0.850, 0.045, 0.04), (0.740, 1.060, 0.08)], screen_gate=0.95, back_axis=((-2.68, 1.30), (-2.655, 1.95)), back=[(0.0, 0.0)],
    lamp=[(-2.05, 0.800), (-2.05, 0.905), (-1.72, 1.010), (-1.36, 1.075, 0.02), (-1.42, 0.930), (-1.70, 0.800)], tail=[(-1.800, 0.780), (-1.800, 1.280), (-1.700, 1.290, 0.02), (-1.690, 0.775, 0.02)],
    mouths=[('grille', [(0.46, 0.700), (0.50, 0.800)], 0.030), ('intake', [(0.66, 0.330), (0.60, 0.500)], 0.035)], slats=dict(grille=1, intake=2), slat_r=0.007, mesh=('intake',),
    bonnet=[(0.25, 2.495, 0.9), (0.66, 2.430, 0.09), (0.860, 2.10, 0.2), (0.880, 1.955, 0.03), (0.35, 2.115, 0.3)], bonnet_low=0.85,
    doors=[('door_f', [(1.700, 0.330, 0.05), (1.755, 0.70, 0.2), (1.790, 1.100, 0.06), (1.700, 1.262, 0.05), (1.235, 1.850, 0.12), (1.055, 1.968, 0.09), (0.620, 1.988, 0.03), (0.608, 0.330, 0.04)], 0.03), ('slide', [(0.600, 0.330, 0.04), (0.612, 2.040, 0.04), (-0.480, 2.040, 0.04), (-0.480, 0.330, 0.04)], 0.04)],
    gates=[('gate_l', [(-0.003, 0.440, 0.01), (-0.790, 0.440, 0.04), (-0.770, 2.120, 0.06), (-0.003, 2.150, 0.01)]), ('gate_r', [(0.003, 0.440, 0.01), (0.790, 0.440, 0.04), (0.770, 2.120, 0.06), (0.003, 2.150, 0.01)])],
    flap=(0.46, 0.62, 0.0), bumper_f=[(2.200, 0.05), (3.2, 0.05), (3.2, 1.40), (2.300, 1.40, 0.01), (2.290, 1.02, 0.02), (2.11, 0.66)], bumper_b=[(-2.42, 0.05), (-3.2, 0.05), (-3.2, 0.430), (-2.42, 0.430)],
    marks=[('frame', [(1.722, 1.238, 0.02), (1.232, 1.853, 0.11), (1.055, 1.971, 0.09), (0.627, 1.982, 0.02), (0.615, 1.232, 0.02)], 0.05), ('skirt', [(-3.2, 0.0), (3.2, 0.0), (3.2, 0.56), (2.16, 0.56, 0.02), (1.2, 0.330), (-1.0, 0.330), (-3.2, 0.36)], 0.02)], top_marks=[('cowl', [(0.850, 1.62, 0.02), (0.850, 1.948, 0.02), (0.35, 2.110, 0.3)], 0.02)],
    handles=dict(door_f=(0.735, 1.090), slide=(0.470, 1.100)), window_of=dict(glass_f='door_f'), mirror=(1.640, 1.420, 1.110), belt_trim=(1.62, 0.66), belt_y=[(1.7, 1.240), (0.6, 1.245)],
    beams=[(-1.88, 0.872, 0.034), (-1.68, 0.905, 0.030)], drl=[(-2.02, 0.815), (-1.70, 0.816), (-1.44, 0.940), (-1.385, 1.055)], tail_lines=[[(-1.765, 0.81), (-1.765, 1.25)]], wipers=[(-0.66, 0.02, 0.06), (0.04, 0.70, 0.06)], fin=None, badge=(0, 0.870), plate_f=0.600, plate_b=0.360)
VAN.update(L_end=2.45, paint='car_paint', track=1.74, roof_len=(0.9, -2.5), rims='steel', spokes=8, wheel_kg=24, pipe_z=0.60, cabin=dict(dash=(1.55, 1.180), drive=0.46, width=1.66, floor=0.36, seats=[(0.95, -0.50, {}), (0.95, 0.46, dict(w=0.80))]),
    kg=dict(shell=1500, windscreen=20, backlight=6, door=34, pane=5.0, bonnet=16, gate=34, bumper=10, engine=300), engine_at=(2.00, 0.55), handle='plastic_black', headlining='cabin_grey')
@kit('car_van', (5.4, 2.35, 2.02), base=(0, 0, 0), carry=90000, label='Van', made='Pressed steel, 2.4 tonnes')
def van(K):
    c = car(K, VAN); b = c.made['shell']
    for n in ('gate_l', 'gate_r'):
        q = c.piece(n, 'steel', 30); c.panel(q, n, 'car_paint', 0.018); K.join(b, q, 8000, 8000, reach=0.05); s = -1 if n[-1] == 'l' else 1; p = c.skin.ahead(1.08, s * 0.10, -1)[0]; q.add(box((0.026, 0.19, 0.030), 0.008, 2).move(*(p - (0.014, 0, 0))), 'plastic_black', False)
        for y in (0.62, 1.25, 1.95): p = c.skin.ahead(y, s * 0.785, -1)[0]; q.add(box((0.020, 0.10, 0.050), 0.006, 2).move(*(p - (0.004, 0, 0))), 'plastic_black', False)
    b.add(box((0.03, 1.55, 1.80), 0.004, 1).move(0.55, 1.35, 0), 'cabin_grey', False)                         # the bulkhead behind the seats
    if L.Q: b.add(merge([tube(c.flank([-0.52, -2.45], [1.215, 1.215], 0.002, s), 0.007, 8) for s in (-1, 1)]), 'plastic_black', False)       # the rails the doors slide on
