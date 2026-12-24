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
import math, os, sys, time
import bpy
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', next((a.split('=')[1] for a in sys.argv if a.startswith('--to=')), 'raw'))
SAMPLES = next((int(a.split('=')[1]) for a in sys.argv if a.startswith('--samples=')), 6)


class Graph:
    """A thin layer over shader nodes so a material reads like arithmetic."""

    def __init__(self, tree, width, height):
        self.t = tree
        uv = tree.nodes.new('ShaderNodeTexCoord').outputs['UV']
        u, v, _ = self.sep(uv)
        self.x, self.y = self.mul(u, width), self.mul(v, height)      # metres across the baked area
        self.u, self.v, self.w, self.h = u, v, width, height
        # for maps that wrap once round a bar: the height of the image bent into a circle, so noise sampled there has no seam
        ang = self.mul(v, 2 * math.pi)
        self.ca, self.sa = self.math('COSINE', ang), self.math('SINE', ang)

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

    def ring(self, sx, k, z=0.0):
        """Like `at`, for a map that wraps once round a bar: k is the noise scale per metre of circumference."""
        r = self.h / (2 * math.pi) * k
        return self.vec(self.lin(self.x, sx, 31.7 * z), self.mul(self.ca, r), self.mul(self.sa, r))

    def abs(self, a): return self.math('ABSOLUTE', a)
    def floor(self, a): return self.math('FLOOR', a)
    def gt(self, a, b): return self.math('GREATER_THAN', a, b)
    def max(self, a, b): return self.math('MAXIMUM', a, b)
    def min(self, a, b): return self.math('MINIMUM', a, b)
    def div(self, a, b): return self.math('DIVIDE', a, b)

    def cellrand(self, p, randomness=1.0):
        """Two random numbers per Voronoi cell, and the distance to the cell centre."""
        n = self.t.nodes.new('ShaderNodeTexVoronoi'); n.voronoi_dimensions = '3D'; n.feature = 'F1'
        self.t.links.new(p, n.inputs['Vector'])
        n.inputs['Scale'].default_value = 1.0; n.inputs['Randomness'].default_value = randomness
        c = self.t.nodes.new('ShaderNodeSeparateColor'); self.t.links.new(n.outputs['Color'], c.inputs[0])
        return c.outputs[0], c.outputs[1], n.outputs['Distance']

    def edge(self, p, randomness=1.0):
        """Distance to the nearest Voronoi cell boundary."""
        n = self.t.nodes.new('ShaderNodeTexVoronoi'); n.voronoi_dimensions = '3D'; n.feature = 'DISTANCE_TO_EDGE'
        self.t.links.new(p, n.inputs['Vector'])
        n.inputs['Scale'].default_value = 1.0; n.inputs['Randomness'].default_value = randomness
        return n.outputs['Distance']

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
    k = g.add(g.add(g.lin(cloud, 0.24, 0.88), g.lin(blot, 0.06, -0.03)), g.add(g.add(g.lin(mottle, 0.16, -0.08), g.lin(sand, 0.14, -0.07)), g.lin(fleck, -0.09)))
    col = g.tint(g.mix(blot, srgb(158, 157, 153), srgb(174, 172, 165)), k)
    col = g.mix(g.mul(hole, 0.85), col, srgb(58, 58, 56))
    rough = g.sat(g.add(g.add(0.84, g.lin(mottle, 0.10)), g.lin(hole, 0.06)))
    height = g.sat(g.add(g.add(0.62, g.lin(mottle, 0.16, -0.08)), g.add(g.add(g.lin(sand, 0.12, -0.06), g.lin(cloud, 0.1, -0.05)), g.lin(hole, -0.6))))
    return col, height, rough

# ---------------------------------------------------------------- materials for the structural catalogue

def galv(g):
    """Hot-dip galvanised steel: bright zinc with a small crystalline spangle."""
    r1, r2, d = g.cellrand(g.at(170, 170, 0.0))
    r3, _, _ = g.cellrand(g.at(60, 60, 4.0))
    seam = g.step(g.edge(g.at(170, 170, 0.0)), 0.05, 0.0)
    feather = g.noise(g.vec(g.lin(g.x, 700, 0.0), g.add(g.mul(g.y, 700), g.mul(r2, 40)), g.mul(r1, 9.0)), 2)     # each crystal has its own sheen
    cloud = g.noise(g.at(2.0, 2.0, 7.0), 3)
    k = g.add(g.add(g.lin(r1, 0.10, 0.80), g.lin(r3, 0.04, -0.02)), g.add(g.lin(feather, 0.07, -0.035), g.lin(cloud, 0.06, -0.03)))
    col = g.tint(g.rgb(0.76, 0.79, 0.81), g.add(k, g.lin(seam, -0.05)))
    rough = g.sat(g.add(g.add(0.30, g.lin(r2, 0.16)), g.lin(feather, 0.10)))
    height = g.sat(g.add(g.add(0.5, g.lin(r1, 0.16, -0.08)), g.add(g.lin(seam, -0.2), g.lin(feather, 0.14, -0.07))))
    return col, height, rough


def stainless(g):
    """Brushed stainless steel: fine straight polishing lines along the tube."""
    fine = g.noise(g.at(3.0, 1500, 0.0), 1)
    line = g.noise(g.at(1.0, 420, 3.0), 2)
    wide = g.noise(g.at(0.5, 60, 6.0), 2)
    k = g.add(g.add(0.90, g.lin(fine, 0.10, -0.05)), g.add(g.lin(line, 0.10, -0.05), g.lin(wide, 0.05, -0.025)))
    col = g.tint(g.rgb(0.79, 0.795, 0.80), k)
    rough = g.sat(g.add(g.add(0.24, g.lin(fine, 0.12)), g.lin(line, 0.10)))
    height = g.sat(g.add(g.add(0.5, g.lin(fine, 0.5, -0.25)), g.lin(line, 0.4, -0.2)))
    return col, height, rough


def castiron(g):
    """Grey cast iron as it leaves the sand mould: dark, matt, finely pebbled."""
    grain = g.noise(g.at(520, 520, 0.0), 2)
    pebble = g.cells(g.at(260, 260, 3.0))
    lump = g.noise(g.at(38, 38, 5.0), 3)
    cloud = g.noise(g.at(2.5, 4.0, 8.0), 4, 0.6)
    pit = g.mul(g.step(g.cells(g.at(90, 90, 11.0)), 0.16, 0.06), g.step(g.noise(g.at(12, 12, 13.0), 2), 0.52, 0.62))
    k = g.add(g.add(g.lin(cloud, 0.34, 0.80), g.lin(lump, 0.16, -0.08)), g.add(g.lin(grain, 0.16, -0.08), g.lin(pebble, 0.14, -0.05)))
    col = g.tint(g.rgb(*srgb(78, 80, 84)), k)
    col = g.tint(col, g.lin(pit, -0.45, 1.0))
    rough = g.sat(g.add(g.add(0.70, g.lin(grain, 0.14)), g.lin(lump, 0.08)))
    height = g.sat(g.add(g.add(0.45, g.lin(pebble, 0.35)), g.add(g.add(g.lin(grain, 0.2, -0.1), g.lin(lump, 0.3, -0.15)), g.lin(pit, -0.4))))
    return col, height, rough


def rebar(g):
    """Ribbed reinforcing bar, unrolled: two longitudinal ribs and rows of slanted crescent ribs between them."""
    side = g.math('SIGN', g.sa)
    between = g.step(g.abs(g.sa), 0.22, 0.62)                                              # 0 at the longitudinal ribs, 1 between them
    long_rib = g.step(g.abs(g.sa), 0.20, 0.07)
    t = g.fract(g.add(g.div(g.x, 0.010), g.mul(g.mul(g.ca, side), 0.30)))                 # 10 mm pitch, slanted, mirrored on the other half
    cres = g.mul(g.step(g.abs(g.sub(t, 0.5)), 0.24, 0.10), between)
    rib = g.max(long_rib, cres)
    scale = g.noise(g.ring(60, 60, 0.0), 3)
    fine = g.noise(g.ring(700, 700, 2.0), 1)
    streak = g.noise(g.ring(2.0, 12, 5.0), 2)
    k = g.add(g.add(g.lin(scale, 0.30, 0.78), g.lin(fine, 0.14, -0.07)), g.add(g.lin(streak, 0.16, -0.08), g.lin(rib, 0.10)))
    col = g.tint(g.rgb(*srgb(66, 71, 80)), k)
    rough = g.sat(g.add(g.add(0.42, g.lin(scale, 0.16)), g.lin(rib, -0.08)))
    height = g.sat(g.add(g.add(0.12, g.lin(rib, 0.78)), g.add(g.lin(scale, 0.08, -0.04), g.lin(fine, 0.04, -0.02))))
    return col, height, rough


def checker(g):
    """Raised-pattern steel floor plate: lens-shaped bars at alternating 45 degrees, on mill-scale steel."""
    p = 1 / 32
    fx, fy = g.div(g.x, p), g.div(g.y, p)
    cx, cy = g.sub(g.fract(fx), 0.5), g.sub(g.fract(fy), 0.5)
    odd = g.mul(g.fract(g.mul(g.add(g.floor(fx), g.floor(fy)), 0.5)), 2.0)
    sgn = g.lin(odd, 2.0, -1.0)
    a = g.mul(g.add(cx, g.mul(sgn, cy)), 0.7071)
    b = g.mul(g.sub(cx, g.mul(sgn, cy)), 0.7071)
    e = g.add(g.math('POWER', g.div(a, 0.43), 2.0), g.math('POWER', g.div(b, 0.105), 2.0))
    bar = g.step(e, 1.0, 0.35)
    cloud = g.noise(g.at(2.2, 2.2, 0.0), 4, 0.6)
    patch = g.noise(g.at(30, 30, 2.0), 4, 0.65)
    fine = g.noise(g.at(380, 380, 1.3), 2)
    col = g.mix(g.sat(g.lin(g.add(g.lin(cloud, 0.4), g.lin(patch, 0.45)), 1.6, -0.25)), srgb(52, 57, 65), srgb(90, 97, 108))
    col = g.mix(g.mul(bar, 0.5), col, srgb(120, 127, 137))                                  # the tops of the bars are rolled a little brighter
    col = g.tint(col, g.lin(fine, 0.2, 0.9))
    rough = g.sat(g.add(g.add(0.40, g.lin(patch, 0.14)), g.lin(bar, -0.10)))
    height = g.sat(g.add(g.add(0.10, g.lin(bar, 0.80)), g.add(g.lin(fine, 0.03, -0.015), g.lin(patch, 0.04, -0.02))))
    return col, height, rough


