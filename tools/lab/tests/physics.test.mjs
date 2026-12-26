// Headless checks of the lab's physics and stress solver against hand calculations.
// Run:  node tools/lab/tests/physics.test.mjs     (Node 22.18+, which runs the TypeScript engine file directly)
import PLAIN from '@dimforge/rapier3d-compat';
import SIMD from '@dimforge/rapier3d-simd-compat';
import { createSim, isMember } from '../../../src/components/lab/engine/sim.ts';
import { MATERIALS, MEMBERS, SOLIDS, scaleSection, fixingFor } from '../../../src/components/lab/engine/parts.ts';
const KINDS = MEMBERS;
import { house, modern } from '../../../src/components/lab/engine/prebuilt.ts';
import { createHazard, HAZARDS, STEEL_FY, ISO834, FIRE_RATE } from '../../../src/components/lab/engine/hazards.ts';

// Both builds of the physics library are used on the site: PLAIN=1 checks the one for browsers without SIMD.
const RAPIER = process.env.PLAIN ? PLAIN : SIMD;
await RAPIER.init();
// `node physics.test.mjs 1-25 31` runs only those sections
const only = process.argv.slice(2).map((a) => a.split('-').map(Number));
const want = (n) => !only.length || only.some(([a, b]) => n >= a && n <= (b ?? a));
let failed = 0;
const check = (name, got, want, tol) => {
  const ok = Math.abs(got - want) <= tol;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${got.toFixed(3)} (expected ${want.toFixed(3)} +/- ${tol})`);
};
const yes = (name, cond, note = '') => { if (!cond) failed++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${note ? ': ' + note : ''}`); };
const run = (sim, seconds) => { for (let i = 0; i < seconds * 60; i++) sim.step(1 / 60); };
const fresh = () => createSim(RAPIER, { MEMBERS, SOLIDS, MATERIALS, scaleSection, fixingFor });
const g = 9.81;
const up = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };            // turns a member to stand on its end
const restY = (kind) => KINDS[kind].section.box[2] - KINDS[kind].section.box[0];
const kinds = Object.keys(MEMBERS);

// ================= simulated disasters =================
const hazard = (sim, kind, level, heading = 0, at) => { const h = createHazard(RAPIER, sim, { MATERIALS, SOLIDS }, { kind, level, heading, floorY: 0, at }); sim.hazard = h; return h; };
const builtHouse = (sim) => { const list = house([-10.6, 0, -0.6]), made = list.map((p) => (p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined)));
  sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); run(sim, 1.5); return made; };
const roofOn = (sim, made) => made.filter((o) => o.kind === 'roof_tiles' && sim.objects.includes(o) && sim.groupOf(o).length > 20).length;
const HOME = [-10.6, 0, -0.6];

if (want(1)) {
// 1. a block at rest carries its own weight
{
  const sim = fresh(), b = sim.addBlock([0, 0.25, 0]);
  run(sim, 2);
  check('block mass, kg', b.mass, 300, 0.5);
  check('block: contact force / weight', b.load * 2 / (b.mass * g), 1, 0.02);
}
}

if (want(2)) {
// 2. plank bridging two blocks, under its own weight then with a block at mid-span
{
  const sim = fresh();
  sim.addBlock([-1.25, 0.25, 0]); sim.addBlock([1.25, 0.25, 0]);
  const p = sim.addMember('plank', [0, 0.53, 0]);
  run(sim, 3);
  const S = KINDS.plank.section.Sz, w = p.mass * g / 3;
  console.log(`     plank alone: ${(p.sigma / 1e6).toFixed(2)} MPa, sag ${(p.defl * 1000).toFixed(2)} mm, mass ${p.mass.toFixed(1)} kg`);
  yes('plank alone is lightly stressed', p.maxUtil > 0.005 && p.maxUtil < 0.06, `${(p.maxUtil * 100).toFixed(1)}%`);
  sim.addBlock([0, 0.803, 0]);                             // set down, not dropped: from 2 cm up it would arrive with three times its weight
  run(sim, 4);
  // The plank bears on the inner edges of the supports (2.0 m span) and the rigid block bears on the sagging plank
  // along its two edges, 0.5 m apart: two line loads of half the block's weight each.
  const EI = MATERIALS.timber.E * KINDS.plank.section.Izz, Ph = 300 * g / 2, arm = 0.75;
  const M = w * (2 ** 2 / 8 - 0.5 ** 2 / 2) + Ph * arm;
  const d = Ph * arm * (3 * 2 ** 2 - 4 * arm ** 2) / (24 * EI) + 5 * w * 2 ** 4 / (384 * EI) - w * 0.5 ** 2 * 2 ** 2 / (16 * EI);
  console.log(`     loaded plank: ${(p.sigma / 1e6).toFixed(2)} MPa (${(p.maxUtil * 100).toFixed(1)}%), sag ${(p.defl * 1000).toFixed(1)} mm, tension ${(p.tension / 1e6).toFixed(2)} MPa at fibre [${p.tensionAt}] at station ${p.tensionK}, mode ${p.mode}`);
  check('loaded plank: bending stress, MPa', p.sigma / 1e6, M / S / 1e6, 0.5);
  check('loaded plank: mid-span sag, mm', (p.v[12] - (p.v[4] + p.v[20]) / 2) * -1000, d * 1000, 0.8);
  yes('tension is on the underside at mid-span', p.tensionAt[0] < 0 && Math.abs(p.tensionK - 12) <= 2);
  yes('plank holds one block', sim.objects.includes(p));
  // 3. a second and third block: C24 gives way
  sim.addBlock([0, 1.33, 0]); run(sim, 3);
  const two = sim.objects.includes(p) ? p.maxUtil : 1;
  sim.addBlock([0, 1.84, 0]); run(sim, 3);
  const ev = sim.events.find((e) => e.type === 'fracture');
  yes('plank snaps under three blocks', !!ev, ev ? `at ${(ev.sigma / 1e6).toFixed(1)} MPa, ${ev.mode}` : `two blocks: ${(two * 100).toFixed(0)}%`);
}
}

if (want(4)) {
// 4. a member flat on the ground with a block on it: bearing only, no bending
for (const kind of ['plank', 'sheet', 'ply', 'beam', 'tube']) {
  const sim = fresh(), m = sim.addMember(kind, [0, KINDS[kind].section.hy + 0.002, 0]);
  run(sim, 1.5); sim.addBlock([0.2, 2 * KINDS[kind].section.hy + 0.26, 0]); run(sim, 3);
  yes(`${kind} flat on the ground under a block stays unstressed`, sim.objects.includes(m) && m.maxUtil < 0.06, `${(m.maxUtil * 100).toFixed(1)}%`);
}
}

if (want(5)) {
// 5. carrying is a ghost: a block carried through a loaded plank disturbs nothing
{
  const sim = fresh();
  sim.addBlock([-1.25, 0.25, 0]); sim.addBlock([1.25, 0.25, 0]);
  const p = sim.addMember('plank', [0, 0.53, 0]); run(sim, 2);
  const before = p.body.translation().y, c = sim.addBlock([0, 2.5, 2]);
  sim.grab(c);
  for (let i = 0; i < 180; i++) { sim.moveHeld([0, 0.6, 2 - i * 0.022]); sim.step(1 / 60); }
  yes('carried block passes through without moving the plank', Math.abs(p.body.translation().y - before) < 0.001 && sim.objects.includes(p), `${Math.abs(p.body.translation().y - before).toExponential(1)} m`);
}
}

