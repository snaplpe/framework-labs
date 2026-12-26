"""The crawler crane that picks buildings up: undercarriage, superstructure, lattice boom in lengths, hook block, and the rig that goes under what is lifted. Only their looks; how it moves is worked
out in engine/lift.ts and drawn in engine/crane.ts. Places are in metres. What turns, turns about the origin of its model:
  crane_track, crane_base, crane_mat    on the ground, their middle over the origin, x the way the tracks run
  crane_upper                           on the slewing ring, x towards the boom; the boom's foot pin at (2.35, 1.12)
  crane_foot, crane_bay, crane_tip      along +x from the end nearer the foot, y the upper side of the boom
  crane_hook                            its bowls at the origin, y up
  crane_beam, crane_bar                 one metre along x, to be drawn out to length"""
import math
import numpy as np
import lib as L
from lib import *
from parts import *
from kit import kit

Y = 'crane_yellow'; G = 'crane_grey'; W = 'crane_weight'; S = 'steel_dark'; T = 'track_steel'; ROPE = 'wire_rope'; TAU = math.tau
def at(w, h, d): return dict(dims=(w, h, d), base=(0, -h / 2, 0), look=True, floats=1)
def q(hi, lo): return hi if L.Q else lo
def rod(a, b, r, n=14): return tube([a, b], r, n=q(n, 5), cap=False)
def basis(X, Y_, Z): return np.array([X, Y_, Z], float).T
def bolts(ring, r=0.016, h=0.014): return merge(*[merge(cyl(r * 1.7, 0.004, n=12, bevel=0.0006), plate([(r * math.cos(a), r * math.sin(a)) for a in np.linspace(0, TAU, 7)[:-1]], h, bevel=0.0015).move(0, h / 2, 0)).move(*p) for p in ring])
def sheave(r, t=0.09, hub=0.13):
    """A rope wheel on an axle along z: a groove round its rim, a web with holes, a hub."""
    g = lathe([(hub, -t * 0.62), (hub, -t * 0.30), (r * 0.80, -t * 0.16), (r * 0.86, -t * 0.5), (r, -t * 0.5), (r * 0.955, -t * 0.14), (r * 0.93, 0), (r * 0.955, t * 0.14), (r, t * 0.5), (r * 0.86, t * 0.5), (r * 0.80, t * 0.16), (hub, t * 0.30), (hub, t * 0.62)], q(44, 14), 40); return g.rot('x', 90)

@kit('crane_mat', **at(1.50, 0.28, 3.40))
def crane_mat(K):
    # five oak baulks bolted together: what a crane stands on, so that it does not sink in
    p = K.p('mat', 'oak', 900); reseed(4)
    for i in range(5):
        b = box((0.292, 0.27 + float(rnd(-0.008, 0.008)), 3.36 + float(rnd(-0.05, 0.05))), 0.012, q(2, 0), along=2); p.add(b.move(-0.6 + 0.3 * i, 0.137, float(rnd(-0.02, 0.02))), 'mat_oak')
        for z in (-1.35, -0.45, 0.45, 1.35): p.add(merge(cyl(0.045, 0.010, n=q(20, 6), bevel=0.002), plate([(0.021 * math.cos(a), 0.021 * math.sin(a)) for a in np.linspace(0, TAU, 7)[:-1]], 0.02, bevel=0.002).move(0, 0.012, 0)).move(-0.6 + 0.3 * i, 0.279, z), S)