def gfrp(g):
    """Pultruded glass-fibre profile: pale grey resin, a swirled surface veil and faint roving lines along the length."""
    veil = g.noise(g.at(160, 160, 0.0), 3, 0.6, 2.5)
    swirl = g.noise(g.at(45, 45, 3.0), 2, 0.5, 4.0)
    roving = g.noise(g.at(0.6, 260, 6.0), 2)
    band = g.noise(g.at(0.25, 14, 9.0), 2)
    k = g.add(g.add(g.lin(veil, 0.07, 0.93), g.lin(swirl, 0.06, -0.03)), g.add(g.lin(roving, 0.07, -0.035), g.lin(band, 0.06, -0.03)))
    col = g.tint(g.rgb(*srgb(186, 190, 180)), k)
    rough = g.sat(g.add(g.add(0.42, g.lin(veil, 0.12)), g.lin(roving, 0.06)))
    height = g.sat(g.add(g.add(0.5, g.lin(roving, 0.4, -0.2)), g.lin(veil, 0.3, -0.15)))
    return col, height, rough


def cfrp(g):
    """2 x 2 twill carbon cloth under clear resin. Tiles exactly: 256 tows along, 96 round."""
    fu, fv = g.mul(g.u, 256), g.mul(g.v, 96)
    over = g.gt(g.math('MODULO', g.add(g.add(g.floor(fu), g.floor(fv)), 0.5), 4.0), 2.0)       # 1 where the lengthwise tow is on top
    across_len = g.math('SINE', g.mul(g.fract(fv), math.pi))                                   # crown of a lengthwise tow
    across_hoop = g.math('SINE', g.mul(g.fract(fu), math.pi))
    crown = g.mix(over, g.rgb(across_hoop, across_hoop, across_hoop), g.rgb(across_len, across_len, across_len))
    crown = g.sep(crown)[0]
    fibre = g.mix(over, g.rgb(*[g.noise(g.vec(g.mul(fu, 14), g.mul(fv, 0.7), 0.0), 1)] * 3), g.rgb(*[g.noise(g.vec(g.mul(fu, 0.7), g.mul(fv, 14), 3.0), 1)] * 3))
    fibre = g.sep(fibre)[0]
    shade = g.add(g.lin(crown, 0.9, 0.25), g.lin(fibre, 0.5, -0.25))
    col = g.mix(over, g.tint(g.rgb(*srgb(30, 31, 34)), shade), g.tint(g.rgb(*srgb(54, 56, 61)), shade))
    rough = g.sat(g.add(0.16, g.lin(fibre, 0.08)))
    height = g.sat(g.add(0.35, g.lin(crown, 0.4)))
    return col, height, rough


def pvc(g):
    """PVC-U drain pipe: smooth terracotta-brown, with barely visible extrusion lines."""
    lines = g.noise(g.at(0.8, 300, 0.0), 2)
    cloud = g.noise(g.at(1.5, 6, 4.0), 3)
    k = g.add(g.lin(lines, 0.05, 0.955), g.lin(cloud, 0.05, -0.025))
    col = g.tint(g.rgb(*srgb(176, 96, 50)), k)
    rough = g.sat(g.add(0.34, g.lin(lines, 0.08)))
    height = g.sat(g.add(0.5, g.lin(lines, 0.5, -0.25)))
    return col, height, rough


def precast(g):
    """Factory precast concrete off a steel mould: pale, dense and even, with fine sand grain and a few pinholes."""
    cloud = g.noise(g.at(1.6, 1.6, 0.0), 5, 0.6)
    drift = g.noise(g.at(0.5, 3.5, 2.0), 3)                                              # faint streaks left by the mould oil
    mottle = g.noise(g.at(30, 30, 5.0), 3)
    sand = g.noise(g.at(520, 520, 9.0), 1)
    fleck = g.step(g.noise(g.at(260, 260, 12.0), 1), 0.66, 0.74)
    pin = g.mul(g.step(g.cells(g.at(150, 150, 4.0)), 0.10, 0.05), g.step(g.noise(g.at(14, 14, 6.0), 2), 0.52, 0.60))
    small = g.mul(g.step(g.cells(g.at(55, 55, 0.0)), 0.08, 0.04), g.step(g.noise(g.at(6, 6, 3.0), 2), 0.56, 0.64))
    hole = g.max(small, pin)
    k = g.add(g.add(g.lin(cloud, 0.30, 0.85), g.lin(drift, 0.08, -0.04)), g.add(g.add(g.lin(mottle, 0.10, -0.05), g.lin(sand, 0.08, -0.04)), g.lin(fleck, -0.05)))
    col = g.tint(g.rgb(*srgb(181, 180, 174)), k)
    col = g.mix(g.mul(hole, 0.85), col, srgb(70, 70, 68))
    rough = g.sat(g.add(g.add(0.78, g.lin(mottle, 0.10)), g.lin(hole, 0.08)))
    height = g.sat(g.add(g.add(0.62, g.lin(mottle, 0.10, -0.05)), g.add(g.lin(sand, 0.10, -0.05), g.lin(hole, -0.6))))
    return col, height, rough


def sandstone(g):
    """Sawn buff sandstone: a sugary, speckled grain, soft clouding, only a hint of bedding and the odd iron spot."""
    wav = g.lin(g.noise(g.at(0.9, 1.2, 0.0), 3), 0.10, -0.05)
    bed = g.noise(g.vec(g.mul(g.x, 0.7), g.mul(g.add(g.y, wav), 30), 2.0), 3, 0.6)
    cloud = g.noise(g.at(3.5, 3.5, 4.0), 4, 0.65)
    mottle = g.noise(g.at(34, 34, 5.0), 3, 0.6)
    iron = g.mul(g.step(g.cells(g.at(22, 22, 6.0)), 0.20, 0.04), g.step(g.noise(g.at(3, 3, 8.0), 2), 0.52, 0.62))
    grain = g.noise(g.at(900, 900, 9.0), 1)
    speck = g.step(g.noise(g.at(420, 420, 11.0), 1), 0.68, 0.76)
    mica = g.step(g.noise(g.at(600, 600, 15.0), 1), 0.76, 0.80)
    saw = g.noise(g.vec(g.add(g.mul(g.x, 160), g.mul(g.y, 60)), g.mul(g.y, 3), 13.0), 1)
    col = g.mix(g.sat(g.lin(g.add(g.add(g.lin(cloud, 0.55), g.lin(mottle, 0.30)), g.lin(bed, 0.22)), 1.5, -0.3)), srgb(214, 192, 150), srgb(188, 160, 114))
    col = g.mix(g.mul(iron, 0.5), col, srgb(170, 116, 70))
    col = g.tint(col, g.add(g.add(g.lin(grain, 0.16, 0.92), g.lin(speck, -0.10)), g.add(g.lin(mica, 0.10), g.lin(saw, 0.04, -0.02))))
    rough = g.sat(g.add(g.add(0.88, g.lin(grain, 0.08)), g.lin(mica, -0.3)))
    height = g.sat(g.add(g.add(0.5, g.lin(grain, 0.4, -0.2)), g.add(g.add(g.lin(mottle, 0.2, -0.1), g.lin(speck, -0.15)), g.lin(saw, 0.16, -0.08))))
    return col, height, rough


def oak(g):
    """Fresh-sawn European oak: straight open grain, long pores, and the pale ray flecks oak is known for."""
    warp = g.add(g.lin(g.noise(g.at(0.5, 2.2, 0.0), 3), 0.050, -0.025), g.lin(g.noise(g.at(5, 30, 2.0), 2), 0.004))
    t = g.fract(g.div(g.add(g.y, warp), 0.0036))
    late = g.mul(g.step(t, 0.35, 0.90), g.step(t, 1.0, 0.94))
    pore = g.mul(g.step(g.noise(g.at(26, 900, 4.0), 1), 0.60, 0.72), g.step(t, 0.35, 0.05))        # big earlywood vessels, drawn out along the grain
    ray = g.mul(g.step(g.noise(g.at(55, 520, 6.0), 1), 0.70, 0.78), g.step(g.noise(g.at(1.2, 5, 7.0), 3), 0.40, 0.60))
    fibre = g.noise(g.at(8, 420, 8.0), 2)
    tone = g.noise(g.at(0.6, 2.4, 10.0), 3)
    band = g.noise(g.at(0.25, 9, 12.0), 3, 0.6)                                           # broad darker and paler streaks from board to board of growth
    col = g.mix(g.sat(g.add(g.mul(late, 0.9), g.lin(band, 0.5, -0.25))), srgb(208, 172, 118), srgb(150, 106, 60))
    col = g.mix(g.mul(pore, 0.8), col, srgb(92, 62, 36))
    col = g.mix(g.mul(ray, 0.7), col, srgb(232, 208, 158))
    col = g.tint(col, g.add(g.lin(tone, 0.24, 0.88), g.lin(fibre, 0.14, -0.07)))
    rough = g.sat(g.add(g.add(0.62, g.lin(pore, 0.16)), g.add(g.lin(fibre, 0.08), g.lin(ray, -0.12))))
    height = g.sat(g.add(g.add(0.5, g.lin(late, 0.12)), g.add(g.add(g.lin(pore, -0.4), g.lin(fibre, 0.2, -0.1)), g.lin(ray, 0.06))))
    return col, height, rough


def _end(g, cx, cy, spacing, pale, dark, rays=0.0):
    """End grain around a pith at (cx, cy): growth rings, slanted saw marks, and for oak the rays crossing them."""
    dx, dy = g.sub(g.x, cx), g.sub(g.y, cy)
    r = g.hyp(dx, dy)
    warp = g.add(g.lin(g.noise(g.at(14, 14, 2.0), 3), 2.2), g.lin(g.noise(g.at(80, 80, 3.0), 2), 0.5))
    uneven = g.lin(g.noise(g.vec(g.mul(r, 60), 0.0, 9.0), 2), 2.0)
    late = _rings(g, r, spacing, g.add(warp, uneven))
    saw = g.noise(g.vec(g.add(g.mul(g.x, 30), g.mul(g.y, 260)), g.mul(g.y, 60), 5.0), 2)
    grain = g.noise(g.at(900, 900, 7.0), 1)
    col = g.mix(g.mul(late, 0.95), pale, dark)
    height = g.add(g.add(0.45, g.lin(late, 0.2)), g.add(g.lin(saw, 0.3, -0.15), g.lin(grain, 0.2, -0.1)))
    if rays:
        ang = g.math('ARCTAN2', dy, dx)
        ray = g.mul(g.step(g.noise(g.vec(g.mul(ang, 150), g.mul(r, 22), 11.0), 1), 0.66, 0.74), g.step(r, 0.004, 0.02))
        col = g.mix(g.mul(ray, rays), col, srgb(230, 206, 160))
        height = g.add(height, g.lin(ray, 0.05))
    col = g.tint(col, g.add(g.lin(saw, 0.14, 0.90), g.lin(grain, 0.10, -0.05)))
    return col, g.sat(height), g.sat(g.add(0.80, g.lin(saw, 0.12)))


