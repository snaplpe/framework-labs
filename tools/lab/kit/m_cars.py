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
    lamp = dict(gap=0.0045, roll=0.002, deep=0.012); q = both('lamp', outline(X['lamp'], 0.018), nose_view, 0.1, **lamp) + (both('tail', outline(X['tail'], 0.018), tail_view, 0.1, **lamp) if 'tail' in X else [])
    for k, u in enumerate(q): u.g = (lambda g, sg: lambda p: np.maximum(g(p), 0.6 - sg * p[:, 0]))(u.g, 1 if k < 2 else -1)
    c += q
    for n, o, rr in X.get('mouths', []): c.append(Cut(n, seen(outline(mir(o), rr), 'zy', lambda p: 0.6 - p[:, 0]), gap=0, roll=0.005, deep=0.045))
    for n, q in (('arch_f', xf), ('arch_b', xr)):
        if q not in P.get('arches', (xf, xr)): continue
        t = np.linspace(0, 2 * math.pi, 73)[:-1]; o = np.stack([q + ra * np.cos(t), r + ra * np.sin(t)], 1); c += both(n, o, 'xy', 0.42, gap=0, roll=0.004, deep=0.05)
    if 'bonnet' in X: c.append(Cut('bonnet', seen(outline(mir(X['bonnet'])[::1], 0.06), lambda p: p[:, [2, 0]], lambda p: X.get('bonnet_low', 0.60) - p[:, 1])))
    for n, o, rr in X['doors']: c += both(n, outline(o, rr))
    for n, o, rr, sg in X.get('one_side', []): c.append(Cut(n, (lambda g, q: lambda p: np.maximum(g(p), 0.25 - q * p[:, 2]))(seen(outline(o, rr), 'xy'), sg), **(glass if n.startswith('glass') else {})))
    for n, o in X.get('gates', []): c.append(Cut(n, seen(outline(o, 0.03), 'zy', lambda p: p[:, 0] + P['L_end'])))
    if 'bed' in X: c.append(Cut('bed_hole', seen(outline(mir(X['bed']), 0.02), lambda p: p[:, [2, 0]], lambda p: 1.0 - p[:, 1]), gap=0, roll=0.006, deep=0.06))
    if 'gate' in X: c.append(Cut('gate', seen(outline(mir(X['gate']), 0.05), 'zy', X['gate_gate'])))
    if 'boot' in X: c.append(Cut('boot', seen(outline(mir(X['boot']), 0.05), lambda p: p[:, [2, 0]], lambda p: X['boot_low'] - p[:, 1])))
    if X.get('flap') and X['flap'][2]: fx, fy, fr = X['flap']; t = np.linspace(0, 2 * math.pi, 41)[:-1]; o = np.stack([fx + fr * np.cos(t), fy + fr * np.sin(t)], 1); c.append(both('flap', o)[1])
    if 'bed' in X: c.insert(-1 if X.get('flap') else len(c), Cut('bumper_b', seen(outline(X['bumper_b'], 0.03), 'xy'))); c.insert(-1 if X.get('flap') else len(c), Cut('bed_side', lambda p: np.maximum(p[:, 0] + 1.03, 0.36 - p[:, 1]), gap=0.012, roll=0.004)); c.append(c.pop(-1))
    c.append(Cut('bumper_f', seen(outline(X['bumper_f'], 0.03), 'xy')))
    if 'bumper_b' in X and 'bed' not in X: c.append(Cut('bumper_b', seen(outline(X['bumper_b'], 0.03), 'xy')))
    for n, o, rr in X.get('marks', []): c.append(Cut(n, seen(outline(o, rr), 'xy'), mark=True))
    if hi and P.get('fold_line', True): sh = cur(P['shoulder']); c.append(Cut('fold', lambda p: p[:, 1] - sh(p[:, 0]), mark=True, near=0.12, true=0.002))
    for n, o, rr in X.get('nose_marks', []): c.append(Cut(n, seen(outline(mir(o), rr), 'zy', lambda p: 0.6 - p[:, 0]), mark=True))
    for n, o, rr in X.get('tail_marks', []): c.append(Cut(n, seen(outline(mir(o), rr), 'zy', lambda p: 0.6 + p[:, 0]), mark=True))
    for n, o, rr in X.get('top_marks', []): c.append(Cut(n, seen(outline(mir(o), rr), lambda p: p[:, [2, 0]], lambda p: 0.6 - p[:, 1]), mark=True))
    if hi:
        for q in c: q.near = max(q.near, P.get('near', 0.13))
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
        for g in (q.geoms if hasattr(q, 'geoms') else [q]): e = h * (0.004 if L.Q else 0.03); m.append(plate(np.array(g.exterior.simplify(e).coords)[:-1], thick, [np.array(i.simplify(e).coords)[:-1] for i in g.interiors], 0.0003 if L.Q else 0, axis='z'))
    return merge(m).move(-(w.x0 + w.x1) / 2, 0, thick / 2)

def sector(a0, a1, r0, r1, c=0.012, w0=None, w1=None):
    """A window between two spokes: from angle a0 to a1, from radius r0 to r1, its corners rounded; w0, w1: how much narrower it is near the hub and at the rim (radians)."""
    w0, w1 = w0 or 0, w1 or 0; k = seg(6, 2); out = [(r1 * math.cos(a), r1 * math.sin(a), c if i in (0, k) else 0) for i, a in enumerate(np.linspace(a0 + w1, a1 - w1, k + 1))]; inn = [(r0 * math.cos(a), r0 * math.sin(a), c * 0.8 if i in (0, 2) else 0) for i, a in enumerate(np.linspace(a1 - w0, a0 + w0, 3))]; q = L.Q; o = outline(out + inn, c, 5 if q else 1); return o

def wheel(P, name, style='twin', cap='gloss_black', into=None):
    """Tyre, rim, brake: its axle along z at the middle of the tyre, its outer face towards +z."""
    r, w = P['wheel'], P.get('tyre', 0.205); hw = w / 2; rr = P.get('rim', r - 0.105); K, out = P['K'], None; m = into or K.p(name, 'rubber', P.get('wheel_kg', 18.0)); g = 0.0065; d = 0.007 if L.Q else 0
    tread = [(r, 0.0)]; half = [(r, hw * 0.10), (r - d, hw * 0.10), (r - d, hw * 0.10 + g), (r, hw * 0.10 + g), (r - 0.0008, hw * 0.44), (r - d, hw * 0.44), (r - d, hw * 0.44 + g), (r - 0.001, hw * 0.44 + g), (r - 0.0045, hw * 0.74)] if L.Q else [(r - 0.002, hw * 0.6)]
    wall = [(r - 0.013, hw * 0.88), (r - 0.026, hw * 0.955), (r - 0.045, hw * 1.0), ((r + rr) / 2, hw * 1.02), (rr + 0.026, hw * 0.985), (rr + 0.013, hw * 0.92), (rr + 0.006, hw * 0.90), (rr - 0.002, hw * 0.86)] if L.Q else [(r - 0.022, hw * 0.95), ((r + rr) / 2, hw * 1.02), (rr, hw * 0.86)]
    pr = [(a, -b) for a, b in wall[::-1] + half[::-1]] + tread[:0] + half + wall; t = lathe(pr, 84, 40); m.add(t.rot('x', 90), 'tyre', cyl(r, w * 0.96, n=18, bevel=0.02, along='z'))
    if L.Q:
        n = 62; lug = box((0.0165, 0.0080, hw * 0.36), 0, 0); q_ = r - 0.0078 + P.get('lug', 0.0); m.add(L.scatter(lug, [((q_ * math.cos(a), q_ * math.sin(a), sg * hw * 0.80), rotation((0, 0, 1), math.degrees(a) - 90 + 0) @ rotation((1, 0, 0), sg * 20) @ rotation((0, 1, 0), sg * 14)) for i in range(n) for sg in (-1, 1) for a in [2 * math.pi * (i + (0.5 if sg > 0 else 0)) / n]]), 'tyre', False)
        for q in (0.5,): a = np.linspace(0, 2 * math.pi, 73)[:-1]; m.add(tube(np.stack([(rr + 0.030) * np.cos(a), (rr + 0.030) * np.sin(a), 0 * a + hw * 0.985], 1), 0.0012, 5, closed=True), 'tyre', False)
    # the rim: a barrel, and a face cut out between its spokes and dished
    lip = rr + 0.004; m.add(lathe([(rr - 0.016, -hw * 0.90), (lip, -hw * 0.92), (lip, -hw * 0.86), (rr - 0.012, -hw * 0.80), (rr - 0.024, -hw * 0.30), (rr - 0.020, hw * 0.45), (rr - 0.010, hw * 0.80), (rr - 0.004, hw * 0.93), (lip - 0.002, hw * 0.955), (lip, hw * 0.93), (lip, hw * 0.86), (rr - 0.004, hw * 0.80), (rr - 0.014, hw * 0.45), (rr - 0.018, -hw * 0.30), (rr - 0.006, -hw * 0.80)] if L.Q else [(rr - 0.02, -hw * 0.9), (rr - 0.02, hw * 0.7), (rr, hw * 0.93), (lip, hw * 0.86)], 72, 28).rot('x', 90), 'rim', False)
    R = rr - 0.006; hub = 0.062; n = P.get('spokes', 5); holes = []
    for i in range(n):
        a = 2 * math.pi * i / n + math.pi / 2; s_ = 2 * math.pi / n
        if style == 'twin': holes += [sector(a - 0.115, a + 0.115, hub + 0.045, R - 0.020, 0.008, 0.055, 0.012), sector(a + 0.215, a + s_ - 0.215, hub + 0.022, R - 0.018, 0.016, 0.10, -0.02)]
        elif style == 'five': holes += [sector(a + 0.16, a + s_ - 0.16, hub + 0.020, R - 0.018, 0.018, 0.10, -0.03)]
        elif style == 'truck': t = np.linspace(0, 2 * math.pi, 21)[:-1]; q = R - 0.052; holes += [np.stack([q * math.cos(a) + 0.027 * np.cos(t), q * math.sin(a) + 0.027 * np.sin(t)], 1)]
        elif style == 'steel': holes += [sector(a + 0.20, a + s_ - 0.20, hub + 0.060, R - 0.045, 0.014, 0.02, 0.0)]
        else: holes += [sector(a + 0.075, a + s_ - 0.075, hub + 0.030, R - 0.017, 0.012, 0.09, -0.01)]
    disc = plate(circle(R, 72 if L.Q else 26), 0.022, holes, 0.0045 if L.Q else 0, axis='z'); dish = P.get('dish', 0.020); z0 = hw * 0.80 - 0.012
    def bend(p): q = np.hypot(p[..., 0], p[..., 1]) / R; o = p.copy(); o[..., 2] = p[..., 2] * (1.25 - 0.45 * q) + z0 - dish * (1 - q ** 2) + 0.010 * bell(q, 0.30); return o
    m.add(disc.bend(bend), 'rim' if style not in ('steel', 'truck') else 'grey_metal', False); zc = z0 - dish + 0.010 + 0.0137; k = P.get('hub', 1.0); m.add(lathe([(0, 0.010 * k * k), (0.024 * k, 0.009 * k * k), (0.029 * k, 0.005 * k * k), (0.030 * k, -0.004)], 32).rot('x', 90).move(0, 0, zc), 'rim' if style != 'truck' else 'grey_metal', False)
    if style == 'truck':                                                          # a ring of big nuts on studs round a deep hub
        nn, rn = P.get('nuts', (8, 0.104))
        if L.Q: m.add(merge([merge(cyl(0.0165, 0.018, n=6, bevel=0.002, along='z').move(rn * math.cos(a), rn * math.sin(a), zc - 0.001), cyl(0.0098, 0.014, n=14, bevel=0.002, along='z').move(rn * math.cos(a), rn * math.sin(a), zc + 0.014)) for a in np.linspace(0, 2 * math.pi, nn + 1)[:-1]]), 'steel_dark', False)
    elif L.Q:
        m.add(lathe([(0, 0.0112), (0.017, 0.0104), (0.0185, 0.009)], 28).rot('x', 90).move(0, 0, zc), cap, False)
        for i in range(5): a = 2 * math.pi * (i + 0.5) / 5 + math.pi / 2; m.add(merge(cyl(0.0105, 0.012, n=6, bevel=0.0015, along='z').move(0.046 * math.cos(a), 0.046 * math.sin(a), zc - 0.006), cyl(0.0068, 0.004, n=14, bevel=0.0012, along='z').move(0.046 * math.cos(a), 0.046 * math.sin(a), zc + 0.001)), 'steel_dark', False)
    br = min(0.148, rr - 0.045); m.add(lathe([(0.055, -0.004), (br, -0.004), (br, 0.004), (0.060, 0.004), (0.058, 0.020), (0, 0.020)] if L.Q else [(0.05, 0), (br, 0), (br, 0.006), (0, 0.006)], 56 if L.Q else 14).rot('x', 90).move(0, 0, 0.010), 'brushed', False)
    if style == 'truck': m.add(cyl(0.205, 0.20, n=30, bevel=0.012, along='z').move(0, 0, -0.10), 'steel_dark', False)
    elif L.Q:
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
        hi = L.Q; s.K, s.P = K, dict(P, K=K); s.skin = shape_(P); n = Net(s.skin, 0.10 if hi else 0.20); n.lines(lines_of(P)); sh = cur(P['shoulder']); wide = max(0.05, P.get('crease', 0.024) * 1.1); sl = cur(P['sill']); n.refine(*((9, lambda m: np.where(m[:, 1] < sl(m[:, 0]) + 0.035, 0.07, 0.014), P.get('net', 0.13)) if hi else (26, lambda m: np.where(m[:, 1] < sl(m[:, 0]) + 0.04, 0.3, 0.06), 0.4)), dense=(lambda m: np.where(np.abs(m[:, 1] - sh(m[:, 0])) < wide, wide * 0.8, 9.0)) if hi else None); s.pan = n.panels(bool(hi)); s.paint = P['paint']; s.made = {}
    def flank(s, x, y, off=0.0, sg=1): p = s.skin.side(x, y); n = s.skin.normal(p); p = p + n * off; p[:, 2] *= sg; return p
    def nose(s, u, y, tail=False):
        """The place of the front (or the tail) where the unrolled view has (u, y)."""
        sx = -1 if tail else 1; e = s.skin.spine[0 if tail else 1]; t = np.linspace(0, math.pi * 0.62, 90); a = np.tile((e - 0.35 * sx, y, 0.0), (90, 1)); b = a + np.stack([sx * np.cos(t), 0 * t, np.sin(t)], 1) * 3; p = s.skin.ray(a, b); q = p[:, 2] - sx * p[:, 0]; o = np.argsort(q); k = np.array([np.interp(u, q[o], p[o, i]) for i in range(3)]); return s.skin.onto(k[None], 3)[0]
    def nose_path(s, pts, off, tail=False): p = np.array([s.nose(u, y, tail) for u, y in pts]); return p + s.skin.normal(p) * off
    def face(s, y, zw, off, n=24, tail=False): z = np.linspace(-zw, zw, seg(n, 5) + 1); p = s.skin.ahead(y, z, -1 if tail else 1); return p + s.skin.normal(p) * off
    def piece(s, name, key, mass, split=1): q = s.K.p(name, key, mass, split); s.made[name] = q; return q
    def inner(s, piece, name, fin, d=0.045):
        """What one sees of a door or a lid from inside."""
        if name in s.pan: p = s.pan[name]; piece.add(Mesh(p.p - p.base * d, -p.base, p.p[:, :2], p.t[:, ::-1]), fin, False)
    def panel(s, piece, name, fin, deep=0.014, marks=()):
        """Puts a panel on a piece. marks: (line, finish) for what lies inside a line."""
        if name not in s.pan: return
        p = s.pan[name]; rest = np.ones(len(p.t), bool)
        for ln, f2 in marks: w = p.inside(ln) & rest; rest &= ~w; w.any() and piece.add(p.mesh(None, w), f2, None if w.sum() > 0.5 * len(w) and piece.name != 'shell' else False)
        m = Panel(p.p, p.n, p.t, p.base, p.out, p.a, p.cuts, p.k); piece.add(m.mesh(None, rest), fin, None if piece.name != 'shell' else False)
        if deep and L.Q:
            f, a = p.folds(deep)
            if f is not None:
                free = np.ones(len(f.t), bool); names = [c.name for c in p.cuts]
                for ln, f2 in marks: w = free & (a[:, names.index(ln)] < 0); free &= ~w; w.any() and piece.add(Mesh(f.p, f.n, f.uv, f.t[w]), f2, False)
                free.any() and piece.add(Mesh(f.p, f.n, f.uv, f.t[free]), fin, False)
    def lining(s, d=0.028, holes=('glass', 'windscreen', 'backlight', 'arch', 'grille', 'intake', 'lamp', 'tail', 'door', 'bonnet', 'gate', 'boot', 'bumper', 'slide')):
        """The dark inside of the shell, seen through the gaps from outside and through the windows from within."""
        cuts = [Cut(c.name, c.g, gap=0, roll=0, near=0.3, true=0.004) for c in lines_of(s.P) if any(c.name.startswith(h) for h in holes) and not c.mark]; n = Net(s.skin, 0.16 if L.Q else 0.35); n.lines(cuts); n.refine(18 if L.Q else 40, 0.07 if L.Q else 0.16, 0.30 if L.Q else 0.7); b = n.panels(False)['body']; m = Mesh(b.p - b.base * d, b.base, b.p[:, :2], b.t); return m

