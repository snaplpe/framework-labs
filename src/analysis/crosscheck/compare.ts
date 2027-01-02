// Sets this engine's answers beside another solver's for the same models.

import type { Model, Six } from '../model.ts';
import { solve } from '../solve.ts';

export interface Reference {
  tool: string; version: string; notes: string;
  /** What the other solver's output is printed to, where it is not full precision: the smallest step in a movement, a rotation, a force, a moment. */
  resolution?: Record<string, Record<string, [number, number, number, number]>>;
  models: Record<string, { skipped?: string; cases?: Record<string, { u: Record<string, Six>; reactions: Record<string, Six> }> }>;
}
export interface Difference { model: string; case: string; movement: number; rotation: number; force: number; moment: number }

/**
 * For each load case: the largest difference in node movements, node rotations, reaction forces and reaction moments.
 * Each is given as a share of the largest value of its kind in that case, where a movement and a rotation, and a force and a
 * moment, are put on one scale through the size of the structure (so that two ways of rounding nought do not count as a difference).
 * A reaction is also measured against the largest single load of the case, for the cases whose loads balance among themselves.
 */
export function differences(id: string, model: Model, ref: Reference): Difference[] {
  const theirs = ref.models[id]?.cases;
  if (!theirs) return [];
  const ours = solve(model);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of model.nodes) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.at[k]); hi[k] = Math.max(hi[k], p.at[k]); }
  const span = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
  return Object.entries(theirs).map(([c, t]) => {
    const o = ours.cases[c], step = ref.resolution?.[id]?.[c] ?? [0, 0, 0, 0];
    const gap = (a: Record<string, Six>, b: Record<string, Six>, from: number, res: number) => {
      let diff = 0, size = 0;
      for (const node of Object.keys(b)) for (let k = from; k < from + 3; k++) { diff = Math.max(diff, Math.abs((a[node]?.[k] ?? 0) - b[node][k])); size = Math.max(size, Math.abs(b[node][k]), Math.abs(a[node]?.[k] ?? 0)); }
      return [Math.max(0, diff - res), size];            // a difference smaller than what the other solver prints to is no difference
    };
    const [dU, sU] = gap(o.u, t.u, 0, step[0]), [dR, sR] = gap(o.u, t.u, 3, step[1]), [dF, rF] = gap(o.reactions, t.reactions, 0, step[2]), [dM, rM] = gap(o.reactions, t.reactions, 3, step[3]);
    // Where the loads of a case balance among themselves (a patch pulled from both ends) the supports carry nothing and the reactions are
    // rounding: they are measured against the largest load put on a node or a member of that case, not against each other.
    const put = model.cases.find((k) => k.id === c), loads = [...(put?.nodeLoads ?? []), ...(put?.pointLoads ?? [])], most = (v?: number[]) => Math.max(0, ...(v ?? []).map(Math.abs));
    const sF = Math.max(rF, ...loads.map((l) => most(l.force))), sM = Math.max(rM, ...loads.map((l) => most(l.moment)));
    const share = (d: number, s: number) => (s > 0 ? d / s : 0);
    return { model: id, case: c, movement: share(dU, Math.max(sU, sR * span)), rotation: share(dR, Math.max(sR, sU / span)), force: share(dF, Math.max(sF, sM / span)), moment: share(dM, Math.max(sM, sF * span)) };
  });
}