@kit('crane_track', **at(9.20, 1.78, 1.30))
def crane_track(K):
    a, r, cy, n = 3.74, 0.70, 0.85, 44; per = 4 * a + TAU * r; p = K.p('track', 'steel', 24000)
    def on(s):                                                                      # a place along the chain, the way it runs there and which way is out
        s %= per
        if s < 2 * a: return (-a + s, cy + r), (1, 0), (0, 1)
        s -= 2 * a
        if s < math.pi * r: t = s / r; return (a + r * math.sin(t), cy + r * math.cos(t)), (math.cos(t), -math.sin(t)), (math.sin(t), math.cos(t))
        s -= math.pi * r
        if s < 2 * a: return (a - s, cy - r), (-1, 0), (0, -1)
        s -= 2 * a; t = s / r; return (-a - r * math.sin(t), cy - r * math.cos(t)), (-math.cos(t), math.sin(t)), (-math.sin(t), -math.cos(t))
    shoe = [box((0.418, 0.062, 1.24), 0.012, q(2, 0), along=2).move(0, 0.045, 0)] + [box((0.052, 0.05, 1.20), 0.012, q(2, 0), along=2).move(x, 0.092, 0) for x in q((-0.125, 0.125), (0,))]
    if L.Q: shoe += [box((0.17, 0.15, 0.10), 0.02, 2).move(0, -0.055, z) for z in (-0.235, 0.235)] + [cyl(0.032, 1.05, n=12, along='z', bevel=0.004).move(0.209, 0.004, 0)] + [box((0.09, 0.062, 0.16), 0.012, 1).move(0.209, 0.02, z) for z in (-0.42, 0, 0.42)]
    shoe = merge(*shoe)
    for i in range(n): (x, y), t, o = on((i + 0.5) * per / n); p.add(shoe.mat(basis((t[0], t[1], 0), (o[0], o[1], 0), (0, 0, 1 if t[0] * o[1] - t[1] * o[0] > 0 else -1))).move(x, y, 0), T)
    # the side frame between the wheels, its drive and its rollers
    side = [(-3.15, 0.50), (3.15, 0.50), (3.42, 0.72), (3.30, 1.12), (2.60, 1.34), (-2.60, 1.34), (-3.30, 1.12), (-3.42, 0.72)]; p.add(plate(poly_round(side, 0.08, q(4, 1)), 0.60, bevel=0.012, axis='z'), Y)
    for s in (-1, 1): p.add(plate(poly_round([(x * 0.86, 0.93 + (y - 0.93) * 0.62) for x, y in side], 0.06, q(4, 1)), 0.03, bevel=0.006, axis='z').move(0, 0, s * 0.312), Y)
    gear = [((r * (0.985 if k % 4 in (1, 2) else 0.80)) * math.cos(TAU * (k + 0.5) / 52), (r * (0.985 if k % 4 in (1, 2) else 0.80)) * math.sin(TAU * (k + 0.5) / 52)) for k in range(52)]
    p.add(plate(gear, 0.30, bevel=0.008, axis='z').move(-a, cy, 0), T); p.add(lathe([(0, -0.46), (0.27, -0.46), (0.30, -0.42), (0.30, 0.42), (0.27, 0.46), (0, 0.46)], q(36, 12), 40).rot('x', 90).move(-a, cy, 0), Y)
    p.add(lathe([(0.16, -0.20), (0.52, -0.16), (0.60, -0.20), (0.665, -0.20), (0.665, 0.20), (0.60, 0.20), (0.52, 0.16), (0.16, 0.20)], q(44, 14), 40).rot('x', 90).move(a, cy, 0), T); p.add(cyl(0.17, 0.78, n=q(28, 8), along='z', bevel=0.01).move(a, cy, 0), S)
    for i in range(9): x = -2.9 + 0.725 * i; p.add(lathe([(0.10, -0.34), (0.20, -0.34), (0.20, -0.27), (0.155, -0.26), (0.155, 0.26), (0.20, 0.27), (0.20, 0.34), (0.10, 0.34)], q(28, 8), 40).rot('x', 90).move(x, 0.352, 0), S)
    for x in (-2.0, 0, 2.0): p.add(cyl(0.12, 0.62, n=q(24, 8), along='z', bevel=0.01).move(x, 1.405, 0), S)
    if L.Q:                                                                         # steps up the outside, a grab rail, grease points
        for x in (-0.9, 0.9): p.add(box((0.55, 0.04, 0.24), 0.006, 1).move(x, 0.78, 0.44), S); p.add(box((0.55, 0.05, 0.012), 0.003, 1).move(x, 0.80, 0.555), S)
        p.add(tube(smooth([(-1.4, 1.33, 0.20), (-1.4, 1.62, 0.20), (1.4, 1.62, 0.20), (1.4, 1.33, 0.20)], 0.08, 5), 0.018, 10), Y)