def endgrain(g):
    """Sawn softwood end grain with the pith at the centre of the image (boxed heart): for posts, poles and framing."""
    return _end(g, 0.150, 0.150, 0.0050, srgb(214, 181, 132), srgb(158, 110, 64))


def oak_end(g):
    """Sawn oak end grain: tight rings, with the rays showing as pale radial lines."""
    return _end(g, 0.150, 0.115, 0.0034, srgb(196, 158, 106), srgb(140, 98, 56), rays=0.32)


def pole(g):
    """A peeled, machine-rounded softwood pole, unrolled: the rings come to the surface as long loops, with a few knots."""
    field = g.add(g.lin(g.noise(g.ring(0.5, 16.0, 0.0), 2), 0.022), g.lin(g.noise(g.ring(3, 40, 2.0), 2), 0.002))
    core = None
    for i, (kx, kv, kr) in enumerate([(0.42, 0.22, 0.010), (1.55, 0.71, 0.008), (2.61, 0.40, 0.009)]):
        dx = g.sub(g.x, kx)
        dv = g.mul(g.sub(g.math('PINGPONG', g.add(g.sub(g.v, kv), 0.5), 0.5), 0.5), g.h)       # shortest way round to the knot
        far = g.hyp(g.mul(dx, 0.42), dv)
        field = g.add(field, g.lin(g.math('EXPONENT', g.lin(g.math('POWER', g.div(far, kr * 2.6), 2.0), -1.0)), 0.012))
        k = g.step(g.hyp(dx, dv), kr * 1.1, kr * 0.8)
        core = k if core is None else g.max(core, k)
    late = _rings(g, field, 0.0050, 0.0)
    fibre = g.noise(g.ring(9, 520, 4.0), 2)
    fleck = g.step(g.noise(g.ring(45, 900, 5.0), 1), 0.66, 0.76)
    tone = g.noise(g.ring(0.7, 3.0, 6.0), 3)
    col = g.mix(g.mul(late, 0.85), srgb(234, 212, 170), srgb(196, 154, 100))
    col = g.tint(col, g.add(g.add(g.lin(tone, 0.16, 0.92), g.lin(fibre, 0.10, -0.05)), g.lin(fleck, -0.06)))
    col = g.mix(core, col, srgb(104, 64, 34))
    rough = g.sat(g.add(g.add(0.62, g.lin(late, -0.10)), g.add(g.lin(fibre, 0.10), g.lin(core, -0.12))))
    height = g.sat(g.add(g.add(0.42, g.lin(late, 0.26)), g.add(g.add(g.lin(fibre, 0.22, -0.11), g.lin(fleck, -0.1)), g.lin(core, 0.12))))
    return col, height, rough


def _softwood(g, across, slice_, spacing=0.0045, wild=1.0):
    """Edge-on softwood grain: fairly straight growth lines. `across` is the coordinate the rings are crossed in; `slice_` separates boards."""
    sx = g.add(g.x, g.mul(slice_, 3.7))
    warp = g.add(g.lin(g.noise(g.vec(g.mul(sx, 0.8), g.mul(across, 3.0), slice_), 3), 0.030 * wild, -0.015 * wild), g.lin(g.noise(g.vec(g.mul(sx, 6), g.mul(across, 24), slice_), 2), 0.003))
    t = g.fract(g.div(g.add(across, warp), spacing))
    late = g.mul(g.step(t, 0.50, 0.93), g.step(t, 1.0, 0.955))
    fibre = g.noise(g.vec(g.mul(sx, 9), g.mul(across, 520), slice_), 2)
    tone = g.noise(g.vec(g.mul(sx, 0.7), g.mul(across, 2.6), g.add(slice_, 6.0)), 3)
    return late, fibre, tone


def glulam(g):
    """Glued laminated spruce, unwrapped round a 90 x 315 beam: seven 45 mm laminations with thin glue lines and finger joints on the sides.

    Round the section from the top: top face to 0.091 m, a side to 0.405, the underside to 0.494, the other side to 0.805.
    """
    s1, bot, s2 = g.gt(g.y, 0.0911), g.gt(g.y, 0.4048), g.gt(g.y, 0.4935)
    side = g.add(g.sub(s1, bot), s2)                                                        # 1 on the two sides
    d1 = g.sub(g.y, 0.0904)                                                                 # depth below the top face, going down the first side
    d2 = g.sub(0.315, g.sub(g.y, 0.4928))                                                   # and coming back up the second
    depth = g.add(g.mul(g.sub(s1, bot), d1), g.add(g.mul(g.sub(bot, s2), 0.300), g.add(g.mul(s2, d2), g.mul(g.sub(1.0, s1), 0.010))))
    lam = g.floor(g.div(depth, 0.045))
    t = g.fract(g.div(depth, 0.045))
    glue = g.mul(g.step(g.min(t, g.sub(1.0, t)), 0.016, 0.004), side)
    # sides show each lamination edge-on; the top and underside show the face of one board
    across = g.add(g.mul(side, depth), g.mul(g.sub(1.0, side), g.mul(g.y, 0.55)))
    late, fibre, tone = _softwood(g, across, lam)
    shade = g.lin(g.noise(g.vec(g.mul(lam, 5.3), 1.7, 0.0), 0), 0.16, -0.08)                # boards differ a little in colour
    xj = g.lin(g.noise(g.vec(g.mul(lam, 3.1), 9.2, 4.0), 0), 6.0, -1.5)                     # one finger joint somewhere in each lamination
    zig = g.lin(g.math('PINGPONG', g.div(depth, 0.0031), 1.0), 0.016, -0.008)
    joint = g.mul(g.step(g.abs(g.sub(g.sub(g.x, xj), zig)), 0.0011, 0.0003), side)
    col = g.mix(g.mul(late, 0.80), srgb(236, 214, 172), srgb(200, 160, 106))
    col = g.tint(col, g.add(g.add(g.lin(tone, 0.14, 0.93), shade), g.lin(fibre, 0.08, -0.04)))
    col = g.mix(g.mul(g.max(glue, joint), 0.75), col, srgb(122, 86, 50))
    rough = g.sat(g.add(g.add(0.56, g.lin(late, -0.08)), g.lin(fibre, 0.10)))
    height = g.sat(g.add(g.add(0.45, g.lin(late, 0.22)), g.add(g.lin(fibre, 0.2, -0.1), g.lin(g.max(glue, joint), -0.2))))
    return col, height, rough


def glulam_end(g):
    """The sawn end of the glulam beam: each lamination has its own ring arcs."""
    lam = g.floor(g.div(g.y, 0.045))
    t = g.fract(g.div(g.y, 0.045))
    glue = g.step(g.min(t, g.sub(1.0, t)), 0.022, 0.006)
    px = g.lin(g.noise(g.vec(g.mul(lam, 4.1), 2.0, 0.0), 0), 0.30, -0.105)
    flip = g.lin(g.gt(g.noise(g.vec(g.mul(lam, 7.7), 5.0, 1.0), 0), 0.5), 2.0, -1.0)        # boards are laid heart side up or down
    r = g.hyp(g.sub(g.x, px), g.add(g.mul(g.sub(g.mul(t, 0.045), 0.0225), flip), 0.062))
    warp = g.lin(g.noise(g.at(30, 30, 2.0), 3), 1.4)
    late = _rings(g, r, 0.0048, g.add(warp, g.mul(lam, 0.37)))
    saw = g.noise(g.vec(g.add(g.mul(g.x, 30), g.mul(g.y, 260)), g.mul(g.y, 60), 5.0), 2)
    grain = g.noise(g.at(900, 900, 7.0), 1)
    col = g.mix(g.mul(late, 0.9), srgb(218, 188, 140), srgb(164, 118, 70))
    col = g.tint(col, g.add(g.lin(saw, 0.14, 0.90), g.lin(grain, 0.10, -0.05)))
    col = g.mix(g.mul(glue, 0.7), col, srgb(112, 78, 46))
    rough = g.sat(g.add(0.80, g.lin(saw, 0.12)))
    height = g.sat(g.add(g.add(0.45, g.lin(late, 0.2)), g.add(g.lin(saw, 0.3, -0.15), g.lin(glue, -0.15))))
    return col, height, rough


def lvl(g):
    """Laminated veneer lumber, unwrapped round a 45 x 300 beam on edge: the two narrow edges show fifteen 3 mm veneers, the sides show peeled veneer.

    Round the section from the top: top edge to 0.047 m, a side to 0.346, the bottom edge to 0.391, the other side to 0.687.
    """
    s1, bot, s2 = g.gt(g.y, 0.0457), g.gt(g.y, 0.3449), g.gt(g.y, 0.3890)
    side = g.add(g.sub(s1, bot), s2)
    local = g.add(g.mul(g.sub(1.0, s1), g.y), g.mul(g.sub(bot, s2), g.sub(g.y, 0.3449)))    # distance across a narrow edge
    ply = g.div(g.add(local, 0.0005), 0.003)
    t = g.fract(ply)
    glue = g.mul(g.step(g.min(t, g.sub(1.0, t)), 0.16, 0.04), g.sub(1.0, side))
    edge_late, edge_fibre, edge_tone = _softwood(g, g.mul(local, 0.6), g.floor(ply), 0.0016, 0.3)
    # the sides: rotary-peeled veneer, broad wandering figure, fine lathe checks
    warp = g.add(g.lin(g.noise(g.at(0.35, 1.6, 0.0), 4, 0.6), 0.34, -0.17), g.lin(g.noise(g.at(3, 9, 3.0), 2), 0.03))
    ft = g.fract(g.div(g.add(g.y, warp), 0.034))
    fig = g.mul(g.step(ft, 0.40, 0.92), g.step(ft, 1.0, 0.94))
    check = g.step(g.noise(g.at(34, 700, 6.0), 1), 0.66, 0.74)
    shimmer = g.noise(g.at(2.6, 60, 8.0), 2)
    tone = g.noise(g.at(0.5, 1.2, 10.0), 3)
    face = g.mix(g.mul(fig, 0.55), srgb(226, 200, 154), srgb(188, 148, 96))
    face = g.tint(face, g.add(g.add(g.lin(shimmer, 0.10, 0.92), g.lin(tone, 0.12, -0.06)), g.lin(check, -0.08)))
    edge = g.mix(g.mul(edge_late, 0.6), srgb(222, 196, 150), srgb(186, 146, 96))
    edge = g.tint(edge, g.add(g.lin(edge_tone, 0.14, 0.93), g.lin(edge_fibre, 0.10, -0.05)))
    edge = g.mix(g.mul(glue, 0.9), edge, srgb(74, 48, 30))                                  # phenolic glue lines are dark
    col = g.mix(side, edge, face)
    rough = g.sat(g.add(0.58, g.add(g.lin(fig, 0.06), g.lin(check, 0.10))))
    height = g.sat(g.add(g.add(0.5, g.lin(g.mul(fig, side), -0.10)), g.add(g.add(g.lin(check, -0.25), g.lin(shimmer, 0.16, -0.08)), g.lin(glue, -0.3))))
    return col, height, rough


