// The converter from a lab scene to an engineering model (lab/fromLab.ts): small hand-made scenes whose answers are known in
// closed form, then the lab's two ready-made buildings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromLab, type Converted, type LabScene } from '../lab/fromLab.ts';
import { roleOf } from '../lab/roles.ts';
import { poisson, shearModulus } from '../lab/materials.ts';
import { solve } from '../solve.ts';
import { stationAt } from '../results.ts';
import type { CaseResult, Material, MemberDef, Model, NodeDef, PlateDef, SupportDef, Vec3 } from '../model.ts';
import type { Layer } from '../laminate.ts';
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
  close(c.report.weight.structure, w * L, 1e-12, 'weight reported');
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
  close(c.report.weight.carried, W, 1e-12, 'weight put on the frame');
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
  close(fromLab(s, LAB).report.weight.carried, K.density * Math.PI / 4 * K.dims[0] * K.dims[1] * K.dims[2] * g, 1e-12, 'weight');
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
  close(c.report.weight.carried, 100 * g, 1e-12, 'weight on the frame');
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

// ---- panels that are not analysed (folded sheets: steel decking for a floor, sheet piling for a wall). They weigh on what holds them
// up, and what stands on one is tied straight through it
const KINDS = LAB.MEMBERS as Record<string, { material: string; L: number; section: { A: number; Izz: number; box: number[] } }>, STUFF = LAB.MATERIALS as Record<string, { name: string; E: number; density: number }>;
const weigh = (kind: string, length: number) => STUFF[KINDS[kind].material].density * KINDS[kind].section.A * length * g;
const DECK = 2 * SECTIONS.roof_deck.box[2];          // how deep the decking is
const onPlank = (postZ: number): LabScene => { const s = portal();
  s.parts.push(part('roof_deck', [2, 3.2 + DECK / 2, 0], about([0, 1, 0], Math.PI / 2), { L: 2 }), part('post', [2.3, 3.7 + DECK, postZ], UP, { L: 1 }));       // decking across the beam (its length along Z), post standing on the decking
  s.links.push(link(3, 2, [2, 3.2, 0], [0, -1, 0], [1, 0, 0], 1.2, 0.1), link(4, 3, [2.3, 3.2 + DECK, postZ], [0, -1, 0], [1, 0, 0], 0.1, 0.1));
  return s; };
const plankW = weigh('roof_deck', 2), postW = weigh('post', 1);
test('steel decking on the beam is weight spread along where it sits, and a post standing on the decking over the beam is tied to the beam', () => {
  const c = fromLab(onPlank(0), LAB), k = weightCase(c);
  assert.equal(c.report.frame, 4); assert.equal(c.report.panels, 1);
  close(c.report.weight.carried, plankW, 1e-12, 'the plank weighs on the frame');
  close(up(k), c.report.weight.structure + plankW, 1e-9, 'reactions');
  // the foot of the post goes down with the beam beneath it (stiff through the plank), plus the beam's slope there times nothing: it is straight above
  const foot = along(c, k, 4, 0), beam = along(c, k, 2, 2.3);
  close(foot.d[1], beam.d[1], 1e-9, 'the foot of the post moves with the beam');
  close(-along(c, k, 4, 0).N, postW, 1e-9, 'the post presses on its foot with its own weight');
  // between 1.4 m and 2.6 m along the beam, where the plank sits, the shear changes by what comes onto the beam there: its own weight, the plank, the post
  close(Math.abs(along(c, k, 2, 1.4).Vy - along(c, k, 2, 2.6).Vy), w * 1.2 + plankW + postW, 1e-9, 'shear across the plank');
  close(Math.abs(along(c, k, 2, 0.2).Vy - along(c, k, 2, 1.4).Vy), w * 1.2, 1e-9, 'and only its own weight where nothing sits');
});
test('a post standing on the decking away from any beam is not held by the frame: it becomes weight on the decking, and the report says so', () => {
  const c = fromLab(onPlank(0.8), LAB), k = weightCase(c);
  assert.equal(c.report.frame, 3); assert.equal(c.report.notHeld, 1);
  assert.equal(c.parts[4].role, 'not-held'); assert.equal(c.parts[4].members.length, 0);
  close(c.report.weight.carried, plankW + postW, 1e-12, 'plank and post weigh on the frame');
  close(up(k), c.report.weight.structure + plankW + postW, 1e-9, 'reactions');
  assert.ok(c.report.notes.some((n) => /held up only by parts that are not analysed/.test(n)) && c.report.notes.some((n) => /folded sheet/.test(n)), c.report.notes.join(' | '));
});
test('a slab on the ground is a foundation: a post standing on it is held there', () => {
  const c = fromLab({ parts: [part('floor_slab', [0, 0.1, 0]), part('shs', [0.5, 1.7, 0.3], UP)], links: [link(0, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 4, 2.7), link(1, 0, [0.5, 0.2, 0.3])] }, LAB), k = weightCase(c);
  assert.equal(c.report.foundations, 1); assert.equal(c.model!.supports.length, 1);
  close(up(k), S355.density * SHS.A * 3 * g, 1e-9, 'reaction');
  close(c.report.weight.toGround, 2400 * 4 * 0.2 * 2.7 * g, 1e-9, 'the slab weighs on the ground, not on the frame');
});

test('a plank across three beams shares its weight between them as a continuous beam does: 3/16, 10/16, 3/16', () => {
  const beamAt = (z: number) => part('ipe200', [0, 1, z]), ends = (i: number, z: number) => [link(i, -1, [-1.5, 0.9, z]), link(i, -1, [1.5, 0.9, z])];
  const s: LabScene = { parts: [beamAt(-2), beamAt(0), beamAt(2), part('roof_deck', [0, 1.2, 0], about([0, 1, 0], -Math.PI / 2), { L: 4 })],
    links: [...ends(0, -2), ...ends(1, 0), ...ends(2, 2), ...[-2, 0, 2].map((z, i) => link(3, i, [0, 1.1, z], [0, -1, 0], [1, 0, 0], 1.2, 0))] };       // bearings of no width, so the supports are exactly at the ends and the middle
  const c = fromLab(s, LAB), k = weightCase(c), W = weigh('roof_deck', 4);
  const on = (i: number) => Math.abs(along(c, k, i, 0).Vy - along(c, k, i, L).Vy) - w * L;
  close(on(0), 3 / 16 * W, 1e-9, 'first beam'); close(on(1), 10 / 16 * W, 1e-9, 'middle beam'); close(on(2), 3 / 16 * W, 1e-9, 'last beam');
  close(c.report.weight.carried, W, 1e-12, 'all of it');
});
test('a wall standing on a floor right above another wall passes its weight down to that wall, not to the beams either side', () => {
  const beamAt = (z: number) => part('ipe200', [0, 3.3, z]), ends = (i: number, z: number) => [link(i, -1, [-1.5, 3.2, z]), link(i, -1, [1.5, 3.2, z])];
  const s: LabScene = { parts: [beamAt(-2), beamAt(2), part('roof_deck', [0, 3.5, 0], about([0, 1, 0], -Math.PI / 2), { L: 4 }),
      part('floor_slab', [0, 0.1, 0]), part('sheet_pile', [0, 1.8, 0], UP, { L: 3.2 }), part('sheet_pile', [0, 5.1, 0], UP, { L: 3 })],
    links: [...ends(0, -2), ...ends(1, 2), link(2, 0, [0, 3.4, -2], [0, -1, 0], [1, 0, 0], 1.2, 0), link(2, 1, [0, 3.4, 2], [0, -1, 0], [1, 0, 0], 1.2, 0),
      link(3, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 4, 2.7), link(4, 3, [0, 0.2, 0], [0, -1, 0], [1, 0, 0], 1.2, 0.2), link(2, 4, [0, 3.4, 0], [0, -1, 0], [1, 0, 0], 1.2, 0), link(5, 2, [0, 3.6, 0], [0, -1, 0], [1, 0, 0], 1.2, 0)] };
  const c = fromLab(s, LAB), plank = weigh('roof_deck', 4), wallA = weigh('sheet_pile', 1);
  close(c.report.weight.carried, 6 / 16 * plank, 1e-9, 'the beams take their share of the plank and none of the wall above');
  close(c.report.weight.toGround, 2400 * 4 * 0.2 * 2.7 * g + wallA * 3.2 + wallA * 3 + 10 / 16 * plank, 1e-9, 'the rest goes down the walls');
});

/** The two posts and the beam, decking across the beam, a block on the decking over the beam, and a post standing on the block. */
const onPacker = (): LabScene => { const s = portal();
  s.parts.push(part('roof_deck', [2, 3.2 + DECK / 2, 0], about([0, 1, 0], Math.PI / 2), { L: 2 }), part('cube300', [2.3, 3.35 + DECK, 0]), part('post', [2.3, 4 + DECK, 0], UP, { L: 1 }));
  s.links.push(link(3, 2, [2, 3.2, 0], [0, -1, 0], [1, 0, 0], 1.2, 0.1), link(4, 3, [2.3, 3.2 + DECK, 0], [0, -1, 0], [1, 0, 0], 0.3, 0.3), link(5, 4, [2.3, 3.5 + DECK, 0], [0, -1, 0], [1, 0, 0], 0.1, 0.1));
  return s; };
test('a post on a packer on decking over a beam is tied down through both', () => {
  const c = fromLab(onPacker(), LAB), k = weightCase(c);
  assert.equal(c.report.frame, 4); assert.equal(c.report.notHeld, 0);
  close(along(c, k, 5, 0).d[1], along(c, k, 2, 2.3).d[1], 1e-9, 'the foot of the post moves with the beam');
});
test('a floor does not rest on the fittings under it: they cannot hold it up', () => {
  const beamAt = (z: number) => part('ipe200', [0, 3.3, z]), ends = (i: number, z: number) => [link(i, -1, [-1.5, 3.2, z]), link(i, -1, [1.5, 3.2, z])];
  const s: LabScene = { parts: [beamAt(-2), beamAt(2), part('roof_deck', [0, 3.5, 0], about([0, 1, 0], -Math.PI / 2), { L: 4 }), part('floor_slab', [0, 0.1, 0]), part('cube300', [0, 1.8, 0], I, { scale: [1, 10.67, 1] })],
    links: [...ends(0, -2), ...ends(1, 2), link(2, 0, [0, 3.4, -2], [0, -1, 0], [1, 0, 0], 1.2, 0), link(2, 1, [0, 3.4, 2], [0, -1, 0], [1, 0, 0], 1.2, 0),
      link(3, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 4, 2.7), link(4, 3, [0, 0.2, 0], [0, -1, 0], [1, 0, 0], 0.3, 0.3), link(2, 4, [0, 3.4, 0], [0, -1, 0], [1, 0, 0], 0.3, 0.3)] };
  const c = fromLab(s, LAB);
  close(c.report.weight.carried, weigh('roof_deck', 4), 1e-12, 'the beams carry the whole plank');
});
test('a wall resting at its foot and on a ledge half way up shares its weight by the size of the two bearings, not as a beam would', () => {
  const s: LabScene = { parts: [part('floor_slab', [0, 0.1, 0]), part('sheet_pile', [0, 1.7, 0], UP), part('ipe200', [0, 1.6, 0.2])],
    links: [link(0, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 4, 2.7), link(1, 0, [0, 0.2, 0], [0, -1, 0], [1, 0, 0], 1.2, 0.2), link(1, 2, [0, 1.7, 0.15], [0, -1, 0], [1, 0, 0], 1.2, 0.2), link(2, -1, [-1.5, 1.5, 0.2]), link(2, -1, [1.5, 1.5, 0.2])] };
  close(fromLab(s, LAB).report.weight.carried, weigh('sheet_pile', 3) / 2, 1e-12, 'half on the ledge');
});
test('a plank lying along a wall is held at both ends of that bearing: ends 7/128 each, the wall 57/64', () => {
  const beamAt = (z: number) => part('ipe200', [0, 3.3, z]), ends = (i: number, z: number) => [link(i, -1, [-1.5, 3.2, z]), link(i, -1, [1.5, 3.2, z])];
  const s: LabScene = { parts: [beamAt(-2), beamAt(2), part('roof_deck', [0, 3.5, 0], about([0, 1, 0], -Math.PI / 2), { L: 4 }), part('floor_slab', [0, 0.1, 0]), part('sheet_pile', [0, 1.8, 0], UP, { L: 3.2 })],
    links: [...ends(0, -2), ...ends(1, 2), link(2, 0, [0, 3.4, -2], [0, -1, 0], [1, 0, 0], 1.2, 0), link(2, 1, [0, 3.4, 2], [0, -1, 0], [1, 0, 0], 1.2, 0),
      link(3, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 4, 2.7), link(4, 3, [0, 0.2, 0], [0, -1, 0], [0, 0, 1], 2, 0.2), link(2, 4, [0, 3.4, 0], [0, -1, 0], [0, 0, 1], 2, 0.2)] };       // the wall runs under the plank from 1 m to 3 m along it
  const c = fromLab(s, LAB), k = weightCase(c), W = weigh('roof_deck', 4);
  close(loadOn(c, k, 0), 7 / 128 * W, 1e-9, 'one end'); close(loadOn(c, k, 1), 7 / 128 * W, 1e-9, 'the other end');
  close(c.report.weight.toGround, 2400 * 4 * 0.2 * 2.7 * g + weigh('sheet_pile', 3.2) + 57 / 64 * W, 1e-9, 'the wall');
});
/** Three beams under a plank 4 m long, at the given distances along it. */
const plankOn = (at: number[]): LabScene => ({ parts: [...at.map((v) => part('ipe200', [0, 1, v - 2])), part('roof_deck', [0, 1.2, 0], about([0, 1, 0], -Math.PI / 2), { L: 4 })],
  links: [...at.flatMap((v, i) => [link(i, -1, [-1.5, 0.9, v - 2]), link(i, -1, [1.5, 0.9, v - 2]), link(at.length, i, [0, 1.1, v - 2], [0, -1, 0], [1, 0, 0], 1.2, 0)])] });
