// The converter from a lab scene to an engineering model (lab/fromLab.ts): small hand-made scenes whose answers are known in
// closed form, then the lab's two ready-made buildings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromLab, type Converted, type LabScene } from '../lab/fromLab.ts';
import { roleOf } from '../lab/roles.ts';
import { shearModulus } from '../lab/materials.ts';
import { solve } from '../solve.ts';
import { stationAt } from '../results.ts';
import type { CaseResult, Vec3 } from '../model.ts';
import { SECTIONS } from '../../components/lab/engine/parts.ts';
import { LAB, labScene } from './labScenes.ts';

const g = 9.81, S355 = LAB.MATERIALS.s355, IPE = SECTIONS.ipe200, SHS = SECTIONS.shs;
type Quat = { x: number; y: number; z: number; w: number };
const I: Quat = { x: 0, y: 0, z: 0, w: 1 };
const about = (axis: Vec3, angle: number): Quat => { const s = Math.sin(angle / 2); return { x: axis[0] * s, y: axis[1] * s, z: axis[2] * s, w: Math.cos(angle / 2) }; };
const UP = about([0, 0, 1], Math.PI / 2);                   // a part's length (its own x) stood upright
const part = (kind: string, pos: Vec3, quat: Quat = I, more: Record<string, unknown> = {}) => ({ kind, pos, quat, k: { s: 1, e: 1 }, scale: kind in LAB.SOLIDS ? [1, 1, 1] : [1, 1], ...more });
const link = (a: number, b: number, at: Vec3, n: Vec3 = [0, -1, 0], t: Vec3 = [0, 0, 1], len = 0.1, wide = 0.05) => ({ a, b, at, n, t, len, wide, T: 1e5, V: 1e5 });
const close = (got: number, want: number, tol: number, what: string) => assert.ok(Math.abs(got - want) <= tol * Math.abs(want), `${what}: got ${got}, expected ${want} (off by ${((got - want) / want).toExponential(2)})`);

/** Result at distance s along lab part `i` (which may have been cut into several members). */
function along(c: Converted, k: CaseResult, i: number, s: number) {
  const seg = c.parts[i].members.find((m) => s >= m.from - 1e-9 && s <= m.to + 1e-9);
  assert.ok(seg, `part ${i} has no member at ${s} m`);
  return stationAt(k, seg.id, s - seg.from);
}
const weightCase = (c: Converted) => { assert.ok(c.model, c.report.notes.join(' | ')); return solve(c.model).cases.weight; };
const up = (k: CaseResult) => Object.values(k.reactions).reduce((s, r) => s + r[1], 0);
/** What lab part i (a steel I-beam held at both its ends) carries beyond its own weight, N: downwards positive. */
function loadOn(c: Converted, k: CaseResult, i: number): number {
  const ids = c.parts[i].members.map((m) => m.id), ms = c.model!.members.filter((m) => ids.includes(m.id)), ends = new Set([ms[0].from, ms[ms.length - 1].to]);
  return [...ends].reduce((s, n) => s + k.reactions[n][1], 0) - S355.density * SECTIONS.ipe200.A * g * c.parts[i].members.reduce((s, m) => s + m.to - m.from, 0);
}

/** A steel I-beam 3 m long with its middle 1 m above the ground, fixed down at both ends: the scene most of the small tests start from. */
const L = 3, beamScene = (quat: Quat = I, kind = 'ipe200', more: Record<string, unknown> = {}): LabScene => ({ parts: [part(kind, [0, 1, 0], quat, more)], links: [link(0, -1, [-L / 2, 0.9, 0]), link(0, -1, [L / 2, 0.9, 0])] });
const w = S355.density * IPE.A * g, c384 = L ** 4 / (384 * S355.E), G = S355.E / 2.6;
/** How far the middle of a fixed-ended beam comes down per unit of load per metre: bending, and shear deformation (which the lab's sections always count). */
const sag = (I: number, As: number) => c384 / I + L * L / (8 * G * As);

test('a beam fixed down at both ends sags under its own weight by wL⁴/384EI + wL²/8GAs, about its strong axis', () => {
  const c = fromLab(beamScene(), LAB), k = weightCase(c);
  close(along(c, k, 0, L / 2).d[1], -w * sag(IPE.Izz, IPE.Avy), 1e-9, 'sag');
  close(up(k), w * L, 1e-9, 'the supports carry its weight');
  assert.equal(c.report.frame, 1);
  close(c.report.weight.frame, w * L, 1e-12, 'weight reported');
});
test('laid on its side, the same beam sags about its weak axis', () => {
  const c = fromLab(beamScene(about([1, 0, 0], Math.PI / 2)), LAB), k = weightCase(c);
  close(along(c, k, 0, L / 2).d[1], -w * sag(IPE.Iyy, IPE.Avz), 1e-9, 'sag');
});
test('turned 30° about its length it sags both down and sideways, each by the right amount and the right way', () => {
  const th = Math.PI / 6, c = fromLab(beamScene(about([1, 0, 0], th)), LAB), d = along(c, weightCase(c), 0, L / 2).d;
  close(d[1], -w * (Math.cos(th) ** 2 * sag(IPE.Izz, IPE.Avy) + Math.sin(th) ** 2 * sag(IPE.Iyy, IPE.Avz)), 1e-9, 'down');
  close(d[2], w * Math.sin(th) * Math.cos(th) * (sag(IPE.Iyy, IPE.Avz) - sag(IPE.Izz, IPE.Avy)), 1e-9, 'sideways');
});
test('a beam running along Z, and one running backwards along X, sag the same', () => {
  for (const q of [about([0, 1, 0], Math.PI / 2), about([0, 1, 0], Math.PI)]) {
    const ends = [[-L / 2, 0, 0], [L / 2, 0, 0]].map((e) => { const s = Math.sin(q.y > 0.9 ? Math.PI : Math.PI / 2), co = Math.cos(q.y > 0.9 ? Math.PI : Math.PI / 2); return [co * e[0], 0.9, -s * e[0]] as Vec3; });
    const c = fromLab({ parts: [part('ipe200', [0, 1, 0], q)], links: ends.map((at) => link(0, -1, at)) }, LAB);
    close(along(c, weightCase(c), 0, L / 2).d[1], -w * sag(IPE.Izz, IPE.Avy), 1e-9, 'sag');
  }
});

