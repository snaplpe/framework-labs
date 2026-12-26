// What the lab would sound like: runs a scene, notes down everything the listener asks the mixer for, picture by picture, and writes that to a file for play.cjs to play.
//   node hear.mjs <folder> [name ...]
import { writeFileSync, mkdirSync } from 'node:fs';
import RAPIER from '@dimforge/rapier3d-simd-compat';
import { createSim } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor, isSolidKind } from '../../../src/components/lab/engine/parts.ts';
import { modern } from '../../../src/components/lab/engine/prebuilt.ts';
import { createHazard } from '../../../src/components/lab/engine/hazards.ts';
import { createListener } from '../../../src/components/lab/engine/listen.ts';
await RAPIER.init(); const [dir, ...only] = process.argv.slice(2), keys = new Map(Object.entries(MATERIALS).map(([k, m]) => [m, k])); mkdirSync(dir, { recursive: true });
const HOME = [-10.6, 0, -0.6], list = modern(HOME);
const build = () => { const sim = createSim(RAPIER, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), made = list.map((p) => (isSolidKind(p.kind) ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined))); sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); made.forEach((o) => { o.lot = 1; }); for (let i = 0; i < 90; i++) sim.step(1 / 60); sim.events.length = 0; return sim; };
// name: [disaster, strength, seconds, where, and what else happens]
const RUNS = {
  quiet: [null, 0, 5, null], drop: [null, 0, 9, null, 'drop'], walk: [null, 0, 9, null, 'walk'], quake2: ['earthquake', 2, 16], quake4: ['earthquake', 4, 16], wind1: ['wind', 1, 14], wind3: ['wind', 3, 14], storm: ['storm', 2, 16], tornado0: ['tornado', 0, 18], tornado3: ['tornado', 3, 18], flash: ['flood', 1, 18], tsunami: ['flood', 4, 18], cars: ['cars', 3, 14], slide: ['landslide', 2, 16], crane: ['crane', 1, 24], crane3: ['crane', 3, 40],
  beach: [null, 0, 40, { id: 'beach', hour: 14, wind: 4.5, sea: 0.4 }], hill: [null, 0, 40, { id: 'hill', hour: 14, wind: 3, sea: 0 }], night: [null, 0, 40, { id: 'garden', hour: 23, wind: 1.5, sea: 0 }], iceland: [null, 0, 40, { id: 'fire', hour: 14, wind: 6, sea: 0 }], fire: ['fire', 1, 70], cars0: ['cars', 0, 12],
};
for (const [name, [kind, level, secs, place, does]] of Object.entries(RUNS)) {
  if (only.length && !only.includes(name)) continue; const sim = build(), t0 = performance.now(), log = [], cam = { x: 2.6, y: 6.2, z: 16.5 }, f = Math.SQRT1_2, camera = { position: cam, matrixWorld: { elements: [f, 0, -f, 0, 0, 1, 0, 0, f, 0, f, 0, 0, 0, 0, 1] } }; let now = 0;
  const note = (what) => (...a) => { log.push([now, what, a]); }, voices = new Map();      // (the lasting ones only when they change)
  const sound = { on: true, ears: (p, r) => log.push([now, 'ears', [[...p], [...r]]]), hit: note('hit'), clap: note('clap'), step: note('step'), frame: note('frame'), want: (v, ...a) => { const k = JSON.stringify(a.map((x) => +x.toFixed(3))); if (voices.get(v) === k) return; voices.set(v, k); log.push([now, 'want', [v, ...a]]); } };
  const ear = createListener({ sound, sim, camera, keyOf: (m) => keys.get(m) ?? '', where: () => place ?? null }); let hz = null; if (kind) { hz = createHazard(RAPIER, sim, { MATERIALS, SOLIDS }, { kind, level, heading: kind === 'crane' ? 30 : 0, floorY: 0, at: HOME, seed: 5 }); sim.hazard = hz; }
  const blocks = []; let hits = 0; for (let i = 0; i < secs * 60; i++) {
    now = i / 60; if (does === 'drop' && i % 90 === 30) blocks.push(sim.addBlock([-2 + 0.2 * blocks.length, 3, 6], undefined, ['block', 'crate', 'keg', 'block', 'crate', 'block'][blocks.length % 6] in SOLIDS ? ['block', 'crate', 'keg', 'block', 'crate', 'block'][blocks.length % 6] : 'block')); if (does === 'walk') { cam.y = 1.65; cam.z -= 1.4 / 60; }
    sim.step(1 / 60); for (const e of sim.events.splice(0)) { ear.heard(e); hits++; } ear.stepped(); if (sim.hazard && hz.done) sim.hazard = null; ear.frame(1 / 60, 1, sim.hazard ? hz : null, does === 'walk');
  }
  writeFileSync(`${dir}/${name}.json`, JSON.stringify({ secs, log })); const n = {}; for (const [, w, a] of log) if (w === 'hit') n[a[0]] = (n[a[0]] ?? 0) + 1; console.log(`${name}: ${((performance.now() - t0) / 1000).toFixed(1)} s, ${hits} events, ${JSON.stringify(n)}`);
}
process.exit(0);