def lvl_end(g):
    """The sawn end of the LVL beam: fifteen veneers standing side by side, dark glue lines between them."""
    ply = g.div(g.add(g.x, 0.0), 0.003)
    t = g.fract(ply)
    glue = g.step(g.min(t, g.sub(1.0, t)), 0.16, 0.04)
    end = g.noise(g.vec(g.mul(g.x, 700), g.mul(g.y, 2400), g.floor(ply)), 1)
    tone = g.noise(g.vec(g.mul(g.floor(ply), 3.3), g.mul(g.y, 6), 2.0), 2)
    saw = g.noise(g.vec(g.add(g.mul(g.x, 60), g.mul(g.y, 240)), g.mul(g.y, 30), 5.0), 2)
    col = g.tint(g.rgb(*srgb(190, 150, 100)), g.add(g.add(g.lin(end, 0.26, 0.80), g.lin(tone, 0.22, -0.11)), g.lin(saw, 0.10, -0.05)))
    col = g.mix(g.mul(glue, 0.9), col, srgb(70, 46, 30))
    rough = g.sat(g.add(0.80, g.lin(saw, 0.1)))
    height = g.sat(g.add(g.add(0.5, g.lin(glue, -0.3)), g.add(g.lin(end, 0.2, -0.1), g.lin(saw, 0.2, -0.1))))
    return col, height, rough


def _boards(g, along, across, width, slice0=0.0):
    """Planed softwood boards laid side by side: grain in each, a hairline joint between them, the odd knot."""
    f = g.div(across, width)
    b = g.add(g.floor(f), slice0)
    t = g.fract(f)
    joint = g.step(g.min(t, g.sub(1.0, t)), 0.008, 0.002)
    heart = g.lin(g.noise(g.vec(g.mul(b, 3.3), 4.0, 0.0), 0), 0.9, 0.05)                    # where across the board the cathedral sits
    r = g.hyp(g.mul(g.sub(t, heart), width), g.lin(g.noise(g.vec(g.mul(b, 5.1), 8.0, 2.0), 0), 0.10, 0.045))
    sx = g.add(along, g.mul(b, 3.7))
    warp = g.add(g.lin(g.noise(g.vec(g.mul(sx, 0.9), g.mul(t, 0.5), b), 3), 4.0), g.lin(g.noise(g.vec(g.mul(sx, 7), g.mul(t, 4), b), 2), 0.6))
    late = _rings(g, r, 0.0050, warp)
    fibre = g.noise(g.vec(g.mul(sx, 9), g.mul(across, 520), b), 2)
    tone = g.lin(g.noise(g.vec(g.mul(b, 2.9), 1.0, 6.0), 0), 0.20, -0.10)
    kr, _, kd = g.cellrand(g.vec(g.mul(sx, 2.6), g.mul(across, 9), 3.0))
    knot = g.mul(g.step(kd, 0.085, 0.060), g.gt(kr, 0.62))
    col = g.mix(g.mul(late, 0.85), srgb(234, 211, 168), srgb(194, 150, 96))
    col = g.tint(col, g.add(g.add(0.96, tone), g.lin(fibre, 0.10, -0.05)))
    col = g.mix(knot, col, srgb(112, 70, 38))
    col = g.mix(g.mul(joint, 0.8), col, srgb(110, 78, 46))
    rough = g.sat(g.add(g.add(0.60, g.lin(late, -0.10)), g.lin(fibre, 0.10)))
    height = g.sat(g.add(g.add(0.45, g.lin(late, 0.26)), g.add(g.add(g.lin(fibre, 0.2, -0.1), g.lin(joint, -0.35)), g.lin(knot, 0.1))))
    return col, height, rough


def clt(g):
    """The face of a cross-laminated timber panel: 150 mm spruce boards running the length of the panel."""
    return _boards(g, g.x, g.y, 0.150)


def _clt_cut(g, outer_is_end):
    """A cut through the 100 mm panel (30-40-30): one layer direction shows end grain in 150 mm blocks, the other shows long grain."""
    mid = g.sub(g.gt(g.y, 0.030), g.gt(g.y, 0.070))
    end = g.sub(1.0, mid) if outer_is_end else mid
    layer = g.add(g.gt(g.y, 0.030), g.gt(g.y, 0.070))
    glue = g.max(g.step(g.abs(g.sub(g.y, 0.030)), 0.0009, 0.0003), g.step(g.abs(g.sub(g.y, 0.070)), 0.0009, 0.0003))
    f = g.add(g.div(g.x, 0.150), g.mul(layer, 0.37))
    b, t = g.floor(f), g.fract(f)
    gap = g.mul(g.step(g.min(t, g.sub(1.0, t)), 0.010, 0.003), end)
    px = g.lin(g.noise(g.vec(g.mul(b, 4.1), g.mul(layer, 3.0), 0.0), 0), 0.9, 0.05)
    flip = g.lin(g.gt(g.noise(g.vec(g.mul(b, 7.7), g.mul(layer, 5.0), 1.0), 0), 0.5), 2.0, -1.0)
    ly = g.sub(g.y, g.add(g.mul(g.gt(g.y, 0.030), 0.035), g.add(g.mul(g.gt(g.y, 0.070), 0.035), 0.015)))     # height within the layer, about its middle
    r = g.hyp(g.mul(g.sub(t, px), 0.150), g.add(g.mul(ly, flip), 0.055))
    rings = _rings(g, r, 0.0048, g.add(g.lin(g.noise(g.at(30, 30, 2.0), 3), 1.4), g.mul(b, 0.37)))
    late, fibre, tone = _softwood(g, g.y, layer)
    saw = g.noise(g.vec(g.add(g.mul(g.x, 30), g.mul(g.y, 260)), g.mul(g.y, 60), 5.0), 2)
    end_col = g.tint(g.mix(g.mul(rings, 0.9), srgb(216, 186, 138), srgb(162, 116, 68)), g.lin(saw, 0.14, 0.90))
    long_col = g.tint(g.mix(g.mul(late, 0.8), srgb(234, 212, 170), srgb(198, 158, 104)), g.add(g.lin(tone, 0.14, 0.93), g.lin(fibre, 0.08, -0.04)))
    col = g.mix(end, long_col, end_col)
    col = g.mix(g.mul(g.max(glue, gap), 0.75), col, srgb(112, 78, 46))
    rough = g.sat(g.add(0.62, g.mul(end, 0.18)))
    height = g.sat(g.add(g.add(0.5, g.lin(g.max(glue, gap), -0.3)), g.add(g.lin(saw, 0.2, -0.1), g.lin(fibre, 0.14, -0.07))))
    return col, height, rough


def clt_edge(g):
    """The long edge of the panel: the outer layers run past, the middle layer shows the ends of its cross boards."""
    return _clt_cut(g, False)


def clt_end(g):
    """The cut end of the panel: the outer layers show end grain, the middle layer runs across."""
    return _clt_cut(g, True)


def osb(g):
    """Oriented strand board: long thin flakes of softwood pressed flat, mostly lying along the board."""
    def strands(z, sx, sy, skew):
        p = g.vec(g.mul(g.add(g.x, g.mul(g.y, skew)), sx), g.mul(g.y, sy), z)
        r1, r2, _ = g.cellrand(p)
        e = g.edge(p)
        grain = g.noise(g.vec(g.mul(g.add(g.x, g.mul(g.y, skew)), 30), g.mul(g.y, 420), g.add(g.mul(r1, 20.0), z)), 2)
        return r1, r2, e, grain
    a1, a2, ae, ag = strands(0.0, 11, 55, 0.12)
    b1, b2, be, bg = strands(5.0, 13, 48, -0.20)
    top = g.gt(a2, 0.42)                                                                    # which layer of flakes is on the surface here
    r = g.sep(g.mix(top, g.rgb(b1, b1, b1), g.rgb(a1, a1, a1)))[0]
    e = g.sep(g.mix(top, g.rgb(be, be, be), g.rgb(ae, ae, ae)))[0]
    gr = g.sep(g.mix(top, g.rgb(bg, bg, bg), g.rgb(ag, ag, ag)))[0]
    lift = g.sep(g.mix(top, g.rgb(b2, b2, b2), g.rgb(a2, a2, a2)))[0]
    seam = g.step(e, 0.035, 0.0)
    col = g.mix(r, srgb(224, 192, 132), srgb(192, 152, 94))
    col = g.mix(g.mul(g.step(r, 0.93, 0.99), 0.7), col, srgb(150, 106, 60))                               # the occasional dark bark-side flake
    col = g.tint(col, g.add(g.lin(gr, 0.22, 0.87), g.lin(seam, -0.16)))
    rough = g.sat(g.add(g.add(0.62, g.lin(gr, 0.10)), g.lin(seam, 0.12)))
    height = g.sat(g.add(g.add(0.35, g.lin(lift, 0.35)), g.add(g.lin(gr, 0.12, -0.06), g.lin(seam, -0.25))))
    return col, height, rough


