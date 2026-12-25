"""Cross-section profiles for the 3D Lab parts, and their section properties.

Each profile is the exact outline the lab renders (root fillets on rolled
sections, corner radii on hollow sections, eased arrises on timber, the cores of
a hollowcore plank, the waves of a corrugated sheet). Gmsh meshes that outline
and the properties are integrated over the mesh, so the shape you see is the
shape the stress solver uses.

Run:  python tools/lab/sections.py [--check]   (needs the `gmsh` Python package)
Out:  tools/lab/out/sections.json, and the SECTIONS block of src/components/lab/engine/parts.ts is rewritten in place
      --check also compares the rolled-steel sections with their published catalogue values

Axes: x runs along the member, y is the section's depth (up, as the part is first set down), z its width.
Points are [y, z] in metres, measured from the centroid. Outer loop is counter-clockwise, holes clockwise.
"""
import json, math, os, sys
import gmsh

Q = math.pi / 2

# ------------------------------------------------------------------ outline builders

def arc(cy, cz, r, a0, a1, n):
    return [[cy + r * math.cos(a0 + (a1 - a0) * i / n), cz + r * math.sin(a0 + (a1 - a0) * i / n)] for i in range(n + 1)]

def rounded_rect(h, b, r=0.0, n=3):
    """Depth h (y) by width b (z). Starts on the top face and runs top, +z side, bottom, -z side."""
    if r <= 0:
        return [[h / 2, -b / 2], [h / 2, b / 2], [-h / 2, b / 2], [-h / 2, -b / 2]]
    y, z = h / 2 - r, b / 2 - r
    return arc(y, -z, r, -Q, 0, n) + arc(y, z, r, 0, Q, n) + arc(-y, z, r, Q, 2 * Q, n) + arc(-y, -z, r, 2 * Q, 3 * Q, n)

def chamfered_rect(h, b, c):
    y, z = h / 2, b / 2
    return [[y, -z + c], [y, z - c], [y - c, z], [-y + c, z], [-y, z - c], [-y, -z + c], [-y + c, -z], [y - c, -z]]

def circle(r, n=32):
    """A regular polygon with the same area as the circle of radius r."""
    r *= math.sqrt(2 * math.pi / (n * math.sin(2 * math.pi / n)))
    return [[r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n)] for i in range(n)]

def i_section(h, b, tf, tw, r, n=4):
    """I or H section standing on its flange: depth h along y, flanges b wide."""
    y0, y1, z0, z1 = h / 2, h / 2 - tf, b / 2, tw / 2
    pts = [[-y0, -z0], [-y1, -z0]]
    pts += arc(-y1 + r, -z1 - r, r, 2 * Q, Q, n)
    pts += arc(y1 - r, -z1 - r, r, Q, 0, n)
    pts += [[y1, -z0], [y0, -z0], [y0, z0], [y1, z0]]
    pts += arc(y1 - r, z1 + r, r, 0, -Q, n)
    pts += arc(-y1 + r, z1 + r, r, -Q, -2 * Q, n)
    pts += [[-y1, z0], [-y0, z0]]
    return pts

def channel(h, b, tf, tw, r, n=4):
    """Parallel-flange channel, web upright at z = 0..tw, flanges pointing +z."""
    y0, y1 = h / 2, h / 2 - tf
    pts = [[-y0, 0], [-y0, b], [-y1, b]]
    pts += arc(-y1 + r, tw + r, r, -2 * Q, -Q, n)
    pts += arc(y1 - r, tw + r, r, -Q, 0, n)
    pts += [[y1, b], [y0, b], [y0, 0]]
    return pts

def angle(a, b, t, r1, r2, n=4):
    """Angle sitting on its b leg (along z), with the a leg standing up at z = 0..t."""
    pts = [[0, 0], [a, 0]]
    pts += arc(a - r2, t - r2, r2, 0, Q, n)                # toe of the upright leg
    pts += arc(t + r1, t + r1, r1, -Q, -2 * Q, n)          # root fillet
    pts += arc(t - r2, b - r2, r2, 0, Q, n)                # toe of the flat leg
    pts += [[0, b]]
    return pts

def tee(h, b, tf, tw, r, n=4):
    """Tee with the table on top: overall depth h, table b wide and tf thick, stem tw."""
    y0 = h / 2
    pts = [[y0, -b / 2], [y0, b / 2], [y0 - tf, b / 2]]
    pts += arc(y0 - tf - r, tw / 2 + r, r, 0, -Q, n)
    pts += [[-y0, tw / 2], [-y0, -tw / 2]]
    pts += arc(y0 - tf - r, -tw / 2 - r, r, Q, 0, n)
    pts += [[y0 - tf, -b / 2]]
    return pts

def _unit(v):
    l = math.hypot(*v)
    return [v[0] / l, v[1] / l]

def fillet(pts, r, n=3):
    """Round the inside corners of an open polyline with radius r."""
    if r <= 0:
        return [list(p) for p in pts]
    out = [list(pts[0])]
    for i in range(1, len(pts) - 1):
        p0, p1, p2 = pts[i - 1], pts[i], pts[i + 1]
        v1, v2 = _unit([p0[0] - p1[0], p0[1] - p1[1]]), _unit([p2[0] - p1[0], p2[1] - p1[1]])
        ang = math.acos(max(-1, min(1, v1[0] * v2[0] + v1[1] * v2[1])))
        if ang > math.pi - 1e-3:
            out.append(list(p1)); continue
        d = min(r / math.tan(ang / 2), 0.45 * math.dist(p0, p1), 0.45 * math.dist(p2, p1))
        rr = d * math.tan(ang / 2)
        bis = _unit([v1[0] + v2[0], v1[1] + v2[1]])
        c = [p1[0] + bis[0] * rr / math.sin(ang / 2), p1[1] + bis[1] * rr / math.sin(ang / 2)]
        a = [p1[0] + v1[0] * d, p1[1] + v1[1] * d]; b = [p1[0] + v2[0] * d, p1[1] + v2[1] * d]
        a0, a1 = math.atan2(a[1] - c[1], a[0] - c[0]), math.atan2(b[1] - c[1], b[0] - c[0])
        da = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
        out += [[c[0] + rr * math.cos(a0 + da * k / n), c[1] + rr * math.sin(a0 + da * k / n)] for k in range(n + 1)]
    out.append(list(pts[-1]))
    return out

