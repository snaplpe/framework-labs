"""Bake the 3D Lab's material maps in Blender (Cycles).

Every material is a procedural node graph written in real units (metres), so
ring spacing, die lines, bug holes and so on come out at life size on the parts.
Each graph is baked twice with an emission bake: once for base colour and once
for a data image (R = height, G = roughness). `pack_textures.py` then turns the
height into a normal map and packs everything as WebP for the site.

Run:  python tools/lab/bake_textures.py [name ...]      (inside Blender's Python / the bpy module)
Out:  tools/lab/out/raw/<name>_col.npy, <name>_dat.npy  (float32, linear, row 0 = bottom)

All materials are factory-new: no rust, stains, scratches or wear.
"""
import os, sys, time
import bpy
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', 'raw')
SAMPLES = 6


class Graph:
    """A thin layer over shader nodes so a material reads like arithmetic."""

    def __init__(self, tree, width, height):
        self.t = tree
        uv = tree.nodes.new('ShaderNodeTexCoord').outputs['UV']
        u, v, _ = self.sep(uv)
        self.x, self.y = self.mul(u, width), self.mul(v, height)      # metres across the baked area

    def _set(self, sock, val):
        if isinstance(val, bpy.types.NodeSocket):
            self.t.links.new(val, sock)
        elif isinstance(val, (tuple, list)):
            sock.default_value = tuple(val) + (1.0,) * (len(sock.default_value) - len(val))
        else:
            sock.default_value = val

    def math(self, op, a, b=None, c=None, clamp=False):
        n = self.t.nodes.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
        for i, val in enumerate((a, b, c)):
            if val is not None:
                self._set(n.inputs[i], val)
        return n.outputs[0]

    def add(self, a, b): return self.math('ADD', a, b)
    def sub(self, a, b): return self.math('SUBTRACT', a, b)
    def mul(self, a, b): return self.math('MULTIPLY', a, b)
    def lin(self, a, k, c=0.0): return self.math('MULTIPLY_ADD', a, k, c)        # a * k + c
    def sat(self, a): return self.math('ADD', a, 0.0, clamp=True)
    def fract(self, a): return self.math('FRACT', a)
    def hyp(self, a, b): return self.math('SQRT', self.add(self.mul(a, a), self.mul(b, b)))

    def step(self, a, lo, hi):
        """Smoothstep from lo to hi (hi may be below lo for a falling edge)."""
        n = self.t.nodes.new('ShaderNodeMapRange'); n.interpolation_type = 'SMOOTHSTEP'
        self._set(n.inputs[0], a); self._set(n.inputs[1], lo); self._set(n.inputs[2], hi)
        n.inputs[3].default_value = 0.0; n.inputs[4].default_value = 1.0
        return n.outputs[0]

    def vec(self, x, y, z=0.0):
        n = self.t.nodes.new('ShaderNodeCombineXYZ')
        for i, val in enumerate((x, y, z)):
            self._set(n.inputs[i], val)
        return n.outputs[0]

    def sep(self, v):
        n = self.t.nodes.new('ShaderNodeSeparateXYZ'); self.t.links.new(v, n.inputs[0])
        return n.outputs[0], n.outputs[1], n.outputs[2]

    def at(self, sx, sy, z=0.0):
        """Sample position: the baked plane stretched by (sx, sy), on its own noise slice z."""
        return self.vec(self.mul(self.x, sx), self.mul(self.y, sy), z)

    def noise(self, p, detail=2.0, rough=0.5, distortion=0.0):
        n = self.t.nodes.new('ShaderNodeTexNoise'); n.noise_dimensions = '3D'
        self.t.links.new(p, n.inputs['Vector'])
        n.inputs['Scale'].default_value = 1.0; n.inputs['Detail'].default_value = detail
        n.inputs['Roughness'].default_value = rough; n.inputs['Distortion'].default_value = distortion
        return n.outputs[0]

    def cells(self, p, randomness=1.0):
        """Distance to the nearest cell centre, in cell units."""
        n = self.t.nodes.new('ShaderNodeTexVoronoi'); n.voronoi_dimensions = '3D'; n.feature = 'F1'
        self.t.links.new(p, n.inputs['Vector'])
        n.inputs['Scale'].default_value = 1.0; n.inputs['Randomness'].default_value = randomness
        return n.outputs[0]

    def mix(self, f, a, b):
        n = self.t.nodes.new('ShaderNodeMix'); n.data_type = 'RGBA'; n.clamp_factor = True
        self._set(n.inputs[0], f); self._set(n.inputs[6], a); self._set(n.inputs[7], b)
        return n.outputs[2]

    def tint(self, col, k):
        """Colour times a scalar."""
        n = self.t.nodes.new('ShaderNodeMix'); n.data_type = 'RGBA'; n.blend_type = 'MULTIPLY'
        n.inputs[0].default_value = 1.0
        self._set(n.inputs[6], col)
        g = self.t.nodes.new('ShaderNodeCombineColor')
        for i in range(3):
            self._set(g.inputs[i], k)
        self.t.links.new(g.outputs[0], n.inputs[7])
        return n.outputs[2]

    def rgb(self, r, g, b):
        n = self.t.nodes.new('ShaderNodeCombineColor')
        for i, val in enumerate((r, g, b)):
            self._set(n.inputs[i], val)
        return n.outputs[0]