def osb_edge(g):
    """The sawn edge of 18 mm OSB: flakes seen edge-on, thin and stacked."""
    r1, r2, _ = g.cellrand(g.at(55, 950, 0.0))
    e = g.edge(g.at(55, 950, 0.0))
    grain = g.noise(g.at(400, 2400, 3.0), 1)
    col = g.mix(r1, srgb(214, 178, 116), srgb(150, 104, 56))
    col = g.tint(col, g.add(g.lin(grain, 0.22, 0.86), g.lin(g.step(e, 0.06, 0.0), -0.22)))
    rough = g.sat(g.add(0.78, g.lin(grain, 0.1)))
    height = g.sat(g.add(g.add(0.4, g.lin(r2, 0.3)), g.lin(grain, 0.2, -0.1)))
    return col, height, rough


def bamboo(g):
    """A dried bamboo culm, unrolled: waxy golden skin, fine fibres, and a ridged node every third of a metre."""
    wob = g.lin(g.noise(g.ring(0.0, 4.0, 0.0), 2), 0.010, -0.005)
    f = g.div(g.add(g.add(g.x, 0.11), wob), 0.335)
    t = g.fract(f)
    d = g.mul(g.min(t, g.sub(1.0, t)), 0.335)                                               # distance to the nearest node, metres
    ridge = g.math('EXPONENT', g.lin(g.math('POWER', g.div(d, 0.0055), 2.0), -1.0))
    scar = g.step(g.abs(g.sub(d, 0.0015)), 0.0014, 0.0004)                                  # the dark line the leaf sheath leaves
    bloom = g.mul(g.step(d, 0.045, 0.006), g.gt(t, 0.5))                                    # pale waxy band just below each node
    fibre = g.noise(g.ring(4, 620, 2.0), 2)
    streak = g.noise(g.ring(0.8, 60, 4.0), 3)
    patch = g.noise(g.vec(g.lin(g.floor(f), 7.3, 0.0), g.mul(g.ca, 0.25), g.mul(g.sa, 0.25)), 2)     # each internode weathers its own shade
    speck = g.step(g.noise(g.ring(160, 160, 6.0), 1), 0.72, 0.80)
    col = g.mix(g.sat(g.lin(g.add(patch, g.lin(streak, 0.5, -0.25)), 1.6, -0.3)), srgb(214, 186, 116), srgb(184, 150, 84))
    col = g.mix(g.mul(bloom, 0.35), col, srgb(226, 214, 170))
    col = g.tint(col, g.add(g.lin(fibre, 0.10, 0.95), g.lin(speck, -0.07)))
    col = g.mix(g.mul(scar, 0.85), col, srgb(92, 66, 36))
    rough = g.sat(g.add(g.add(0.30, g.lin(fibre, 0.10)), g.add(g.lin(bloom, 0.18), g.lin(scar, 0.3))))
    height = g.sat(g.add(g.add(0.25, g.lin(ridge, 0.60)), g.add(g.lin(fibre, 0.06, -0.03), g.lin(scar, -0.12))))
    return col, height, rough


def bamboo_end(g):
    """The sawn end of the culm wall: pale, with the dark fibre bundles packed closer towards the skin."""
    r = g.hyp(g.sub(g.x, 0.05), g.sub(g.y, 0.05))
    dense = g.step(r, 0.038, 0.052)
    dots = g.step(g.cells(g.at(1500, 1500, 0.0)), 0.42, 0.22)
    grain = g.noise(g.at(900, 900, 3.0), 1)
    col = g.tint(g.rgb(*srgb(222, 200, 148)), g.add(g.lin(grain, 0.10, 0.94), g.lin(dense, -0.10)))
    col = g.mix(g.mul(dots, g.lin(dense, 0.5, 0.35)), col, srgb(120, 88, 48))
    rough = g.sat(g.add(0.74, g.lin(grain, 0.1)))
    height = g.sat(g.add(0.5, g.add(g.lin(dots, -0.2), g.lin(grain, 0.2, -0.1))))
    return col, height, rough


def wpc(g):
    """Wood-plastic composite decking: a brushed chocolate-brown surface with a shallow embossed grain."""
    brush = g.noise(g.at(2.0, 900, 0.0), 1)
    warp = g.lin(g.noise(g.at(0.7, 3.0, 2.0), 3), 0.05, -0.025)
    t = g.fract(g.div(g.add(g.y, warp), 0.011))
    emboss = g.mul(g.step(t, 0.55, 0.9), g.step(t, 1.0, 0.92))
    fleck = g.step(g.noise(g.at(300, 500, 5.0), 1), 0.70, 0.78)                              # wood flour showing in the plastic
    tone = g.noise(g.at(0.8, 3, 7.0), 3)
    col = g.tint(g.rgb(*srgb(116, 86, 64)), g.add(g.add(g.lin(brush, 0.20, 0.86), g.lin(tone, 0.14, -0.07)), g.add(g.lin(emboss, -0.12), g.lin(fleck, 0.10))))
    rough = g.sat(g.add(g.add(0.70, g.lin(brush, 0.14)), g.lin(emboss, 0.06)))
    height = g.sat(g.add(g.add(0.55, g.lin(emboss, -0.30)), g.lin(brush, 0.3, -0.15)))
    return col, height, rough

# ---------------------------------------------------------------- loads and sheets

def _weave(g, pitch, dark, pale, fuzz):
    """Plain weave: threads `pitch` apart going both ways, each passing over then under."""
    fu, fv = g.div(g.x, pitch), g.div(g.y, pitch)
    over = g.mul(g.fract(g.mul(g.add(g.floor(fu), g.floor(fv)), 0.5)), 2.0)
    a, b = g.math('SINE', g.mul(g.fract(fv), math.pi)), g.math('SINE', g.mul(g.fract(fu), math.pi))
    crown = g.sep(g.mix(over, g.rgb(b, b, b), g.rgb(a, a, a)))[0]
    fibre = g.noise(g.at(1 / pitch * 6, 1 / pitch * 6, 3.0), 2)
    slub = g.noise(g.vec(g.mul(g.floor(fu), 3.1), g.mul(g.floor(fv), 2.3), 5.0), 0)          # threads differ in thickness and colour
    cloud = g.noise(g.at(4, 4, 7.0), 3)
    col = g.mix(g.sat(g.add(g.lin(crown, 0.7, 0.1), g.lin(slub, 0.5, -0.25))), dark, pale)
    col = g.tint(col, g.add(g.lin(fibre, fuzz, 1 - fuzz / 2), g.lin(cloud, 0.12, -0.06)))
    return col, g.sat(g.add(g.lin(crown, 0.6, 0.2), g.lin(fibre, 0.2, -0.1))), g.sat(g.add(0.85, g.lin(fibre, 0.1)))


def hessian(g):
    """Jute sandbag cloth: a coarse, hairy plain weave."""
    return _weave(g, 0.003, srgb(120, 92, 56), srgb(196, 166, 118), 0.30)


def wovenpp(g):
    """A bulk bag: flat white polypropylene tapes, woven."""
    col, h, r = _weave(g, 0.0028, srgb(196, 198, 196), srgb(240, 240, 236), 0.08)
    return col, h, g.sat(g.lin(r, 0.6, 0.0))


def kraft(g):
    """A paper cement sack lying flat: brown kraft paper, a printed band, creases where it was filled."""
    fibre = g.noise(g.at(60, 260, 0.0), 2)
    cloud = g.noise(g.at(5, 5, 2.0), 3)
    crease = g.step(g.abs(g.sub(g.noise(g.at(7, 5, 4.0), 3, 0.6, 1.5), 0.5)), 0.012, 0.0)
    band = g.mul(g.step(g.abs(g.sub(g.v, 0.5)), 0.20, 0.19), g.step(g.abs(g.sub(g.u, 0.5)), 0.40, 0.39))
    stripe = g.mul(g.step(g.abs(g.sub(g.v, 0.5)), 0.30, 0.29), g.sub(1.0, g.step(g.abs(g.sub(g.v, 0.5)), 0.26, 0.25)))
    col = g.tint(g.rgb(*srgb(178, 140, 96)), g.add(g.lin(fibre, 0.12, 0.92), g.lin(cloud, 0.14, -0.07)))
    col = g.mix(g.mul(band, 0.9), col, srgb(44, 84, 62))
    col = g.mix(g.mul(stripe, 0.9), col, srgb(44, 84, 62))
    col = g.tint(col, g.lin(crease, -0.18, 1.0))
    rough = g.sat(g.add(0.82, g.lin(fibre, 0.08)))
    height = g.sat(g.add(g.add(0.5, g.lin(cloud, 0.3, -0.15)), g.add(g.lin(crease, -0.3), g.lin(fibre, 0.08, -0.04))))
    return col, height, rough


def brick(g):
    """A wire-cut clay facing brick: sandy red, dragged texture, a few darker fired patches."""
    drag = g.noise(g.at(30, 700, 0.0), 2)
    sandy = g.noise(g.at(900, 900, 2.0), 1)
    fire = g.step(g.noise(g.at(9, 9, 4.0), 3), 0.52, 0.78)
    pit = g.mul(g.step(g.cells(g.at(260, 260, 6.0)), 0.16, 0.06), g.step(g.noise(g.at(30, 30, 8.0), 2), 0.50, 0.60))
    col = g.mix(g.mul(fire, 0.6), srgb(170, 84, 58), srgb(112, 58, 48))
    col = g.tint(col, g.add(g.add(g.lin(drag, 0.18, 0.90), g.lin(sandy, 0.16, -0.08)), g.lin(pit, -0.3)))
    rough = g.sat(g.add(0.86, g.lin(sandy, 0.1)))
    height = g.sat(g.add(g.add(0.5, g.lin(drag, 0.36, -0.18)), g.add(g.lin(sandy, 0.2, -0.1), g.lin(pit, -0.4))))
    return col, height, rough