def car(K, P, shape_=shape):
    c = Car(K, P, shape_); X = P['lines']; hi = L.Q; W2 = P['W'] / 2; paint = P['paint']; (xf, xr), r = P['axles'], P['wheel']; ra = r + P['arch']; kg = P['kg']; dark = 'trim_dark'; blk = 'gloss_black'; clad = P.get('clad', 'plastic_black')
    # ---- the shell: skin, lining, floor, arches
    b = c.piece('shell', 'steel', kg['shell']); have = {q.name for q in lines_of(P)}; c.panel(b, 'body', paint, 0.016, ([('cowl', clad)] if 'cowl' in have else []) + ([('frame', blk)] if 'frame' in have else []) + ([('skirt', clad)] if P.get('skirt') else []) + P.get('body_marks', [])); c.panel(b, 'flap_r', paint, 0.008); m = c.lining(); b.add(m, dark, False); b.add(Mesh(m.p, -m.n, m.uv, m.t[:, ::-1]), P.get('headlining', 'cabin_grey'), False)
    ho = P['H_roof'] if 'H_roof' in P else P['H']; hy = lambda x: float(c.skin.side(x, 0.55)[0][2]); y0 = float(cur(P['sill'])(0.0)); yb = float(cur(P['belt'])(-0.4)); x0, x1 = c.skin.box[0][0], c.skin.box[1][0]
    b.bulk = P['bulk'] if 'bulk' in P else [box((x1 - 0.62 - (xf - 0.15), 0.42, W2 * 1.55), 0, 0).move((x1 - 0.62 + xf - 0.15) / 2, 0.50, 0), box((xf - xr - 2 * ra + 0.10, yb - y0 - 0.25, W2 * 1.80), 0, 0).move((xf + xr) / 2, (yb + y0) / 2 - 0.10, 0), box((xr + ra - x0 - 0.35, 0.50, W2 * 1.50), 0, 0).move((xr + ra + x0 + 0.35) / 2, 0.55, 0), box((P['roof_len'][0] - P['roof_len'][1], 0.05, W2 * 1.15), 0, 0).move(sum(P['roof_len']) / 2, ho - 0.055, 0)]
    f0, f1, fy = P.get('floor_at', (xr + ra - 0.125, xf - ra + 0.125, y0 + 0.035)); b.add(box((f1 - f0, 0.05, W2 * 1.72), 0.01, 1).move((f0 + f1) / 2, fy, 0), 'carpet', False)
    if P.get('tray', True): b.add(box((x1 - x0 - 0.65, 0.03, W2 * 1.35), 0.01, 1).move((x0 + x1) / 2, y0 + 0.015, 0), 'plastic_black', False)
    zo = W2 - 0.05
    for q in P.get('arches', (xf, xr)):
        for sg in (-1, 1):
            t = np.linspace(rad(-14), rad(194), seg(28, 9) + 1); zi = W2 - 0.36; row = [[(q + (ra + 0.006) * math.cos(a), r + (ra + 0.006) * math.sin(a), sg * z) for a in t] for z in (zi, zo - 0.02)]; g = grid(row); ctr = np.array((q, r, 0)); g = g if ((ctr - g.p) * (1, 1, 0) * g.n).sum(1).mean() > 0 else Mesh(g.p, -g.n, g.uv, g.t); b.add(L.fix(g), 'plastic_black', False)
            pts = np.array([(q + (ra + 0.006) * math.cos(a), r + (ra + 0.006) * math.sin(a)) for a in t]); b.add(L.fix(Mesh(np.vstack([[(q, r, sg * zi)], np.column_stack([pts, np.full(len(pts), sg * zi)])]), np.tile((0, 0, sg), (len(pts) + 1, 1)), np.zeros((len(pts) + 1, 2)), np.array([(0, i + 1, i + 2) for i in range(len(pts) - 1)]))), 'plastic_black', False)
        b.add(cyl(0.032, 2 * W2 - 0.36, n=16, along='z').move(q, r, 0), 'steel_dark', False)
    # ---- the cabin: dashboard, wheel, seats
    cab = P['cabin']; xd, yd = cab['dash']; wd = cab.get('width', 1.30); oz = cab.get('off', 0.0); D = merge(box((0.46, 0.16, wd), 0.05, 4).rot('z', -8).move(xd + 0.05, yd - 0.05, 0), box((0.24, 0.24, wd * 0.98), 0.05, 3).move(xd + 0.10, yd - 0.22, 0)); b.add(D.move(0, 0, oz), 'dash', False); b.add(box((0.055, 0.05, 0.34), 0.018, 3).move(xd - 0.10, yd + 0.048, -cab['drive']), 'dash', False); b.add(box((0.012, 0.150, 0.27), 0.004, 2).rot('z', 12).move(xd - 0.17, yd + 0.055, oz + (0.40 if oz else 0)), 'screen_dark', False); b.add(box((0.010, 0.085, 0.26), 0.003, 1).rot('z', 18).move(xd - 0.13, yd + 0.052, -cab['drive']), 'screen_dark', False)
    if hi:
        b.add(merge([box((0.012, 0.045, 0.13), 0.003, 1).rot('z', 4).move(xd - 0.178, yd - 0.05, z + oz) for z in (-wd / 2 + 0.10, -0.075, 0.075, wd / 2 - 0.10)]), 'plastic_black', False); oz or b.add(box((0.62, 0.16, 0.19), 0.03, 3).move(xd - 0.42, y0 + 0.17, 0), 'dash', False); b.add(cyl(0.018, 0.10, 0.024, n=20, bevel=0.01).rot('z', 12).move(xd - 0.36, y0 + 0.30, oz), 'plastic_black', False); oz or b.add(tube([(xd - 0.36, y0 + 0.24, 0), (xd - 0.36, y0 + 0.30, 0)], 0.02, 12), 'leather_black', False)
    zd = -cab['drive']; a = np.linspace(0, 2 * math.pi, seg(48, 14) + 1)[:-1]; sw = [(tube(np.stack([0 * a, 0.182 * np.sin(a), 0.182 * np.cos(a)], 1), 0.0155, 12, closed=True), 'leather_black'), (merge(ball(0.062, 22, (0.45, 1, 1.15)), box((0.018, 0.034, 0.33), 0.006, 2), box((0.018, 0.17, 0.034), 0.006, 2).move(0, -0.085, 0)), 'plastic_black')]
    for m, f in sw: b.add(m.rot('z', 24).move(xd - 0.30, yd - 0.055, zd), f, False)
    b.add(cyl(0.030, 0.26, n=14, along='x').rot('z', -24).move(xd - 0.17, yd - 0.10, zd), 'plastic_black', False)
    for x, z, kw in cab['seats']:
        for m, f in seat(cab.get('cloth', 'seat_dark'), **kw): b.add(m.move(x, y0 + cab.get('floor', 0.06), z), f, False)
    # ---- glass
    for n in ('windscreen', 'backlight'):
        if n in c.pan: q = c.piece(n, 'float' if n == 'windscreen' else 'glass', kg[n]); c.panel(q, n, 'car_glass', 0.005); K.join(b if n == 'windscreen' or X.get('plate_on') != 'gate' else 'gate', q, 5200, 5200, reach=0.05)
    # ---- doors with their glass, handles and mirrors
    for n, _, _ in X['doors']:
        for s_, sg in (('l', -1), ('r', 1)):
            d = c.piece(f'{n}_{s_}', 'steel', kg['door']); c.panel(d, f'{n}_{s_}', paint, 0.018, [('frame', blk)] + ([('skirt', clad)] if P.get('skirt') else [])); c.inner(d, f'{n}_{s_}', P.get('door_lining', 'cabin_grey')); gate_x = X['doors'][0 if n == 'door_f' else -1]
            K.join(b, d, 22000, 26000, reach=0.05); hx, hyy = X['handles'][n]; p = c.flank([hx], [hyy], 0.0, sg)[0]; nn = c.skin.normal(c.flank([hx], [hyy]))[0]; tilt_ = math.degrees(math.atan2(nn[1], nn[2]))
            if hi: cup = plate(circle(0.036, 36) * (1.45, 0.62), 0.0016, bevel=0.0006, axis='z').rot('x', -tilt_); d.add((cup if sg > 0 else cup.mirror('z')).move(*(p + nn * (1, 1, sg) * 0.0004)), blk, False)
            h = box((0.185, 0.026, 0.014), 0.0065, 3).rot('x', -tilt_).move(0, 0, 0.026); h = h if sg > 0 else h.mirror('z'); d.add(h.move(*p), P.get('handle', paint), False); d.add(merge([(lambda q: q if sg > 0 else q.mirror('z'))(box((0.018, 0.016, 0.026), 0.003, 1).move(x, 0, 0.012)) for x in (-0.078, 0.078)]).move(*p), blk, False)
            for w, _, _ in X['windows']:
                if X['window_of'].get(w) == n: g = c.piece(f'{w}_{s_}', 'glass', kg['pane']); c.panel(g, f'{w}_{s_}', 'car_glass', 0.005); K.join(d, g, 1800, 1800, reach=0.05)
            if n == 'door_f' and not P.get('own_mirrors'):
                mx, my = X['mirror'][:2]; big = P.get('mirror_size', (1, 1, 1)); mz = float(c.flank([mx + 0.045], [my - 0.075 * big[1]])[0][2]) + 0.152 * big[2]; mm = c.piece(f'mirror_{s_}', 'pvc', 1.1); q = box((0.115, 0.125, 0.205), 0.048, 5); f = lambda p: np.stack([p[:, 0] * (1 - 0.9 * p[:, 2]) + 0.035 * np.clip(p[:, 2] / 0.1, -1, 1), p[:, 1] * (1 - 1.1 * p[:, 2]), p[:, 2]], 1); q = q.bend(f); arm = tube(curve([(0.045, -0.075, -0.16), (0.03, -0.062, -0.10), (0.0, -0.045, -0.04)], 8), 0.017, 14); face = plate(poly_round([(-0.066, -0.040), (0.064, -0.034), (0.064, 0.034), (-0.066, 0.041)], 0.024, 5), 0.003, bevel=0.0008, axis='x').move(-0.0565, 0.0, 0.0)
                for g_, fn in ((q, paint), (arm, blk), (face, 'mirror')): g_ = g_ if sg > 0 else g_.mirror('z'); mm.add(g_.move(mx, my, sg * mz), fn, None if fn == paint else False)
                if hi: ind = box((0.010, 0.012, 0.10), 0.004, 2).rot('y', -14).move(0.055, 0.004, 0.020); mm.add((ind if sg > 0 else ind.mirror('z')).move(mx, my, sg * mz), 'amber', False)
                mm.parts = [(m.bend(lambda p: (p - (mx, my, sg * mz)) * big + (mx, my, sg * mz)) if big != (1, 1, 1) else m, a_, h_ if not isinstance(h_, Mesh) else h_) for m, a_, h_ in mm.parts]; K.join(d, mm, 420, 420, reach=0.05)
    if hi and X['doors']:                                                         # the strip under the windows, each door with its own length of it
        bx = np.linspace(*X['belt_trim'], 60); by = cur(X['belt_y'])(bx); own = np.array([next((i for i, (n, o, rr) in enumerate(X['doors']) if dist(outline(o, rr), np.array([[x, y]]))[0] < -0.004), -1) for x, y in zip(bx, by)])
        for i in set(own.tolist()):
            k = np.flatnonzero(own == i)
            if len(k) < 3: continue
            for s_, sg in (('l', -1), ('r', 1)): (b if i < 0 else c.made[f"{X['doors'][i][0]}_{s_}"]).add(tube(c.flank(bx[k], by[k], 0.0015, sg), 0.0034, 6), P.get('trim', 'chrome'), False)
    # ---- lids
    if 'bonnet' in c.pan: q = c.piece('bonnet', 'steel', kg['bonnet']); c.panel(q, 'bonnet', paint, 0.02, [('cowl', clad)]); c.inner(q, 'bonnet', dark, 0.022); K.join(b, q, 7000, 9000, reach=0.05)
    for n in ('gate', 'boot'):
        if n in c.pan: q = c.piece(n, 'steel', kg['gate']); c.panel(q, n, paint, 0.02); c.inner(q, n, 'cabin_grey' if P.get('gate_on') != 'engine' else dark, 0.03); K.join(b, q, 14000, 16000, reach=0.05)
    # ---- bumpers, with the mouths in the front one
    f = c.piece('bumper_f', 'pvc', kg['bumper']); c.panel(f, 'bumper_f', paint, 0.02, [(n, clad) for n in ('lip', 'skirt') if n in have][:1]); K.join(b, f, 4200, 5200, reach=0.05); e = b
    if 'bumper_b' in c.pan: e = c.piece('bumper_b', 'pvc', kg['bumper'] * 0.9); c.panel(e, 'bumper_b', paint, 0.02, [('valance', clad)] if any(m[0] == 'valance' for m in X.get('tail_marks', [])) else [('skirt', clad)]); K.join(b, e, 4200, 5200, reach=0.05)
    for n, o, rr in X.get('mouths', []):
        if n not in c.pan: continue
        g = c.pan[n]; f.add(Mesh(g.p - g.base * 0.05, g.base, g.p[:, :2], g.t), 'black_board', False); ys = [p[1] for p in o]; lo, hi_ = min(ys), max(ys)
        for y in np.linspace(lo, hi_, X.get('slats', {}).get(n, 3) + 2)[1:-1]: zw = np.interp(y, [lo, hi_], [o[0][0], o[-1][0]]) - 0.008; f.add(tube(c.face(y, zw, -0.018), X.get('slat_r', 0.005), 8), P.get('grille', blk), False)
        if hi and n in X.get('mesh', ()): f.add(merge([tube(np.vstack([c.skin.ahead(np.linspace(lo + 0.004, hi_ - 0.004, 5), z)]) - (0.026, 0, 0), 0.0024, 5, cap=False) for z in np.arange(-o[0][0] + 0.03, o[0][0] - 0.02, 0.026)]), blk, False)
    # ---- lamps
    for s_, sg in (('l', -1), ('r', 1)):
        side = (lambda m: m if sg > 0 else m.mirror('z')); n = c.piece(f'lamp_{s_}', 'acrylic', 2.4); pn = c.pan[f'lamp_{s_}']; n.add(pn.mesh(0.004 if hi else None), 'clear_lens'); n.add(Mesh(pn.p - pn.base * 0.042, pn.base, pn.p[:, :2], pn.t), blk, False); K.join(b, n, 1500, 1500, reach=0.06)
        if hi: w = pn.mesh(0.046); k = len(pn.p); q = w.t[(w.t >= k).all(1)]; n.add(L.fix(Mesh(w.p, -w.n, w.uv, q)), blk, False)
        for u, y, rr in X['beams']: p = c.nose(u, y); nn = c.skin.normal(p[None])[0]; q = p - nn * 0.030; q[2] *= 1; m1 = lathe([(rr * 0.80, -0.020), (rr, 0.004), (rr * 1.10, 0.007), (rr * 1.10, 0.0), (rr * 1.02, -0.020)], 36).rot('z', -90); m2 = lathe([(0, 0.012), (rr * 0.4, 0.0105), (rr * 0.74, 0.004), (rr * 0.82, -0.004)], 32, 60).rot('z', -90); n.add(side(m1.move(*q)), 'chrome', False); n.add(side(m2.move(*q)), 'beam', False)
        n.add(side(tube(c.nose_path(X['drl'], -0.010), X.get('drl_r', 0.0052), 8)), 'drl', False)
        if 'tail' not in X: continue
        t = c.piece(f'tail_{s_}', 'acrylic', 1.4); pn = c.pan[f'tail_{s_}']; t.add(pn.mesh(0.004 if hi else None), 'red_lens'); t.add(Mesh(pn.p - pn.base * 0.030, pn.base, pn.p[:, :2], pn.t), 'tail_house', False); K.join(b, t, 1500, 1500, reach=0.06)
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
    for sg, who, at in ((1, f, X['plate_f']),) + (((-1, 'gate' if X.get('plate_on') == 'gate' and 'gate' in c.made else e, X['plate_b']),) if 'plate_b' in X else ()):
        who = c.made[who] if isinstance(who, str) else who; y = at; p = c.skin.ahead(y, 0.0, sg)[0]; nn = c.skin.normal(p[None])[0]; tl = math.degrees(math.atan2(nn[1], abs(nn[0]))); g = [(box((0.520, 0.112, 0.007), 0.003, 1), 'plate_white'), (box((0.534, 0.126, 0.030), 0.004, 1).move(0, 0, -0.014), 'plastic_black')] + [(letters(P.get('reg', 'LAB 2612'), 0.072).move(0, -0.036, 0.0032), 'plate_ink')]
        for m, fn in g: who.add(m.rot('x', -min(12, tl) * 0.6).rot('y', 90 * sg).move(*(p + (0.012 * sg, 0, 0))), fn, False)
    if 'bonnet' in c.pan or P.get('radiator'):
        fr = float(c.skin.ahead((X['plate_f'] + y0) / 2 + 0.05, 0.0)[0][0]); yb_ = (X['plate_f'] + y0) / 2 + 0.06; W_ = min(W2 * 1.35, 1.5); bow_ = np.linspace(-W_ / 2, W_ / 2, seg(14, 4)); b.add(sweep([(-0.028, -0.055), (0.028, -0.055), (0.028, 0.055), (-0.028, 0.055)], np.stack([fr - 0.13 - 0.11 * (bow_ / (W_ / 2)) ** 2, np.full(len(bow_), yb_), bow_], 1)), 'galv', False); b.add(merge([box((0.42, 0.10, 0.075), 0.004, 1).move(fr - 0.42, yb_, s * W2 * 0.52) for s in (-1, 1)]), 'steel_dark', False)
        rh = min(0.44, 0.62 * ((float(cur(P['top'])(fr - 0.4)) if 'top' in P else 1.2) - y0)); ry = y0 + 0.07 + rh / 2; b.add(box((0.035, rh, W2 * 0.80), 0.004, 1).move(fr - 0.30, ry, 0), 'plastic_black', False); b.add(box((0.020, rh * 0.88, W2 * 0.70), 0, 0).move(fr - 0.278, ry, 0), 'grey_metal', False)
        if 'bonnet' in c.pan: xw = xd + 0.27; yw = np.linspace(y0 + 0.02, float(cur(P['top'])(xw)) - 0.045, 6); zw = c.flank([xw], np.minimum(yw, 9))[:, 2] - 0.05; b.add(plate([(a, q) for a, q in zip(-zw, yw)][::-1] + [(a, q) for a, q in zip(zw, yw)], 0.012, bevel=0, axis='x').move(xw, 0, 0), dark, False)      # the wall between engine and feet
        if hi:
            b.add(merge([box((0.004, 0.0035, W2 * 0.70), 0, 0).move(fr - 0.266, y, 0) for y in np.arange(ry - rh * 0.43, ry + rh * 0.43, 0.012)]), 'alu', False); b.add(merge([lathe([(0.150, -0.02), (0.160, -0.02), (0.160, 0.02), (0.150, 0.02)], 40).rot('z', 90).move(fr - 0.335, ry, s * W2 * 0.19) for s in (-1, 1)]), 'plastic_black', False)
            if 'bonnet' in c.pan: hx_ = xf + 0.05; hy_ = float(cur(P['top'])(hx_)) - 0.16; b.add(box((0.17, 0.19, 0.24), 0.008, 2).move(hx_ - 0.10, hy_ - 0.06, -W2 * 0.55), 'plastic_black', False); b.add(cyl(0.055, 0.13, n=20, bevel=0.012).move(hx_ - 0.05, hy_ - 0.02, W2 * 0.52), 'white', False); b.add(cyl(0.032, 0.03, n=16, bevel=0.006).move(hx_ - 0.05, hy_ + 0.055, W2 * 0.52), 'plastic_black', False); b.add(tube(smooth([(fr - 0.34, ry + rh * 0.4, 0.18), (hx_ + 0.20, hy_ - 0.02, 0.22), (hx_ + 0.02, hy_ - 0.03, 0.10)], 0.08, 6), 0.021, 10), 'rubber', False); b.add(tube(smooth([(hx_ - 0.16, hy_ + 0.02, -0.28), (hx_ - 0.02, hy_ + 0.04, -0.12), (hx_ + 0.10, hy_ + 0.02, -0.16)], 0.06, 6), 0.030, 12), 'plastic_black', False)
    # ---- wheels, engine, pipe
    z = P['track'] / 2
    for n, q, s_ in (('wheel_fl', xf, -1), ('wheel_fr', xf, 1), ('wheel_bl', xr, -1), ('wheel_br', xr, 1)) if not P.get('own_wheels') else ():
        w = wheel(c.P, n, P.get('rims', 'twin')); c.made[n] = w; place(w, (q, r, s_ * z), None if s_ > 0 else ('y', 180)); K.join(b, w, 60000, 80000, at=(q, r, s_ * z), n=(0, 0, s_), size=(0.34, 0.34))
    en = c.piece('engine', 'castiron', kg['engine']); ex = P.get('engine_at', (xf + 0.12, 0.47)); en.add(merge(box((0.46, 0.44, 0.52), 0.03, 2).move(ex[0], ex[1], 0.10), box((0.34, 0.34, 0.40), 0.03, 2).move(ex[0] - 0.04, ex[1] - 0.06, -0.34)), 'steel_dark'); hi and en.add(box((0.40, 0.05, 0.42), 0.02, 3).move(ex[0], ex[1] + 0.24, 0.10), 'plastic_black', False); K.join(b, en, 40 * 9.81 * kg['engine'] * 1.6, 40 * 9.81 * kg['engine'] * 1.6, reach=0.2)
    if P.get('pipe', True):
        t = c.piece('exhaust', 'stainless', 13); zp = P.get('pipe_z', 0.42); yy = y0 - 0.012; t.add(tube(smooth([(xf - 0.45, yy, 0.12), (xr + 0.60, yy, 0.12), (xr + 0.28, yy + 0.02, 0.05), (xr - 0.12, yy + 0.05, 0.20), (x0 + 0.40, yy + 0.05, zp)], 0.08, 5), 0.026, 14), 'galv', False); t.add(cyl(0.085, 0.36, n=26, bevel=0.012, along='z').scale(1.25, 0.8, 1).move(x0 + 0.42, yy + 0.05, zp - 0.12), 'galv'); t.add(lathe([(0.030, 0), (0.030, 0.19), (0.027, 0.19), (0.026, 0.02), (0, 0.02)], 26).rot('z', 90).move(x0 + 0.21, yy + 0.035, zp), 'chrome', False); K.join(b, t, 5200, 5200, reach=0.3)
    return c