/** Area and second moments of an outline about its own centre, by Green's theorem: independent of the figures the lab's catalogue carries. */
function ofOutline(P: number[][]) {
  let A = 0, cy = 0, cz = 0;
  for (let i = 0; i < P.length; i++) { const [y0, z0] = P[i], [y1, z1] = P[(i + 1) % P.length], x = y0 * z1 - y1 * z0; A += x / 2; cy += (y0 + y1) * x / 6; cz += (z0 + z1) * x / 6; }
  cy /= A; cz /= A; let Izz = 0, Iyy = 0, Iyz = 0;
  for (let i = 0; i < P.length; i++) { const y0 = P[i][0] - cy, z0 = P[i][1] - cz, y1 = P[(i + 1) % P.length][0] - cy, z1 = P[(i + 1) % P.length][1] - cz, x = y0 * z1 - y1 * z0;
    Izz += (y0 * y0 + y0 * y1 + y1 * y1) * x / 12; Iyy += (z0 * z0 + z0 * z1 + z1 * z1) * x / 12; Iyz += (y0 * z1 + 2 * y0 * z0 + 2 * y1 * z1 + y1 * z0) * x / 24; }
  return { A: Math.abs(A), Izz: Math.abs(Izz), Iyy: Math.abs(Iyy), Iyz: Iyz * Math.sign(A) };
}
test('a Z-purlin, whose two stiffnesses differ, leans sideways the right way and by the right amount', () => {
  const { A, Izz, Iyy, Iyz } = ofOutline(SECTIONS.z_purlin.outer), D = Izz * Iyy - Iyz * Iyz, long = 12, galv = LAB.MATERIALS.galv, wz = galv.density * A * g, c = long ** 4 / (384 * galv.E);
  const conv = fromLab({ parts: [part('z_purlin', [0, 1, 0], I, { L: long })], links: [link(0, -1, [-long / 2, 0.9, 0]), link(0, -1, [long / 2, 0.9, 0])] }, LAB), d = along(conv, weightCase(conv), 0, long / 2).d;
  close(d[1], -wz * c * Iyy / D, 0.02, 'down');              // 2%: over 12 m shear deformation adds about 1% to the bending worked out here
  close(d[2], wz * c * Iyz / D, 0.02, 'sideways');
  assert.ok(Math.abs(d[2]) > 0.5 * Math.abs(d[1]), 'the sideways lean is not small');
});
test('an angle leans sideways as it bends: the answer matches its outline, worked out here from scratch', () => {
  const { A, Izz, Iyy, Iyz } = ofOutline(SECTIONS.angle.outer);
  const D = Izz * Iyy - Iyz * Iyz, wa = S355.density * A * g;
  const c = fromLab(beamScene(I, 'angle'), LAB), d = along(c, weightCase(c), 0, L / 2).d;
  close(d[1], -wa * (c384 * Iyy / D + L * L / (8 * G * SECTIONS.angle.Avy)), 2e-3, 'down');               // 0.2%: the catalogue's figures come from a mesh of the outline, these from the outline itself
  close(d[2], wa * c384 * Iyz / D, 2e-3, 'sideways');
  assert.ok(Math.abs(d[2]) > 0.3 * Math.abs(d[1]), 'the sideways lean is not small');
});

test('a post stood on the ground shortens under its own weight by ρgL²/2E and the ground carries it', () => {
  const c = fromLab({ parts: [part('shs', [0, 1.5, 0], UP)], links: [link(0, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 0.1, 0.1)] }, LAB), k = weightCase(c);
  close(along(c, k, 0, 3).d[1], -S355.density * g * 9 / (2 * S355.E), 1e-9, 'top comes down');
  close(up(k), S355.density * SHS.A * 3 * g, 1e-9, 'reaction');
  assert.deepEqual(c.model!.supports.map((s) => s.fix), ['fixed']);
});
test('asked for pinned bases, a post on the ground is held in position only', () => {
  const c = fromLab({ parts: [part('shs', [0, 1.5, 0], UP)], links: [link(0, -1, [0, 0, 0])] }, LAB, { bases: 'pinned' });
  assert.deepEqual(c.model!.supports.map((s) => s.fix), ['pinned']);
});

