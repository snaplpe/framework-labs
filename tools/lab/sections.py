"""Cross-section profiles for the 3D Lab parts, and their section properties.

Each profile is the exact outline the lab renders (root fillets on the H-beam,
rounded corners on the box tube, eased arrises on the plank). Gmsh meshes that
outline and the properties are integrated over the mesh, so the shape you see
is the shape the stress solver uses.

Run:  python tools/lab/sections.py   (needs the `gmsh` Python package)
Out:  tools/lab/out/sections.json, and the SECTIONS block of src/components/lab/engine/sim.ts is rewritten in place

Axes: x runs along the member, y is the section's depth (thickness), z its width.
Points are [y, z] in metres. Outer loop is counter-clockwise, holes clockwise.
"""
import json, math, os
import gmsh

def arc(cy, cz, r, a0, a1, n):
    return [[cy + r * math.cos(a0 + (a1 - a0) * i / n), cz + r * math.sin(a0 + (a1 - a0) * i / n)] for i in range(n + 1)]

def rounded_rect(h, b, r, n):
    if r <= 0:
        return [[-h / 2, -b / 2], [h / 2, -b / 2], [h / 2, b / 2], [-h / 2, b / 2]]
    y, z, q = h / 2 - r, b / 2 - r, math.pi / 2
    pts = []
    pts += arc(y, -z, r, -q, 0, n)          # (+y, -z) corner
    pts += arc(y, z, r, 0, q, n)            # (+y, +z)
    pts += arc(-y, z, r, q, 2 * q, n)       # (-y, +z)
    pts += arc(-y, -z, r, 2 * q, 3 * q, n)  # (-y, -z)
    return pts

def h_section(h, b, tf, tw, r, n):
    y0, y1, z0, z1, q = h / 2, h / 2 - tf, b / 2, tw / 2, math.pi / 2
    pts = [[-y0, -z0], [-y1, -z0]]
    pts += arc(-y1 + r, -z1 - r, r, 2 * q, q, n)             # bottom flange into the web, -z side
    pts += arc(y1 - r, -z1 - r, r, q, 0, n)
    pts += [[y1, -z0], [y0, -z0], [y0, z0], [y1, z0]]
    pts += arc(y1 - r, z1 + r, r, 0, -q, n)
    pts += arc(-y1 + r, z1 + r, r, -q, -2 * q, n)
    pts += [[-y1, z0], [-y0, z0]]
    return pts

def signed_area(p):
    return 0.5 * sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))

def dedupe(p):
    out = []
    for q in p:
        if not out or math.hypot(q[0] - out[-1][0], q[1] - out[-1][1]) > 1e-9:
            out.append(q)
    if math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) < 1e-9:
        out.pop()
    return out

def orient(p, ccw):
    p = dedupe(p)
    return p if (signed_area(p) > 0) == ccw else p[::-1]

def properties(outer, holes, size):
    """Mesh the profile with Gmsh and integrate area, second moments and plastic moduli."""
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
    Izz = Iyy = Zz = Zy = 0.0
    for p, a2 in tris:
        y = [q[0] - cy for q in p]; z = [q[1] - cz for q in p]
        # exact second moment of a triangle about an axis through the origin
        Izz += a2 / 6 * (y[0] ** 2 + y[1] ** 2 + y[2] ** 2 + y[0] * y[1] + y[1] * y[2] + y[2] * y[0])
        Iyy += a2 / 6 * (z[0] ** 2 + z[1] ** 2 + z[2] ** 2 + z[0] * z[1] + z[1] * z[2] + z[2] * z[0])
        # plastic modulus: integral of |distance|; split triangles that cross the axis
        Zz += tri_abs_moment(y, z, a2); Zy += tri_abs_moment(z, y, a2)
    n_tri = len(tris)
    gmsh.model.remove()
    return A, Izz, Iyy, Zz, Zy, n_tri

def tri_abs_moment(u, v, area):
    """Integral of |u| over a triangle whose vertices sit at distances u from the axis."""
    s = [1 if c >= 0 else -1 for c in u]
    if s[0] == s[1] == s[2]:
        return area * abs(sum(u)) / 3
    k = 0 if s[0] != s[1] and s[0] != s[2] else 1 if s[1] != s[0] and s[1] != s[2] else 2   # the vertex alone on its side
    return _split(u, k, (k + 1) % 3, (k + 2) % 3, area)

