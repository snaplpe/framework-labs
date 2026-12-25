// Laying things out: smooth lines through points, and things set along them.
export type P2 = [number, number];
/** A smooth line through points. */
export function bow(P: P2[], n = 14): P2[] { const o: P2[] = []; for (let i = 0; i + 1 < P.length; i++) for (let k = 0; k < n; k++) { const t = k / n, a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)]; o.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t)) as P2); } o.push(P[P.length - 1]); return o; }
/** Places every `step` metres along a line, each turned so that its x runs along it: x, z, turn, size. */
export function along(P: P2[], step: number, skip?: (i: number) => boolean): number[] { const o: number[] = []; let left = 0, n = 0; for (let i = 0; i + 1 < P.length; i++) { const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1], l = Math.hypot(dx, dz); while (left < l) { if (!skip?.(n)) o.push(P[i][0] + dx * left / l, P[i][1] + dz * left / l, Math.atan2(-dz, dx), 1); n++; left += step; } left -= l; } return o; }