test('a weight fixed to the middle of the beam is a point load there: WL³/192EI + WL/4GAs more', () => {
  const s = beamScene(); s.parts.push(part('cube300', [0, 1.25, 0])); s.links.push(link(1, 0, [0, 1.1, 0], [0, -1, 0], [0, 0, 1], 0.1, 0));
  const W = 2400 * 0.027 * g, c = fromLab(s, LAB), k = weightCase(c);
  close(along(c, k, 0, L / 2).d[1], -(w * sag(IPE.Izz, IPE.Avy) + W * (L ** 3 / (192 * S355.E * IPE.Izz) + L / (4 * G * IPE.Avy))), 1e-9, 'sag');
  close(up(k), w * L + W, 1e-9, 'reactions');
  close(c.report.weight.onFrame, W, 1e-12, 'weight put on the frame');
  assert.equal(c.report.carried, 1);
});
test('something lying along the whole beam is a spread load: its weight per metre', () => {
  const s = beamScene(); s.parts.push(part('cube300', [0, 1.25, 0], I, { scale: [10, 1, 1] })); s.links.push(link(1, 0, [0, 1.1, 0], [0, -1, 0], [1, 0, 0], 3, 0.1));
  const W = 2400 * 0.27 * g, c = fromLab(s, LAB);
  close(along(c, weightCase(c), 0, L / 2).d[1], -(w + W / L) * sag(IPE.Izz, IPE.Avy), 1e-9, 'sag');
  // and the same when it is the width of the fixing, not its length, that runs along the beam
  s.links[2] = link(1, 0, [0, 1.1, 0], [0, -1, 0], [0, 0, 1], 0.1, 3);
  const c2 = fromLab(s, LAB);
  close(along(c2, weightCase(c2), 0, L / 2).d[1], -(w + W / L) * sag(IPE.Izz, IPE.Avy), 1e-9, 'sag');
});
test('a round lump weighs what a cylinder of its size weighs', () => {
  const s = beamScene(); s.parts.push(part('cylinder', [0, 1.25, 0])); s.links.push(link(1, 0, [0, 1.1, 0]));
  const K = LAB.SOLIDS.cylinder;
  close(fromLab(s, LAB).report.weight.onFrame, K.density * Math.PI / 4 * K.dims[0] * K.dims[1] * K.dims[2] * g, 1e-12, 'weight');
});
test('a weight resting on two beams is shared between them by the size of its two fixings', () => {
  const s: LabScene = { parts: [part('ipe200', [0, 1, 0]), part('ipe200', [0, 1, 0.3]), part('cube300', [0, 1.25, 0.15])],
    links: [link(0, -1, [-1.5, 0.9, 0]), link(0, -1, [1.5, 0.9, 0]), link(1, -1, [-1.5, 0.9, 0.3]), link(1, -1, [1.5, 0.9, 0.3]), link(2, 0, [0, 1.1, 0], [0, -1, 0], [1, 0, 0], 0.1, 0.1), link(2, 1, [0, 1.1, 0.3], [0, -1, 0], [1, 0, 0], 0.3, 0.1)] };
  const c = fromLab(s, LAB), k = weightCase(c), W = 2400 * 0.027 * g;
  close(loadOn(c, k, 0), W / 4, 1e-9, 'the smaller fixing'); close(loadOn(c, k, 1), 3 * W / 4, 1e-9, 'the larger fixing');
});
test('given the lab\'s own masses, those are what is carried', () => {
  const s = beamScene(); s.parts.push(part('cube300', [0, 1.25, 0])); s.links.push(link(1, 0, [0, 1.1, 0], [0, -1, 0], [0, 0, 1], 0.1, 0));
  const c = fromLab(s, LAB, { mass: [0, 100] });
  close(c.report.weight.onFrame, 100 * g, 1e-12, 'weight on the frame');
});
test('a part that heat has left half as stiff sags twice as far', () => {
  const c = fromLab(beamScene(I, 'ipe200', { k: { s: 1, e: 0.5 } }), LAB);
  close(along(c, weightCase(c), 0, L / 2).d[1], -2 * w * sag(IPE.Izz, IPE.Avy), 1e-9, 'sag');
});
test('a resized part has the section of its new size', () => {
  const c = fromLab(beamScene(I, 'ipe200', { scale: [1.5, 1.2] }), LAB), big = LAB.scaleSection(IPE, 1.5, 1.2);
  close(along(c, weightCase(c), 0, L / 2).d[1], -S355.density * big.A * g * sag(big.Izz, big.Avy), 1e-9, 'sag');
});

// ---- joints
/** Two posts 4 m apart with a beam sitting on their tops: its axis is 100 mm above them. */
const portal = (): LabScene => ({ parts: [part('shs', [0, 1.5, 0], UP), part('shs', [4, 1.5, 0], UP), part('ipe200', [2, 3.1, 0], I, { L: 4 })],
  links: [link(0, -1, [0, 0, 0]), link(1, -1, [4, 0, 0]), link(2, 0, [0, 3, 0]), link(2, 1, [4, 3, 0])] });
