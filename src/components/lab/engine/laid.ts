// Bricks and blocks that stand out of their mortar. The wall maps are laid in metres, so where every brick lies on them is known: in Max each one is a little block of its own, its face a
// few millimetres in front of the joint, a hair proud or shy of its neighbour and never quite in line with it, which is what makes a brick wall catch the light the way it does.
export interface Bond { c: number; l: number; j: number; d: number }      // height of a course, length from one brick to the next, width of a joint, how far the joints are set back, m
export const BONDS: Record<string, Bond> = { brickwork: { c: 0.075, l: 0.24, j: 0.010, d: 0.006 }, blockwork: { c: 0.225, l: 0.45, j: 0.010, d: 0.005 } };

const any = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
type P3 = [number, number, number];
/** Every brick between u0 and u1 along the wall and v0 and v1 up it, as four-cornered faces in (along, up, out of the joint), anticlockwise seen from in front.
 *  rim: how a brick ends where the wall does: 'square' straight back, 'eased' with its arris taken off, 'open' just short of it (the wall round the corner has the arris). */
export function laid(b: Bond, u0: number, u1: number, v0: number, v1: number, rim: 'square' | 'eased' | 'open', face: (c: P3[], n: P3[]) => void) {
  const e = 0.0013, near = b.j / 2 + 0.002;
  for (let j = Math.floor(v0 / b.c + 1e-6); j * b.c < v1 - 1e-4; j++) for (let off = ((j % 2) + 2) % 2 ? b.l / 2 : 0, i = Math.floor((u0 - off) / b.l + 1e-6); i * b.l + off < u1 - 1e-4; i++) {
    let a0 = i * b.l + off + b.j / 2, a1 = a0 + b.l - b.j, c0 = j * b.c + b.j / 2, c1 = c0 + b.c - b.j; const L = a0 < u0 + near, R = a1 > u1 - near, B = c0 < v0 + near, T = c1 > v1 - near;
    if (L) a0 = u0; if (R) a1 = u1; if (B) c0 = v0; if (T) c1 = v1; if (a1 - a0 < 0.014 || c1 - c0 < 0.014) continue;
    const at = L || R || B || T, k = at && rim !== 'square' ? 0 : 1, h = b.d + k * 0.0011 * (any(i, j) - 0.5), tu = k * 0.007 * (any(j, i + 9) - 0.5), tv = k * 0.018 * (any(i + 31, j) - 0.5), um = (a0 + a1) / 2, vm = (c0 + c1) / 2, H = (u: number, v: number) => h + tu * (u - um) + tv * (v - vm);
    const inset = (on: boolean) => (on && rim === 'square' ? 0 : e), p0 = a0 + inset(L), p1 = a1 - inset(R), q0 = c0 + inset(B), q1 = c1 - inset(T), l = Math.hypot(tu, tv, 1), n: P3 = [-tu / l, -tv / l, 1 / l];
    const F: P3[] = [[p0, q0, H(p0, q0)], [p1, q0, H(p1, q0)], [p1, q1, H(p1, q1)], [p0, q1, H(p0, q1)]]; face(F, [n, n, n, n]);
    // its sides, down to the mortar; round the corner of a wall just the eased arris
    const G: P3[] = [[a0, c0, 0], [a1, c0, 0], [a1, c1, 0], [a0, c1, 0]], out: P3[] = [[0, -1, 0], [1, 0, 0], [0, 1, 0], [-1, 0, 0]];
    [B, R, T, L].forEach((r, s) => {
      if (r && rim === 'open') return; const t = (s + 1) % 4, z = r && rim === 'eased' ? b.d - e : 0, o = out[s], m: P3 = r && rim === 'square' ? o : [o[0] * 0.78, o[1] * 0.78, 0.626];
      face([[G[s][0], G[s][1], z], [G[t][0], G[t][1], z], F[t], F[s]], [m, m, m, m]);
    });
  }
}
