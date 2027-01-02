"""Writes a scratch copy of the engine's plate element with three switches (environment variables), for odd_shapes.sh.

SHEAR_AT_CENTRE   the shear through the thickness turned into x and y with the directions of the plate's two natural lines taken
                  at the middle of the plate (their lengths still taken at each point): OpenSees's rule
NO_EXTRA_SHAPES   without the two extra in-plane shapes: the plain four-node plate, as OpenSees's is with -noeas
STALE_MIDDLE      the part of the turning tie taken at the middle worked out with the plate's shape as it is at the last of the
                  four integration points: what OpenSees does with -noeas, where that shape is not worked out again for the middle
If the element has changed so that a line below is no longer found, this stops: the experiment then needs writing again.
"""
import sys
src, out = sys.argv[1], sys.argv[2]
s = open(src + '/plate.ts').read()
def swap(a, b):
    global s
    assert s.count(a) == 1, 'the element has changed: ' + a[:60]
    s = s.replace(a, b)
swap("from './laminate.ts'", "from '" + src + "/laminate.ts'"); swap("from './model.ts'", "from '" + src + "/model.ts'")
swap("""  return [a.map((v, k) => (s.yb * v - s.ya * b[k]) / s.det), a.map((v, k) => (-s.xb * v + s.xa * b[k]) / s.det)];""",
"""  if (process.env.SHEAR_AT_CENTRE) {
    const c0 = shapes(g, 0, 0), la = Math.hypot(s.xa, s.ya), lb = Math.hypot(s.xb, s.yb), la0 = Math.hypot(c0.xa, c0.ya), lb0 = Math.hypot(c0.xb, c0.yb);
    return [a.map((v, k) => (lb * c0.yb / lb0 * v - la * c0.ya / la0 * b[k]) / s.det), a.map((v, k) => (-lb * c0.xb / lb0 * v + la * c0.xa / la0 * b[k]) / s.det)];
  }
  return [a.map((v, k) => (s.yb * v - s.ya * b[k]) / s.det), a.map((v, k) => (-s.xb * v + s.xa * b[k]) / s.det)];""")
swap("""    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) v -= Kua[i * 4 + a] * inv[a * 4 + b] * Kua[j * 4 + b];""",
"""    if (!process.env.NO_EXTRA_SHAPES) for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) v -= Kua[i * 4 + a] * inv[a * 4 + b] * Kua[j * 4 + b];""")
swap("""    for (let i = 0; i < 4; i++) { d[6 * i] = here * s.dy[i] / 2 + middle * centre.dy[i] / 2; d[6 * i + 1] = -here * s.dx[i] / 2 - middle * centre.dx[i] / 2; d[6 * i + 5] = here * s.N[i] + middle * centre.N[i]; }""",
"""    let mid = centre;
    if (process.env.STALE_MIDDLE) {
      const last = shapes(g, -GAUSS, GAUSS), a0 = XI.map((x) => x / 4), b0 = ETA.map((e) => e / 4);
      mid = { ...centre, dx: a0.map((v, i) => (last.yb * v - last.ya * b0[i]) / last.det), dy: a0.map((v, i) => (-last.xb * v + last.xa * b0[i]) / last.det) };
    }
    for (let i = 0; i < 4; i++) { d[6 * i] = here * s.dy[i] / 2 + middle * mid.dy[i] / 2; d[6 * i + 1] = -here * s.dx[i] / 2 - middle * mid.dx[i] / 2; d[6 * i + 5] = here * s.N[i] + middle * mid.N[i]; }""")
open(out, 'w').write(s)