def strip(centre, t):
    """A thin-walled profile: the centreline polyline thickened to t."""
    n = len(centre); left, right = [], []
    for i, p in enumerate(centre):
        d0 = _unit([p[0] - centre[i - 1][0], p[1] - centre[i - 1][1]]) if i > 0 else None
        d1 = _unit([centre[i + 1][0] - p[0], centre[i + 1][1] - p[1]]) if i < n - 1 else None
        d0, d1 = d0 or d1, d1 or d0
        nrm = _unit([-(d0[1] + d1[1]), d0[0] + d1[0]])
        k = t / 2 / max(0.3, nrm[0] * -d0[1] + nrm[1] * d0[0])     # mitre
        left.append([p[0] + nrm[0] * k, p[1] + nrm[1] * k]); right.append([p[0] - nrm[0] * k, p[1] - nrm[1] * k])
    return left + right[::-1]

def t_slot(s=0.040, slot=0.008, neck=0.0045, half=0.0082, deep=0.01225, floor=0.004, r=0.0015):
    """Square modular framing extrusion with a T-slot in every face."""
    h = s / 2
    side = [[-slot / 2, 0], [-slot / 2, neck], [-half, neck], [-half, 0.009], [-floor, deep], [floor, deep], [half, 0.009], [half, neck], [slot / 2, neck], [slot / 2, 0]]
    pts = []
    for k in range(4):                                   # faces +y, +z, -y, -z, each walked counter-clockwise
        ca, sa = math.cos(k * Q), math.sin(k * Q)
        corner = arc(h - r, -(h - r), r, -Q, 0, 2)
        for y, z in corner + [[h - d, sv] for sv, d in side]:
            pts.append([y * ca - z * sa, y * sa + z * ca])
    return pts

def rail():
    """Flat-bottom railway rail, 54 kg/m class: 159 high, 140 foot, 69 head, 16 web. Built from the foot up."""
    half = [[0, 70], [10, 70], [16, 40], [28, 14], [36, 9], [42, 8], [100, 8], [108, 9.5], [114, 16], [124, 33], [126.5, 34.5], [149, 34.5], [153, 31.5], [157.5, 22], [159, 9]]
    pts = [[y / 1000, z / 1000] for y, z in half]
    return [[y, -z] for y, z in pts[::-1]] + pts          # the mirror side, then this side: bottom-left round to top and back

def hollowcore():
    """200 x 1200 prestressed hollowcore plank: six 150 mm cores, keyed edges."""
    outer = [[-0.100, -0.598], [-0.100, 0.598], [-0.060, 0.598], [-0.040, 0.588], [0.060, 0.588], [0.075, 0.578], [0.100, 0.578],
             [0.100, -0.578], [0.075, -0.578], [0.060, -0.588], [-0.040, -0.588], [-0.060, -0.598]]
    holes = [[[y, z + (-0.475 + 0.190 * i)] for y, z in circle(0.075, 24)] for i in range(6)]
    return outer, holes

def decking():
    """28 x 145 softwood deck board, reeded on top: seven 6 mm grooves, eased edges."""
    h, b = 0.028, 0.145
    top = [[h / 2, -b / 2 + 0.003]]
    for i in range(7):
        c = -0.054 + i * 0.018
        top += [[h / 2, c - 0.0045], [h / 2 - 0.003, c - 0.003], [h / 2 - 0.003, c + 0.003], [h / 2, c + 0.0045]]
    top += [[h / 2, b / 2 - 0.003], [h / 2 - 0.003, b / 2], [-h / 2 + 0.003, b / 2], [-h / 2, b / 2 - 0.003], [-h / 2, -b / 2 + 0.003], [-h / 2 + 0.003, -b / 2], [h / 2 - 0.003, -b / 2]]
    return top

def tongue_groove():
    """21 x 137 floorboard: 6 mm tongue on one edge, matching groove on the other."""
    h, b, t = 0.021, 0.131, 0.006
    return [[h / 2, -b / 2], [h / 2, b / 2], [t / 2, b / 2], [t / 2, b / 2 + 0.006], [-t / 2, b / 2 + 0.006], [-t / 2, b / 2], [-h / 2, b / 2],
            [-h / 2, -b / 2], [-0.0034, -b / 2], [-0.0034, -b / 2 + 0.007], [0.0034, -b / 2 + 0.007], [0.0034, -b / 2]]

def deck_board():
    """25 x 140 hollow wood-plastic composite deck board with four cores."""
    outer = rounded_rect(0.025, 0.140, 0.002, 2)
    holes = [[[y, z + (-0.048 + 0.032 * i)] for y, z in rounded_rect(0.013, 0.026, 0.0015, 2)] for i in range(4)]
    return outer, holes

def trapezoid_deck(pitch=0.200, depth=0.035, top=0.040, slope=0.020, ribs=5, t=0.001):
    flat = pitch - top - 2 * slope
    c = [[0, -ribs * pitch / 2]]
    z = -ribs * pitch / 2
    for _ in range(ribs):
        c += [[0, z + flat / 2], [depth, z + flat / 2 + slope], [depth, z + flat / 2 + slope + top], [0, z + flat / 2 + 2 * slope + top]]
        z += pitch
    c += [[0, z]]
    return strip(fillet(c, 0.004, 2), t)

