"""Cloth that has really been dropped: bedding, towels and clothes, settled by Blender's cloth simulation over what they lie on. Run once: python3 cloth.py [names]  -> cloth/*.npz"""
import math, os, sys
import numpy as np
import bpy, bmesh
HERE = os.path.dirname(os.path.abspath(__file__)); os.makedirs(f'{HERE}/cloth', exist_ok=True)

def clear(): bpy.ops.wm.read_factory_settings(use_empty=True)
def add(name, v, f): m = bpy.data.meshes.new(name); m.from_pydata([tuple(map(float, p)) for p in v], [], [tuple(map(int, q)) for q in f]); m.update(); o = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(o); return o
def solid(name, s, at, r=0.03, thick=0.004, friction=8):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at); o = bpy.context.object; o.name = name; o.scale = s; bpy.ops.object.transform_apply(scale=True, location=False)
    if r: b = o.modifiers.new('b', 'BEVEL'); b.width = r; b.segments = 5
    c = o.modifiers.new('c', 'COLLISION'); o.collision.thickness_outer = thick; o.collision.cloth_friction = friction; return o
def quilt(name, w, l, nx, ny, t, at=(0, 0, 0), warp=0.0, seed=1):
    """Two sheets joined round the edge, t apart."""
    rng = np.random.default_rng(seed); v, f, uv = [], [], []; X, Y = np.linspace(-w / 2, w / 2, nx + 1), np.linspace(-l / 2, l / 2, ny + 1); id = lambda k, i, j: k * (nx + 1) * (ny + 1) + j * (nx + 1) + i
    for k in (0, 1):
        for y in Y:
            for x in X: e = min(w / 2 - abs(x), l / 2 - abs(y)) / 0.06; h = t / 2 * min(1, e) ** 0.5 if e > 0 else 0; v.append((x + at[0], y + at[1], at[2] + ((h if k else -h) + warp * rng.normal() if e > 1e-6 else 0)))
    for j in range(ny):
        for i in range(nx): f.append((id(1, i, j), id(1, i + 1, j), id(1, i + 1, j + 1), id(1, i, j + 1))); f.append((id(0, i, j), id(0, i, j + 1), id(0, i + 1, j + 1), id(0, i + 1, j)))
    o = add(name, v, f); bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=[q for q in bm.verts if q.is_boundary], dist=1e-5); bm.to_mesh(o.data); bm.free(); return o
def cloth(o, frames=70, mass=0.25, pressure=0.0, stiff=12, bend=0.4, damp=6, self_=True, quality=8, shrink=0.0, pin=None, gap=0.006):
    m = o.modifiers.new('cloth', 'CLOTH'); s = m.settings; s.quality = quality; s.mass = mass; s.tension_stiffness = s.compression_stiffness = stiff; s.shear_stiffness = stiff * 0.5; s.bending_stiffness = bend; s.tension_damping = s.compression_damping = damp; s.bending_damping = 0.6; s.air_damping = 1.2; s.shrink_min = shrink
    if pressure: s.use_pressure = True; s.uniform_pressure_force = pressure
    if pin is not None: g = o.vertex_groups.new(name='pin'); g.add([int(i) for i in pin], 1, 'REPLACE'); s.vertex_group_mass = 'pin'
    c = m.collision_settings; c.distance_min = gap; c.collision_quality = 4; c.use_self_collision = self_; c.self_distance_min = gap; c.self_friction = 5
    sc = bpy.context.scene; sc.frame_start, sc.frame_end = 1, frames; m.point_cache.frame_start, m.point_cache.frame_end = 1, frames
    for i in range(1, frames + 1): sc.frame_set(i)
