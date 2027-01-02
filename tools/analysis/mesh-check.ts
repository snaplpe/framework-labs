// How much the answers for one of the lab's ready-made buildings move when its panels are cut finer.
//   node tools/analysis/mesh-check.ts house [0.75,0.375,0.1875]
import { meshCheck } from '../../src/analysis/lab/meshCheck.ts';
import { LAB, labScene } from '../../src/analysis/tests/labScenes.ts';

const name = (process.argv[2] ?? 'house') as Parameters<typeof labScene>[0], sizes = process.argv[3] ? process.argv[3].split(',').map(Number) : [0.75, 0.375, 0.1875];
const { scene, mass } = await labScene(name), check = meshCheck(scene, LAB, { mass }, sizes), mm = (v: number) => (Number.isNaN(v) ? '     -' : (v * 1000).toFixed(4).padStart(9));
console.log(`${name}: probes at ${check.probes.map((p) => `(${p.map((v) => v.toFixed(2)).join(', ')})`).join(' and ')}`);
console.log('  mesh     nodes   plates  members  solved   on supports   moves most    at the probes (mm)');
for (const r of check.runs) console.log(`${r.mesh.toFixed(4).padStart(6)} ${String(r.nodes).padStart(9)} ${String(r.plates).padStart(8)} ${String(r.members).padStart(8)} ${(r.seconds.toFixed(1) + ' s').padStart(7)} ${((r.carried / 9810).toFixed(2) + ' t').padStart(13)} ${mm(r.most.moved)} mm ${r.probes.map(mm).join(' ')}`);
check.change.forEach((c, k) => console.log(`from ${check.runs[k].mesh} to ${check.runs[k + 1].mesh} m the answers moved by up to ${(c * 100).toFixed(1)}% of their finest value`));
