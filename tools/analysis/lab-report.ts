// Builds one of the lab's ready-made buildings without a browser, converts it to an engineering model and prints what the
// converter made of it and what the solver says.      node tools/analysis/lab-report.ts tower [scene.json]
// With a file name, the saved scene and the lab's mass for every part are written there too.
import { writeFileSync } from 'node:fs';
import { fromLab } from '../../src/analysis/lab/fromLab.ts';
import { solve } from '../../src/analysis/solve.ts';
import { LAB, labScene } from '../../src/analysis/tests/labScenes.ts';

const name = (process.argv[2] ?? 'tower') as Parameters<typeof labScene>[0], { scene, mass } = await labScene(name), c = fromLab(scene, LAB, { mass });
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify({ scene, mass }));
console.log(`${name}: ${scene.parts.length} parts, ${scene.links.length} fixings, ${(mass.reduce((t, m) => t + m, 0) / 1000).toFixed(1)} t`);
for (const n of c.report.notes) console.log(' -', n);
const kinds: Record<string, Record<string, number>> = {};
c.parts.forEach((p, i) => { const k = (kinds[p.role] ??= {}); k[scene.parts[i].kind] = (k[scene.parts[i].kind] ?? 0) + 1; });
for (const [role, k] of Object.entries(kinds)) console.log(role.padEnd(11), Object.entries(k).map(([kind, n]) => `${n} ${kind}`).join(', '));
if (c.model) {
  const began = performance.now(), s = solve(c.model), k = s.cases.weight, t = (N: number) => `${(N / 9810).toFixed(1)} t`;
  console.log(`model: ${s.stats.nodes} nodes, ${s.stats.members} members, ${s.stats.plates} plates, ${c.model.supports.length} supports; solved in ${(performance.now() - began).toFixed(0)} ms`);
  console.log(`balance ${k.balance.relative.toExponential(1)}, residual ${k.residual.toExponential(1)}, warnings: ${s.warnings.length ? s.warnings.join(' | ') : 'none'}`);
  console.log(`supports carry ${t(Object.values(k.reactions).reduce((a, r) => a + r[1], 0))} (structure ${t(c.report.weight.structure)} + carried ${t(c.report.weight.carried)})`);
  const most = Object.entries(k.u).map(([id, u]) => [id, Math.hypot(u[0], u[1], u[2])] as const).sort((a, b) => b[1] - a[1])[0];
  const at = c.model.nodes.find((n) => n.id === most[0])!.at, mm = (v: number) => (v * 1000).toFixed(1);
  console.log(`moves most: node ${most[0]} at (${at.map((v) => v.toFixed(2)).join(', ')}), ${mm(most[1])} mm (${k.u[most[0]].slice(0, 3).map(mm).join(', ')})`);
}