def srgb(r, g, b):
    f = lambda c: (c / 255 / 12.92) if c / 255 <= 0.04045 else ((c / 255 + 0.055) / 1.055) ** 2.4
    return (f(r), f(g), f(b))


# ---------------------------------------------------------------- materials
# Each returns (colour, height 0..1, roughness 0..1).

def steel(g):
    """Hot-rolled structural steel straight from the mill: tight dark mill scale, faint rolling streaks."""
    cloud = g.noise(g.at(1.6, 5.0, 0.0), 4, 0.6)
    patch = g.noise(g.at(22, 45, 2.0), 4, 0.65)                                      # fine mottling in the scale
    streak = g.noise(g.at(1.1, 85, 3.1), 2)
    band = g.noise(g.at(0.35, 22, 7.7), 2)
    fine = g.noise(g.at(380, 380, 1.3), 2)
    heat = g.step(g.noise(g.at(0.9, 6.0, 11.0), 2), 0.50, 0.72)
    pit = g.mul(g.step(g.cells(g.at(520, 520, 0.0)), 0.22, 0.05), g.step(g.noise(g.at(30, 30, 4.0), 1), 0.58, 0.68))
    tone = g.add(g.add(g.lin(cloud, 0.22), g.lin(patch, 0.30)), g.add(g.lin(streak, 0.26), g.lin(band, 0.22)))
    col = g.mix(g.sat(g.lin(tone, 1.6, -0.3)), srgb(50, 55, 63), srgb(88, 95, 106))
    col = g.mix(g.mul(heat, 0.35), col, srgb(74, 70, 80))           # the violet-brown cast mill scale gets where it ran hotter
    col = g.tint(col, g.lin(pit, -0.4, 1.0))
    col = g.tint(col, g.lin(fine, 0.2, 0.9))
    rough = g.sat(g.add(g.add(0.34, g.lin(streak, 0.16)), g.add(g.add(g.lin(cloud, 0.06), g.lin(patch, 0.14)), g.lin(pit, 0.2))))
    height = g.sat(g.add(g.add(0.5, g.lin(streak, 0.22, -0.11)), g.add(g.add(g.lin(fine, 0.2, -0.1), g.lin(patch, 0.2, -0.1)), g.lin(pit, -0.45))))
    return col, height, rough