# ---------- how it crumples: the blocks that things run into, and that fold up (engine/cars.ts) ----------
FRONT, BACK, TOP, BOTTOM, RIGHT, LEFT = 1, 2, 4, 8, 16, 32
def crumple(c, slabs, wheels, weigh, core='shell', **more):
    """slabs: (x0, x1, [(y0, y1), ...], [z edges as shares of half the width], owner, what it is: 0 nose, 1 flank, 2 tail, 3 cabin, 4 thin panels, 5 frame). Every block's free faces are laid on the skin. A block: its six sides, which of them are free, its slab, row and column, the piece it belongs to, and what it is."""
    shell = c.made[core]; shell.mass += weigh - sum(p.mass for p in c.K.pieces); assert shell.mass > 200, shell.mass
    K, P, sk = c.K, c.P, c.skin; W2 = P['W'] / 2; names = [p.name for p in K.pieces]; out = []
    every = [(i, j, k, x0, x1, *row, a * W2, b * W2, own, sort) for i, (x0, x1, rows, zs, own, sort) in enumerate(slabs) for j, row in enumerate(rows) for k, (a, b) in enumerate(zip(zs[:-1], zs[1:]))]
    def there(x, y, z, own): return own != 'shell' or sk.at(np.array([[x, y, z]]))[0] < 0.0
    solid = [q for q in every if there((q[3] + q[4]) / 2, (q[5] + q[6]) / 2, (q[7] + q[8]) / 2, q[9])]
    def covered(q, ax, sg):
        """How much of this side of a block has another block against it."""
        lo, hi = [q[3], q[5], q[7]], [q[4], q[6], q[8]]; o = [a for a in range(3) if a != ax]; full = np.prod([hi[a] - lo[a] for a in o]); s_ = 0
        for r in solid:
            if r is q: continue
            l2, h2 = [r[3], r[5], r[7]], [r[4], r[6], r[8]]; e = hi[ax] if sg > 0 else lo[ax]; f = l2[ax] if sg > 0 else h2[ax]
            if abs(e - f) < 0.02: s_ += np.prod([max(0, min(hi[a], h2[a]) - max(lo[a], l2[a])) for a in o])
        return s_ / full
    for q in solid:
        i, j, k, x0, x1, y0, y1, z0, z1, own, sort = q; B = [x0, x1, y0, y1, z0, z1]; free = 0; u = np.linspace(0.12, 0.88, 5); G = lambda a, b: a + (b - a) * u
        for bit, ax, sg in ((FRONT, 0, 1), (BACK, 0, -1), (TOP, 1, 1), (BOTTOM, 1, -1), (RIGHT, 2, 1), (LEFT, 2, -1)):
            if covered(q, ax, sg) > 0.6: continue
            free |= bit
            if own != 'shell' or bit == BOTTOM: continue
            A, Bb = np.meshgrid(*[G(a, b) for n, (a, b) in enumerate(((x0, x1), (y0, y1), (z0, z1))) if n != ax]); A, Bb = A.ravel(), Bb.ravel(); s0 = {0: np.stack([np.full(25, (x0 + x1) / 2), A, Bb], 1), 1: np.stack([A, np.full(25, (y0 + y1) / 2), Bb], 1), 2: np.stack([A, Bb, np.full(25, (z0 + z1) / 2)], 1)}[ax]
            ins = sk.at(s0) < 0
            if not ins.any(): continue
            e = s0[ins].copy(); e[:, ax] += 3 * sg; p = sk.ray(s0[ins], e)[:, ax]; v = float(np.quantile(p, 0.72 if sg > 0 else 0.28)); b = B[2 * ax + (sg > 0)]; out_ = (v - b) * sg; B[2 * ax + (sg > 0)] = b + sg * min(out_, (0.25 if sort == 3 else 0.06) if ax == 0 else 0.06)
        if min(B[1] - B[0], B[3] - B[2], B[5] - B[4]) < 0.05: continue
        out.append([round(float(v), 4) for v in B] + [free, i, j, k, names.index(own), sort])
    ex, ey = P.get('engine_at', (P['axles'][0] + 0.12, 0.47)); K.note['car'] = dict(core=names.index(core), cells=out, wheels=[[round(float(v), 4) for v in w[:5]] + [names.index(w[5]), w[6]] for w in wheels], hard=[round(v, 3) for v in (ex - 0.21, ex + 0.23, ey - 0.22, ey + 0.24, -0.50, 0.36)], box=[round(float(v), 4) for v in sk.box.T.ravel()], **more)
