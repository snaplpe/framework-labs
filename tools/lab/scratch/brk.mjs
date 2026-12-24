import RAPIER from '/home/claude/framework-labs/node_modules/@dimforge/rapier3d-simd-compat/dist/rapier.mjs';
import { createSim, isMember, isChunk } from '/home/claude/framework-labs/src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '/home/claude/framework-labs/src/components/lab/engine/parts.ts';
await RAPIER.init(); const fresh = () => createSim(RAPIER, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor }), G = 9.81;
const only = process.argv[2]?.split(',');
const report = (name, sim, sec, t0) => { let top = 0, far = 0, energy = 0; const m = sim.objects.map((o) => o.mass).sort((a, b) => b - a); for (const o of sim.objects) { const v = o.body.linvel(); top = Math.max(top, Math.hypot(v.x, v.y, v.z)); far = Math.max(far, Math.hypot(o.wp[0], o.wp[2])); }
  console.log(name.padEnd(44), 'parts', String(sim.objects.length).padStart(3), 'kg', m.slice(0, 7).map((x) => x.toFixed(x < 10 ? 2 : 0)).join(' '), '| still moving', top.toFixed(2), 'farthest', far.toFixed(2), 'm |', sim.events.map((e) => `${e.type}${e.hard ? ' x' + e.hard.toFixed(2) : ''}${e.speed ? ' ' + e.speed.toFixed(1) + 'm/s' : ''}`).slice(0, 6).join('; '), `| ${((performance.now() - t0) / (sec * 60)).toFixed(2)} ms/frame`); };