@kit('crane_base', **at(3.60, 2.14, 6.70))
def crane_base(K):
    p = K.p('base', 'steel', 38000)
    for x in (-1.16, 1.16):
        prof = [(-3.30, 0.72), (3.30, 0.72), (3.30, 1.34), (1.75, 1.86), (-1.75, 1.86), (-3.30, 1.34)]; p.add(plate([(z, y) for z, y in poly_round(prof, 0.06, q(4, 1))], 0.86, bevel=0.012, axis='x').mat([[1, 0, 0], [0, 0, 1], [0, 1, 0]]) if False else plate([(z, y) for z, y in poly_round(prof, 0.06, q(4, 1))], 0.86, bevel=0.012, axis='z').rot('y', 90).move(x, 0, 0), Y)
        for s in (-1, 1): p.add(box((1.02, 0.80, 0.07), 0.012, q(2, 0)).move(x, 1.04, s * 3.28), Y); p.add(bolts([(0, 0, 0)], 0.03, 0.03).rot('x', 90 * s).move(x, 1.04, s * 3.32), S)
        for s in (-1, 1): p.add(cyl(0.11, 0.98, n=q(28, 8), along='x', bevel=0.01).move(x, 1.02, s * 2.95), S)
    p.add(box((3.10, 0.78, 3.10), 0.05, q(3, 1)).move(0, 1.42, 0), Y); p.add(lathe([(0, 1.80), (1.62, 1.80), (1.70, 1.86), (1.70, 1.95), (1.58, 1.98), (1.58, 2.12), (0, 2.12)], q(72, 20), 40), S)
    k = q(48, 0); p.add(bolts([(1.64 * math.cos(TAU * i / k), 1.965, 1.64 * math.sin(TAU * i / k)) for i in range(k)], 0.018, 0.02), S) if k else None
    if L.Q:
        for s in (-1, 1):                                                           # a ladder to the deck on either side
            for z in (-0.24, 0.24): p.add(tube([(s * 1.62, 0.35, z), (s * 1.62, 1.95, z)], 0.02, 10), Y)
            for i in range(6): p.add(cyl(0.014, 0.48, n=10, along='z', bevel=0.002).move(s * 1.62, 0.45 + 0.27 * i, 0), S)