_5 = [-1, -0.62, -0.22, 0.22, 0.62, 1]; _4 = [-1, -0.5, 0, 0.5, 1]; _2 = [-1, 0, 1]
def four(P, t=None, w=None): (xf, xr), z = P['axles'], (t or P['track']) / 2; return [(q, P['wheel'], s * z, P['wheel'], w or P.get('tyre', 0.205), f'wheel_{a}{b}', int(q > 0)) for a, q in (('f', xf), ('b', xr)) for b, s in (('l', -1), ('r', 1))]
def folds(c, fire, boot, roof, n=4, back=True):
    """The blocks of a car with a bonnet: five across in front, four behind, the doors in slices, the cabin over them."""
    P = c.P; lo, hi = c.skin.box; at = lambda key, x: float(cur(P[key])(x)); belt = at('belt', -0.3) + 0.01; e = lambda a, b, k: [(a + (b - a) * i / k, a + (b - a) * (i + 1) / k) for i in range(k)]; sf, sb, sm = at('sill', P['axles'][0] + 0.3) + 0.02, at('sill', P['axles'][1] - 0.3) + 0.03, at('sill', 0) + 0.01; h, d = at('top', P['axles'][0]) - 0.02, at('top', (lo[0] + boot) / 2) - 0.02
    s = [(fire, hi[0], [(sf, (sf + h) / 2), ((sf + h) / 2, h)], _5, 'shell', 0)] + [(a, b, [(sm, belt)], _2, 'shell', 1) for a, b in e(boot, fire, n)] + [(a, b, [(belt, P['H'])], _2, 'shell', 3) for a, b in e(roof[0], roof[1], 3)]
    if back: s.append((lo[0], boot, [(sb, (sb + d) / 2), ((sb + d) / 2, d)], _4, 'shell', 2))
    return s

HATCH.update(paint='car_paint', track=1.50, roof_len=(0.2, -1.45), rims='twin', arch=0.040, cabin=dict(dash=(0.63, 0.865), drive=0.36, seats=[(-0.18, -0.36, {}), (-0.18, 0.36, {}), (-1.02, -0.40, dict(w=0.46, back=0.54, rake=-24)), (-1.02, 0.40, dict(w=0.46, back=0.54, rake=-24)), (-1.02, 0.0, dict(w=0.34, back=0.50, rake=-24, head=False))]),
    kg=dict(shell=640, windscreen=11.5, backlight=5.5, door=21, pane=3.6, bonnet=13, gate=19, bumper=7, engine=205))
HATCH['lines'].update(handles=dict(door_f=(-0.075, 0.842), door_b=(-1.035, 0.872)), window_of=dict(glass_f='door_f', glass_b='door_b'), mirror=(0.585, 1.010, 0.90), belt_trim=(0.625, -1.16), belt_y=[(0.70, 0.957), (-0.15, 0.972), (-1.25, 1.004)],
    beams=[(-1.36, 0.643, 0.026), (-1.18, 0.655, 0.026)], drl=[(-1.470, 0.628), (-1.22, 0.631), (-0.98, 0.676), (-0.79, 0.742)], tail_lines=[[(-1.40, 0.818), (-1.10, 0.800), (-0.84, 0.822)], [(-1.40, 0.862), (-1.10, 0.882), (-0.80, 0.905)]], wipers=[(-0.52, 0.02, 0.05), (0.04, 0.56, 0.05)], fin=-1.30, badge=(0, 0.700), plate_f=0.520, plate_b=0.745, plate_on='gate', slats=dict(grille=1, intake=2), mesh=('intake',))