def corrugated(pitch=0.0762, depth=0.018, waves=13, t=0.0006, n=12):
    c = [[depth / 2 * math.sin(2 * math.pi * i / n), (i / n - waves / 2) * pitch] for i in range(waves * n + 1)]
    return strip(c, t)

# ------------------------------------------------------------------ geometry helpers

def pantile_line(pitch=0.200, roll=0.050, waves=6, n=8):
    """The line a course of single-roman clay tiles follows across the roof: a flat pan, then a half-round roll, six times over."""
    pts = []
    for i in range(waves):
        z0 = -waves * pitch / 2 + i * pitch
        pts.append([0.0, z0])
        c = z0 + pitch - roll
        for k in range(n):
            a = math.pi * (1 - k / n)
            pts.append([roll * math.sin(a), c + roll * math.cos(a)])
    pts.append([0.0, waves * pitch / 2])
    return pts

def signed_area(p):
    return 0.5 * sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))

def dedupe(p):
    out = []
    for q in p:
        if not out or math.hypot(q[0] - out[-1][0], q[1] - out[-1][1]) > 1e-7:
            out.append(list(q))
    if math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) < 1e-7:
        out.pop()
    return out

def orient(p, ccw):
    p = dedupe(p)
    return p if (signed_area(p) > 0) == ccw else p[::-1]

def convex_hull(points, keep=28):
    pts = sorted(set((round(y, 7), round(z, 7)) for y, z in points))
    cr = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for p in pts:
        while len(lo) >= 2 and cr(lo[-2], lo[-1], p) <= 1e-13: lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(up) >= 2 and cr(up[-2], up[-1], p) <= 1e-13: up.pop()
        up.append(p)
    hull = lo[:-1] + up[:-1]
    while len(hull) > keep:                              # drop the vertex that changes the outline least
        n = len(hull)
        i = min(range(n), key=lambda i: abs(cr(hull[i - 1], hull[i], hull[(i + 1) % n])))
        hull.pop(i)
    return [list(p) for p in hull]

# ------------------------------------------------------------------ section properties

def tri_abs_moment(u, area):
    """Integral of |u| over a triangle whose vertices sit at distances u from the axis."""
    s = [1 if c >= 0 else -1 for c in u]
    if s[0] == s[1] == s[2]:
        return area * abs(sum(u)) / 3
    k = 0 if s[0] != s[1] and s[0] != s[2] else 1 if s[1] != s[0] and s[1] != s[2] else 2   # the vertex alone on its side
    a, b = (k + 1) % 3, (k + 2) % 3
    ta, tb = u[k] / (u[k] - u[a]), u[k] / (u[k] - u[b])
    tip_area = area * ta * tb
    return tip_area * abs(u[k]) / 3 + abs(area * sum(u) / 3 - tip_area * u[k] / 3)

def tri_area_below(u, area, c):
    """Area of the part of a triangle with u < c."""
    v = sorted(u)
    if c <= v[0]: return 0.0
    if c >= v[2]: return area
    if c <= v[1]:
        return area * (c - v[0]) ** 2 / ((v[1] - v[0]) * (v[2] - v[0]))
    return area - area * (v[2] - c) ** 2 / ((v[2] - v[1]) * (v[2] - v[0]))

def plastic_modulus(us, areas, A):
    """Plastic modulus about the equal-area axis (found by bisection), for distances u from the centroid."""
    lo, hi = min(min(u) for u in us), max(max(u) for u in us)
    for _ in range(60):
        mid = (lo + hi) / 2
        if sum(tri_area_below(u, a, mid) for u, a in zip(us, areas)) < A / 2: lo = mid
        else: hi = mid
    c = (lo + hi) / 2
    return sum(tri_abs_moment([x - c for x in u], a) for u, a in zip(us, areas))

def properties(outer, holes, size):
    """Mesh the profile with Gmsh and integrate its properties. Returns them with the centroid's position."""
    gmsh.model.add('s')
    def loop(pts):
        ids = [gmsh.model.geo.addPoint(y, z, 0, size) for y, z in pts]
        lines = [gmsh.model.geo.addLine(ids[i], ids[(i + 1) % len(ids)]) for i in range(len(ids))]
        return gmsh.model.geo.addCurveLoop(lines)
    surf = gmsh.model.geo.addPlaneSurface([loop(outer)] + [loop(h) for h in holes])
    gmsh.model.geo.synchronize()
    gmsh.model.mesh.generate(2)
    tags, coords, _ = gmsh.model.mesh.getNodes()
    xy = {int(t): (coords[3 * i], coords[3 * i + 1]) for i, t in enumerate(tags)}
    _, _, conn = gmsh.model.mesh.getElements(2, surf)
    tri = [int(v) for v in conn[0]]
    A = Sy = Sz = 0.0
    tris = []
    for i in range(0, len(tri), 3):
        p = [xy[tri[i]], xy[tri[i + 1]], xy[tri[i + 2]]]
        a2 = abs((p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1])) / 2
        tris.append((p, a2)); A += a2
        Sy += a2 * sum(q[0] for q in p) / 3; Sz += a2 * sum(q[1] for q in p) / 3
    cy, cz = Sy / A, Sz / A
    Izz = Iyy = Iyz = 0.0
    ys, zs, areas = [], [], []
    for p, a2 in tris:
        y = [q[0] - cy for q in p]; z = [q[1] - cz for q in p]
        # exact second moments of a triangle about axes through the centroid of the section
        Izz += a2 / 6 * (y[0] ** 2 + y[1] ** 2 + y[2] ** 2 + y[0] * y[1] + y[1] * y[2] + y[2] * y[0])
        Iyy += a2 / 6 * (z[0] ** 2 + z[1] ** 2 + z[2] ** 2 + z[0] * z[1] + z[1] * z[2] + z[2] * z[0])
        Iyz += a2 / 12 * (sum(y) * sum(z) + y[0] * z[0] + y[1] * z[1] + y[2] * z[2])
        ys.append(y); zs.append(z); areas.append(a2)
    Zz, Zy = plastic_modulus(ys, areas, A), plastic_modulus(zs, areas, A)
    gmsh.model.remove()
    return dict(A=A, Izz=Izz, Iyy=Iyy, Iyz=Iyz, Zz=Zz, Zy=Zy, cy=cy, cz=cz, n=len(tris))