test('a beam sitting on two posts is joined to each by a stiff arm of half its depth: the same as that frame built by hand', () => {
  const c = fromLab(portal(), LAB), k = weightCase(c), some = c.model!.members[0];
  const col = c.model!.members.find((m) => m.id === c.parts[0].members[0].id)!, bm = c.model!.members.find((m) => m.id === c.parts[2].members[0].id)!;
  const hand = solve({ nodes: [{ id: 'A', at: [0, 0, 0] }, { id: 'B', at: [0, 3, 0] }, { id: 'C', at: [4, 3, 0] }, { id: 'D', at: [4, 0, 0] }],
    members: [{ id: 'AB', from: 'A', to: 'B', material: col.material, section: col.section, roll: col.roll }, { id: 'DC', from: 'D', to: 'C', material: col.material, section: col.section, roll: col.roll },
      { id: 'BC', from: 'B', to: 'C', material: bm.material, section: bm.section, roll: bm.roll, offset: { from: [0, 0.1, 0], to: [0, 0.1, 0] } }],
    supports: [{ node: 'A', fix: 'fixed' }, { node: 'D', fix: 'fixed' }], cases: [{ id: 'weight', gravity: [0, -g, 0] }] }).cases.weight;
  assert.ok(some);
  close(along(c, k, 2, 2).d[1], stationAt(hand, 'BC', 2).d[1], 1e-9, 'sag of the beam at its middle');
  close(along(c, k, 2, 0).Mz, stationAt(hand, 'BC', 0).Mz, 1e-9, 'moment at the end of the beam');
  close(along(c, k, 0, 0).Mz, stationAt(hand, 'AB', 0).Mz, 1e-9, 'moment at the foot of a post');
  close(up(k), up(hand), 1e-12, 'reactions');
  assert.equal(c.model!.members.length, 3); assert.equal(c.model!.nodes.length, 4);
});
test('two beams butted end to end act as one', () => {
  const s: LabScene = { parts: [part('ipe200', [-0.75, 1, 0], I, { L: 1.5 }), part('ipe200', [0.75, 1, 0], I, { L: 1.5 })], links: [link(0, -1, [-1.5, 0.9, 0]), link(1, -1, [1.5, 0.9, 0]), link(0, 1, [0, 1, 0], [1, 0, 0], [0, 1, 0], 0.2, 0.1)] };
  const c = fromLab(s, LAB);
  close(along(c, weightCase(c), 0, 1.5).d[1], -w * sag(IPE.Izz, IPE.Avy), 1e-9, 'sag at the joint');
});

test('fixings closer together than half the depth of a member are one joint, but never more than a tenth of its length apart', () => {
  // two short posts on the beam 40 mm apart: half the depth of the beam's section (its smaller side, 100 mm) is 50 mm, so they share a joint
  const two = (gap: number, length: number): LabScene => ({ parts: [part('ipe200', [0, 1, 0], I, { L: length }), part('shs', [-gap / 2, 1.3, 0], UP, { L: 0.4 }), part('shs', [gap / 2, 1.3, 0], UP, { L: 0.4 })],
    links: [link(0, -1, [-length / 2, 0.9, 0]), link(0, -1, [length / 2, 0.9, 0]), link(1, 0, [-gap / 2, 1.1, 0]), link(2, 0, [gap / 2, 1.1, 0])] });
  assert.equal(fromLab(two(0.04, 3), LAB).parts[0].members.length, 2, 'one joint: the beam is in two');
  assert.equal(fromLab(two(0.08, 3), LAB).parts[0].members.length, 3, 'two joints: the beam is in three');
  assert.equal(fromLab(two(0.04, 0.3), LAB).parts[0].members.length, 3, 'on a beam only 300 mm long, 40 mm is far enough apart to be two joints');
});

// ---- panels: not analysed yet. They weigh on what holds them up, and what stands on one is tied straight through it
const onPlank = (postZ: number): LabScene => { const s = portal();
  s.parts.push(part('hollowcore', [2, 3.3, 0], about([0, 1, 0], Math.PI / 2), { L: 2 }), part('post', [2.3, 3.9, postZ], UP, { L: 1 }));       // plank across the beam (its length along Z), post standing on the plank
  s.links.push(link(3, 2, [2, 3.2, 0], [0, -1, 0], [1, 0, 0], 1.2, 0.1), link(4, 3, [2.3, 3.4, postZ], [0, -1, 0], [1, 0, 0], 0.1, 0.1));
  return s; };