@kit('car_hatch', (3.95, 1.45, 1.72), base=(0, 0, 0), carry=60000, label='Hatchback', made='Pressed steel, 1.15 tonnes')
def hatch(K): c = car(K, HATCH); crumple(c, folds(c, 0.66, -1.16, (-1.70, 0.55)), four(HATCH), 1150)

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
def sedan(K): c = car(K, SEDAN); crumple(c, folds(c, 0.98, -1.10, (-1.15, 0.70)), four(SEDAN), 1550)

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
        q = c.piece('glass_q_' + 'lr'[sg > 0], 'glass', 2.6); c.panel(q, 'glass_q_' + 'lr'[sg > 0], 'car_glass', 0.005); K.join(b, q, 1800, 1800, reach=0.05)
        if L.Q:                                                                    # rails along the roof
            x = np.linspace(0.05, -1.72, 24); z = np.interp(x, [-1.8, -0.4, 0.1], [0.575, 0.625, 0.595]); p = c.skin.above(x, z); lift = 0.034 * np.clip(np.minimum((0.05 - x) / 0.10, (x + 1.72) / 0.10), 0, 1) ** 0.6; p[:, 1] += lift; p[:, 2] *= sg; b.add(tube(p, 0.0125, 10, round_end=True), 'brushed', False)
    crumple(c, folds(c, 0.92, -1.12, (-2.10, 0.62)), four(SUV), 2200)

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
    c = car(K, PICKUP); b = c.made['shell']; e = c.piece('bed', 'steel', PICKUP['kg']['bed']); c.panel(e, 'bed_side', 'car_paint', 0.016, [('skirt', 'plastic_black')]); K.join(b, e, 160000, 160000, reach=0.06); K.join(e, 'gate', 14000, 14000, reach=0.06); K.join(e, 'bumper_b', 6000, 6000, reach=0.06)
    y = 0.80; x0, x1 = -2.83, -1.085; w = 0.785; t = 'bed_liner'; X = (x0 + x1) / 2; W = x1 - x0; e.bulk = [box((W, 0.05, 2 * w), 0, 0).move(X, y - 0.02, 0)] + [box((W + 0.1, 0.42, 0.12), 0, 0).move(X, 1.03, s * 0.93) for s in (-1, 1)] + [box((0.06, 0.42, 2 * w), 0, 0).move(x1, 1.03, 0)]
    e.add(box((W, 0.02, 2 * w + 0.03), 0.004, 1).move(X, y - 0.01, 0), t, False); e.add(merge(*[box((W, 0.46, 0.02), 0.004, 1).move(X, y + 0.22, s * (w + 0.012)) for s in (-1, 1)], box((0.02, 0.46, 2 * w), 0.004, 1).move(x1 + 0.0, y + 0.22, 0)), t, False); c.made['gate'].add(box((0.03, 0.44, 2 * w - 0.02), 0.005, 1).move(-2.865, 1.00, 0), t, False)
    e.add(merge([box((0.92, 0.26, 0.23), 0.05, 3).move(-1.70, y + 0.12, s * (w - 0.10)) for s in (-1, 1)]), t, False)
    if L.Q: e.add(merge([box((W - 0.06, 0.012, 0.045), 0.005, 1).move(X, y + 0.005, z) for z in np.linspace(-0.66, 0.66, 12)]), t, False)
    b.add(merge([box((5.1, 0.15, 0.08), 0.01, 1).move(-0.05, 0.50, s * 0.42) for s in (-1, 1)]), 'steel_dark', False)
    crumple(c, folds(c, 1.33, -1.03, (-0.90, 1.05), back=False) + [(a, b, [(0.42, 0.80)], _4, 'bed', 2) for a, b in ((-2.912, -2.0), (-2.0, -1.03))] + [(a, b, [(0.80, 1.255)], q, 'bed', 4) for a, b in ((-2.84, -1.94), (-1.94, -1.03)) for q in ([-0.99, -0.77], [0.77, 0.99])] + [(-2.912, -2.842, [(0.80, 1.255)], _4, 'gate', 4)], four(PICKUP), 2600)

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
    marks=[('frame', [(1.664, 1.243, 0.02), (1.212, 1.826, 0.11), (1.045, 1.942, 0.09), (0.645, 1.958, 0.03), (0.635, 1.243, 0.03)], 0.05), ('skirt', [(-3.2, 0.0), (3.2, 0.0), (3.2, 0.56), (2.16, 0.56, 0.02), (1.2, 0.330), (-1.0, 0.330), (-3.2, 0.36)], 0.02)], top_marks=[('cowl', [(0.850, 1.62, 0.02), (0.850, 1.948, 0.02), (0.35, 2.110, 0.3)], 0.02)],
    handles=dict(door_f=(0.735, 1.090), slide=(0.470, 1.100)), window_of=dict(glass_f='door_f'), mirror=(1.560, 1.440), belt_trim=(1.62, 0.66), belt_y=[(1.7, 1.240), (0.6, 1.245)],
    beams=[(-1.88, 0.872, 0.034), (-1.68, 0.905, 0.030)], drl=[(-2.02, 0.815), (-1.70, 0.816), (-1.44, 0.940), (-1.385, 1.055)], tail_lines=[[(-1.765, 0.81), (-1.765, 1.25)]], wipers=[(-0.66, 0.02, 0.06), (0.04, 0.70, 0.06)], fin=None, badge=(0, 0.870), plate_f=0.600, plate_b=0.360)
VAN.update(L_end=2.45, crease=0.06, mirror_size=(1.0, 1.55, 1.05), paint='car_paint', track=1.74, roof_len=(0.9, -2.5), rims='steel', spokes=8, wheel_kg=24, pipe_z=0.60, cabin=dict(dash=(1.55, 1.180), drive=0.46, width=1.66, floor=0.36, seats=[(0.95, -0.50, {}), (0.95, 0.46, dict(w=0.80))]),
    kg=dict(shell=1500, windscreen=20, backlight=6, door=34, pane=5.0, bonnet=16, gate=34, bumper=10, engine=300), engine_at=(2.00, 0.55), handle='plastic_black', headlining='cabin_grey')
@kit('car_van', (5.4, 2.35, 2.02), base=(0, 0, 0), carry=90000, label='Van', made='Pressed steel, 2.4 tonnes')
def van(K):
    c = car(K, VAN); b = c.made['shell']
    for n in ('gate_l', 'gate_r'):
        q = c.piece(n, 'steel', 30); c.panel(q, n, 'car_paint', 0.018); c.inner(q, n, 'cabin_grey'); K.join(b, q, 16000, 18000, reach=0.05); s = -1 if n[-1] == 'l' else 1; p = c.skin.ahead(1.08, s * 0.10, -1)[0]; q.add(box((0.026, 0.19, 0.030), 0.008, 2).move(*(p - (0.014, 0, 0))), 'plastic_black', False)
        for y in (0.62, 1.25, 1.95): p = c.skin.ahead(y, s * 0.785, -1)[0]; q.add(box((0.020, 0.10, 0.050), 0.006, 2).move(*(p - (0.004, 0, 0))), 'plastic_black', False)
    y = np.linspace(0.42, 2.24, 14); z = c.flank([0.55], y)[:, 2] - 0.035; b.add(plate([(a, q) for a, q in zip(-z, y)][::-1] + [(a, q) for a, q in zip(z, y)], 0.02, bevel=0, axis='x').move(0.55, 0, 0), 'cabin_grey', False)                         # the bulkhead behind the seats
    if L.Q: b.add(merge([tube(c.flank([-0.52, -2.45], [1.215, 1.215], 0.002, s), 0.007, 8) for s in (-1, 1)]), 'plastic_black', False)       # the rails the doors slide on
    crumple(c, [(1.25, 2.70, [(0.23, 0.68), (0.68, 1.15)], _5, 'shell', 0), (0.62, 1.66, [(1.15, 1.76)], _2, 'shell', 3), (0.62, 1.25, [(0.23, 1.15)], _2, 'shell', 1), (0.62, 1.25, [(1.76, 2.35)], _2, 'shell', 3)] + [(a, b, [y], _2, 'shell', g) for a, b in ((-0.02, 0.62), (-0.76, -0.02), (-1.60, -0.76)) for y, g in (((0.23, 1.15), 1), ((1.15, 2.35), 3))] + [(-2.70, -1.60, [(0.28, 1.15), (1.15, 2.35)], _4, 'shell', 2)], four(VAN), 2400)

# ---------- things with a face as flat as a wall: truck cabs and buses ----------
def boxy(P):
    """The skin of a tall box with a bowed face, rounded corners and a cambered roof."""
    front, rear, half = cur(P['front']), cur(P['rear']), cur(P['half']); W2 = P['W'] / 2; top = P['H_roof']; ar = P.get('arches', P['axles']); r = P['wheel']; ra = r + P['arch']; k = dict(corner=0.14, back=0.06, roof=0.14, hem=0.04); k.update(P.get('k', {})); bow, bowr = P.get('bow', (0.05, 0.10)), P.get('bowr', (0.0, 0.0)); sill = cur(P['sill']); rc = P.get('rcrown', 0.05); dr, da = P.get('droop', (0.0, 0.0)); fl = P.get('flare', 0.012)
    def f(x, y, a):
        u = a / W2; W = half(y)
        if fl:
            for q in ar: d = np.hypot(x - q, y - r); W = W + fl * np.exp(-np.maximum(np.abs(d - ra - 0.02) - 0.02, 0) ** 2 / 0.0022) * (y > 0.02)
        nose = x - front(y) + bow[0] * u ** 2 + bow[1] * u ** 6; tail = rear(y) + bowr[0] * u ** 2 + bowr[1] * u ** 6 - x
        B = smax(smax(nose * 0.98, a - W, k['corner']), tail, k['back']); B = smax(B, y - (top - rc * u ** 2.2 - dr * np.maximum(x - da, 0) ** 2), k['roof']); return smax(B, sill(x) - y, k['hem'])
    bx = [(rear(1.2) - 0.02, 0.0, -W2), (front(1.2) + 0.02, P['H'], W2)]; return Skin(f, bx, (rear(1.2) + 0.7, front(1.2) - 0.7, P.get('eye', 1.2)))

def side_mirror(piece, foot, top, z0, out, h=0.40, w=0.20, sg=1, fin='plastic_black', small=True):
    """The tall mirrors of trucks and buses: two arms from the pillar, a big glass and a small wide-angle one under it."""
    side = lambda m: m if sg > 0 else m.mirror('z'); (x0, y0), (x1, y1) = foot, top; xm, zm = x0 + 0.13, z0 + out + w / 2; ym = (y0 + y1) / 2
    for a, b in ((foot, ym - h * 0.42), (top, ym + h * 0.42)): piece.add(side(tube(smooth([(a[0], a[1], z0 - 0.02), (a[0] + 0.05, a[1], z0 + out * 0.6), (xm, b, z0 + out + 0.02), (xm, b, zm)], 0.05, 5), 0.0125, 12)), fin, False)
    n = [(h, ym + 0.0)] + ([(h * 0.42, ym - h * 0.76)] if small else [])
    for hh, yy in n:
        q = box((0.095, hh, w), 0.035, 4).bend(lambda p: np.stack([p[:, 0] * (1 - 0.9 * np.clip((p[:, 2] / w) ** 2, 0, 1)), p[:, 1], p[:, 2]], 1)); piece.add(side(q.rot('y', 8).move(xm, yy, zm)), fin); piece.add(side(plate(poly_round([(-w * 0.43, -hh * 0.45), (w * 0.43, -hh * 0.45), (w * 0.43, hh * 0.45), (-w * 0.43, hh * 0.45)], 0.026, 5), 0.003, bevel=0.0008, axis='z').rot('y', -90).move(-0.0445, 0, 0).rot('y', 8).move(xm, yy, zm)), 'mirror', False)

# ---------- box truck ----------
TRUCK = dict(W=2.16, H=2.50, H_roof=2.50, axles=(2.700, -1.950), arches=(2.700,), wheel=0.420, arch=0.075, tyre=0.225, rim=0.246, eye=1.3, fold_line=False, shoulder=[(0, 9.0), (1, 9.0)], belt=[(0, 1.3), (1, 1.3)], sill=[(0, 0.52), (4, 0.52)],
    front=[(0.45, 3.66), (0.62, 3.745), (0.85, 3.790), (1.10, 3.800), (1.35, 3.785), (1.65, 3.715), (1.95, 3.615), (2.25, 3.490), (2.45, 3.385), (2.60, 3.29)], rear=[(0.4, 1.95), (2.6, 1.95)], half=[(0.45, 1.045), (0.65, 1.070), (0.95, 1.080), (1.32, 1.078), (1.42, 1.066), (1.80, 1.040), (2.20, 1.005), (2.55, 0.965)],
    k=dict(corner=0.22, back=0.05, roof=0.17, hem=0.05), bow=(0.06, 0.12), rcrown=0.05, droop=(0.03, 2.9), flare=0.010, net=0.13, near=0.16)