@kit('crane_upper', **at(11.6, 9.4, 6.4))
def crane_upper(K):
    p = K.p('upper', 'steel', 90000); w = q(4, 1)
    # the main frame: two deep plates on edge with flanges, tied across, a deck between them and a walkway outside
    side = poly_round([(2.35, 0.62), (2.72, 0.92), (2.62, 1.36), (2.10, 1.44), (1.45, 1.05), (-5.6, 0.95), (-6.3, 0.86), (-6.3, 0.36), (-5.0, 0.10), (1.55, 0.10)], 0.10, w)
    for s in (-1, 1):
        p.add(plate(side, 0.10, bevel=0.010, axis='z').move(0, 0, s * 1.06), Y); p.add(box((7.0, 0.05, 0.34), 0.008, q(2, 0)).move(-2.05, 0.985, s * 1.06), Y); p.add(box((6.4, 0.05, 0.34), 0.008, q(2, 0)).move(-1.75, 0.115, s * 1.06), Y)
        p.add(cyl(0.17, 0.42, n=q(36, 10), along='z', bevel=0.012).move(2.35, 1.12, s * 1.06), S); p.add(cyl(0.29, 0.20, n=q(40, 12), along='z', bevel=0.02).move(2.35, 1.12, s * 1.06), Y)
    for x in (-5.4, -3.4, -2.2, 0.4, 1.9): p.add(box((0.16, 0.62, 2.04), 0.010, q(1, 0)).move(x, 0.55, 0), Y)
    p.add(cyl(1.66, 0.12, n=q(72, 20), bevel=0.02).move(0, 0.06, 0), S); p.add(box((8.3, 0.035, 2.02), 0.004, 0).move(-1.95, 0.40, 0), G)
    # three winches between the plates, each full of rope
    for x, r in ((0.95, 0.47), (-0.40, 0.45), (-2.85, 0.47)):
        m = 27; ripple = [(r - 0.02, -0.80)] + [(r + 0.017 * math.sin(math.pi * (j % 6) / 5.0), -0.80 + 1.6 * j / (6 * m - 1)) for j in range(6 * m)] + [(r - 0.02, 0.80)] if L.Q else [(r, -0.80), (r, 0.80)]
        p.add(lathe(ripple, q(40, 12), 80).rot('x', 90).move(x, 1.02, 0), ROPE)
        for s in (-1, 1): p.add(lathe([(0.10, -0.03), (r + 0.20, -0.03), (r + 0.22, -0.01), (r + 0.22, 0.01), (r + 0.20, 0.03), (0.10, 0.03)], q(44, 14), 40).rot('x', 90).move(x, 1.02, s * 0.84), Y); p.add(cyl(0.20, 0.14, n=q(28, 8), along='z', bevel=0.015).move(x, 1.02, s * 0.93), S)
    # the power pack on one side: doors, louvres, exhausts
    p.add(box((4.70, 1.80, 1.50), 0.05, q(3, 1)).move(-3.15, 1.28, 2.02), Y); p.add(box((4.80, 0.06, 1.60), 0.012, q(1, 0)).move(-3.15, 2.20, 2.02), G); p.add(box((6.9, 0.05, 0.10), 0.008, q(1, 0)).move(-2.40, 0.34, 2.78), Y)
    for x in (-5.5, -4.0, -2.5, -1.0, 0.8): p.add(plate(poly_round([(1.10, 0.10), (3.02, 0.29), (3.02, 0.35), (1.10, 0.35)], 0.02, w), 0.05, bevel=0.004, axis='z').rot('y', -90).move(x, 0, 0), Y); p.add(plate(poly_round([(1.10, 0.10), (2.92, 0.29), (2.92, 0.35), (1.10, 0.35)], 0.02, w), 0.05, bevel=0.004, axis='z').rot('y', 90).move(x, 0, 0), Y)
    for i, x in enumerate((-4.85, -3.72, -2.59, -1.46)):
        if L.Q: p.add(box((1.05, 1.46, 0.03), 0.010, 2).move(x, 1.30, 2.775), Y); p.add(box((0.05, 0.16, 0.03), 0.008, 1).move(x + 0.42, 1.30, 2.80), S)
        if i in (0, 1): p.add(louvres(0.82, 0.86, q(14, 7), d=0.045, t=0.006, tilt=40).move(x, 1.50, 2.80) if L.Q else box((0.82, 0.86, 0.02), 0, 0).move(x, 1.50, 2.79), G)
    for x in (-4.6, -4.2): p.add(tube(smooth([(x, 2.2, 1.7), (x, 2.95, 1.7), (x - 0.22, 3.10, 1.7)], 0.10, 6), 0.065, q(18, 7)), S)
    p.add(box((3.3, 1.05, 1.30), 0.04, q(3, 1)).move(-3.45, 0.90, -1.95), Y); p.add(cyl(0.44, 1.9, n=q(40, 12), along='x', bevel=0.05).move(-0.55, 0.80, -1.98), G)
    for x in (-1.2, 0.1): p.add(tube([(x, 0.80 + 0.452 * math.cos(a), -1.98 + 0.452 * math.sin(a)) for a in np.linspace(0, TAU, q(33, 13))[:-1]], 0.012, 6, closed=True), S)
    # walkways and rails
    p.add(box((6.75, 0.035, 0.42), 0.004, 0).move(-2.475, 0.36, -2.76), G); p.add(box((6.9, 0.035, 0.42), 0.004, 0).move(-2.40, 0.36, 2.88), G); p.add(box((1.75, 0.035, 1.49), 0.004, 0).move(0.17, 0.36, 1.92), G)
    def rail(pts):
        for h in (0.55, 1.05): p.add(tube(smooth([(x, y + h, z) for x, y, z in pts], 0.06, 4), 0.019, q(10, 5)), Y)
        for x, y, z in pts: p.add(tube([(x, y, z), (x, y + 1.05, z)], 0.019, q(10, 5)), Y)
    rail([(x, 0.37, 3.05) for x in (-5.8, -4.45, -3.1, -1.75, -0.4, 0.98)] + [(0.98, 0.37, 2.1), (0.98, 0.37, 1.25)]); rail([(x, 0.37, -2.98) for x in (-5.8, -4.4, -3.0, -1.6, -0.2, 0.9)]); rail([(x, 2.23, 2.70) for x in (-5.4, -4.2, -3.0, -1.8, -0.9)])
    # the cab: a steel tub, pillars, glass all round, somebody's seat in it
    cz, cw = -2.42, 1.16; tub = poly_round([(0.98, 0.14), (3.02, 0.14), (3.34, 0.60), (3.34, 0.86), (0.98, 0.86)], 0.05, w); p.add(plate(tub, cw, bevel=0.02, axis='z').move(0, 0, cz), Y)
    roof = poly_round([(0.92, 2.42), (3.12, 2.42), (3.24, 2.50), (3.05, 2.60), (0.92, 2.60)], 0.03, w); p.add(plate(roof, cw + 0.06, bevel=0.02, axis='z').move(0, 0, cz), Y)
    for s in (-1, 1):
        for a, b in (((1.02, 0.85), (1.02, 2.44)), ((3.30, 0.85), (3.10, 2.44)), ((2.10, 0.85), (2.10, 2.44))): p.add(tube([(a[0], a[1], cz + s * (cw / 2 - 0.04)), (b[0], b[1], cz + s * (cw / 2 - 0.04))], 0.042, q(10, 5)), 'char')
        p.add(plate([(1.02, 0.86), (3.29, 0.86), (3.10, 2.42), (1.02, 2.42)], 0.010, bevel=0, axis='z').move(0, 0, cz + s * (cw / 2 - 0.045)), 'glass_smoked')
    p.add(hull([(x, y, cz + s * (cw / 2 - 0.05)) for s in (-1, 1) for x, y in ((3.295, 0.86), (3.285, 0.86), (3.105, 2.42), (3.095, 2.42))]), 'glass_smoked'); p.add(box((0.012, 1.55, cw - 0.10), 0, 0).move(1.02, 1.64, cz), 'glass_smoked')
    p.add(box((0.50, 0.14, 0.50), 0.05, q(3, 1)).move(1.85, 1.02, cz), 'plastic_black'); p.add(box((0.14, 0.72, 0.48), 0.05, q(3, 1)).rot('z', 8).move(1.60, 1.42, cz), 'plastic_black'); p.add(box((0.40, 0.30, 0.90), 0.04, q(2, 0)).move(2.85, 0.98, cz), 'plastic_grey')
    if L.Q:
        for z in (-0.30, 0.30): p.add(box((0.42, 0.10, 0.09), 0.02, 2).move(1.95, 1.22, cz + z), 'plastic_black'); p.add(tube([(2.10, 1.26, cz + z), (2.14, 1.40, cz + z)], 0.012, 8), S); p.add(ball(0.025, 14).move(2.145, 1.415, cz + z), 'plastic_black')
        p.add(tube([(3.31, 1.0, cz - 0.38), (3.17, 1.95, cz + 0.12)], 0.009, 8), S); p.add(tube(smooth([(3.05, 0.95, cz - 0.66), (3.05, 2.20, cz - 0.66)], 0.05, 4), 0.016, 10), S)
        for z in (-0.40, 0.40): p.add(box((0.10, 0.13, 0.20), 0.02, 2).move(3.18, 2.70, cz + z), 'char'); p.add(box((0.012, 0.10, 0.17), 0.003, 1).move(3.234, 2.70, cz + z), 'lamp')
        p.add(lathe([(0.05, 0), (0.06, 0.02), (0.055, 0.11), (0.03, 0.135), (0, 0.14)], 24, 60).move(1.2, 2.60, cz), 'led')
    # counterweights: a tray and two stacks of cast slabs
    p.add(box((1.72, 0.18, 5.70), 0.02, q(2, 0)).move(-7.05, 0.42, 0), Y); p.add(box((1.0, 0.50, 1.5), 0.03, q(2, 0)).move(-6.35, 0.55, 0), Y)
    for s in (-1, 1):
        for i in range(6): p.add(box((1.62, 0.405, 2.42), 0.035, q(3, 1)).move(-7.05, 0.72 + 0.42 * i, s * 1.56), W)
        if L.Q:
            for i in range(6): [p.add(box((0.34, 0.12, 0.05), 0.012, 1).move(-7.05 + d, 0.74 + 0.42 * i, s * 2.775), S) for d in (-0.45, 0.45)]
        for x in (-7.45, -6.65): p.add(tube([(x, 3.03, s * 1.56 + z) if not i else (x, 3.03 + 0.13 * math.sin(a), s * 1.56 + 0.13 * math.cos(a)) for i, (z, a) in enumerate([(0, 0)] * 0 + [(0, a) for a in np.linspace(0.001, math.pi, q(12, 5))])], 0.022, q(10, 5)) if L.Q else box((0.05, 0.12, 0.2), 0, 0).move(x, 3.08, s * 1.56), S)
    # the gantry that holds the boom up: two legs forward, two back, laced across, rope wheels at the top
    top = np.array((-4.7, 8.70, 0)); f0 = np.array((0.35, 1.25, 0)); b0 = np.array((-6.0, 0.95, 0)); hw = lambda t: 1.02 - 0.44 * t
    for s in (-1, 1): z = np.array((0, 0, s)); p.add(rod(f0 + z * hw(0), top + z * hw(1), 0.115, 20), Y); p.add(rod(b0 + z * hw(0), top + z * hw(1), 0.095, 20), Y)
    for foot, n in ((f0, 6), (b0, 5)):
        for i in range(1, n + 1):
            a, b = (i - 1) / n, i / n; A, B = foot + (top - foot) * a, foot + (top - foot) * b; z = np.array((0, 0, 1)); p.add(rod(B - z * hw(b), B + z * hw(b), 0.050), Y); p.add(rod(A + z * hw(a) * (-1) ** i, B - z * hw(b) * (-1) ** i, 0.042), Y)
    p.add(cyl(0.11, 1.45, n=q(28, 8), along='z', bevel=0.01).move(*top), S)
    for i in range(6): p.add(sheave(0.42, 0.10).move(top[0], top[1], -0.36 + 0.144 * i), S)
    for s in (-1, 1): p.add(plate(poly_round([(-0.42, -0.55), (0.42, -0.55), (0.34, 0.36), (-0.34, 0.36)], 0.14, w), 0.05, bevel=0.008, axis='z').move(top[0], top[1], s * 0.56), Y)