if (want(6)) {
// 6. two aluminium box beams side by side on a 2.4 m span, loaded with two columns of blocks until a plastic hinge forms
{
  const sim = fresh();
  sim.addBlock([-1.45, 0.25, 0]); sim.addBlock([1.45, 0.25, 0]);
  const a = sim.addMember('tube', [0, 0.527, -0.16]), b = sim.addMember('tube', [0, 0.527, 0.16]);
  run(sim, 2);
  const My = MATERIALS.aluminium.strength * KINDS.tube.section.Sz, Mp = MATERIALS.aluminium.strength * KINDS.tube.section.Zz;
  console.log(`     first yield at ${(My / 1000).toFixed(2)} kN m, plastic hinge at ${(Mp / 1000).toFixed(2)} kN m per tube`);
  let layers = 0, before = 0;
  for (; layers < 5 && Math.max(a.set, b.set) < 0.004; layers++) {
    before = Math.max(a.set, b.set);
    sim.addBlock([-0.251, 0.81 + layers * 0.502, 0]); sim.addBlock([0.251, 0.81 + layers * 0.502, 0]); run(sim, 4);
    console.log(`     ${2 * layers + 2} blocks: ${(a.maxUtil * 100).toFixed(0)}% / ${(b.maxUtil * 100).toFixed(0)}%, moment ${(Math.max(...a.Mz) / 1000).toFixed(2)} kN m, sag ${(a.defl * 1000).toFixed(1)} mm, permanent ${(a.set * 1000).toFixed(1)} mm`);
  }
  run(sim, 4);
  const bent = Math.max(a.set, b.set);
  yes('no permanent bend to speak of below the plastic moment', before < 0.004, `${(before * 1000).toFixed(2)} mm`);
  yes('overloaded aluminium takes a permanent bend', bent > 0.004, `${(bent * 1000).toFixed(1)} mm under ${2 * layers} blocks`);
  yes('it yields: an event is raised', sim.events.some((e) => e.type === 'yield'));
  yes('aluminium does not snap', sim.objects.includes(a) && sim.objects.includes(b));
  for (const o of sim.objects.filter((x) => !isMember(x)).slice(2)) sim.remove(o);
  run(sim, 3);
  yes('the bend stays after unloading', Math.max(a.set, b.set) > 0.9 * bent && Math.max(a.defl, b.defl) > 0.7 * bent, `sag now ${(Math.max(a.defl, b.defl) * 1000).toFixed(1)} mm`);
  yes('and it carries no load any more', Math.max(a.maxUtil, b.maxUtil) < 0.05, `${(Math.max(a.maxUtil, b.maxUtil) * 100).toFixed(1)}%`);
}
}

if (want(7)) {
// 7. plywood and aluminium bridging: sane numbers
for (const kind of ['ply', 'tube', 'sheet', 'beam']) {
  const sim = fresh();
  sim.addBlock([-0.95, 0.25, 0]); sim.addBlock([0.95, 0.25, 0]);
  const m = sim.addMember(kind, [0, 0.5 + KINDS[kind].section.hy + 0.003, 0]); run(sim, 3);
  const own = m.maxUtil;
  sim.addBlock([0, 0.5 + 2 * KINDS[kind].section.hy + 0.27, 0]); run(sim, 3);
  console.log(`     ${kind}: own weight ${(own * 100).toFixed(1)}%, with a block ${sim.objects.includes(m) ? (m.maxUtil * 100).toFixed(0) + '%, sag ' + (m.defl * 1000).toFixed(1) + ' mm, ' + m.mode : 'SNAPPED'}`);
}
}

if (want(8)) {
// 8. every part in the catalogue: set down on the platform it weighs what it should, comes to rest and is not stressed
console.log(`\n     ${kinds.length} member kinds`);
{
  let bad = [];
  for (const kind of kinds) {
    const K = KINDS[kind], sim = fresh(), m = sim.addMember(kind, [0, restY(kind) + 0.003, 0]);
    run(sim, 2.5);
    const want = K.section.A * K.L * MATERIALS[K.material].density, t = m.body.translation(), v = m.body.linvel();
    const ok = sim.objects.includes(m) && Math.abs(m.mass - want) < 0.005 * want && (Math.abs(t.y - restY(kind)) < 0.004 || (Math.abs(K.section.Iyz) > 0.05 * Math.min(K.section.Izz, K.section.Iyy) && t.y < restY(kind))) && Math.hypot(v.x, v.y, v.z) < 0.02 && m.maxUtil < 0.08
      && Math.abs(m.load - m.mass * g) < 0.05 * m.mass * g;
    if (!ok) bad.push(`${kind} (mass ${m.mass.toFixed(1)}/${want.toFixed(1)}, y ${t.y.toFixed(4)}/${restY(kind).toFixed(4)}, speed ${Math.hypot(v.x, v.y, v.z).toFixed(3)}, used ${(m.maxUtil * 100).toFixed(1)}%, load ${(m.load / m.mass / g).toFixed(2)} W)`);
  }
  yes('all parts rest on the platform at their own weight, unstressed', !bad.length, bad.join('; '));
}
}

if (want(9)) {
// 9. every part long enough to span: bridged across two blocks under its own weight, then with one 300 kg block at mid-span.
// The reported stress has to agree with M y / I worked from the member's own moment diagram, taken to the furthest fibre each side.
console.log('\n     part              mass kg   own weight            with a 300 kg block');
for (const kind of kinds) {
  const K = KINDS[kind], L = K.L, sec = K.section, mat = MATERIALS[K.material];
  if (L < 1.7) continue;
  const sim = fresh(), sx = L / 2 - 0.3;
  sim.addBlock([-sx, 0.25, 0]); sim.addBlock([sx, 0.25, 0]);
  const m = sim.addMember(kind, [0, 0.5 + restY(kind) + 0.003, 0]); run(sim, 3);
  const top = sec.box[0] + sec.box[2], bot = sec.box[2] - sec.box[0];
  const own = m.maxUtil, ownMode = m.mode, ownSag = m.defl;
  let after = 'fell off';
  if (sim.objects.includes(m)) {
    sim.addBlock([0, 0.5 + top + bot + 0.26, m.body.translation().z + sec.box[1]]); run(sim, 4);
    const ev = sim.events.find((e) => e.type === 'fracture');
    after = ev ? `SNAPPED in ${ev.mode} at ${(ev.sigma / 1e6).toFixed(1)} MPa` : !sim.objects.includes(m) ? 'gone'
      : `${(m.maxUtil * 100).toFixed(0)}% ${m.mode}, sag ${(m.defl * 1000).toFixed(1)} mm${m.set > 0.002 ? ', BENT ' + (m.set * 1000).toFixed(0) + ' mm' : ''}`;
    if (!ev && sim.objects.includes(m) && sec.Iyz === 0 && (m.mode === 'bending' || m.mode === 'compression')) {
      let want = 0;
      const zt = sec.box[1] + sec.box[3], zb = sec.box[3] - sec.box[1];
      for (let k = 0; k <= 24; k++) {
        const Mz = m.Mz[k], My = m.My[k], sa = m.N[k] / sec.A;
        const t = sa + Math.max(-Mz * top, Mz * bot) / sec.Izz + Math.max(-My * zt, My * zb) / sec.Iyy, c = -sa + Math.max(Mz * top, -Mz * bot) / sec.Izz + Math.max(My * zt, -My * zb) / sec.Iyy;
        want = Math.max(want, t / mat.strength, c / (mat.comp ?? mat.strength));
      }
      want = Math.min(want, mat.ductile ? 1.15 : 5);                    // a part reports no more than it can carry
      // corners carry both bending stresses at once only on box-like sections; on round and tapered ones this is an upper bound
      const boxy = sec.hull.some((p) => Math.abs(p[0] - top) < 1e-6 && Math.abs(Math.abs(p[1] - sec.box[1]) - sec.box[3]) < 1e-6);
      const ok = boxy ? Math.abs(m.maxUtil - want) <= Math.max(0.02 * want, 2e-4) : m.maxUtil <= want * 1.005 + 2e-4 && m.maxUtil >= 0.6 * want;
      if (!ok) { failed++; console.log(`FAIL ${kind}: reports ${(m.maxUtil * 100).toFixed(2)}%, M y / I gives ${(want * 100).toFixed(2)}%`); }
    }
  }
  console.log(`     ${kind.padEnd(16)} ${m.mass.toFixed(1).padStart(7)}   ${(own * 100).toFixed(1).padStart(5)}% ${ownMode.padEnd(11)} ${(ownSag * 1000).toFixed(1).padStart(5)} mm   ${after}`);
}
}

if (want(10)) {
// 10. unsymmetric bending: an angle loaded straight down also moves sideways. Checked against the principal-axis solution:
// resolve the moment onto the section's two principal axes, bend about each, recombine.
for (const kind of ['angle', 'z_purlin']) {
  const sim = fresh(), sec = KINDS[kind].section;
  sim.addBlock([-1.2, 0.25, 0]); sim.addBlock([1.2, 0.25, 0]);
  const m = sim.addMember(kind, [0, 0.5 + restY(kind) + 0.003, 0]); run(sim, 4);
  const mid = 12, dv = m.v[mid] - (m.v[0] + m.v[24]) / 2, dw = m.w[mid] - (m.w[0] + m.w[24]) / 2;
  const th = 0.5 * Math.atan2(2 * sec.Iyz, sec.Izz - sec.Iyy), c = Math.cos(th), s = Math.sin(th);
  const I1 = sec.Izz * c * c + 2 * sec.Iyz * s * c + sec.Iyy * s * s, I2 = sec.Izz + sec.Iyy - I1;
  // curvature = sum over the principal axes of (M . p) / (E I) p, for the moment the engine found at mid-span
  let ky = 0, kz = 0, n = 0;
  for (let k = 8; k <= 16; k++) { const a = (m.Mz[k] * c + m.My[k] * s) / I1, b = (-m.Mz[k] * s + m.My[k] * c) / I2; ky += a * c - b * s; kz += a * s + b * c; n++; }
  check(`${kind}: sideways movement / sag`, dw / dv, kz / ky, 0.04 * Math.abs(kz / ky));
  yes(`${kind}: it does lean (${(dw * 1000).toFixed(2)} mm sideways for ${(dv * 1000).toFixed(2)} mm of sag)`, Math.abs(dw / dv) > 0.3);
  yes(`${kind}: principal moments match the section table`, Math.abs(Math.min(I1, I2) - sec.Imin) < 1e-3 * sec.Imin);
}
}