def brickpack(g):
    """The side of a banded pack of bricks: twelve courses of four, each brick its own shade, two straps round the pack."""
    fu, fv = g.mul(g.u, 4.0), g.mul(g.v, 12.0)
    shift = g.mul(g.fract(g.mul(g.floor(fv), 0.5)), 0.0)                                      # stacked in columns, not bonded
    bu, bv = g.fract(g.add(fu, shift)), g.fract(fv)
    gap = g.max(g.step(g.min(bu, g.sub(1.0, bu)), 0.030, 0.012), g.step(g.min(bv, g.sub(1.0, bv)), 0.085, 0.035))
    shade = g.noise(g.vec(g.mul(g.floor(fu), 5.3), g.mul(g.floor(fv), 3.7), 1.0), 0)
    sandy = g.noise(g.vec(g.mul(g.u, 700), g.mul(g.v, 700), 2.0), 1)
    drag = g.noise(g.vec(g.mul(g.u, 30), g.mul(g.v, 600), 4.0), 2)
    col = g.mix(g.sat(g.lin(shade, 1.8, -0.4)), srgb(176, 88, 60), srgb(120, 62, 50))
    col = g.tint(col, g.add(g.lin(sandy, 0.16, 0.92), g.lin(drag, 0.12, -0.06)))
    col = g.mix(gap, col, srgb(38, 26, 22))
    strap = g.max(g.step(g.abs(g.sub(g.u, 0.27)), 0.011, 0.009), g.step(g.abs(g.sub(g.u, 0.73)), 0.011, 0.009))
    col = g.mix(strap, col, srgb(28, 30, 34))
    rough = g.sat(g.add(g.add(0.86, g.lin(sandy, 0.08)), g.lin(strap, -0.45)))
    height = g.sat(g.add(g.add(0.6, g.lin(gap, -0.5)), g.add(g.lin(drag, 0.1, -0.05), g.lin(strap, 0.3))))
    return col, height, rough


def granite(g):
    """Sawn grey granite: interlocking crystals of pale feldspar, glassy quartz and black mica."""
    r1, r2, _ = g.cellrand(g.at(260, 260, 0.0))
    r3, _, _ = g.cellrand(g.at(120, 120, 5.0))
    mica = g.mul(g.gt(r1, 0.80), g.gt(r3, 0.35))
    quartz = g.mul(g.gt(0.30, r1), g.gt(r3, 0.5))
    cloud = g.noise(g.at(3, 3, 7.0), 4, 0.6)
    fine = g.noise(g.at(900, 900, 9.0), 1)
    col = g.mix(g.sat(g.lin(g.add(r2, g.lin(r3, 0.6, -0.3)), 1.3, -0.15)), srgb(150, 150, 152), srgb(214, 210, 204))
    col = g.mix(quartz, col, srgb(126, 128, 134))
    col = g.mix(mica, col, srgb(36, 36, 40))
    col = g.tint(col, g.add(g.lin(cloud, 0.14, 0.93), g.lin(fine, 0.08, -0.04)))
    rough = g.sat(g.add(g.add(0.55, g.lin(mica, -0.25)), g.add(g.lin(quartz, -0.2), g.lin(fine, 0.1))))
    height = g.sat(g.add(0.5, g.add(g.lin(fine, 0.2, -0.1), g.lin(mica, -0.1))))
    return col, height, rough


def lead(g):
    """A cast lead ingot: dull blue-grey, with the soft ripples left as it froze in the mould."""
    ripple = g.noise(g.at(26, 60, 0.0), 3, 0.6, 1.2)
    cloud = g.noise(g.at(6, 6, 2.0), 3)
    fine = g.noise(g.at(500, 500, 4.0), 1)
    col = g.tint(g.rgb(*srgb(112, 116, 126)), g.add(g.add(g.lin(ripple, 0.20, 0.88), g.lin(cloud, 0.14, -0.07)), g.lin(fine, 0.06, -0.03)))
    rough = g.sat(g.add(0.50, g.lin(ripple, 0.16)))
    height = g.sat(g.add(g.add(0.5, g.lin(ripple, 0.5, -0.25)), g.lin(fine, 0.1, -0.05)))
    return col, height, rough


def drum(g):
    """The wall of a 200 litre steel drum, unrolled, in neutral grey so the paint colour can be set: two rolled hoops, rims, a weld seam."""
    hoop = g.max(g.math('EXPONENT', g.lin(g.math('POWER', g.div(g.sub(g.v, 0.345), 0.016), 2.0), -1.0)), g.math('EXPONENT', g.lin(g.math('POWER', g.div(g.sub(g.v, 0.655), 0.016), 2.0), -1.0)))
    rim = g.max(g.step(g.v, 0.035, 0.015), g.step(g.v, 0.965, 0.985))
    seam = g.step(g.abs(g.sub(g.ca, 0.0)), 0.012, 0.004)
    seam = g.mul(seam, g.gt(g.sa, 0.0))
    paint = g.noise(g.ring(30, 30, 0.0), 3)
    peel = g.noise(g.ring(300, 300, 2.0), 1)                                                  # the faint orange-peel of sprayed paint
    col = g.tint(g.rgb(0.86, 0.86, 0.86), g.add(g.add(g.lin(paint, 0.08, 0.96), g.lin(peel, 0.04, -0.02)), g.add(g.lin(hoop, 0.06), g.lin(rim, -0.25))))
    rough = g.sat(g.add(g.add(0.36, g.lin(peel, 0.08)), g.lin(rim, 0.2)))
    height = g.sat(g.add(g.add(0.25, g.lin(hoop, 0.6)), g.add(g.add(g.lin(rim, 0.35), g.lin(seam, 0.12)), g.lin(peel, 0.03, -0.015))))
    return col, height, rough


def ibc(g):
    """One side of a 1000 litre water tank (IBC): a white plastic bottle, the water showing through it, in a galvanised tube cage on a steel pallet."""
    pallet = g.step(g.v, 0.105, 0.10)
    vt = g.fract(g.mul(g.u, 9.0))
    vbar = g.step(g.abs(g.sub(vt, 0.5)), 0.060, 0.045)
    hbar = None
    for y in (0.16, 0.38, 0.60, 0.82, 0.975):
        b = g.step(g.abs(g.sub(g.v, y)), 0.011, 0.008)
        hbar = b if hbar is None else g.max(hbar, b)
    cage = g.mul(g.max(vbar, hbar), g.sub(1.0, pallet))
    water = g.step(g.v, 0.91, 0.90)
    slosh = g.noise(g.at(3, 3, 0.0), 3)
    col = g.mix(water, srgb(232, 236, 234), srgb(186, 208, 214))                             # translucent plastic: darker where the water is behind it
    col = g.tint(col, g.lin(slosh, 0.08, 0.96))
    col = g.mix(cage, col, srgb(176, 182, 188))
    slot = g.mul(g.step(g.abs(g.sub(g.v, 0.045)), 0.03, 0.028), g.step(g.abs(g.sub(g.fract(g.mul(g.u, 2.0)), 0.5)), 0.30, 0.29))
    col = g.mix(pallet, col, srgb(150, 156, 162))
    col = g.mix(g.mul(slot, pallet), col, srgb(30, 32, 36))
    rough = g.sat(g.add(g.add(0.45, g.lin(cage, -0.12)), g.lin(pallet, 0.05)))
    height = g.sat(g.add(g.add(0.3, g.lin(cage, 0.6)), g.add(g.lin(pallet, 0.5), g.lin(g.mul(slot, pallet), -0.7))))
    return col, height, rough


def packend(g):
    """The end of a pack of sawn timber: twelve boards across, sixteen high, each showing its own end grain; thin sticks between layers."""
    fu, fv = g.mul(g.u, 12.0), g.mul(g.v, 16.0)
    bu, bv = g.fract(fu), g.fract(fv)
    gap = g.max(g.step(g.min(bu, g.sub(1.0, bu)), 0.030, 0.010), g.step(g.min(bv, g.sub(1.0, bv)), 0.070, 0.025))
    cell = g.add(g.mul(g.floor(fu), 7.0), g.mul(g.floor(fv), 13.0))
    px = g.lin(g.noise(g.vec(g.mul(cell, 0.37), 1.0, 0.0), 0), 1.6, -0.3)
    py = g.lin(g.noise(g.vec(g.mul(cell, 0.53), 5.0, 2.0), 0), 3.0, -1.0)
    r = g.hyp(g.mul(g.sub(bu, px), 0.100), g.mul(g.sub(bv, py), 0.047))
    late = _rings(g, r, 0.0046, g.lin(g.noise(g.vec(g.mul(g.u, 70), g.mul(g.v, 60), 3.0), 2), 1.2))
    tone = g.lin(g.noise(g.vec(g.mul(cell, 0.91), 3.0, 4.0), 0), 0.22, -0.11)
    saw = g.noise(g.vec(g.add(g.mul(g.u, 40), g.mul(g.v, 300)), g.mul(g.v, 40), 5.0), 2)
    col = g.mix(g.mul(late, 0.9), srgb(220, 190, 142), srgb(166, 120, 72))
    col = g.tint(col, g.add(g.add(0.95, tone), g.lin(saw, 0.12, -0.06)))
    col = g.mix(gap, col, srgb(52, 38, 26))
    strap = g.max(g.step(g.abs(g.sub(g.u, 0.25)), 0.008, 0.006), g.step(g.abs(g.sub(g.u, 0.75)), 0.008, 0.006))
    col = g.mix(strap, col, srgb(26, 28, 32))
    rough = g.sat(g.add(g.add(0.82, g.lin(saw, 0.1)), g.lin(strap, -0.4)))
    height = g.sat(g.add(g.add(0.6, g.lin(gap, -0.5)), g.add(g.lin(late, 0.1), g.lin(strap, 0.3))))
    return col, height, rough


def slabstack(g):
    """The side of ten paving slabs stacked up: pressed concrete edges with chamfered arrises and a shadow line between each."""
    fv = g.mul(g.v, 10.0)
    t = g.fract(fv)
    joint = g.step(g.min(t, g.sub(1.0, t)), 0.07, 0.02)
    shift = g.lin(g.noise(g.vec(g.mul(g.floor(fv), 3.3), 1.0, 0.0), 0), 0.02, -0.01)          # no stack is perfectly square
    tone = g.lin(g.noise(g.vec(g.mul(g.floor(fv), 5.1), 2.0, 3.0), 0), 0.12, -0.06)
    mottle = g.noise(g.vec(g.mul(g.add(g.u, shift), 22), g.mul(g.v, 18), 5.0), 3)
    sand = g.noise(g.vec(g.mul(g.u, 300), g.mul(g.v, 250), 9.0), 1)
    col = g.tint(g.rgb(*srgb(178, 177, 171)), g.add(g.add(0.94, tone), g.add(g.lin(mottle, 0.12, -0.06), g.lin(sand, 0.08, -0.04))))
    col = g.mix(joint, col, srgb(54, 54, 52))
    rough = g.sat(g.add(0.84, g.lin(mottle, 0.08)))
    height = g.sat(g.add(g.add(0.65, g.lin(joint, -0.55)), g.add(g.lin(sand, 0.08, -0.04), g.lin(mottle, 0.08, -0.04))))
    return col, height, rough