HS, WS = 1.05, 1.20                                                                 # half the height and the width of the boom
def lattice(p, x0, x1, a, b, bays, rc=0.088, rb=0.044):
    """Four chords from one cross-section to another, laced on all four sides."""
    at_ = lambda t, sy, sz: np.array((x0 + (x1 - x0) * t, sy * (a[0] + (b[0] - a[0]) * t), sz * (a[1] + (b[1] - a[1]) * t)))
    for sy in (-1, 1):
        for sz in (-1, 1): p.add(rod(at_(0, sy, sz), at_(1, sy, sz), rc, 20), Y)
    for i in range(bays + 1):
        t = i / bays
        for A, B in (((1, 1), (1, -1)), ((-1, 1), (-1, -1)), ((1, 1), (-1, 1)), ((1, -1), (-1, -1))):
            p.add(rod(at_(t, *A), at_(t, *B), rb), Y)
            if i < bays: k = i % 2; p.add(rod(at_(t, *(A if k else B)), at_((i + 1) / bays, *(B if k else A)), rb), Y)
    return at_
def forks(p, x, end, a=(HS, WS)):
    """How one length is pinned to the next: a tongue in a fork at every chord."""
    for sy in (-1, 1):
        for sz in (-1, 1):
            for dz in ((-0.062, 0.062) if end else (0,)): p.add(plate(poly_round([(-0.17, -0.105), (0.13, -0.105), (0.13, 0.105), (-0.17, 0.105)], 0.05, q(4, 1)), 0.045 if end else 0.07, bevel=0.005, axis='z').move(x + (0.0 if end else 0.02), sy * a[0], sz * a[1] + dz), Y)
            if end: p.add(cyl(0.052, 0.27, n=q(20, 7), along='z', bevel=0.006).move(x + 0.06, sy * a[0], sz * a[1]), S)