if (want(11)) {
// 11. buckling: a strut stood on end under a 300 kg block (both kept upright, as if braced at the ends)
const strut = (kind) => {
  const sim = fresh(), L = KINDS[kind].L, m = sim.addMember(kind, [0, L / 2 + 0.002, 0], up);
  m.body.lockRotations(true, true); m.body.setEnabledTranslations(false, true, false, true);
  run(sim, 1);
  const b = sim.addBlock([0, L + 0.26, 0]);
  b.body.lockRotations(true, true); b.body.setEnabledTranslations(false, true, false, true);
  return { sim, m, b, L };
};
{
  const { sim, m, L } = strut('stud'); run(sim, 3);
  const sec = KINDS.stud.section, Pcr = Math.PI ** 2 * MATERIALS.timber.E * sec.Izz / L ** 2, P = 300 * g + m.mass * g / 2;
  check('stud as a strut: axial force, kN', -m.axial / 1000, P / 1000, 0.1);
  check('stud as a strut: share of its Euler load', m.maxUtil, P / Pcr, 0.02);
  yes('stud: buckling governs, and it holds', m.mode === 'buckling' && sim.objects.includes(m), `${(m.maxUtil * 100).toFixed(0)}% of ${(Pcr / 1000).toFixed(1)} kN`);
}
{
  const { sim, m, L } = strut('floorboard'); run(sim, 3);
  const Pcr = Math.PI ** 2 * MATERIALS.timber.E * KINDS.floorboard.section.Imin / L ** 2, ev = sim.events.find((e) => e.type === 'fracture');
  yes('floorboard as a strut buckles and snaps (Euler load below the block weight)', Pcr < 300 * g && !!ev && ev.mode === 'buckling', `Euler load ${(Pcr / 1000).toFixed(2)} kN`);
}
{
  const { sim, m, L } = strut('flat_bar'); run(sim, 4);
  const Pcr = Math.PI ** 2 * MATERIALS.s355.E * KINDS.flat_bar.section.Imin / L ** 2;
  yes('steel flat bar as a strut buckles but does not snap', Pcr < 300 * g && sim.events.some((e) => e.type === 'buckle') && sim.objects.includes(m) && m.set > 0.01,
    `Euler load ${(Pcr / 1000).toFixed(2)} kN, permanent bow ${(m.set * 1000).toFixed(0)} mm`);
}
{
  const { sim, m } = strut('heb200'); run(sim, 3);
  yes('steel column stood up under a block is barely working', sim.objects.includes(m) && m.maxUtil < 0.01 && !sim.events.length, `${(m.maxUtil * 100).toFixed(2)}%`);
}
}

if (want(12)) {
// 12. materials that are weaker in tension than compression fail on the stretched side
{
  const sim = fresh();
  sim.addBlock([-0.55, 0.25, 0]); sim.addBlock([0.55, 0.25, 0]);
  const m = sim.addMember('stone_lintel', [0, 0.5 + restY('stone_lintel') + 0.003, 0]); run(sim, 2);
  sim.addBlock([0, 0.5 + 0.15 + 0.26, 0]); run(sim, 4);
  const sec = KINDS.stone_lintel.section, M = Math.max(...m.Mz.map(Math.abs)), st = M / sec.Sz;
  check('sandstone lintel under a block: tension stress vs M / S, MPa', m.tension / 1e6, st / 1e6, 0.03 * st / 1e6);
  yes('it is judged on its flexural (tension) strength, not its crushing strength', m.mode === 'bending' && m.cap === MATERIALS.sandstone.strength && m.tensionAt[0] < 0,
    `${(m.maxUtil * 100).toFixed(0)}% of ${m.cap / 1e6} MPa`);
}
}

if (want(13)) {
// 13. every load: weighs what its size and density say, comes to rest, and presses on the platform with its weight
{
  const bad = [];
  for (const [kind, K] of Object.entries(SOLIDS)) {
    if (K.model === 'car' || K.bounce || ['canopy', 'dish', 'wall_light', 'swan_neck', 'door_hood', 'dormer'].includes(kind)) continue;             // vehicles ride on wheels and ducks bounce: checked further down; what hangs on a wall does not stand
    const sim = fresh(), b = sim.addBlock([0, K.dims[1] / 2 + 0.003, 0], undefined, kind);
    run(sim, 2.5);
    const vol = K.shape === 'cyl' ? Math.PI * K.dims[0] ** 2 / 4 * K.dims[1] : K.dims[0] * K.dims[1] * K.dims[2], want = vol * K.density;
    const t = b.body.translation(), v = b.body.linvel(), area = K.shape === 'cyl' ? Math.PI * K.dims[0] ** 2 / 4 : K.dims[0] * K.dims[2];
    const ok = Math.abs(b.mass - want) < 0.005 * want && Math.abs(t.y - K.dims[1] / 2) < 0.004 && Math.hypot(v.x, v.y, v.z) < 0.02
      && Math.abs(b.load * 2 - want * g) < 0.04 * want * g && (!!b.cuts?.length || !!b.kit || Math.abs(b.sigma - want * g / 2 / area) < 0.05 * want * g / area) && (!b.cuts?.length || b.maxUtil < 0.1);
    if (!ok) bad.push(`${kind} (mass ${b.mass.toFixed(1)}/${want.toFixed(1)}, y ${t.y.toFixed(4)}, load ${(b.load * 2 / want / g).toFixed(2)} W)`);
  }
  yes(`all ${Object.values(SOLIDS).filter((K) => !K.hidden).length} loads weigh and rest as they should`, !bad.length, bad.join('; '));
}
}

if (want(14)) {
// 14. resized parts: a plank made 2 m long, 75 deep and 200 wide behaves as that rectangle does
{
  const sy = 75 / 50, sz = 200 / 300, sec = scaleSection(MEMBERS.plank.section, sy, sz);
  check('resized plank: second moment vs b h^3 / 12, cm4', sec.Izz * 1e8, 0.2 * 0.075 ** 3 / 12 * 1e8, 0.02 * 0.2 * 0.075 ** 3 / 12 * 1e8);
  const sim = fresh();
  sim.addBlock([-0.85, 0.25, 0]); sim.addBlock([0.85, 0.25, 0]);
  const m = sim.addMember('plank', [0, 0.5 + 0.0375 + 0.003, 0], undefined, 2.0, null, 0, [sy, sz]); run(sim, 2);
  check('resized plank: mass, kg', m.mass, sec.A * 2.0 * 450, 0.05);
  sim.addBlock([0, 0.5 + 0.075 + 0.26, 0]); run(sim, 4);
  const M = Math.max(...m.Mz.map(Math.abs));
  check('resized plank under a block: stress vs M / S, MPa', m.sigma / 1e6, M / (sec.Izz / 0.0375) / 1e6, 0.02 * M / (sec.Izz / 0.0375) / 1e6);
  yes('it is not marked as a broken piece', !m.piece && sim.objects.includes(m), `${(m.maxUtil * 100).toFixed(0)}% used`);
  const tube = scaleSection(MEMBERS.chs.section, 1.5, 1.5), r = 0.1143 / 2 * 1.5, ri = r - 0.005 * 1.5;
  check('resized round tube: second moment vs pi (R^4 - r^4) / 4, cm4', tube.Izz * 1e8, Math.PI * (r ** 4 - ri ** 4) / 4 * 1e8, 0.01 * tube.Izz * 1e8);
}
}

