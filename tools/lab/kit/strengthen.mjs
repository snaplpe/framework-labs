// How strong the joints of a model have to be for it to stand where it is put. Puts it down nine ways (tests/stand.mjs), makes every joint that works too hard as much stronger as it
// needs, and writes down by how much: strength.json, which pack.mjs multiplies in.          node strengthen.mjs kind ...
import fs from 'fs';
import { stand } from '../tests/stand.mjs';
import { PIECES } from '../../../src/components/lab/engine/pieces.ts';
const file = new URL('./strength.json', import.meta.url), all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}, AIM = 0.5;
for (const kind of process.argv.slice(2)) {
  const K = PIECES[kind], by = {}; let last = '';
  for (let round = 0; round < 16; round++) {
    const use = {}, fell = new Set(); let worst = 0;
    stand(kind, (sim, o, way) => { if (!sim.objects.includes(o)) { fell.add(way.name); return false; } for (const j of sim.jointsOf(o)) if (j.T > 25) { const k = `${j.a}|${j.b}`; if (j.use > (use[k] ?? 0)) use[k] = j.use; if (j.use > worst) worst = j.use; } return true; }, 120);
    last = `round ${round}: works at ${(worst * 100).toFixed(0)}%${fell.size ? `, breaks ${fell.size} times` : ''}`; const hard = Object.entries(use).filter(([, u]) => u > AIM * 1.15); if (!hard.length) break;
    for (const [k, u] of hard) { const [a, b] = k.split('|'), f = Math.min(3, u / AIM); let hit = 0; for (const j of K.joints) { const x = K.pieces[j[0]].n, y = K.pieces[j[1]].n; if ((x === a && y === b) || (x === b && y === a)) { j[7] = Math.round(j[7] * f); j[8] = Math.round(j[8] * f); hit++; } } if (hit) by[k] = (by[k] ?? 1) * f; }
  }
  const was = all[kind] ?? {}; for (const [k, f] of Object.entries(by)) { const back = k.split('|').reverse().join('|'), key = was[back] !== undefined ? back : k; was[key] = +((was[key] ?? 1) * f).toPrecision(2); } if (Object.keys(by).length) all[kind] = was; console.log(kind, last, JSON.stringify(was)); fs.writeFileSync(file, JSON.stringify(all, null, 1) + '\n');
}
