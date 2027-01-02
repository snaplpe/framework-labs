// How much the answers for a building move when its panels are cut finer.
//
// The same scene is converted and solved at each mesh size, coarsest first, and the movement at a few places is read off each
// time. If the answers hardly move from one size to the next, the mesh is fine enough for them; if they move, the coarser
// answer was that far out. A fixing is joined at points no further apart than the mesh size, so cutting finer also joins the
// parts at more points: both effects are in the figures.

import { AnalysisError, type Vec3 } from '../model.ts';
import { movementAt } from '../results.ts';
import { solve } from '../solve.ts';
import { fromLab, type LabScene, type Options } from './fromLab.ts';
import type { LabCatalogue } from './roles.ts';

export interface MeshRun {
  mesh: number;                         // m: no plate longer than this along a side
  nodes: number; plates: number; members: number;
  seconds: number;                      // to solve
  carried: number;                      // N: what the supports carry, upwards
  balance: number;                      // loads plus reactions, as a share of the loads: should be nothing
  most: { at: Vec3; moved: number };    // where it moves most at this size, and how far (m)
  probes: number[];                     // how far each probe place moves (m); not a number where the place is on no plate at this size
}
export interface MeshCheck {
  runs: MeshRun[];
  probes: Vec3[];                       // the places read off at every size
  change: number[];                     // from each size to the next: the largest change in a probe or in the largest movement, as a share of the finest size's value
}

/**
 * `sizes`: the mesh sizes, coarsest first. `probes`: the places to read off; left out, the place that moves most at the coarsest
 * size and the highest node of the building.
 */
export function meshCheck(scene: LabScene, cat: LabCatalogue, options: Options = {}, sizes: number[] = [0.75, 0.375, 0.1875], probes?: Vec3[]): MeshCheck {
  if (sizes.length < 2) throw new RangeError('a mesh check needs two mesh sizes or more');
  const size = (u: ArrayLike<number>) => Math.hypot(u[0], u[1], u[2]), runs: MeshRun[] = [];
  let places = probes;
  for (const mesh of sizes) {
    const c = fromLab(scene, cat, { ...options, mesh });
    if (!c.model) throw new AnalysisError('bad-model', c.report.notes.find((n) => /nothing here to analyse/i.test(n)) ?? 'There is nothing here to analyse.');
    const started = Date.now(), k = solve(c.model).cases.weight, seconds = (Date.now() - started) / 1000;
    const most = c.model.nodes.reduce((best, n) => (size(k.u[n.id]) > best.moved ? { at: n.at, moved: size(k.u[n.id]) } : best), { at: c.model.nodes[0].at, moved: -1 });
    places ??= [most.at, c.model.nodes.reduce((best, n) => (n.at[1] > best.at[1] ? n : best)).at];
    runs.push({ mesh, nodes: c.model.nodes.length, plates: c.model.plates?.length ?? 0, members: c.model.members.length, seconds, carried: Object.values(k.reactions).reduce((t, r) => t + r[1], 0), balance: k.balance.relative, most,
      probes: places.map((p) => { const here = movementAt(c.model!, k, p); return here ? size(here.u) : NaN; }) });
  }
  const last = runs[runs.length - 1];
  const change = runs.slice(1).map((r, q) => Math.max(Math.abs(r.most.moved - runs[q].most.moved) / last.most.moved, ...r.probes.map((v, p) => Math.abs(v - runs[q].probes[p]) / last.probes[p]).filter((v) => !Number.isNaN(v))));
  return { runs, probes: places!, change };
}