TRUCK['lines'] = dict(
    windows=[('glass_f', [(3.395, 1.330, 0.03), (3.090, 2.180, 0.09), (2.215, 2.200, 0.06), (2.205, 1.440, 0.05), (2.75, 1.420, 0.3)], 0.05)],
    screen_axis=((3.785, 1.36), (3.490, 2.25)), screen=[(0.965, 0.045, 0.06), (0.870, 0.920, 0.10)], screen_gate=3.0,
    lamp=[(-3.17, 0.700), (-3.17, 0.850), (-2.80, 0.880), (-2.46, 0.905, 0.02), (-2.50, 0.780), (-2.80, 0.690)],
    mouths=[('grille', [(0.62, 1.020), (0.70, 1.215)], 0.035), ('intake', [(0.52, 0.575), (0.56, 0.700)], 0.030)], slats=dict(grille=2, intake=1), slat_r=0.010, mesh=('intake',),
    doors=[('door_f', [(3.470, 1.010, 0.06), (3.500, 1.290, 0.10), (3.150, 2.262, 0.12), (2.145, 2.285, 0.06), (2.130, 0.985, 0.05), (2.92, 0.985, 0.10)], 0.05)],
    bumper_f=[(3.205, 0.05), (4.4, 0.05), (4.4, 0.945), (3.215, 0.945, 0.02)],
    marks=[('frame', [(3.424, 1.300, 0.03), (3.108, 2.206, 0.10), (2.190, 2.226, 0.06), (2.180, 1.412, 0.05), (2.75, 1.392, 0.3)], 0.05)], nose_marks=[('mask', [(0.80, 0.985), (0.93, 1.355)], 0.05)],
    handles=dict(door_f=(2.270, 1.265)), window_of=dict(glass_f='door_f'), belt_trim=(2.2, 2.21), belt_y=[(2.1, 1.30), (3.4, 1.30)],
    beams=[(-3.04, 0.775, 0.050), (-2.87, 0.780, 0.040)], drl=[(-3.15, 0.716), (-2.80, 0.706), (-2.53, 0.790), (-2.49, 0.890)], wipers=[(-0.80, -0.10, 0.06), (0.02, 0.72, 0.06)], badge=(0, 1.285), plate_f=0.815)
TRUCK.update(radiator=True, paint='car_paint', track=1.80, roof_len=(3.0, 2.1), rims='truck', spokes=10, hub=2.1, wheel_kg=62, dish=-0.030, bulk=[box((1.45, 0.36, 1.95), 0, 0).move(2.72, 1.14, 0), box((0.10, 1.05, 1.90), 0, 0).move(2.01, 1.80, 0), box((1.10, 0.07, 1.70), 0, 0).move(2.55, 2.44, 0)], floor_at=(2.02, 3.55, 1.00), tray=False, engine_at=(2.72, 0.82), pipe=False, own_wheels=True, handle='plastic_black', body_marks=[('mask', 'gloss_black')], own_mirrors=True,
    cabin=dict(dash=(3.33, 1.360), drive=0.52, width=1.86, floor=0.50, seats=[(2.62, -0.55, dict(w=0.52, rake=-14)), (2.62, 0.20, dict(w=0.46, rake=-12)), (2.62, 0.68, dict(w=0.46, rake=-12))]), kg=dict(shell=560, windscreen=24, door=44, pane=6.0, bumper=36, engine=480))

CRATE = [(-3.15 + 1.10 * i, 1.175 + 0.46 + 0.925 * j, s * 0.57) for j in range(2) for i in range(5) for s in (-1, 1) if not (j == 1 and i == 4)]
@kit('car_truck', (7.6, 3.3, 2.5), base=(0, 0, 0), carry=400000, label='Box truck', made='Steel cab and frame, riveted box, 9 tonnes laden')
def truck(K):
    hi = L.Q; c = car(K, TRUCK, boxy); b = c.made['shell']; (xf, xr), r = TRUCK['axles'], TRUCK['wheel']
    # ---- the frame: two long channels, cross members, axles, springs, tanks, guards
    ch = c.piece('frame', 'steel', 1500); rail = [merge(box((7.15, 0.20, 0.008), 0.001, 1).move(-0.13, 0.86, s * 0.40), box((7.15, 0.010, 0.065), 0.001, 1).move(-0.13, 0.955, s * 0.432), box((7.15, 0.010, 0.065), 0.001, 1).move(-0.13, 0.765, s * 0.432)) for s in (-1, 1)]; ch.add(merge(rail), 'steel_dark'); ch.add(merge([box((0.06, 0.16, 0.80), 0.004, 1).move(x, 0.86, 0) for x in (3.35, 1.75, 0.55, -0.7, -2.75, -3.62)]), 'steel_dark', False); K.join(b, ch, 350000, 350000, at=(2.72, 0.96, 0), n=(0, 1, 0), size=(1.2, 0.8)); K.join(ch, 'engine', 300000, 300000, reach=0.25)
    ch.add(merge([merge(cyl(0.055, 1.55, n=18, along='z').move(q, r, 0), ball(0.17 if q < 0 else 0.001, 22, (1.0, 1.0, 0.85)).move(q, r, 0)) for q in (xr, xf)]), 'steel_dark', False); ch.add(cyl(0.045, 3.9, n=16, along='x').move(0.05, 0.66, 0), 'steel_dark', False)
    if hi: ch.add(merge([tube(curve([(q - 0.62, 0.70 + 0.012 * k, s * 0.40), (q, 0.54 + 0.018 * k, s * 0.40), (q + 0.62, 0.70 + 0.012 * k, s * 0.40)], 12), 0.008, 6).scale(1, 1, 1) for q in (xf, xr) for s in (-1, 1) for k in range(4)]), 'steel_dark', False)
    ch.add(merge(cyl(0.255, 0.95, n=36, bevel=0.03, along='x').move(0.75, 0.72, -0.80), *([cyl(0.262, 0.035, n=36, bevel=0.004, along='x').move(0.75 + q, 0.72, -0.80) for q in (-0.28, 0.28)] if hi else [])), 'brushed'); ch.add(cyl(0.048, 0.05, n=20, bevel=0.008).move(1.05, 0.985, -0.80), 'plastic_black', False); ch.add(box((0.62, 0.36, 0.40), 0.03, 2).move(0.95, 0.70, 0.82), 'plastic_black'); ch.add(merge([cyl(0.10, 0.62, n=24, bevel=0.03, along='x').move(0.10, 0.70, 0.72), cyl(0.10, 0.62, n=24, bevel=0.03, along='x').move(0.10, 0.70, 0.96)]), 'steel_dark', False)
    ch.add(merge([box((2.05, 0.10, 0.028), 0.006, 1).move(-0.32, y, s * 1.14) for s in (-1, 1) for y in (0.52, 0.80)] + [box((0.05, 0.50, 0.03), 0.004, 1).move(x, 0.74, s * 1.11) for s in (-1, 1) for x in (-1.15, 0.45)]), 'alu', False)       # side guards
    ch.add(merge(box((0.09, 0.13, 2.30), 0.012, 2).move(-3.68, 0.52, 0), *[box((0.05, 0.42, 0.06), 0.004, 1).move(-3.62, 0.72, s * 0.62) for s in (-1, 1)]), 'steel_dark'); 
    for s in (-1, 1):
        t = [(xr + 0.56 * math.cos(a), r + 0.56 * math.sin(a), 0.0) for a in np.linspace(rad(8), rad(172), seg(20, 7))]; ch.add(L.fix(sweep([(-0.004, -0.30), (0.004, -0.30), (0.004, 0.30), (-0.004, 0.30)], np.array(t), up=(0, 0, 1))).move(0, 0, s * 0.94), 'plastic_black', False); ch.add(box((0.012, 0.36, 0.56), 0.004, 1).move(xr - 0.60, 0.40, s * 0.94), 'rubber', False)
        ch.add(box((0.045, 0.16, 0.42), 0.014, 2).move(-3.735, 0.72, s * 0.92), 'tail_house', False)
        for k, fn in enumerate(('tail_glow', 'red_lens', 'amber', 'white')): ch.add(box((0.012, 0.115, 0.088), 0.008, 2).move(-3.762, 0.72, s * (0.765 + 0.102 * k)), fn, False)
    ch.add(box((0.016, 0.13, 0.54), 0.004, 1).move(-3.735, 0.70, 0), 'plastic_black', False); g = [(box((0.520, 0.112, 0.007), 0.003, 1), 'plate_white')] + [(letters('LAB 2612', 0.072).move(0, -0.036, 0.0032), 'plate_ink')]
    for m, fn in g: ch.add(m.rot('y', -90).move(-3.747, 0.70, 0), fn, False)
    # ---- the box: a floor on cross bearers, and panels riveted to an aluminium frame
    x0, x1, yb, yt, w = -3.78, 1.80, 1.10, 3.285, 1.235; X, W = (x0 + x1) / 2, x1 - x0; e = 0.055; fl = c.piece('box_floor', 'timber', 620); fl.add(box((W, 0.075, 2 * w - 0.02), 0.004, 1).move(X, yb + 0.0375, 0), 'birch'); fl.add(merge([box((0.05, 0.10, 2 * w - 0.04), 0.003, 1).move(x, yb - 0.05, 0) for x in np.linspace(x0 + 0.1, x1 - 0.1, seg(12, 5))]), 'galv', False); K.join(ch, fl, 420000, 480000, at=(X, yb - 0.06, 0), n=(0, 1, 0), size=(W * 0.9, 0.8))
    def edge(p, a, r=0.030): p.add(tube(np.array(a, float), r, 8 if hi else 4), 'alu', False)
    rivets = lambda pts, n: L.scatter(lathe([(0, 0.0026), (0.0035, 0.0021), (0.0058, 0)], 8), [(q, rotation(*n)) for q in pts])
    for s, nm in ((-1, 'box_l'), (1, 'box_r')):
        q = c.piece(nm, 'plywood', 165, 3); q.add(box((W - 0.04, yt - yb - 0.02, 0.024), 0.002, 1).move(X, (yb + yt) / 2, s * (w - 0.012)), 'box_white'); q.add(merge(box((W, 0.13, 0.018), 0.003, 1).move(X, yb + 0.045, s * (w + 0.004)), box((W, 0.075, 0.018), 0.006, 2).move(X, yt - 0.035, s * (w + 0.004))), 'alu', False); q.add(merge([box((0.07, yt - yb, 0.018), 0.006, 2).move(x, (yb + yt) / 2, s * (w + 0.004)) for x in (x0 + 0.035, x1 - 0.035)]), 'alu', False)
        t = letters('FRAMEWORK LABS', 0.34, 0.003); q.add((t if s > 0 else t.rot('y', 180)).move(X, 2.02, s * (w + 0.0012)), 'car_paint', False)
        if hi:
            ang = ((1, 0, 0), s * 90); q.add(rivets([(x, y, s * (w + 0.013)) for x in np.arange(x0 + 0.06, x1 - 0.03, 0.105) for y in (yb + 0.075, yt - 0.045)] + [(x, y, s * (w + 0.013)) for x in (x0 + 0.035, x1 - 0.035) for y in np.arange(yb + 0.16, yt - 0.10, 0.105)], ang), 'steel_dark', False); q.add(merge([box((0.012, yt - yb - 0.22, 0.004), 0.001, 1).move(x, (yb + yt) / 2 + 0.03, s * (w + 0.001)) for x in np.linspace(x0 + 0.92, x1 - 0.92, 5)]), 'box_white', False)
            q.add(merge(box((3.9, 0.045, 0.003), 0, 0).move(X, 1.88, s * (w + 0.001)), box((3.9, 0.020, 0.003), 0, 0).move(X, 1.81, s * (w + 0.001))), 'car_paint', False)
            for x in np.linspace(x0 + 0.35, x1 - 0.35, 5): q.add(box((0.105, 0.040, 0.014), 0.006, 2).move(x, yb + 0.045, s * (w + 0.017)), 'amber', False)
        K.join(fl, q, 48000, 52000, at=(X, yb + 0.045, s * (w - 0.012)), n=(0, 0, s), size=(W * 0.96, 0.08))
    q = c.piece('box_front', 'plywood', 72, 2); q.add(box((0.024, yt - yb - 0.02, 2 * w - 0.05), 0.002, 1).move(x1 - 0.012, (yb + yt) / 2, 0), 'box_white'); K.join(fl, q, 26000, 28000, at=(x1 - 0.012, yb + 0.05, 0), n=(1, 0, 0), size=(0.08, 2.2)); t = c.piece('box_top', 'plywood', 130, 3); t.add(box((W - 0.02, 0.024, 2 * w - 0.03), 0.006, 1).move(X, yt - 0.001, 0), 'box_white'); t.add(merge([box((0.04, 0.045, 2 * w - 0.06), 0.003, 1).move(x, yt - 0.035, 0) for x in np.linspace(x0 + 0.3, x1 - 0.3, seg(9, 4))]), 'alu', False)
    if hi: t.add(rivets([(x, yt + 0.011, s * (w - 0.045)) for x in np.arange(x0 + 0.06, x1 - 0.03, 0.105) for s in (-1, 1)], ((1, 0, 0), 0)), 'steel_dark', False)
    for s, nm in ((-1, 'box_l'), (1, 'box_r')): K.join(nm, t, 34000, 38000, at=(X, yt - 0.02, s * (w - 0.02)), n=(0, 1, 0), size=(W * 0.96, 0.03)); K.join('box_front', nm, 16000, 18000, at=(x1 - 0.012, (yb + yt) / 2, s * (w - 0.02)), n=(0, 0, s), size=(0.03, 1.9))
    K.join('box_front', t, 15000, 17000, at=(x1 - 0.02, yt - 0.02, 0), n=(0, 1, 0), size=(0.03, 2.2)); fr = c.piece('box_back', 'steel', 95); fr.add(merge(*[box((0.075, yt - yb - 0.01, 0.075), 0.006, 1).move(x0 + 0.030, (yb + yt) / 2, s * (w - 0.036)) for s in (-1, 1)], box((0.075, 0.12, 2 * w), 0.006, 1).move(x0 + 0.030, yt - 0.055, 0), box((0.075, 0.09, 2 * w), 0.006, 1).move(x0 + 0.030, yb + 0.035, 0)), 'galv'); fr.bulk = [box((0.075, 2.1, 0.075), 0, 0).move(x0 + 0.03, (yb + yt) / 2, s * (w - 0.036)) for s in (-1, 1)] + [box((0.075, 0.11, 2.3), 0, 0).move(x0 + 0.03, yt - 0.055, 0)]
    for nm in ('box_l', 'box_r', 'box_top', 'box_floor'): K.join(nm, fr, 15000, 18000, reach=0.06)
    hd = yt - yb - 0.24; ym = yb + 0.085 + hd / 2
    for s, nm in ((-1, 'back_l'), (1, 'back_r')):
        d = c.piece(nm, 'plywood', 46, 2); wd = w - 0.082; d.add(box((0.032, hd, wd), 0.004, 2).move(x0 + 0.012, ym, s * (wd / 2 + 0.004)), 'box_white'); d.add(merge([box((0.010, hd, 0.022), 0.003, 1).move(x0 - 0.006, ym, s * z) for z in (0.016, wd - 0.006)] + [box((0.010, 0.022, wd), 0.003, 1).move(x0 - 0.006, y, s * (wd / 2 + 0.004)) for y in (ym - hd / 2 + 0.012, ym + hd / 2 - 0.012)]), 'rubber', False); d.add(cyl(0.0135, hd + 0.05, n=16).move(x0 - 0.030, ym, s * 0.24), 'galv', False)
        if hi: d.add(merge([box((0.030, 0.05, 0.075), 0.004, 1).move(x0 - 0.018, ym + q * hd / 2 * 0.96, s * 0.24) for q in (-1, -0.45, 0.45, 1)] + [box((0.014, 0.030, 0.36), 0.005, 1).move(x0 - 0.034, ym - 0.42, s * 0.40)] + [box((0.012, 0.055, 0.26), 0.004, 1).move(x0 - 0.010, ym + q * hd / 2, s * (wd - 0.10)) for q in (-0.86, -0.3, 0.3, 0.86)] + [cyl(0.012, 0.085, n=14, bevel=0.002).move(x0 - 0.006, ym + q * hd / 2, s * (wd + 0.028)) for q in (-0.86, -0.3, 0.3, 0.86)]), 'galv', False)
        K.join(fr, d, 7500, 8000, at=(x0 + 0.02, ym, s * (w - 0.075)), n=(0, 0, s), size=(0.03, 1.8))
    if hi: fr.add(merge([box((0.012, 0.030, 0.10), 0.006, 2).move(x0 - 0.014, yt - 0.055, z) for z in (-1.05, -0.12, 0, 0.12, 1.05)]), 'red_lens', False)
    # ---- six wheels, steps, mirrors
    for n, q, sg in (('wheel_fl', xf, -1), ('wheel_fr', xf, 1), ('wheel_bl', xr, -1), ('wheel_br', xr, 1)):
        P = dict(c.P, dish=-0.030 if q > 0 else 0.095); z = 0.955 if q > 0 else 1.075; w_ = wheel(P, n, 'truck')
        if q < 0: w_.mass = 124; k = [(m.move(0, 0, -0.275), a, h if not isinstance(h, Mesh) else h.move(0, 0, -0.275)) for m, a, h in w_.parts if a in ('tyre',) or m.p[:, 2].min() < -0.09]; w_.parts += k
        place(w_, (q, r, sg * z), None if sg > 0 else ('y', 180)); K.join(ch, w_, 260000, 300000, at=(q, r, sg * (z - (0.14 if q < 0 else 0))), n=(0, 0, sg), size=(0.5, 0.5)); c.made[n] = w_
    for s, d in ((-1, 'door_f_l'), (1, 'door_f_r')):
        z0 = float(c.flank([3.40], [1.75])[0][2]); m = c.piece(f'mirror_{"l" if s < 0 else "r"}', 'pvc', 4.2); side_mirror(m, (3.43, 1.46), (3.24, 2.08), z0 - 0.035, 0.13, sg=s); K.join(d, m, 900, 900, reach=0.12); b.add(box((0.30, 0.035, 0.20), 0.008, 1).move(3.36, 0.62, s * 0.93), 'plastic_black', False)
    # ---- what it carries: big cartons on the floor, strapped to nothing
    for i, (x, y, z) in enumerate(CRATE):
        q = c.piece(f'crate_{i}', 'paper', 205); a, h, d = 1.02, 0.92, 1.08; q.add(box((a, h, d), 0.006, 2).move(x, y, z), 'carton'); q.add(merge(box((a + 0.0016, 0.0012, 0.072), 0, 0).move(x, y + h / 2 + 0.0004, z), *[box((0.0012, 0.16, 0.072), 0, 0).move(x + s * (a / 2 + 0.0004), y + h / 2 - 0.08, z) for s in (-1, 1)]), 'parcel_tape', False); K.join(fl, q, 9000, 9000, at=(x, y - h / 2, z), n=(0, 1, 0), size=(0.9, 0.9))
        if hi: q.add(merge(box((0.0014, 0.13, 0.20), 0, 0).move(x - a / 2 - 0.0004, y + 0.10, z - 0.25), box((0.20, 0.13, 0.0014), 0, 0).move(x - 0.2, y + 0.10, z + np.sign(z) * (d / 2 + 0.0004))), 'plate_white', False)
    names = [p.name for p in K.pieces]; xs = np.linspace(-3.78, 1.80, 5); zb = 1.235 / 1.08; crumple(c, [(2.95, 3.80, [(0.54, 1.25), (1.25, 2.50)], _5, 'shell', 0), (1.95, 2.95, [(1.02, 1.62)], _2, 'shell', 1), (1.95, 2.95, [(1.62, 2.50)], _2, 'shell', 3), (-3.70, -0.90, [(0.55, 1.02)], [-0.42, 0.42], 'frame', 5), (-0.90, 1.90, [(0.55, 1.02)], [-0.42, 0.42], 'frame', 5)] + [(a, b, [(1.06, 2.15), (2.15, 3.297)], z, o, 4) for a, b in zip(xs[:-1], xs[1:]) for z, o in (([-zb, 0], 'box_l'), ([0, zb], 'box_r'))],
        [(q, r, s_ * z, r, w, f'wheel_{a}{"l" if s_ < 0 else "r"}', int(q > 0)) for a, q, z, w in (('f', xf, 0.955, 0.225), ('b', xr, 0.9375, 0.50)) for s_ in (-1, 1)], 9000, core='frame', cargo=[[names.index(f'crate_{i}'), names.index('box_l' if CRATE[i][2] < 0 else 'box_r')] for i in range(len(CRATE))])