@kit('crane_bay', **at(6.0, 2.3, 2.6))
def crane_bay(K): p = K.p('bay', 'steel', 1900); lattice(p, 0.06, 5.94, (HS, WS), (HS, WS), 4); forks(p, 5.94, True); forks(p, 0.06, False)

@kit('crane_foot', **at(7.0, 2.3, 2.6))
def crane_foot(K):
    # from its two foot pins it opens out to the full section
    p = K.p('foot', 'steel', 3600); lattice(p, 0.55, 6.94, (0.20, 0.92), (HS, WS), 4, 0.10); forks(p, 6.94, True)
    for s in (-1, 1):
        p.add(plate(poly_round([(-0.27, -0.27), (0.9, -0.36), (0.9, 0.36), (-0.27, 0.27)], 0.20, q(6, 1)), 0.13, bevel=0.010, axis='z').move(0, 0, s * 0.86), Y); p.add(cyl(0.15, 0.36, n=q(32, 9), along='z', bevel=0.012).move(0, 0, s * 0.86), S)
    p.add(box((0.9, 0.05, 1.7), 0.008, q(1, 0)).move(0.75, 0, 0), Y)

@kit('crane_tip', **at(7.4, 3.0, 2.6))
def crane_tip(K):
    # tapering to the head: rope wheels between two cheeks, the pins the hangers go to, a lamp and a wind gauge on top
    p = K.p('tip', 'steel', 5200); lattice(p, 0.06, 5.2, (HS, WS), (0.62, 0.66), 4); forks(p, 0.06, False); w = q(6, 1)
    cheek = poly_round([(4.85, -0.72), (6.35, -1.02), (6.85, -0.62), (6.85, -0.10), (6.10, 0.92), (4.85, 0.78)], 0.22, w)
    for s in (-1, 1): p.add(plate(cheek, 0.06, bevel=0.010, axis='z').move(0, 0, s * 0.62), Y); p.add(cyl(0.24, 0.05, n=q(32, 9), along='z', bevel=0.01).move(6.28, -0.48, s * 0.665), S); p.add(cyl(0.18, 0.05, n=q(32, 9), along='z', bevel=0.01).move(5.72, 0.48, s * 0.665), S)
    p.add(cyl(0.12, 1.30, n=q(28, 8), along='z', bevel=0.01).move(6.28, -0.48, 0), S); p.add(cyl(0.09, 1.30, n=q(24, 8), along='z', bevel=0.01).move(5.72, 0.48, 0), S)
    for i in range(6): p.add(sheave(0.52, 0.11).move(6.28, -0.48, -0.40 + 0.16 * i), S)
    for i in range(3): p.add(sheave(0.36, 0.10).move(5.72, 0.48, -0.20 + 0.20 * i), S)
    for s in (-1, 1): p.add(plate(poly_round([(-0.16, -0.30), (0.16, -0.30), (0.13, 0.17), (-0.13, 0.17)], 0.09, w), 0.09, bevel=0.008, axis='z').move(5.05, 1.0, s * 0.62), Y); p.add(cyl(0.055, 0.22, n=q(20, 7), along='z', bevel=0.006).move(5.05, 1.05, s * 0.62), S)
    if L.Q: p.add(tube([(5.9, 0.85, 0), (5.9, 1.65, 0)], 0.018, 10), S); p.add(lathe([(0.045, 0), (0.055, 0.02), (0.05, 0.10), (0.025, 0.125), (0, 0.13)], 20, 60).move(5.9, 1.65, 0), 'red_lens')