def aluminium(g):
    """Mill-finish 6061 extrusion: bright silver with fine die lines running the length."""
    lines = g.noise(g.at(2.5, 620, 0.0), 1)
    wide = g.noise(g.at(0.7, 95, 5.0), 2)
    cloud = g.noise(g.at(1.4, 7, 9.0), 2)
    k = g.add(g.add(0.90, g.lin(lines, 0.09)), g.add(g.lin(wide, 0.05), g.lin(cloud, 0.04, -0.02)))
    col = g.tint(g.rgb(0.80, 0.815, 0.835), k)
    rough = g.sat(g.add(g.add(0.25, g.lin(lines, 0.15)), g.lin(wide, 0.07)))
    height = g.sat(g.add(g.add(0.5, g.lin(lines, 0.6, -0.3)), g.lin(wide, 0.36, -0.18)))
    return col, height, rough


def _rings(g, r, spacing, warp):
    """Growth rings: slow fade into dark latewood, then a sharp return to pale earlywood."""
    t = g.fract(g.add(g.math('DIVIDE', r, spacing), warp))
    return g.mul(g.step(t, 0.50, 0.93), g.step(t, 1.0, 0.955))


KNOTS = [(0.66, 0.205, 0.011), (1.86, 0.075, 0.008), (2.52, 0.235, 0.009), (1.20, 0.520, 0.013), (2.30, 0.440, 0.009)]


def timber(g):
    """Planed softwood (spruce/pine, C24), flat-sawn: cathedral grain, a few small tight knots.

    The image is the board unwrapped: top face 0-0.30 m, an edge, bottom face 0.35-0.65 m, the other edge.
    The top face is the side nearer the pith, so its cathedrals are broader than the bottom's.
    """
    under = g.step(g.y, 0.2995, 0.3005)                                                # 0 on the top face, 1 from the first arris on
    wander = g.lin(g.noise(g.at(0.6, 0.0, 0.0), 2), 0.14, -0.07)                       # the pith wanders along the board
    cy = g.add(g.add(0.135, g.mul(under, 0.385)), g.add(wander, g.lin(g.math('SINE', g.mul(g.x, 1.3)), 0.03)))
    r = g.hyp(g.sub(g.y, cy), g.add(0.060, g.mul(under, 0.050)))                       # 60 mm below the top face, 110 mm above the bottom one
    uneven = g.lin(g.noise(g.vec(g.mul(r, 55), 0.0, 9.0), 2), 2.4)                     # good and bad growing years
    warp = g.add(g.add(g.lin(g.noise(g.at(0.9, 3.5, 2.0), 3), 4.0), g.lin(g.noise(g.at(7, 26, 3.0), 2), 0.6)), uneven)
    core = None
    for i, (kx, ky, kr) in enumerate(KNOTS):
        dx, dy = g.sub(g.x, kx), g.sub(g.y, ky)
        far = g.hyp(g.mul(dx, 0.42), dy)                                                # grain flows around the knot, stretched along the board
        warp = g.add(warp, g.lin(g.math('EXPONENT', g.lin(g.math('POWER', g.math('DIVIDE', far, kr * 2.6), 2.0), -1.0)), 7.0))
        d = g.add(g.hyp(dx, dy), g.lin(g.noise(g.at(60, 60, 20.0 + i), 1), kr * 0.5, -kr * 0.25))
        k = g.step(d, kr * 1.12, kr * 0.82)
        core = k if core is None else g.math('MAXIMUM', core, k)
    late = _rings(g, r, 0.0050, warp)
    fibre = g.noise(g.at(9, 520, 4.0), 2)
    fleck = g.step(g.noise(g.at(45, 900, 5.0), 1), 0.66, 0.76)                         # short resin canals
    tone = g.noise(g.at(0.7, 2.6, 6.0), 3)
    col = g.mix(g.mul(late, 0.92), srgb(233, 209, 166), srgb(190, 146, 92))
    col = g.tint(col, g.add(g.add(g.lin(tone, 0.16, 0.92), g.lin(fibre, 0.10, -0.05)), g.lin(fleck, -0.06)))
    knot_rings = g.step(g.math('SINE', g.mul(g.noise(g.at(55, 55, 30.0), 2), 40.0)), -0.2, 0.6)
    col = g.mix(core, col, g.mix(g.mul(knot_rings, 0.5), srgb(126, 78, 40), srgb(88, 52, 28)))
    rough = g.sat(g.add(g.add(0.60, g.lin(late, -0.10)), g.add(g.lin(fibre, 0.10), g.lin(core, -0.12))))
    height = g.sat(g.add(g.add(0.42, g.lin(late, 0.30)), g.add(g.add(g.lin(fibre, 0.22, -0.11), g.lin(fleck, -0.1)), g.lin(core, 0.12))))
    return col, height, rough