# ---------- bus ----------
BUS = dict(W=2.55, H=3.15, H_roof=2.98, axles=(3.250, -2.700), wheel=0.480, arch=0.060, tyre=0.275, rim=0.290, eye=1.4, fold_line=False, shoulder=[(0, 9.0), (1, 9.0)], belt=[(0, 1.0), (1, 1.0)], sill=[(-6, 0.36), (-3.4, 0.31), (3.6, 0.31), (6, 0.34)],
    front=[(0.30, 5.80), (0.45, 5.875), (0.70, 5.925), (1.05, 5.945), (1.40, 5.942), (1.90, 5.905), (2.40, 5.835), (2.75, 5.745), (2.95, 5.65), (3.10, 5.50)], rear=[(0.35, -5.83), (0.55, -5.90), (0.90, -5.94), (1.60, -5.945), (2.30, -5.925), (2.70, -5.87), (2.95, -5.78)], half=[(0.30, 1.252), (0.50, 1.266), (0.95, 1.275), (1.30, 1.268), (2.00, 1.240), (2.60, 1.208), (3.00, 1.185)],
    k=dict(corner=0.24, back=0.16, roof=0.17, hem=0.04), bow=(0.10, 0.24), bowr=(0.03, 0.07), rcrown=0.06, flare=0.008, net=0.24, near=0.24)
_LW = [(5.400, 4.310)] + [(4.262 - 1.530 * i, 4.262 - 1.530 * i - 1.518) for i in range(6)]; _RW = [(4.130, 2.600), (2.588, 1.058), (-0.560, -1.990), (-2.002, -3.432), (-3.444, -4.874)]; _DR = [(5.400, 4.795), (4.785, 4.180), (0.940, 0.225), (0.215, -0.500)]
def _pane(x1, x0, y0, y1, r=0.07): return [(x1, y0, r), (x1, y1, r), (x0, y1, r), (x0, y0, r)]
BUS['lines'] = dict(windows=[], doors=[], one_side=[(f'glass_l{i}', _pane(a, b, 1.020 if i else 0.900, 2.370), 0.07, -1) for i, (a, b) in enumerate(_LW)] + [(f'glass_r{i}', _pane(a, b, 1.020, 2.370), 0.07, 1) for i, (a, b) in enumerate(_RW)] + [(f'glass_d{i}', _pane(a - 0.055, b + 0.055, 0.500, 2.340, 0.05), 0.05, 1) for i, (a, b) in enumerate(_DR)]
        + [(f'door_{i}', _pane(a, b, 0.385, 2.440, 0.03), 0.03, 1) for i, (a, b) in enumerate(_DR)] + [(f'hatch_{i}', _pane(a, b, 0.450, 0.930, 0.03), 0.03, -1) for i, (a, b) in enumerate([(2.45, 1.20), (1.19, -0.10), (-0.11, -1.40), (-3.60, -5.15)])],
    screen_axis=((5.945, 1.10), (5.790, 2.66)), screen=[(1.130, 0.060, 0.09), (1.045, 1.530, 0.10)], screen_gate=5.0, back_axis=((-5.944, 1.70), (-5.92, 2.40)), back=[(0.960, 0.050, 0.09), (0.900, 0.700, 0.09)], back_gate=5.2,
    lamp=[(-5.20, 0.600), (-5.20, 0.770), (-4.86, 0.825), (-4.50, 0.860, 0.02), (-4.53, 0.665), (-4.86, 0.580)], tail=[(-4.900, 0.800), (-4.900, 1.420), (-4.700, 1.440, 0.03), (-4.690, 0.790, 0.03)],
    mouths=[('intake', [(0.62, 0.420), (0.58, 0.530)], 0.030)], slats=dict(intake=1), slat_r=0.008, mesh=('intake',), gate=[(0.920, 0.700, 0.05), (0.900, 1.560, 0.05)], gate_gate=lambda p: p[:, 0] + 5.2,
    bumper_f=[(5.490, 0.05), (6.6, 0.05), (6.6, 0.930), (5.490, 0.930, 0.02)], bumper_b=[(-5.450, 0.05), (-6.6, 0.05), (-6.6, 0.640), (-5.450, 0.640, 0.02)],
    marks=[('frame', [(5.440, 0.862, 0.06), (5.440, 2.408, 0.09), (-4.945, 2.408, 0.09), (-4.945, 0.984, 0.09), (4.24, 0.984, 0.04), (4.24, 0.862, 0.04)], 0.05), ('skirt', [(-7, 0.0), (7, 0.0), (7, 0.405), (-7, 0.405)], 0.02)], nose_marks=[('mask', [(0.80, 0.905), (1.115, 1.135)], 0.05)],
    handles={}, window_of={}, belt_trim=(0, 1), belt_y=[(0, 1), (1, 1)], beams=[(-5.07, 0.690, 0.048), (-4.90, 0.705, 0.042)], drl=[(-5.18, 0.614), (-4.86, 0.597), (-4.55, 0.680), (-4.52, 0.845)], tail_lines=[[(-4.86, 0.83), (-4.86, 1.39)], [(-4.74, 0.83), (-4.74, 1.40)]], wipers=[(-0.98, -0.08, 0.05), (0.06, 0.96, 0.05)], badge=(0, 0.985), plate_f=0.660, plate_b=0.520)