def spruce_ply(g):
    """Sanded spruce plywood: a peeled softwood face with a broad wandering figure, small knots and fine lathe checks."""
    warp = g.add(g.lin(g.noise(g.at(0.35, 1.6, 0.0), 4, 0.6), 0.34, -0.17), g.lin(g.noise(g.at(3, 9, 3.0), 2), 0.03))
    kr, _, kd = g.cellrand(g.at(2.2, 4.5, 3.0))
    knot = g.mul(g.step(kd, 0.07, 0.05), g.gt(kr, 0.45))
    ft = g.fract(g.div(g.add(g.add(g.y, warp), g.lin(g.math('EXPONENT', g.lin(g.math('POWER', g.div(kd, 0.16), 2.0), -1.0)), 0.03)), 0.034))
    fig = g.mul(g.step(ft, 0.40, 0.92), g.step(ft, 1.0, 0.94))
    check = g.step(g.noise(g.at(34, 700, 6.0), 1), 0.66, 0.74)
    shimmer = g.noise(g.at(2.6, 60, 8.0), 2)
    tone = g.noise(g.at(0.5, 1.2, 10.0), 3)
    col = g.mix(g.mul(fig, 0.55), srgb(230, 206, 160), srgb(192, 152, 100))
    col = g.tint(col, g.add(g.add(g.lin(shimmer, 0.10, 0.92), g.lin(tone, 0.12, -0.06)), g.lin(check, -0.08)))
    col = g.mix(knot, col, srgb(108, 68, 38))
    rough = g.sat(g.add(0.58, g.add(g.lin(fig, 0.06), g.lin(check, 0.10))))
    height = g.sat(g.add(g.add(0.5, g.lin(fig, -0.10)), g.add(g.add(g.lin(check, -0.25), g.lin(shimmer, 0.16, -0.08)), g.lin(knot, 0.08))))
    return col, height, rough


def mdf(g):
    """MDF: a smooth, even tan face of pressed wood fibre, with only the faintest mottle."""
    mottle = g.noise(g.at(60, 60, 0.0), 3, 0.6)
    fibre = g.noise(g.at(600, 600, 2.0), 1)
    cloud = g.noise(g.at(1.5, 1.5, 4.0), 3)
    col = g.tint(g.rgb(*srgb(198, 164, 120)), g.add(g.add(g.lin(mottle, 0.07, 0.965), g.lin(fibre, 0.06, -0.03)), g.lin(cloud, 0.06, -0.03)))
    rough = g.sat(g.add(0.62, g.lin(fibre, 0.08)))
    height = g.sat(g.add(0.5, g.add(g.lin(fibre, 0.2, -0.1), g.lin(mottle, 0.1, -0.05))))
    return col, height, rough


def mdf_edge(g):
    """A sawn MDF edge: darker and fuzzier than the face, densest at the two skins."""
    t = g.div(g.y, 0.018)
    skin = g.step(g.min(t, g.sub(1.0, t)), 0.22, 0.02)
    fibre = g.noise(g.at(500, 2600, 0.0), 2)
    col = g.tint(g.rgb(*srgb(170, 132, 90)), g.add(g.lin(fibre, 0.22, 0.86), g.lin(skin, -0.14)))
    rough = g.sat(g.add(0.86, g.lin(fibre, 0.1)))
    height = g.sat(g.add(0.5, g.lin(fibre, 0.4, -0.2)))
    return col, height, rough


def chipboard(g):
    """Chipboard: fine wood particles in resin, a busy straw-coloured speckle."""
    r1, r2, _ = g.cellrand(g.vec(g.mul(g.x, 260), g.mul(g.y, 420), 0.0))
    r3, _, _ = g.cellrand(g.vec(g.mul(g.x, 900), g.mul(g.y, 900), 4.0))
    cloud = g.noise(g.at(2, 2, 6.0), 3)
    col = g.mix(g.sat(g.add(g.lin(r1, 0.7, 0.05), g.lin(r3, 0.4, -0.2))), srgb(226, 196, 138), srgb(170, 126, 74))
    col = g.mix(g.mul(g.gt(r2, 0.93), 0.7), col, srgb(104, 70, 40))
    col = g.tint(col, g.lin(cloud, 0.08, 0.96))
    rough = g.sat(g.add(0.72, g.lin(r2, 0.12)))
    height = g.sat(g.add(0.45, g.add(g.lin(r1, 0.2), g.lin(r3, 0.12))))
    return col, height, rough


def fibrecement(g):
    """Fibre-cement board: flat pale grey, with the faint felt pattern its forming belt leaves."""
    felt = g.mul(g.math('SINE', g.mul(g.x, 2 * math.pi / 0.004)), g.math('SINE', g.mul(g.y, 2 * math.pi / 0.004)))
    cloud = g.noise(g.at(2.5, 2.5, 0.0), 4, 0.6)
    fibre = g.step(g.noise(g.at(120, 500, 2.0), 1), 0.70, 0.78)
    fine = g.noise(g.at(700, 700, 4.0), 1)
    col = g.tint(g.rgb(*srgb(186, 188, 184)), g.add(g.add(g.lin(cloud, 0.14, 0.93), g.lin(fine, 0.06, -0.03)), g.add(g.lin(felt, 0.02), g.lin(fibre, 0.05))))
    rough = g.sat(g.add(0.84, g.lin(fine, 0.08)))
    height = g.sat(g.add(g.add(0.5, g.lin(felt, 0.2)), g.lin(fine, 0.1, -0.05)))
    return col, height, rough


def foam(g):
    """Extruded foam insulation board, in near-white so its colour can be set: a smooth skin with faint extrusion lines and tiny cells."""
    lines = g.noise(g.at(0.6, 180, 0.0), 2)
    cells = g.cells(g.at(1400, 1400, 2.0))
    cloud = g.noise(g.at(2, 2, 4.0), 3)
    col = g.tint(g.rgb(0.90, 0.90, 0.90), g.add(g.add(g.lin(lines, 0.06, 0.97), g.lin(cells, 0.06, -0.02)), g.lin(cloud, 0.05, -0.025)))
    rough = g.sat(g.add(0.70, g.lin(cells, 0.14)))
    height = g.sat(g.add(g.add(0.5, g.lin(lines, 0.3, -0.15)), g.lin(cells, 0.2, -0.08)))
    return col, height, rough

# ---------------------------------------------------------------- building finishes
# Wall maps are drawn for a panel stood on end: x runs up the wall, y along it.

def render(g):
    """Smooth white silicone render: a fine sandy float finish, the faintest clouding from the trowel."""
    sand = g.noise(g.at(700, 700, 0.0), 1)
    float_ = g.noise(g.at(40, 40, 2.0), 3, 0.6, 1.5)
    cloud = g.noise(g.at(1.8, 1.8, 4.0), 4, 0.6)
    pit = g.step(g.noise(g.at(260, 260, 6.0), 1), 0.72, 0.80)
    col = g.tint(g.rgb(*srgb(240, 238, 232)), g.add(g.add(g.lin(cloud, 0.05, 0.975), g.lin(float_, 0.03, -0.015)), g.add(g.lin(sand, 0.04, -0.02), g.lin(pit, -0.03))))
    rough = g.sat(g.add(0.88, g.lin(sand, 0.08)))
    height = g.sat(g.add(g.add(0.5, g.lin(sand, 0.35, -0.175)), g.add(g.lin(float_, 0.2, -0.1), g.lin(pit, -0.2))))
    return col, height, rough


def cladding(g):
    """Vertical timber cladding, stained near-black: 120 mm boards with an open shadow gap between them, grain showing through the stain."""
    f = g.div(g.y, 0.120)
    b, t = g.floor(f), g.fract(f)
    gap = g.step(g.min(t, g.sub(1.0, t)), 0.040, 0.028)
    bevel = g.step(g.min(t, g.sub(1.0, t)), 0.090, 0.040)
    late, fibre, tone = _softwood(g, g.mul(g.y, 0.8), b, 0.0050, 1.6)
    shade = g.lin(g.noise(g.vec(g.mul(b, 3.7), 1.0, 2.0), 0), 0.30, -0.15)
    kr, _, kd = g.cellrand(g.vec(g.mul(g.add(g.x, g.mul(b, 1.7)), 1.6), g.mul(g.y, 9), 3.0))
    knot = g.mul(g.step(kd, 0.07, 0.05), g.gt(kr, 0.7))
    col = g.mix(g.mul(late, 0.7), srgb(62, 52, 46), srgb(34, 29, 27))
    col = g.tint(col, g.add(g.add(1.0, shade), g.add(g.lin(tone, 0.2, -0.1), g.lin(fibre, 0.16, -0.08))))
    col = g.mix(knot, col, srgb(22, 18, 16))
    col = g.mix(gap, col, srgb(8, 8, 8))
    rough = g.sat(g.add(g.add(0.74, g.lin(late, -0.10)), g.lin(fibre, 0.10)))
    height = g.sat(g.add(g.add(0.70, g.lin(gap, -0.65)), g.add(g.add(g.lin(bevel, -0.08), g.lin(late, 0.05)), g.lin(fibre, 0.04, -0.02))))
    return col, height, rough


def brickwork(g):
    """Facing brickwork in stretcher bond: 75 mm courses, 240 mm bricks, pale recessed mortar, each brick its own shade of red-brown."""
    course = g.div(g.x, 0.075)
    odd = g.mul(g.fract(g.mul(g.floor(course), 0.5)), 2.0)
    along = g.add(g.div(g.y, 0.240), g.mul(odd, 0.5))
    bu, bv = g.fract(along), g.fract(course)
    joint = g.max(g.step(g.min(bu, g.sub(1.0, bu)), 0.024, 0.016), g.step(g.min(bv, g.sub(1.0, bv)), 0.075, 0.050))
    cell = g.add(g.mul(g.floor(along), 7.0), g.mul(g.floor(course), 13.0))
    shade = g.noise(g.vec(g.mul(cell, 0.37), 1.0, 0.0), 0)
    fired = g.step(g.noise(g.vec(g.mul(cell, 0.71), 4.0, 2.0), 0), 0.62, 0.70)
    sandy = g.noise(g.at(900, 900, 2.0), 1)
    drag = g.noise(g.at(600, 40, 4.0), 2)
    col = g.mix(g.sat(g.lin(shade, 1.8, -0.4)), srgb(168, 92, 66), srgb(128, 68, 52))
    col = g.mix(g.mul(fired, 0.55), col, srgb(92, 62, 58))
    col = g.tint(col, g.add(g.lin(sandy, 0.16, 0.92), g.lin(drag, 0.12, -0.06)))
    mortar = g.tint(g.rgb(*srgb(196, 192, 182)), g.lin(sandy, 0.14, 0.93))
    col = g.mix(joint, col, mortar)
    rough = g.sat(g.add(0.86, g.lin(sandy, 0.08)))
    height = g.sat(g.add(g.add(0.65, g.lin(joint, -0.45)), g.add(g.lin(drag, 0.08, -0.04), g.lin(sandy, 0.06, -0.03))))
    return col, height, rough