const plankW = LAB.MATERIALS.rc.density * SECTIONS.hollowcore.A * 2 * g, postW = LAB.MATERIALS.timber.density * SECTIONS.post.A * 1 * g;
test('a floor plank on the beam is weight spread along where it sits, and a post standing on the plank over the beam is tied to the beam', () => {
  const c = fromLab(onPlank(0), LAB), k = weightCase(c);
  assert.equal(c.report.frame, 4); assert.equal(c.report.panels, 1);
  close(c.report.weight.onFrame, plankW, 1e-12, 'the plank weighs on the frame');
  close(up(k), c.report.weight.frame + plankW, 1e-9, 'reactions');
  // the foot of the post goes down with the beam beneath it (stiff through the plank), plus the beam's slope there times nothing: it is straight above
  const foot = along(c, k, 4, 0), beam = along(c, k, 2, 2.3);
  close(foot.d[1], beam.d[1], 1e-9, 'the foot of the post moves with the beam');
  close(-along(c, k, 4, 0).N, postW, 1e-9, 'the post presses on its foot with its own weight');
  // between 1.4 m and 2.6 m along the beam, where the plank sits, the shear changes by what comes onto the beam there: its own weight, the plank, the post
  close(Math.abs(along(c, k, 2, 1.4).Vy - along(c, k, 2, 2.6).Vy), w * 1.2 + plankW + postW, 1e-9, 'shear across the plank');
  close(Math.abs(along(c, k, 2, 0.2).Vy - along(c, k, 2, 1.4).Vy), w * 1.2, 1e-9, 'and only its own weight where nothing sits');
});
test('a post standing on the plank away from any beam is not held by the frame: it becomes weight on the plank, and the report says so', () => {
  const c = fromLab(onPlank(0.8), LAB), k = weightCase(c);
  assert.equal(c.report.frame, 3); assert.equal(c.report.notHeld, 1);
  assert.equal(c.parts[4].role, 'not-held'); assert.equal(c.parts[4].members.length, 0);
  close(c.report.weight.onFrame, plankW + postW, 1e-12, 'plank and post weigh on the frame');
  close(up(k), c.report.weight.frame + plankW + postW, 1e-9, 'reactions');
  assert.ok(c.report.notes.some((n) => /not analysed|cannot analyse/i.test(n)), c.report.notes.join(' | '));
});
test('a slab on the ground is a foundation: a post standing on it is held there', () => {
  const c = fromLab({ parts: [part('floor_slab', [0, 0.1, 0]), part('shs', [0.5, 1.7, 0.3], UP)], links: [link(0, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 4, 2.7), link(1, 0, [0.5, 0.2, 0.3])] }, LAB), k = weightCase(c);
  assert.equal(c.report.foundations, 1); assert.equal(c.model!.supports.length, 1);
  close(up(k), S355.density * SHS.A * 3 * g, 1e-9, 'reaction');
  close(c.report.weight.toGround, 2400 * 4 * 0.2 * 2.7 * g, 1e-9, 'the slab weighs on the ground, not on the frame');
});

test('a plank across three beams shares its weight between them as a continuous beam does: 3/16, 10/16, 3/16', () => {
  const beamAt = (z: number) => part('ipe200', [0, 1, z]), ends = (i: number, z: number) => [link(i, -1, [-1.5, 0.9, z]), link(i, -1, [1.5, 0.9, z])];
  const s: LabScene = { parts: [beamAt(-2), beamAt(0), beamAt(2), part('hollowcore', [0, 1.2, 0], about([0, 1, 0], -Math.PI / 2), { L: 4 })],
    links: [...ends(0, -2), ...ends(1, 0), ...ends(2, 2), ...[-2, 0, 2].map((z, i) => link(3, i, [0, 1.1, z], [0, -1, 0], [1, 0, 0], 1.2, 0))] };       // bearings of no width, so the supports are exactly at the ends and the middle
  const c = fromLab(s, LAB), k = weightCase(c), W = LAB.MATERIALS.rc.density * SECTIONS.hollowcore.A * 4 * g;
  const on = (i: number) => Math.abs(along(c, k, i, 0).Vy - along(c, k, i, L).Vy) - w * L;
  close(on(0), 3 / 16 * W, 1e-9, 'first beam'); close(on(1), 10 / 16 * W, 1e-9, 'middle beam'); close(on(2), 3 / 16 * W, 1e-9, 'last beam');
  close(c.report.weight.onFrame, W, 1e-12, 'all of it');
});
test('a wall standing on a floor right above another wall passes its weight down to that wall, not to the beams either side', () => {
  const beamAt = (z: number) => part('ipe200', [0, 3.3, z]), ends = (i: number, z: number) => [link(i, -1, [-1.5, 3.2, z]), link(i, -1, [1.5, 3.2, z])];
  const s: LabScene = { parts: [beamAt(-2), beamAt(2), part('hollowcore', [0, 3.5, 0], about([0, 1, 0], -Math.PI / 2), { L: 4 }),
      part('floor_slab', [0, 0.1, 0]), part('core_wall', [0, 1.8, 0], UP, { L: 3.2 }), part('core_wall', [0, 5.1, 0], UP, { L: 3 })],
    links: [...ends(0, -2), ...ends(1, 2), link(2, 0, [0, 3.4, -2], [0, -1, 0], [1, 0, 0], 1.2, 0), link(2, 1, [0, 3.4, 2], [0, -1, 0], [1, 0, 0], 1.2, 0),
      link(3, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 4, 2.7), link(4, 3, [0, 0.2, 0], [0, -1, 0], [1, 0, 0], 1.2, 0.2), link(2, 4, [0, 3.4, 0], [0, -1, 0], [1, 0, 0], 1.2, 0), link(5, 2, [0, 3.6, 0], [0, -1, 0], [1, 0, 0], 1.2, 0)] };
  const c = fromLab(s, LAB), rc = LAB.MATERIALS.rc.density * g, plank = rc * SECTIONS.hollowcore.A * 4, wallA = rc * SECTIONS.core_wall.A;
  close(c.report.weight.onFrame, 6 / 16 * plank, 1e-9, 'the beams take their share of the plank and none of the wall above');
  close(c.report.weight.toGround, 2400 * 4 * 0.2 * 2.7 * g + wallA * 3.2 + wallA * 3 + 10 / 16 * plank, 1e-9, 'the rest goes down the walls');
});

