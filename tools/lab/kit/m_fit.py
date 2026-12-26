"""The hardware that Auto fix puts in: brackets, plates, straps, bolts and hooks. Only their looks: what they hold is counted in the joint they sit on (engine/mend.ts).
Where the origin is: for an angle the inner corner, its legs along +x and +y; for a plate the middle of its back, facing +z, its length along x; for a bolt or a screw the surface it sits on, facing +y."""
import math
import numpy as np
import lib as L
from lib import *
from parts import *
from kit import kit

Z = 'galv'; S = 'steel_dark'; T = math.tau
def at(w, h, d): return dict(dims=(w, h, d), base=(0, -h / 2, 0), look=True, floats=1)
def disc(r, h, n=24, bev=0.0004): return cyl(r, h, n=n, bevel=bev).move(0, h / 2, 0)
def nail(r=0.0048):
    """A ring-shank nail's head: a shallow dome with a small cone under it."""
    return lathe([(r, 0), (r * 0.98, 0.0006), (r * 0.72, 0.0013), (0, 0.0016)], 18 if L.Q else 8, 60)
def hexbolt(r=0.0145, h=0.0095, wash=0.0205, stud=0.006, turn=0):
    """A hexagon nut on its washer with the end of the rod standing out of it."""
    hexa = [(r / math.cos(math.pi / 6) * math.cos(a), r / math.cos(math.pi / 6) * math.sin(a)) for a in np.linspace(0, T, 7)[:-1]]; m = [disc(wash, 0.0028, 30 if L.Q else 14), plate(hexa, h, bevel=0.0011, angle=20).move(0, 0.0028 + h / 2, 0)]
    if L.Q: m += [disc(r * 0.62, h + 0.0028 + stud, 22, 0.0009)] + [disc(r * 0.66, 0.0006, 22, 0.0002).move(0, 0.0028 + h + k * 0.0016 + 0.0006, 0) for k in range(max(1, int(stud / 0.0016) - 1))]
    return merge(*m).rot('y', turn)
def on_x(m): return m.rot('z', -90)          # what faced up faces +x
def on_z(m): return m.rot('x', 90)           # what faced up faces +z
def spread(xs, ys): return [(x, y) for x in xs for y in ys]
def rounded(w, h, r=0.006, x0=0.0, y0=0.0): return poly_round([(x0, y0), (x0 + w, y0), (x0 + w, y0 + h), (x0, y0 + h)], r, 5 if L.Q else 2)
def ell(a, b, w, t, r=0.003):
    """Sheet folded to an angle: a leg along +x, a leg along +y, w wide (z), t thick, the outside of the fold at the origin, the bend rounded."""
    k = 6 if L.Q else 2; R = r + t; arc = lambda q, o: [(R - q * math.cos(u), R - q * math.sin(u)) for u in np.linspace(o, math.pi / 2 - o, k + 1)]
    out = [(a, 0)] + [(R - R * math.sin(u) * 1.0, R - R * math.cos(u)) for u in np.linspace(0, math.pi / 2, k + 1)] + [(0, b), (t, b)] + [(R - r * math.cos(u), R - r * math.sin(u)) for u in np.linspace(0, math.pi / 2, k + 1)] + [(a, t)]
    return plate(out, w, bevel=min(0.0006, t / 3), angle=40, axis='z')

@kit('fit_tie', **at(0.062, 0.062, 0.045))
def fit_tie(K):
    # a light angle of 2 mm steel with a pressed rib, four nails in either leg
    p = K.p('tie', 'galv', 0.09); t = 0.002; p.add(ell(0.062, 0.062, 0.045, t), Z)
    if L.Q: p.add(sweep([(0.0035 * math.cos(a), 0.0024 * math.sin(a)) for a in np.linspace(0, math.pi, 7)], curve([(0.040, t, 0), (0.016, t + 0.001, 0), (0.0065, 0.0065, 0), (t + 0.001, 0.016, 0), (t, 0.040, 0)], 18), up=(0, 0, 1), angle=50), Z)
    for x, z in ((0.022, 0.013), (0.022, -0.013), (0.048, 0.012), (0.048, -0.012)): p.add(nail().move(x, t, z), S); p.add(on_x(nail()).move(t, x, z), S)

@kit('fit_angle', **at(0.105, 0.105, 0.09))
def fit_angle(K):
    # the ribbed bracket of timber construction: 3 mm, two pressed gussets, a field of nails and a bolt hole in each leg
    p = K.p('angle', 'galv', 0.42); t = 0.003; a = 0.105; w = 0.09; p.add(ell(a, a, w, t, 0.004), Z)
    for z in (-0.022, 0.022):
        rib = poly_round([(0.002, 0.002), (0.066, 0.002), (0.060, 0.010), (0.010, 0.060), (0.002, 0.066)], 0.004, 5 if L.Q else 1); p.add(plate(rib, 0.0075, bevel=0.0028, angle=50, axis='z').move(0, 0, z), Z)
    for x, z in [(0.090, k * 0.0165) for k in (-2, -1, 0, 1, 2)] + [(0.076, k * 0.0165) for k in (-1.5, 0, 1.5)] + [(0.036, 0), (0.054, 0), (0.030, 0.039), (0.050, 0.039), (0.030, -0.039), (0.050, -0.039)]: p.add(nail().move(x, t, z), S); p.add(on_x(nail()).move(t, x, z), S)