if (want(16)) {
// 16. fixing parts together. A plank screwed down to one block and left overhanging is a cantilever.
{
  const sim = fresh();
  const b1 = sim.addBlock([-1.25, 0.25, 0]), b2 = sim.addBlock([1.25, 0.25, 0]), p = sim.addMember('plank', [0, 0.53, 0]);
  run(sim, 2);
  const made = sim.attach(p);
  yes('Attach fixes the plank to both blocks it rests on', made.length === 2 && made.every((l) => l.fixing.name.includes('angle brackets') && l.count >= 2), made.map((l) => `${l.count} ${l.fixing.name}`).join('; '));
  sim.detach(p); sim.attach(b1);
  yes('fixing from the block side makes the same single joint', sim.links.length === 1 && sim.links[0].b === p);
  sim.remove(b2); run(sim, 5);
  const w = p.mass * g / 3, a = 2.5, M = w * a * a / 2, sig = M / MEMBERS.plank.section.Sz, tip = sim.memberPoint(p, 24)[1], l = sim.links[0];
  yes('with the other block taken away the plank stays up, as a cantilever', Math.abs(p.body.translation().y - 0.525) < 0.01 && Math.abs(tip - 0.525) < 0.02 && sim.objects.includes(p), `tip at ${tip.toFixed(3)} m`);
  check('cantilever: stress at the support vs w a^2 / 2 S, MPa', p.sigma / 1e6, sig / 1e6, 0.03 * sig / 1e6);
  yes('the peak is at the support, tension on top', Math.abs(p.xs[p.maxK] + 1.0) < 0.2 && p.tensionAt[0] > 0, `at x = ${p.xs[p.maxK].toFixed(2)} m`);
  console.log(`     fixing: ${l.count} ${l.fixing.name}, tension ${(l.tension / 1000).toFixed(2)} kN, shear ${(l.shear / 1000).toFixed(2)} kN, moment ${l.moment.toFixed(0)} N m, ${(l.util * 100).toFixed(0)}% used`);
  yes('the fixing is carrying it and is within capacity', l.util > 0.01 && l.util < 0.5);
  // carrying one of them carries both
  sim.grab(b1);
  for (let i = 0; i < 120; i++) { sim.moveHeld([-1.25 + i * 0.01, 1.2, 1.0]); sim.step(1 / 60); }
  const tb = b1.body.translation(), tp = p.body.translation();
  yes('picking up the block carries the plank with it', Math.abs(tp.x - tb.x - 1.25) < 0.01 && Math.abs(tp.y - tb.y - 0.275) < 0.02 && Math.abs(tp.z - tb.z) < 0.01 && p.ghost, `plank is ${(tp.x - tb.x).toFixed(3)}, ${(tp.y - tb.y).toFixed(3)} from the block`);
}
}

if (want(17)) {
// 17. a weight fixed to the side of a concrete barrier hangs on its fixings; a much heavier one tears them off
for (const [kind, holds] of [['weight50', true], ['steel_tonne', false]]) {
  const sim = fresh(), d = SOLIDS[kind].dims;
  const wall = sim.addBlock([0, 0.375, 0], undefined, 'barrier'), wgt = sim.addBlock([0, 0.4, 0.375 + d[2] / 2 + 0.0005], undefined, kind);
  sim.step(1 / 60);
  const made = sim.attach(wgt); run(sim, 4);
  const W = wgt.mass * g, l = sim.links[0], ev = sim.events.find((e) => e.type === 'unlink');
  if (holds) {
    yes(`${SOLIDS[kind].label} fixed to the side of the barrier hangs there`, made.length === 1 && made[0].b === wall && !!l && Math.abs(wgt.body.translation().y - 0.4) < 0.01, `${l.count} ${l.fixing.name}, ${(l.util * 100).toFixed(0)}% used`);
    check('hanging weight: shear in the fixing / its weight', l.shear / W, 1, 0.03);
    check('hanging weight: moment in the fixing / (weight x half its depth)', l.moment / (W * d[2] / 2), 1, 0.05);
  } else {
    yes(`${SOLIDS[kind].label} is too much for the same fixing: it tears off and falls`, !!ev && !sim.links.length && wgt.body.translation().y < 0.3, ev ? `${ev.count} ${ev.fixing.name} ${ev.how}` : `still on, ${l ? (l.util * 100).toFixed(0) + '%' : ''}`);
  }
}
}

if (want(18)) {
// 18. the house: built only from catalogue parts and fixed together with Attach, it has to stand, with nothing overloaded
{
  const sim = fresh(), G0 = [-10.6, 0, -0.6], list = house(G0), made = [];      // on the lab floor beside the platform, where the lab puts it
  for (const p of list) made.push(p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined));
  yes('every piece of the house is a catalogue part', list.every((p) => p.kind in MEMBERS || p.kind in SOLIDS), `${list.length} parts of ${new Set(list.map((p) => p.kind)).size} kinds`);
  sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded));
  const start = made.map((o) => { const t = o.body.translation(); return [t.x, t.y, t.z]; });
  const deck = made.filter((o) => o.kind === 'joist' || o.kind === 'decking');
  yes('the deck is one free-standing assembly', sim.groupOf(deck[0]).length === deck.length, `${sim.groupOf(deck[0]).length} of ${deck.length}`);
  yes('fixed together the house is one assembly (the deck and the doorstep stand on their own)', sim.groupOf(made[0]).length === made.length - deck.length - 1, `${sim.groupOf(made[0]).length} of ${made.length} parts, ${sim.links.length} fixings`);
  run(sim, 20);
  let drift = 0, worst = '';
  made.forEach((o, i) => { if (!sim.objects.includes(o)) { drift = 9; worst = o.label + ' broke'; return; } const t = o.body.translation(), d = Math.hypot(t.x - start[i][0], t.y - start[i][1], t.z - start[i][2]); if (d > drift) { drift = d; worst = o.label; } });
  const used = Math.max(...made.map((o) => o.maxUtil)), fix = Math.max(...sim.links.map((l) => l.util));
  yes('it stands: nothing has moved, broken or come loose after 20 seconds', drift < 0.01 && !sim.events.length, `largest movement ${(drift * 1000).toFixed(1)} mm (${worst}); events ${sim.events.map((e) => e.type).join(' ')}`);
  yes('no part and no fixing is working hard', used < 0.5 && fix < 0.8, `hardest-working part ${(used * 100).toFixed(0)}%, fixing ${(fix * 100).toFixed(0)}%`);
  // load the roof: a quarter-tonne pallet of plasterboard set down on the front slope
  const slope = 24 * Math.PI / 180, top = G0[1] + 0.2 + 2.4, zr = 1.2, yr = top + (2.4 - zr) * Math.tan(slope) + 0.16 / Math.cos(slope);
  const tilt = { x: Math.sin(slope / 2), y: 0, z: 0, w: Math.cos(slope / 2) };
  const bag = sim.addBlock([G0[0] - 1.5, yr + 0.47 * Math.cos(slope) + 0.02, G0[2] + zr + 0.47 * Math.sin(slope)], tilt, 'bulk_bag'); run(sim, 6);
  const roof = made.filter((o) => o.kind === 'roof_tiles'), ru = Math.max(...roof.map((o) => o.maxUtil)), by = bag.body.translation().y;
  yes('a tonne of sand on the tiled roof is carried: the panels work, nothing breaks, nothing passes through', !sim.events.length && by > top + 0.3 && ru > 0.005 && ru < 0.9,
    `roof panel ${(ru * 100).toFixed(1)}% used, bag at ${by.toFixed(2)} m (eaves ${top.toFixed(2)}), hardest fixing ${(Math.max(...sim.links.map((l) => l.util)) * 100).toFixed(0)}%; events ${sim.events.map((e) => e.type).join(' ')}`);
}
}

if (want(19)) {
// 19. freeze: nothing falls while it is on, parts can still be carried and attached, and the weight comes on when it is switched off
{
  const sim = fresh();
  sim.setFrozen(true);
  const a = sim.addMember('plank', [0, 2.0, 0]), b = sim.addBlock([3, 3.0, 0], undefined, 'block');
  run(sim, 2);
  yes('frozen: parts left in mid-air stay exactly there', Math.abs(a.body.translation().y - 2.0) < 1e-6 && Math.abs(b.body.translation().y - 3.0) < 1e-6);
  sim.grab(a); for (let i = 0; i < 60; i++) { sim.moveHeld([0.5, 2.5, 0]); sim.step(1 / 60); } sim.release(); run(sim, 2);
  const ya = a.body.translation();
  yes('frozen: a part can still be carried, and stays where it is let go', Math.abs(ya.x - 0.5) < 0.02 && Math.abs(ya.y - 2.5) < 0.1 && Math.hypot(a.body.linvel().x, a.body.linvel().y) < 1e-6, `at ${ya.x.toFixed(3)}, ${ya.y.toFixed(3)}`);
  sim.setFrozen(false); run(sim, 4);
  yes('unfrozen: they fall and come to rest on the platform', a.body.translation().y < 0.2 && b.body.translation().y < 0.4 && Math.abs(b.body.linvel().y) < 1e-3, `plank at ${a.body.translation().y.toFixed(3)}, block at ${b.body.translation().y.toFixed(3)}`);
}
}