test('a plank is not held down by a support it would lift off: that one carries nothing and the others share', () => {
  const c = fromLab(plankOn([0, 2, 2.3]), LAB), k = weightCase(c), W = weigh('roof_deck', 4);
  close(loadOn(c, k, 0), 0.3 / 2.3 * W, 1e-9, 'far support'); close(loadOn(c, k, 2), 2 / 2.3 * W, 1e-9, 'the support it leans on');
  assert.ok(Math.abs(loadOn(c, k, 1)) < 1e-9 * W, 'the one it lifts off');
});
test('a plank on two supports only, overhanging one of them, is held down at the other', () => {
  const c = fromLab(plankOn([3, 4]), LAB), k = weightCase(c), W = weigh('roof_deck', 4);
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

// ---- panels as plates
const times = (a: Quat, b: Quat): Quat => ({ w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z, x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x, z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w });      // turn by b, then by a
const dist = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const r9 = (v: number) => +v.toFixed(9) || 0;                  // rounded to the nanometre, and never minus nought
/** What a flat panel of this kind should be as plates: as thick as its material spread over its width, bending as its section does, and of a density that gives `area` of it the weight of the whole panel. */
// The lab's cross-laminated panels, as their makers lay them up (mm, from one face to the other: along, across, along ...), written
// out here by hand. Boards of 11 GPa along the grain: nothing across it, G = E/16, 0.7 of that in the plane of the panel (the
// boards are not glued edge to edge), and rolling shear of 50 MPa.
const LAID_UP: Record<string, number[]> = { clt: [30, 40, 30], wall_render: [40, 20, 20, 20, 40], wall_clad: [40, 20, 20, 20, 40], wall_brick: [40, 20, 20, 20, 40], roof_panel: [40, 20, 40, 20, 40] };
const boards = (mm: number[], E = 11e9, scale = 1): Layer[] => mm.map((h, k) => ({ thickness: h * scale / 1000, E1: E, E2: 0, nu12: 0, G12: 0.7 * E / 16, G13: E / 16, G23: E / 220, across: k % 2 === 1 }));
function asPlate(kind: string, length: number, area: number): { material: Material; t: number; tb: number | undefined; layers?: Layer[] } {
  const M = KINDS[kind], m = STUFF[M.material], sec = M.section, wide = 2 * sec.box[3], t = sec.A / wide, tb = Math.cbrt(12 * sec.Izz / wide);
  return { material: { name: m.name, E: m.E, G: shearModulus(M.material, m.E).G, nu: poisson(M.material), density: m.density * sec.A * length / (t * area) }, t, tb: Math.abs(tb - t) > 1e-9 * t ? tb : undefined,
    ...(LAID_UP[kind] ? { layers: boards(LAID_UP[kind]) } : {}) };
}
/** A model put together by hand, to hold the converter's against. Panels are cut along the lines given, and share a node only at the places named with joinAt. */
function byHand() {
  const nodes: NodeDef[] = [], plates: PlateDef[] = [], members: MemberDef[] = [], supports: SupportDef[] = [], known = new Map<string, string>(), joined = new Set<string>();
  const key = (p: Vec3) => p.map((v) => v.toFixed(6)).join(',');
  const node = (p: Vec3, owner: string): string => { const k = (joined.has(key(p)) ? '' : owner + ':') + key(p); if (!known.has(k)) { known.set(k, `n${nodes.length}`); nodes.push({ id: `n${nodes.length}`, at: p }); } return known.get(k)!; };
  const model = (): Model => ({ nodes, plates, members, supports, cases: [{ id: 'weight', gravity: [0, -g, 0] }] });
  return { node, members, model,
    joinAt: (...places: Vec3[]) => places.forEach((p) => joined.add(key(p))),
    hold: (p: Vec3, owner: string) => { supports.push({ node: node(p, owner), fix: 'fixed' }); },
    panel: (name: string, o: Vec3, eu: Vec3, ev: Vec3, U: number[], V: number[], as: ReturnType<typeof asPlate>) => {
      const P = (a: number, b: number): Vec3 => [o[0] + eu[0] * U[a] + ev[0] * V[b], o[1] + eu[1] * U[a] + ev[1] * V[b], o[2] + eu[2] * U[a] + ev[2] * V[b]];
      for (let a = 0; a + 1 < U.length; a++) for (let b = 0; b + 1 < V.length; b++) plates.push({ id: `${name}.${a}.${b}`, nodes: [node(P(a, b), name), node(P(a + 1, b), name), node(P(a + 1, b + 1), name), node(P(a, b + 1), name)], material: as.material, thickness: as.t, ...(as.tb ? { bendingThickness: as.tb } : {}),
        ...(as.layers ? { layers: as.layers, along: eu } : {}) });       // a timber panel's outer boards run along its length
    } };
}
/** How the one node at `p` moves and turns. */
const moved = (model: Model, k: CaseResult, p: Vec3) => { const here = model.nodes.filter((n) => dist(n.at, p) < 1e-6); assert.equal(here.length, 1, `${here.length} nodes at ${p}`); return k.u[here[0].id]; };
/** The converter's model moves as the hand-built one does, at each of these places. */
function sameAt(c: Converted, k: CaseResult, hand: Model, want: CaseResult, places: Vec3[]) {
  const size = Math.max(...Object.values(want.u).map((u) => Math.hypot(u[0], u[1], u[2])));
  for (const p of places) { const got = moved(c.model!, k, p), exp = moved(hand, want, p); for (let d = 0; d < 6; d++) assert.ok(Math.abs(got[d] - exp[d]) <= 1e-9 * size, `at ${p}, direction ${d}: got ${got[d]}, expected ${exp[d]}`); }
  close(up(k), up(want), 1e-9, 'reactions');
  assert.equal(c.model!.nodes.length, hand.nodes.length, 'as many nodes'); assert.equal(c.model!.plates!.length, hand.plates!.length, 'as many plates');
}
const links = (c: Converted) => c.model!.members.filter((m) => m.id.startsWith('link-'));

const wallOnGround = (): LabScene => ({ parts: [part('wall_render', [0, 1.2, 0], UP)], links: [link(0, -1, [0, 0, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.14)] });
test('a wall standing on the ground is a grid of plates held along its foot: the same as that wall built by hand', () => {
  const c = fromLab(wallOnGround(), LAB), k = weightCase(c), h = byHand();
  // 2.4 m tall in four; 1.2 m wide, held at both ends of its foot and at the cut between the two halves of that fixing: the whole foot
  h.panel('w', [0, 1.2, 0], [0, 1, 0], [0, 0, 1], [-1.2, -0.6, 0, 0.6, 1.2], [-0.6, 0, 0.6], asPlate('wall_render', 2.4, 2.4 * 1.2));
  h.hold([0, 0, -0.6], 'w'); h.hold([0, 0, 0], 'w'); h.hold([0, 0, 0.6], 'w');
  sameAt(c, k, h.model(), solve(h.model()).cases.weight, [[0, 2.4, -0.6], [0, 2.4, 0.6], [0, 1.2, 0], [0, 0.6, -0.6]]);
  assert.equal(c.report.plates, 1); assert.equal(c.parts[0].role, 'plate'); assert.equal(c.parts[0].plates.length, 8); assert.equal(c.model!.supports.length, 3); assert.equal(c.model!.members.length, 0);
  close(up(k), weigh('wall_render', 2.4), 1e-9, 'the ground carries the wall'); close(c.report.weight.structure, weigh('wall_render', 2.4), 1e-12, 'weight reported');
  assert.ok(moved(c.model!, k, [0, 2.4, 0.6])[1] < 0, 'its top comes down');
});
test('a fixing is joined from end to end: a wall held along its foot shortens under its own weight by the textbook amount, whatever the mesh size', () => {
  // Its weight per metre of width over twice the stiffness of its upright boards per metre (100 mm of them at 11 GPa), times its height.
  // Held only at points part way along its foot, as it used to be, its foot curled between them and this came out a third too much
  const shortening = weigh('wall_render', 2.4) / 1.2 * 2.4 / (2 * 11e9 * 0.1);
  for (const mesh of [0.75, 0.5, 0.3, 0.2]) {
    const c = fromLab(wallOnGround(), LAB, { mesh }), k = weightCase(c), top = c.model!.nodes.filter((n) => Math.abs(n.at[1] - 2.4) < 1e-9);
    assert.ok(top.length >= 3, `${top.length} nodes along the top`);
    for (const n of top) close(k.u[n.id][1], -shortening, 1e-9, `mesh ${mesh}, top node at z = ${n.at[2]}`);
    const foot = c.model!.supports.map((q) => c.model!.nodes.find((n) => n.id === q.node)!.at[2]).sort((a, b) => a - b);
    assert.deepEqual([r9(foot[0]), r9(foot[foot.length - 1])], [-0.6, 0.6], 'held from one end of its foot to the other');
    for (let q = 1; q < foot.length; q++) assert.ok(foot[q] - foot[q - 1] <= mesh + 1e-9, 'and no further apart than the mesh size between');
  }
});
// Three wall panels stood one on another, each fixed to the one below by fixings that end at different places at each seam: so the
// lines of one storey's grid cross a seam between the joints of the storey it meets there. No two joints are closer than 200 mm
const threeStoreys = (): LabScene => {
  const seam = (a: number, b: number, y: number, ends: number[]) => ends.slice(1).map((to, q) => link(a, b, [0, y, (ends[q] + to) / 2], [0, -1, 0], [0, 0, 1], to - ends[q], 0.14));
  return { parts: [part('wall_render', [0, 1.2, 0], UP), part('wall_render', [0, 3.6, 0], UP), part('wall_render', [0, 6, 0], UP)],
    links: [...seam(0, -1, 0, [-0.6, -0.2, 0.2, 0.6]), ...seam(1, 0, 2.4, [-0.6, -0.2, 0.2, 0.6]), ...seam(2, 1, 4.8, [-0.6, -0.4, 0, 0.4, 0.6])] };
};
test('every node of a panel that lies on a fixing is joined across it: three storeys of wall shorten as one column of that height, whatever the mesh size', () => {
  // Nine times what one storey shortens by: three times the weight per metre over three times the height. A node of one storey on the
  // seam, between two of the seam's joints, used to be left loose, and the weight above then came down only at the joints
  const shortening = 9 * weigh('wall_render', 2.4) / 1.2 * 2.4 / (2 * 11e9 * 0.1);
  for (const mesh of [0.75, 0.4, 0.15, 0.1]) {      // at 0.15 m one storey's lines fall 33 mm from the next one's: each gets the other's, and no node is moved
    const c = fromLab(threeStoreys(), LAB, { mesh }), k = weightCase(c), top = c.model!.nodes.filter((n) => Math.abs(n.at[1] - 7.2) < 1e-9);
    assert.ok(top.length >= 3 && links(c).length === 0, `${top.length} nodes along the top, ${links(c).length} links`);
    for (const n of top) close(k.u[n.id][1], -shortening, 1e-9, `mesh ${mesh}, top node at z = ${n.at[2]}`);
    for (const y of [2.4, 4.8]) {      // at a seam the two storeys share every node: none belongs to the plates of one storey only
      const on = c.model!.nodes.filter((n) => Math.abs(n.at[1] - y) < 1e-9), storeys = (id: string) => [0, 1, 2].filter((i) => platesOf(c, i).some((q) => q.nodes.includes(id)));
      assert.ok(on.length >= 4, `${on.length} nodes on the seam at ${y}`);
      for (const n of on) assert.equal(storeys(n.id).length, 2, `mesh ${mesh}: the node at z = ${n.at[2]} on the seam at ${y} is in storeys ${storeys(n.id)}`);
    }
  }
});
test('a fixing 100 mm wide is one line of joints however fine the mesh: the floor has one line of nodes over each beam', () => {
  for (const mesh of [0.75, 0.4, 0.2]) {
    const c = fromLab(floorOnBeams(), LAB, { mesh }), xs = [...new Set(c.model!.plates!.flatMap((p) => p.nodes).map((id) => r9(placeOf(c, id)[0])))].sort((a, b) => a - b);
    for (const x of [0.25, 2.75]) assert.deepEqual(xs.filter((v) => Math.abs(v - x) < 0.1), [x], `mesh ${mesh}: lines of the floor near the beam at ${x}`);
  }
});
const piecesOf = (c: Converted, i: number) => c.parts[i].members.length;
test('a node of a floor that falls on a beam under it, between two joints of that fixing, is joined to the beam too', () => {
  // a post standing on the floor at z = 0.3 draws a line across the floor there, which crosses both beams between their joints at 0 and 0.6
  const s = floorOnBeams(); s.parts.push(part('post', [1.5, 1.7, 0.3], UP, { L: 1 })); s.links.push(link(3, 2, [1.5, 1.2, 0.3]));
  const c = fromLab(s, LAB), k = weightCase(c);
  for (const [i, x] of [0.25, 2.75].entries()) {
    assert.equal(piecesOf(c, i), 5, `beam ${i + 1} is in ${piecesOf(c, i)} pieces`);       // cut at its joints with the floor at z = 0.6, 0.3, 0 and -0.6
    const floorNode = c.model!.nodes.filter((n) => dist(n.at, [x, 1.15, 0.3]) < 1e-9);
    assert.equal(floorNode.length, 1);
    assert.ok(c.model!.members.some((m) => c.parts[i].members.some((q) => q.id === m.id) && (m.from === floorNode[0].id || m.to === floorNode[0].id)), 'a piece of the beam starts at the floor\'s node there');
  }
  close(up(k), 2 * weigh('ipe200', 3) + weigh('clt', 3) + weigh('post', 1), 1e-9, 'all of the weight');
});
test('a node of a wall that falls on its foot between two places where the foot is held is held too', () => {
  // a beam fixed to the face of the wall at z = 0.3, a metre up, draws a line down the wall to its foot between the joints at 0 and 0.6
  const s = wallOnGround(); s.parts.push(part('ipe200', [1.57, 1, 0.3])); s.links.push(link(1, 0, [0.07, 1, 0.3], [-1, 0, 0]));
  const c = fromLab(s, LAB), foot = c.model!.nodes.filter((n) => Math.abs(n.at[1]) < 1e-9), heldAt = c.model!.supports.map((q) => r9(c.model!.nodes.find((n) => n.id === q.node)!.at[2])).sort((a, b) => a - b);
  assert.deepEqual(foot.map((n) => r9(n.at[2])).sort((a, b) => a - b), [-0.6, 0, 0.3, 0.6]);
  assert.deepEqual(heldAt, [-0.6, 0, 0.3, 0.6]);
  close(up(weightCase(c)), weigh('wall_render', 2.4) + weigh('ipe200', 3), 1e-9, 'all of the weight');
});
test('a wall on a slab that lies on the ground: a node of its foot between two places where it is held is held too', () => {
  const s: LabScene = { parts: [part('floor_slab', [0, 0.1, 0]), part('wall_render', [0, 1.4, 0], UP), part('ipe200', [1.57, 1.2, 0.3])],
    links: [link(0, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 4, 2.7), link(1, 0, [0, 0.2, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.14), link(2, 1, [0.07, 1.2, 0.3], [-1, 0, 0])] };
  const c = fromLab(s, LAB);
  assert.deepEqual(c.model!.supports.map((q) => c.model!.nodes.find((n) => n.id === q.node)!.at.map(r9)).sort((a, b) => a[2] - b[2]), [[0, 0.2, -0.6], [0, 0.2, 0], [0, 0.2, 0.3], [0, 0.2, 0.6]]);
});
test('a floor on packers on a wall: a node of the floor over a packer, between the packer\'s two ends, is tied through it to the wall as they are', () => {
  // the floor on two walls, lifted 22 mm on an iron disc over each; a post standing on the floor draws a line along it at z = 0
  const s = floorOnWalls(); (s.parts[2].pos as Vec3)[1] += 0.022;
  s.links = s.links.slice(0, 2);
  for (const [i, x] of [0.07, 2.93].entries()) { s.parts.push(part('plate20', [x, 2.411, 0])); s.links.push(link(3 + i, i, [x, 2.4, 0], [0, -1, 0], [0, 0, 1], 0.4, 0.14), link(2, 3 + i, [x, 2.422, 0], [0, -1, 0], [0, 0, 1], 0.4, 0.14)); }
  s.parts.push(part('post', [1.5, 3.022, 0], UP, { L: 1 })); s.links.push(link(5, 2, [1.5, 2.522, 0]));
  const c = fromLab(s, LAB);
  assert.equal(links(c).length, 0);
  for (const x of [0.07, 2.93]) for (const z of [-0.2, 0, 0.2]) { const here = c.model!.nodes.filter((n) => dist(n.at, [x, 2.472, z]) < 1e-6); assert.equal(here.length, 1, `one node where wall and floor cross at z = ${z}`); assert.equal(new Set(c.model!.plates!.filter((p) => p.nodes.includes(here[0].id)).map((p) => p.id.split('.')[0])).size, 2, `wall and floor both, at z = ${z}`); }
});
test('a node joined across a fixing is joined where it is, even where the fixing\'s own joints were moved onto a line that most joints share', () => {
  // Wall A (in the plane x = 0) has a post fixed up its face at z = 0.03 and wall B butting its end, their middles crossing at z = -0.07.
  // The post has more joints, so A's line is drawn at 0.03 and B's joints are on it, each with a link to B. Cut at 0.2 m, A has nodes
  // on that line between those joints. Each is joined to B as it stands, by a link like theirs: A gets no second line at -0.07 for it
  const s: LabScene = { parts: [part('wall_render', [0, 1.2, 0.6], UP), part('wall_render', [0.53, 1.2, -0.07], times(about([0, 1, 0], Math.PI / 2), UP)), part('post', [0.12, 1.2, 0.03], UP, { L: 2.4 })],
    links: [link(0, -1, [0, 0, 0.6], [0, -1, 0], [0, 0, 1], 1.2, 0.14), link(1, -1, [0.53, 0, -0.07], [0, -1, 0], [1, 0, 0], 1.2, 0.14), link(0, 1, [0, 0.6, 0], [0, 0, -1], [0, 1, 0], 1.2, 0.14),
      link(2, 0, [0.07, 1.2, 0.03], [-1, 0, 0], [0, 1, 0], 2.4, 0.1)] };
  const c = fromLab(s, LAB, { mesh: 0.2 }), zs = [...new Set(platesOf(c, 0).flatMap((p) => p.nodes).map((id) => r9(placeOf(c, id)[2])))].sort((a, b) => a - b);
  assert.deepEqual(zs.filter((z) => z < 0.1), [0.03], `wall A's lines near its end: ${zs}`);
  const joins = (y: number) => links(c).some((l) => { const ends = [placeOf(c, l.from), placeOf(c, l.to)]; return ends.some((e) => dist(e, [0, y, 0.03]) < 1e-9) && ends.some((e) => dist(e, [0, y, -0.07]) < 1e-9); });
  for (const y of [0.3, 0.45, 0.6]) assert.ok(joins(y), `a link from A's node ${y} m up to B's node level with it`);       // 0.3 and 0.6: joints of the fixing. 0.45: a node between them
});
test('a bar lying slantwise across a floor is joined to it where it is fixed, not at every node of the floor round about', () => {
  // three joints along the slant draw three lines each way: nine crossings, of which only the three on the slant are under the bar
  const s = floorOnBeams(), t: Vec3 = [Math.SQRT1_2, 0, Math.SQRT1_2]; s.parts.push(part('shs', [1.5, 1.25, 0], about([0, 1, 0], -Math.PI / 4), { L: 1.2 })); s.links.push(link(3, 2, [1.5, 1.2, 0], [0, -1, 0], t, 1, 0.05));
  const c = fromLab(s, LAB);
  assert.equal(piecesOf(c, 3), 4, `the bar is in ${piecesOf(c, 3)} pieces`);       // its two ends and three joints
});
test('two bars fixed together along a length are joined at the middle of it, however long: bars have no width for the joint to be spread over', () => {
  // a short beam lying along the top of the beam, fixed to it over 1.2 m
  const s = beamScene(); s.parts.push(part('ipe200', [0, 1.2, 0], I, { L: 1.2 })); s.links.push(link(1, 0, [0, 1.1, 0], [0, -1, 0], [1, 0, 0], 1.2, 0.1));
  const c = fromLab(s, LAB);
  assert.deepEqual(c.parts[0].members.map((m) => [m.from, m.to].map(r9)), [[0, 1.5], [1.5, 3]]); assert.deepEqual(c.parts[1].members.map((m) => [m.from, m.to].map(r9)), [[0, 0.6], [0.6, 1.2]]);
  close(up(weightCase(c)), w * 3 + w * 1.2, 1e-9, 'weight');
});
test('a fixing no longer than 150 mm is joined at its middle only; a longer one at its ends and at each cut between its mesh-sized pieces', () => {
  const held = (len: number, mesh?: number) => { const c = fromLab({ parts: wallOnGround().parts, links: [link(0, -1, [0, 0, 0.1], [0, -1, 0], [0, 0, 1], len, 0.14)] }, LAB, mesh ? { mesh } : {}); return c.model!.supports.map((q) => r9(c.model!.nodes.find((n) => n.id === q.node)!.at[2])).sort((a, b) => a - b); };
  assert.deepEqual(held(0.14), [0.1], '140 mm: its middle');
  assert.deepEqual(held(0.15), [0.1], 'just a fifth of 0.75 m: still its middle');
  assert.deepEqual(held(0.3), [-0.05, 0.25], '300 mm: its two ends'); assert.deepEqual(held(0.4), [-0.1, 0.3], '400 mm: its two ends');
  assert.deepEqual(held(0.8), [-0.3, 0.1, 0.5], '800 mm is two pieces: its ends and the cut between');
  assert.deepEqual(held(0.8, 0.25), [-0.3, -0.1, 0.1, 0.3, 0.5], 'in four pieces at a mesh size of 0.25 m');
  assert.deepEqual(held(0.14, 0.25), [0.1], 'and at that mesh size 140 mm is still joined at its middle: what counts as one place does not shrink with the mesh');
  assert.deepEqual(held(0.25, 1.5), [0.1], 'on a mesh of 1.5 m one place is a fifth of that: 250 mm is joined at its middle'); assert.deepEqual(held(0.25), [-0.025, 0.225], 'as it is not at 0.75 m');
});
test('the same wall turned a third of the way round and stood somewhere else moves the same, turned with it', () => {
  const turn = 2 * Math.PI / 3, co = Math.cos(turn), si = Math.sin(turn), put = (p: Vec3): Vec3 => [3 + co * p[0] + si * p[2], p[1], -2 - si * p[0] + co * p[2]];
  const flat = fromLab(wallOnGround(), LAB), there = fromLab({ parts: [part('wall_render', put([0, 1.2, 0]), times(about([0, 1, 0], turn), UP))], links: [link(0, -1, put([0, 0, 0]), [0, -1, 0], [si, 0, co], 1.2, 0.14)] }, LAB);
  const a = moved(flat.model!, weightCase(flat), [0, 2.4, 0.6]), b = moved(there.model!, weightCase(there), put([0, 2.4, 0.6]));
  close(b[1], a[1], 1e-9, 'down'); assert.ok(Math.abs(si * b[0] + co * b[2] - a[2]) <= 1e-9 * Math.abs(a[1]), 'along the wall'); assert.equal(there.parts[0].plates.length, 8);
});
test('a hollow plank is cut into plates as thick as its concrete spread over its width, which bend as its cored section does', () => {
  const c = fromLab({ parts: [part('hollowcore', [0, 1.5, 0], UP)], links: [link(0, -1, [0, 0, 0], [0, -1, 0], [0, 0, 1], 1.196, 0.2)] }, LAB), sec = SECTIONS.hollowcore, wide = 2 * sec.box[3];
  for (const p of c.model!.plates!) { close(p.thickness, sec.A / wide, 1e-12, 'thickness'); close(p.bendingThickness!, Math.cbrt(12 * sec.Izz / wide), 1e-12, 'bending thickness'); assert.ok(p.bendingThickness! > 1.5 * p.thickness); }
  close(up(weightCase(c)), weigh('hollowcore', 3), 1e-9, 'and together weigh what the plank weighs');
  assert.equal(c.model!.plates![0].material.nu, 0.2);
});

test('two walls meeting at a corner are joined on the line where their middles cross: one is carried on to it, the other cut back to it', () => {
  // wall A stands in the plane x = 0 from z = 0 to 1.2. Wall B stands in the plane z = -0.07 from x = -0.07 to 1.13: A's end butts against B's face
  const s: LabScene = { parts: [part('wall_render', [0, 1.2, 0.6], UP), part('wall_render', [0.53, 1.2, -0.07], times(about([0, 1, 0], Math.PI / 2), UP))],
    links: [link(0, -1, [0, 0, 0.6], [0, -1, 0], [0, 0, 1], 1.2, 0.14), link(1, -1, [0.53, 0, -0.07], [0, -1, 0], [1, 0, 0], 1.2, 0.14), link(0, 1, [0, 1.2, 0], [0, 0, -1], [0, 1, 0], 2.4, 0.14)] };
  const c = fromLab(s, LAB), k = weightCase(c), h = byHand(), U = [-1.2, -0.6, 0, 0.6, 1.2];
  // joined at both ends of the fixing between them and at the cuts between its four lengths, on the line where the two middle surfaces cross
  h.joinAt(...[0, 0.6, 1.2, 1.8, 2.4].map((y): Vec3 => [0, y, -0.07]));
  h.panel('a', [0, 1.2, 0.6], [0, 1, 0], [0, 0, 1], U, [-0.67, 0, 0.6], asPlate('wall_render', 2.4, 2.4 * 1.27));        // carried on 70 mm, to the middle of B
  h.panel('b', [0.53, 1.2, -0.07], [0, 1, 0], [1, 0, 0], U, [-0.53, 0, 0.6], asPlate('wall_render', 2.4, 2.4 * 1.13));     // cut back 70 mm, to the middle of A
  // each is held from end to end of its foot; the end of each foot at the corner is on the line they share
  h.hold([0, 0, -0.07], 'a'); h.hold([0, 0, 0.6], 'a'); h.hold([0, 0, 1.2], 'a'); h.hold([0.53, 0, -0.07], 'b'); h.hold([1.13, 0, -0.07], 'b');
  sameAt(c, k, h.model(), solve(h.model()).cases.weight, [[0, 2.4, 1.2], [1.13, 2.4, -0.07], [0, 1.2, -0.07], [0, 0.6, -0.07], [0.53, 1.2, -0.07]]);
  assert.equal(links(c).length, 0, 'they share their nodes: no links'); assert.equal(c.model!.nodes.length, 25); assert.equal(c.model!.supports.length, 5);
  close(up(k), 2 * weigh('wall_render', 2.4), 1e-9, 'longer or shorter, each still weighs what it weighs');
});
/** Two walls 2.86 m apart with a timber floor panel lying on their tops, overhanging each by 70 mm. */
const floorOnWalls = (): LabScene => ({ parts: [part('wall_render', [0.07, 1.2, 0], UP), part('wall_render', [2.93, 1.2, 0], UP), part('clt', [1.5, 2.45, 0])],
  links: [link(0, -1, [0.07, 0, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.14), link(1, -1, [2.93, 0, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.14), link(2, 0, [0.07, 2.4, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.14), link(2, 1, [2.93, 2.4, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.14)] });
test('a floor lying on two walls: the walls are carried up to the middle of the floor, the floor is cut back to the middle of the walls, and each keeps its weight', () => {
  const c = fromLab(floorOnWalls(), LAB), k = weightCase(c), h = byHand(), V = [-0.6, 0, 0.6], tall = [-1.2, -0.5875, 0.025, 0.6375, 1.25];
  h.joinAt(...[0.07, 2.93].flatMap((x) => V.map((z): Vec3 => [x, 2.45, z])));          // along the whole of each wall's top: its two ends and the cut between the two halves
  h.panel('a', [0.07, 1.2, 0], [0, 1, 0], [0, 0, 1], tall, V, asPlate('wall_render', 2.4, 2.45 * 1.2));
  h.panel('c', [2.93, 1.2, 0], [0, 1, 0], [0, 0, 1], tall, V, asPlate('wall_render', 2.4, 2.45 * 1.2));
  h.panel('f', [1.5, 2.45, 0], [1, 0, 0], [0, 0, 1], [-1.43, -0.715, 0, 0.715, 1.43], V, asPlate('clt', 3, 2.86 * 1.2));
  for (const x of [0.07, 2.93]) for (const z of V) h.hold([x, 0, z], x < 1 ? 'a' : 'c');
  const want = solve(h.model()).cases.weight;
  sameAt(c, k, h.model(), want, [[1.5, 2.45, 0], [1.5, 2.45, -0.6], [0.07, 2.45, 0.6], [0.07, 1.225, 0.6], [2.93, 0.6125, 0]]);
  close(up(k), 2 * weigh('wall_render', 2.4) + weigh('clt', 3), 1e-9, 'all of the weight');
  assert.equal(links(c).length, 0); assert.equal(c.report.plates, 3);
  // and it is a floor: its middle sags between a strip built in at both ends and one merely resting on them
  const sag = -moved(c.model!, k, [1.5, 2.45, 0])[1], clt = LAB.MATERIALS.clt, w = clt.density * 0.1 * g, EI = clt.E * 0.1 ** 3 / 12, span = 2.86;
  assert.ok(sag > w * span ** 4 / (384 * EI) && sag < 1.3 * 5 * w * span ** 4 / (384 * EI), `sag ${sag}`);
});

/** A timber floor panel lying on two steel beams that run across under it, 2.5 m apart. */
const floorOnBeams = (): LabScene => { const across = about([0, 1, 0], Math.PI / 2);       // a beam turned to run along z: from z = 1.5 to z = -1.5
  return { parts: [part('ipe200', [0.25, 1, 0], across), part('ipe200', [2.75, 1, 0], across), part('clt', [1.5, 1.15, 0])],
    links: [...[0.25, 2.75].flatMap((x, i) => [link(i, -1, [x, 0.9, 1.5]), link(i, -1, [x, 0.9, -1.5]), link(2, i, [x, 1.1, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.1)])] }; };
test('a floor lying on two beams is joined to each at points along it, the beam on a stiff arm down from the middle of the floor: the same as built by hand', () => {
  const c = fromLab(floorOnBeams(), LAB), k = weightCase(c), h = byHand(), bm = c.model!.members.find((m) => m.id === c.parts[0].members[0].id)!;
  h.panel('f', [1.5, 1.15, 0], [1, 0, 0], [0, 0, 1], [-1.5, -1.25, -0.625, 0, 0.625, 1.25, 1.5], [-0.6, 0, 0.6], asPlate('clt', 3, 3 * 1.2));
  for (const [i, x] of [0.25, 2.75].entries()) {
    // the floor lies on 1.2 m of each beam: joined at both ends of that and half way. The beam runs from z = 1.5 to z = -1.5
    const ends = [h.node([x, 1, 1.5], 'end'), h.node([x, 1, -1.5], 'end')], on = [0.6, 0, -0.6].map((z) => h.node([x, 1.15, z], 'f')), arm: Vec3 = [0, -0.15, 0], same = { material: bm.material, section: bm.section, roll: bm.roll };
    h.members.push({ id: `b${i}.1`, from: ends[0], to: on[0], ...same, offset: { to: arm } }, { id: `b${i}.2`, from: on[0], to: on[1], ...same, offset: { from: arm, to: arm } }, { id: `b${i}.3`, from: on[1], to: on[2], ...same, offset: { from: arm, to: arm } }, { id: `b${i}.4`, from: on[2], to: ends[1], ...same, offset: { from: arm } });
    h.hold([x, 1, 1.5], 'end'); h.hold([x, 1, -1.5], 'end');
  }
  const want = solve(h.model()).cases.weight;
  sameAt(c, k, h.model(), want, [[1.5, 1.15, 0], [0, 1.15, -0.6], [0.25, 1.15, 0.6], [3, 1.15, 0.6]]);
  close(along(c, k, 0, 1.5).d[1], stationAt(want, 'b0.2', 0.6).d[1], 1e-9, 'sag of a beam at its middle');
  close(along(c, k, 1, 0).Mz, stationAt(want, 'b1.1', 0).Mz, 1e-9, 'moment at the end of a beam');
  assert.deepEqual(c.parts[0].members.map((m) => [m.from, m.to].map(r9)), [[0, 0.9], [0.9, 1.5], [1.5, 2.1], [2.1, 3]]);
  close(up(k), 2 * w * 3 + weigh('clt', 3), 1e-9, 'all of the weight'); assert.equal(links(c).length, 0);
});
test('two floor panels butted over a beam with a gap between them are held together by a short stiff link', () => {
  // a beam along z with a panel reaching out from it each way, each fixed to the beam 30 mm from its middle over a length of 140 mm (short
  // enough to be one joint); a block stands on the far panel, off to one side
  const s: LabScene = { parts: [part('ipe200', [0, 1, 0], about([0, 1, 0], Math.PI / 2)), part('clt', [-1.505, 1.15, 0]), part('clt', [1.505, 1.15, 0]), part('cube300', [2, 1.35, 0.4])],
    links: [link(0, -1, [0, 0.9, 1.5]), link(0, -1, [0, 0.9, -1.5]), link(1, 0, [-0.03, 1.1, 0], [0, -1, 0], [0, 0, 1], 0.14, 0.05), link(2, 0, [0.03, 1.1, 0], [0, -1, 0], [0, 0, 1], 0.14, 0.05), link(3, 2, [2, 1.2, 0.4], [0, -1, 0], [1, 0, 0], 0.3, 0.3)] };
  const c = fromLab(s, LAB), k = weightCase(c), at = new Map(c.model!.nodes.map((n) => [n.id, n.at])), block = 2400 * 0.027 * g, under = [2, 1.15, 0.4];       // the block's weight is shared among the nodes round it so as to act where it stands
  assert.equal(links(c).length, 1);
  const l = links(c)[0], a = at.get(l.from)!, b = at.get(l.to)!, ua = k.u[l.from], ub = k.u[l.to], r = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  assert.deepEqual([a.map(r9), b.map(r9)], [[-0.03, 1.15, 0], [0.03, 1.15, 0]], 'it spans the gap between where the two panels are joined');
  // its two ends move as one stiff piece: the far end goes where the near end's movement and turning take it
  const taken = [ua[0] + ua[4] * r[2] - ua[5] * r[1], ua[1] + ua[5] * r[0] - ua[3] * r[2], ua[2] + ua[3] * r[1] - ua[4] * r[0]], size = Math.hypot(ua[0], ua[1], ua[2]), turning = Math.hypot(ua[3], ua[4], ua[5]);
  for (let d = 0; d < 3; d++) { assert.ok(Math.abs(ub[d] - taken[d]) < 1e-4 * size, `slips ${ub[d] - taken[d]} of ${size}`); assert.ok(Math.abs(ub[3 + d] - ua[3 + d]) < 1e-2 * turning, `turns ${ub[3 + d] - ua[3 + d]} of ${turning}`); }
  // How stiff it is does not depend on how short it is: it gives 1 radian for every 1e10 N m that bends or twists it. The whole of the
  // far panel hangs on it: the panel's weight at its middle (as cut back to its joint), and the block's at the node it was put on
  close((ua[5] - ub[5]) * 1e10, weigh('clt', 3) * (0.03 + 3.005) / 2 + block * under[0], 1e-6, 'the bend in the link');
  close((ub[3] - ua[3]) * 1e10, block * under[2], 1e-6, 'the twist in the link');
  // and it gives 1 m for every 1e12 N that slides one end past the other. How far the far end drops below where the near end's turning
  // takes it: that sliding, and the bending of a 60 mm cantilever under the force and the moment at its end
  const V = weigh('clt', 3) + block, M = weigh('clt', 3) * (3.005 - 0.03) / 2 + block * (under[0] - 0.03);
  close(taken[1] - ub[1], V / 1e12 + V * 0.06 ** 2 / 3e10 + M * 0.06 / 2e10, 1e-4, 'the drop across the link');
  assert.ok(under[2] > 0.1 && under[0] > 1, 'the block is off to one side');
  close(up(k), w * 3 + 2 * weigh('clt', 3) + block, 1e-9, 'all of the weight');
  assert.ok(c.report.notes.some((n) => /1 joint links panels/.test(n)), c.report.notes.join(' | '));
  assert.deepEqual(solve(c.model!).warnings, [], 'a link weighs nothing, and the solver is not left to wonder');
});
test('a sheet fixed flat against a wall is linked to it all over the fixing, not along one line', () => {
  const s = wallOnGround(); s.parts.push(part('ply', [0.079, 1.2, 0], UP)); s.links.push(link(1, 0, [0.07, 1.2, 0], [-1, 0, 0], [0, 1, 0], 2.4, 1.2));
  const c = fromLab(s, LAB), k = weightCase(c), at = new Map(c.model!.nodes.map((n) => [n.id, n.at]));
  assert.equal(c.report.plates, 2); assert.equal(links(c).length, 15, 'five along (its ends and the cuts between four lengths) by three across');
  const ends = links(c).map((l) => [at.get(l.from)!, at.get(l.to)!].sort((p, q) => p[0] - q[0]));
  for (const [onWall, onSheet] of ends) { close(dist(onWall, onSheet), 0.079, 1e-9, 'from the middle of the wall to the middle of the sheet'); assert.ok(Math.abs(onWall[0]) < 1e-9 && Math.abs(onWall[2] - onSheet[2]) < 1e-9 && Math.abs(onWall[1] - onSheet[1]) < 1e-9); }
  assert.deepEqual([...new Set(ends.map((e) => r9(e[0][1]).toFixed(3)))].sort(), ['0.000', '0.600', '1.200', '1.800', '2.400']); assert.deepEqual([...new Set(ends.map((e) => r9(e[0][2]).toFixed(3)))].sort(), ['-0.600', '0.000', '0.600']);
  close(up(k), weigh('wall_render', 2.4) + weigh('ply', 2.4), 1e-9, 'the wall carries the sheet');
});
test('a fixing far from where two panels\' middles cross joins each at its own place, with a link between', () => {
  // the corner again, but with the fixing drawn half a metre along wall A from the corner: further than the two walls are thick
  const s: LabScene = { parts: [part('wall_render', [0, 1.2, 0.6], UP), part('wall_render', [0.53, 1.2, -0.07], times(about([0, 1, 0], Math.PI / 2), UP))],
    links: [link(0, -1, [0, 0, 0.6], [0, -1, 0], [0, 0, 1], 1.2, 0.14), link(1, -1, [0.53, 0, -0.07], [0, -1, 0], [1, 0, 0], 1.2, 0.14), link(0, 1, [0, 1.2, 0.5], [0, 0, -1], [0, 1, 0], 2.4, 0.14)] };
  const c = fromLab(s, LAB), at = new Map(c.model!.nodes.map((n) => [n.id, n.at]));
  assert.equal(links(c).length, 5, 'at both ends of the fixing and the cuts between its four lengths');
  for (const l of links(c)) close(dist(at.get(l.from)!, at.get(l.to)!), 0.57, 1e-9, 'from the place on A, square under the fixing, to the place on B, square under it too');
  assert.ok(Math.min(...c.model!.nodes.map((n) => n.at[2])) > -0.0701, 'wall A is not carried on to B');
});

/** A wall with two short posts sticking out of its face, this far apart. */
const postsOnWall = (gap: number): LabScene => { const s = wallOnGround();
  for (const z of [-gap / 2, gap / 2]) { s.parts.push(part('shs', [0.32, 1.2, z], I, { L: 0.5 })); s.links.push(link(s.parts.length - 1, 0, [0.07, 1.2, z], [-1, 0, 0], [0, 0, 1], 0.1, 0.1)); }
  return s; };
test('joints on a panel closer together than 150 mm are one joint, however fine the mesh; further apart they are two', () => {
  const ends = (c: Converted) => [1, 2].map((i) => c.model!.members.find((m) => m.id === c.parts[i].members[0].id)!), near = fromLab(postsOnWall(0.1), LAB), far = fromLab(postsOnWall(0.4), LAB), at = (c: Converted, id: string) => c.model!.nodes.find((n) => n.id === id)!.at;
  assert.equal(ends(near)[0].from, ends(near)[1].from, '100 mm apart: both posts are on the one node');
  assert.deepEqual(at(near, ends(near)[0].from).map(r9), [0, 1.2, -0.05]);
  assert.deepEqual(ends(near).map((m) => m.offset!.from!.map(r9)), [[0.07, 0, 0], [0.07, 0, 0.1]], 'each on its own arm from it');
  assert.notEqual(ends(far)[0].from, ends(far)[1].from, '400 mm apart: two nodes');
  close(up(weightCase(near)), weigh('wall_render', 2.4) + 2 * weigh('shs', 0.5), 1e-9, 'weight');
  // the 150 mm is a length of the building, not of the mesh: cut finer, the two posts are still on one node and the wall has no more joints
  const fine = fromLab(postsOnWall(0.1), LAB, { mesh: 0.3 });
  assert.equal(ends(fine)[0].from, ends(fine)[1].from, 'at a mesh size of 0.3 m, 100 mm apart is still one node');
  assert.deepEqual(at(fine, ends(fine)[0].from).map(r9), [0, 1.2, -0.05]);
  // only a mesh coarser than 0.75 m widens it, to a fifth of the mesh size, so that no plate comes out a sliver
  const wide = fromLab(postsOnWall(0.25), LAB, { mesh: 1.5 }), usual = fromLab(postsOnWall(0.25), LAB);
  assert.equal(ends(wide)[0].from, ends(wide)[1].from, 'at a mesh size of 1.5 m, 250 mm apart is one node'); assert.notEqual(ends(usual)[0].from, ends(usual)[1].from, 'at 0.75 m it is two');
});
test('the mesh size can be set: no plate is longer than it along a side, and fixings are joined no further apart', () => {
  const sides = (c: Converted) => { const at = new Map(c.model!.nodes.map((n) => [n.id, n.at])); return c.model!.plates!.flatMap((p) => p.nodes.map((n, q) => dist(at.get(n)!, at.get(p.nodes[(q + 1) % 4])!))); };
  const coarse = fromLab(wallOnGround(), LAB), fine = fromLab(wallOnGround(), LAB, { mesh: 0.4 });
  assert.ok(Math.max(...sides(coarse)) <= 0.75 + 1e-9 && Math.max(...sides(coarse)) > 0.4); assert.ok(Math.max(...sides(fine)) <= 0.4 + 1e-9);
  assert.equal(fine.model!.plates!.length, 18, 'six up by three along'); assert.equal(fine.model!.supports.length, 4, 'both ends of its foot and the two cuts between its three lengths');
  assert.ok(fine.report.notes.some((n) => /no more than 0.4 m apart.*closer together than 0.15 m/.test(n)) && coarse.report.notes.some((n) => /from end to end, at points no more than 0.75 m apart.*closer together than 0.15 m/.test(n)));
  assert.ok(fromLab(wallOnGround(), LAB, { mesh: 1.5 }).report.notes.some((n) => /closer together than 0.3 m/.test(n)));
});

/** The loads put on nodes for carried weight: what they add up to, and where that acts (about `p`, along X and along Z). */
const lumped = (c: Converted, p: Vec3) => { const loads = c.model!.cases[0].nodeLoads!, at = new Map(c.model!.nodes.map((n) => [n.id, n.at]));
  return { loads, at, total: loads.reduce((t, l) => t - l.force![1], 0), offX: loads.reduce((t, l) => t - l.force![1] * (at.get(l.node)![0] - p[0]), 0), offZ: loads.reduce((t, l) => t - l.force![1] * (at.get(l.node)![2] - p[2]), 0) }; };
test('a weight standing on a floor panel is shared among the corners of the plate it stands on, so that it acts where it stands', () => {
  const s = floorOnWalls(); s.parts.push(part('cube300', [1.4, 2.65, 0.2])); s.links.push(link(3, 2, [1.4, 2.5, 0.2], [0, -1, 0], [1, 0, 0], 0.3, 0.3));
  const c = fromLab(s, LAB), k = weightCase(c), W = 2400 * 0.027 * g, on = lumped(c, [1.4, 0, 0.2]);
  // the plate under it runs from x = 0.785 to 1.5 and from z = 0 to 0.6: it stands 0.615 of 0.715 along and a third of the way across
  const along = 0.615 / 0.715, across = 1 / 3, want: [Vec3, number][] = [[[0.785, 2.45, 0], (1 - along) * (1 - across)], [[1.5, 2.45, 0], along * (1 - across)], [[1.5, 2.45, 0.6], along * across], [[0.785, 2.45, 0.6], (1 - along) * across]];
  assert.equal(on.loads.length, 4);
  for (const [place, part] of want) { const l = on.loads.find((q) => dist(on.at.get(q.node)!, place) < 1e-9); assert.ok(l, `a load at ${place}`); close(-l.force![1], W * part, 1e-9, `the share at ${place}`); assert.ok(Math.abs(l.force![0]) + Math.abs(l.force![2]) === 0 && !l.moment); }
  close(on.total, W, 1e-12, 'all of it'); assert.ok(Math.abs(on.offX) < 1e-9 * W && Math.abs(on.offZ) < 1e-9 * W, 'acting where it stands');
  close(c.report.weight.carried, W, 1e-12, 'carried'); close(up(k), 2 * weigh('wall_render', 2.4) + weigh('clt', 3) + W, 1e-9, 'all of the weight');
});
test('a weight standing right on a node of the floor goes on that node alone; one beyond the edge of the floor goes on the edge', () => {
  const put = (x: number, z: number) => { const s = floorOnWalls(); s.parts.push(part('cube300', [x, 2.65, z])); s.links.push(link(3, 2, [x, 2.5, z], [0, -1, 0], [1, 0, 0], 0.3, 0.3)); return lumped(fromLab(s, LAB), [x, 0, z]); };
  const onNode = put(1.5, 0.6), W = 2400 * 0.027 * g;
  assert.equal(onNode.loads.length, 1); assert.deepEqual(onNode.at.get(onNode.loads[0].node)!.map(r9), [1.5, 2.45, 0.6]); close(onNode.total, W, 1e-12, 'all of it');
  // the floor's middle surface ends at x = 2.93 (the middle of the wall): something fixed at x = 2.97 is on its edge there, between the nodes at z = 0 and 0.6
  const over = put(2.97, 0.15);
  assert.equal(over.loads.length, 2); for (const l of over.loads) close(over.at.get(l.node)![0], 2.93, 1e-9, 'on the edge');
  close(over.total, W, 1e-12, 'all of it'); assert.ok(Math.abs(over.offZ) < 1e-9 * W, 'at the right place along the edge');
});
test('something lying over a wide patch of a floor is spread over the plates under it, and acts at its middle', () => {
  const s = floorOnWalls(); s.parts.push(part('ply_pack', [1.5, 2.65, 0])); s.links.push(link(3, 2, [1.5, 2.5, 0], [0, -1, 0], [1, 0, 0], 2.4, 1.2));
  const c = fromLab(s, LAB), W = LAB.SOLIDS.ply_pack.density * 2.4 * 0.3 * 1.2 * g, on = lumped(c, [1.5, 0, 0]);
  // its weight is taken at the middles of eight pieces of the patch (four along by two across), each shared among the corners of the plate under it
  assert.equal(on.loads.length, 15, 'every node of the floor has a share: five along by three across');
  close(on.total, W, 1e-12, 'all of it'); assert.ok(Math.abs(on.offX) < 1e-9 * W && Math.abs(on.offZ) < 1e-9 * W, 'centred where it lies');
  // and spread, not heaped: taken about its middle, the pieces sit 0.3 and 0.9 m out along and 0.3 m out across
  const second = (k: 0 | 2, about: number) => on.loads.reduce((t, l) => t - l.force![1] * (on.at.get(l.node)![k] - about) ** 2, 0) / W;
  assert.ok(second(0, 1.5) >= (2 * 0.3 ** 2 + 2 * 0.9 ** 2) / 4 - 1e-9 && second(2, 0) >= 0.3 ** 2 - 1e-9, 'sharing a load between nodes can only spread it further out');
});

// ---- timber panels
const layup = (c: Converted, i: number) => { const p = c.model!.plates!.find((q) => q.id === c.parts[i].plates[0])!; return { mm: (p.layers ?? []).map((l) => Math.round(l.thickness * 1e6) / 1e3), across: (p.layers ?? []).map((l) => !!l.across), p }; };
test('each cross-laminated panel is laid up as the makers lay up a panel of its thickness, outer boards along its length', () => {
  const at: Vec3[] = [[0, 0, 0], [5, 0, 0], [9, 0, 0]];
  const c = fromLab({ parts: ['wall_render', 'wall_clad', 'wall_brick'].map((kind, i) => part(kind, [at[i][0], 1.2, 0], UP)), links: at.map((p, i) => link(i, -1, p, [0, -1, 0], [0, 0, 1], 1.2, 0.14)) }, LAB);
  assert.ok(c.model, c.report.notes.join(' | '));
  for (const i of [0, 1, 2]) { assert.deepEqual(layup(c, i).mm, [40, 20, 20, 20, 40]); assert.deepEqual(layup(c, i).across, [false, true, false, true, false]); }
  assert.deepEqual(layup(c, 0).p.along!.map(r9), [0, 1, 0], 'a wall panel stood up has its outer boards upright');
  assert.ok(c.model.plates!.every((p) => p.layers && p.along), 'every plate of every panel');
  const board = layup(c, 0).p.layers![0];
  assert.deepEqual([board.E1, board.E2, board.nu12], [11e9, 0, 0]);
  close(board.G12, 0.7 * 11e9 / 16, 1e-12, 'shear in the plane of the panel'); close(board.G13, 11e9 / 16, 1e-12, 'shear through the thickness, along the grain'); close(board.G23, 50e6, 1e-12, 'rolling shear');
  assert.equal(c.report.timber, 3);
});
const floorOf = (more: Record<string, unknown>, kind = 'clt') => fromLab({ ...floorOnBeams(), parts: floorOnBeams().parts.map((p) => (p.kind === 'clt' ? { ...p, kind, ...more } : p)) }, LAB);
test('a panel of another thickness takes the layup of the nearest standard panel, scaled to its own', () => {
  const made = (thick: number) => { const c = floorOf({ scale: [thick / 0.1, 1] }); assert.ok(c.model, c.report.notes.join(' | ')); return layup(c, c.parts.findIndex((p) => p.role === 'plate')).mm; };
  assert.deepEqual(made(0.1), [30, 40, 30]); assert.deepEqual(made(0.12), [40, 40, 40]); assert.deepEqual(made(0.14), [40, 20, 20, 20, 40]);
  assert.deepEqual(made(0.16), [40, 20, 40, 20, 40]); assert.deepEqual(made(0.2), [40, 40, 40, 40, 40]);
  assert.deepEqual(made(0.07), [21, 28, 21], 'thinner than any: the thinnest layup, scaled');
  assert.deepEqual(made(0.25), [50, 50, 50, 50, 50], 'thicker than any: the thickest, scaled');
  assert.deepEqual(made(0.126), [42, 42, 42], 'nearer 120 than 140'); assert.deepEqual(made(0.134), [134 * 2 / 7, 134 / 7, 134 / 7, 134 / 7, 134 * 2 / 7].map((v) => Math.round(v * 1e3) / 1e3), 'nearer 140');
  assert.deepEqual(made(0.11), [33, 44, 33], 'half way between two: the thinner one\'s');
});
test('the roof panel, 160 mm, is five layers; a panel that is not cross-laminated has none', async () => {
  const roof = floorOf({}, 'roof_panel'); assert.ok(roof.model, roof.report.notes.join(' | '));
  assert.deepEqual(layup(roof, roof.parts.findIndex((p) => p.role === 'plate')).mm, [40, 20, 40, 20, 40]);
  const tower = await labScene('tower'), c = fromLab(tower.scene, LAB, { mass: tower.mass }); assert.ok(c.model!.plates!.length > 0 && c.model!.plates!.every((p) => !p.layers && !p.along), 'concrete planks and walls have no layers');
  assert.equal(c.report.timber, 0); assert.ok(c.report.notes.some((n) => /as stiff one way as the other/.test(n)) && !c.report.notes.some((n) => /cross-laminated/.test(n)));
});
test('a timber wall that heat has left half as stiff moves twice as far under its own weight, its layers softened with it', () => {
  const wall = (e: number) => { const sc = wallOnGround(); return fromLab({ ...sc, parts: [{ ...sc.parts[0], k: { s: 1, e } }] }, LAB); };
  const cold = wall(1), hot = wall(0.5), a = weightCase(cold), b = weightCase(hot);
  for (const p of [[0, 2.4, 0.6], [0, 2.4, -0.6], [0, 1.2, 0]] as Vec3[]) { const u = moved(cold.model!, a, p), v = moved(hot.model!, b, p);
    assert.ok(Math.abs(u[1]) > 0); for (let d = 0; d < 6; d++) assert.ok(Math.abs(v[d] - 2 * u[d]) <= 1e-9 * Math.abs(u[1]), `at ${p}, direction ${d}: ${v[d]} against twice ${u[d]}`); }
  const boards = layup(hot, 0).p.layers!;
  assert.deepEqual(boards.map((l) => l.E1), [5.5e9, 5.5e9, 5.5e9, 5.5e9, 5.5e9]); close(boards[1].G23, 25e6, 1e-12, 'rolling shear, softened'); close(boards[0].G12, 0.7 * 5.5e9 / 16, 1e-12, 'shear in the plane, softened');
});
test('the report says how timber panels were taken, and says "as stiff one way as the other" only of the panels that were', () => {
  const timber = fromLab(wallOnGround(), LAB).report;
  assert.equal(timber.timber, 1);
  const note = timber.notes.find((n) => /cross-laminated/.test(n))!;
  assert.ok(note, timber.notes.join(' | '));
  for (const words of [/1 panel is cross-laminated timber/, /outer boards along its length/, /nothing across their grain/, /0\.7/, /rolling/, /makers/]) assert.ok(words.test(note), `${words}: ${note}`);
  assert.ok(!timber.notes.some((n) => /as stiff one way as the other/.test(n)), 'nothing else here is a panel');
  // a timber wall and a concrete wall side by side: the note about panels that are the same every way is about the other one
  const sc = wallOnGround(), both = fromLab({ parts: [...sc.parts, part('core_wall', [4, 1.5, 0], UP)], links: [...sc.links, link(1, -1, [4, 0, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.2)] }, LAB).report;
  assert.equal(both.plates, 2); assert.equal(both.timber, 1);
  assert.ok(both.notes.some((n) => /1 panel is cross-laminated timber/.test(n)) && both.notes.some((n) => /Every other panel is taken to be as stiff one way as the other/.test(n)), both.notes.join(' | '));
});
test('every finish of cross-laminated timber is taken as its layers; a cross-laminated panel with hollows in it is not', () => {
  const made = (change: (kind: typeof LAB.MEMBERS.clt) => unknown) => fromLab(floorOnBeams(), { ...LAB, MEMBERS: { ...LAB.MEMBERS, clt: { ...LAB.MEMBERS.clt, ...(change(LAB.MEMBERS.clt) as object) } } } as typeof LAB);
  const floor = (c: Converted) => layup(c, c.parts.findIndex((p) => p.role === 'plate'));
  for (const material of ['clt', 'clt_render', 'clt_clad', 'clt_brick', 'clt_tiles']) { const c = made(() => ({ material })); assert.deepEqual(floor(c).mm, [30, 40, 30], material); assert.equal(c.report.timber, 1, material); }
  const plain = made(() => ({ material: 'timber' })); assert.deepEqual(floor(plain).mm, []); assert.equal(plain.report.timber, 0);
  // the same panel with a section that bends as a panel 1.5 times as thick (ribbed or cored): no layup stands for that, so it goes the old way
  const cored = made((k) => ({ section: { ...k.section, Izz: k.section.Izz * 1.5 ** 3 } })), p = floor(cored).p;
  assert.equal(p.layers, undefined); assert.equal(p.along, undefined); close(p.bendingThickness!, 0.15, 1e-9, 'bends as 150 mm'); assert.equal(cored.report.timber, 0);
  assert.ok(cored.report.notes.some((n) => /as stiff one way as the other/.test(n)));
});

test('a folded sheet stays as weight: no flat plate can stand for it', () => {
  const s = floorOnBeams(); s.parts[2] = part('corrugated', [1.5, 1.11, 0]);
  const c = fromLab(s, LAB);
  assert.equal(c.parts[2].role, 'panel'); assert.equal(c.report.panels, 1); assert.equal(c.report.plates, 0); assert.equal(c.model!.plates!.length, 0);
  close(c.report.weight.carried, weigh('corrugated', 3), 1e-12, 'its weight is on the beams');
  assert.ok(c.report.notes.some((n) => /1 panel is not analysed: a folded sheet/.test(n)), c.report.notes.join(' | '));
});

// ---- gables: flat panels that are not rectangles
/** A wall standing on the ground with a gable on it, in the wall's plane: the gable's foot, 4.8 m, overhangs the 1.2 m wall both ways. */
const gableOnWall = (kind = 'gable', more: Record<string, unknown> = {}): LabScene => ({ parts: [part('wall_render', [0, 1.2, 0], UP), part(kind, [0, 2.8, 0], I, more)],
  links: [link(0, -1, [0, 0, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.14), link(1, 0, [0, 2.4, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.14)] });
const platesOf = (c: Converted, i: number) => c.parts[i].plates.map((id) => c.model!.plates!.find((p) => p.id === id)!);
const placeOf = (c: Converted, id: string) => c.model!.nodes.find((n) => n.id === id)!.at;
/** The area of a plate, from its corners (it lies in a plane square to X here, or wherever: half the cross product of its diagonals). */
const areaOfPlate = (c: Converted, p: PlateDef) => { const [a, b, d, e] = p.nodes.map((id) => placeOf(c, id)), u = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], v = [e[0] - b[0], e[1] - b[1], e[2] - b[2]];
  return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; };
test('a gable standing on a wall is cut into plates from its middle to the middles of its sides, and meets the wall at the wall\'s own nodes', () => {
  const c = fromLab(gableOnWall(), LAB), k = weightCase(c), gable = platesOf(c, 1), wall = platesOf(c, 0);
  assert.equal(c.parts[0].role, 'plate'); assert.equal(c.parts[1].role, 'plate'); assert.equal(c.report.plates, 2); assert.equal(c.report.panels, 0); assert.equal(c.report.timber, 2);
  // three pieces, one at each corner, each cut m by m
  const m = Math.sqrt(gable.length / 3); assert.ok(Number.isInteger(m) && m >= 4, `${gable.length} plates`);
  // every node of it is in its plane and inside its outline: foot at 2.4 m from z = -2.4 to 2.4, top at 3.6 m
  const ids = [...new Set(gable.flatMap((p) => p.nodes))];
  for (const id of ids) { const [x, y, z] = placeOf(c, id); assert.ok(Math.abs(x) < 1e-12 && y >= 2.4 - 1e-9 && Math.abs(z) <= 2 * (3.6 - y) + 1e-9, `node at ${[x, y, z]}`); }
  for (const corner of [[0, 2.4, -2.4], [0, 2.4, 2.4], [0, 3.6, 0]]) assert.ok(ids.some((id) => dist(placeOf(c, id), corner) < 1e-9), `a node at its corner ${corner}`);
  close(gable.reduce((t, p) => t + areaOfPlate(c, p), 0), 4.8 * 1.2 / 2, 1e-12, 'the plates cover the triangle');
  for (const p of gable) assert.ok(dist(placeOf(c, p.nodes[0]), placeOf(c, p.nodes[1])) <= 0.75 + 1e-9, 'no plate longer than the mesh size');
  // it weighs what the lab says, spread over its plates
  close(gable.reduce((t, p) => t + p.material.density! * p.thickness * areaOfPlate(c, p) * g, 0), weigh('gable', 0.14), 1e-12, 'weight of its plates');
  assert.ok(gable.every((p) => Math.abs(p.thickness - 0.14) < 1e-12 && p.bendingThickness === undefined));
  // along the wall's top (both ends of that fixing and the cut between its two halves) the two share their nodes: no links
  const wallIds = new Set(wall.flatMap((p) => p.nodes));
  for (const z of [-0.6, 0, 0.6]) { const id = ids.find((q) => dist(placeOf(c, q), [0, 2.4, z]) < 1e-9); assert.ok(id && wallIds.has(id), `the wall's node at z = ${z} is the gable's too`); }
  assert.equal(links(c).length, 0); assert.equal(ids.filter((id) => wallIds.has(id)).length, 3);
  // the ground carries both, through the wall
  close(up(k), weigh('wall_render', 2.4) + weigh('gable', 0.14), 1e-9, 'the ground carries the wall and the gable'); close(c.report.weight.structure, weigh('wall_render', 2.4) + weigh('gable', 0.14), 1e-12, 'both are structure'); assert.equal(c.report.weight.carried, 0);
  // its top comes straight down: the wall is under its middle
  const top = moved(c.model!, k, [0, 3.6, 0]); assert.ok(top[1] < 0 && Math.abs(top[2]) < 1e-6 * Math.abs(top[1]) && Math.abs(top[0]) < 1e-6 * Math.abs(top[1]), `the top moves ${top.slice(0, 3)}`);
  // and its overhanging ends droop: lower than its middle
  assert.ok(moved(c.model!, k, [0, 2.4, 2.4])[1] < top[1] && moved(c.model!, k, [0, 2.4, -2.4])[1] < top[1]);
});
test('every node of a gable along its foot is joined to the wall under it, however fine the mesh: none is left loose between two joints', () => {
  for (const mesh of [0.75, 0.3, 0.2, 0.1]) {
    const c = fromLab(gableOnWall(), LAB, { mesh }), on = c.model!.nodes.filter((n) => Math.abs(n.at[1] - 2.4) < 1e-9 && Math.abs(n.at[2]) < 0.6 + 1e-9), parts = (id: string) => [0, 1].filter((i) => platesOf(c, i).some((q) => q.nodes.includes(id)));      // the gable is wider than the wall: only where the wall is under it
    assert.ok(on.length >= 3 && links(c).length === 0, `mesh ${mesh}: ${on.length} nodes on the seam, ${links(c).length} links`);
    for (const n of on) assert.equal(parts(n.id).length, 2, `mesh ${mesh}: the node at z = ${n.at[2]} on the seam is in parts ${parts(n.id)}`);
  }
});
test('a timber gable is cross-laminated like the walls, its outer boards upright; a glass one is glass', () => {
  const c = fromLab(gableOnWall(), LAB), first = platesOf(c, 1)[0];
  assert.deepEqual(first.layers!.map((l) => Math.round(l.thickness * 1e6) / 1e3), [40, 20, 20, 20, 40]); assert.deepEqual(first.along!.map(r9), [0, 1, 0]);
  assert.ok(platesOf(c, 1).every((p) => p.layers && p.along));
  for (const kind of ['gable_clad', 'gable_brick']) assert.equal(fromLab(gableOnWall(kind), LAB).report.timber, 2, kind);
  const glass = fromLab(gableOnWall('gable_glass'), LAB), pane = platesOf(glass, 1)[0];
  assert.equal(glass.parts[1].role, 'plate'); assert.equal(pane.layers, undefined); assert.equal(pane.along, undefined); close(pane.thickness, 0.006, 1e-12, 'a 6 mm pane'); assert.equal(pane.material.nu, poisson('glass')); assert.equal(glass.report.timber, 1);
});
test('the same wall and gable turned a third of the way round and stood somewhere else move the same, turned with them', () => {
  const turn = 2 * Math.PI / 3, co = Math.cos(turn), si = Math.sin(turn), put = (p: Vec3): Vec3 => [3 + co * p[0] + si * p[2], p[1], -2 - si * p[0] + co * p[2]], about_y = about([0, 1, 0], turn);
  const flat = fromLab(gableOnWall(), LAB), there = fromLab({ parts: [part('wall_render', put([0, 1.2, 0]), times(about_y, UP)), part('gable', put([0, 2.8, 0]), about_y)],
    links: [link(0, -1, put([0, 0, 0]), [0, -1, 0], [si, 0, co], 1.2, 0.14), link(1, 0, put([0, 2.4, 0]), [0, -1, 0], [si, 0, co], 1.2, 0.14)] }, LAB);
  assert.equal(there.parts[1].plates.length, flat.parts[1].plates.length);
  const ka = weightCase(flat), kb = weightCase(there);
  for (const p of [[0, 3.6, 0], [0, 2.4, 2.4], [0, 2.4, -2.4], [0, 2.4, 0.6]] as Vec3[]) { const a = moved(flat.model!, ka, p), b = moved(there.model!, kb, put(p));
    close(b[1], a[1], 1e-8, `down at ${p}`); assert.ok(Math.abs(si * b[0] + co * b[2] - a[2]) <= 1e-8 * Math.abs(a[1]), `along the wall at ${p}`); assert.ok(Math.abs(co * b[0] - si * b[2] - a[0]) <= 1e-8 * Math.abs(a[1]), `out of its plane at ${p}`); }
  assert.deepEqual(platesOf(there, 1)[0].along!.map(r9), [0, 1, 0]);
});
test('a gable made wider and taller is cut to its new outline', () => {
  const c = fromLab(gableOnWall('gable', { scale: [1.5, 1.25] }), LAB), gable = platesOf(c, 1), ids = [...new Set(gable.flatMap((p) => p.nodes))];
  // 1.8 m high and 6 m wide about the same middle: its foot 0.6 m below where it was, so it no longer sits on the wall's top but the fixing is still there
  close(gable.reduce((t, p) => t + areaOfPlate(c, p), 0), 6 * 1.8 / 2, 1e-12, 'area');
  for (const corner of [[0, 2.8 - 0.6, -3], [0, 2.8 - 0.6, 3], [0, 2.8 + 1.2, 0]]) assert.ok(ids.some((id) => dist(placeOf(c, id), corner) < 1e-9), `a corner at ${corner}`);
  close(up(weightCase(c)), weigh('wall_render', 2.4) + 1.5 * 1.25 * weigh('gable', 0.14), 1e-9, 'and weighs in proportion');
});
test('a roof panel lying on a gable\'s slope is joined to it along the slope: the gable\'s nodes on its edge, the roof\'s on its own middle, a short link between', () => {
  // the slope from (y 2.4, z 2.4) up to (3.6, 0) is at 26.6 degrees; a roof panel 160 mm thick lies on it, running along X, its underside on the gable's sloping edge
  const slope = Math.atan2(1.2, 2.4), nrm: Vec3 = [0, Math.cos(slope), Math.sin(slope)], mid: Vec3 = [0, 3, 1.2], on = (d: number): Vec3 => [mid[0], mid[1] + nrm[1] * d, mid[2] + nrm[2] * d];
  const s = gableOnWall(); s.parts.push(part('roof_panel', [1.5, ...on(0.08).slice(1)] as Vec3, about([1, 0, 0], slope), { L: 3.4 }));
  s.links.push(link(2, 1, mid, [0, -nrm[1], -nrm[2]], [0, -Math.sin(slope), Math.cos(slope)], 1.2, 0.14));
  const c = fromLab(s, LAB), k = weightCase(c);
  assert.equal(c.parts[2].role, 'plate'); assert.equal(c.report.plates, 3);
  const made = links(c), gableIds = new Set(platesOf(c, 1).flatMap((p) => p.nodes)), roofIds = new Set(platesOf(c, 2).flatMap((p) => p.nodes));
  // the fixing is 1.2 m long: joined at its two ends and half way, and at every other node the gable has on that length of its slope
  const under = [...gableIds].map((id) => placeOf(c, id)).filter((q) => Math.abs(q[0]) < 1e-9 && Math.abs(q[2] - 2 * (3.6 - q[1])) < 1e-9 && dist(q, mid) <= 0.6 + 1e-9);
  assert.ok(made.length >= 3 && made.length === under.length, `${made.length} links for ${under.length} nodes of the gable under the fixing`);
  for (const q of [-0.6, 0, 0.6]) assert.ok(under.some((at) => dist(at, [0, mid[1] - Math.sin(slope) * q, mid[2] + Math.cos(slope) * q]) < 1e-9), `a node of the gable ${q} m along the fixing`);
  for (const l of made) { const a = placeOf(c, l.from), b = placeOf(c, l.to), [lo, hi] = gableIds.has(l.from) ? [a, b] : [b, a];
    assert.ok((gableIds.has(l.from) && roofIds.has(l.to)) || (gableIds.has(l.to) && roofIds.has(l.from)), 'one end on each');
    close(dist(a, b), 0.08, 1e-9, 'half the roof panel\'s thickness'); assert.ok(Math.abs(lo[2] - 2 * (3.6 - lo[1])) < 1e-9 && Math.abs(lo[0]) < 1e-9, `the gable's end is on its sloping edge: ${lo}`);
    assert.ok(Math.abs((hi[1] - lo[1]) * nrm[2] - (hi[2] - lo[2]) * nrm[1]) < 1e-9, 'the link is square to the slope'); }
  close(up(k), weigh('wall_render', 2.4) + weigh('gable', 0.14) + weigh('roof_panel', 3.4), 1e-9, 'the ground carries all three');
});
test('only panels are cut into plates: a tiled roof panel stood on end on the ground is something lying on the ground, however tall', () => {
  // tiles on a timber panel, 3 m long: the lab has it as cladding, not structure. Stood up it is as tall and flat as a wall panel
  const c = fromLab({ parts: [part('roof_tiles', [0, 1.5, 0], UP), part('post', [0, 3.5, 0], UP, { L: 1 })], links: [link(0, -1, [0, 0, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.16), link(1, 0, [0, 3, 0], [0, -1, 0], [0, 0, 1], 0.1, 0.1)] }, LAB);
  assert.equal(c.parts[0].role, 'foundation'); assert.equal(c.report.plates, 0); assert.equal(c.report.foundations, 1);
  assert.equal(c.parts[1].role, 'frame', 'and what stands on it is held there');
});
test('a gable that is not the same both ways is cut the right way round', () => {
  // its top above its left-hand end (z = -2.4) instead of its middle
  const c = fromLab(gableOnWall(), { ...LAB, MEMBERS: { ...LAB.MEMBERS, gable: { ...LAB.MEMBERS.gable, section: { ...LAB.MEMBERS.gable.section, outer: [[0.8, -2.4], [-0.4, 2.4], [-0.4, -2.4]] } } } } as typeof LAB);
  const ids = [...new Set(platesOf(c, 1).flatMap((p) => p.nodes))], top = ids.map((id) => placeOf(c, id)).reduce((a, b) => (b[1] > a[1] ? b : a));
  assert.deepEqual(top.map(r9), [0, 3.6, -2.4]);
  for (const id of ids) { const [, y, z] = placeOf(c, id); assert.ok(z >= -2.4 - 1e-9 && z <= 2.4 - 4 * (y - 2.4) + 1e-9, `node at y ${y}, z ${z} is inside`); }
});
test('two things fixed at one corner of a gable are joined to each other there, and a weight on it is shared among the corners of the plate it is on', () => {
  // a post standing on its top, and a second post fixed to its face 100 mm below the top: both at the top node
  const s = postOnGable(); s.parts.push(part('post', [0.57, 3.5, 0], I, { L: 1 })); s.links.push(link(3, 1, [0.07, 3.5, 0], [-1, 0, 0], [0, 0, 1], 0.1, 0.1));
  const c = fromLab(s, LAB), ends = [2, 3].map((i) => c.model!.members.find((m) => m.id === c.parts[i].members[0].id)!.from);
  assert.equal(c.parts[3].role, 'frame'); assert.equal(ends[0], ends[1], 'one node for both'); assert.deepEqual(placeOf(c, ends[0]).map(r9), [0, 3.6, 0]);
  const fine = fromLab(s, LAB, { mesh: 0.3 }), fineEnds = [2, 3].map((i) => fine.model!.members.find((m) => m.id === fine.parts[i].members[0].id)!.from);
  assert.equal(fineEnds[0], fineEnds[1], 'and cut finer they are still one place: joints of fixings 100 mm apart are one, whatever the mesh');
  close(up(weightCase(c)), weigh('wall_render', 2.4) + weigh('gable', 0.14) + 2 * weigh('post', 1), 1e-9, 'reactions');
  // a block fixed to the face of the gable near its right-hand foot: its weight is shared among the corners of the plate it is fixed to, and acts there
  const t = gableOnWall(); t.parts.push(part('cube300', [0.22, 2.55, 1.8])); t.links.push(link(2, 1, [0.07, 2.55, 1.8], [-1, 0, 0], [0, 0, 1], 0.3, 0.3));
  const d = fromLab(t, LAB), loads = d.model!.cases[0].nodeLoads!, W = 2400 * 0.027 * g, own = new Set(platesOf(d, 1).flatMap((p) => p.nodes));
  assert.ok(loads.length >= 3 && loads.length <= 4, `${loads.length} loads`); assert.ok(loads.every((l) => own.has(l.node) && dist(placeOf(d, l.node), [0, 2.55, 1.8]) < 0.8), 'on the gable, round the block');
  const plate = platesOf(d, 1).find((p) => loads.every((l) => p.nodes.includes(l.node))); assert.ok(plate, 'all on the corners of one plate');
  close(loads.reduce((s2, l) => s2 - l.force![1], 0), W, 1e-12, 'all of it');
  for (const axis of [1, 2]) assert.ok(Math.abs(loads.reduce((s2, l) => s2 - l.force![1] * (placeOf(d, l.node)[axis] - [0, 2.55, 1.8][axis]), 0)) < 1e-9 * W, 'acting where the block is fixed');
});
test('a panel whose outline has a dent or a hole in it stays as weight, and the report says so', () => {
  const shaped = (change: object) => fromLab(gableOnWall(), { ...LAB, MEMBERS: { ...LAB.MEMBERS, gable: { ...LAB.MEMBERS.gable, section: { ...LAB.MEMBERS.gable.section, ...change } } } } as typeof LAB);
  const dented = shaped({ outer: [[0.8, 0], [0, 0.4], [-0.4, 2.4], [-0.4, -2.4]] });        // its right-hand slope pushed in: it should pass z = 1.6 at that height
  const holed = shaped({ holes: [[[0, -0.3], [0, 0.3], [0.3, 0]]] });
  for (const c of [dented, holed]) { assert.equal(c.parts[1].role, 'panel'); assert.equal(c.report.panels, 1); assert.equal(c.report.plates, 1);
    close(c.report.weight.carried, weigh('gable', 0.14), 1e-12, 'its weight is on the wall');
    assert.ok(c.report.notes.some((n) => /1 panel is not analysed/.test(n) && /dent or a hole/.test(n)), c.report.notes.join(' | ')); }
  assert.ok(fromLab(gableOnWall(), LAB).report.notes.some((n) => /1 panel is a flat shape that is not a rectangle/.test(n) && /middle of each side/.test(n)));
});

test('a panel held up only by a fitting is not analysed: it is weight, and still reaches the frame', () => {
  // a block fixed to the side of the beam, and a timber panel lying on the block
  const s = beamScene(); s.parts.push(part('cube300', [0, 1, 0.2]), part('clt', [0, 1.2, 0.2])); s.links.push(link(1, 0, [0, 1, 0.05], [0, 0, -1], [1, 0, 0], 0.3, 0.2), link(2, 1, [0, 1.15, 0.2], [0, -1, 0], [1, 0, 0], 0.3, 0.3));
  const c = fromLab(s, LAB);
  assert.equal(c.parts[2].role, 'panel'); assert.equal(c.report.plates, 0);
  close(c.report.weight.carried, 2400 * 0.027 * g + weigh('clt', 3), 1e-12, 'block and panel'); close(up(weightCase(c)), w * L + 2400 * 0.027 * g + weigh('clt', 3), 1e-9, 'reactions');
  assert.ok(c.report.notes.some((n) => /held up by nothing that is analysed/.test(n)));
});
test('a panel lying low on the ground is a foundation; the same panel stood up on the ground is a wall', () => {
  const lying = fromLab({ parts: [part('clt', [0, 0.05, 0]), part('shs', [0.5, 1.6, 0.3], UP)], links: [link(0, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 3, 1.2), link(1, 0, [0.5, 0.1, 0.3])] }, LAB);
  assert.equal(lying.parts[0].role, 'foundation'); assert.equal(lying.report.plates, 0); assert.equal(lying.model!.supports.length, 1);
  close(lying.report.weight.toGround, weigh('clt', 3), 1e-12, 'it weighs on the ground');
  const stood = fromLab({ parts: [part('clt', [0, 1.5, 0], UP)], links: [link(0, -1, [0, 0, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.1)] }, LAB);
  assert.equal(stood.parts[0].role, 'plate');
  // 600 mm is the line: a panel on edge that tall is still a foundation course, a little taller and it is a wall
  const onEdge = (tall: number) => fromLab({ parts: [part('clt', [0, tall / 2, 0], about([1, 0, 0], Math.PI / 2), { scale: [1, tall / 1.2] })], links: [link(0, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 3, 0.1)] }, LAB).parts[0].role;
  assert.equal(onEdge(0.6), 'foundation'); assert.equal(onEdge(0.66), 'plate');
});
test('a wall standing on a slab that lies on the ground is held along its foot', () => {
  const c = fromLab({ parts: [part('floor_slab', [0, 0.1, 0]), part('wall_render', [0, 1.4, 0], UP)], links: [link(0, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 4, 2.7), link(1, 0, [0, 0.2, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.14)] }, LAB), k = weightCase(c);
  assert.equal(c.report.foundations, 1); assert.equal(c.model!.supports.length, 3);
  assert.deepEqual(c.model!.supports.map((q) => c.model!.nodes.find((n) => n.id === q.node)!.at.map(r9)).sort((a, b) => a[2] - b[2]), [[0, 0.2, -0.6], [0, 0.2, 0], [0, 0.2, 0.6]]);
  close(up(k), weigh('wall_render', 2.4), 1e-9, 'reaction');
});
test('a post fixed to the side of a block is not tied through it to the beam the block sits on: only what is on the far side counts', () => {
  const onTop = beamScene(), onSide = beamScene();
  onTop.parts.push(part('cube300', [0, 1.25, 0]), part('post', [0, 1.9, 0], UP, { L: 1 })); onTop.links.push(link(1, 0, [0, 1.1, 0], [0, -1, 0], [1, 0, 0], 0.3, 0.1), link(2, 1, [0, 1.4, 0], [0, -1, 0], [1, 0, 0], 0.1, 0.1));
  onSide.parts.push(part('cube300', [0, 1.25, 0]), part('post', [0.2, 1.25, 0], UP, { L: 0.3 })); onSide.links.push(link(1, 0, [0, 1.1, 0], [0, -1, 0], [1, 0, 0], 0.3, 0.1), link(2, 1, [0.15, 1.25, 0], [-1, 0, 0], [0, 1, 0], 0.3, 0.1));
  assert.equal(fromLab(onTop, LAB).parts[2].role, 'frame'); assert.equal(fromLab(onSide, LAB).parts[2].role, 'not-held');
});

test('two floor panels side by side in one plane, fixed along the edge they share, share their nodes there', () => {
  const s = floorOnBeams(); s.parts[2] = part('clt', [1.5, 1.15, -0.6]); s.parts.push(part('clt', [1.5, 1.15, 0.6]));
  s.links = [...[0.25, 2.75].flatMap((x, i) => [link(i, -1, [x, 0.9, 1.5]), link(i, -1, [x, 0.9, -1.5]), link(2, i, [x, 1.1, -0.6], [0, -1, 0], [0, 0, 1], 1.2, 0.1), link(3, i, [x, 1.1, 0.6], [0, -1, 0], [0, 0, 1], 1.2, 0.1)]), link(2, 3, [1.5, 1.15, 0], [0, 0, 1], [1, 0, 0], 3, 0.1)];
  const c = fromLab(s, LAB), k = weightCase(c);
  assert.equal(links(c).length, 0);
  // the fixing between them, 3 m long, is joined at its two ends and at the cuts between its four lengths; and where each panel sits on a
  // beam it is joined along that too, as far as the edge they share. All along that edge the two panels have the same nodes
  for (const x of [0, 0.25, 0.75, 1.5, 2.25, 2.75, 3]) { const here = c.model!.nodes.filter((n) => dist(n.at, [x, 1.15, 0]) < 1e-6); assert.equal(here.length, 1, `one node at ${x}`); assert.equal(new Set(c.model!.plates!.filter((p) => p.nodes.includes(here[0].id)).map((p) => p.id.split('.')[0])).size, 2, 'that both panels use'); }
  assert.equal(c.model!.nodes.filter((n) => Math.abs(n.at[2]) < 1e-6 && Math.abs(n.at[1] - 1.15) < 1e-6).length, 7, 'and no others on that edge');
  close(up(k), 2 * w * 3 + 2 * weigh('clt', 3), 1e-9, 'all of the weight');
});
test('a floor lying on thin packers on top of a wall: the wall is carried up through the packers to the middle of the floor, as if the floor lay on it', () => {
  // the floor on two walls again, lifted 22 mm on an iron disc over each wall
  const s = floorOnWalls(); (s.parts[2].pos as Vec3)[1] += 0.022;
  s.links = s.links.slice(0, 2);
  for (const [i, x] of [0.07, 2.93].entries()) { s.parts.push(part('plate20', [x, 2.411, 0])); s.links.push(link(3 + i, i, [x, 2.4, 0], [0, -1, 0], [0, 0, 1], 0.4, 0.14), link(2, 3 + i, [x, 2.422, 0], [0, -1, 0], [0, 0, 1], 0.4, 0.14)); }
  const c = fromLab(s, LAB), k = weightCase(c);
  assert.equal(c.report.plates, 3); assert.equal(links(c).length, 0);
  // each packer is 400 mm long: wall and floor are joined at both ends of it, where their middles cross
  for (const x of [0.07, 2.93]) for (const z of [-0.2, 0.2]) { const here = c.model!.nodes.filter((n) => dist(n.at, [x, 2.472, z]) < 1e-6); assert.equal(here.length, 1, 'one node where wall and floor cross'); assert.equal(new Set(c.model!.plates!.filter((p) => p.nodes.includes(here[0].id)).map((p) => p.id.split('.')[0])).size, 2); }
  close(up(k), 2 * weigh('wall_render', 2.4) + weigh('clt', 3) + 2 * LAB.SOLIDS.plate20.density * 0.4 * 0.022 * 0.4 * Math.PI / 4 * g, 1e-9, 'all of the weight, the packers\' too (they are discs)');
});
test('a floor panel that heat has left half as stiff is analysed half as stiff, and the report says so', () => {
  const s = floorOnWalls(); (s.parts[2] as { k: { s: number; e: number } }).k = { s: 1, e: 0.5 };
  const c = fromLab(s, LAB), k = weightCase(c), cold = fromLab(floorOnWalls(), LAB), E = (i: number, which: Converted) => which.model!.plates!.find((p) => p.id === which.parts[i].plates[0])!.material;
  close(E(2, c).E, E(2, cold).E / 2, 1e-12, 'E of the floor'); close(E(2, c).G, E(2, cold).G / 2, 1e-12, 'G of the floor'); assert.equal(E(0, c).E, E(0, cold).E, 'the walls are as they were');
  const sag = (which: Converted, kk: CaseResult) => -moved(which.model!, kk, [1.5, 2.45, 0])[1];
  assert.ok(sag(c, k) > 1.5 * sag(cold, weightCase(cold)) && sag(c, k) < 2 * sag(cold, weightCase(cold)), 'it sags well over half as far again, and not quite twice as far: the walls it sits on have not changed');
  assert.ok(c.report.notes.some((n) => /1 part has lost stiffness to heat/.test(n)), c.report.notes.join(' | '));
});
test('a beam lying along the top of a wall is joined to it at points along the wall, not only at its middle', () => {
  const s = wallOnGround(); s.parts.push(part('ipe200', [0, 2.5, 0], about([0, 1, 0], Math.PI / 2), { L: 1.2 })); s.links.push(link(1, 0, [0, 2.4, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.1));
  const c = fromLab(s, LAB);
  assert.deepEqual(c.parts[1].members.map((m) => [m.from, m.to].map(r9)), [[0, 0.6], [0.6, 1.2]], 'at both its ends and half way');
  close(up(weightCase(c)), weigh('wall_render', 2.4) + w * 1.2, 1e-9, 'weight');
});
/** Short posts sticking out of the face of a wall, each at [height, distance along the wall]. */
const postsAt = (places: [number, number][], foot = 1.2): LabScene => { const s = wallOnGround(); s.links[0].len = foot;      // foot: how much of the wall's foot, about its middle, is fixed to the ground
  for (const [y, z] of places) { s.parts.push(part('shs', [0.32, y, z], I, { L: 0.5 })); s.links.push(link(s.parts.length - 1, 0, [0.07, y, z], [-1, 0, 0], [0, 0, 1], 0.1, 0.1)); }
  return s; };
/** For each post: the place of the node it is joined to, and its arm from there. */
const joinedAt = (c: Converted) => c.parts.slice(1).map((p) => { const m = c.model!.members.find((q) => q.id === p.members[0].id)!; return [c.model!.nodes.find((n) => n.id === m.from)!.at.map(r9), m.offset!.from!.map(r9)]; });
const linesAlong = (c: Converted) => [...new Set(c.model!.plates!.flatMap((p) => p.nodes).map((id) => r9(c.model!.nodes.find((n) => n.id === id)!.at[2])))].sort((a, b) => a - b);
test('where several joints share a line of a panel\'s grid, the line goes where most of them are', () => {
  // one post 50 mm one side of the middle of the wall, two (one above the other) 50 mm the other side
  const c = fromLab(postsAt([[1.2, -0.05], [0.6, 0.05], [1.8, 0.05]]), LAB);
  assert.deepEqual(joinedAt(c), [[[0, 1.2, 0.05], [0.07, 0, -0.1]], [[0, 0.6, 0.05], [0.07, 0, 0]], [[0, 1.8, 0.05], [0.07, 0, 0]]]);
  assert.deepEqual(linesAlong(c), [-0.6, 0.05, 0.6], 'and the middle of the wall\'s foot, 50 mm away, is held on that line too');
});
test('a joint near the far edge of a panel keeps its place, and the panel ends there', () => {
  // posts 100 mm and 20 mm from the edge of the wall at z = 0.6: one line for both, at the one nearer the edge. (The wall is fixed to
  // the ground over the middle 600 mm of its foot only, so nothing else is joined at that edge.)
  const c = fromLab(postsAt([[1.2, 0.5], [0.6, 0.58]], 0.6), LAB);
  assert.deepEqual(joinedAt(c), [[[0, 1.2, 0.58], [0.07, 0, -0.08]], [[0, 0.6, 0.58], [0.07, 0, 0]]]);
  assert.deepEqual(linesAlong(c), [-0.6, -0.3, 0.3, 0.58]);
  close(up(weightCase(c)), weigh('wall_render', 2.4) + 2 * weigh('shs', 0.5), 1e-9, 'cut back by 20 mm, the wall still weighs what it weighs');
});
test('a line that would come out within a whisker of the one before is not drawn: its joints go on that one', () => {
  // joints at -0.10, at 0.04 (two) and at 0.06. The first three are within 150 mm and share a line, at 0.04. The fourth is too far from the
  // first to share it, but its own line would be 20 mm from that one
  const c = fromLab(postsAt([[0.6, -0.1], [1.2, 0.04], [1.8, 0.04], [0.9, 0.06]]), LAB);
  assert.deepEqual(linesAlong(c), [-0.6, 0.04, 0.6]);
  assert.deepEqual(joinedAt(c)[3], [[0, 0.9, 0.04], [0.07, 0, 0.02]]);
});
test('a wall standing on a block is tied through it to a beam only if the block bears on the beam right under the wall', () => {
  // a block on the beam, bearing on it over a patch 100 mm wide along its middle; a wall stands on the block, this far to one side of that patch
  const onBlock = (aside: number) => { const s = beamScene(); s.parts.push(part('cube300', [0, 1.25, aside]), part('wall_render', [0, 2.6, aside], times(about([0, 1, 0], Math.PI / 2), UP)));
    s.links.push(link(1, 0, [0, 1.1, 0], [0, -1, 0], [1, 0, 0], 0.3, 0.1), link(2, 1, [0, 1.4, aside], [0, -1, 0], [1, 0, 0], 0.3, 0.14)); return fromLab(s, LAB); };
  const over = onBlock(0.05), aside = onBlock(0.2);
  assert.equal(over.parts[2].role, 'plate'); assert.equal(aside.parts[2].role, 'panel', 'half the thickness of the wall is the reach, not half its width');
  close(aside.report.weight.carried, 2400 * 0.027 * g + weigh('wall_render', 2.4), 1e-12, 'then it is weight on the block, which is weight on the beam');
});
const postOnGable = (): LabScene => ({ parts: [part('wall_render', [0, 1.2, 0], UP), part('gable', [0, 2.8, 0]), part('post', [0, 4.1, 0], UP, { L: 1 })],
  links: [link(0, -1, [0, 0, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.14), link(1, 0, [0, 2.4, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.14), link(2, 1, [0, 3.6, 0], [0, -1, 0], [0, 0, 1], 0.1, 0.1)] });
test('a post standing on top of a gable is held by it: it starts at the node at the gable\'s top, and the ground carries all three', () => {
  const c = fromLab(postOnGable(), LAB), k = weightCase(c);
  assert.equal(c.parts[2].role, 'frame'); assert.equal(c.parts[1].role, 'plate'); assert.equal(c.report.weight.carried, 0);
  const post = c.model!.members.find((m) => m.id === c.parts[2].members[0].id)!, foot = c.model!.nodes.find((n) => n.id === post.from)!;
  assert.deepEqual(foot.at.map(r9), [0, 3.6, 0]); assert.ok(c.parts[1].plates.some((id) => c.model!.plates!.find((p) => p.id === id)!.nodes.includes(foot.id)), 'that node is a corner of the gable\'s plates');
  close(up(k), weigh('wall_render', 2.4) + weigh('gable', 0.14) + weigh('post', 1), 1e-9, 'reactions');
});
test('a post standing on top of a panel that is not analysed is not tied through it to the wall far below: both are weight', () => {
  // the gable with a dent in its outline, which cannot be cut into plates
  const c = fromLab(postOnGable(), { ...LAB, MEMBERS: { ...LAB.MEMBERS, gable: { ...LAB.MEMBERS.gable, section: { ...LAB.MEMBERS.gable.section, outer: [[0.8, 0], [0, 0.4], [-0.4, 2.4], [-0.4, -2.4]] } } } } as typeof LAB);
  assert.equal(c.parts[2].role, 'not-held'); assert.equal(c.parts[1].role, 'panel');
  close(c.report.weight.carried, weigh('gable', 0.14) + weigh('post', 1), 1e-12, 'both weigh on the wall');
});
test('a panel resized until it is nearly as thick as it is wide is no longer a sheet: it is weight', () => {
  const s = beamScene(); s.parts.push(part('clt', [0, 1.6, 0], UP, { L: 1, scale: [1, 0.1] })); s.links.push(link(1, 0, [0, 1.1, 0]));
  const c = fromLab(s, LAB);
  assert.equal(c.parts[1].role, 'panel'); assert.equal(c.report.plates, 0);
  close(c.report.weight.carried, weigh('clt', 1) * 0.1, 1e-12, 'a tenth as wide, a tenth the weight');
});
test('a panel whose section is not the same either side of its middle is cut from edge to edge of what is there', () => {
  // a plank that tapers across its width, from 120 mm thick at one edge to 80 mm at the other: its centroid is 40 mm nearer the thick edge
  const taper = ofOutline([[-0.06, -0.6], [0.06, -0.6], [0.04, 0.6], [-0.04, 0.6]]), middle = 0.6 - 1.2 * (0.12 + 2 * 0.08) / (3 * (0.12 + 0.08));      // where the middle of its width is, from its centroid
  const cat = { ...LAB, MEMBERS: { ...LAB.MEMBERS, clt: { ...LAB.MEMBERS.clt, section: { ...SECTIONS.clt, ...taper, box: [0, middle, 0.06, 0.6] } } } } as typeof LAB;
  // it stands on the ground on the whole of its foot, which is where the plank is: 40 mm off the line of its centroid
  const c = fromLab({ parts: [part('clt', [0, 1.5, 0], UP)], links: [link(0, -1, [0, 0, middle], [0, -1, 0], [0, 0, 1], 1.2, 0.1)] }, cat), z = c.model!.nodes.map((n) => n.at[2]);
  close(middle, 0.04, 1e-12, '40 mm'); close(Math.min(...z), middle - 0.6, 1e-9, 'one edge'); close(Math.max(...z), middle + 0.6, 1e-9, 'the other');
  close(c.model!.plates![0].thickness, 0.1, 1e-9, 'as thick as its material spread over its width');
});
const swapped = (s: LabScene): LabScene => ({ parts: s.parts, links: s.links.map((l) => (l.b < 0 ? l : { ...l, a: l.b, b: l.a, n: [-l.n[0], -l.n[1], -l.n[2]] })) });
test('which of its two parts a fixing names first makes no difference', () => {
  const wallOnSlab = (): LabScene => ({ parts: [part('floor_slab', [0, 0.1, 0]), part('wall_render', [0, 1.4, 0], UP)], links: [link(0, -1, [0, 0, 0], [0, -1, 0], [1, 0, 0], 4, 2.7), link(1, 0, [0, 0.2, 0], [0, -1, 0], [0, 0, 1], 1.2, 0.14)] });
  for (const make of [onPacker, floorOnBeams, floorOnWalls, wallOnSlab, () => onPlank(0)]) {
    const one = fromLab(make(), LAB), other = fromLab(swapped(make()), LAB), k1 = weightCase(one), k2 = weightCase(other), most = (k: CaseResult) => Math.max(...Object.values(k.u).map((u) => Math.hypot(u[0], u[1], u[2])));
    assert.deepEqual(other.parts.map((p) => p.role), one.parts.map((p) => p.role));
    close(other.report.weight.carried + 1, one.report.weight.carried + 1, 1e-12, 'carried'); close(up(k2), up(k1), 1e-9, 'reactions'); close(most(k2), most(k1), 1e-9, 'movement');
    assert.equal(other.model!.nodes.length, one.model!.nodes.length);
  }
});
test('two parts held to the ground at the same joint give one support there, not two', () => {
  // a post with a beam fixed to its foot, both of them fixed to the ground at that spot
  const s: LabScene = { parts: [part('shs', [0, 1.5, 0], UP), part('ipe200', [1.5, 0.1, 0])], links: [link(0, -1, [0, 0, 0]), link(1, -1, [0, 0, 0]), link(1, 0, [0, 0.03, 0], [-1, 0, 0]), link(1, -1, [3, 0, 0])] };
  const c = fromLab(s, LAB);
  assert.equal(c.model!.supports.length, 2); assert.equal(new Set(c.model!.supports.map((q) => q.node)).size, 2);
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
  close(c.report.weight.carried, 2 * 2400 * 0.027 * g, 1e-12, 'both weights');
  close(up(weightCase(c)), w * L + 2 * 2400 * 0.027 * g, 1e-9, 'reactions');
});
test('a stack of weights passes down through itself', () => {
  const s = beamScene();
  s.parts.push(part('cube300', [0, 1.25, 0]), part('cube300', [0, 1.55, 0]));
  s.links.push(link(1, 0, [0, 1.1, 0]), link(2, 1, [0, 1.4, 0]));
  close(fromLab(s, LAB).report.weight.carried, 2 * 2400 * 0.027 * g, 1e-12, 'both');
});
test('a building with nothing to analyse gives no model and says why', () => {
  const c = fromLab({ parts: [part('floor_slab', [0, 0.1, 0]), part('cube300', [0, 0.35, 0])], links: [link(0, -1, [0, 0, 0]), link(1, 0, [0, 0.2, 0])] }, LAB);
  assert.equal(c.model, null); assert.equal(c.report.frame, 0); assert.equal(c.report.plates, 0); assert.equal(c.report.foundations, 1);
  assert.ok(c.report.notes.some((n) => /nothing here to analyse/.test(n)), c.report.notes.join(' | '));
  close(c.report.weight.toGround, (2400 * 4 * 0.2 * 2.7 + 2400 * 0.027) * g, 1e-12, 'and it is still weighed');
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
  // and for plates, a Poisson's ratio: the metals' 0.3, concrete's 0.2, and 0.2 for timber and the like, which have no single one
  for (const key of Object.keys(LAB.MATERIALS)) assert.ok(poisson(key) >= 0 && poisson(key) < 0.5, `${key}: ${poisson(key)}`);
  assert.equal(poisson('s355'), 0.3); assert.equal(poisson('rc'), 0.2); assert.equal(poisson('clt'), 0.2); assert.equal(poisson('timber'), 0.2); assert.equal(poisson('a material nobody has heard of'), 0.3);
});

// ---- the lab's ready-made buildings
const kindsBy = (c: Converted, scene: LabScene, role: string) => { const n: Record<string, number> = {}; c.parts.forEach((p, i) => { if (p.role === role) n[scene.parts[i].kind] = (n[scene.parts[i].kind] ?? 0) + 1; }); return n; };
test('the glass tower: its steel frame, floors and concrete core convert, stand, and carry what the report says they carry', async () => {
  const { scene, mass } = await labScene('tower'), c = fromLab(scene, LAB, { mass }), r = c.report;
  assert.ok(c.model, r.notes.join(' | '));
  assert.deepEqual(kindsBy(c, scene, 'frame'), { heb200: 108, ipe200: 80, shs: 40 });          // every column, beam and corner post
  assert.deepEqual(kindsBy(c, scene, 'plate'), { hollowcore: 48, core_wall: 41 });             // every floor plank and every wall of the core
  assert.deepEqual(kindsBy(c, scene, 'foundation'), { floor_slab: 6 });
  assert.deepEqual(kindsBy(c, scene, 'not-held'), {}); assert.deepEqual(kindsBy(c, scene, 'panel'), {});
  assert.equal(r.loose, 26);
  const total = mass.reduce((s, m) => s + m, 0) * g, of = (kind: string) => scene.parts.reduce((t, p, i) => t + (p.kind === kind ? mass[i] * g : 0), 0);
  close(r.weight.structure + r.weight.carried + r.weight.toGround + r.weight.leftOut, total, 1e-9, 'every kilogram in the building is accounted for');
  close(r.weight.structure, of('heb200') + of('ipe200') + of('shs') + of('hollowcore') + of('core_wall'), 1e-9, 'the structure weighs what its parts weigh');
  assert.ok(c.model.plates!.length > 3000 && c.model.plates!.length < 9000, `${c.model.plates!.length} plates`);
  const s = solve(c.model), k = s.cases.weight;
  assert.ok(k.balance.relative < 1e-9 && k.residual < 1e-9, `balance ${k.balance.relative}, residual ${k.residual}`);
  close(up(k), r.weight.structure + r.weight.carried, 1e-9, 'the supports carry the structure and what is on it');
  // the glazing and fittings hang on the structure; the ground-floor slabs and what stands only on them go straight to the ground
  assert.ok(r.weight.carried > 0.9 * of('curtain_bay') && r.weight.carried < 1.2 * of('curtain_bay'), `${r.weight.carried}`);
  assert.ok(r.weight.toGround >= of('floor_slab') && r.weight.toGround < of('floor_slab') + 0.1 * total, `${r.weight.toGround}`);
  assert.ok((c.model.cases[0].lineLoads ?? []).every((l) => l.w1[1] < 0) && c.model.cases[0].nodeLoads!.every((l) => l.force![1] <= 0), 'nothing is held down: every carried load pushes downwards');
  // nothing absurd: under its own weight the building moves millimetres. With its floors and core in it leans a few millimetres in 37 m (with them left out, the top went 21 mm sideways)
  const most = Math.max(...Object.values(k.u).map((u) => Math.hypot(u[0], u[1], u[2]))), lean = Math.max(...Object.values(k.u).map((u) => Math.hypot(u[0], u[2])));
  assert.ok(most > 1e-3 && most < 0.02, `largest movement ${most} m`);
  assert.ok(lean < 0.01, `largest sideways movement ${lean} m`);
  assert.ok(r.notes.some((n) => /89 floor, wall and roof panels as \d+ plates/.test(n)), r.notes[0]);
});
test('the modern house, all panels: its walls, roof and gables convert and stand, all of them as cross-laminated timber', async () => {
  const { scene, mass } = await labScene('house'), c = fromLab(scene, LAB, { mass }), r = c.report;
  assert.ok(c.model, r.notes.join(' | '));
  assert.deepEqual(kindsBy(c, scene, 'plate'), { wall_render: 19, wall_clad: 3, roof_panel: 6, gable: 2 });
  assert.deepEqual(kindsBy(c, scene, 'panel'), {}); assert.equal(r.frame, 0); assert.equal(r.panels, 0); assert.equal(r.plates, 30); assert.equal(r.timber, 30);
  const total = mass.reduce((s, m) => s + m, 0) * g;
  close(r.weight.structure + r.weight.carried + r.weight.toGround + r.weight.leftOut, total, 1e-9, 'every kilogram is accounted for');
  const k = solve(c.model).cases.weight;
  assert.ok(k.balance.relative < 1e-9 && k.residual < 1e-9, `balance ${k.balance.relative}, residual ${k.residual}`);
  close(up(k), r.weight.structure + r.weight.carried, 1e-9, 'the supports carry the structure and what is on it');
  const most = Math.max(...Object.values(k.u).map((u) => Math.hypot(u[0], u[1], u[2])));
  assert.ok(most > 1e-5 && most < 0.005, `largest movement ${most} m`);
  assert.ok(r.notes.some((n) => /2 panels are flat shapes that are not rectangles \(gables\)/.test(n)), r.notes.join(' | '));
  assert.ok(!r.notes.some((n) => /panels? (is|are) not analysed/.test(n)), 'no panel is left out');
});

test('a mesh size that is not above nought is refused, not tried', () => {
  for (const mesh of [0, -0.5, NaN, Infinity]) assert.throws(() => fromLab(wallOnGround(), LAB, { mesh }), /mesh size has to be a length above nought/, `mesh ${mesh}`);
  assert.doesNotThrow(() => fromLab(wallOnGround(), LAB, { mesh: 0.3 }));
});
