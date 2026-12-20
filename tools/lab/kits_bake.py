"""Model the lab's fittings and furniture in Blender and bake them for the site.

Each model is built from bevelled, rounded and turned solids at real size, its ambient occlusion is baked into vertex colours
with Cycles, and the lot is written out as one compact binary the lab loads in the background.

Run:  blender -b --python-expr "import runpy; runpy.run_path('tools/lab/kits_bake.py', run_name='__main__')"
Out:  public/models/lab/kits.bin, kits.json     (geometry: positions, normals, occlusion, finish per triangle)
      src/components/lab/engine/parts.ts          (the catalogue rows between KITS:BEGIN and KITS:END: sizes, masses, collision boxes)

Models are written in the lab's axes: x across, y up from the floor, z towards the front; metres.
"""
import bpy, bmesh, math, os, json, struct, random
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.path.join(os.getcwd(), 'tools', 'lab')
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
T = lambda v: Vector((v[0], -v[2], v[1]))                  # lab axes -> Blender axes
PIECES, HITS = [], []
(WHITE, GLASS, CHAR, CHROME, RUBBER, OAK, WALNUT, GREY, NAVY, CERAMIC, CONC, TERRA, LEAF, BRASS, SCREEN, BRICK, LAMP, SOIL, STEEL, LINEN, WATER, SAGE, BIRCH, DGREEN, RED,
 MATT, DARKM, PLASTIC, STONE, MUSTARD, LEAF2) = range(31)


def _obj(bm, fin, smooth=True):
    me = bpy.data.meshes.new('p'); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = smooth
    me.use_auto_smooth = True; me.auto_smooth_angle = math.radians(38)
    o = bpy.data.objects.new('p', me); bpy.context.scene.collection.objects.link(o)
    name = f'F{fin}'; m = bpy.data.materials.get(name) or bpy.data.materials.new(name); me.materials.append(m)
    PIECES.append(o); return o