if (want(20)) {
// 20. a window carries its own weight and a light load, and its glass goes when more passes through it than it is good for
{
  const sim = fresh(), stand = { x: 0, y: 0, z: 0, w: 1 };
  const w = sim.addBlock([0, 0.6, 0], stand, 'window'); run(sim, 2);
  sim.addBlock([0, 1.2 + 0.07, 0], undefined, 'weight20'); run(sim, 3);
  yes('20 kg on a window frame: it holds', sim.objects.includes(w) && w.maxUtil > 0.01 && w.maxUtil < 0.2, `${(w.maxUtil * 100).toFixed(1)}%`);
  sim.addBlock([0, 1.2 + 0.14 + 0.26, 0], undefined, 'block', [1, 1, 0.24]); run(sim, 0.4);     // 72 kg more: still fine
  yes('a further 72 kg: it still holds', sim.objects.includes(w), `${(w.maxUtil * 100).toFixed(0)}%`);
  const sim2 = fresh(), w2 = sim2.addBlock([0, 0.6, 0], stand, 'window'); run(sim2, 1);
  sim2.addBlock([0, 1.2 + 0.38, 0], undefined, 'cube750'); run(sim2, 2);                        // a tonne of concrete
  const gone = sim2.events.filter((e) => e.type === 'smash' || e.type === 'crumble');
  yes('a tonne of concrete set on it brings the frame down and breaks a pane', !sim2.objects.includes(w2) && gone.some((e) => /glass/i.test(e.mat?.name ?? '')), `${gone.length} breaks: ${[...new Set(gone.map((e) => e.mat?.name))].join(', ')}`);
}
}

if (want(21)) {
// 21. crushing: brittle masonry loaded past its crushing strength splits; below it, it carries
{
  const legs = (sim) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => sim.addBlock([x * 0.3, 0.0325, z * 0.3], undefined, 'brick', [0.4, 1, 0.4]));   // four pieces of brick, 86 x 41 mm each
  const sim = fresh(), small = legs(sim); run(sim, 1);
  const cap = (MATERIALS.brick.comp ?? MATERIALS.brick.strength) * small[0].dims[0] * small[0].dims[2];
  sim.addBlock([0, 0.065 + 0.375, 0], undefined, 'cube750'); run(sim, 1.5);                        // one tonne: 2.5 kN each
  const u = Math.max(...small.map((o) => o.maxUtil));
  yes('a tonne on four small pieces of brick is carried', small.every((o) => sim.objects.includes(o)) && u < 0.1 && u > 0.01 && !sim.events.length, `${(u * 100).toFixed(1)}% of ${(cap / 1000).toFixed(0)} kN each`);
  const sim2 = fresh(), s2 = legs(sim2); run(sim2, 1);
  sim2.addBlock([0, 0.065 + 2.25, 0], undefined, 'cube750', [3, 6, 3]); run(sim2, 1.5);            // 55 tonnes: 134 kN each
  const ev = sim2.events.find((e) => e.type === 'crush');
  yes('55 tonnes on them crushes them: they split', s2.some((o) => !sim2.objects.includes(o)) && !!ev && ev.parts.length >= 2 && ev.sigma >= (MATERIALS.brick.comp ?? MATERIALS.brick.strength), ev ? `${(ev.sigma / 1e6).toFixed(0)} MPa against ${((MATERIALS.brick.comp ?? MATERIALS.brick.strength) / 1e6).toFixed(0)} MPa` : `no event; ${(Math.max(...s2.map((o) => o.maxUtil)) * 100).toFixed(0)}%`);
}
}

if (want(22)) {
// 22. heavy on light: a brick under a tonne of concrete stays a brick's height off the platform and reads the tonne
{
  const sim = fresh(), b = sim.addBlock([0, 0.0325, 0], undefined, 'brick'); run(sim, 1);
  const c = sim.addBlock([0, 0.065 + 0.376, 0], undefined, 'cube750'); run(sim, 3);
  check('brick under a tonne: height of its middle, mm', b.body.translation().y * 1000, 32.5, 2.5);
  check('brick under a tonne: force through it / weight on it', b.load / (c.mass * g), 1.0, 0.06);
}
}

if (want(23)) {
// 23. at rest means at rest: the house and its deck do not tremble, and a round tube stays where it is put
{
  const sim = fresh(), made = [];
  const PARTS = house([-10.6, 0, -0.6]); for (const p of PARTS) made.push(p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined));
  sim.assemble(made, undefined, made.filter((_, i) => PARTS[i].founded));
  let first = 0, later = 0, who = '';
  for (let i = 0; i < 600; i++) {
    sim.step(i % 7 === 0 ? 0.034 : 0.0167);                 // uneven frames, as in a browser
    for (const o of made) { const v = o.body.linvel(), sp = Math.hypot(v.x, v.y, v.z); if (i < 60) first = Math.max(first, sp); else if (sp > later) { later = sp; who = o.label; } }
  }
  yes('the house does not jolt when it is first put down', first < 0.05 && !sim.events.length, `fastest part ${(first * 1000).toFixed(1)} mm/s`);
  yes('after that nothing in it moves faster than 25 mm/s', later < 0.025 && !sim.events.length, `${(later * 1000).toFixed(1)} mm/s (${who})`);
  const s2 = fresh(), tube = s2.addMember('scaffold', [0, 0.03, 0]); run(s2, 4);
  const t = tube.body.translation();
  yes('a scaffold tube laid on the platform stays put', Math.hypot(t.x, t.z) < 0.01, `moved ${(Math.hypot(t.x, t.z) * 1000).toFixed(1)} mm`);
}
}

if (want(24)) {
// 24. nothing is held up that should fall: a plank stood on end and leaning five degrees topples
{
  const sim = fresh(), lean = 5 * Math.PI / 180, q = { x: 0, y: 0, z: Math.sin((Math.PI / 2 - lean) / 2), w: Math.cos((Math.PI / 2 - lean) / 2) };
  const p = sim.addMember('plank', [0, 1.5 * Math.cos(lean) + 0.03, 0], q); run(sim, 4);
  yes('a plank on end, leaning five degrees, falls over', p.body.translation().y < 0.2, `its middle is at ${p.body.translation().y.toFixed(2)} m`);
}
}

if (want(25)) {
// 25. the worst a user can do: carry the thirty-tonne house and set it down on its own timber deck. The deck is crushed and the
//     house comes to rest on what is left of it, in one piece. Nothing is thrown about.
{
  const sim = fresh(), made = [];
  const PARTS = house([-10.6, 0, -0.6]); for (const p of PARTS) made.push(p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined));
  sim.assemble(made, undefined, made.filter((_, i) => PARTS[i].founded)); run(sim, 2);
  const w = made.find((o) => o.kind === 'window'), t = w.body.translation(), n = sim.groupOf(w).length;
  sim.grab(w);
  for (let i = 0; i < 90; i++) { const f = Math.min(1, i / 40); sim.moveHeld([t.x + 1.5 * f, t.y + 0.22, t.z + 0.6 * f], t.y); sim.step(1 / 60); }
  sim.release();
  let fastest = 0, splinter = 0, heavy = 0, far = 0;
  for (let i = 0; i < 1200; i++) { sim.step(1 / 60); for (const o of sim.objects) { const v = o.body.linvel(), p = o.body.translation(); if (o.mass < 0.1) splinter = Math.max(splinter, Math.hypot(v.x, v.y, v.z)); else fastest = Math.max(fastest, Math.hypot(v.x, v.y, v.z)); if (o.mass > 10) heavy = Math.max(heavy, Math.hypot(v.x, v.y, v.z)); far = Math.max(far, Math.hypot(p.x + 9, p.z), p.y); } }
  // (a wreck settles bit by bit: a scrap of render slides off, a window frame left standing topples half a minute later. At rest is when all of it together
  // has less than ten joules left for a whole second; falling, it had some hundred thousand.)
  const energy = () => { let E = 0; for (const o of sim.objects) { const v = o.body.linvel(); E += 0.5 * o.mass * (v.x * v.x + v.y * v.y + v.z * v.z); } return E; }; let quiet = 0, extra = 0; while (quiet < 60 && extra < 1200) { sim.step(1 / 60); extra++; quiet = energy() < 10 ? quiet + 1 : 0; }
  yes('it has come to rest', quiet >= 60, `after ${(20 + extra / 60).toFixed(1)} s, ${energy().toFixed(2)} J of movement left in it, ${sim.groupOf(w).length} of ${n} parts still together`);
  yes('nothing went through the floor', !sim.events.some((e) => e.type === 'lost') && sim.objects.every((o) => o.body.translation().y > -0.05), `${sim.events.filter((e) => e.type === 'lost').length} lost`);
  yes('the deck under it broke', sim.events.some((e) => e.type === 'fracture' || e.type === 'unlink'), `${sim.events.filter((e) => e.type === 'fracture').length} breaks, ${sim.events.filter((e) => e.type === 'unlink').length} fixings let go`);
  // (a snapped plastic gutter lets go of up to 240 J/kg of bending, which is 20 m/s; nothing with any weight to it does, and a ridge tile that snaps can whip round at 13. A splinter of a few grams squeezed out from under tonnes of house is another matter: it weighs nothing)
  yes('nothing was thrown about', fastest < 21 && splinter < 30 && heavy < 12 && far < 14, `fastest ${fastest.toFixed(1)} m/s, splinters under 100 g ${splinter.toFixed(1)} m/s, heaviest movers ${heavy.toFixed(1)} m/s, farthest ${far.toFixed(1)} m`);
}
}