def out(o, name, hi=24000, lo=900, sub=1):
    """Kept twice: finely, and with only as many triangles as the light models can have."""
    if sub: q = o.modifiers.new('s', 'SUBSURF'); q.levels = q.render_levels = sub
    d = o.modifiers.new('d', 'DECIMATE'); keep = {}
    for k, most in (('', hi), ('l', lo)):
        d.ratio = 1.0; e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); n = sum(len(f.vertices) - 2 for f in e.data.polygons); d.ratio = min(1.0, most / n); e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); m = e.to_mesh(); m.calc_loop_triangles(); v = np.zeros(3 * len(m.vertices)); m.vertices.foreach_get('co', v); t = np.zeros(3 * len(m.loop_triangles), int); m.loop_triangles.foreach_get('vertices', t); v = v.reshape(-1, 3); keep['v' + k] = np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1).astype(np.float32); keep['t' + k] = t.reshape(-1, 3).astype(np.int32)
    np.savez_compressed(f'{HERE}/cloth/{name}.npz', **keep); v = keep['v']; print(name, len(keep['t']), '/', len(keep['tl']), 'triangles', v.min(0).round(3), v.max(0).round(3), flush=True)

JOBS = {}
def job(f): JOBS[f.__name__] = f; return f
@job
def pillow(): clear(); solid('bed', (3, 3, 0.4), (0, 0, -0.2), 0); o = quilt('p', 0.70, 0.46, 34, 24, 0.03, (0, 0, 0.12), 0.001, 3); cloth(o, 60, 0.004, 0.42, 9, 0.02, shrink=0.02, self_=False); out(o, 'pillow', 7000, 420)
@job
def duvet():
    clear(); solid('mattress', (1.62, 2.0, 0.24), (0, 0, 0.12), 0.05); o = quilt('d', 2.06, 1.60, 80, 62, 0.05, (0.02, -0.24, 0.36), 0.002, 5); cloth(o, 90, 0.006, 0.05, 7, 0.06, shrink=0.01, gap=0.006, damp=3); out(o, 'duvet', 26000, 1100)
@job
def throw():
    clear(); solid('bedding', (1.70, 2.0, 0.30), (0, 0, 0.15), 0.07); o = quilt('t', 2.0, 0.56, 92, 28, 0.012, (0.05, -0.62, 0.36), 0.003, 8); cloth(o, 80, 0.012, 0.01, 8, 0.02, shrink=-0.02, gap=0.004, damp=3); out(o, 'throw', 14000, 700)
@job
def shirt():
    # a shirt on a hanger: front and back sewn along the sides and shoulders, hung from the shoulders
    clear(); n, m = 26, 40; v, f = [], []; W = lambda s: 0.24 + 0.03 * s
    for k in (0, 1):
        for j in range(m + 1):
            s = j / m
            for i in range(n + 1): u = i / n * 2 - 1; drop = 0.055 * abs(u) ** 1.3 * (1 - s) ** 3; x = u * W(s); v.append((x, (0.035 if k else -0.035) * (1 - abs(u) ** 6), 0.80 - 0.74 * s - drop))
    q = lambda k, i, j: k * (n + 1) * (m + 1) + j * (n + 1) + i
    for j in range(m):
        for i in range(n): f += [(q(1, i, j), q(1, i, j + 1), q(1, i + 1, j + 1), q(1, i + 1, j)), (q(0, i, j), q(0, i + 1, j), q(0, i + 1, j + 1), q(0, i, j + 1))]
    o = add('shirt', v, f); bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=[p for p in bm.verts if p.is_boundary and abs(p.co.y) < 1e-4], dist=1e-4); bm.to_mesh(o.data); bm.free()
    pin = [p.index for p in o.data.vertices if p.co.z > 0.80 - 0.055 * (abs(p.co.x) / 0.24) ** 1.3 - 0.022]; w = bpy.data.objects.new('w', None); cloth(o, 70, 0.2, 0.5, 9, 0.08, shrink=-0.05, pin=pin, gap=0.004); out(o, 'shirt', 6000, 420)
@job
def towel():
    clear(); bpy.ops.mesh.primitive_cylinder_add(radius=0.012, depth=1.0, rotation=(0, math.pi / 2, 0), location=(0, 0, 1.0)); c = bpy.context.object; c.modifiers.new('c', 'COLLISION'); c.collision.thickness_outer = 0.004; c.collision.cloth_friction = 40; o = quilt('t', 0.48, 0.9, 34, 60, 0.008, (0, 0.06, 1.03), 0.001, 4); cloth(o, 75, 0.35, 0.0, 14, 0.25, gap=0.004); out(o, 'towel', 8000, 500)
if __name__ == '__main__':
    for n in sys.argv[1:] or JOBS: JOBS[n]()