# ------------------------------------------------------------------ the parts
# name: outer, holes, mesh size, shear areas (load along y, load along z), collider pieces, note.
# Collider pieces are what other parts bump into: ('box', y0, y1, z0, z1), ('round', radius) or ('poly', points).
# Without any, the part collides as its bounding box.

def rect_part(h, b, r, note, size=None, n=3):
    return dict(outer=rounded_rect(h, b, r, n), holes=[], size=size or min(h, b) / 4, shear=(h * b / 1.5, h * b / 1.5), note=note)

def i_part(h, b, tf, tw, r, note):
    return dict(outer=i_section(h, b, tf, tw, r), holes=[], size=tw / 2.5, shear=((h - tf) * tw, 2 * b * tf / 1.5),
                pieces=[('box', h / 2 - tf, h / 2, -b / 2, b / 2), ('box', -h / 2, -h / 2 + tf, -b / 2, b / 2), ('box', -h / 2 + tf, h / 2 - tf, -tw / 2, tw / 2)], note=note)

def ring_part(d, t, note, n=32):
    ro, ri = d / 2, d / 2 - t
    A = math.pi * (ro * ro - ri * ri)
    return dict(outer=circle(ro, n), holes=[circle(ri, n)], size=t / 2.5, shear=(A / 2, A / 2), pieces=[('round', ro)], note=note)

def disc_part(d, note, n=24):
    A = math.pi * d * d / 4
    return dict(outer=circle(d / 2, n), holes=[], size=d / 10, shear=(A * 0.75, A * 0.75), pieces=[('round', d / 2)], note=note)

def box_part(h, b, t, ro, ri, note):
    return dict(outer=rounded_rect(h, b, ro, 4), holes=[rounded_rect(h - 2 * t, b - 2 * t, ri, 3)], size=t / 2.5,
                shear=(2 * t * (h - t), 2 * t * (b - t)), note=note)

_hc_outer, _hc_holes = hollowcore()
_db_outer, _db_holes = deck_board()
_z = [[0.080, -0.062], [0.100, -0.062], [0.100, 0], [-0.100, 0], [-0.100, 0.062], [-0.080, 0.062]]
_c = [[0.060, 0.064], [0.075, 0.064], [0.075, 0], [-0.075, 0], [-0.075, 0.064], [-0.060, 0.064]]
_st = [[0.01175, -0.011], [0.01925, -0.011], [0.01925, -0.01925], [-0.01925, -0.01925], [-0.01925, 0.01925], [0.01925, 0.01925], [0.01925, 0.011], [0.01175, 0.011]]
_sp = [[0.133, -0.292], [0.150, -0.292], [0.150, -0.262], [0, -0.130], [0, 0.130], [0.150, 0.262], [0.150, 0.292], [0.133, 0.292]]
_plinth = [[0.285, -0.026], [0.258, 0.034], [0.232, 0.034], [0.225, 0.028], [0.225, 0.020], [0.0, 0.020], [0.0, -0.026]]
_kerb = [[0, -0.0625], [0, 0.0625], [0.255, 0.0625], [0.255, -0.022], [0.251, -0.034], [0.243, -0.041], [0.125, -0.0625]]
_tbeam = [[0, -0.065], [0, 0.065], [0.040, 0.065], [0.062, 0.036], [0.150, 0.029], [0.150, -0.029], [0.062, -0.036], [0.040, -0.065]]