test('a post on a packer on a plank over a beam is tied down through both', () => {
  const s = portal();
  s.parts.push(part('hollowcore', [2, 3.3, 0], about([0, 1, 0], Math.PI / 2), { L: 2 }), part('cube300', [2.3, 3.55, 0]), part('post', [2.3, 4.2, 0], UP, { L: 1 }));
  s.links.push(link(3, 2, [2, 3.2, 0], [0, -1, 0], [1, 0, 0], 1.2, 0.1), link(4, 3, [2.3, 3.4, 0], [0, -1, 0], [1, 0, 0], 0.3, 0.3), link(5, 4, [2.3, 3.7, 0], [0, -1, 0], [1, 0, 0], 0.1, 0.1));
  const c = fromLab(s, LAB), k = weightCase(c);
  assert.equal(c.report.frame, 4); assert.equal(c.report.notHeld, 0);
  close(along(c, k, 5, 0).d[1], along(c, k, 2, 2.3).d[1], 1e-9, 'the foot of the post moves with the beam');
});
test('a floor does not rest on the fittings under it: they cannot hold it up', () => {
  const beamAt = (z: number) => part('ipe200', [0, 3.3, z]), ends = (i: number, z: number) => [link(i, -1, [-1.5, 3.2, z]), link(i, -1, [1.5, 3.2, z])];
  const s: LabScene = { parts: [beamAt(-2), beamAt(2), part('hollowcore', [0, 3.5, 0], about([0, 1, 0], -Math.PI / 2), { L: 4 }), part('floor_slab', [0, 0.1, 0]), part('cube300', [0, 1.8, 0], I, { scale: [1, 10.67, 1] })],
    links: [...ends(0, -2), ...ends(1, 2), link(2, 0, [0, 3.4, -2], [0, -1, 0], [1, 0, 0], 1.2, 0), link(2, 1, [0, 3.4, 2], [0, -1, 0], [1, 0, 0], 1.2, 0),
      link(3, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 4, 2.7), link(4, 3, [0, 0.2, 0], [0, -1, 0], [1, 0, 0], 0.3, 0.3), link(2, 4, [0, 3.4, 0], [0, -1, 0], [1, 0, 0], 0.3, 0.3)] };
  const c = fromLab(s, LAB);
  close(c.report.weight.onFrame, LAB.MATERIALS.rc.density * SECTIONS.hollowcore.A * 4 * g, 1e-12, 'the beams carry the whole plank');
});
test('a wall resting at its foot and on a ledge half way up shares its weight by the size of the two bearings, not as a beam would', () => {
  const s: LabScene = { parts: [part('floor_slab', [0, 0.1, 0]), part('core_wall', [0, 1.7, 0], UP), part('ipe200', [0, 1.6, 0.2])],
    links: [link(0, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 4, 2.7), link(1, 0, [0, 0.2, 0], [0, -1, 0], [1, 0, 0], 1.2, 0.2), link(1, 2, [0, 1.7, 0.15], [0, -1, 0], [1, 0, 0], 1.2, 0.2), link(2, -1, [-1.5, 1.5, 0.2]), link(2, -1, [1.5, 1.5, 0.2])] };
  close(fromLab(s, LAB).report.weight.onFrame, LAB.MATERIALS.rc.density * SECTIONS.core_wall.A * 3 * g / 2, 1e-12, 'half on the ledge');
});
test('a plank lying along a wall is held at both ends of that bearing: ends 7/128 each, the wall 57/64', () => {
  const beamAt = (z: number) => part('ipe200', [0, 3.3, z]), ends = (i: number, z: number) => [link(i, -1, [-1.5, 3.2, z]), link(i, -1, [1.5, 3.2, z])];
  const s: LabScene = { parts: [beamAt(-2), beamAt(2), part('hollowcore', [0, 3.5, 0], about([0, 1, 0], -Math.PI / 2), { L: 4 }), part('floor_slab', [0, 0.1, 0]), part('core_wall', [0, 1.8, 0], UP, { L: 3.2 })],
    links: [...ends(0, -2), ...ends(1, 2), link(2, 0, [0, 3.4, -2], [0, -1, 0], [1, 0, 0], 1.2, 0), link(2, 1, [0, 3.4, 2], [0, -1, 0], [1, 0, 0], 1.2, 0),
      link(3, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 4, 2.7), link(4, 3, [0, 0.2, 0], [0, -1, 0], [0, 0, 1], 2, 0.2), link(2, 4, [0, 3.4, 0], [0, -1, 0], [0, 0, 1], 2, 0.2)] };       // the wall runs under the plank from 1 m to 3 m along it
  const c = fromLab(s, LAB), k = weightCase(c), W = LAB.MATERIALS.rc.density * SECTIONS.hollowcore.A * 4 * g;
  close(loadOn(c, k, 0), 7 / 128 * W, 1e-9, 'one end'); close(loadOn(c, k, 1), 7 / 128 * W, 1e-9, 'the other end');
  close(c.report.weight.toGround, 2400 * 4 * 0.2 * 2.7 * g + LAB.MATERIALS.rc.density * SECTIONS.core_wall.A * 3.2 * g + 57 / 64 * W, 1e-9, 'the wall');
});
/** Three beams under a plank 4 m long, at the given distances along it. */
const plankOn = (at: number[]): LabScene => ({ parts: [...at.map((v) => part('ipe200', [0, 1, v - 2])), part('hollowcore', [0, 1.2, 0], about([0, 1, 0], -Math.PI / 2), { L: 4 })],
  links: [...at.flatMap((v, i) => [link(i, -1, [-1.5, 0.9, v - 2]), link(i, -1, [1.5, 0.9, v - 2]), link(at.length, i, [0, 1.1, v - 2], [0, -1, 0], [1, 0, 0], 1.2, 0)])] });
