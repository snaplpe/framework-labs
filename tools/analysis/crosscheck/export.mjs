// Writes every benchmark and cross-check model as plain JSON for the other solvers' scripts to read, with each member's
// length and local axes as this engine has them.   node tools/analysis/crosscheck/export.mjs <file>
import { writeFileSync } from 'node:fs';
import { BENCHMARKS } from '../../../src/analysis/benchmarks/catalog.ts';
import { CROSS } from '../../../src/analysis/crosscheck/models.ts';
import { labModels } from '../../../src/analysis/crosscheck/labModels.ts';
import { PLATE_BENCHMARKS } from '../../../src/analysis/benchmarks/plates.ts';
import { localAxes } from '../../../src/analysis/frame.ts';
import { laminate } from '../../../src/analysis/laminate.ts';
import { plateGeometry } from '../../../src/analysis/plate.ts';
import { solve } from '../../../src/analysis/solve.ts';

const plus = (p, o) => (o ? [p[0] + o[0], p[1] + o[1], p[2] + o[2]] : p);      // a member with a stiff arm starts where the arm ends
const out = [...BENCHMARKS.map((b) => ({ id: b.id, title: b.title, model: b.model })), ...PLATE_BENCHMARKS.map((b) => ({ id: b.id, title: b.title, model: b.model })), ...CROSS, ...await labModels()].map(({ id, title, model }) => {
  const at = new Map(model.nodes.map((p) => [p.id, p.at]));
  // `inactive`: the directions nothing is stiff in (the rotations of a joint where only truss bars meet, say). Most solvers need those held by hand.
  // a plate with layers: the direction its layers call 1 (its grain, or left out the plate's own x), and its stiffness in shear through
  // the thickness as this engine works it out from the layers (OpenSees's layered section has a plainer rule for that: see the README)
  const plates = (model.plates ?? []).map((p) => (p.layers ? { ...p, grain: p.along ?? plateGeometry(p.nodes.map((n) => at.get(n)), p.id).axes[0], shear: laminate(p.layers).S } : p));
  return { id, title, inactive: solve(model).inactive, model: { ...model, plates, members: model.members.map((m) => ({ ...m, axes: localAxes(plus(at.get(m.from), m.offset?.from), plus(at.get(m.to), m.offset?.to), m.roll ?? 0) })) } };
});
writeFileSync(process.argv[2], JSON.stringify(out));
console.log(`${out.length} models written to ${process.argv[2]}`);