PARTS = {
    # ---- the original five
    'beam':  dict(i_part(0.080, 0.100, 0.005, 0.004, 0.005, 'H-section 80 x 100, 5 mm flanges, 4 mm web, 5 mm root fillets'), size=0.0008, shear=(0.070 * 0.004, 2 * 0.100 * 0.005 / 1.5)),
    'tube':  dict(outer=rounded_rect(0.050, 0.100, 0.004, 4), holes=[rounded_rect(0.044, 0.094, 0.001, 2)], size=0.0006,
                  shear=(2 * 0.003 * 0.047, 2 * 0.003 * 0.097), note='box 50 x 100, 3 mm wall, 4 mm outer corner radius'),
    'plank': dict(rect_part(0.050, 0.300, 0.003, '50 x 300 sawn and planed, 3 mm eased arrises'), size=0.002),
    'ply':   dict(rect_part(0.018, 1.200, 0, '18 mm sheet, 1200 wide'), size=0.003),
    'sheet': dict(rect_part(0.0125, 1.200, 0, '12.5 mm board, 1200 wide'), size=0.003),

    # ---- beams and girders
    'ipe200':   i_part(0.200, 0.100, 0.0085, 0.0056, 0.012, 'IPE 200: 200 x 100, 8.5 mm flanges, 5.6 mm web, 12 mm root radius'),
    'channel':  dict(outer=channel(0.160, 0.070, 0.0095, 0.0055, 0.012), holes=[], size=0.0022, shear=(0.1505 * 0.0055, 2 * 0.070 * 0.0095 / 1.5),
                     pieces=[('box', 0.0705, 0.080, 0, 0.070), ('box', -0.080, -0.0705, 0, 0.070), ('box', -0.0705, 0.0705, 0, 0.0055)],
                     note='UPE 160 channel: 160 x 70, 9.5 mm flanges, 5.5 mm web, 12 mm root radius'),
    'tee':      dict(outer=[[-y, z] for y, z in tee(0.080, 0.080, 0.009, 0.009, 0.009)], holes=[], size=0.003, shear=(0.080 * 0.009, 0.080 * 0.009 / 1.5),
                     pieces=[('box', -0.040, -0.031, -0.040, 0.040), ('box', -0.031, 0.040, -0.0045, 0.0045)], note='T 80 x 80 x 9, 9 mm root radius, table down'),
    'gfrp_i':   i_part(0.200, 0.100, 0.010, 0.010, 0.005, 'pultruded I 200 x 100 x 10'),
    'glulam':   dict(rect_part(0.315, 0.090, 0.003, '90 x 315 glulam, seven 45 mm laminations'), size=0.008),
    'lvl':      dict(rect_part(0.300, 0.045, 0.002, '45 x 300 laminated veneer lumber, 3 mm veneers on edge'), size=0.006),
    'oak_beam': dict(outer=chamfered_rect(0.150, 0.150, 0.004), holes=[], size=0.008, shear=(0.015, 0.015), note='150 x 150 sawn oak, chamfered arrises'),
    't_beam':   dict(outer=_tbeam, holes=[], size=0.005, shear=(0.150 * 0.058 / 1.5, 0.130 * 0.040 / 1.5),
                     pieces=[('box', 0, 0.045, -0.065, 0.065), ('box', 0.045, 0.150, -0.032, 0.032)], note='150 deep prestressed floor beam, inverted T, 130 mm bearing flange'),
    'stone_lintel': dict(rect_part(0.150, 0.200, 0.004, '150 x 200 sawn sandstone'), size=0.008),
    'rc_lintel':    dict(outer=chamfered_rect(0.140, 0.100, 0.006), holes=[], size=0.006, shear=(0.014 / 1.5, 0.014 / 1.5), note='100 x 140 precast reinforced lintel'),

    # ---- columns and posts
    'heb200':    i_part(0.200, 0.200, 0.015, 0.009, 0.018, 'HEB 200: 200 x 200, 15 mm flanges, 9 mm web, 18 mm root radius'),
    'shs':       box_part(0.100, 0.100, 0.005, 0.0075, 0.005, 'hot-finished square hollow section 100 x 100 x 5'),
    'iron_column': ring_part(0.150, 0.020, 'hollow cast-iron column, 150 mm diameter, 20 mm wall'),
    'rc_column': dict(outer=chamfered_rect(0.250, 0.250, 0.015), holes=[], size=0.012, shear=(0.0625 / 1.5, 0.0625 / 1.5), note='250 x 250 precast reinforced column, 15 mm chamfers'),
    'post':      dict(rect_part(0.100, 0.100, 0.004, '100 x 100 planed softwood post'), size=0.006),
    'pole':      disc_part(0.150, '150 mm peeled softwood pole', 32),
    'bamboo':    ring_part(0.100, 0.010, 'bamboo culm, 100 mm diameter, 10 mm wall'),

    # ---- tubes and pipes
    'chs':        ring_part(0.1143, 0.005, 'circular hollow section 114.3 x 5'),
    'scaffold':   ring_part(0.0483, 0.004, 'scaffold tube 48.3 x 4.0', 24),
    'stainless':  ring_part(0.0424, 0.002, 'stainless tube 42.4 x 2.0', 24),
    'alu_tube':   ring_part(0.060, 0.004, 'aluminium tube 60 x 4', 24),
    'cfrp_tube':  ring_part(0.060, 0.002, 'carbon-fibre tube 60 x 2', 24),
    'pvc_pipe':   ring_part(0.110, 0.0032, 'PVC-U pipe 110 x 3.2'),
    'conc_pipe':  ring_part(0.400, 0.050, 'concrete pipe, 300 mm bore, 50 mm wall', 40),

    # ---- bars, angles and extrusions
    'angle':    dict(outer=angle(0.100, 0.100, 0.010, 0.012, 0.006), holes=[], size=0.003, shear=(0.100 * 0.010 / 1.5, 0.100 * 0.010 / 1.5),
                     pieces=[('box', 0, 0.010, 0, 0.100), ('box', 0.010, 0.100, 0, 0.010)], note='equal angle 100 x 100 x 10, 12 mm root radius'),
    'flat_bar': dict(rect_part(0.010, 0.100, 0.001, 'flat bar 100 x 10', n=2), size=0.0025),
    'rebar':    disc_part(0.016, '16 mm ribbed reinforcing bar (core diameter)', 20),
    't_slot':   dict(outer=t_slot(), holes=[circle(0.0034, 16)], size=0.0009, shear=(0.00030, 0.00030), note='40 x 40 modular framing extrusion, 8 mm T-slots'),
    'strut':    dict(outer=strip(_st, 0.0025), holes=[], size=0.001, shear=(2 * 0.041 * 0.0025, 0.041 * 0.0025 / 1.5), note='strut channel 41 x 41 x 2.5, lips turned in'),

    # ---- light-gauge sections and sheeting
    'z_purlin': dict(outer=strip(fillet(_z, 0.004), 0.002), holes=[], size=0.0008, shear=(0.200 * 0.002, 2 * 0.062 * 0.002 / 1.5),
                     pieces=[('box', 0.099, 0.101, -0.062, 0), ('box', -0.101, -0.099, 0, 0.062), ('box', -0.100, 0.100, -0.001, 0.001)], note='cold-formed Z 200 x 62 x 2.0, 20 mm lips'),
    'c_purlin': dict(outer=strip(fillet(_c, 0.003), 0.0016), holes=[], size=0.00065, shear=(0.150 * 0.0016, 2 * 0.064 * 0.0016 / 1.5),
                     pieces=[('box', 0.0742, 0.0758, 0, 0.064), ('box', -0.0758, -0.0742, 0, 0.064), ('box', -0.075, 0.075, -0.0008, 0.0008)], note='cold-formed lipped C 150 x 64 x 1.6'),
    'roof_deck': dict(outer=trapezoid_deck(), holes=[], size=0.0005, shear=(10 * 0.040 * 0.001, 1.0 * 0.001 / 1.5), note='trapezoidal deck 35 mm deep, 200 mm pitch, 1.0 mm, 1000 cover'),
    'corrugated': dict(outer=corrugated(), holes=[], size=0.0003, shear=(26 * 0.012 * 0.0006, 0.99 * 0.0006 / 1.5), note='corrugated sheet 76 mm pitch, 18 mm deep, 0.6 mm, 13 waves'),
    'tread_plate': dict(rect_part(0.006, 1.000, 0, '6 mm tread plate, 1000 wide'), size=0.002),

    # ---- timber framing
    'stud':      dict(rect_part(0.045, 0.095, 0.003, '45 x 95 planed softwood stud'), size=0.004),
    'joist':     dict(rect_part(0.200, 0.047, 0.003, '47 x 200 softwood joist, on edge'), size=0.005),
    'scaffold_board': dict(rect_part(0.038, 0.225, 0.002, '38 x 225 scaffold board', n=2), size=0.004),
    'decking':   dict(outer=decking(), holes=[], size=0.002, shear=(0.025 * 0.145 / 1.5, 0.025 * 0.145 / 1.5), note='28 x 145 reeded softwood deck board'),
    'floorboard': dict(outer=tongue_groove(), holes=[], size=0.0015, shear=(0.021 * 0.131 / 1.5, 0.021 * 0.131 / 1.5),
                       pieces=[('box', -0.0105, 0.0105, -0.0655, 0.0655), ('box', -0.003, 0.003, 0.0655, 0.0715)], note='21 x 137 tongue-and-groove floorboard'),
    'arris_rail': dict(outer=[[0, -0.053], [0, 0.053], [0.053, 0]], holes=[], size=0.004, shear=(0.0028 / 1.5, 0.0028 / 1.5),
                       pieces=[('poly', [[0, -0.053], [0, 0.053], [0.053, 0]])], note='75 x 75 arris rail (triangular), lying on its long face'),
    'sleeper':   dict(outer=chamfered_rect(0.150, 0.250, 0.005), holes=[], size=0.010, shear=(0.0375 / 1.5, 0.0375 / 1.5), note='150 x 250 oak sleeper'),

    # ---- slabs and panels
    'clt':       dict(rect_part(0.100, 1.200, 0, '100 mm cross-laminated timber, three layers (30-40-30), 1200 wide'), size=0.012),
    'osb':       dict(rect_part(0.018, 1.200, 0, '18 mm OSB/3, 1200 wide'), size=0.003),
    'hollowcore': dict(outer=_hc_outer, holes=_hc_holes, size=0.008, shear=(7 * 0.040 * 0.200, 2 * 1.196 * 0.025 / 1.5), note='200 x 1200 hollowcore plank, six 150 mm cores'),
    'flag':      dict(outer=chamfered_rect(0.050, 0.600, 0.003), holes=[], size=0.006, shear=(0.030 / 1.5, 0.030 / 1.5), note='600 wide x 50 paving flag'),
    'glass':     dict(rect_part(0.012, 1.000, 0.001, '12 mm toughened glass, 1000 wide, arrissed edges', n=2), size=0.003),
    'deck_board': dict(outer=_db_outer, holes=_db_holes, size=0.0012, shear=(5 * 0.006 * 0.025, 2 * 0.140 * 0.006 / 1.5), note='25 x 140 hollow composite deck board, four cores'),

    # ---- sheets (all 1200 wide)
    'ply9':        dict(rect_part(0.009, 1.200, 0, '9 mm birch plywood, 1200 wide'), size=0.003),
    'ply12':       dict(rect_part(0.012, 1.200, 0, '12 mm birch plywood, 1200 wide'), size=0.003),
    'ply25':       dict(rect_part(0.025, 1.200, 0, '25 mm birch plywood, 1200 wide'), size=0.005),
    'spruce_ply':  dict(rect_part(0.018, 1.200, 0, '18 mm spruce plywood, 1200 wide'), size=0.003),
    'osb11':       dict(rect_part(0.011, 1.200, 0, '11 mm OSB/3, 1200 wide'), size=0.003),
    'osb22':       dict(rect_part(0.022, 1.200, 0, '22 mm OSB/3, 1200 wide'), size=0.004),
    'mdf18':       dict(rect_part(0.018, 1.200, 0, '18 mm MDF, 1200 wide'), size=0.003),
    'mdf_mr12':    dict(rect_part(0.012, 1.200, 0, '12 mm moisture-resistant MDF, 1200 wide'), size=0.003),
    'chipboard':   dict(rect_part(0.022, 1.200, 0, '22 mm P5 flooring chipboard, 1200 wide'), size=0.004),
    'melamine':    dict(rect_part(0.018, 1.200, 0, '18 mm melamine-faced chipboard, 1200 wide'), size=0.003),
    'hardboard':   dict(rect_part(0.0032, 1.200, 0, '3.2 mm hardboard, 1200 wide'), size=0.0016),
    'pb9':         dict(rect_part(0.0095, 1.200, 0, '9.5 mm plasterboard, 1200 wide'), size=0.003),
    'pb_fire':     dict(rect_part(0.015, 1.200, 0, '15 mm fire-rated plasterboard, 1200 wide'), size=0.003),
    'pb_mr':       dict(rect_part(0.0125, 1.200, 0, '12.5 mm moisture-resistant plasterboard, 1200 wide'), size=0.003),
    'fibre_cement': dict(rect_part(0.009, 1.200, 0, '9 mm fibre-cement board, 1200 wide'), size=0.003),
    'polycarbonate': dict(rect_part(0.006, 1.200, 0, '6 mm solid polycarbonate, 1200 wide'), size=0.003),
    'acrylic':     dict(rect_part(0.010, 1.200, 0, '10 mm cast acrylic, 1200 wide'), size=0.003),
    'steel_sheet': dict(rect_part(0.003, 1.200, 0, '3 mm steel sheet, 1200 wide'), size=0.0015),
    'alu_sheet':   dict(rect_part(0.003, 1.200, 0, '3 mm aluminium sheet, 1200 wide'), size=0.0015),
    'xps':         dict(rect_part(0.050, 1.200, 0, '50 mm extruded polystyrene board, 1200 wide'), size=0.008),

    # ---- building
    'wall':        dict(rect_part(0.140, 1.200, 0, '140 mm wall panel, 1200 wide'), size=0.012),
    'roof_panel':  dict(rect_part(0.160, 1.200, 0, '160 mm flat roof panel, 1200 wide'), size=0.012),
    'fascia':      dict(outer=strip([[0.110, -0.050], [0.110, 0], [-0.110, 0], [-0.110, -0.020]], 0.003), holes=[], size=0.0012, shear=(0.22 * 0.003, 0.07 * 0.003 / 1.5), note='roof-edge fascia, 220 deep, 3 mm aluminium, 50 mm top return'),
    'downpipe':    ring_part(0.068, 0.002, 'rainwater downpipe 68 x 2', 24),

    'roof_tiles':  dict(rect_part(0.160, 1.200, 0, '160 mm tiled roof panel (rafters, battens, tiles), 1200 wide'), size=0.012),
    'partition':   dict(rect_part(0.100, 1.200, 0, '100 mm partition panel, 1200 wide'), size=0.010),
    'gable':       dict(outer=[[0, -2.4], [0, 2.4], [1.2, 0]], holes=[], size=0.05, shear=(2.88 / 1.5, 2.88 / 1.5), pieces=[('poly', [[0, -2.4], [0, 2.4], [1.2, 0]])], note='gable-end wall panel: a triangle 4.8 m wide and 1.2 m high, 140 mm thick'),
    'ridge':       dict(outer=strip([[0.11 * math.cos(math.radians(a)), 0.11 * math.sin(math.radians(a))] for a in range(-70, 71, 14)], 0.015), holes=[], size=0.005, shear=(0.002, 0.002), note='half-round ridge tile, 220 across'),
    'pantiles':    dict(outer=strip(pantile_line(), 0.014), holes=[], size=0.004, shear=(0.012, 0.012), note='clay pantiles: six rolls and pans, 1200 wide, 14 mm clay'),
    'gutter':      dict(outer=strip([[-0.056 * math.cos(math.radians(a)), 0.056 * math.sin(math.radians(a))] for a in range(-90, 91, 15)], 0.002), holes=[], size=0.0008, shear=(0.00015, 0.00015), note='half-round gutter, 112 across'),

    # ---- rail, piling and kerbs
    'rail':      dict(outer=rail(), holes=[], size=0.003, shear=(0.159 * 0.016, 0.140 * 0.016 / 1.5),
                      pieces=[('box', 0, 0.018, -0.070, 0.070), ('box', 0.018, 0.118, -0.008, 0.008), ('box', 0.118, 0.159, -0.0345, 0.0345)], note='flat-bottom rail, 54 kg/m class (54E1 size): 159 high, 140 foot, 69 head'),
    'sheet_pile': dict(outer=strip(_sp, 0.0095), holes=[], size=0.003, shear=(2 * 0.150 * 0.0095, 0.260 * 0.0095 / 1.5),
                       pieces=[('box', -0.00475, 0.00475, -0.132, 0.132), ('poly', [[-0.004, -0.134], [0.004, -0.126], [0.154, -0.258], [0.146, -0.266]]),
                               ('poly', [[-0.004, 0.134], [0.004, 0.126], [0.154, 0.258], [0.146, 0.266]]), ('box', 0.14525, 0.15475, -0.295, -0.262), ('box', 0.14525, 0.15475, 0.262, 0.295)],
                       note='U-type steel sheet pile, 600 wide, 9.5 mm'),
    'barge':     dict(rect_part(0.220, 0.028, 0.003, '28 x 220 planed board for eaves and verges'), size=0.004),
    'plinth':    dict(outer=_plinth, holes=[], size=0.004, shear=(0.012 / 1.5, 0.012 / 1.5), pieces=[('poly', _plinth)], note='brick skirting, three courses under a sloping stone capping'),
    'kerb':      dict(outer=_kerb, holes=[], size=0.006, shear=(0.030 / 1.5, 0.030 / 1.5), pieces=[('poly', _kerb)], note='half-battered kerb 125 x 255'),
}

