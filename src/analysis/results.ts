// Reading a solved member anywhere along its length: the internal forces at a cut, and how far that point has moved.
// Both are exact for the loads the engine takes (point loads and loads that vary in a straight line): the forces come from
// balancing the part of the member before the cut, the movement from adding up its curvature from the `from` end.
// Signs are in CONVENTIONS.md section 8.

import type { CaseResult, LocalLoad, MemberResult, Station, Vec3 } from './model.ts';
import { pointwise } from './frame.ts';

const GAUSS = [[-Math.sqrt(0.6), 5 / 9], [0, 8 / 9], [Math.sqrt(0.6), 5 / 9]];

/** N, Vy, Vz, T, My, Mz at distance x (just before any point load that sits exactly there). */
export function forcesAt(m: MemberResult, x: number): [number, number, number, number, number, number] {
  const e = m.ends.from;
  // everything acting on the part of the member before the cut, as a force and as a moment about the cut
  let fx = e[0], fy = e[1], fz = e[2], mx = e[3], my = e[4] + x * e[2], mz = e[5] - x * e[1];
  pointwise(m.loads, x, (s, f, mo) => {
    fx += f[0]; fy += f[1]; fz += f[2]; my -= (s - x) * f[2]; mz += (s - x) * f[1];
    if (mo) { mx += mo[0]; my += mo[1]; mz += mo[2]; }
  });
  return [-fx, -fy, -fz, -mx, -my, -mz];
}

/** Where along the member something changes abruptly: the places an integral has to stop and start again. */
function breaks(loads: LocalLoad[], x: number): number[] {
  const at = [0, x];
  for (const q of loads) { if (q.type === 'point') { if (q.a > 0 && q.a < x) at.push(q.a); } else { if (q.a > 0 && q.a < x) at.push(q.a); if (q.b > 0 && q.b < x) at.push(q.b); } }
  return at.sort((a, b) => a - b);
}

/** Internal forces and movement at distance x from the `from` end of a solved member. */
export function stationOf(m: MemberResult, x: number): Station {
  const [N, Vy, Vz, T, My, Mz] = forcesAt(m, x), u0 = m.u.from, k = m.stiff;
  let ux = u0[0], uy = u0[1] + u0[5] * x, uz = u0[2] - u0[4] * x;
  const at = breaks(m.loads, x);
  for (let i = 0; i + 1 < at.length; i++) {
    const half = (at[i + 1] - at[i]) / 2, mid = (at[i + 1] + at[i]) / 2;
    if (half <= 0) continue;
    for (const [g, wt] of GAUSS) {
      const s = mid + half * g, f = forcesAt(m, s), w = wt * half;
      ux += w * f[0] / k.EA;
      uy += w * (x - s) * f[5] / k.EIz; if (k.GAsy > 0) uy += w * f[1] / k.GAsy;
      uz -= w * (x - s) * f[4] / k.EIy; if (k.GAsz > 0) uz += w * f[2] / k.GAsz;
    }
  }
  const [ax, ay, az] = m.axes;
  const d: Vec3 = [ux * ax[0] + uy * ay[0] + uz * az[0], ux * ax[1] + uy * ay[1] + uz * az[1], ux * ax[2] + uy * ay[2] + uz * az[2]];
  return { x, N, Vy, Vz, T, My, Mz, u: [ux, uy, uz], d };
}

/** Internal forces and movement at distance x along one member of a solved load case. */
export function stationAt(result: CaseResult, member: string, x: number): Station {
  const m = result.members[member];
  if (!m) throw new Error(`there is no member ${member} in this result`);
  return stationOf(m, Math.min(Math.max(x, 0), m.L));
}

/** The distances stations are put at: `count` of them evenly from end to end, and one wherever a load starts, stops or sits. */
export function stationPlaces(L: number, loads: LocalLoad[], count: number): number[] {
  const at: number[] = [];
  for (let i = 0; i < count; i++) at.push(i === count - 1 ? L : L * i / (count - 1));
  for (const q of loads) { if (q.type === 'point') at.push(q.a); else at.push(q.a, q.b); }
  at.sort((a, b) => a - b);
  return at.filter((v, i) => i === 0 || v - at[i - 1] > 1e-12 * L);
}