if (want(26)) {
// 26. earthquake: the ground does what the instrument recorded, holds a house up or brings it down as those did, and glides home afterwards
{
  const Q = await import('../../../src/components/lab/engine/quakes.ts'), shake = (level, make, secs = 60) => {
    const sim = fresh(), made = make(sim); run(sim, 1); const h = hazard(sim, 'earthquake', level); let peak = 0, vmax = 0, p = [0, 0, 0], v = [0, 0, 0];
    for (let i = 0; i < secs * 120 && !h.done; i++) { sim.step(1 / 120); const n = h.ground.map((x, k) => (x - p[k]) * 120), a = n.map((x, k) => (x - v[k]) * 120); p = [...h.ground]; v = n; if (i > 2) { peak = Math.max(peak, Math.hypot(a[0], a[2]) / g); vmax = Math.max(vmax, Math.hypot(v[0], v[2])); } }
    return { sim, made, h, peak, vmax };
  };
  const L = HAZARDS.earthquake.levels, rec = (l) => Q.QUAKES[L[l].rec];
  for (const l of [0, 1]) { const r = shake(l, (sim) => [sim.addBlock([3, 0.25, 0])], 30), want = Math.max(...rec(l).g.slice(0, 3)) * L[l].times; check(`${rec(l).name}: peak ground acceleration, g`, r.peak, want, 0.15 * want + 0.02); check(`${rec(l).name}: fastest the ground moves, m/s`, r.vmax, rec(l).v * L[l].times, 0.2 * rec(l).v * L[l].times + 0.02); }
  const a = shake(0, builtHouse); yes('a moderate one leaves the house standing', roofOn(a.sim, a.made) === 8 && a.made.every((o) => a.sim.objects.includes(o)), `${a.sim.links.length} fixings holding`);
  const b = shake(4, (sim) => { const m = builtHouse(sim); m.push(sim.addBlock([2, 0.6, 0], undefined, 'brick_wall')); return m; }, 14); yes('catastrophic: the house comes apart', roofOn(b.sim, b.made) <= 1, `${b.sim.links.length} fixings left, ${roofOn(b.sim, b.made)} roof panels on`);
  const w = b.made.at(-1); yes('and a free-standing brick wall section beside it goes over', !b.sim.objects.includes(w) || w.body.translation().y < 0.45);
  // stopped in the middle: a brick on the floor must not notice the ground going home
  const sim = fresh(), brick = sim.addBlock([3, 0.05, 0], undefined, 'brick'); run(sim, 0.5); const h = hazard(sim, 'earthquake', 4); for (let i = 0; i < 6 * 120; i++) sim.step(1 / 120); h.stop(); sim.hazard = null; const from = Math.hypot(...sim.groundAt()); run(sim, 0.3); const rel = () => { const t = brick.body.translation(), q = sim.groundAt(); return [t.x - q[0], t.z - q[2]]; }, r0 = rel(); run(sim, 4); const r1 = rel();
  yes('stopped halfway, the ground glides back without jerking what stands on it', Math.hypot(...sim.groundAt()) < 1e-3 && Math.hypot(r1[0] - r0[0], r1[1] - r0[1]) < 0.4 * from + 0.02, `from ${from.toFixed(2)} m out; a brick slid ${(Math.hypot(r1[0] - r0[0], r1[1] - r0[1]) * 1000).toFixed(0)} mm`);
}
}

if (want(27)) {
// 27. wind: a free-standing wall feels 1.2 to 1.4 times the pressure of the wind on its face, taken over a while; one in its lee much less; a sheet on trestles lifts off
{
  const up = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }, sumX = (o) => o.ext.reduce((s, e) => s + e.f[0], 0), A = 1.2 * 2.4;
  const mean = (sim, o, h, secs) => { let F = 0, q = 0, n = 0; for (let i = 0; i < secs * 60; i++) { sim.step(1 / 60); const v = h.air([-3, 1.2, 0]); F += sumX(o); q += 0.5 * 1.225 * v[0] * Math.hypot(v[0], v[2]); n++; } return { F: F / n, q: q / n }; };
  const sim = fresh(), a = sim.addMember('wall_render', [0, 1.2, 0], up); run(sim, 1); sim.attach(a);
  const h = hazard(sim, 'wind', 0, 0); run(sim, 4); const m = mean(sim, a, h, 20); check('wall facing a gale: force coefficient over twenty seconds', m.F / (m.q * A), 1.3, 0.2);
  const sb = fresh(), a2 = sb.addMember('wall_render', [0, 1.2, 0], up), b2 = sb.addMember('wall_render', [2.5, 1.2, 0], up); run(sb, 1); sb.attach(a2); sb.attach(b2); const hb = hazard(sb, 'wind', 0, 0); run(sb, 4); const mb = mean(sb, b2, hb, 12);
  yes('a wall 2.5 m behind another is sheltered', Math.abs(mb.F) < 0.62 * m.F, `${(mb.F / 1000).toFixed(2)} kN against ${(m.F / 1000).toFixed(2)} kN in the open`);
  const s2 = fresh(); s2.addBlock([-0.9, 0.25, 0], undefined, 'block'); s2.addBlock([0.9, 0.25, 0], undefined, 'block'); const ply = s2.addMember('ply', [0, 0.52, 0]); run(s2, 2);
  const p0 = ply.body.translation().x; hazard(s2, 'wind', 2, 0); run(s2, 8);
  yes('a plywood sheet lying on two blocks is carried off by a category 3 hurricane', !s2.objects.includes(ply) || Math.abs(ply.body.translation().x - p0) > 2);
  const s3 = fresh(), made = builtHouse(s3); hazard(s3, 'wind', 0, 30, HOME); run(s3, 12);
  yes('a gale does not trouble the house', roofOn(s3, made) === 8 && !s3.events.some((e) => e.type === 'fracture'), `hardest-worked fixing ${(Math.max(...s3.links.map((l) => l.util)) * 100).toFixed(0)}%, ${s3.events.filter((e) => e.type === 'unlink').length} let go`);
}
}

if (want(28)) {
// 28. tornado: the weakest strips roofing and leaves the walls; the strongest leaves nothing standing
{
  const walls = (sim, made) => made.filter((o) => o.kind.startsWith('wall') && sim.objects.includes(o) && sim.groupOf(o).length > 5).length;
  const s1 = fresh(), m1 = builtHouse(s1), h1 = hazard(s1, 'tornado', 0, 20, HOME); for (let i = 0; i < 1500 && !h1.done; i++) s1.step(1 / 60);
  yes('EF1 tornado: the walls stay up', walls(s1, m1) >= 8, `${walls(s1, m1)} of 11 wall panels still fixed, ${roofOn(s1, m1)} of 8 roof panels`);
  const s5 = fresh(), m5 = builtHouse(s5), h5 = hazard(s5, 'tornado', 3, 20, HOME); for (let i = 0; i < 2400 && !h5.done; i++) s5.step(1 / 60);
  yes('EF5 tornado: nothing is left standing', roofOn(s5, m5) === 0 && walls(s5, m5) <= 2, `${walls(s5, m5)} wall panels, ${roofOn(s5, m5)} roof panels, ${s5.events.filter((e) => e.type === 'unlink').length} fixings let go`);
}
}