@kit('fit_hold', **at(0.063, 0.34, 0.063))
def fit_hold(K):
    # a hold-down: a tall strap up the wall, folded sides, a thick washer plate and an anchor rod with its nut at the foot
    p = K.p('hold', 'galv', 1.4); t = 0.003; h = 0.34; w = 0.063; p.add(plate(rounded(w, h, 0.008, -w / 2, 0), t, bevel=0.0006, axis='z').rot('y', 90).move(t / 2, 0, 0), Z)
    for s in (-1, 1): p.add(plate(poly_round([(0, 0), (0.062, 0), (0.062, 0.014), (0.020, 0.105), (0, 0.128)], 0.006, 5 if L.Q else 1), t, bevel=0.0006, axis='z').move(0, 0, s * (w / 2 - t / 2)), Z)
    p.add(box((0.060, 0.010, w - 2 * t), 0.0012, 1).move(0.031, 0.006, 0), Z); p.add(box((0.050, 0.010, 0.052), 0.0018, 2).move(0.034, 0.016, 0), S); p.add(hexbolt(0.012, 0.013, 0.017, 0.030, 12).move(0.035, 0.021, 0), S)
    for i in range(9): [p.add(on_x(nail()).move(t, 0.142 + 0.0215 * i, z), S) for z in ((-0.019, 0.019) if i % 2 else (0.0, -0.022, 0.022))]

@kit('fit_cleat', **at(0.15, 0.15, 0.12))
def fit_cleat(K):
    # a length of heavy rolled angle, sawn off, with two bolts through either leg
    p = K.p('cleat', 'steel', 5.4); t = 0.012; a = 0.15; w = 0.12; k = 6 if L.Q else 1; r = 0.013; toe = 0.005
    out = [(0, 0), (a, 0), (a, t - toe)] + [(a - toe + toe * math.cos(u), t - toe + toe * math.sin(u)) for u in np.linspace(0, math.pi / 2, k + 1)][1:] + [(t + r - r * math.sin(u), t + r - r * math.cos(u)) for u in np.linspace(0, math.pi / 2, k + 1)] + [(t - toe + toe * math.cos(u), a - toe + toe * math.sin(u)) for u in np.linspace(0, math.pi / 2, k + 1)] + [(0, a)]
    p.add(plate(out, w, bevel=0.0012, angle=40, axis='z'), Z); [p.add(hexbolt(turn=17 + 31 * i).move(0.092, t, z), S) for i, z in enumerate((-0.032, 0.032))]; [p.add(on_x(hexbolt(turn=8 + 23 * i)).move(t, 0.092, z), S) for i, z in enumerate((-0.032, 0.032))]