def timber_end(g):
    """Sawn end grain: ring arcs around the pith, darker and rougher than the face."""
    r = g.hyp(g.sub(g.x, 0.118), g.add(g.y, 0.060))
    warp = g.add(g.lin(g.noise(g.at(14, 14, 2.0), 3), 2.2), g.lin(g.noise(g.at(80, 80, 3.0), 2), 0.5))
    late = _rings(g, r, 0.0052, warp)
    saw = g.noise(g.vec(g.add(g.mul(g.x, 30), g.mul(g.y, 260)), g.mul(g.y, 60), 5.0), 2)     # faint slanted saw marks
    grain = g.noise(g.at(900, 900, 7.0), 1)
    col = g.mix(g.mul(late, 0.95), srgb(214, 181, 132), srgb(158, 110, 64))
    col = g.tint(col, g.add(g.lin(saw, 0.14, 0.90), g.lin(grain, 0.10, -0.05)))
    rough = g.sat(g.add(0.80, g.lin(saw, 0.12)))
    height = g.sat(g.add(g.add(0.45, g.lin(late, 0.2)), g.add(g.lin(saw, 0.3, -0.15), g.lin(grain, 0.2, -0.1))))
    return col, height, rough


def plywood(g):
    """Sanded birch face veneer, rotary cut: pale, with a soft irregular flame figure and fine pores."""
    warp = g.add(g.lin(g.noise(g.at(0.30, 0.9, 0.0), 4, 0.6), 0.60, -0.30), g.lin(g.noise(g.at(2.2, 7, 3.0), 2), 0.05))
    t = g.fract(g.math('DIVIDE', g.add(g.y, warp), 0.085))
    strength = g.step(g.noise(g.at(0.5, 1.6, 12.0), 3), 0.30, 0.70)                  # the figure comes and goes across the sheet
    band = g.mul(g.add(g.mul(g.step(t, 0.45, 0.93), g.step(t, 1.0, 0.94)), g.lin(g.step(t, 0.2, 0.0), 0.3)), g.lin(strength, 0.8, 0.2))
    pores = g.step(g.noise(g.at(38, 420, 6.0), 1), 0.63, 0.72)
    shimmer = g.noise(g.at(2.6, 55, 8.0), 2)
    tone = g.noise(g.at(0.5, 0.9, 10.0), 3)
    col = g.mix(g.mul(band, 0.30), srgb(232, 211, 172), srgb(200, 168, 120))
    col = g.tint(col, g.add(g.add(g.lin(shimmer, 0.10, 0.92), g.lin(tone, 0.12, -0.06)), g.lin(pores, -0.10)))
    rough = g.sat(g.add(0.52, g.add(g.lin(band, 0.07), g.lin(pores, 0.12))))
    height = g.sat(g.add(g.add(0.5, g.lin(band, -0.12)), g.add(g.lin(pores, -0.3), g.lin(shimmer, 0.18, -0.09))))
    return col, height, rough