if (want(29)) {
// 29. flood: Archimedes, a board that will not float on its edge, a flood that comes up evenly and into the house last, and water that leans on walls
{
  const { createWater } = await import('../../../src/components/lab/engine/water.ts'), sim = fresh(), q = { x: Math.sin(0.06), y: 0, z: 0, w: Math.cos(0.06) }, plank = sim.addMember('plank', [0, 1.05, 0]), joist = sim.addMember('joist', [0, 1.12, 3], q);
  const tank = createWater(sim, { centre: [0, 0, 0], dir: [1, 0, 0], floor: 0, rho: 1000, volume: (o) => o.sec.A * o.L }); tank.eta.fill(1); sim.hazard = { step() {}, frame(dt) { for (const o of sim.objects) { o.ext.length = 0; o.body.resetForces(false); o.body.resetTorques(false); } tank.frame(dt, () => ({ h: 1, u: 0, foam: 0, far: 1, side: 1 })); } };
  run(sim, 10); let d = 0; for (let i = 0; i < 120; i++) { sim.step(1 / 60); d += (tank.at(0, 0).eta - (plank.body.translation().y - 0.025)) / 0.05 / 120; }
  check('softwood plank in still water: share of its depth under water', d, MATERIALS.timber.density / 1000, 0.03);
  const r = joist.body.rotation(), upy = 1 - 2 * (r.x * r.x + r.z * r.z); yes('a joist put in on its edge turns flat', Math.abs(upy) < 0.3, `its edge now points ${(Math.acos(Math.min(1, Math.abs(upy))) * 180 / Math.PI).toFixed(0)} degrees from upright`);
  const s2 = fresh(), list = modern(HOME), made = list.map((p) => (p.kind in SOLIDS ? s2.addBlock(p.pos, p.quat, p.kind, p.scale) : s2.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined))); s2.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded));
  const block = s2.addBlock([-14, 0.25, 6], undefined, 'block'); run(s2, 1); const n0 = s2.links.length, h = hazard(s2, 'flood', 0, 0, HOME); run(s2, 10); const o1 = h.flow.at(-20, 0).h, i1 = h.flow.at(-10.6, -0.6).h; run(s2, 30); const o2 = h.flow.at(-20, 0).h;
  yes('the water comes up evenly outside and is kept out at first', o1 > 0.3 && i1 < 0.02, `after ten seconds ${o1.toFixed(2)} m outside, ${i1.toFixed(2)} m inside`); check('and ends as deep as it should, m', o2, HAZARDS.flood.levels[0].depth, 0.12);
  const lift = block.ext.reduce((s, e) => s + e.f[1], 0); check('concrete block under water: lift / weight of water displaced', lift / (1000 * g * 0.125), 1.0, 0.08); yes('and it has not moved', Math.abs(block.body.translation().y - 0.25) < 0.01);
  const openings = new Set(s2.events.filter((e) => /door|window/i.test(e.label ?? '')).map((e) => e.label)), walls = () => s2.objects.filter((o) => /^wall_(render|clad)/.test(o.kind)).length; yes('a slow flood of 1.2 m bursts doors and windows in, not walls', s2.links.length > 0.97 * n0 && openings.size > 0 && walls() === list.filter((p) => /^wall_(render|clad)/.test(p.kind)).length, `${s2.links.length} of ${n0} fixings, gave way: ${[...openings].join(', ')}; ${walls()} wall panels`);
}
}

if (want(30)) {
// 30. fire: Eurocode strength loss, char rate, spread and collapse
{
  check('steel at 600 C keeps this share of its yield strength (EN 1993-1-2)', STEEL_FY(600), 0.47, 0.001);
  check('ISO 834 gas temperature after 30 minutes, C', ISO834(30), 842, 1);
  const sim = fresh(), j = sim.addMember('joist', [0, 0.03, 0]); run(sim, 1);
  const h = hazard(sim, 'fire', 0, 0, [0, 0, 0]); run(sim, 10 * 60 / FIRE_RATE);
  check('softwood joist alight for ten minutes: char depth, mm', j.fire.char * 1000, 8.0, 0.5);
  run(sim, 30 * 60 / FIRE_RATE);
  yes('it has burnt through by forty minutes (47 mm at 0.8 mm a minute from both sides)', !sim.objects.includes(j));
  const s2 = fresh(), made = builtHouse(s2), h2 = hazard(s2, 'fire', 0, 0, HOME); run(s2, 12 * 60 / FIRE_RATE);
  const alight = s2.objects.filter((o) => o.fire?.burning).length;
  yes('in the house it spreads from the one part it started in', alight > 5, `${alight} parts alight after 12 minutes`);
  run(s2, 103 * 60 / FIRE_RATE);
  yes('and within two hours the roof is down (the walls are 160 mm of solid timber, charring at 0.65 mm a minute)', roofOn(s2, made) === 0, `${s2.links.length} fixings left at ${h2.clock.toFixed(0)} minutes`);
}
}

if (want(31)) {
// 31. vehicles: they stand on their springs with their kerb weight, brake as tyres let them, and fold as they do in crash tests
{
  const put = (sim, kind, x, z = 0, yaw = 0) => sim.addBlock([x, SOLIDS[kind].dims[1] / 2 + 0.002, z], { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, kind);
  const go = (o, v) => { o.body.setLinvel({ x: v, y: 0, z: 0 }, true); for (const w of o.car.wheels) w.rate = Math.abs(v) / w.r; };
  const barrier = (sim, face, half = 3, z = 0) => { const b = sim.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(face + 1, 2, z)); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(1, 2, half).setFriction(0.4), b); };
  for (const [kind, kg] of [['car_hatch', 1150], ['car_sedan', 1550], ['car_suv', 2200], ['car_pickup', 2600], ['car_van', 2400], ['car_truck', 9000], ['car_bus', 13000]]) {
    const sim = fresh(), o = put(sim, kind, 0), y = o.wp[1]; run(sim, 3); const p = sim.ofCar(o.car);
    yes(`${SOLIDS[kind].label}: parked`, Math.abs(p.mass - kg) < 0.01 * kg && Math.abs(p.wp[1] - y) < 0.012 && p.cl.asleep && !sim.events.length, `${p.mass.toFixed(0)} kg, moved ${((p.wp[1] - y) * 1000).toFixed(1)} mm on its springs`);
  }
  { const sim = fresh(), o = put(sim, 'car_sedan', 0), v = 50 / 3.6; go(o, v); o.car.brake = 1; for (let i = 0; i < 300; i++) sim.step(1 / 60); check('braking from 50 km/h on dry asphalt, m', sim.ofCar(o.car).wp[0], v * v / (2 * 0.82 * g), 1.0); }
  // Full width into a rigid wall at 56 km/h, as the US NCAP does it: 0.5 to 0.7 m of crush, stopped in 60 to 100 ms, 25 to 45 g at the worst
  for (const kind of ['car_hatch', 'car_sedan', 'car_suv']) {
    const sim = fresh(), L = SOLIDS[kind].dims[0], o = put(sim, kind, -L / 2 - 0.6), v = 56 / 3.6; barrier(sim, 0); go(o, v); let last = v, t0 = -1, t1 = -1, worst = 0; const gs = [];
    for (let i = 0; i < 180; i++) { sim.step(sim.world.timestep + 1e-9); const u = sim.ofCar(o.car).cl.v[0]; gs.push((last - u) / sim.world.timestep / g); last = u; if (gs[i] > 2 && t0 < 0) t0 = i; if (t0 >= 0 && t1 < 0 && u < 0.05) t1 = i; worst = Math.max(worst, gs.slice(-4).reduce((a, b) => a + b, 0) / 4); }
    const crush = Math.max(...o.car.cells.map((c) => c.d[0])), ms = (t1 - t0) * sim.world.timestep * 1000, back = -last * 3.6;
    yes(`${SOLIDS[kind].label} into a wall at 56 km/h`, crush > 0.45 && crush < 0.75 && worst > 20 && worst < 48 && ms > 50 && ms < 105, `front in by ${crush.toFixed(2)} m, ${worst.toFixed(0)} g over 33 ms, stopped in ${ms.toFixed(0)} ms`);
    yes('and it is thrown back slowly', back > -1 && back < 9, `${back.toFixed(1)} km/h`); yes('and the cabin holds', Math.max(...o.car.cells.filter((c) => c.sort === 3).map((c) => c.d[0])) < 0.12);
  }
  { // head on: the two share what they had, and most of the energy goes into the metal
    const sim = fresh(), a = put(sim, 'car_sedan', -3.2), b = put(sim, 'car_hatch', 3.0, 0, Math.PI), v = 50 / 3.6; go(a, v); b.body.setLinvel({ x: -v, y: 0, z: 0 }, true); for (const w of b.car.wheels) w.rate = v / w.r; const P0 = (a.mass - b.mass) * v, E0 = 0.5 * (a.mass + b.mass) * v * v;
    for (let i = 0; i < 12; i++) sim.step(1 / 60); let P = 0, E = 0; for (const o of sim.objects) { P += o.mass * o.cl.v[0]; E += 0.5 * o.mass * (o.cl.v[0] ** 2 + o.cl.v[2] ** 2); }
    check('two cars head on: momentum gone astray, as a share of what one brought', (P0 - P) / (a.mass * v), 0, 0.05); yes('two cars head on: the energy is in the metal', E / E0 < 0.12, `${(100 * E / E0).toFixed(0)}% still in movement`);
  }
  { // into a house wall: the panel breaks or comes off, and the car goes on more slowly
    const sim = fresh(), wall = sim.addMember('wall_render', [0, 1.2, 0], up); run(sim, 1); sim.attach(wall); const o = put(sim, 'car_sedan', -4), v = 50 / 3.6; go(o, v); let after = 0;
    for (let i = 0; i < 240; i++) { sim.step(1 / 60); const p = sim.ofCar(o.car); if (!after && p.wp[0] > 1) after = p.cl.v[0]; }
    yes('through a wall panel', sim.events.some((e) => e.type === 'unlink' || e.type === 'smash' || e.type === 'fracture') && after > 0.4 * v && after < v, `${(after * 3.6).toFixed(0)} km/h left of 50`);
  }
}
}