BUS.update(gate_on='engine', paint='car_paint', track=2.1, roof_len=(5.0, -5.0), skirt=True, rims='truck', spokes=10, hub=2.4, nuts=(10, 0.142), wheel_kg=88, bulk=[box((9.8, 0.50, 2.35), 0, 0).move(0, 0.66, 0), box((10.6, 0.06, 2.2), 0, 0).move(0, 2.90, 0)] + [box((9.8, 0.10, 0.06), 0, 0).move(0, 2.55, s * 1.17) for s in (-1, 1)], floor_at=(-5.6, 5.5, 0.385), tray=True, engine_at=(-4.95, 0.86), pipe=False, own_wheels=True, body_marks=[('mask', 'gloss_black')], own_mirrors=True, headlining='white',
    cabin=dict(dash=(5.22, 1.060), drive=0.66, off=-0.66, width=1.10, floor=0.34, seats=[(4.62, -0.66, dict(w=0.54, rake=-10))]), kg=dict(shell=7300, windscreen=72, backlight=22, gate=46, bumper=40, engine=950))

def bus_seat(sides=2):
    """Two seats in one: moulded shells with a padded front, a grab rail across the top, on one leg. Facing +x, floor at y = 0."""
    n = 2 if L.Q else 1; out = []
    for z in ((-0.225, 0.225) if sides == 2 else (0,)):
        out += [(box((0.40, 0.055, 0.42), 0.022, n).move(0.02, 0.455, z), 'seat_blue'), (box((0.052, 0.62, 0.42), 0.022, n).rot('z', 9).move(-0.215, 0.785, z), 'seat_blue'), (box((0.43, 0.030, 0.44), 0.010, 1).move(0.01, 0.420, z), 'plastic_black'), (box((0.022, 0.66, 0.445), 0.010, 1).rot('z', 9).move(-0.255, 0.765, z), 'plastic_black')]
        out.append((tube(smooth([(-0.30, 0.98, z - 0.17), (-0.345, 1.135, z - 0.17), (-0.345, 1.135, z + 0.17), (-0.30, 0.98, z + 0.17)], 0.04, 4), 0.0125, 10 if L.Q else 5), 'rail_yellow'))
    w = 0.45 if sides == 2 else 0.0; out.append((merge(box((0.06, 0.41, 0.05), 0.006, 1).move(0, 0.205, 0), box((0.30, 0.018, 0.12), 0.006, 1).move(0, 0.010, 0), box((0.10, 0.035, 0.40 + w), 0.006, 1).move(0, 0.392, 0)), 'grey_metal')); return out

@kit('car_bus', (11.9, 3.15, 2.55), base=(0, 0, 0), carry=400000, label='City bus', made='Welded steel ring frames in panels, 13 tonnes')
def bus(K):
    hi = L.Q; c = car(K, BUS, boxy); b = c.made['shell']; X = BUS['lines']; (xf, xr), r = BUS['axles'], BUS['wheel']; blk = 'gloss_black'; fy = 0.41
    names = [o[0] for o in X['one_side']]
    for n in names:
        if n not in c.pan: print('no', n); continue
        if n.startswith('hatch'): c.panel(b, n, 'car_paint', 0.010, [('skirt', 'plastic_black')])
        elif n.startswith('door'): d = c.piece(n, 'alu6063', 38); c.panel(d, n, blk, 0.022); K.join(b, d, 7000, 7500, reach=0.06)
    for n in names:
        if n.startswith('glass') and n in c.pan: q = c.piece(n, 'glass', 31 if n[6] != 'd' else 13); c.panel(q, n, 'car_glass', 0.005); K.join(f'door_{n[7]}' if n[6] == 'd' else b, q, 4200, 4200, reach=0.05)
    # ---- outside: roof unit, gutters, the sign over the screen, louvres on the engine lid, side lights
    b.add(box((2.70, 0.24, 1.72), 0.07, 4).bend(lambda p: np.stack([p[:, 0] * (1 - 0.35 * np.clip(p[:, 1] + 0.12, 0, 1)), p[:, 1] - 0.035 * (p[:, 2] / 0.86) ** 2, p[:, 2] * (1 - 0.55 * np.clip(p[:, 1] + 0.12, 0, 1))], 1)).move(-1.2, 3.025, 0), 'box_white', False); b.add(box((1.30, 0.20, 1.30), 0.06, 3).move(2.1, 3.00, 0), 'box_white', False)
    if hi: b.add(merge([box((2.0, 0.008, 0.024), 0.002, 1).move(-1.2, 3.136 - 0.035 * (z / 0.86) ** 2, z) for z in np.linspace(-0.55, 0.55, 20)]), 'plastic_black', False)
    b.add(box((0.05, 0.25, 1.72), 0.01, 1).rot('z', 5).move(5.560, 2.505, 0), 'plastic_black', False)
    if hi:
        t = letters('12  FRAMEWORK LABS', 0.102, 0.004); b.add(t.rot('y', 90).rot('z', 5).move(5.592, 2.458, 0), 'led', False); g = c.made['gate']
        g.add(merge([box((0.018, 0.026, 1.30), 0.004, 1).rot('z', 28).move(float(c.skin.ahead(y, 0.0, -1)[0][0]) - 0.004, y, 0) for y in np.linspace(0.84, 1.42, 13)]), 'plastic_black', False); b.add(merge([box((0.10, 0.034, 0.012), 0.005, 2).move(x, 0.52, s * (float(c.flank([x], [0.52])[0][2]) + 0.004)) for x in (4.0, 2.0, 0.0, -1.7, -3.9, -5.2) for s in (-1, 1) if not (s > 0 and x == 0.0)]), 'amber', False)
        for s in (-1, 1): b.add(tube(c.flank(np.linspace(5.2, -5.3, 40), np.full(40, 2.72), 0.004, s), 0.012, 6), 'plastic_black', False)
    # ---- inside: floor covering, seats, rails, the driver's corner
    b.add(box((3.1, 0.24, 2.36), 0.01, 1).move(-4.15, fy + 0.12, 0), 'carpet', False)
    seats = [(x, -0.735, 0.0, 2) for x in (2.10, 1.32, 0.54, -0.24, -1.02)] + [(x, 0.735, 0.0, 2) for x in (1.92, -1.22)] + [(x, z, 0.24, 2) for x in (-3.55, -4.35) for z in (-0.735, 0.735)] + [(-5.15, -0.70, 0.24, 2), (-5.15, 0.70, 0.24, 2), (-5.15, 0.0, 0.24, 1)]
    for x, z, up, k in seats:
        for m, fn in bus_seat(k): b.add(m.move(x, fy + up, z), fn, False)
    rail = [tube([(x, fy, z), (x, 2.86, z)], 0.0165, 12 if hi else 5) for x, z in ((3.95, 0.62), (2.45, -0.42), (0.98, 0.72), (-0.54, 0.72), (0.90, -0.42), (-0.66, -0.42), (-2.05, 0.46), (-3.10, -0.46))] + [tube([(4.2, 2.32, s * 0.52), (-5.2, 2.32, s * 0.52)], 0.0165, 12 if hi else 5) for s in (-1, 1)]; b.add(merge(rail), 'rail_yellow', False)
    if hi: b.add(merge([tube(smooth([(x, 2.31, s * 0.52), (x, 2.20, s * 0.52 - 0.0), (x, 2.12, s * 0.52 + 0.045), (x, 2.12, s * 0.52 - 0.045), (x, 2.20, s * 0.52)], 0.02, 3), 0.007, 6) for x in np.linspace(3.6, -4.8, 15) for s in (-1, 1)]), 'plastic_black', False); b.add(merge([box((9.6, 0.03, 0.16), 0.008, 1).move(-0.4, 2.845, s * 0.34) for s in (-1, 1)]), 'lit', False)
    b.add(box((0.035, 1.05, 1.02), 0.012, 2).move(4.18, fy + 0.62, -0.70), 'plastic_black', False); b.add(box((0.40, 0.28, 1.15), 0.04, 2).move(4.70, fy + 0.13, -0.66), 'carpet', False); b.add(box((0.34, 0.10, 2.1), 0.04, 3).move(5.56, 0.94, 0), 'dash', False)
    if hi: b.add(merge(box((0.17, 0.26, 0.13), 0.03, 3).move(4.05, fy + 1.15, 0.62), box((0.10, 0.012, 0.09), 0.004, 1).move(4.05, fy + 1.285, 0.62)), 'rail_yellow', False)
    # ---- four wheels in front and six behind, mirrors like horns
    for n, q, sg in (('wheel_fl', xf, -1), ('wheel_fr', xf, 1), ('wheel_bl', xr, -1), ('wheel_br', xr, 1)):
        P = dict(c.P, dish=-0.035 if q > 0 else 0.110); w_ = wheel(P, n, 'truck'); z = 1.055 if q > 0 else 1.075
        if q < 0: w_.mass = 176; w_.parts += [(m.move(0, 0, -0.32), a, h if not isinstance(h, Mesh) else h.move(0, 0, -0.32)) for m, a, h in w_.parts if a == 'tyre' or m.p[:, 2].min() < -0.10]
        place(w_, (q, r, sg * z), None if sg > 0 else ('y', 180)); K.join(b, w_, 300000, 340000, at=(q, r, sg * (z - (0.16 if q < 0 else 0))), n=(0, 0, sg), size=(0.55, 0.55))
    b.add(merge([merge(cyl(0.065, 1.7, n=18, along='z').move(q, r, 0), ball(0.20 if q < 0 else 0.001, 22, (1, 1, 0.85)).move(q, r, 0)) for q in (xf, xr)]), 'steel_dark', False)
    for s, nm in ((-1, 'mirror_l'), (1, 'mirror_r')):
        m = c.piece(nm, 'pvc', 4.6); side = lambda q: q if s > 0 else q.mirror('z'); p0 = c.nose(-4.86, 2.62); arm = smooth([tuple(p0 - (0.05, 0, 0.02)), (p0[0] + 0.24, 2.66, p0[2] + 0.06), (6.02, 2.45, 1.21), (6.04, 2.20, 1.235)], 0.14, 7); m.add(side(tube(arm, 0.030, 14)), blk); q = box((0.115, 0.47, 0.235), 0.045, 5).bend(lambda p: np.stack([p[:, 0] * (1 - 14 * np.clip(p[:, 2] ** 2, 0, 0.0133)) + 0.0, p[:, 1], p[:, 2]], 1)); m.add(side(q.rot('y', 10).move(6.03, 1.985, 1.245)), blk)
        for y, h in ((2.055, 0.27), (1.835, 0.115)): m.add(side(plate(poly_round([(-0.098, -h / 2), (0.098, -h / 2), (0.098, h / 2), (-0.098, h / 2)], 0.028, 5), 0.003, bevel=0.0008, axis='z').rot('y', -90).move(-0.0585, 0, 0).rot('y', 10).move(6.03, y, 1.245)), 'mirror', False)
        K.join(b, m, 1100, 1100, reach=0.10)
    xs = np.linspace(-4.75, 4.75, 8); crumple(c, [(4.75, 5.95, [(0.33, 1.0), (1.0, 2.0), (2.0, 2.98)], _5, 'shell', 0)] + [(a, d, [y], _2, 'shell', g) for a, d in zip(xs[:-1], xs[1:]) for y, g in (((0.33, 1.0), 1), ((1.0, 2.98), 3))] + [(-5.95, -4.75, [(0.33, 1.0), (1.0, 2.98)], _4, 'shell', 2)],
        [(q, r, s_ * z, r, w, f'wheel_{a}{"l" if s_ < 0 else "r"}', int(q > 0)) for a, q, z, w in (('f', xf, 1.055, 0.275), ('b', xr, 0.915, 0.595)) for s_ in (-1, 1)], 13000)