@kit('crane_hook', **at(1.42, 3.9, 0.98))
def crane_hook(K):
    p = K.p('hook', 'steel', 3400); w = q(8, 2)
    # the block: rope wheels between two cheeks painted in stripes
    cheek = poly_round([(-0.40, 1.25), (0.40, 1.25), (0.60, 2.30), (0.42, 3.10), (-0.42, 3.10), (-0.60, 2.30)], 0.24, w)
    for s in (-1, 1):
        p.add(plate(cheek, 0.07, bevel=0.012, axis='z').move(0, 0, s * 0.43), 'rail_yellow')
        for k in range(-3, 5):                                                      # (each stripe is cut to the outline of the cheek)
            c = 1.62 + 0.36 * k; band = [(-0.9, c - 0.9), (0.9, c + 0.9), (0.9, c + 1.08), (-0.9, c - 0.72)]; clip = band
            for i in range(len(cheek)):
                a, b = np.array(cheek[i]), np.array(cheek[(i + 1) % len(cheek)]); n = np.array((-(b - a)[1], (b - a)[0])); inn = n @ (np.array((0, 2.2)) - a) > 0; n = n if inn else -n; a = a + n / max(np.linalg.norm(n), 1e-9) * 0.03; out = []
                for j in range(len(clip)):
                    u, v = np.array(clip[j]), np.array(clip[(j + 1) % len(clip)]); du, dv = n @ (u - a), n @ (v - a)
                    if du >= 0: out.append(tuple(u))
                    if (du >= 0) != (dv >= 0): out.append(tuple(u + (v - u) * du / (du - dv)))
                clip = out
                if len(clip) < 3: break
            if len(clip) >= 3: p.add(plate(clip, 0.006, bevel=0, axis='z').move(0, 0, s * 0.467), 'strap_black')
        p.add(cyl(0.21, 0.06, n=q(32, 9), along='z', bevel=0.012).move(0, 2.45, s * 0.49), S)
    p.add(cyl(0.13, 0.98, n=q(28, 8), along='z', bevel=0.01).move(0, 2.45, 0), S)
    for i in range(5): p.add(sheave(0.52, 0.11).move(0, 2.45, -0.30 + 0.15 * i), S)
    for x in (-0.44, 0.44): p.add(cyl(0.035, 0.86, n=q(16, 6), along='z', bevel=0.004).move(x, 2.95 if x < 0 else 2.95, 0), S)
    # the crosshead, the nut and the double hook, forged in one
    p.add(box((0.86, 0.30, 0.72), 0.05, q(3, 1)).move(0, 1.28, 0), 'rail_yellow'); p.add(lathe([(0, 1.02), (0.26, 1.02), (0.28, 1.05), (0.28, 1.13), (0, 1.13)], q(36, 10), 40), S); p.add(cyl(0.155, 0.62, n=q(36, 10), bevel=0.01).move(0, 0.80, 0), T)
    for s in (-1, 1):
        path = curve([(0, 0.56, 0), (s * 0.02, 0.24, 0), (s * 0.13, -0.06, 0), (s * 0.34, -0.17, 0), (s * 0.55, -0.05, 0), (s * 0.63, 0.20, 0), (s * 0.60, 0.42, 0)], 36); m = len(path); u = np.linspace(0, 1, m); r = np.interp(u, (0, 0.2, 0.45, 0.62, 0.8, 1), (0.155, 0.170, 0.150, 0.125, 0.092, 0.048)); p.add(tube(path, r, q(28, 9), round_end=True), T)
        if L.Q: p.add(plate(poly_round([(0, -0.04), (0.42, -0.03), (0.42, 0.03), (0, 0.04)], 0.02, 4), 0.09, bevel=0.004, axis='z').rot('z', 180 if s < 0 else 0).move(s * 0.14, 0.43, 0), S)

