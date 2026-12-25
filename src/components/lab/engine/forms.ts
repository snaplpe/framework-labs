// What the structural parts have, in Max, that a plain length of their section does not show: the ribs of a reinforcing bar, the nodes of bamboo, the flutes and mouldings of an iron
// column, the laps of roof tiles, the sockets of pipes, the hoops round a scaffold board. Only for the eye: the physics goes by the section as it is.
import { noise } from './shards.ts';

type P2 = [number, number];
// A raised ring round the outline: from its place along the part, how far it stands out at each step. `trim`: it is made of the other material (hoop iron).
export interface Band { at: number; shape: P2[]; trim?: boolean }
export interface Form {
  outline?(o: P2[], scale: [number, number]): P2[];            // the outline the eye sees
  rings?(L: number): number[];                                 // where along the part extra rings of points are needed
  steps?(L: number): number[];                                 // where its surface jumps
  out?(X: number, t: number, L: number, r: number, side: number): number;    // how far out the surface stands: at X, a fraction t of the way round, for a part L long and r in radius; `side`: just before (-1) or just after (1) a step
  lift?(X: number, y: number, side: number): number;           // for flat parts: how much higher the upper face lies
  bands?(L: number): Band[];
  bond?: string;                                               // laid brick by brick on its outer face (see laid.ts)
  bed?: [number, number][];                                    // a bed of mortar under both its edges, on long runs: (out, up) from its middle, from the top down
  along?: number;                                              // ... in courses along the part instead of up it, to this height
}

const bump = (x: number, w: number) => { const t = Math.abs(x) / w; return t >= 1 ? 0 : (1 - t * t) * (1 - t * t); }, ease = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const range = (a: number, b: number, d: number) => { const n = Math.max(1, Math.round((b - a) / d)); return Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n); };
const ring = (n: number, r: number): P2[] => Array.from({ length: n }, (_, i) => { const a = 2 * Math.PI * i / n; return [r * Math.cos(a), r * Math.sin(a)]; });
const radius = (o: P2[]) => o.reduce((s, p) => s + Math.hypot(p[0], p[1]), 0) / o.length;
// profile of mouldings, from the end inwards: how far in, how far out (at the size the column was drawn: 75 mm radius)
const profile = (p: P2[], x: number) => { if (x <= p[0][0]) return p[0][1]; for (let i = 1; i < p.length; i++) if (x <= p[i][0]) { const a = p[i - 1], b = p[i]; return b[0] - a[0] < 1e-9 ? b[1] : a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); } return p[p.length - 1][1]; };
const round = (x0: number, x1: number, from: number, to: number, out: number, n = 7): P2[] => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [x0 + (x1 - x0) * t, from + (to - from) * t + out * Math.sin(Math.PI * t)]; });
const FOOT: P2[] = [[0, 0.030], [0.045, 0.030], [0.0455, 0.022], ...round(0.0455, 0.085, 0.022, 0.016, 0.010), [0.0855, 0.011], [0.095, 0.011], ...round(0.0955, 0.13, 0.011, 0.007, -0.006), [0.1305, 0.009], [0.137, 0.009], [0.1375, 0.0], [0.16, 0.0]];
const HEAD: P2[] = [[0, 0.036], [0.022, 0.036], [0.0225, 0.030], ...round(0.0225, 0.062, 0.030, 0.008, 0.007), [0.0625, 0.005], [0.12, 0.002], ...round(0.12, 0.138, 0.002, 0.002, 0.007), [0.1385, 0.0], [0.16, 0.0]];
const NODES = 0.3347, NODE0 = 0.225;                         // as they are painted on the map of the culm
const socket = (w: number, h: number): P2[] => [[-w / 2 - 0.0015, 0], [-w / 2, h * 0.85], [-w / 2 + 0.002, h], [w / 2 - 0.002, h], [w / 2, h * 0.85], [w / 2 + 0.0015, 0]];