test('a plank is not held down by a support it would lift off: that one carries nothing and the others share', () => {
  const c = fromLab(plankOn([0, 2, 2.3]), LAB), k = weightCase(c), W = LAB.MATERIALS.rc.density * SECTIONS.hollowcore.A * 4 * g;
  close(loadOn(c, k, 0), 0.3 / 2.3 * W, 1e-9, 'far support'); close(loadOn(c, k, 2), 2 / 2.3 * W, 1e-9, 'the support it leans on');
  assert.ok(Math.abs(loadOn(c, k, 1)) < 1e-9 * W, 'the one it lifts off');
});
test('a plank on two supports only, overhanging one of them, is held down at the other', () => {
  const c = fromLab(plankOn([3, 4]), LAB), k = weightCase(c), W = LAB.MATERIALS.rc.density * SECTIONS.hollowcore.A * 4 * g;
  close(loadOn(c, k, 0), 2 * W, 1e-9, 'the support it balances on'); close(loadOn(c, k, 1), -W, 1e-9, 'the one that holds it down');
});
test('weight inside a stiff joint acts where it is, not at the joint\'s node', () => {
  // a short post stands a little off the middle of the beam, fixed to it at two places 120 mm apart: the beam between them is inside the joint
  const s = beamScene(); s.parts.push(part('shs', [-0.03, 1.3, 0], UP, { L: 0.4 })); s.links.push(link(1, 0, [-0.06, 1.1, 0]), link(1, 0, [0.06, 1.1, 0]));
  const c = fromLab(s, LAB), k = weightCase(c), at = new Map(c.model!.nodes.map((n) => [n.id, n.at]));
  assert.ok(c.model!.cases[0].nodeLoads?.length, 'a stretch of the beam is inside the joint');
  const turning = Object.entries(k.reactions).reduce((t, [id, r]) => t + r[5] + at.get(id)![0] * r[1] - at.get(id)![1] * r[0], 0);
  close(turning, -0.03 * S355.density * SHS.A * 0.4 * g, 1e-9, 'the reactions balance the post where it stands and the beam about its own middle');
});

// ---- what is left out is said
test('parts fixed only to each other, with nothing under them, are left out and counted', () => {
  const s = beamScene(); s.parts.push(part('cube300', [5, 3, 0]), part('cube300', [5, 3.3, 0])); s.links.push(link(2, 1, [5, 3.15, 0]));
  const c = fromLab(s, LAB);
  close(c.report.weight.leftOut, 2 * 2400 * 0.027 * g, 1e-12, 'both'); assert.equal(c.report.loose, 2); assert.equal(c.parts[1].role, 'loose');
  assert.ok(c.report.notes.some((n) => /nothing holds/.test(n)));
});
test('something standing loose is left out, and counted', () => {
  const s = beamScene(); s.parts.push(part('cube300', [5, 0.15, 0]));
  const c = fromLab(s, LAB);
  assert.equal(c.report.loose, 1); assert.equal(c.parts[1].role, 'loose');
  assert.ok(c.report.notes.some((n) => /loose, fixed to nothing/.test(n)) && !c.report.notes.some((n) => /nothing holds up/.test(n)), c.report.notes.join(' | '));
  close(c.report.weight.leftOut, 2400 * 0.027 * g, 1e-12, 'its weight');
});
test('weight hung from above, and weight fixed to the side, still reaches the frame', () => {
  const s = beamScene();
  s.parts.push(part('cube300', [0, 0.75, 0]), part('cube300', [0.5, 1, 0.2]));
  s.links.push(link(1, 0, [0, 0.9, 0], [0, 1, 0]), link(2, 0, [0.5, 1, 0.05], [0, 0, -1], [1, 0, 0]));
  const c = fromLab(s, LAB);
  close(c.report.weight.onFrame, 2 * 2400 * 0.027 * g, 1e-12, 'both weights');
  close(up(weightCase(c)), w * L + 2 * 2400 * 0.027 * g, 1e-9, 'reactions');
});
test('a stack of weights passes down through itself', () => {
  const s = beamScene();
  s.parts.push(part('cube300', [0, 1.25, 0]), part('cube300', [0, 1.55, 0]));
  s.links.push(link(1, 0, [0, 1.1, 0]), link(2, 1, [0, 1.4, 0]));
  close(fromLab(s, LAB).report.weight.onFrame, 2 * 2400 * 0.027 * g, 1e-12, 'both');
});
test('a building with nothing to analyse gives no model and says why', () => {
  const c = fromLab({ parts: [part('floor_slab', [0, 0.1, 0]), part('wall_render', [0, 1.4, 0], UP)], links: [link(0, -1, [0, 0, 0]), link(1, 0, [0, 0.2, 0])] }, LAB);
  assert.equal(c.model, null); assert.equal(c.report.frame, 0); assert.equal(c.report.panels, 1);
  assert.ok(c.report.notes.some((n) => /wall|panel|floor/i.test(n)));
});
test('a broken part is not part of the frame', () => {
  const s = portal(); (s.parts[2] as { broken?: boolean }).broken = true;
  const c = fromLab(s, LAB);
  assert.equal(c.report.frame, 2); assert.ok(c.report.notes.some((n) => /broken/i.test(n)));
});
test('a scene whose parts are not in the catalogue is refused in plain words', () => {
  assert.throws(() => fromLab({ parts: [part('no_such_part', [0, 0, 0])], links: [] }, LAB), /no_such_part/);
});