def _split(u, k, a, b, area):
    ta, tb = u[k] / (u[k] - u[a]), u[k] / (u[k] - u[b])
    tip_area = area * ta * tb
    tip = tip_area * abs(u[k]) / 3                      # centroid of the tip is at u[k]/3 from the axis
    whole = area * sum(u) / 3                           # signed first moment of the whole triangle
    rest = whole - (tip_area * u[k] / 3)                # signed first moment of the quad on the other side
    return tip + abs(rest)

PARTS = {
    # name: (outer, holes, dims, mesh size, shear areas (load along y, load along z))
    'beam':  dict(outer=h_section(0.080, 0.100, 0.005, 0.004, 0.005, 4), holes=[], hy=0.040, hz=0.050, size=0.0008,
                  shear=(0.070 * 0.004, 2 * 0.100 * 0.005 / 1.5), note='H-section 80 x 100, 5 mm flanges, 4 mm web, 5 mm root fillets'),
    'tube':  dict(outer=rounded_rect(0.050, 0.100, 0.004, 4), holes=[rounded_rect(0.044, 0.094, 0.001, 2)], hy=0.025, hz=0.050, size=0.0006,
                  shear=(2 * 0.003 * 0.047, 2 * 0.003 * 0.097), note='box 50 x 100, 3 mm wall, 4 mm outer corner radius'),
    'plank': dict(outer=rounded_rect(0.050, 0.300, 0.003, 3), holes=[], hy=0.025, hz=0.150, size=0.002,
                  shear=(0.050 * 0.300 / 1.5, 0.050 * 0.300 / 1.5), note='50 x 300 sawn and planed, 3 mm eased arrises'),
    'ply':   dict(outer=rounded_rect(0.018, 1.200, 0, 0), holes=[], hy=0.009, hz=0.600, size=0.003,
                  shear=(0.018 * 1.2 / 1.5, 0.018 * 1.2 / 1.5), note='18 mm sheet, 1200 wide'),
    'sheet': dict(outer=rounded_rect(0.0125, 1.200, 0, 0), holes=[], hy=0.00625, hz=0.600, size=0.003,
                  shear=(0.0125 * 1.2 / 1.5, 0.0125 * 1.2 / 1.5), note='12.5 mm board, 1200 wide'),
}

def main():
    gmsh.initialize(); gmsh.option.setNumber('General.Terminal', 0)
    out = {}
    for name, p in PARTS.items():
        outer = orient(p['outer'], True); holes = [orient(h, False) for h in p['holes']]
        A, Izz, Iyy, Zz, Zy, n = properties(outer, holes, p['size'])
        r = lambda v: float(f'{v:.6g}')
        out[name] = dict(A=r(A), Izz=r(Izz), Iyy=r(Iyy), Sz=r(Izz / p['hy']), Sy=r(Iyy / p['hz']), Zz=r(Zz), Zy=r(Zy),
                         Avy=r(p['shear'][0]), Avz=r(p['shear'][1]), hy=p['hy'], hz=p['hz'],
                         outer=[[round(y, 6), round(z, 6)] for y, z in outer], holes=[[[round(y, 6), round(z, 6)] for y, z in h] for h in holes],
                         note=p['note'])
        print(f"{name:6s} tris={n:6d} A={A*1e6:9.2f} mm2  Izz={Izz*1e8:10.3f} cm4  Iyy={Iyy*1e8:10.3f} cm4  shape factors {Zz/(Izz/p['hy']):.3f} / {Zy/(Iyy/p['hz']):.3f}")
    gmsh.finalize()
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', 'sections.json')
    with open(path, 'w') as f:
        json.dump(out, f, separators=(',', ':'))
    print('wrote', path)
    sim = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'components', 'lab', 'engine', 'sim.ts')
    src = open(sim).read()
    a, b = src.index('// SECTIONS:BEGIN'), src.index('// SECTIONS:END')
    head = src[a:src.index('\n', a) + 1]
    rows = []
    for name, p in out.items():
        nums = ', '.join(f'{k}: {p[k]:g}' for k in ('A', 'Izz', 'Iyy', 'Sz', 'Sy', 'Zz', 'Zy', 'Avy', 'Avz', 'hy', 'hz'))
        rows.append(f"  // {p['note']}\n  {name}: {{ {nums},\n    outer: {json.dumps(p['outer'], separators=(',', ':'))},\n    holes: {json.dumps(p['holes'], separators=(',', ':'))} }},\n")
    open(sim, 'w').write(src[:a] + head + 'export const SECTIONS: Record<string, Section> = {\n' + ''.join(rows) + '};\n' + src[b:])
    print('updated', os.path.normpath(sim))

if __name__ == '__main__':
    main()