# Published values for the rolled sections that follow a standard: area cm2, strong-axis I cm4, weak-axis I cm4.
CATALOGUE = {
    'ipe200': (28.48, 1943, 142.4), 'heb200': (78.08, 5696, 2003), 'channel': (21.7, 911, 107), 'shs': (18.7, 279, 279),
    'chs': (17.2, 257, 257), 'scaffold': (5.57, 13.8, 13.8), 'angle': (19.2, 177, 177), 'rail': (69.77, 2338, 419),
}

def build(name, p):
    outer = orient(p['outer'], True); holes = [orient(h, False) for h in p['holes']]
    q = properties(outer, holes, p['size'])
    cy, cz = q['cy'], q['cz']
    sh = lambda pts: [[y - cy, z - cz] for y, z in pts]
    outer, holes = sh(outer), [sh(h) for h in holes]
    ys, zs = [y for y, _ in outer], [z for _, z in outer]
    y0, y1, z0, z1 = min(ys), max(ys), min(zs), max(zs)
    hy, hz = max(-y0, y1), max(-z0, z1)
    Izz, Iyy, Iyz = q['Izz'], q['Iyy'], q['Iyz']
    if abs(Iyz) < 1e-6 * math.sqrt(Izz * Iyy): Iyz = 0.0
    mean, dev = (Izz + Iyy) / 2, math.hypot((Izz - Iyy) / 2, Iyz)
    Imin, Imax = mean - dev, mean + dev
    # direction in which the section is easiest to bend: the eigenvector of [[Izz, Iyz], [Iyz, Iyy]] for Imin
    bd = _unit([Iyz, Imin - Izz]) if abs(Iyz) > 0 else ([1.0, 0.0] if Izz <= Iyy else [0.0, 1.0])
    pieces = []
    for pc in p.get('pieces', []):
        if pc[0] == 'box': pieces.append(['box', (pc[1] + pc[2]) / 2 - cy, (pc[3] + pc[4]) / 2 - cz, (pc[2] - pc[1]) / 2, (pc[4] - pc[3]) / 2])
        elif pc[0] == 'round': pieces.append(['round', pc[1]])
        else: pieces.append(['poly', sh(pc[1])])
    r6 = lambda v: float(f'{v:.6g}')
    rp = lambda pts: [[round(y, 6), round(z, 6)] for y, z in pts]
    out = dict(A=r6(q['A']), Izz=r6(Izz), Iyy=r6(Iyy), Iyz=r6(Iyz), Imin=r6(Imin), Sz=r6(Izz / hy), Sy=r6(Iyy / hz), Zz=r6(q['Zz']), Zy=r6(q['Zy']),
               Avy=r6(p['shear'][0]), Avz=r6(p['shear'][1]), hy=r6(hy), hz=r6(hz),
               box=[r6((y0 + y1) / 2), r6((z0 + z1) / 2), r6((y1 - y0) / 2), r6((z1 - z0) / 2)], bd=[r6(bd[0]), r6(bd[1])],
               hull=rp(convex_hull(outer)), outer=rp(outer), holes=[rp(h) for h in holes],
               pieces=[[pc[0]] + ([rp(pc[1])] if pc[0] == 'poly' else [r6(v) for v in pc[1:]]) for pc in pieces], note=p['note'])
    print(f"{name:15s} tris={q['n']:6d} A={q['A']*1e4:9.3f} cm2  Izz={Izz*1e8:11.3f}  Iyy={Iyy*1e8:11.3f}  Iyz={Iyz*1e8:9.3f}  Imin={Imin*1e8:10.3f} cm4  "
          f"shape {q['Zz']/(Izz/hy):.2f}/{q['Zy']/(Iyy/hz):.2f}  pts={len(outer) + sum(len(h) for h in holes)}")
    return out, (q['A'] * 1e4, Imax * 1e8, Imin * 1e8)

