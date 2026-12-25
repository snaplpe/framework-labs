// How strong the joints of a model have to be for it to stand where it is put. Puts it down eight ways (four turns, from a millimetre and from two centimetres up), makes every joint
// that works too hard as much stronger as it needs, and writes down by how much: strength.json, which pack.mjs multiplies in.          node strengthen.mjs kind ...
import fs from 'fs';
import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
import { PIECES } from '../../../src/components/lab/engine/pieces.ts';
await SIMD.init(); const file = new URL('./strength.json', import.meta.url), all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}, AIM = 0.5;
for (const kind of process.argv.slice(2)) {
  const K = PIECES[kind], by = {}; let round = 0, last = '';
  for (; round < 16; round++) {
    const use = {}; let fell = 0, worst = 0;
    for (const turn of [0, 0.4, Math.PI / 2, 2.1]) for (const drop of [0.001, 0.02]) {
      const sim = createSim(SIMD, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), o = sim.addBlock([0.1, 3, 0.05], { x: 0, y: Math.sin(turn / 2), z: 0, w: Math.cos(turn / 2) }, kind); o.body.setTranslation({ x: 0.1, y: o.half[1] - (o.off?.[1] ?? 0) + drop, z: 0.05 }, true);
      for (let i = 0; i < 100; i++) { sim.step(1 / 60); if (!sim.objects.includes(o)) { fell++; break; } for (const j of sim.jointsOf(o)) if (j.T > 25) { const k = `${j.a}|${j.b}`; if (j.use > (use[k] ?? 0)) use[k] = j.use; if (j.use > worst) worst = j.use; } }
    }
    last = `round ${round}: works at ${(worst * 100).toFixed(0)}%, breaks ${fell} of 8`; const hard = Object.entries(use).filter(([, u]) => u > AIM * 1.15); if (!hard.length && !fell) break;
    for (const [k, u] of hard) { const [a, b] = k.split('|'), f = Math.min(3, u / AIM); let hit = 0; for (const j of K.joints) { const x = K.pieces[j[0]].n, y = K.pieces[j[1]].n; if ((x === a && y === b) || (x === b && y === a)) { j[7] = Math.round(j[7] * f); j[8] = Math.round(j[8] * f); hit++; } } if (hit) by[k] = (by[k] ?? 1) * f; }
  }
  const was = all[kind] ?? {}; for (const [k, f] of Object.entries(by)) was[k] = +((was[k] ?? 1) * f).toPrecision(2); if (Object.keys(by).length) all[kind] = was; console.log(kind, last, JSON.stringify(was)); fs.writeFileSync(file, JSON.stringify(all, null, 1) + '\n');
}