if (want(32)) {
// 32. the other one
{
  const sim = fresh(), made = builtHouse(sim), h = hazard(sim, 'mystery', 3, 0, HOME); for (let i = 0; i < 60 * 25 && !h.done; i++) sim.step(1 / 60);
  const ducks = sim.objects.filter((o) => o.kind === 'duck');
  yes('it does what it says', ducks.length >= 20 && Math.max(...ducks.map((d) => d.mass)) > 40000 && roofOn(sim, made) <= 5,       // (it may land on one end and roll off)
     `${ducks.length}, the heaviest ${(Math.max(...ducks.map((d) => d.mass)) / 1000).toFixed(0)} t, ${roofOn(sim, made)} of 8 roof panels left`);
}
}

if (want(33)) {
// 33. a landslide: boulders at their real weight, a mudflow a house survives and a rock avalanche it does not, and it sets where it stops
{
  let sim = fresh(), made = builtHouse(sim), h = hazard(sim, 'landslide', 0, 0, HOME); for (let i = 0; i < 60 * 60 && !h.done; i++) sim.step(1 / 60);
  const rocks = sim.objects.filter((o) => o.kind === 'boulder'), d = rocks[0].dims[0]; let v = 0; for (let k = 0; k < h.flow.U.length; k++) v = Math.max(v, Math.hypot(h.flow.U[k], h.flow.V[k]));
  check('boulder: mass against a granite ball of its size, kg', rocks[0].mass, 2700 * Math.PI / 6 * d ** 3, 0.02 * rocks[0].mass);
  yes('a mudflow leaves the roof on and comes to rest', h.done && roofOn(sim, made) >= 7 && v < 0.8, `${roofOn(sim, made)} of 8 roof panels, fastest mud ${v.toFixed(2)} m/s at ${h.time.toFixed(0)} s`);
  sim = fresh(); made = builtHouse(sim); h = hazard(sim, 'landslide', 3, 0, HOME); for (let i = 0; i < 60 * 14 && !h.done; i++) sim.step(1 / 60);
  yes('a rock avalanche takes the house apart', roofOn(sim, made) <= 2, `${roofOn(sim, made)} of 8 roof panels, ${sim.links.length} fixings left`);
}
}

if (want(34)) {
// 34. the other other one
{
  const sim = fresh(), made = builtHouse(sim), h = hazard(sim, 'mystery2', 2, 0, HOME); let seen = 0, top = 0;
  for (let i = 0; i < 60 * 60 && !h.done; i++) { sim.step(1 / 60); seen = Math.max(seen, h.ufos.length); if (i % 10 === 0) for (const o of sim.objects) top = Math.max(top, o.body.translation().y); }
  yes('it also does what it says', seen === 5 && top > 10 && roofOn(sim, made) === 0, `${seen} of them, things got ${top.toFixed(0)} m up, ${roofOn(sim, made)} roof panels left`);
}
}

if (want(35)) {
// 35. nothing reports carrying more than it can, long things turn slowly, and metal and plastic fold and tear instead of snapping clean
{
  const sim = fresh(), made = builtHouse(sim), h = hazard(sim, 'tornado', 1, 0, HOME); let ductile = 0, any = 0, tip = 0, bad = 0;
  for (let i = 0; i < 60 * 25 && !h.done; i++) {
    sim.step(1 / 60);
    for (const o of sim.objects) {
      if (!(o.maxUtil === o.maxUtil)) bad++;
      any = Math.max(any, o.maxUtil || 0); if (o.mat.ductile && o.sec) ductile = Math.max(ductile, o.maxUtil);
      const w = o.body.angvel(); tip = Math.max(tip, Math.hypot(w.x, w.y, w.z) * Math.max(...o.half));
    }
    for (const l of sim.links) if (!(l.util === l.util)) bad++;
  }
  yes('tornado: no ductile part reports more than 115% of its strength', ductile <= 1.1501, ductile.toFixed(3));
  yes('tornado: no part reports more than five times its strength, and no figure is ever not a number', any <= 5 && bad === 0, `${any.toFixed(2)}, ${bad} bad`);
  yes('tornado: the end of the longest thing tumbling never sweeps faster than the wind that turns it', tip <= HAZARDS.tornado.levels[1].v, `${tip.toFixed(1)} m/s in a wind of ${HAZARDS.tornado.levels[1].v}`);
  const torn = sim.events.filter((e) => e.type === 'fracture' && /Gutter|downpipe/.test(e.label)).length, bent = sim.events.filter((e) => e.type === 'yield' && /Gutter|downpipe/.test(e.label)).length;
  yes('tornado: PVC gutters do not fold', bent === 0, `${bent} folded, ${torn} snapped`);
}
}

if (want(36)) {
// 36. weights: a finished wall panel weighs what its timber and its finish weigh; a tornado that flies plywood leaves a concrete block where it is
{
  const sim = fresh(), wall = sim.addMember('wall_brick', [0, 0.2, 0]);
  check('brick-faced CLT wall panel: mass, kg', wall.mass, 0.14 * 1.2 * 2.4 * 470 + 1.2 * 2.4 * 45, 3);
  const s2 = fresh(), block = s2.addBlock([-9, 0.26, 2], undefined, 'block'), ply = s2.addMember('ply12', [-13, 0.02, -2]); for (let i = 0; i < 90; i++) s2.step(1 / 60);
  const b0 = block.body.translation(), p0 = ply.body.translation(), at = [b0.x, p0.x, b0.z, p0.z], h = hazard(s2, 'tornado', 0, 0, [-11, 0, 0]); let far = 0;
  for (let i = 0; i < 60 * 14 && !h.done; i++) { s2.step(1 / 60); if (!s2.objects.includes(ply)) { far = 99; continue; } const p = ply.body.translation(); far = Math.max(far, Math.hypot(p.x - at[1], p.z - at[3])); }
  const b1 = block.body.translation();
  yes('EF1 tornado: a 300 kg concrete block stays put and a plywood sheet does not', Math.hypot(b1.x - at[0], b1.z - at[2]) < 0.05 && far > 2, `block ${(Math.hypot(b1.x - at[0], b1.z - at[2]) * 1000).toFixed(0)} mm, sheet ${far === 99 ? 'broken up and gone' : far.toFixed(1) + ' m'}`);
}
}

if (want(37)) {
// 37. the furnished house with the clay roof: it stands, every course of tiles is its own fixed part, and a tornado strips them
{
  const sim = fresh(), list = modern([-10.6, 0, -0.6]), made = [];
  for (const p of list) made.push(p.kind in SOLIDS ? sim.addBlock(p.pos, p.quat, p.kind, p.scale) : sim.addMember(p.kind, p.pos, p.quat, p.L ?? MEMBERS[p.kind].L, null, 0, p.scale ? [p.scale[1], p.scale[2]] : undefined));
  sim.assemble(made.filter((_, i) => !list[i].loose), undefined, made.filter((_, i) => list[i].founded)); const at = made.map((o) => o.body.translation().y);
  for (let i = 0; i < 240; i++) sim.step(1 / 60);
  const tiles = made.filter((o) => o.kind === 'pantiles'), fixed = (o) => sim.links.some((l) => l.a === o || l.b === o), sag = Math.max(...made.map((o, i) => Math.abs(o.body.translation().y - at[i])));
  yes('clay-roofed house: stands as built, nothing breaks, nothing moves', sim.events.length === 0 && sag < 0.02 && made.every((o) => sim.objects.includes(o)), `${sim.events.length} events, most movement ${(sag * 1000).toFixed(0)} mm`);
  yes('clay-roofed house: 32 courses of pantiles, each a part of its own fixed to the deck', tiles.length === 32 && tiles.every(fixed), `${tiles.length} courses, ${tiles.filter(fixed).length} fixed`);
  check('a course of clay pantiles 1.2 m wide and 1 m down the slope: mass, kg', sim.addMember('pantiles', [20, 0.5, 20], undefined, 1).mass, 1900 * 1.0 * 6 * (0.1 + Math.PI * 0.05) * 0.014, 2.5);
  const h = hazard(sim, 'tornado', 1, 0, HOME); for (let i = 0; i < 60 * 25 && !h.done; i++) sim.step(1 / 60);
  const left = tiles.filter((o) => sim.objects.includes(o) && fixed(o) && o.L > 1.5).length;
  yes('clay-roofed house: an EF2 tornado strips tiles off it', left < 24, `${left} of 32 courses still whole and fixed`);
  check('a sofa: mass, kg', sim.addBlock([30, 1, 30], undefined, 'sofa').mass, 52, 1);
}
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