export const BOARDS = (sz: number) => Math.max(1, Math.round(10 * sz));      // how many boards there are on a wall panel, by its width
export const FORMS: Record<string, Form> = {
  rebar: {                                                   // two ribs along it, and slanting ones across both halves, 10 mm apart
    outline: (o) => ring(20, radius(o)), rings: (L) => range(0, L, 0.00165),
    out: (X, t, _L, r) => { const h = (t * 2) % 1, s = Math.min(h, 1 - h), along = 0.075 * bump(s, 0.07), f = ((X + 0.006 * Math.cos(2 * Math.PI * (h * 0.5)) + (t > 0.5 ? 0.005 : 0)) / 0.01) % 1; return r * (-0.05 + Math.max(along, 0.15 * bump(((f + 1) % 1) - 0.5, 0.26) * ease(0.02, 0.14, s))); },
  },
  bamboo: {
    outline: (o) => ring(40, radius(o)), rings: (L) => { const r: number[] = [...range(0, L, 0.06)]; for (let x = NODE0; x < L + 0.05; x += NODES) r.push(...[-0.05, -0.03, -0.018, -0.011, -0.007, -0.004, -0.002, 0, 0.002, 0.0045, 0.007, 0.010, 0.015, 0.025, 0.045].map((d) => x + d)); return r; },
    out: (X, t, _L, r) => { const d = X - (NODE0 + NODES * Math.round((X - NODE0) / NODES)), k = r / 0.05; return k * (0.0024 * bump(d + 0.009, 0.034) + 0.0036 * bump(d - 0.0065, 0.013) - 0.0026 * bump(d, 0.0045) + 0.0006 * (noise(X * 5, 6 * Math.cos(6.283 * t), 6 * Math.sin(6.283 * t)) - 0.5)); },
  },
  pole: {                                                    // peeled, not turned: never quite round, a swelling at every knot
    outline: (o) => ring(40, radius(o)), rings: (L) => range(0, L, 0.035),
    out: (X, t, _L, r) => { const c = Math.cos(6.283 * t), s = Math.sin(6.283 * t); let h = 0.05 * (noise(X * 1.1 + 3, c * 1.3, s * 1.3) - 0.5) + 0.022 * (noise(X * 4.3 + 17, c * 3.1, s * 3.1) - 0.5); for (let i = 0; i < 5; i++) { const x0 = 0.31 + 0.61 * i + 0.17 * Math.sin(i * 7.7), a = i * 2.4; h += 0.034 * bump(X - x0, 0.085) * bump(((t - a / 6.283) % 1 + 1.5) % 1 - 0.5, 0.12); } return r * h; },
  },
  iron_column: {
    outline: (o) => ring(100, radius(o)), rings: (L) => { const e = [0, 0.02, ...FOOT.map((p) => p[0]), 0.158, 0.175, 0.19, 0.21, 0.23], h = [...HEAD.map((p) => p[0]), 0.158, 0.175, 0.19, 0.21, 0.23]; return [...e, ...h.map((x) => L - x), ...range(0.25, L - 0.25, 0.25)]; },
    out: (X, t, L, r) => { const k = r / 0.075, a = X / k, b = (L - X) / k; if (a < 0.16) return k * profile(FOOT, a); if (b < 0.16) return k * profile(HEAD, b); const on = ease(0.165, 0.215, a) * ease(0.165, 0.215, b), f = (t * 20) % 1; return -k * 0.0062 * on * Math.sqrt(Math.max(0, 1 - Math.pow((f - 0.5) / 0.42, 2))); },
  },
  conc_pipe: {                                               // a socket at one end, a spigot that goes into the next one at the other
    rings: (L) => [0, 0.004, 0.09, 0.1, 0.115, 0.13, 0.145, 0.16, ...range(0.2, L - 0.1, 0.1), L - 0.0705, L - 0.07, L - 0.004, L],
    out: (X, t, L, r) => { const k = r / 0.2; return k * (0.024 * (1 - ease(0.1, 0.16, X)) - 0.004 * (1 - Math.min(1, X / 0.004)) - (X > L - 0.07 ? 0.014 + 0.004 * Math.max(0, (X - L + 0.004) / 0.004) : 0) + 0.0012 * (noise(X * 9, 5 * Math.cos(6.283 * t), 5 * Math.sin(6.283 * t)) - 0.5)); },
  },
  pvc_pipe: {
    outline: (o) => ring(48, radius(o)), rings: (L) => [0, 0.001, 0.003, 0.012, ...range(0.014, 0.034, 0.002), 0.036, 0.07, 0.074, 0.078, 0.082, ...range(0.1, L, 0.25)],
    out: (X, _t, _L, r) => (r / 0.055) * (0.0038 * (1 - ease(0.07, 0.082, X)) - 0.001 * (1 - Math.min(1, X / 0.003)) + 0.0046 * Math.sqrt(Math.max(0, 1 - Math.pow((X - 0.024) / 0.01, 2)))),
  },
  downpipe: { outline: (o) => ring(40, radius(o)), bands: (L) => [{ at: 0.035, shape: socket(0.066, 0.0032) }, { at: 0.068, shape: socket(0.008, 0.005) }, ...[0.28, 0.72].flatMap((f) => [{ at: f * L, shape: socket(0.026, 0.0042) }, { at: f * L - 0.0125, shape: socket(0.003, 0.0052) }, { at: f * L + 0.0125, shape: socket(0.003, 0.0052) }])] },
  gutter: { bands: (L) => [0.12, 0.5, 0.88].flatMap((f, i) => (i === 1 ? [{ at: f * L, shape: socket(0.075, 0.0026) }, { at: f * L - 0.036, shape: socket(0.005, 0.0044) }, { at: f * L + 0.036, shape: socket(0.005, 0.0044) }] : [{ at: f * L, shape: socket(0.03, 0.0032) }])) },
  scaffold_board: { bands: (L) => [{ at: 0.024, trim: true, shape: [[-0.0125, 0], [-0.0125, 0.0011], [0.0125, 0.0011], [0.0125, 0]] }, { at: L - 0.024, trim: true, shape: [[-0.0125, 0], [-0.0125, 0.0011], [0.0125, 0.0011], [0.0125, 0]] }] },
  ridge: { bands: (L) => range(0, L, 0.45).slice(1, -1).map((at) => ({ at, shape: [[-0.03, 0], [-0.029, 0.006], [-0.024, 0.0085], [0.012, 0.0075], [0.014, 0]] })) },
  ridge_clay: { bands: (L) => Array.from({ length: Math.max(1, Math.round(L / 0.45)) }, (_, i) => ({ at: 0.026 + i * L / Math.max(1, Math.round(L / 0.45)), shape: [[-0.025, 0], [-0.024, 0.006], [-0.019, 0.009], [0.014, 0.008], [0.018, 0.0055], [0.02, 0]] })), bed: [[0.1005, -0.040], [0.0925, -0.062], [0.0905, -0.085], [0.0935, -0.112]] },      // (a long run is a row of them, each over the end of the next)
  wall_clad: {                                               // ten boards with a shadow gap between them
    outline: (o, [sy, sz]) => { const y = Math.max(...o.map((p) => p[0])), z1 = Math.max(...o.map((p) => p[1])), out: P2[] = [], n = BOARDS(sz), w = 2 * z1 / n, g = 0.0035, d = 0.011 * sy, e = 0.0015; for (let i = 0; i < n; i++) { const a = -z1 + i * w, b = a + w; out.push([y - d, i ? a + 1e-5 : a], ...(i ? [[y - d, a + g] as P2] : []), [y - e, a + g], [y, a + g + e], [y, b - g - e], [y - e, b - g], [y - d, b - g]); } out.push([y - d, z1], [-y, z1], [-y, -z1]); return out.filter((p, i) => { const q = out[(i + 1) % out.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 2e-5; }); },
  },
  wall_brick: { outline: (o, [sy]) => { const y = Math.max(...o.map((p) => p[0])), d = 0.006 * sy; return o.map((p) => (p[0] > y - 1e-4 ? [p[0] - d, p[1]] : p)); }, bond: 'brickwork' },
  plinth: { outline: (o, [, sz]) => { const y0 = Math.min(...o.map((p) => p[0])), z = Math.max(...o.filter((p) => p[0] < y0 + 0.01).map((p) => p[1])); return o.map((p) => (Math.abs(p[1] - z) < 1e-4 ? [p[0], p[1] - 0.006 * sz] : p)); }, bond: 'brickwork', along: 0.225 },
  roof_tiles: { steps: (L) => range(0, Math.ceil(L / 0.3 - 1e-6) * 0.3, 0.3).slice(1, -1), lift: (X, y, side) => { if (y < 0) return 0; const k = X / 0.3 + side * 1e-4, f = k - Math.floor(k); return 0.015 * f - 0.0075; } },
};