@kit('fit_strap', **at(0.24, 0.04, 0.004))
def fit_strap(K):
    p = K.p('strap', 'galv', 0.15); t = 0.002; p.add(plate(rounded(0.24, 0.040, 0.012, -0.12, -0.02), t, bevel=0.0005, axis='z').move(0, 0, t / 2), Z)
    for x in (0.034, 0.056, 0.078, 0.100): [p.add(on_z(nail()).move(s * x, 0.0085 * (1 if (round(x * 1000) // 22) % 2 else -1), t), S) for s in (-1, 1)]

@kit('fit_plate', **at(0.24, 0.12, 0.005))
def fit_plate(K):
    # a perforated nail plate, a nail in every other hole
    p = K.p('plate', 'galv', 0.52); t = 0.0025; hx, hy = 0.12, 0.06; holes = []; nails = []
    for i, x in enumerate(np.arange(-0.10, 0.1001, 0.020)):
        for j, y in enumerate(np.arange(-0.045, 0.0451, 0.015)):
            y2 = y + (0.0075 if i % 2 else 0.0)
            if abs(y2) > 0.052 or abs(x) < 0.015: continue
            (nails if (i + j) % 2 else holes).append((x, y2))
    cut = [[(x + 0.0025 * math.cos(a), y + 0.0025 * math.sin(a)) for a in np.linspace(0, T, 11)[:-1]] for x, y in holes] if L.Q else []
    p.add(plate(rounded(0.24, 0.12, 0.007, -hx, -hy), t, cut, bevel=0.0005, axis='z').move(0, 0, t / 2), Z); [p.add(on_z(nail(0.0044)).move(x, y, t), S) for x, y in nails]

@kit('fit_gusset', **at(0.32, 0.20, 0.03))
def fit_gusset(K):
    # 10 mm plate with its corners cut, eight bolts
    p = K.p('gusset', 'steel', 5.0); t = 0.010; a, b, c = 0.16, 0.10, 0.026; p.add(plate([(-a + c, -b), (a - c, -b), (a, -b + c), (a, b - c), (a - c, b), (-a + c, b), (-a, b - c), (-a, -b + c)], t, bevel=0.0014, axis='z').move(0, 0, t / 2), Z)
    for i, (x, y) in enumerate(spread((-0.122, -0.058, 0.058, 0.122), (-0.056, 0.056))): p.add(on_z(hexbolt(0.012, 0.0085, 0.0175, 0.006, 13 * i)).move(x, y, t), S)

@kit('fit_hook', **at(0.02, 0.03, 0.075))
def fit_hook(K):
    # a storm hook: 4 mm stainless wire that comes up under the upper tile, turns over its lower edge and presses on it. Faces +y, the edge of the tile along x at the origin, the tile itself towards -z
    p = K.p('hook', 'stainless', 0.02); p.add(tube(smooth([(0, -0.016, -0.030), (0, -0.016, 0.0075), (0, 0.0045, 0.0085), (0, 0.0035, -0.040)], 0.006, 6 if L.Q else 2), 0.0021, 12 if L.Q else 6, round_end=True), 'brushed')

@kit('fit_cap', **at(0.026, 0.014, 0.026))
def fit_cap(K):
    # a roofing screw: stainless hexagon head, a bonded washer with its ring of rubber
    p = K.p('screw', 'stainless', 0.02); p.add(lathe([(0.0125, 0), (0.0130, 0.0012), (0.0122, 0.0022), (0, 0.0024)], 28 if L.Q else 10, 40), 'rubber'); p.add(lathe([(0.0118, 0.0021), (0.0120, 0.0030), (0.0070, 0.0042), (0, 0.0044)], 28 if L.Q else 10, 40), 'brushed')
    r = 0.0046; p.add(plate([(r * math.cos(a), r * math.sin(a)) for a in np.linspace(0, T, 7)[:-1]], 0.0056, bevel=0.0007, angle=20).move(0, 0.0070, 0), 'brushed')

@kit('fit_bolt', **at(0.05, 0.02, 0.05))
def fit_bolt(K):
    p = K.p('bolt', 'steel', 0.12); p.add(box((0.048, 0.004, 0.048), 0.0012, 1).move(0, 0.002, 0), Z); p.add(hexbolt(0.0095, 0.008, 0.0145, 0.005, 9).move(0, 0.004, 0), S)

@kit('fit_pile', **at(0.24, 0.24, 0.30))
def fit_pile(K):
    # the head of a screw pile: a tube coming out of the ground beside the building, a cap, and an arm that reaches under its edge. The edge is at z = 0, the ground at y = 0, the pile towards +z
    p = K.p('pile', 'steel', 14); p.add(cyl(0.038, 0.17, n=40 if L.Q else 14, bevel=0.002).move(0, 0.055, 0.115), Z); p.add(box((0.17, 0.012, 0.17), 0.002, 1).move(0, 0.146, 0.115), Z)
    p.add(plate(poly_round([(-0.002, 0.030), (0.030, 0.030), (0.200, 0.140), (0.030, 0.140), (0.012, 0.152), (-0.002, 0.152)], 0.004, 4 if L.Q else 1), 0.012, bevel=0.0012, axis='z').rot('y', -90).move(0.036, 0, 0), Z); p.add(plate(poly_round([(-0.002, 0.030), (0.030, 0.030), (0.200, 0.140), (0.030, 0.140), (0.012, 0.152), (-0.002, 0.152)], 0.004, 4 if L.Q else 1), 0.012, bevel=0.0012, axis='z').rot('y', -90).move(-0.036, 0, 0), Z)
    p.add(plate(rounded(0.14, 0.135, 0.006, -0.07, 0.024), 0.012, bevel=0.0012, axis='z').move(0, 0, 0.006), Z); [p.add(on_z(hexbolt(0.012, 0.010, 0.0175, 0.007, 11 * i)).move(x, y, 0.012), S) for i, (x, y) in enumerate(spread((-0.052, 0.052), (0.052, 0.128)))]; p.add(hexbolt(0.015, 0.012, 0.024, 0.014, 5).move(0, 0.152, 0.115), S)

@kit('fit_band', **at(0.57, 0.04, 0.57))
def fit_band(K):
    # a stainless band round a chimney stack, drawn tight with a bolt between two lugs. Made for a stack of 0.55 m
    p = K.p('band', 'stainless', 0.9); a = 0.2805; r = 0.010; path = smooth([(a, 0, a), (-a, 0, a), (-a, 0, -a), (a, 0, -a)], r, 6 if L.Q else 2, True); t = 0.0015; p.add(sweep([(0, -0.020), (t, -0.020), (t, 0.020), (0, 0.020)], path, closed=True), 'brushed')
    for s in (-1, 1): p.add(box((0.003, 0.036, 0.026), 0.0008, 1).move(0.18 + s * 0.009, 0, a + 0.0135), 'brushed')
    p.add(cyl(0.004, 0.052, n=16, along='x').move(0.18, 0, a + 0.015), S); [p.add(on_x(hexbolt(0.0065, 0.006, 0.009, 0.002)).scale(s, 1, 1).move(0.18 + s * 0.0105, 0, a + 0.015), S) for s in (1,)]