def plywood_edge(g):
    """The cut edge of 18 mm birch ply: 13 plies, alternating long grain and end grain, with glue lines."""
    f = g.mul(g.y, 13 / 0.018)
    t = g.fract(f)
    cross = g.step(g.math('PINGPONG', g.mul(f, 0.5), 0.5), 0.24, 0.26)                 # every other ply shows end grain
    glue = g.step(g.math('MINIMUM', t, g.sub(1.0, t)), 0.13, 0.03)
    long_grain = g.noise(g.at(18, 1500, 0.0), 2)
    end_grain = g.noise(g.at(330, 2600, 4.0), 1)
    col = g.mix(cross, g.tint(g.rgb(*srgb(226, 199, 152)), g.lin(long_grain, 0.14, 0.93)), g.tint(g.rgb(*srgb(176, 137, 88)), g.lin(end_grain, 0.30, 0.85)))
    col = g.mix(g.mul(glue, 0.85), col, srgb(92, 62, 36))
    rough = g.sat(g.add(0.72, g.lin(cross, 0.14)))
    height = g.sat(g.add(g.add(0.55, g.lin(glue, -0.35)), g.add(g.lin(cross, -0.08), g.lin(end_grain, 0.16, -0.08))))
    return col, height, rough


def drywall(g):
    """Plasterboard paper. Lower half of the image is the ivory face paper, upper half the grey-brown back paper."""
    back = g.step(g.y, 1.199, 1.201)
    fibre = g.noise(g.at(26, 150, 0.0), 2)
    felt = g.noise(g.at(120, 120, 2.0), 2)
    blotch = g.noise(g.at(1.4, 1.4, 4.0), 3)
    k = g.add(g.add(g.lin(fibre, 0.05, 0.955), g.lin(blotch, 0.05, -0.025)), g.lin(felt, 0.03, -0.015))
    kb = g.add(g.add(g.lin(fibre, 0.14, 0.89), g.lin(blotch, 0.08, -0.04)), g.lin(felt, 0.07, -0.035))
    col = g.mix(back, g.tint(g.rgb(*srgb(229, 226, 215)), k), g.tint(g.rgb(*srgb(176, 163, 142)), kb))
    rough = g.sat(g.add(0.88, g.lin(felt, 0.08)))
    height = g.sat(g.add(g.add(0.5, g.lin(fibre, 0.3, -0.15)), g.lin(felt, 0.4, -0.2)))
    return col, height, rough


def drywall_core(g):
    """A cut end of the board: chalky white gypsum between the two papers."""
    pores = g.step(g.cells(g.at(700, 700, 0.0)), 0.30, 0.12)
    grain = g.noise(g.at(500, 500, 3.0), 2)
    top = g.step(g.y, 0.0125 - 0.0011, 0.0125 - 0.0006)
    bottom = g.step(g.y, 0.0011, 0.0006)
    col = g.tint(g.rgb(*srgb(238, 237, 232)), g.add(g.lin(grain, 0.08, 0.93), g.lin(pores, -0.07)))
    col = g.mix(top, col, srgb(226, 223, 212))
    col = g.mix(bottom, col, srgb(170, 157, 136))
    rough = g.sat(g.add(0.95, g.lin(grain, 0.05)))
    height = g.sat(g.add(g.add(0.6, g.lin(pores, -0.4)), g.lin(grain, 0.3, -0.15)))
    return col, height, rough


def concrete(g):
    """Fresh precast concrete off a steel form: light grey, soft clouding, sand grain and bug holes."""
    cloud = g.noise(g.at(3.0, 3.0, 0.0), 5, 0.6)
    blot = g.step(g.noise(g.at(7, 7, 2.0), 3), 0.38, 0.66)                              # where the paste dried lighter or darker
    mottle = g.noise(g.at(26, 26, 5.0), 3)
    sand = g.noise(g.at(470, 470, 9.0), 1)
    fleck = g.step(g.noise(g.at(230, 230, 12.0), 1), 0.64, 0.72)                         # aggregate showing through the paste
    pin = g.mul(g.step(g.cells(g.at(130, 130, 4.0)), 0.11, 0.06), g.step(g.noise(g.at(16, 16, 6.0), 2), 0.47, 0.55))
    small = g.mul(g.step(g.cells(g.at(60, 60, 0.0)), 0.095, 0.05), g.step(g.noise(g.at(9, 9, 3.0), 2), 0.46, 0.54))
    large = g.mul(g.step(g.cells(g.at(15, 15, 7.0)), 0.065, 0.04), g.step(g.noise(g.at(4, 4, 8.0), 2), 0.44, 0.52))
    hole = g.math('MAXIMUM', g.math('MAXIMUM', small, large), pin)
    k = g.add(g.add(g.lin(cloud, 0.42, 0.79), g.lin(blot, 0.09, -0.045)), g.add(g.add(g.lin(mottle, 0.14, -0.07), g.lin(sand, 0.10, -0.05)), g.lin(fleck, -0.07)))
    col = g.tint(g.mix(blot, srgb(158, 157, 153), srgb(174, 172, 165)), k)
    col = g.mix(g.mul(hole, 0.85), col, srgb(58, 58, 56))
    rough = g.sat(g.add(g.add(0.84, g.lin(mottle, 0.10)), g.lin(hole, 0.06)))
    height = g.sat(g.add(g.add(0.62, g.lin(mottle, 0.16, -0.08)), g.add(g.add(g.lin(sand, 0.12, -0.06), g.lin(cloud, 0.1, -0.05)), g.lin(hole, -0.6))))
    return col, height, rough