@kit('crane_node', **at(0.62, 0.78, 0.62))
def crane_node(K):
    # the corner of the lifting frame: a casting the bars pin into, an eye above for the sling and one below
    p = K.p('node', 'steel', 180); w = q(6, 1); p.add(box((0.46, 0.40, 0.46), 0.05, q(3, 1)), Y)
    for a in range(0, 360, 90): p.add(cyl(0.165, 0.07, n=q(32, 9), along='x', bevel=0.012).move(0.255, 0, 0).rot('y', a), S)
    for s in (-1, 1): p.add(plate(poly_round([(-0.17, 0.18), (0.17, 0.18), (0.11, 0.42), (-0.11, 0.42)], 0.08, w), 0.07, bevel=0.008, axis='z').rot('x', 0 if s > 0 else 180), Y); p.add(cyl(0.045, 0.16, n=q(20, 7), along='z', bevel=0.005).move(0, s * 0.33, 0), S)

@kit('crane_bar', **at(1.0, 0.34, 0.34))
def crane_bar(K): p = K.p('bar', 'steel', 60); p.add(lathe([(0.155, -0.5), (0.155, 0.5)], q(36, 10), 60).rot('z', -90), Y)

@kit('crane_beam', **at(1.0, 0.32, 0.30))
def crane_beam(K):
    p = K.p('beam', 'steel', 127); h, b, tw, tf, r = 0.16, 0.15, 0.00575, 0.0205, 0.024; k = q(5, 1); f = [(h, -b), (h, b), (h - tf, b)] + [(h - tf - r + r * math.sin(a), tw + r - r * math.cos(a)) for a in np.linspace(math.pi / 2, 0, k + 1)]; f += [(-y, z) for y, z in f[::-1]]; f = f[:len(f)]
    prof = [(h, -b), (h, b), (h - tf, b)] + [(h - tf - r * (1 - math.cos(a)), tw + r * (1 - math.sin(a))) for a in np.linspace(0, math.pi / 2, k + 1)] + [(-(h - tf) + r * (1 - math.cos(a)), tw + r * (1 - math.sin(a))) for a in np.linspace(math.pi / 2, 0, k + 1)] + [(-(h - tf), b), (-h, b), (-h, -b), (-(h - tf), -b)] + [(-(h - tf) + r * (1 - math.cos(a)), -tw - r * (1 - math.sin(a))) for a in np.linspace(0, math.pi / 2, k + 1)] + [(h - tf - r * (1 - math.cos(a)), -tw - r * (1 - math.sin(a))) for a in np.linspace(math.pi / 2, 0, k + 1)] + [(h - tf, -b)]
    p.add(sweep([(z, y) for y, z in prof], [(-0.5, 0, 0), (0.5, 0, 0)], caps=False, angle=30), 'steel_mill')

@kit('crane_lug', **at(0.36, 0.95, 0.36))
def crane_lug(K):
    # the end of a lifting beam: a plate welded across it and an eye standing up, with the shackle in it; the origin is the end of the beam at its middle height
    p = K.p('lug', 'steel', 46); w = q(6, 1); p.add(box((0.03, 0.36, 0.34), 0.004, q(1, 0)).move(0.015, 0, 0), 'steel_mill'); p.add(plate(poly_round([(-0.16, 0.12), (0.17, 0.12), (0.17, 0.34), (0.05, 0.50), (-0.09, 0.50), (-0.16, 0.34)], 0.07, w), 0.05, bevel=0.006, axis='z').move(0.02, 0, 0), 'steel_mill')
    p.add(cyl(0.034, 0.24, n=q(20, 7), along='z', bevel=0.004).move(0.02, 0.385, 0), S); bow = smooth([(0.02, 0.385, 0.095), (0.02, 0.56, 0.095), (0.02, 0.78, 0.06), (0.02, 0.78, -0.06), (0.02, 0.56, -0.095), (0.02, 0.385, -0.095)], 0.075, 8); p.add(tube(bow, 0.026, q(16, 6)), 'rail_yellow')

@kit('crane_deck', **at(1.2, 0.03, 1.2))
def crane_deck(K): p = K.p('deck', 'steel', 340); p.add(box((1.196, 0.028, 1.196), 0.004, q(1, 0)).move(0, 0.014, 0), 'steel_mill')