def box(c, s, fin, r=0.006, seg=2, rot=None):
    """A block with eased edges. c: centre, s: size (x, y, z)."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(s[0], s[2], s[1]), verts=bm.verts)
    r = min(r, min(s) / 2.3)
    if r > 0.0008: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=seg, profile=0.5, affect='EDGES')
    if rot: bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(rot[1], 3, T(rot[0]) if isinstance(rot[0], tuple) else rot[0]), verts=bm.verts)
    bmesh.ops.translate(bm, vec=T(c), verts=bm.verts); return _obj(bm, fin)


def soft(c, s, fin, r=None, rot=None):
    """A cushion: a block rounded most of the way to a pillow."""
    return box(c, s, fin, r if r is not None else min(s) * 0.36, 5, rot)


def cyl(c, d, h, fin, axis='y', seg=24, d2=None, r=0.0):
    """A cylinder (or a cone frustum with d2), standing (axis y), lying across (x) or front to back (z). d may be (dx, dz)."""
    dx, dz = d if isinstance(d, tuple) else (d, d)
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=0.5, radius2=0.5 * (d2 / dx if d2 is not None else 1), depth=h)
    bmesh.ops.scale(bm, vec=(dx, dz, 1), verts=bm.verts)
    if r > 0.0005:
        rim = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6 and len(e.link_faces) == 2 and abs(e.link_faces[0].normal.z - e.link_faces[1].normal.z) > 0.3]
        bmesh.ops.bevel(bm, geom=rim, offset=min(r, h / 2.3, dx / 2.3), segments=2, profile=0.5, affect='EDGES')
    if axis == 'x': bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'), verts=bm.verts)
    if axis == 'z': bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=bm.verts)
    bmesh.ops.translate(bm, vec=T(c), verts=bm.verts); return _obj(bm, fin)


def ball(c, s, fin, sub=3):
    s = s if isinstance(s, tuple) else (s, s, s)
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=0.5)
    bmesh.ops.scale(bm, vec=(s[0], s[2], s[1]), verts=bm.verts); bmesh.ops.translate(bm, vec=T(c), verts=bm.verts); return _obj(bm, fin)


def lathe(profile, c, fin, seg=36, axis='y'):
    """Turn a profile [(radius, height), ...] about the upright axis."""
    bm = bmesh.new(); vs = [bm.verts.new((max(r, 0.0), 0, y)) for r, y in profile]
    for a, b in zip(vs, vs[1:]): bm.edges.new((a, b))
    bmesh.ops.spin(bm, geom=bm.verts[:] + bm.edges[:], cent=(0, 0, 0), axis=(0, 0, 1), angle=2 * math.pi, steps=seg, use_duplicate=False)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if axis == 'x': bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'), verts=bm.verts)
    if axis == 'z': bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=bm.verts); bmesh.ops.reverse_faces(bm, faces=bm.faces) if False else None
    bmesh.ops.translate(bm, vec=T(c), verts=bm.verts); return _obj(bm, fin)


def torus(c, R, r, fin, axis='y', seg=32, tseg=10):
    return lathe([(R + r * math.cos(2 * math.pi * k / tseg), r * math.sin(2 * math.pi * k / tseg)) for k in range(tseg + 1)], c, fin, seg, axis)


def tube(pts, d, fin, seg=10):
    """A bent bar through the given points."""
    for a, b in zip(pts, pts[1:]):
        va, vb = T(a), T(b); mid, dv = (va + vb) / 2, vb - va
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=d / 2, radius2=d / 2, depth=dv.length)
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Vector((0, 0, 1)).rotation_difference(dv.normalized()).to_matrix(), verts=bm.verts)
        bmesh.ops.translate(bm, vec=mid, verts=bm.verts); _obj(bm, fin)
    for p in pts[1:-1]: ball(p, d, fin, 2)


def bush(c, s, n, seed, fins=(LEAF, DGREEN, LEAF2)):
    rnd = random.Random(seed)
    for i in range(n):
        a, b = rnd.uniform(0, 6.283), rnd.uniform(-1, 1); k = math.sqrt(1 - b * b) * rnd.uniform(0.3, 1)
        p = (c[0] + s[0] / 2 * k * math.cos(a) * 0.8, c[1] + s[1] / 2 * b * 0.8, c[2] + s[2] / 2 * k * math.sin(a) * 0.8)
        ball(p, min(s) * rnd.uniform(0.32, 0.5), fins[i % len(fins)], 2)


def legs(w, d, h, t, fin, inset=0.04, y0=0.0, taper=0.7):
    for sx in (-1, 1):
        for sz in (-1, 1): cyl((sx * (w / 2 - inset), y0 + h / 2, sz * (d / 2 - inset)), t * taper, h, fin, seg=14, d2=t)


def hit(c, s): HITS.append([round(v, 4) for v in (*c, *s)])


# ------------------------------------------------------------------ the models ------------------------------------------------------------------
def chimney():
    box((0, 0.6, 0), (0.56, 1.2, 0.56), BRICK, 0.004)
    for i in range(16): box((0, 0.0375 + i * 0.075, 0), (0.565, 0.006, 0.565), STONE, 0.001)                    # mortar beds
    box((0, 0.03, 0), (0.62, 0.06, 0.62), DARKM, 0.004); box((0, 1.2, 0), (0.6, 0.05, 0.6), BRICK, 0.004); box((0, 1.245, 0), (0.64, 0.05, 0.64), STONE, 0.008)
    for x in (-0.14, 0.14): lathe([(0.075, 0), (0.085, 0.02), (0.07, 0.05), (0.062, 0.2), (0.075, 0.22), (0.075, 0.235), (0.055, 0.235), (0.055, 0.05)], (x, 1.27, 0), TERRA, 24)


def skylight():
    box((0, 0.045, 0), (0.78, 0.09, 1.18), CHAR, 0.012, 3); box((0, 0.095, 0), (0.7, 0.02, 1.1), CHAR, 0.006); box((0, 0.108, 0), (0.62, 0.012, 1.02), GLASS, 0.002)
    box((0, 0.098, 0.5), (0.3, 0.02, 0.04), STEEL, 0.006); box((0, 0.01, 0), (0.86, 0.02, 1.26), DARKM, 0.003)


def roof_vent():
    box((0, 0.008, 0), (0.3, 0.016, 0.3), DARKM, 0.003); cyl((0, 0.09, 0), 0.13, 0.16, DARKM, r=0.004)
    for i in range(3): lathe([(0.065, 0), (0.15 - i * 0.012, 0.012), (0.15 - i * 0.012, 0.02), (0.065, 0.03)], (0, 0.15 + i * 0.03, 0), DARKM, 28)
    lathe([(0, 0.035), (0.08, 0.02), (0.12, 0)], (0, 0.215, 0), DARKM, 28)


def dish():
    box((0, 0.22, -0.23), (0.16, 0.2, 0.012), STEEL, 0.003); tube([(0, 0.22, -0.22), (0, 0.24, -0.08), (0, 0.4, -0.02)], 0.035, STEEL)
    lathe([(0, 0), (0.12, 0.012), (0.24, 0.05), (0.33, 0.105), (0.335, 0.112), (0.24, 0.058), (0.12, 0.02), (0, 0.008)], (0, 0.42, -0.03), WHITE, 40, 'z')
    tube([(0, 0.13, 0.02), (0, 0.2, 0.26)], 0.018, STEEL); cyl((0, 0.23, 0.27), 0.05, 0.09, PLASTIC, 'z', r=0.008); box((0, 0.42, -0.03), (0.05, 0.05, 0.03), STEEL, 0.004)


def _outdoor_unit(w, h, d):
    box((0, h / 2 + 0.03, 0), (w, h, d), WHITE, 0.018, 3); fx, r = -w * 0.17, min(h * 0.4, w * 0.3)
    cyl((fx, h / 2 + 0.03, d / 2 - 0.004), 2 * r + 0.04, 0.012, DARKM, 'z', 40); cyl((fx, h / 2 + 0.03, d / 2 - 0.006), 2 * r, 0.02, RUBBER, 'z', 40)
    for i in range(1, 5): torus((fx, h / 2 + 0.03, d / 2 + 0.006), r * i / 4.3, 0.004, PLASTIC, 'z', 40, 6)
    for k in range(8): a = k * math.pi / 8; box((fx, h / 2 + 0.03, d / 2 + 0.006), (2 * r, 0.006, 0.006), PLASTIC, 0.001, 1, ((0, 0, 1), a))
    cyl((fx, h / 2 + 0.03, d / 2 + 0.01), 0.09, 0.016, PLASTIC, 'z', 20, r=0.004)
    for i in range(int(h / 0.035) - 3): box((w * 0.34, 0.1 + i * 0.035, d / 2), (w * 0.2, 0.012, 0.012), PLASTIC, 0.003)
    for x in (-w * 0.32, w * 0.32): box((x, 0.015, 0), (0.07, 0.03, d + 0.06), RUBBER, 0.006)
    box((w / 2 + 0.012, h * 0.3, -d * 0.2), (0.03, 0.12, 0.1), PLASTIC, 0.006); tube([(w / 2 + 0.02, h * 0.3, -d * 0.2), (w / 2 + 0.05, h * 0.2, -d * 0.2), (w / 2 + 0.05, 0.04, -d * 0.35)], 0.02, DARKM)


def heat_pump(): _outdoor_unit(1.0, 0.86, 0.38)
def ac_unit(): _outdoor_unit(0.8, 0.52, 0.29)


def water_butt():
    lathe([(0, 0), (0.24, 0), (0.27, 0.02), (0.285, 0.3), (0.29, 0.31), (0.29, 0.33), (0.285, 0.34), (0.295, 0.6), (0.3, 0.61), (0.3, 0.63), (0.295, 0.64), (0.29, 0.86), (0.3, 0.87), (0.3, 0.89), (0.27, 0.9)], (0, 0, 0), DGREEN, 36)
    lathe([(0.31, 0), (0.31, 0.03), (0.2, 0.05), (0.05, 0.055), (0, 0.055)], (0, 0.89, 0), RUBBER, 36); cyl((0, 0.95, 0), 0.07, 0.02, RUBBER, r=0.004)
    cyl((0, 0.12, 0.29), 0.03, 0.06, BRASS, 'z', 12); box((0, 0.145, 0.33), (0.012, 0.03, 0.05), BRASS, 0.003); tube([(0, 0.12, 0.31), (0, 0.12, 0.34), (0, 0.08, 0.345)], 0.018, BRASS)


def wall_light():
    box((0, 0.125, -0.062), (0.11, 0.2, 0.016), DARKM, 0.004); box((0, 0.125, -0.02), (0.05, 0.05, 0.07), DARKM, 0.006)
    box((0, 0.125, 0.025), (0.085, 0.24, 0.085), DARKM, 0.008); box((0, 0.24, 0.025), (0.095, 0.012, 0.095), DARKM, 0.003); box((0, 0.01, 0.025), (0.095, 0.012, 0.095), DARKM, 0.003)
    box((0, 0.125, 0.07), (0.06, 0.19, 0.006), LAMP, 0.002); box((0.0435, 0.125, 0.025), (0.004, 0.19, 0.06), LAMP, 0.001); box((-0.0435, 0.125, 0.025), (0.004, 0.19, 0.06), LAMP, 0.001)


def mailbox():
    box((0, 0.01, 0), (0.2, 0.02, 0.2), DARKM, 0.004); box((0, 0.4, 0), (0.06, 0.78, 0.06), DARKM, 0.006)
    box((0, 0.93, 0), (0.3, 0.32, 0.18), CHAR, 0.014, 3); box((0, 1.095, 0.01), (0.32, 0.02, 0.22), CHAR, 0.006)
    box((0, 1.02, 0.091), (0.22, 0.03, 0.006), STEEL, 0.002); box((0, 0.88, 0.092), (0.2, 0.16, 0.004), DARKM, 0.002); cyl((0.07, 0.88, 0.096), 0.016, 0.006, BRASS, 'z', 12)
    for i, ch in enumerate((0.03, -0.03)): box((ch, 0.955, 0.093), (0.02, 0.03, 0.003), BRASS, 0.001)
    hit((0, 0.4, 0), (0.2, 0.8, 0.2)); hit((0, 0.95, 0), (0.32, 0.32, 0.22))


def canopy():
    box((0, 0.1, 0), (1.6, 0.014, 0.9), GLASS, 0.003); box((0, 0.06, -0.44), (1.6, 0.1, 0.02), STEEL, 0.004)
    for x in (-0.6, 0.6):
        tube([(x, 0.02, -0.43), (x, 0.085, 0.4)], 0.022, STEEL); box((x, 0.06, -0.425), (0.06, 0.1, 0.03), STEEL, 0.004)
        for z in (-0.25, 0.1, 0.38): cyl((x, 0.094, z), 0.04, 0.012, STEEL, r=0.002); cyl((x, 0.112, z), 0.03, 0.008, STEEL, r=0.002)


def steps():
    for i in range(3): box((0, 0.075 + i * 0.15, -i * 0.15), (1.2, 0.15, 0.9 - i * 0.3), CONC, 0.012, 2)
    for i in range(3): box((0, 0.153 + i * 0.15, 0.45 - i * 0.3 - 0.02), (1.2, 0.006, 0.04), STONE, 0.002)                       # nosings
    hit((0, 0.075, 0), (1.2, 0.15, 0.9)); hit((0, 0.225, -0.15), (1.2, 0.15, 0.6)); hit((0, 0.375, -0.3), (1.2, 0.15, 0.3))


def glass_rail():
    box((0, 0.05, 0), (1.5, 0.1, 0.06), STEEL, 0.006); box((0, 0.56, 0), (1.44, 0.92, 0.017), GLASS, 0.003); cyl((0, 1.03, 0), 0.045, 1.5, STEEL, 'x', 20, r=0.006)
    for x in (-0.55, 0, 0.55): box((x, 0.1, 0), (0.08, 0.03, 0.07), STEEL, 0.004)
    for x in (-0.6, 0.6): cyl((x, 0.3, 0.012), 0.03, 0.014, STEEL, 'z', 14); cyl((x, 0.8, 0.012), 0.03, 0.014, STEEL, 'z', 14)


def fence():
    for x in (-0.86, 0.86): box((x, 0.76, 0), (0.07, 1.52, 0.07), WALNUT, 0.006); box((x, 1.53, 0), (0.09, 0.02, 0.09), WALNUT, 0.004)
    for i in range(12): box((0, 0.12 + i * 0.118, 0), (1.66, 0.095, 0.02), OAK, 0.004)
    for x in (-0.4, 0.4): box((x, 0.76, -0.02), (0.045, 1.4, 0.02), WALNUT, 0.004)


def gate():
    for x in (-0.47, 0.47): box((x, 0.6, 0), (0.06, 1.2, 0.045), WALNUT, 0.005)
    for y in (0.2, 1.0): box((0, y, -0.012), (0.9, 0.07, 0.03), WALNUT, 0.004)
    box((0, 0.6, -0.012), (1.1, 0.06, 0.03), WALNUT, 0.004, 2, ((0, 0, 1), math.atan2(0.8, 0.88)))
    for i in range(8): box((-0.385 + i * 0.11, 0.62 + 0.03 * math.sin(i * 0.45), 0.012), (0.09, 1.1 + 0.06 * math.sin(i * 0.45), 0.02), OAK, 0.006)
    box((0.42, 0.72, 0.03), (0.1, 0.02, 0.012), DARKM, 0.003); torus((0.36, 0.72, 0.045), 0.025, 0.005, DARKM, 'z', 16, 6)
    for y in (0.25, 0.95): box((-0.44, y, 0.03), (0.14, 0.035, 0.008), DARKM, 0.003)


def planter():
    box((0, 0.2, 0), (0.8, 0.4, 0.4), CHAR, 0.012, 3); box((0, 0.405, 0), (0.83, 0.02, 0.43), CHAR, 0.006); box((0, 0.39, 0), (0.74, 0.02, 0.34), SOIL, 0.004)
    for x in (-0.3, 0.3): box((x, 0.01, 0), (0.1, 0.02, 0.36), RUBBER, 0.004)
    bush((-0.2, 0.62, 0), (0.42, 0.46, 0.4), 16, 3); bush((0.2, 0.66, 0.02), (0.44, 0.52, 0.4), 18, 5)
    hit((0, 0.2, 0), (0.8, 0.4, 0.4)); hit((0, 0.64, 0), (0.7, 0.44, 0.36))


def potted_tree():
    lathe([(0, 0), (0.15, 0), (0.16, 0.012), (0.2, 0.27), (0.215, 0.275), (0.215, 0.3), (0.2, 0.31), (0.19, 0.3), (0.18, 0.27), (0, 0.27)], (0, 0, 0), TERRA, 32)
    cyl((0, 0.275, 0), 0.36, 0.01, SOIL); tube([(0, 0.27, 0), (0.01, 0.6, 0.005), (-0.008, 0.95, 0), (0, 1.1, 0)], 0.035, WALNUT, 10)
    bush((0, 1.3, 0), (0.5, 0.56, 0.5), 30, 11)
    hit((0, 0.15, 0), (0.42, 0.3, 0.42)); hit((0, 1.3, 0), (0.46, 0.5, 0.46)); hit((0, 0.7, 0), (0.06, 0.8, 0.06))


def hedge():
    box((0, 0.48, 0), (1.42, 0.9, 0.42), DGREEN, 0.1, 4); rnd = random.Random(7)
    for i in range(70):
        f = rnd.choice((0, 1, 2)); x, y, z = rnd.uniform(-0.7, 0.7), rnd.uniform(0.08, 0.95), rnd.uniform(-0.2, 0.2)
        if f == 0: y = 0.94
        elif f == 1: z = 0.215 * rnd.choice((-1, 1))
        else: x = 0.715 * rnd.choice((-1, 1))
        ball((x, y, z), rnd.uniform(0.1, 0.17), rnd.choice((LEAF, DGREEN, LEAF2)), 2)


def bench():
    for x in (-0.62, 0.62):
        box((x, 0.21, 0.02), (0.05, 0.42, 0.05), CHAR, 0.006); box((x, 0.42, -0.22), (0.05, 0.84, 0.05), CHAR, 0.006, 2, ((1, 0, 0), -0.12))
        box((x, 0.41, -0.06), (0.05, 0.04, 0.5), CHAR, 0.006); box((x, 0.62, -0.02), (0.06, 0.035, 0.44), OAK, 0.01); box((x, 0.52, 0.17), (0.04, 0.2, 0.04), CHAR, 0.005)
    for i in range(5): box((0, 0.445, -0.2 + i * 0.1), (1.5, 0.03, 0.085), OAK, 0.008)
    for i in range(4): box((0, 0.56 + i * 0.095, -0.27 - i * 0.0115), (1.5, 0.08, 0.026), OAK, 0.008, 2, ((1, 0, 0), -0.12))
    hit((0, 0.23, 0), (1.5, 0.46, 0.55)); hit((0, 0.66, -0.25), (1.5, 0.4, 0.08))


def patio_table():
    for i in range(8): box((0, 0.725, -0.35 + i * 0.1), (1.4, 0.028, 0.092), OAK, 0.006)
    box((0, 0.695, 0), (1.3, 0.035, 0.7), CHAR, 0.004)
    for sx in (-1, 1):
        for sz in (-1, 1): box((sx * 0.62, 0.345, sz * 0.32), (0.045, 0.69, 0.045), CHAR, 0.005)
    hit((0, 0.72, 0), (1.4, 0.04, 0.8)); [hit((sx * 0.62, 0.35, sz * 0.32), (0.05, 0.7, 0.05)) for sx in (-1, 1) for sz in (-1, 1)]


def patio_chair():
    for sx in (-1, 1):
        tube([(sx * 0.25, 0, 0.24), (sx * 0.25, 0.62, 0.22), (sx * 0.25, 0.64, -0.2), (sx * 0.25, 0, -0.24)], 0.025, CHAR); tube([(sx * 0.25, 0.4, -0.2), (sx * 0.25, 0.85, -0.27)], 0.025, CHAR)
        box((sx * 0.25, 0.655, 0.01), (0.045, 0.02, 0.4), OAK, 0.006)
    box((0, 0.4, 0.0), (0.5, 0.02, 0.44), CHAR, 0.004); soft((0, 0.45, 0.01), (0.48, 0.08, 0.44), GREY, 0.03); soft((0, 0.68, -0.235), (0.48, 0.34, 0.07), GREY, 0.028, ((1, 0, 0), -0.15))
    hit((0, 0.22, 0), (0.55, 0.46, 0.5)); hit((0, 0.66, -0.24), (0.52, 0.4, 0.08))


def parasol():
    lathe([(0, 0), (0.24, 0), (0.25, 0.015), (0.25, 0.05), (0.2, 0.07), (0.04, 0.08), (0.04, 0.16), (0, 0.16)], (0, 0, 0), CONC, 32)
    cyl((0, 1.15, 0), 0.04, 2.3, STEEL, seg=14); n = 8
    for k in range(n):
        a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n; bm = bmesh.new()
        apex = bm.verts.new(T((0, 2.26, 0))); p0 = bm.verts.new(T((1.1 * math.cos(a0), 1.93, 1.1 * math.sin(a0)))); p1 = bm.verts.new(T((1.1 * math.cos(a1), 1.93, 1.1 * math.sin(a1))))
        m = bm.verts.new(T((1.02 * math.cos((a0 + a1) / 2), 1.9, 1.02 * math.sin((a0 + a1) / 2)))); bm.faces.new((apex, p0, m)); bm.faces.new((apex, m, p1))
        bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.006); _obj(bm, LINEN, False)
        tube([(0, 2.24, 0), (1.09 * math.cos(a0), 1.925, 1.09 * math.sin(a0))], 0.012, STEEL, 6); tube([(0, 1.6, 0), (0.6 * math.cos(a0), 2.06, 0.6 * math.sin(a0))], 0.01, STEEL, 6)
    cyl((0, 2.29, 0), 0.05, 0.06, STEEL, d2=0.02); cyl((0, 1.6, 0), 0.07, 0.06, STEEL, r=0.01)
    hit((0, 0.08, 0), (0.5, 0.16, 0.5)); hit((0, 1.15, 0), (0.05, 2.3, 0.05)); hit((0, 2.08, 0), (1.9, 0.3, 1.9))


def bbq():
    lathe([(0, 0), (0.1, 0.01), (0.2, 0.06), (0.265, 0.15), (0.285, 0.24), (0.29, 0.25)], (0, 0.56, 0), RUBBER, 36); lathe([(0.29, 0), (0.285, 0.02), (0.25, 0.11), (0.17, 0.18), (0.06, 0.215), (0, 0.22)], (0, 0.815, 0), RUBBER, 36)
    torus((0, 0.812, 0), 0.29, 0.008, STEEL, 'y', 36, 6); box((0, 1.05, 0), (0.14, 0.03, 0.03), OAK, 0.01); cyl((-0.06, 1.04, 0), 0.012, 0.03, STEEL); cyl((0.06, 1.04, 0), 0.012, 0.03, STEEL); cyl((0.14, 0.99, 0.1), 0.05, 0.012, STEEL, r=0.003)
    for a in (0.5, 2.6, 4.7): tube([(0.2 * math.cos(a), 0.62, 0.2 * math.sin(a)), (0.27 * math.cos(a), 0.06 if a != 2.6 else 0.0, 0.27 * math.sin(a))], 0.022, STEEL)
    for a in (0.5, 4.7): cyl((0.27 * math.cos(a), 0.07, 0.27 * math.sin(a) + 0.0), 0.14, 0.035, RUBBER, 'z', 20, r=0.006)
    torus((0, 0.3, 0), 0.2, 0.006, STEEL, 'y', 3, 6); lathe([(0, 0), (0.12, 0.0), (0.13, 0.03), (0.13, 0.04)], (0, 0.5, 0), STEEL, 24)
    for s in (-1, 1): box((s * 0.31, 0.74, 0), (0.06, 0.02, 0.1), OAK, 0.006)
    hit((0, 0.3, 0), (0.5, 0.6, 0.5)); hit((0, 0.82, 0), (0.6, 0.48, 0.58))


def bin_():
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        top = v.co.z > 0; v.co.x *= 0.55 if top else 0.46; v.co.y *= 0.66 if top else 0.54; v.co.z = 0.93 if top else 0.06
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.03, segments=3, profile=0.5, affect='EDGES'); _obj(bm, DGREEN)
    box((0, 0.955, 0.01), (0.58, 0.05, 0.72), DGREEN, 0.02, 3); box((0, 0.95, 0.36), (0.3, 0.03, 0.04), DGREEN, 0.01); cyl((0, 0.93, -0.36), 0.03, 0.5, RUBBER, 'x', 12)
    for x in (-0.2, 0.2): box((x, 0.9, -0.33), (0.04, 0.1, 0.06), DGREEN, 0.008)
    for x in (-0.25, 0.25): cyl((x, 0.1, -0.27), 0.2, 0.045, RUBBER, 'x', 24, r=0.01); cyl((x * 1.1, 0.1, -0.27), 0.08, 0.02, PLASTIC, 'x', 14)
    cyl((0, 0.1, -0.27), 0.02, 0.5, STEEL, 'x', 8)
    for i in range(3): box((0, 0.35 + i * 0.2, 0.0), (0.5 + i * 0.025, 0.012, 0.6 + i * 0.03), DGREEN, 0.004)
    hit((0, 0.5, 0), (0.55, 1.0, 0.7))


def bicycle():
    for x in (-0.52, 0.52):
        torus((x, 0.34, 0), 0.32, 0.02, RUBBER, 'z', 40, 8); torus((x, 0.34, 0), 0.295, 0.009, STEEL, 'z', 40, 6); cyl((x, 0.34, 0), 0.04, 0.07, STEEL, 'z', 12)
        for k in range(14): a = k * math.pi / 7; tube([(x, 0.34, 0.012 * (1 if k % 2 else -1)), (x + 0.29 * math.cos(a), 0.34 + 0.29 * math.sin(a), 0)], 0.003, STEEL, 4)
    bb, st, hd = (-0.1, 0.3, 0), (-0.2, 0.78, 0), (0.36, 0.76, 0)
    tube([bb, st], 0.032, RED); tube([st, hd], 0.03, RED); tube([bb, (0.38, 0.66, 0)], 0.036, RED); tube([(0.34, 0.83, 0), (0.4, 0.62, 0)], 0.036, RED)
    for z in (-0.045, 0.045): tube([bb, (-0.52, 0.34, z)], 0.018, RED); tube([st, (-0.52, 0.34, z)], 0.016, RED); tube([(0.4, 0.62, z * 0.8), (0.52, 0.34, z)], 0.02, RED)
    tube([st, (-0.22, 0.9, 0)], 0.024, STEEL); soft((-0.24, 0.93, 0), (0.26, 0.05, 0.14), RUBBER, 0.02); tube([(0.34, 0.83, 0), (0.3, 0.98, 0)], 0.024, STEEL)
    tube([(0.3, 0.98, -0.28), (0.3, 0.98, 0.28)], 0.022, STEEL); [cyl((0.3, 0.98, z), 0.032, 0.11, RUBBER, 'z', 12) for z in (-0.24, 0.24)]
    cyl((bb[0], bb[1], 0.05), 0.2, 0.006, STEEL, 'z', 28); tube([(bb[0], bb[1], 0.07), (bb[0] + 0.02, bb[1] - 0.17, 0.07)], 0.014, STEEL); box((bb[0] + 0.03, bb[1] - 0.17, 0.11), (0.09, 0.02, 0.06), RUBBER, 0.004)
    tube([(bb[0], bb[1], -0.07), (bb[0] - 0.02, bb[1] + 0.17, -0.07)], 0.014, STEEL); box((bb[0] - 0.03, bb[1] + 0.17, -0.11), (0.09, 0.02, 0.06), RUBBER, 0.004); cyl((-0.52, 0.34, 0.04), 0.09, 0.02, STEEL, 'z', 16)
    hit((0, 0.5, 0), (1.7, 1.0, 0.16)); hit((0.3, 0.98, 0), (0.06, 0.06, 0.6))


def lamp_post():
    lathe([(0, 0), (0.1, 0), (0.1, 0.02), (0.06, 0.05), (0.045, 0.3), (0.035, 0.34), (0.03, 2.0), (0.045, 2.03), (0.05, 2.06), (0, 2.06)], (0, 0, 0), CHAR, 20)
    lathe([(0.05, 0), (0.09, 0.03), (0.09, 0.05), (0.0, 0.05)], (0, 2.06, 0), CHAR, 20); cyl((0, 2.21, 0), 0.15, 0.2, LAMP, seg=20, d2=0.19);
    for k in range(4): a = k * math.pi / 2 + 0.78; tube([(0.075 * math.cos(a), 2.11, 0.075 * math.sin(a)), (0.095 * math.cos(a), 2.31, 0.095 * math.sin(a))], 0.01, CHAR, 6)
    lathe([(0.12, 0), (0.125, 0.012), (0.07, 0.06), (0.02, 0.08), (0.012, 0.12), (0, 0.125)], (0, 2.31, 0), CHAR, 20)
    hit((0, 1.2, 0), (0.2, 2.4, 0.2))


def _sofa(w, d, fin, seats, cush=LINEN):
    box((0, 0.16, 0), (w, 0.14, d), fin, 0.03, 3); aw = 0.16
    for sx in (-1, 1): soft((sx * (w / 2 - aw / 2), 0.36, 0.0), (aw, 0.42, d), fin, 0.06)
    soft((0, 0.5, -d / 2 + 0.11), (w - 2 * aw + 0.04, 0.56, 0.2), fin, 0.07); sw = (w - 2 * aw) / seats
    for i in range(seats):
        x = -w / 2 + aw + sw * (i + 0.5); soft((x, 0.33, 0.06), (sw - 0.012, 0.2, d - 0.28), fin, 0.06); soft((x, 0.56, -d / 2 + 0.26), (sw - 0.02, 0.36, 0.16), fin, 0.065, ((1, 0, 0), -0.18))
    soft((-w / 2 + aw + 0.2, 0.52, -d / 2 + 0.37), (0.4, 0.38, 0.13), cush, 0.055, ((1, 0, 0), -0.3));
    if seats > 1: soft((w / 2 - aw - 0.2, 0.51, -d / 2 + 0.37), (0.38, 0.36, 0.13), MUSTARD, 0.055, ((1, 0, 0), -0.3))
    for sx in (-1, 1):
        for sz in (-1, 1): cyl((sx * (w / 2 - 0.08), 0.045, sz * (d / 2 - 0.08)), 0.035, 0.09, WALNUT, seg=12, d2=0.05)
    hit((0, 0.22, 0), (w, 0.44, d)); hit((0, 0.6, -d / 2 + 0.12), (w, 0.38, 0.24)); [hit((sx * (w / 2 - aw / 2), 0.5, 0), (aw, 0.14, d)) for sx in (-1, 1)]


def sofa(): _sofa(2.1, 0.9, GREY, 3)
def armchair(): _sofa(0.9, 0.85, NAVY, 1)


def coffee_table():
    box((0, 0.38, 0), (1.1, 0.035, 0.6), WALNUT, 0.012, 3); box((0, 0.14, 0), (0.96, 0.02, 0.48), WALNUT, 0.006)
    for sx in (-1, 1):
        for sz in (-1, 1): box((sx * 0.5, 0.18, sz * 0.25), (0.03, 0.36, 0.03), CHAR, 0.004)
    for sz in (-1, 1): box((0, 0.345, sz * 0.25), (1.0, 0.03, 0.02), CHAR, 0.003)
    box((0.2, 0.41, 0.05), (0.26, 0.025, 0.19), NAVY, 0.004); box((0.2, 0.434, 0.05), (0.23, 0.02, 0.17), LINEN, 0.004, 2, ((0, 1, 0), 0.25)); lathe([(0, 0), (0.05, 0), (0.07, 0.03), (0.075, 0.07), (0.07, 0.07), (0.065, 0.032), (0.045, 0.008), (0, 0.008)], (-0.3, 0.3975, -0.08), CERAMIC, 24)
    hit((0, 0.38, 0), (1.1, 0.04, 0.6)); [hit((sx * 0.5, 0.18, sz * 0.25), (0.04, 0.36, 0.04)) for sx in (-1, 1) for sz in (-1, 1)]; hit((0, 0.14, 0), (0.96, 0.02, 0.48))


def tv():
    box((0, 0.28, 0), (1.6, 0.4, 0.4), WALNUT, 0.01, 3)
    for i in range(3): box((-0.53 + i * 0.53, 0.28, 0.2), (0.515, 0.36, 0.012), WALNUT, 0.004); box((-0.53 + i * 0.53, 0.44, 0.208), (0.16, 0.012, 0.012), BRASS, 0.003)
    for sx in (-1, 1):
        for sz in (-1, 1): cyl((sx * 0.7, 0.04, sz * 0.14), 0.03, 0.08, CHAR, seg=10, d2=0.04)
    box((0, 0.49, 0), (0.36, 0.014, 0.22), DARKM, 0.004); box((0, 0.53, -0.02), (0.07, 0.08, 0.04), DARKM, 0.006)
    box((0, 0.9, -0.015), (1.23, 0.71, 0.03), RUBBER, 0.008, 3); box((0, 0.9, 0.001), (1.21, 0.69, 0.004), SCREEN, 0.002); box((0, 0.9, -0.04), (0.6, 0.3, 0.03), DARKM, 0.01)
    box((0.5, 0.545, 0.1), (0.06, 0.02, 0.16), RUBBER, 0.004); box((-0.55, 0.52, 0.05), (0.22, 0.05, 0.16), DARKM, 0.006)
    hit((0, 0.24, 0), (1.6, 0.48, 0.4)); hit((0, 0.9, -0.015), (1.23, 0.72, 0.06))


def bookshelf():
    for x in (-0.44, 0.44): box((x, 0.95, 0), (0.022, 1.9, 0.3), BIRCH, 0.003)
    box((0, 0.95, -0.146), (0.9, 1.9, 0.008), BIRCH, 0.001); box((0, 0.04, 0.0), (0.86, 0.08, 0.28), BIRCH, 0.003); rnd = random.Random(4); cols = (NAVY, RED, SAGE, LINEN, WALNUT, DGREEN, MUSTARD, CHAR, TERRA)
    for i in range(6): box((0, 0.09 + i * 0.36, 0), (0.86, 0.022, 0.29), BIRCH, 0.003)
    for i in range(5):
        x = -0.42; y0 = 0.101 + i * 0.36
        while x < 0.3 + rnd.uniform(0, 0.1):
            t, h, dd = rnd.uniform(0.022, 0.05), rnd.uniform(0.2, 0.31), rnd.uniform(0.17, 0.24); lean = rnd.random() < 0.08
            box((x + t / 2, y0 + h / 2, 0.14 - dd / 2 - 0.02), (t, h, dd), rnd.choice(cols), 0.003, 1, ((0, 0, 1), -0.12) if lean else None); x += t + (0.02 if lean else 0.002)
        if i % 2 == 0: lathe([(0, 0), (0.04, 0), (0.05, 0.05), (0.03, 0.12), (0.035, 0.16), (0.03, 0.16), (0, 0.16)], (0.37, y0, 0.02), CERAMIC if i else TERRA, 20)
    hit((0, 0.95, 0), (0.9, 1.9, 0.3))


def floor_lamp():
    lathe([(0, 0), (0.15, 0), (0.15, 0.012), (0.14, 0.022), (0.02, 0.03), (0.012, 0.05), (0.012, 1.3), (0.02, 1.3), (0.02, 1.32), (0, 1.32)], (0, 0, 0), BRASS, 24)
    lathe([(0.15, 0), (0.2, -0.0), (0.2, 0.004), (0.152, 0.27), (0.148, 0.27), (0.196, 0.006)], (0, 1.3, 0), LINEN, 32); cyl((0, 1.42, 0), 0.07, 0.11, LAMP, seg=16, d2=0.05)
    for k in range(3): a = k * 2.094; tube([(0, 1.33, 0), (0.17 * math.cos(a), 1.33, 0.17 * math.sin(a))], 0.005, BRASS, 5)
    hit((0, 0.016, 0), (0.3, 0.032, 0.3)); hit((0, 0.66, 0), (0.04, 1.3, 0.04)); hit((0, 1.44, 0), (0.4, 0.28, 0.4))


def fireplace():
    box((0, 0.43, 0), (0.56, 0.6, 0.4), DARKM, 0.02, 3); box((0, 0.74, 0), (0.6, 0.03, 0.44), DARKM, 0.008); box((0, 0.115, 0), (0.6, 0.03, 0.44), DARKM, 0.008)
    for sx in (-1, 1):
        for sz in (-1, 1): cyl((sx * 0.23, 0.05, sz * 0.15), 0.04, 0.1, DARKM, seg=12, d2=0.03)
    box((0, 0.46, 0.2), (0.42, 0.4, 0.016), DARKM, 0.006); box((0, 0.47, 0.209), (0.34, 0.3, 0.006), SCREEN, 0.002); box((0, 0.4, 0.205), (0.3, 0.14, 0.004), LAMP, 0.002)
    cyl((0.19, 0.46, 0.225), 0.02, 0.12, STEEL, seg=10); box((0, 0.2, 0.2), (0.2, 0.03, 0.02), DARKM, 0.004); cyl((0, 0.93, -0.06), 0.15, 0.36, DARKM, seg=24); torus((0, 0.8, -0.06), 0.077, 0.008, DARKM, 'y', 24, 6)
    for i in range(3): cyl((-0.1 + i * 0.1, 0.34, 0.14), 0.07, 0.3, WALNUT, 'x', 10)
    box((0, 0.008, 0.05), (0.8, 0.016, 0.6), STONE, 0.004)
    hit((0, 0.4, 0), (0.6, 0.78, 0.44)); hit((0, 0.94, -0.06), (0.16, 0.34, 0.16)); hit((0, 0.008, 0.05), (0.8, 0.016, 0.6))


def dining_table():
    box((0, 0.73, 0), (1.8, 0.04, 0.9), OAK, 0.012, 3); box((0, 0.68, 0), (1.62, 0.07, 0.74), OAK, 0.004)
    for sx in (-1, 1):
        for sz in (-1, 1): bm = None; cyl((sx * 0.8, 0.355, sz * 0.36), 0.045, 0.71, OAK, seg=4, d2=0.07)
    lathe([(0, 0), (0.07, 0), (0.1, 0.03), (0.13, 0.06), (0.125, 0.06), (0.095, 0.034), (0.065, 0.006), (0, 0.006)], (0, 0.75, 0), CERAMIC, 28); [ball((0.04 * math.cos(a), 0.8, 0.04 * math.sin(a)), 0.065, (RED, MUSTARD, LEAF2)[i], 2) for i, a in enumerate((0, 2.1, 4.2))]
    hit((0, 0.72, 0), (1.8, 0.07, 0.9)); [hit((sx * 0.8, 0.35, sz * 0.36), (0.07, 0.7, 0.07)) for sx in (-1, 1) for sz in (-1, 1)]


def dining_chair():
    soft((0, 0.455, 0.01), (0.43, 0.05, 0.42), OAK, 0.02);
    for sx in (-1, 1):
        cyl((sx * 0.18, 0.215, 0.18), 0.026, 0.43, OAK, seg=10, d2=0.036); tube([(sx * 0.18, 0, -0.2), (sx * 0.18, 0.44, -0.18), (sx * 0.17, 0.9, -0.24)], 0.03, OAK, 10)
    for y in (0.62, 0.74): soft((0, y, -0.205 - (y - 0.44) * 0.13), (0.38, 0.08, 0.02), OAK, 0.008)
    soft((0, 0.865, -0.235), (0.4, 0.07, 0.025), OAK, 0.01);
    for sz in (-0.18, 0.18): cyl((0, 0.25, sz), 0.018, 0.36, OAK, 'x', 8)
    hit((0, 0.23, 0), (0.45, 0.47, 0.46)); hit((0, 0.68, -0.22), (0.42, 0.44, 0.06))


def _doors(w, y0, h, d, fin, n, handle=BRASS, vertical=False):
    dw = w / n
    for i in range(n):
        x = -w / 2 + dw * (i + 0.5); box((x, y0 + h / 2, d / 2 + 0.009), (dw - 0.006, h - 0.006, 0.018), fin, 0.003); box((x, y0 + h / 2, d / 2 + 0.0185), (dw - 0.09, h - 0.09, 0.003), fin, 0.003)
        hx = x + (dw / 2 - 0.04) * (1 if i % 2 == 0 else -1) if n > 1 else x + dw / 2 - 0.04
        if vertical: tube([(hx, y0 + h * 0.3, d / 2 + 0.02), (hx, y0 + h * 0.3, d / 2 + 0.045), (hx, y0 + h * 0.3 + 0.14, d / 2 + 0.045), (hx, y0 + h * 0.3 + 0.14, d / 2 + 0.02)], 0.011, handle, 8)
        else: tube([(x - 0.07, y0 + h - 0.05, d / 2 + 0.02), (x - 0.07, y0 + h - 0.05, d / 2 + 0.045), (x + 0.07, y0 + h - 0.05, d / 2 + 0.045), (x + 0.07, y0 + h - 0.05, d / 2 + 0.02)], 0.011, handle, 8)


def base_unit():
    box((0, 0.47, -0.01), (0.6, 0.76, 0.56), SAGE, 0.004); box((0, 0.045, -0.04), (0.6, 0.09, 0.5), CHAR, 0.003); box((0, 0.88, 0), (0.62, 0.038, 0.62), BIRCH, 0.008, 3)
    box((0, 0.775, 0.279), (0.594, 0.14, 0.018), SAGE, 0.003); tube([(-0.08, 0.775, 0.288), (-0.08, 0.775, 0.31), (0.08, 0.775, 0.31), (0.08, 0.775, 0.288)], 0.011, BRASS, 8); _doors(0.6, 0.095, 0.6, 0.54, SAGE, 2, BRASS, True)
    hit((0, 0.45, 0), (0.62, 0.9, 0.62))


def wall_cabinet():
    box((0, 0.36, -0.01), (0.6, 0.72, 0.31), SAGE, 0.004); _doors(0.6, 0.0, 0.72, 0.31, SAGE, 2, BRASS, True); box((0, 0.006, 0.0), (0.56, 0.012, 0.3), LAMP, 0.002)


def island():
    box((0, 0.47, 0), (1.7, 0.76, 0.8), SAGE, 0.004); box((0, 0.045, 0), (1.62, 0.09, 0.72), CHAR, 0.003); box((0, 0.895, 0), (1.8, 0.05, 0.9), CERAMIC, 0.012, 3)
    _doors(1.7, 0.095, 0.755, 0.8, SAGE, 4, BRASS, True)
    box((0.45, 0.9, 0), (0.5, 0.045, 0.4), STEEL, 0.02, 3); box((0.45, 0.905, 0), (0.44, 0.04, 0.34), DARKM, 0.03, 3); tube([(0.45, 0.92, -0.25), (0.45, 1.2, -0.25), (0.45, 1.24, -0.2), (0.45, 1.24, -0.1), (0.45, 1.18, -0.08)], 0.022, STEEL, 10); box((0.52, 0.94, -0.25), (0.05, 0.012, 0.014), STEEL, 0.004)
    for i in range(3): cyl((-0.5 + i * 0.16, 0.99, 0.05 - i * 0.04), 0.06 + i * 0.01, 0.14 + i * 0.03, (CERAMIC, TERRA, GLASS)[i], seg=16)
    box((-0.2, 0.93, 0.15), (0.32, 0.02, 0.22), OAK, 0.006)
    hit((0, 0.46, 0), (1.8, 0.92, 0.9))


def fridge():
    box((0, 0.9, -0.03), (0.6, 1.76, 0.58), STEEL, 0.012, 3); box((0, 0.02, -0.03), (0.56, 0.04, 0.54), DARKM, 0.004)
    box((0, 1.32, 0.275), (0.594, 0.9, 0.05), STEEL, 0.014, 3); box((0, 0.45, 0.275), (0.594, 0.8, 0.05), STEEL, 0.014, 3)
    for y0, y1 in ((0.98, 1.4), (0.4, 0.75)): tube([(-0.23, y0, 0.3), (-0.23, y0, 0.335), (-0.23, y1, 0.335), (-0.23, y1, 0.3)], 0.018, CHROME, 10)
    box((0.1, 1.5, 0.301), (0.16, 0.08, 0.004), SCREEN, 0.002); box((0, 1.785, -0.03), (0.58, 0.012, 0.56), DARKM, 0.004)
    hit((0, 0.9, 0), (0.6, 1.8, 0.65))


def cooker():
    box((0, 0.45, -0.01), (0.6, 0.86, 0.58), STEEL, 0.008, 3); box((0, 0.02, -0.02), (0.56, 0.04, 0.5), DARKM, 0.004); box((0, 0.89, -0.01), (0.6, 0.02, 0.58), SCREEN, 0.004)
    box((0, 0.4, 0.285), (0.56, 0.5, 0.03), STEEL, 0.008); box((0, 0.42, 0.302), (0.44, 0.3, 0.004), SCREEN, 0.004); tube([(-0.24, 0.62, 0.3), (-0.24, 0.62, 0.34), (0.24, 0.62, 0.34), (0.24, 0.62, 0.3)], 0.02, CHROME, 10)
    box((0, 0.78, 0.285), (0.6, 0.14, 0.03), STEEL, 0.006); box((0, 0.105, 0.285), (0.56, 0.1, 0.03), STEEL, 0.006)
    for i in range(5): lathe([(0, 0.022), (0.014, 0.022), (0.02, 0.008), (0.024, 0)], (-0.22 + i * 0.11, 0.78, 0.3), CHROME if i != 2 else SCREEN, 16, 'z')
    for x, z, r in ((-0.15, -0.14, 0.085), (0.15, -0.14, 0.065), (-0.15, 0.13, 0.065), (0.15, 0.13, 0.085)):
        torus((x, 0.902, z), r, 0.004, STEEL, 'y', 24, 6); cyl((x, 0.905, z), r * 0.7, 0.012, DARKM, seg=18)
        for k in range(4): a = k * math.pi / 2 + 0.78; box((x + r * 0.9 * math.cos(a), 0.915, z + r * 0.9 * math.sin(a)), (r * 0.9, 0.008, 0.01), DARKM, 0.002, 1, ((0, 1, 0), -a))
    box((0, 0.97, -0.29), (0.6, 0.16, 0.02), STEEL, 0.006)
    hit((0, 0.45, 0), (0.6, 0.9, 0.6))


def washer():
    box((0, 0.435, -0.01), (0.6, 0.83, 0.56), WHITE, 0.014, 3); box((0, 0.02, -0.01), (0.56, 0.04, 0.5), DARKM, 0.004); box((0, 0.75, 0.27), (0.6, 0.13, 0.03), WHITE, 0.008); box((0, 0.3, 0.275), (0.6, 0.72, 0.02), WHITE, 0.01)
    torus((0, 0.36, 0.29), 0.2, 0.028, PLASTIC, 'z', 40, 10); torus((0, 0.36, 0.3), 0.165, 0.014, CHROME, 'z', 40, 8); lathe([(0, 0.035), (0.09, 0.03), (0.15, 0.0)], (0, 0.36, 0.292), SCREEN, 32, 'z'); box((0.215, 0.36, 0.31), (0.03, 0.1, 0.025), PLASTIC, 0.008)
    box((-0.19, 0.75, 0.286), (0.16, 0.07, 0.004), PLASTIC, 0.004); lathe([(0, 0.03), (0.03, 0.03), (0.036, 0.004), (0.045, 0)], (0.02, 0.75, 0.285), CHROME, 24, 'z'); box((0.19, 0.75, 0.286), (0.14, 0.05, 0.004), SCREEN, 0.004)
    box((-0.22, 0.08, 0.286), (0.1, 0.06, 0.004), PLASTIC, 0.004)


def bed():
    box((0, 0.2, 0.02), (1.64, 0.16, 2.02), WALNUT, 0.012, 3); box((0, 0.5, -1.0), (1.66, 0.9, 0.05), WALNUT, 0.014, 3)
    for sx in (-1, 1):
        for sz in (-0.9, 0.95): cyl((sx * 0.74, 0.06, sz), 0.04, 0.12, WALNUT, seg=10, d2=0.06)
    soft((0, 0.39, 0.02), (1.56, 0.24, 1.96), MATT, 0.07); soft((0, 0.47, 0.32), (1.66, 0.16, 1.42), NAVY, 0.07); soft((0, 0.5, -0.33), (1.64, 0.08, 0.2), WHITE, 0.035)
    for x in (-0.4, 0.4): soft((x, 0.56, -0.72), (0.68, 0.15, 0.42), WHITE, 0.07, ((1, 0, 0), 0.25))
    soft((0.3, 0.6, -0.5), (0.4, 0.14, 0.3), MUSTARD, 0.06, ((1, 0, 0), 0.5)); soft((0, 0.565, 0.75), (1.68, 0.03, 0.5), LINEN, 0.012)
    hit((0, 0.28, 0), (1.66, 0.56, 2.05)); hit((0, 0.72, -1.0), (1.66, 0.46, 0.05))


def wardrobe():
    box((0, 1.02, -0.01), (1.2, 1.96, 0.58), BIRCH, 0.006); box((0, 0.03, -0.02), (1.16, 0.06, 0.52), CHAR, 0.003); box((0, 2.005, 0), (1.22, 0.02, 0.6), BIRCH, 0.006)
    for x in (-0.3, 0.3): box((x, 1.03, 0.289), (0.594, 1.92, 0.02), WHITE, 0.004); box((x, 1.03, 0.3), (0.5, 1.82, 0.004), WHITE, 0.004)
    for x in (-0.04, 0.04): tube([(x, 0.9, 0.3), (x, 0.9, 0.33), (x, 1.2, 0.33), (x, 1.2, 0.3)], 0.014, BRASS, 8)
    hit((0, 1.0, 0), (1.2, 2.0, 0.6))


def bedside():
    box((0, 0.3, 0), (0.45, 0.36, 0.4), BIRCH, 0.008, 3); box((0, 0.49, 0), (0.47, 0.02, 0.42), BIRCH, 0.006)
    for y in (0.21, 0.385): box((0, y, 0.2), (0.42, 0.16, 0.016), WHITE, 0.004); cyl((0, y, 0.215), 0.022, 0.016, BRASS, 'z', 12, r=0.003)
    for sx in (-1, 1):
        for sz in (-1, 1): cyl((sx * 0.18, 0.06, sz * 0.155), 0.022, 0.12, OAK, seg=10, d2=0.034)
    lathe([(0, 0), (0.055, 0), (0.06, 0.01), (0.015, 0.03), (0.012, 0.17), (0, 0.17)], (-0.08, 0.5, -0.05), BRASS, 20); lathe([(0.05, 0), (0.085, 0), (0.06, 0.12), (0.045, 0.12)], (-0.08, 0.66, -0.05), LINEN, 24)
    box((0.1, 0.512, 0.05), (0.14, 0.024, 0.2), SAGE, 0.004)
    hit((0, 0.25, 0), (0.47, 0.5, 0.42)); hit((-0.08, 0.64, -0.05), (0.16, 0.28, 0.16))


def desk():
    box((0, 0.735, 0), (1.4, 0.03, 0.7), BIRCH, 0.008, 3)
    for sx in (-1, 1): tube([(sx * 0.64, 0.72, -0.3), (sx * 0.64, 0.012, -0.3), (sx * 0.64, 0.012, 0.3), (sx * 0.64, 0.72, 0.3)], 0.03, CHAR, 8)
    box((0, 0.5, -0.3), (1.26, 0.3, 0.016), CHAR, 0.003); box((0.42, 0.55, 0.02), (0.36, 0.32, 0.56), WHITE, 0.006)
    for y in (0.47, 0.63): box((0.42, y, 0.305), (0.34, 0.14, 0.014), WHITE, 0.004); box((0.42, y + 0.04, 0.315), (0.1, 0.01, 0.012), BRASS, 0.003)
    box((-0.15, 0.757, -0.18), (0.22, 0.014, 0.18), DARKM, 0.006); box((-0.15, 0.85, -0.2), (0.04, 0.18, 0.02), DARKM, 0.004); box((-0.15, 1.08, -0.19), (0.62, 0.37, 0.022), RUBBER, 0.006, 3); box((-0.15, 1.08, -0.178), (0.6, 0.35, 0.003), SCREEN, 0.002)
    box((-0.15, 0.76, 0.12), (0.42, 0.016, 0.13), PLASTIC, 0.005); soft((0.16, 0.765, 0.12), (0.06, 0.03, 0.1), PLASTIC, 0.014); lathe([(0, 0), (0.035, 0), (0.04, 0.09), (0.036, 0.09), (0.032, 0.006), (0, 0.006)], (-0.55, 0.75, -0.2), CERAMIC, 20)
    hit((0, 0.735, 0), (1.4, 0.04, 0.7)); [hit((sx * 0.64, 0.36, 0), (0.04, 0.72, 0.64)) for sx in (-1, 1)]; hit((0.42, 0.55, 0.02), (0.36, 0.32, 0.56)); hit((-0.15, 1.0, -0.19), (0.62, 0.5, 0.06))


def bath():
    outer = soft((0, 0.29, 0), (1.7, 0.58, 0.75), CERAMIC, 0.09); inner = soft((0, 0.36, 0), (1.56, 0.56, 0.61), CERAMIC, 0.14)
    PIECES.remove(inner); m = outer.modifiers.new('cut', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = inner; m.solver = 'EXACT'
    bpy.context.view_layer.objects.active = outer; bpy.ops.object.modifier_apply(modifier='cut'); bpy.data.objects.remove(inner)
    for p in outer.data.polygons: p.use_smooth = True
    box((0, 0.3, 0), (1.5, 0.01, 0.55), WATER, 0.002); cyl((0.55, 0.095, 0), 0.05, 0.006, CHROME, seg=16)
    tube([(0.78, 0.56, 0), (0.78, 0.72, 0), (0.7, 0.75, 0), (0.62, 0.72, 0)], 0.028, CHROME, 10); [lathe([(0, 0.05), (0.018, 0.05), (0.022, 0.01), (0.03, 0)], (0.78, 0.58, z), CHROME, 14) for z in (-0.12, 0.12)]
    hit((0, 0.06, 0), (1.6, 0.12, 0.65)); hit((0, 0.3, 0.345), (1.7, 0.56, 0.06)); hit((0, 0.3, -0.345), (1.7, 0.56, 0.06)); hit((0.815, 0.3, 0), (0.07, 0.56, 0.75)); hit((-0.815, 0.3, 0), (0.07, 0.56, 0.75))


def toilet():
    soft((0, 0.6, -0.25), (0.38, 0.38, 0.17), CERAMIC, 0.035); box((0, 0.8, -0.25), (0.4, 0.03, 0.19), CERAMIC, 0.012, 3); cyl((0, 0.82, -0.25), 0.05, 0.012, CHROME, seg=16, r=0.003)
    lathe([(0, 0), (0.12, 0), (0.13, 0.02), (0.115, 0.1), (0.12, 0.2), (0.16, 0.3), (0.185, 0.36), (0.19, 0.385), (0.17, 0.39), (0.14, 0.37), (0.1, 0.25), (0, 0.22)], (0, 0, 0.08), CERAMIC, 36)
    o = PIECES[-1]
    for v in o.data.vertices: v.co.y *= 1.28
    soft((0, 0.22, -0.13), (0.24, 0.42, 0.22), CERAMIC, 0.05); lathe([(0.1, 0), (0.185, 0), (0.19, 0.012), (0.185, 0.022), (0.1, 0.022)], (0, 0.392, 0.08), WHITE, 36); PIECES[-1].data.transform(Matrix.Diagonal((1, 1.28, 1, 1)))
    lathe([(0, 0.02), (0.186, 0.02), (0.19, 0.012), (0.186, 0.0), (0, 0)], (0, 0.416, 0.08), WHITE, 36); PIECES[-1].data.transform(Matrix.Diagonal((1, 1.28, 1, 1)))
    for sx in (-1, 1): cyl((sx * 0.08, 0.4, -0.14), 0.03, 0.03, CHROME, seg=10)
    hit((0, 0.2, 0.05), (0.38, 0.4, 0.58)); hit((0, 0.6, -0.25), (0.4, 0.44, 0.19))


def basin():
    lathe([(0, 0), (0.1, 0), (0.11, 0.02), (0.075, 0.1), (0.07, 0.5), (0.1, 0.62), (0, 0.62)], (0, 0, -0.06), CERAMIC, 28)
    lathe([(0, 0.02), (0.04, 0.02), (0.16, 0.07), (0.24, 0.16), (0.25, 0.2), (0.275, 0.21), (0.275, 0.19), (0.26, 0.1), (0.18, 0.02), (0.08, 0.0), (0, 0.0)], (0, 0.62, 0), CERAMIC, 40)
    PIECES[-1].data.transform(Matrix.Diagonal((1, 0.8, 1, 1))); cyl((0, 0.645, 0), 0.04, 0.006, CHROME, seg=16)
    tube([(0, 0.82, -0.19), (0, 0.93, -0.19), (0, 0.95, -0.15), (0, 0.93, -0.07)], 0.022, CHROME, 10); box((0, 0.955, -0.19), (0.016, 0.012, 0.07), CHROME, 0.004); cyl((0, 0.82, -0.19), 0.045, 0.02, CHROME, seg=14, r=0.004)
    hit((0, 0.31, -0.06), (0.22, 0.62, 0.22)); hit((0, 0.74, 0), (0.55, 0.24, 0.44))


def shower():
    box((0, 0.025, 0), (0.9, 0.05, 0.9), STONE, 0.012, 3); box((0, 0.052, 0), (0.8, 0.006, 0.8), CERAMIC, 0.004); cyl((0.2, 0.056, -0.2), 0.09, 0.006, CHROME, seg=20)
    box((0, 1.03, 0.44), (0.88, 1.94, 0.008), GLASS, 0.002); box((0.44, 1.03, 0), (0.008, 1.94, 0.88), GLASS, 0.002)
    for x, z in ((0.44, 0.44), (-0.44, 0.44), (0.44, -0.44)): box((x, 1.03, z), (0.025, 1.96, 0.025), CHROME, 0.004)
    box((0, 2.0, 0.44), (0.9, 0.025, 0.025), CHROME, 0.004); box((0.44, 2.0, 0), (0.025, 0.025, 0.9), CHROME, 0.004); tube([(-0.05, 1.0, 0.45), (-0.05, 1.0, 0.49), (-0.05, 1.25, 0.49), (-0.05, 1.25, 0.45)], 0.016, CHROME, 8)
    tube([(-0.38, 0.9, -0.42), (-0.38, 2.05, -0.42), (-0.38, 2.1, -0.36), (-0.38, 2.1, -0.2)], 0.022, CHROME, 10); lathe([(0, 0.02), (0.02, 0.02), (0.11, 0.008), (0.115, 0), (0, 0)], (-0.38, 2.07, -0.2), CHROME, 28)
    box((-0.38, 1.1, -0.42), (0.12, 0.2, 0.05), CHROME, 0.012, 3); cyl((-0.38, 1.1, -0.385), 0.05, 0.03, CHROME, 'z', 16, r=0.006)
    hit((0, 0.025, 0), (0.9, 0.05, 0.9)); hit((0, 1.03, 0.44), (0.9, 1.96, 0.03)); hit((0.44, 1.03, 0), (0.03, 1.96, 0.9)); hit((-0.38, 1.5, -0.42), (0.06, 1.2, 0.06))


def radiator():
    for i in range(14):
        x = -0.455 + i * 0.07; soft((x, 0.33, 0), (0.05, 0.56, 0.085), WHITE, 0.022)
    for y in (0.1, 0.56): cyl((0, y, 0), 0.04, 0.98, WHITE, 'x', 12)
    for x in (-0.49, 0.49): cyl((x, 0.1, 0), 0.03, 0.05, CHROME, 'x', 10)
    lathe([(0, 0.05), (0.02, 0.05), (0.024, 0.0)], (0.52, 0.56, 0), WHITE, 14, 'x'); tube([(0.5, 0.1, 0), (0.54, 0.1, 0), (0.54, 0.0, 0)], 0.016, CHROME, 8); tube([(-0.5, 0.1, 0), (-0.54, 0.1, 0), (-0.54, 0.0, 0)], 0.016, CHROME, 8)
    for x in (-0.3, 0.3): box((x, 0.4, -0.045), (0.03, 0.1, 0.02), DARKM, 0.003)


def stairs():
    n, rise, go, w = 13, 2.6 / 13, 3.2 / 13, 0.9
    for i in range(n):
        box((0, (i + 1) * rise - 0.018, 1.6 - (i + 0.5) * go - 0.01), (w - 0.07, 0.036, go + 0.03), OAK, 0.008); box((0, (i + 0.5) * rise - 0.02, 1.6 - (i + 1) * go + 0.01), (w - 0.07, rise - 0.03, 0.018), WHITE, 0.002)
    ang = math.atan2(2.6, 3.2); ln = math.hypot(2.6, 3.2)
    for sx in (-1, 1): box((sx * (w / 2 - 0.02), 1.3 + 0.06, 0), (0.035, 0.26, ln - 0.55), WHITE, 0.004, 2, ((1, 0, 0), ang))
    for i in range(n):
        if i % 1 == 0: cyl((w / 2 - 0.02, (i + 1) * rise + 0.45, 1.6 - (i + 0.5) * go), 0.022, 0.9, WHITE, seg=8)
    box((w / 2 - 0.02, 1.3 + 0.95, 0), (0.05, 0.045, ln + 0.05), OAK, 0.012, 3, ((1, 0, 0), ang))
    box((w / 2 - 0.02, 0.55, 1.62), (0.08, 1.1, 0.08), OAK, 0.008); box((w / 2 - 0.02, 2.6 + 0.5, -1.6), (0.08, 1.0, 0.08), OAK, 0.008)
    for i in range(n): hit((0, (i + 1) * rise / 2, 1.6 - (i + 0.5) * go), (w, (i + 1) * rise, go))


def inner_door():
    for x in (-0.395, 0.395): box((x, 1.02, 0), (0.05, 2.04, 0.1), WHITE, 0.006)
    box((0, 2.015, 0), (0.84, 0.05, 0.1), WHITE, 0.006); box((0, 1.0, 0), (0.726, 1.98, 0.04), BIRCH, 0.004)
    for y, h in ((1.55, 0.7), (0.62, 0.9)):
        for z in (-1, 1): box((0, y, z * 0.0205), (0.54, h, 0.003), BIRCH, 0.012, 2)
    for z in (-1, 1):
        cyl((0.3, 1.0, z * 0.026), 0.05, 0.01, STEEL, 'z', 16, r=0.002); tube([(0.3, 1.0, z * 0.028), (0.3, 1.0, z * 0.065), (0.18, 1.0, z * 0.065)], 0.018, STEEL, 10)
    for y in (0.25, 1.0, 1.8): cyl((-0.372, y, 0.022), 0.014, 0.09, STEEL, seg=8)


# name: (builder, label, mass kg, made, material, breaks N, list colour)
KITS = {
    'chimney': (chimney, 'Chimney stack', 320, 'Brick, two clay pots', 'brick', 0, '#8e4a3a'), 'skylight': (skylight, 'Roof window', 35, 'Aluminium-clad timber, double glazed', 'alu6063', 3000, '#2c3035'),
    'roof_vent': (roof_vent, 'Roof vent', 4, 'Steel cowl', 'alu6063', 0, '#2c3035'), 'dish': (dish, 'Satellite dish', 6, 'Steel dish on a wall bracket', 'alu6063', 0, '#f2f1ec'),
    'heat_pump': (heat_pump, 'Heat pump', 90, 'Air-source outdoor unit', 'alu6063', 0, '#f2f1ec'), 'ac_unit': (ac_unit, 'Air-conditioning unit', 35, 'Split-system outdoor unit', 'alu6063', 0, '#f2f1ec'),
    'water_butt': (water_butt, 'Water butt', 215, '210 litres, full', '', 0, '#23402a'), 'wall_light': (wall_light, 'Outside wall light', 1.5, 'Die-cast aluminium', 'alu6063', 0, '#2c3035'),
    'mailbox': (mailbox, 'Letterbox on a post', 8, 'Powder-coated steel', 'alu6063', 0, '#2c3035'), 'canopy': (canopy, 'Glass door canopy', 45, 'Toughened glass on steel arms', 'alu6063', 9000, '#b7bcc2'),
    'steps': (steps, 'Concrete steps', 620, 'Three precast treads', 'precast', 0, '#a9aaa6'), 'glass_rail': (glass_rail, 'Glass balustrade', 40, 'Toughened glass, steel rail', 'alu6063', 2500, '#b7bcc2'),
    'fence': (fence, 'Fence panel', 30, 'Slatted softwood', 'timber', 0, '#b08a5a'), 'gate': (gate, 'Garden gate', 18, 'Softwood, braced', 'timber', 0, '#b08a5a'),
    'planter': (planter, 'Planter with shrubs', 70, 'Steel trough, soil, box shrubs', '', 0, '#3f6b3a'), 'potted_tree': (potted_tree, 'Potted bay tree', 40, 'Terracotta pot', '', 0, '#3f6b3a'),
    'hedge': (hedge, 'Hedge', 60, 'Clipped box', '', 0, '#23402a'), 'bench': (bench, 'Garden bench', 30, 'Oak slats, steel frame', 'timber', 0, '#b08a5a'),
    'patio_table': (patio_table, 'Patio table', 28, 'Oak top, steel legs', 'timber', 0, '#b08a5a'), 'patio_chair': (patio_chair, 'Patio chair', 6, 'Steel frame, cushions', 'alu6063', 0, '#8a8f96'),
    'parasol': (parasol, 'Parasol', 18, 'Canvas on an aluminium pole, weighted base', 'alu6063', 0, '#d9d0c0'), 'bbq': (bbq, 'Kettle barbecue', 25, 'Enamelled steel', 'alu6063', 0, '#101112'),
    'bin': (bin_, 'Wheelie bin', 12, '240 litres, empty', '', 0, '#23402a'), 'bicycle': (bicycle, 'Bicycle', 13, 'Aluminium frame', 'alu6063', 0, '#b3121a'),
    'lamp_post': (lamp_post, 'Garden lamp post', 20, 'Steel post, opal lantern', 'alu6063', 0, '#2c3035'),
    'sofa': (sofa, 'Sofa', 55, 'Three seats, timber frame', 'timber', 0, '#8a8f96'), 'armchair': (armchair, 'Armchair', 28, 'Timber frame', 'timber', 0, '#2f3e5c'),
    'coffee_table': (coffee_table, 'Coffee table', 18, 'Walnut', 'timber', 0, '#5a3d2b'), 'tv': (tv, 'Television on a stand', 35, '55 inch screen, walnut stand', 'timber', 1500, '#0b0d10'),
    'bookshelf': (bookshelf, 'Bookshelf', 75, 'Birch, full of books', 'timber', 0, '#d8b98a'), 'floor_lamp': (floor_lamp, 'Floor lamp', 5, 'Brass stem', 'alu6063', 0, '#ffe2a8'),
    'fireplace': (fireplace, 'Wood-burning stove', 110, 'Cast iron', 'alu6063', 0, '#2c3035'), 'radiator': (radiator, 'Radiator', 22, 'Pressed steel', 'alu6063', 0, '#f2f1ec'),
    'dining_table': (dining_table, 'Dining table', 45, 'Oak, seats six', 'timber', 0, '#b08a5a'), 'dining_chair': (dining_chair, 'Dining chair', 6, 'Oak', 'timber', 0, '#b08a5a'),
    'base_unit': (base_unit, 'Kitchen base unit', 35, '600 wide, birch worktop', 'timber', 0, '#7d8f7a'), 'wall_cabinet': (wall_cabinet, 'Kitchen wall cabinet', 18, '600 wide', 'timber', 0, '#7d8f7a'),
    'island': (island, 'Kitchen island', 140, 'Stone top, sink', 'timber', 0, '#7d8f7a'), 'fridge': (fridge, 'Fridge-freezer', 70, 'Stainless steel', 'alu6063', 0, '#b7bcc2'),
    'cooker': (cooker, 'Cooker', 50, 'Oven and hob', 'alu6063', 0, '#b7bcc2'), 'washer': (washer, 'Washing machine', 70, 'Front loader', 'alu6063', 0, '#f2f1ec'),
    'bed': (bed, 'Double bed', 75, 'Walnut frame, mattress', 'timber', 0, '#2f3e5c'), 'wardrobe': (wardrobe, 'Wardrobe', 80, 'Two doors, birch', 'timber', 0, '#d8b98a'),
    'bedside': (bedside, 'Bedside table', 9, 'Birch, two drawers, a lamp', 'timber', 0, '#d8b98a'), 'desk': (desk, 'Desk with a monitor', 30, 'Birch top, steel frame', 'timber', 0, '#d8b98a'),
    'bath': (bath, 'Bath', 45, 'Acrylic, empty', '', 0, '#f7f7f5'), 'toilet': (toilet, 'Toilet', 28, 'Vitreous china', '', 400000, '#f7f7f5'),
    'basin': (basin, 'Basin on a pedestal', 18, 'Vitreous china', '', 400000, '#f7f7f5'), 'shower': (shower, 'Shower enclosure', 60, 'Toughened glass, stone tray', 'alu6063', 2500, '#b7bcc2'),
    'stairs': (stairs, 'Staircase', 180, 'Thirteen oak treads, straight flight', 'timber', 0, '#b08a5a'), 'inner_door': (inner_door, 'Internal door', 28, 'Birch leaf in a painted frame', 'timber', 0, '#d8b98a'),
}


def clear():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)
    PIECES.clear(); HITS.clear()


def bake(name):
    clear(); KITS[name][0]()
    bpy.ops.object.select_all(action='DESELECT')
    for o in PIECES: o.select_set(True)
    bpy.context.view_layer.objects.active = PIECES[0]; bpy.ops.object.join(); ob = bpy.context.view_layer.objects.active; me = ob.data
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    lo = Vector((min(v.co[i] for v in me.vertices) for i in range(3))); hi = Vector((max(v.co[i] for v in me.vertices) for i in range(3)))
    # occlusion: a floor under it, then Cycles bakes how much of the sky each corner can see
    col = me.color_attributes.new('ao', 'BYTE_COLOR', 'CORNER'); me.color_attributes.active_color = col
    bpy.ops.mesh.primitive_plane_add(size=30, location=((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z - 0.002)); floor = bpy.context.view_layer.objects.active
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    try:
        bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
        ao = [max(col.data[i].color[0], 0.0) for i in range(len(me.loops))]
    except Exception as e:
        print('  (no bake:', e, ')'); ao = [1.0] * len(me.loops)
    bpy.data.objects.remove(floor)
    me.calc_normals_split(); fins = [int(m.name[1:]) for m in me.materials]
    cen = (lo + hi) / 2; size = hi - lo; verts, index, tris = [], {}, {}
    for p in me.polygons:
        f = fins[p.material_index]; t = []
        for li in p.loop_indices:
            l = me.loops[li]; co = me.vertices[l.vertex_index].co - cen; n = l.normal
            key = (l.vertex_index, round(n.x, 2), round(n.y, 2), round(n.z, 2), round(ao[li] * 20))
            if key not in index: index[key] = len(verts); verts.append(((co.x, co.z, -co.y), (n.x, n.z, -n.y), ao[li]))
            t.append(index[key])
        tris.setdefault(f, []).extend(t)
    dims = (size.x, size.z, size.y)                        # lab axes: across, up, front to back
    # collision boxes: given from the floor at the model's own origin; restate them about the middle of the box, as fractions of it
    off = (cen.x, cen.z, -cen.y)
    hits = [[(h[0] - off[0]) / dims[0], (h[1] - off[1]) / dims[1], (h[2] - off[2]) / dims[2], h[3] / dims[0], h[4] / dims[1], h[5] / dims[2]] for h in HITS]
    return dict(verts=verts, tris=tris, dims=dims, hits=[[round(v, 3) for v in h] for h in hits])


def main():
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.device = 'CPU'
    try: sc.world.light_settings.distance = 0.6
    except Exception: pass
    out, blob, rows = {}, bytearray(), []
    for name, (fn, label, mass, made, mat, breaks, colour) in KITS.items():
        m = bake(name); nv = len(m['verts']); d = m['dims']
        entry = dict(dims=[round(v, 4) for v in d], nv=nv, off=len(blob), groups=[])
        for (p, n, a) in m['verts']:
            blob += struct.pack('<3h3bB', *(max(-32767, min(32767, round(p[i] / (d[i] / 2 + 1e-9) * 32767))) for i in range(3)), *(max(-127, min(127, round(n[i] * 127))) for i in range(3)), max(0, min(255, round(a * 255))))
        wide = nv > 65535; entry['wide'] = wide; start = 0; entry['ioff'] = len(blob)
        for f, t in sorted(m['tris'].items()):
            blob += struct.pack(f'<{len(t)}{"I" if wide else "H"}', *t); entry['groups'].append([f, start, len(t)]); start += len(t)
        while len(blob) % 4: blob += b'\0'
        entry['ni'] = start; out[name] = entry
        vol = d[0] * d[1] * d[2]; hit = f", hit: {json.dumps(m['hits'], separators=(',', ':'))}" if m['hits'] else ''
        rows.append(f"  {name}: {{ label: '{label}', shape: 'box', dims: [{d[0]:.3f}, {d[1]:.3f}, {d[2]:.3f}], density: {mass / vol:.1f}, made: '{made}', " + (f"material: '{mat}', " if mat else '') +
                    f"model: 'kit', style: '{name}', " + (f"breaks: {breaks}, " if breaks else '') + f"skin: {{ top: '{colour}' }}{hit} }},\n")
        print(f'{name:14s} {nv:6d} verts {start // 3:6d} tris  {d[0]:.2f} x {d[1]:.2f} x {d[2]:.2f} m  {len(m["hits"])} boxes')
    dest = os.path.join(ROOT, 'public', 'models', 'lab'); os.makedirs(dest, exist_ok=True)
    open(os.path.join(dest, 'kits.bin'), 'wb').write(blob); json.dump(out, open(os.path.join(dest, 'kits.json'), 'w'), separators=(',', ':'))
    ts = os.path.join(ROOT, 'src', 'components', 'lab', 'engine', 'parts.ts'); src = open(ts).read(); a, b = src.index('  // KITS:BEGIN'), src.index('  // KITS:END')
    open(ts, 'w').write(src[:a] + '  // KITS:BEGIN  (generated by tools/lab/kits_bake.py: sizes are the models\' own, collision boxes as fractions of them)\n' + ''.join(rows) + src[b:])
    print('wrote', len(blob) // 1024, 'KB,', len(out), 'models')


if __name__ == '__main__':
    main()