// ---- the catalogue
test('every bar-shaped part in the lab\'s catalogue has a role that was decided, not defaulted', () => {
  for (const kind of Object.keys(LAB.MEMBERS)) { const r = roleOf(kind, LAB); assert.ok(r.decided, `${kind} (${r.group ?? 'in no group'}) has no rule`); }
  assert.equal(roleOf('ipe200', LAB).role, 'frame'); assert.equal(roleOf('heb200', LAB).role, 'frame'); assert.equal(roleOf('joist', LAB).role, 'frame');
  assert.equal(roleOf('hollowcore', LAB).role, 'panel'); assert.equal(roleOf('wall_render', LAB).role, 'panel'); assert.equal(roleOf('core_wall', LAB).role, 'panel'); assert.equal(roleOf('roof_panel', LAB).role, 'panel');
  assert.equal(roleOf('pantiles', LAB).role, 'carried'); assert.equal(roleOf('gutter', LAB).role, 'carried');
});
test('every material in the lab has a shear modulus that was decided, in the range such materials have', () => {
  for (const [key, m] of Object.entries(LAB.MATERIALS)) { const G = shearModulus(key, m.E); assert.ok(G.decided, `${key} has no rule`); assert.ok(G.G > m.E / 30 && G.G < m.E / 2, `${key}: G = ${G.G}`); }
  close(shearModulus('s355', 210e9).G, 210e9 / 2.6, 1e-12, 'steel: ν = 0.3');
  close(shearModulus('timber', 11e9).G, 11e9 / 16, 1e-12, 'softwood: E/16');
});

// ---- the lab's ready-made buildings
test('the glass tower: its steel frame converts, stands, and carries what the report says it carries', async () => {
  const { scene, mass } = await labScene('tower'), c = fromLab(scene, LAB, { mass }), r = c.report;
  assert.ok(c.model, r.notes.join(' | '));
  const kinds = (role: string) => { const n: Record<string, number> = {}; c.parts.forEach((p, i) => { if (p.role === role) n[scene.parts[i].kind] = (n[scene.parts[i].kind] ?? 0) + 1; }); return n; };
  assert.deepEqual(kinds('frame'), { heb200: 108, ipe200: 80, shs: 37 });          // every column and beam, and the corner posts that are fixed to a floor edge over a beam
  assert.deepEqual(kinds('not-held'), { shs: 3 });
  assert.deepEqual(kinds('panel'), { hollowcore: 48, core_wall: 41 });
  assert.deepEqual(kinds('foundation'), { floor_slab: 6 });
  assert.equal(r.loose, 26);
  const total = mass.reduce((s, m) => s + m, 0) * g;
  close(r.weight.frame + r.weight.onFrame + r.weight.toGround + r.weight.leftOut, total, 1e-9, 'every kilogram in the building is accounted for');
  const s = solve(c.model), k = s.cases.weight;
  assert.ok(k.balance.relative < 1e-9 && k.residual < 1e-9, `balance ${k.balance.relative}, residual ${k.residual}`);
  close(up(k), r.weight.frame + r.weight.onFrame, 1e-9, 'the supports carry the frame and what is on it');
  // the concrete core stands on its own: its weight goes down wall on wall to the ground, none of it onto the steel; the floors are shared between the two
  const of = (kind: string) => scene.parts.reduce((t, p, i) => t + (p.kind === kind ? mass[i] * g : 0), 0);
  assert.ok(r.weight.toGround > of('core_wall') + of('floor_slab') && r.weight.toGround < of('core_wall') + of('floor_slab') + 0.4 * of('hollowcore'), `${r.weight.toGround}`);
  assert.ok(r.weight.onFrame > 0.6 * of('hollowcore') && r.weight.onFrame < of('hollowcore') + of('curtain_bay'), `${r.weight.onFrame}`);
  assert.ok(c.model.cases[0].lineLoads!.every((l) => l.w1[1] < 0), 'nothing is held down: every carried load pushes downwards');
  // nothing absurd: the most any point moves under its own weight is millimetres, not metres
  const most = Math.max(...Object.values(k.u).map((u) => Math.hypot(u[0], u[1], u[2])));
  assert.ok(most > 1e-4 && most < 0.05, `largest movement ${most} m`);
  assert.ok(r.notes.some((n) => /floor|wall|panel/i.test(n)));
});
test('the modern house is all panels: nothing for a frame analysis yet, and the report says so', async () => {
  const { scene, mass } = await labScene('house'), c = fromLab(scene, LAB, { mass });
  assert.equal(c.model, null); assert.equal(c.report.frame, 0);
  assert.ok(c.report.panels >= 30, `${c.report.panels} panels`);
  const total = mass.reduce((s, m) => s + m, 0) * g;
  close(c.report.weight.toGround + c.report.weight.leftOut, total, 1e-9, 'every kilogram is accounted for');
});