const run = (sim, s, cb) => { for (let i = 0; i < s * 60; i++) { sim.step(1 / 60); cb?.(i); } };
const drop = (kind, h, q, scale) => { const sim = fresh(), t0 = performance.now(), K = SOLIDS[kind] ?? null, o = K ? sim.addBlock([0, h + K.dims[1] / 2, 0], q, kind, scale) : sim.addMember(kind, [0, h + 0.05, 0], q); run(sim, 3); report(`${kind} from ${h} m`, sim, 3, t0); return sim; };
const tests = {
  brick() { for (const h of [1, 1.5, 2, 2.5, 3, 5, 10]) drop('brick', h); },
  block() { for (const h of [1, 3, 4, 6, 10]) drop('block', h); },
  granite() { for (const h of [5, 10, 20]) drop('granite', h); },
  stone() { for (const h of [2, 5, 10]) drop('stone_block', h); },
  flag() { for (const h of [0.3, 1, 1.5, 2, 4]) drop('flag', h); },
  clay() { for (const h of [0.2, 0.5, 1, 3]) drop('ridge_clay', h); for (const h of [0.3, 2]) drop('pantiles', h); },
  pipes() { for (const h of [1, 4]) for (const k of ['conc_pipe', 'pvc_pipe', 'gutter', 'iron_column']) drop(k, h); },
  glass() { for (const h of [0.3, 1, 2, 4]) drop('glass', h); },
  drywall() { for (const h of [0.5, 2]) drop('sheet', h); },
  osb() { for (const h of [2, 8]) drop('osb', h); },
  weight() { for (const h of [2, 8]) drop('weight20', h); },
  missile() { for (const [kind, L, v, m] of [['clt', 3, 24.4, 4.1], ['clt', 3, 44.7, 6.8], ['clt', 3, 60, 6.8], ['partition', 2.4, 15, 6.8], ['osb', 2.4, 15, 6.8], ['wall_brick', 2.4, 45, 6.8]]) {
    const sim = fresh(), t0 = performance.now(), wall = sim.addMember(kind, [0, L / 2 + 0.002, 0], { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }, L), h = 2 * wall.half[1], beams = [];
    // held along its top and bottom edge by heavy blocks behind and in front
    for (const y of [0.12, L - 0.12]) for (const z of [-0.4, 0.4]) { const b = sim.addBlock([h / 2 + 0.3, y, z], undefined, 'steel_tonne', [1, 0.4, 0.5]); beams.push(b); sim.link(b, null, [h / 2 + 0.6, y, z], [1, 0, 0], 0.5, [0, 0, 1], 0.5); }
    for (const b of beams) { const l = sim.links.find((x) => x.a === b); l.Tcap = l.Vcap = 1e9; l.count = 40; }
    run(sim, 0.4); const sy = m / (450 * 0.095 * 0.045 * 2.4), st = sim.addMember('stud', [-1.2 - 0.3 - 0.2 * v, L / 2 + 0.5 * 9.81 * 0.2 ** 2 + 0.05, 0], undefined, 2.4, { lin: [v, 0, 0], ang: [0, 0, 0] }, 0, [Math.sqrt(sy), Math.sqrt(sy)]); let after = 0; run(sim, 0.5, () => {}); after = st.body.linvel().x; const inside = st.wp[0] + 1.2; run(sim, 2);
    report(`stud ${st.mass.toFixed(1)} kg ${v} m/s at ${kind}`, sim, 2.3, t0); console.log('    stud nose after 0.3 s at x =', inside.toFixed(2), 'speed', after.toFixed(1), 'wall still whole', sim.objects.includes(wall)); } },
  wall() { for (const [kind, v] of [['brick_wall', 5], ['brick_wall', 15], ['block_wall', 10]]) { const sim = fresh(), t0 = performance.now(), K = SOLIDS[kind], w = sim.addBlock([0, K.dims[1] / 2, 0], undefined, kind), c = sim.addBlock([0, 0.73, 6], { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }, 'car_hatch'); c.body.setLinvel({ x: 0, y: 0, z: -v }, true); let worst = 0; run(sim, 3, () => {}); report(`car at ${v} m/s into ${kind}`, sim, 3, t0); } },
  plank() { const sim = fresh(), t0 = performance.now(); sim.addBlock([-1.25, 0.25, 0]); sim.addBlock([1.25, 0.25, 0]); const p = sim.addMember('plank', [0, 0.53, 0]); run(sim, 1); const w = sim.addBlock([0, 0.9, 0], undefined, 'steel_tonne', [0.7, 0.7, 0.7]); let broke = -1; run(sim, 4, (i) => { if (broke < 0 && !sim.objects.includes(p)) { broke = i; const ps = sim.objects.filter((o) => isMember(o)); console.log('  broke at frame', i, ps.map((o) => `${o.L.toFixed(2)} m sag ${(o.defl * 1000).toFixed(1)} mm v ${Math.hypot(...Object.values(o.body.linvel())).toFixed(2)}`).join(' | '), 'slivers', sim.objects.filter(isChunk).length); } }); report('plank overloaded', sim, 4, t0); },
  slab() { const sim = fresh(), t0 = performance.now(); const a = sim.addBlock([-0.8, 0.25, 0]), b = sim.addBlock([0.8, 0.25, 0]), w = sim.addBlock([0, 0.5 + 0.1075 + 0.002, 0], { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }, 'brick_wall'); run(sim, 1); console.log('  lying brick wall across a 1.1 m gap: used', (w.maxUtil * 100).toFixed(1) + '%', 'cut', w.cuts.map((c) => c.u.toFixed(3)).join(' ')); sim.addBlock([0, 1.1, 0], undefined, 'steel_tonne', [0.6, 0.6, 0.6]); run(sim, 3); report('brick wall bridging, loaded', sim, 4, t0); },
  onfloor() { const sim = fresh(), t0 = performance.now(), f = sim.addBlock([0, 0.1, 0], undefined, 'floor_slab'); sim.attach(f); for (let i = 0; i < 3; i++) sim.addBlock([-1.5 + 1.5 * i, 0.46, 0]); run(sim, 2); console.log('  slab on the floor with three blocks: used', (f.maxUtil * 100).toFixed(1) + '%', f.cuts?.map((c) => c.u.toFixed(3)).join(' ')); const g = sim.addBlock([0, 1.0, 0], undefined, 'flag' in SOLIDS ? 'flag' : 'slab_stack'); run(sim, 2); report('slab on floor', sim, 4, t0); },
  crush() { const sim = fresh(), t0 = performance.now(); for (const x of [-0.2, 0.2]) for (const z of [-0.2, 0.2]) sim.addBlock([x, 0.033, z], undefined, 'brick', [0.5, 1, 1]); const w = sim.addBlock([0, 1.6, 0], undefined, 'steel_tonne', [3.8, 6, 3.8]); console.log('  load', (w.mass / 1000).toFixed(1), 't'); run(sim, 3); report('bricks under it', sim, 3, t0); },
};
for (const [k, f] of Object.entries(tests)) if (!only || only.includes(k)) f();