# name: (graph, metres wide, metres high, pixels wide, pixels high)
TEXTURES = {
    'steel': (steel, 3.0, 0.6, 2048, 512),
    'aluminium': (aluminium, 3.0, 0.3, 2048, 512),
    'timber': (timber, 3.0, 0.7, 2048, 1024),
    'timber_end': (timber_end, 0.30, 0.05, 1200, 200),
    'plywood': (plywood, 2.4, 1.2, 2048, 1024),
    'plywood_edge': (plywood_edge, 2.4, 0.018, 2048, 32),
    'drywall': (drywall, 2.4, 2.4, 1024, 1024),
    'drywall_core': (drywall_core, 1.2, 0.0125, 1024, 16),
    'concrete': (concrete, 1.0, 1.0, 1024, 1024),
}


def bake(name, scale=1.0):
    fn, w_m, h_m, w, h = TEXTURES[name]
    w, h = max(8, int(w * scale)), max(8, int(h * scale))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'; scene.cycles.samples = SAMPLES; scene.cycles.use_denoising = False
    scene.render.threads_mode = 'AUTO'
    scene.render.bake.margin = 0; scene.render.bake.use_clear = True
    bpy.ops.mesh.primitive_plane_add(size=2)
    obj = bpy.context.active_object
    mat = bpy.data.materials.new(name); mat.use_nodes = True
    tree = mat.node_tree; tree.nodes.clear()
    obj.data.materials.append(mat)
    g = Graph(tree, w_m, h_m)
    col, height, rough = fn(g)
    emit = tree.nodes.new('ShaderNodeEmission')
    out = tree.nodes.new('ShaderNodeOutputMaterial'); tree.links.new(emit.outputs[0], out.inputs['Surface'])
    target = tree.nodes.new('ShaderNodeTexImage')
    for n in tree.nodes:
        n.select = False
    target.select = True; tree.nodes.active = target
    os.makedirs(OUT, exist_ok=True)
    for tag, sock in (('col', col), ('dat', g.rgb(height, rough, 0.0))):
        for l in list(emit.inputs['Color'].links):
            tree.links.remove(l)
        tree.links.new(sock, emit.inputs['Color'])
        img = bpy.data.images.new(f'{name}_{tag}', w, h, alpha=False, float_buffer=True, is_data=True)
        target.image = img
        t0 = time.time()
        bpy.ops.object.bake(type='EMIT')
        px = np.empty(w * h * 4, dtype=np.float32); img.pixels.foreach_get(px)
        np.save(os.path.join(OUT, f'{name}_{tag}.npy'), px.reshape(h, w, 4)[:, :, :3])
        print(f'baked {name}_{tag} {w}x{h} in {time.time() - t0:.1f}s', flush=True)
        bpy.data.images.remove(img)


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('-')]
    scale = 1.0
    for a in sys.argv[1:]:
        if a.startswith('--scale='):
            scale = float(a.split('=')[1])
    for name in (args or list(TEXTURES)):
        bake(name, scale)