def main():
    gmsh.initialize(); gmsh.option.setNumber('General.Terminal', 0)
    out, bad = {}, 0
    for name, p in PARTS.items():
        out[name], got = build(name, p)
        if '--check' in sys.argv and name in CATALOGUE:
            want = CATALOGUE[name]
            # an equal angle's catalogue I is about its leg axes; the others list principal values
            if name == 'angle': got = (got[0], out[name]['Izz'] * 1e8, out[name]['Iyy'] * 1e8)
            err = [abs(g - w) / w * 100 for g, w in zip(got, want)]
            ok = max(err) < 3.0; bad += not ok
            print(f"    {'ok  ' if ok else 'FAIL'} catalogue {want}: off by {err[0]:.1f}% / {err[1]:.1f}% / {err[2]:.1f}%")
    gmsh.finalize()
    here = os.path.dirname(os.path.abspath(__file__))
    os.makedirs(os.path.join(here, 'out'), exist_ok=True)
    with open(os.path.join(here, 'out', 'sections.json'), 'w') as f:
        json.dump(out, f, separators=(',', ':'))
    ts = os.path.join(here, '..', '..', 'src', 'components', 'lab', 'engine', 'parts.ts')
    src = open(ts).read()
    a, b = src.index('// SECTIONS:BEGIN'), src.index('// SECTIONS:END')
    head = src[a:src.index('\n', a) + 1]
    j = lambda v: json.dumps(v, separators=(',', ':'))
    rows = []
    for name, p in out.items():
        nums = ', '.join(f'{k}: {p[k]:g}' for k in ('A', 'Izz', 'Iyy', 'Iyz', 'Imin', 'Sz', 'Sy', 'Zz', 'Zy', 'Avy', 'Avz', 'hy', 'hz'))
        rows.append(f"  // {p['note']}\n  {name}: {{ {nums}, box: {j(p['box'])}, bd: {j(p['bd'])},\n    hull: {j(p['hull'])},\n    pieces: {j(p['pieces'])},\n"
                    f"    outer: {j(p['outer'])},\n    holes: {j(p['holes'])} }},\n")
    open(ts, 'w').write(src[:a] + head + 'export const SECTIONS: Record<string, Section> = {\n' + ''.join(rows) + '};\n' + src[b:])
    print('updated', os.path.normpath(ts), f'({len(out)} sections)')
    if bad: sys.exit(f'{bad} section(s) are off their catalogue values')

if __name__ == '__main__':
    main()
