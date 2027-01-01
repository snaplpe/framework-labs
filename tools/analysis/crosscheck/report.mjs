// Prints how this engine's answers differ from another solver's.   node tools/analysis/crosscheck/report.mjs <reference.json> [limit]
import { readFileSync } from 'node:fs';
import { BENCHMARKS } from '../../../src/analysis/benchmarks/catalog.ts';
import { CROSS } from '../../../src/analysis/crosscheck/models.ts';
import { differences } from '../../../src/analysis/crosscheck/compare.ts';
const ref = JSON.parse(readFileSync(process.argv[2], 'utf8')), limit = Number(process.argv[3] ?? 1e-9);
let worst = 0, n = 0;
for (const { id, model } of [...BENCHMARKS, ...CROSS]) for (const d of differences(id, model, ref)) {
  const w = Math.max(d.movement, d.rotation, d.force, d.moment); worst = Math.max(worst, w); n++;
  if (w > limit) console.log(`${id} ${d.case}: movement ${d.movement.toExponential(1)} rotation ${d.rotation.toExponential(1)} force ${d.force.toExponential(1)} moment ${d.moment.toExponential(1)}`);
}
console.log(`${ref.tool} ${ref.version}: ${n} load cases compared, largest difference ${worst.toExponential(2)}`);