def membrane(g):
    """Single-ply flat-roof membrane: matt dark grey sheet, a welded lap every 1.2 m, slight ripples where it was rolled out."""
    seam = g.step(g.abs(g.sub(g.fract(g.div(g.add(g.y, 0.3), 1.2)), 0.5)), 0.012, 0.008)
    lap = g.step(g.sub(g.fract(g.div(g.add(g.y, 0.3), 1.2)), 0.5), 0.0, 0.004)
    ripple = g.noise(g.at(1.5, 9, 0.0), 3)
    grain = g.noise(g.at(500, 500, 2.0), 1)
    cloud = g.noise(g.at(1.2, 1.2, 4.0), 3)
    col = g.tint(g.rgb(*srgb(78, 82, 88)), g.add(g.add(g.lin(cloud, 0.14, 0.93), g.lin(grain, 0.08, -0.04)), g.add(g.lin(ripple, 0.06, -0.03), g.lin(seam, 0.10))))
    rough = g.sat(g.add(g.add(0.72, g.lin(grain, 0.10)), g.lin(seam, -0.15)))
    height = g.sat(g.add(g.add(0.45, g.lin(lap, 0.25)), g.add(g.lin(ripple, 0.12, -0.06), g.lin(grain, 0.04, -0.02))))
    return col, height, rough

def rooftile(g):
    """Flat interlocking roof tiles in slate grey, laid broken-bond. x runs down the slope: a course every 300 mm, each lapping the one below."""
    course = g.div(g.x, 0.300)
    odd = g.mul(g.fract(g.mul(g.floor(course), 0.5)), 2.0)
    along = g.add(g.div(g.y, 0.300), g.mul(odd, 0.5))
    tu, tv = g.fract(course), g.fract(along)
    lap = g.step(tu, 0.045, 0.0)                                                             # the shadow under each tile's leading edge
    side = g.step(g.min(tv, g.sub(1.0, tv)), 0.020, 0.008)
    cell = g.add(g.mul(g.floor(along), 7.0), g.mul(g.floor(course), 13.0))
    shade = g.lin(g.noise(g.vec(g.mul(cell, 0.37), 1.0, 0.0), 0), 0.22, -0.11)
    grit = g.noise(g.at(800, 800, 2.0), 1)
    weather = g.noise(g.at(6, 3, 4.0), 3)
    col = g.tint(g.rgb(*srgb(74, 78, 86)), g.add(g.add(0.98, shade), g.add(g.lin(grit, 0.16, -0.08), g.lin(weather, 0.10, -0.05))))
    col = g.mix(g.max(lap, side), col, srgb(14, 15, 17))
    rough = g.sat(g.add(0.62, g.lin(grit, 0.14)))
    height = g.sat(g.add(g.add(g.lin(tu, -0.55, 0.85), g.lin(g.max(lap, side), -0.3)), g.lin(grit, 0.04, -0.02)))     # each tile tilts up towards its leading edge
    return col, height, rough


def claytile(g):
    """Fired clay pantiles, terracotta. x runs down the slope: a course every 340 mm, each lapping the one below. The rolls and pans are in the
    part's own shape, so across the roof the map only varies the colour of the clay from tile to tile and weathers it."""
    course = g.div(g.x, 0.340)
    tu = g.fract(course)
    lap = g.step(tu, 0.05, 0.0)                                                              # the shadow under each tile's leading edge
    cell = g.add(g.mul(g.floor(g.div(g.y, 0.2)), 7.0), g.mul(g.floor(course), 13.0))
    shade = g.lin(g.noise(g.vec(g.mul(cell, 0.37), 1.0, 0.0), 0), 0.30, -0.15)               # no two tiles come out of the kiln the same
    grit = g.noise(g.at(700, 700, 2.0), 1)
    weather = g.noise(g.at(5, 4, 4.0), 3)
    kiln = g.noise(g.at(30, 14, 3.0), 5)
    col = g.tint(g.rgb(*srgb(178, 86, 54)), g.add(g.add(0.97, shade), g.add(g.lin(grit, 0.12, -0.06), g.lin(weather, 0.16, -0.08))))
    col = g.mix(g.step(kiln, 0.62, 0.74), col, g.tint(g.rgb(*srgb(140, 62, 40)), g.add(0.95, shade)))      # darker, harder-fired patches
    col = g.mix(lap, col, srgb(52, 24, 16))
    rough = g.sat(g.add(0.74, g.lin(grit, 0.12)))
    height = g.sat(g.add(g.add(g.lin(tu, -0.5, 0.85), g.lin(lap, -0.35)), g.lin(grit, 0.05, -0.025)))
    return col, height, rough


def blockwork(g):
    """Fair-faced concrete blockwork: 440 x 215 blocks in stretcher bond with flush grey mortar. x runs up the wall."""
    course = g.div(g.x, 0.225)
    odd = g.mul(g.fract(g.mul(g.floor(course), 0.5)), 2.0)
    along = g.add(g.div(g.y, 0.450), g.mul(odd, 0.5))
    bu, bv = g.fract(along), g.fract(course)
    joint = g.max(g.step(g.min(bu, g.sub(1.0, bu)), 0.013, 0.008), g.step(g.min(bv, g.sub(1.0, bv)), 0.026, 0.016))
    cell = g.add(g.mul(g.floor(along), 7.0), g.mul(g.floor(course), 13.0))
    shade = g.lin(g.noise(g.vec(g.mul(cell, 0.37), 1.0, 0.0), 0), 0.16, -0.08)
    open_ = g.mul(g.step(g.cells(g.at(170, 170, 2.0)), 0.20, 0.08), g.step(g.noise(g.at(20, 20, 4.0), 2), 0.45, 0.55))    # the open texture of a dense block
    grit = g.noise(g.at(600, 600, 6.0), 1)
    col = g.tint(g.rgb(*srgb(150, 150, 146)), g.add(g.add(0.97, shade), g.add(g.lin(grit, 0.14, -0.07), g.lin(open_, -0.25))))
    col = g.mix(joint, col, g.tint(g.rgb(*srgb(172, 170, 162)), g.lin(grit, 0.1, 0.95)))
    rough = g.sat(g.add(0.88, g.lin(grit, 0.08)))
    height = g.sat(g.add(g.add(0.6, g.lin(joint, -0.25)), g.add(g.lin(open_, -0.35), g.lin(grit, 0.1, -0.05))))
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
    'galv': (galv, 3.0, 0.6, 2048, 512),
    'stainless': (stainless, 3.0, 0.3, 2048, 256),
    'castiron': (castiron, 3.0, 0.6, 2048, 512),
    'rebar': (rebar, 3.0, 0.050265, 4096, 64),
    'checker': (checker, 1.0, 1.0, 1024, 1024),
    'gfrp': (gfrp, 3.0, 0.6, 2048, 512),
    'cfrp': (cfrp, 0.512, 0.192, 2048, 768),
    'pvc': (pvc, 3.0, 0.3, 1024, 128),
    'precast': (precast, 3.0, 1.2, 2048, 820),
    'sandstone': (sandstone, 2.0, 0.8, 2048, 820),
    'oak': (oak, 3.0, 0.9, 2048, 1024),
    'oak_end': (oak_end, 0.30, 0.30, 768, 768),
    'endgrain': (endgrain, 0.30, 0.30, 768, 768),
    'pole': (pole, 3.0, 0.471239, 2048, 512),
    'glulam': (glulam, 3.0, 0.8048, 2048, 1024),
    'glulam_end': (glulam_end, 0.09, 0.315, 256, 896),
    'lvl': (lvl, 3.0, 0.6866, 2048, 1024),
    'lvl_end': (lvl_end, 0.045, 0.30, 180, 1200),
    'clt': (clt, 3.0, 1.2, 2048, 820),
    'clt_edge': (clt_edge, 3.0, 0.10, 3072, 128),
    'clt_end': (clt_end, 1.2, 0.10, 1536, 128),
    'osb': (osb, 2.4, 1.2, 2048, 1024),
    'osb_edge': (osb_edge, 2.4, 0.018, 2048, 32),
    'bamboo': (bamboo, 3.0, 0.314159, 2048, 256),
    'bamboo_end': (bamboo_end, 0.10, 0.10, 256, 256),
    'wpc': (wpc, 3.0, 0.3, 2048, 256),
    'hessian': (hessian, 0.6, 0.3, 1024, 512),
    'wovenpp': (wovenpp, 0.9, 0.9, 1536, 1536),
    'kraft': (kraft, 0.5, 0.3, 768, 460),
    'brick': (brick, 0.43, 0.215, 768, 384),
    'brickpack': (brickpack, 0.9, 0.78, 1024, 896),
    'granite': (granite, 1.0, 1.0, 1024, 1024),
    'lead': (lead, 0.5, 0.5, 384, 384),
    'drum': (drum, 1.822, 0.88, 1024, 512),
    'ibc': (ibc, 1.2, 1.16, 1024, 1024),
    'packend': (packend, 1.2, 0.75, 1280, 800),
    'slabstack': (slabstack, 0.6, 0.5, 768, 640),
    'spruce_ply': (spruce_ply, 2.4, 1.2, 2048, 1024),
    'mdf': (mdf, 1.2, 1.2, 768, 768),
    'mdf_edge': (mdf_edge, 1.2, 0.018, 1024, 16),
    'chipboard': (chipboard, 1.2, 1.2, 1536, 1536),
    'fibrecement': (fibrecement, 1.2, 1.2, 1024, 1024),
    'foam': (foam, 1.2, 1.2, 1024, 1024),
    'render': (render, 2.4, 1.2, 1536, 768),
    'cladding': (cladding, 2.4, 1.2, 2048, 1024),
    'brickwork': (brickwork, 2.4, 1.2, 2048, 1024),
    'membrane': (membrane, 2.4, 1.2, 1024, 512),
    'rooftile': (rooftile, 2.4, 1.2, 2048, 1024),
    'blockwork': (blockwork, 1.8, 0.9, 2048, 1024),
    'claytile': (claytile, 2.04, 1.2, 2048, 1024),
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
