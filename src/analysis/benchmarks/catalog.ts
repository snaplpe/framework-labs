// The problems the Analysis engine is checked against. Each has a known answer from a formula that can be found in any
// structures textbook (the formula is written out next to it), and the tolerance the engine has to meet.
//
// The formulas are worked out here from the same inputs the model is built from, so a benchmark cannot pass by both sides
// sharing a typo. Numbers are chosen awkward on purpose (no lengths of 1, no round stiffnesses).
//
// Signs follow CONVENTIONS.md: Y is up, loads act along -Y, sagging Mz is positive.

import type { LoadCase, Material, MemberDef, Model, NodeDef, Section, Solution, Station, SupportDef, Vec3 } from '../model.ts';
import { stationAt } from '../results.ts';

export interface Check {
  what: string;
  expected: number;
  tol: number;                 // allowed error as a share of `expected` (or of `scale` where the answer is nought)
  scale?: number;
  get: (s: Solution) => number;
}
export interface Benchmark { id: string; title: string; source: string; model: Model; checks: Check[] }

// ---- what the benchmarks are built from

export const STEEL: Material = { name: 'steel', E: 200e9, G: 200e9 / 2.6, density: 7850 };
export const TIMBER: Material = { name: 'softwood', E: 11e9, G: 0.69e9, density: 450 };
/** A rolled steel I-section of about 200 mm (no shear areas: bending without shear deformation). */
export const I200: Section = { name: 'I 200', A: 28.5e-4, Iz: 1943e-8, Iy: 142e-8, J: 6.98e-8 };
/** A 50 x 300 timber joist on edge, with shear areas (5/6 of the area). */
export const JOIST: Section = { name: '50 x 300', A: 0.015, Iz: 0.05 * 0.3 ** 3 / 12, Iy: 0.3 * 0.05 ** 3 / 12, J: 1.12e-5, Asy: 0.0125, Asz: 0.0125 };
/** A round steel tube 114.3 x 5: the same stiffness whichever way it is turned. */
export const TUBE: Section = (() => { const ro = 0.05715, ri = ro - 0.005, I = Math.PI / 4 * (ro ** 4 - ri ** 4); return { name: 'CHS 114.3 x 5', A: Math.PI * (ro * ro - ri * ri), Iz: I, Iy: I, J: 2 * I }; })();
/** The same section made so stiff along its length that shortening plays no part (for formulas that leave it out). */
const noShortening = (s: Section): Section => ({ ...s, A: s.A * 1e6 });

const EXACT = 1e-9;            // the method gives the textbook answer exactly: only rounding is left
const NEAR = 1e-6;             // the textbook formula leaves out shortening of the members, the model makes it a million times stiffer

const C = 'load';
const n = (id: string, x: number, y: number, z = 0): NodeDef => ({ id, at: [x, y, z] });
const m = (id: string, from: string, to: string, material: Material, section: Section, more: Partial<MemberDef> = {}): MemberDef => ({ id, from, to, material, section, ...more });
/** Keeps a node in the X-Y plane, for problems that are drawn flat. */
const flat = (...ids: string[]): SupportDef[] => ids.map((node) => ({ node, fix: ['uz', 'rx', 'ry'] }));
const pin = (node: string): SupportDef => ({ node, fix: ['ux', 'uy'] });
const roller = (node: string): SupportDef => ({ node, fix: ['uy'] });
const fixed = (node: string): SupportDef => ({ node, fix: 'fixed' });
const model = (nodes: NodeDef[], members: MemberDef[], supports: SupportDef[], load: Omit<LoadCase, 'id'>): Model => ({ nodes, members, supports, cases: [{ id: C, ...load }] });

const u = (node: string, i: number) => (s: Solution) => s.cases[C].u[node][i];
const R = (node: string, i: number) => (s: Solution) => s.cases[C].reactions[node][i];
const at = (member: string, x: number, pick: (st: Station) => number) => (s: Solution) => pick(stationAt(s.cases[C], member, x));
const check = (what: string, expected: number, get: (s: Solution) => number, tol = EXACT, scale?: number): Check => ({ what, expected, tol, scale, get });
const DOWN = (v: number): Vec3 => [0, -v, 0];

/** One beam along X from node A to node B. */
const beam = (L: number, mat: Material, sec: Section, supports: SupportDef[], load: Omit<LoadCase, 'id'>): Model =>
  model([n('A', 0, 0), n('B', L, 0)], [m('AB', 'A', 'B', mat, sec)], [...supports, ...flat('A', 'B')], load);

export const BENCHMARKS: Benchmark[] = [];
const add = (b: Benchmark) => { BENCHMARKS.push(b); };

// ---- single beams

{ const L = 2.7, P = 12e3, EI = STEEL.E * I200.Iz;
  add({ id: 'B01', title: 'Cantilever, point load at the tip', source: 'tip deflection PL³/3EI, tip slope PL²/2EI, fixing moment PL',
    model: beam(L, STEEL, I200, [fixed('A')], { nodeLoads: [{ node: 'B', force: DOWN(P) }] }),
    checks: [
      check('tip deflection', -P * L ** 3 / (3 * EI), u('B', 1)),
      check('tip slope', -P * L ** 2 / (2 * EI), u('B', 5)),
      check('reaction, vertical', P, R('A', 1)),
      check('reaction, moment', P * L, R('A', 5)),
      check('bending moment at the fixing', -P * L, at('AB', 0, (t) => t.Mz)),
      check('bending moment at a third', -P * L * 2 / 3, at('AB', L / 3, (t) => t.Mz)),
      check('shear', -P, at('AB', L / 2, (t) => t.Vy)),
      check('deflection at mid-length', -P * (L / 2) ** 2 * (3 * L - L / 2) / (6 * EI), at('AB', L / 2, (t) => t.u[1])),
    ] }); }

{ const L = 3.4, w = 4.5e3, EI = STEEL.E * I200.Iz;
  add({ id: 'B02', title: 'Cantilever, load spread along it', source: 'tip deflection wL⁴/8EI, fixing moment wL²/2, mid-length deflection 17wL⁴/384EI',
    model: beam(L, STEEL, I200, [fixed('A')], { lineLoads: [{ member: 'AB', w1: DOWN(w) }] }),
    checks: [
      check('tip deflection', -w * L ** 4 / (8 * EI), u('B', 1)),
      check('tip slope', -w * L ** 3 / (6 * EI), u('B', 5)),
      check('reaction, vertical', w * L, R('A', 1)),
      check('bending moment at the fixing', -w * L * L / 2, at('AB', 0, (t) => t.Mz)),
      check('deflection at mid-length', -17 * w * L ** 4 / (384 * EI), at('AB', L / 2, (t) => t.u[1])),
      check('shear at mid-length', -w * L / 2, at('AB', L / 2, (t) => t.Vy)),
    ] }); }

{ const L = 5.2, P = 18e3, EI = STEEL.E * I200.Iz;
  add({ id: 'B03', title: 'Beam on two supports, point load at mid-span', source: 'mid-span deflection PL³/48EI, moment PL/4, end slope PL²/16EI',
    model: beam(L, STEEL, I200, [pin('A'), roller('B')], { pointLoads: [{ member: 'AB', a: L / 2, force: DOWN(P) }] }),
    checks: [
      check('mid-span deflection', -P * L ** 3 / (48 * EI), at('AB', L / 2, (t) => t.u[1])),
      check('mid-span moment', P * L / 4, at('AB', L / 2, (t) => t.Mz)),
      check('slope at the left support', -P * L * L / (16 * EI), u('A', 5)),
      check('slope at the right support', P * L * L / (16 * EI), u('B', 5)),
      check('left reaction', P / 2, R('A', 1)),
      check('deflection at a quarter', -11 * P * L ** 3 / (768 * EI), at('AB', L / 4, (t) => t.u[1])),
      check('shear just before the load (and at it)', -P / 2, at('AB', L / 2, (t) => t.Vy)),
      check('shear just after the load', P / 2, at('AB', L / 2 + 1e-9, (t) => t.Vy)),
    ] }); }

{ const L = 6.1, w = 7.2e3, EI = STEEL.E * I200.Iz;
  add({ id: 'B04', title: 'Beam on two supports, load spread along it', source: 'mid-span deflection 5wL⁴/384EI, moment wL²/8, reactions wL/2',
    model: beam(L, STEEL, I200, [pin('A'), roller('B')], { lineLoads: [{ member: 'AB', w1: DOWN(w) }] }),
    checks: [
      check('mid-span deflection', -5 * w * L ** 4 / (384 * EI), at('AB', L / 2, (t) => t.u[1])),
      check('mid-span moment', w * L * L / 8, at('AB', L / 2, (t) => t.Mz)),
      check('left reaction', w * L / 2, R('A', 1)),
      check('right reaction', w * L / 2, R('B', 1)),
      check('shear at the left support', -w * L / 2, at('AB', 0, (t) => t.Vy)),
      check('end slope', -w * L ** 3 / (24 * EI), u('A', 5)),
    ] }); }

{ const L = 4.4, w = 9.1e3, EI = STEEL.E * I200.Iz;
  add({ id: 'B05', title: 'Beam built in at both ends, load spread along it', source: 'mid-span deflection wL⁴/384EI, end moments wL²/12, mid-span moment wL²/24',
    model: beam(L, STEEL, I200, [fixed('A'), fixed('B')], { lineLoads: [{ member: 'AB', w1: DOWN(w) }] }),
    checks: [
      check('mid-span deflection', -w * L ** 4 / (384 * EI), at('AB', L / 2, (t) => t.u[1])),
      check('end moment', -w * L * L / 12, at('AB', 0, (t) => t.Mz)),
      check('mid-span moment', w * L * L / 24, at('AB', L / 2, (t) => t.Mz)),
      check('reaction, moment at the left', w * L * L / 12, R('A', 5)),
    ] }); }

{ const L = 3.9, P = 22e3, a = 1.3, b = L - a, EI = STEEL.E * I200.Iz;
  add({ id: 'B06', title: 'Beam built in at both ends, point load off centre', source: 'end moments Pab²/L² and Pa²b/L², left reaction Pb²(3a+b)/L³, deflection under the load Pa³b³/3EIL³',
    model: beam(L, STEEL, I200, [fixed('A'), fixed('B')], { pointLoads: [{ member: 'AB', a, force: DOWN(P) }] }),
    checks: [
      check('moment at the left end', -P * a * b * b / (L * L), at('AB', 0, (t) => t.Mz)),
      check('moment at the right end', -P * a * a * b / (L * L), at('AB', L, (t) => t.Mz)),
      check('left reaction', P * b * b * (3 * a + b) / L ** 3, R('A', 1)),
      check('deflection under the load', -P * a ** 3 * b ** 3 / (3 * EI * L ** 3), at('AB', a, (t) => t.u[1])),
      check('moment under the load', 2 * P * a * a * b * b / L ** 3, at('AB', a, (t) => t.Mz)),
    ] }); }

{ const L = 5.6, w = 6.4e3, EI = STEEL.E * I200.Iz;
  add({ id: 'B07', title: 'Propped cantilever, load spread along it', source: 'prop reaction 3wL/8, fixing moment wL²/8, largest sagging moment 9wL²/128 at 5L/8, mid-span deflection wL⁴/192EI',
    model: beam(L, STEEL, I200, [fixed('A'), roller('B')], { lineLoads: [{ member: 'AB', w1: DOWN(w) }] }),
    checks: [
      check('prop reaction', 3 * w * L / 8, R('B', 1)),
      check('reaction at the fixing', 5 * w * L / 8, R('A', 1)),
      check('moment at the fixing', -w * L * L / 8, at('AB', 0, (t) => t.Mz)),
      check('largest sagging moment', 9 * w * L * L / 128, at('AB', 5 * L / 8, (t) => t.Mz)),
      check('mid-span deflection', -w * L ** 4 / (192 * EI), at('AB', L / 2, (t) => t.u[1])),
    ] }); }

{ const L = 4.8, P = 15e3, a = 1.7, b = L - a, EI = STEEL.E * I200.Iz;
  add({ id: 'B08', title: 'Beam on two supports, point load off centre', source: 'reactions Pb/L and Pa/L, moment under the load Pab/L, deflection under the load Pa²b²/3EIL',
    model: beam(L, STEEL, I200, [pin('A'), roller('B')], { pointLoads: [{ member: 'AB', a, force: DOWN(P) }] }),
    checks: [
      check('left reaction', P * b / L, R('A', 1)),
      check('right reaction', P * a / L, R('B', 1)),
      check('moment under the load', P * a * b / L, at('AB', a, (t) => t.Mz)),
      check('deflection under the load', -P * a * a * b * b / (3 * EI * L), at('AB', a, (t) => t.u[1])),
      check('slope at the left support', -P * a * b * (L + b) / (6 * EI * L), u('A', 5)),
    ] }); }

{ const L = 5.0, w = 8e3, EI = STEEL.E * I200.Iz, x = L / Math.sqrt(3), defl = (s: number) => -w * s * (7 * L ** 4 - 10 * L * L * s * s + 3 * s ** 4) / (360 * EI * L);
  add({ id: 'B09', title: 'Beam on two supports, load rising in a straight line from nothing', source: 'reactions wL/6 and wL/3, largest moment wL²/9√3 at L/√3, deflection wx(7L⁴−10L²x²+3x⁴)/360EIL',
    model: beam(L, STEEL, I200, [pin('A'), roller('B')], { lineLoads: [{ member: 'AB', w1: [0, 0, 0], w2: DOWN(w) }] }),
    checks: [
      check('left reaction', w * L / 6, R('A', 1)),
      check('right reaction', w * L / 3, R('B', 1)),
      check('largest moment', w * L * L / (9 * Math.sqrt(3)), at('AB', x, (t) => t.Mz)),
      check('mid-span deflection', defl(L / 2), at('AB', L / 2, (t) => t.u[1])),
      check('deflection where it is largest', defl(0.5193 * L), at('AB', 0.5193 * L, (t) => t.u[1])),
    ] }); }

{ const L = 6.4, w = 5.5e3, EI = STEEL.E * I200.Iz;
  add({ id: 'B10', title: 'Beam on two supports, load over its left half only', source: 'reactions 3wL/8 and wL/8, mid-span deflection half of the fully loaded beam: 5wL⁴/768EI',
    model: beam(L, STEEL, I200, [pin('A'), roller('B')], { lineLoads: [{ member: 'AB', a: 0, b: L / 2, w1: DOWN(w) }] }),
    checks: [
      check('left reaction', 3 * w * L / 8, R('A', 1)),
      check('right reaction', w * L / 8, R('B', 1)),
      check('mid-span deflection', -5 * w * L ** 4 / (768 * EI), at('AB', L / 2, (t) => t.u[1])),
      check('mid-span moment', w * L * L / 16, at('AB', L / 2, (t) => t.Mz)),
      check('largest moment', 9 * w * L * L / 128, at('AB', 3 * L / 8, (t) => t.Mz)),
    ] }); }

{ const L = 3.3, w1 = 6e3, w2 = 2.5e3, EI = STEEL.E * I200.Iz;
  add({ id: 'B11', title: 'Cantilever, load falling in a straight line from the fixing to the tip', source: 'tip deflection w₁L⁴/30EI + 11w₂L⁴/120EI, fixing moment w₁L²/6 + w₂L²/3',
    model: beam(L, STEEL, I200, [fixed('A')], { lineLoads: [{ member: 'AB', w1: DOWN(w1), w2: DOWN(w2) }] }),
    checks: [
      check('tip deflection', -(w1 * L ** 4 / (30 * EI) + 11 * w2 * L ** 4 / (120 * EI)), u('B', 1)),
      check('moment at the fixing', -(w1 * L * L / 6 + w2 * L * L / 3), at('AB', 0, (t) => t.Mz)),
      check('reaction, vertical', (w1 + w2) * L / 2, R('A', 1)),
    ] }); }

{ const L = 4.0, M0 = 9e3, EI = STEEL.E * I200.Iz;
  add({ id: 'B12', title: 'Beam on two supports, a moment applied at mid-span', source: 'reactions M/L up and down, no deflection at mid-span, deflection at the quarter point ML²/128EI',
    model: beam(L, STEEL, I200, [pin('A'), roller('B')], { pointLoads: [{ member: 'AB', a: L / 2, moment: [0, 0, M0] }] }),
    checks: [
      check('left reaction', M0 / L, R('A', 1)),
      check('right reaction', -M0 / L, R('B', 1)),
      check('mid-span deflection', 0, at('AB', L / 2, (t) => t.u[1]), EXACT, M0 * L * L / (128 * EI)),
      check('deflection at the left quarter', -M0 * L * L / (128 * EI), at('AB', L / 4, (t) => t.u[1])),
      check('slope at the left support', -M0 * L / (24 * EI), u('A', 5)),
      check('slope at the right support', -M0 * L / (24 * EI), u('B', 5)),
      check('moment just left of the middle', M0 / 2, at('AB', L / 2 - 1e-9, (t) => t.Mz), 1e-8),
      check('moment just right of the middle', -M0 / 2, at('AB', L / 2 + 1e-9, (t) => t.Mz), 1e-8),
    ] }); }

// ---- stretching and twisting

{ const L = 2.2, P = 85e3, T = 1.4e3;
  add({ id: 'B13', title: 'Bar pulled along its length, and twisted', source: 'stretch PL/EA, twist TL/GJ',
    model: model([n('A', 0, 0), n('B', L, 0)], [m('AB', 'A', 'B', STEEL, I200)], [fixed('A')], { nodeLoads: [{ node: 'B', force: [P, 0, 0], moment: [T, 0, 0] }] }),
    checks: [
      check('stretch', P * L / (STEEL.E * I200.A), u('B', 0)),
      check('twist', T * L / (STEEL.G * I200.J), u('B', 3)),
      check('axial force', P, at('AB', L / 2, (t) => t.N)),
      check('torque', T, at('AB', L / 2, (t) => t.T)),
      check('reaction along the bar', -P, R('A', 0)),
    ] }); }

{ const L = 7.5, g = 9.81, rho = STEEL.density!;
  add({ id: 'B14', title: 'Bar hanging under its own weight', source: 'stretch ρgL²/2E, force at the top ρgAL',
    model: model([n('T', 0, L), n('E', 0, 0)], [m('TE', 'T', 'E', STEEL, I200)], [fixed('T')], { gravity: [0, -g, 0] }),
    checks: [
      check('stretch at the free end', -rho * g * L * L / (2 * STEEL.E), u('E', 1)),
      check('force at the top', rho * g * I200.A * L, at('TE', 0, (t) => t.N)),
      check('force at mid-length', rho * g * I200.A * L / 2, at('TE', L / 2, (t) => t.N)),
      check('reaction', rho * g * I200.A * L, R('T', 1)),
      check('stretch at mid-length', -rho * g * (L * L - (L / 2) ** 2) / (2 * STEEL.E), at('TE', L / 2, (t) => t.d[1])),
    ] }); }

// ---- beams that deform in shear as well

{ const L = 1.6, P = 6e3, EI = TIMBER.E * JOIST.Iz, GA = TIMBER.G * JOIST.Asy!;
  add({ id: 'B15', title: 'Short deep timber cantilever (shear deformation counted)', source: 'tip deflection PL³/3EI + PL/GAs',
    model: beam(L, TIMBER, JOIST, [fixed('A')], { nodeLoads: [{ node: 'B', force: DOWN(P) }] }),
    checks: [
      check('tip deflection', -(P * L ** 3 / (3 * EI) + P * L / GA), u('B', 1)),
      check('tip slope', -P * L * L / (2 * EI), u('B', 5)),
      check('deflection at mid-length', -(P * (L / 2) ** 2 * (3 * L - L / 2) / (6 * EI) + P * (L / 2) / GA), at('AB', L / 2, (t) => t.u[1])),
    ] }); }

{ const L = 3.0, w = 3.2e3, EI = TIMBER.E * JOIST.Iz, GA = TIMBER.G * JOIST.Asy!, om = EI / (GA * L * L), omz = TIMBER.E * JOIST.Iy / (TIMBER.G * JOIST.Asz! * L * L);
  add({ id: 'B16', title: 'Timber joist on two supports and as a propped cantilever (shear deformation counted)', source: 'on two supports: mid-span 5wL⁴/384EI + wL²/8GAs. Propped: prop reaction (3wL/8)(1+4Ω)/(1+3Ω) with Ω = EI/GAsL²',
    model: model([n('A', 0, 0), n('B', L, 0), n('C', 0, 0, 2), n('D', L, 0, 2), n('E', 0, 0, 4), n('F', L, 0, 4)], [m('AB', 'A', 'B', TIMBER, JOIST), m('CD', 'C', 'D', TIMBER, JOIST), m('EF', 'E', 'F', TIMBER, JOIST)],
      [pin('A'), roller('B'), fixed('C'), roller('D'), ...flat('A', 'B', 'C', 'D'), fixed('E'), { node: 'F', fix: ['uz'] }],
      { lineLoads: [{ member: 'AB', w1: DOWN(w) }, { member: 'CD', w1: DOWN(w) }, { member: 'EF', w1: [0, 0, w / 4] }] }),
    checks: [
      check('on two supports: mid-span deflection', -(5 * w * L ** 4 / (384 * EI) + w * L * L / (8 * GA)), at('AB', L / 2, (t) => t.u[1])),
      check('on two supports: mid-span moment', w * L * L / 8, at('AB', L / 2, (t) => t.Mz)),
      check('propped: prop reaction', 3 * w * L / 8 * (1 + 4 * om) / (1 + 3 * om), R('D', 1)),
      check('propped: moment at the fixing', 3 * w * L / 8 * (1 + 4 * om) / (1 + 3 * om) * L - w * L * L / 2, at('CD', 0, (t) => t.Mz)),
      check('propped and loaded on its flat: prop reaction', -3 * (w / 4) * L / 8 * (1 + 4 * omz) / (1 + 3 * omz), R('F', 2)),
    ] }); }

// ---- beams over several supports

{ const L = 4.2, w = 6.8e3;
  add({ id: 'B17', title: 'Beam over three supports (two equal spans), load spread along it', source: 'middle reaction 5wL/4, end reactions 3wL/8, moment over the middle support wL²/8, largest span moment 9wL²/128',
    model: model([n('A', 0, 0), n('B', L, 0), n('C', 2 * L, 0)], [m('AB', 'A', 'B', STEEL, I200), m('BC', 'B', 'C', STEEL, I200)],
      [pin('A'), roller('B'), roller('C'), ...flat('A', 'B', 'C')], { lineLoads: [{ member: 'AB', w1: DOWN(w) }, { member: 'BC', w1: DOWN(w) }] }),
    checks: [
      check('middle reaction', 5 * w * L / 4, R('B', 1)),
      check('end reaction', 3 * w * L / 8, R('A', 1)),
      check('moment over the middle support', -w * L * L / 8, at('AB', L, (t) => t.Mz)),
      check('largest span moment', 9 * w * L * L / 128, at('AB', 3 * L / 8, (t) => t.Mz)),
      check('slope over the middle support', 0, u('B', 5), EXACT, w * L ** 3 / (24 * STEEL.E * I200.Iz)),
    ] }); }

{ const L = 3.6, w = 5.9e3;
  add({ id: 'B18', title: 'Beam over four supports (three equal spans), load spread along it', source: 'reactions 0.4wL, 1.1wL, 1.1wL, 0.4wL; moments over the inner supports wL²/10; middle of the centre span wL²/40; end spans 0.08wL² at 0.4L',
    model: model([n('A', 0, 0), n('B', L, 0), n('C', 2 * L, 0), n('D', 3 * L, 0)], [m('AB', 'A', 'B', STEEL, I200), m('BC', 'B', 'C', STEEL, I200), m('CD', 'C', 'D', STEEL, I200)],
      [pin('A'), roller('B'), roller('C'), roller('D'), ...flat('A', 'B', 'C', 'D')], { lineLoads: ['AB', 'BC', 'CD'].map((member) => ({ member, w1: DOWN(w) })) }),
    checks: [
      check('end reaction', 0.4 * w * L, R('A', 1)),
      check('inner reaction', 1.1 * w * L, R('B', 1)),
      check('moment over an inner support', -w * L * L / 10, at('BC', 0, (t) => t.Mz)),
      check('moment at the middle of the centre span', w * L * L / 40, at('BC', L / 2, (t) => t.Mz)),
      check('largest moment in an end span', 0.08 * w * L * L, at('AB', 0.4 * L, (t) => t.Mz)),
    ] }); }

// ---- hinges, springs and supports that sink

{ const L = 5.0, w = 4.1e3, EI = STEEL.E * I200.Iz, h = L / 2;
  add({ id: 'B19', title: 'Beam built in at both ends with a hinge at mid-span', source: 'each half is a cantilever: hinge deflection w(L/2)⁴/8EI, end moments w(L/2)²/2, no moment at the hinge',
    model: model([n('A', 0, 0), n('H', h, 0), n('B', L, 0)], [m('AH', 'A', 'H', STEEL, I200, { release: { to: ['rz'] } }), m('HB', 'H', 'B', STEEL, I200)],
      [fixed('A'), fixed('B'), ...flat('A', 'H', 'B')], { lineLoads: [{ member: 'AH', w1: DOWN(w) }, { member: 'HB', w1: DOWN(w) }] }),
    checks: [
      check('deflection at the hinge', -w * h ** 4 / (8 * EI), u('H', 1)),
      check('moment at the left end', -w * h * h / 2, at('AH', 0, (t) => t.Mz)),
      check('moment at the right end', -w * h * h / 2, at('HB', h, (t) => t.Mz)),
      check('moment at the hinge', 0, at('AH', h, (t) => t.Mz), EXACT, w * h * h / 2),
      check('slope of the left half at the hinge', -w * h ** 3 / (6 * EI), (s) => s.cases[C].members.AH.u.to[5]),
    ] }); }

{ const L = 2.9, P = 7.5e3, k = 4.0e5, EI = STEEL.E * I200.Iz, d = P / (k + 3 * EI / L ** 3);
  add({ id: 'B20', title: 'Cantilever with a spring under its tip', source: 'tip deflection P/(k + 3EI/L³), the spring carries k times that',
    model: beam(L, STEEL, I200, [fixed('A'), { node: 'B', spring: { uy: k } }], { nodeLoads: [{ node: 'B', force: DOWN(P) }] }),
    checks: [
      check('tip deflection', -d, u('B', 1)),
      check('force in the spring', k * d, R('B', 1)),
      check('reaction at the fixing', P - k * d, R('A', 1)),
    ] }); }

{ const L = 4.5, D = 0.012, EI = STEEL.E * I200.Iz;
  add({ id: 'B21', title: 'Beam built in at both ends, one support sinks', source: 'end moments 6EIΔ/L², reactions 12EIΔ/L³',
    model: beam(L, STEEL, I200, [fixed('A'), { node: 'B', fix: 'fixed', settle: { uy: -D } }], {}),
    checks: [
      check('the support has sunk', -D, u('B', 1)),
      check('moment at the left end', -6 * EI * D / (L * L), at('AB', 0, (t) => t.Mz)),
      check('moment at the right end', 6 * EI * D / (L * L), at('AB', L, (t) => t.Mz)),
      check('left reaction', 12 * EI * D / L ** 3, R('A', 1)),
      check('right reaction', -12 * EI * D / L ** 3, R('B', 1)),
      check('deflection at mid-span', -D / 2, at('AB', L / 2, (t) => t.u[1])),
    ] }); }

// ---- trusses

{ const a = 1.7, h = 2.3, P = 40e3, Lb = Math.hypot(a, h), sin = h / Lb, EA = STEEL.E * TUBE.A;
  add({ id: 'B22', title: 'Two-bar truss, load at the apex', source: 'bar force P/2sinθ (compression), apex deflection PL/2EAsin²θ',
    model: model([n('L', -a, 0), n('R', a, 0), n('T', 0, h)], [m('LT', 'L', 'T', STEEL, TUBE, { kind: 'truss' }), m('RT', 'R', 'T', STEEL, TUBE, { kind: 'truss' })],
      [{ node: 'L', fix: 'pinned' }, { node: 'R', fix: 'pinned' }, { node: 'T', fix: ['uz'] }], { nodeLoads: [{ node: 'T', force: DOWN(P) }] }),
    checks: [
      check('bar force', -P / (2 * sin), at('LT', Lb / 2, (t) => t.N)),
      check('apex deflection', -P * Lb / (2 * EA * sin * sin), u('T', 1)),
      check('vertical reaction', P / 2, R('L', 1)),
      check('horizontal reaction', P / 2 * a / h, R('L', 0)),
    ] }); }

{ const h = 2.0, th = 35 * Math.PI / 180, P = 60e3, c = Math.cos(th), EA = STEEL.E * TUBE.A, Nv = P / (1 + 2 * c ** 3);
  add({ id: 'B23', title: 'Three bars hanging a load (one more bar than statics needs)', source: 'middle bar P/(1+2cos³θ), side bars Pcos²θ/(1+2cos³θ)',
    model: model([n('O', 0, 0), n('A', -h * Math.tan(th), h), n('B', 0, h), n('D', h * Math.tan(th), h)],
      ['A', 'B', 'D'].map((top) => m('O' + top, 'O', top, STEEL, TUBE, { kind: 'truss' })),
      [...['A', 'B', 'D'].map((node): SupportDef => ({ node, fix: 'pinned' })), { node: 'O', fix: ['uz'] }], { nodeLoads: [{ node: 'O', force: DOWN(P) }] }),
    checks: [
      check('middle bar', Nv, at('OB', h / 2, (t) => t.N)),
      check('side bar', Nv * c * c, at('OA', 0.1, (t) => t.N)),
      check('deflection', -Nv * h / EA, u('O', 1)),
    ] }); }

{ const r = 1.5, h = 2.6, P = 50e3, H = 8e3, Ll = Math.hypot(r, h), sin = h / Ll, cos = r / Ll, EA = STEEL.E * TUBE.A, foot = (i: number): NodeDef => n('F' + i, r * Math.cos(i * 2 * Math.PI / 3), 0, r * Math.sin(i * 2 * Math.PI / 3));
  add({ id: 'B24', title: 'Tripod (a truss in three dimensions), pushed down and sideways at the top', source: 'down: leg force P/3sinα, settles PL/3EAsin²α. Sideways: moves HL/1.5EAcos²α',
    model: model([n('T', 0, h, 0), foot(0), foot(1), foot(2)], [0, 1, 2].map((i) => m('L' + i, 'F' + i, 'T', STEEL, TUBE, { kind: 'truss' })),
      [0, 1, 2].map((i): SupportDef => ({ node: 'F' + i, fix: 'pinned' })), { nodeLoads: [{ node: 'T', force: [H, -P, 0] }] }),
    checks: [
      check('top settles', -P * Ll / (3 * EA * sin * sin), u('T', 1)),
      check('top moves sideways', H * Ll / (1.5 * EA * cos * cos), u('T', 0)),
      check('top does not move the other way', 0, u('T', 2), EXACT, H * Ll / (1.5 * EA * cos * cos)),
      check('sum of the leg forces', -P / sin, (s) => [0, 1, 2].reduce((sum, i) => sum + stationAt(s.cases[C], 'L' + i, 1).N, 0)),
    ] }); }

// ---- frames

{ const h = 3.5, L = 6.0, P = 30e3, col = noShortening(I200), bm = noShortening({ ...I200, Iz: 2.4 * I200.Iz }), k = (bm.Iz / L) / (col.Iz / h), EIc = STEEL.E * col.Iz;
  add({ id: 'B25', title: 'Portal frame with built-in feet, pushed sideways at the top', source: 'foot moments (Ph/2)(3k+1)/(6k+1), knee moments (Ph/2)3k/(6k+1), sway Ph³(3k+2)/12EIc(6k+1), k = (Ib/L)/(Ic/h)',
    model: model([n('A', 0, 0), n('B', 0, h), n('C', L, h), n('D', L, 0)], [m('AB', 'A', 'B', STEEL, col), m('BC', 'B', 'C', STEEL, bm), m('DC', 'D', 'C', STEEL, col)],
      [fixed('A'), fixed('D'), ...flat('B', 'C')], { nodeLoads: [{ node: 'B', force: [P, 0, 0] }] }),
    checks: [
      check('sway', P * h ** 3 * (3 * k + 2) / (12 * EIc * (6 * k + 1)), u('B', 0), NEAR),
      check('moment at a foot (size)', P * h / 2 * (3 * k + 1) / (6 * k + 1), (s) => Math.abs(stationAt(s.cases[C], 'AB', 0).Mz), NEAR),
      check('moment at a knee (size)', P * h / 2 * 3 * k / (6 * k + 1), (s) => Math.abs(stationAt(s.cases[C], 'AB', h).Mz), NEAR),
      check('each foot takes half the push', -P / 2, R('A', 0), NEAR),
      check('reaction moment at a foot', P * h / 2 * (3 * k + 1) / (6 * k + 1), R('A', 5), NEAR),
    ] }); }

{ const h = 4.0, L = 7.0, w = 12e3, col = noShortening(I200), bm = noShortening({ ...I200, Iz: 1.8 * I200.Iz }), k = (bm.Iz / L) / (col.Iz / h), H = w * L * L / (4 * h * (2 * k + 3));
  add({ id: 'B26', title: 'Portal frame on pinned feet, load spread along the beam', source: 'sideways thrust at each foot wL²/4h(2k+3), knee moment thrust × h, mid-span moment wL²/8 − thrust × h',
    model: model([n('A', 0, 0), n('B', 0, h), n('C', L, h), n('D', L, 0)], [m('AB', 'A', 'B', STEEL, col), m('BC', 'B', 'C', STEEL, bm), m('DC', 'D', 'C', STEEL, col)],
      [pin('A'), pin('D'), ...flat('A', 'B', 'C', 'D')], { lineLoads: [{ member: 'BC', w1: DOWN(w) }] }),
    checks: [
      check('thrust at the left foot', H, R('A', 0), NEAR),
      check('thrust at the right foot', -H, R('D', 0), NEAR),
      check('vertical reaction', w * L / 2, R('A', 1), NEAR),
      check('moment at the knee', -H * h, at('BC', 0, (t) => t.Mz), NEAR),
      check('moment at mid-span', w * L * L / 8 - H * h, at('BC', L / 2, (t) => t.Mz), NEAR),
    ] }); }

// ---- three dimensions

{ const a = 2.1, b = 1.4, P = 3.5e3, EI = STEEL.E * TUBE.Iz, GJ = STEEL.G * TUBE.J;
  add({ id: 'B27', title: 'Cantilever bent at a right angle in plan, load at its tip (bending and twisting together)', source: 'tip deflection Pa³/3EI + Pb³/3EI + Pab²/GJ',
    model: model([n('A', 0, 0, 0), n('B', a, 0, 0), n('C', a, 0, b)], [m('AB', 'A', 'B', STEEL, TUBE), m('BC', 'B', 'C', STEEL, TUBE)], [fixed('A')], { nodeLoads: [{ node: 'C', force: DOWN(P) }] }),
    checks: [
      check('tip deflection', -(P * a ** 3 / (3 * EI) + P * b ** 3 / (3 * EI) + P * a * b * b / GJ), u('C', 1)),
      check('deflection at the corner', -P * a ** 3 / (3 * EI), u('B', 1)),
      check('torque in the first leg (size)', P * b, (s) => Math.abs(stationAt(s.cases[C], 'AB', a / 2).T)),
      check('moment at the fixing (size)', P * a, (s) => Math.abs(stationAt(s.cases[C], 'AB', 0).Mz)),
    ] }); }

{ const L1 = 4.0, L2 = 5.5, P = 25e3, EI = STEEL.E * I200.Iz, k1 = 48 * EI / L1 ** 3, k2 = 48 * EI / L2 ** 3, d = P / (k1 + k2);
  add({ id: 'B28', title: 'Two beams crossing at mid-span, load where they cross', source: 'the load is shared by stiffness 48EI/L³: deflection P/(k₁+k₂), each beam carries k times that',
    model: model([n('W', -L1 / 2, 0, 0), n('E', L1 / 2, 0, 0), n('S', 0, 0, -L2 / 2), n('N', 0, 0, L2 / 2), n('O', 0, 0, 0)],
      [m('WO', 'W', 'O', STEEL, I200), m('OE', 'O', 'E', STEEL, I200), m('SO', 'S', 'O', STEEL, I200), m('ON', 'O', 'N', STEEL, I200)],
      ['W', 'E', 'S', 'N'].map((node): SupportDef => ({ node, fix: 'pinned' })), { nodeLoads: [{ node: 'O', force: DOWN(P) }] }),
    checks: [
      check('deflection at the crossing', -d, u('O', 1)),
      check('reaction at an end of the short beam', k1 * d / 2, R('W', 1)),
      check('reaction at an end of the long beam', k2 * d / 2, R('S', 1)),
      check('moment in the short beam at the crossing', k1 * d * L1 / 4, at('WO', L1 / 2, (t) => t.Mz)),
    ] }); }

{ const L = 3.2, P = 2.0e3, E = STEEL.E;
  add({ id: 'B29', title: 'Upright column pushed each way at its top (which way is stiff), and the same column turned a quarter turn', source: 'PL³/3EI with the I for that direction: an upright member bends about its strong axis when pushed along X',
    model: model([n('A', 0, 0, 0), n('B', 0, L, 0), n('C', 2, 0, 0), n('D', 2, L, 0)],
      [m('AB', 'A', 'B', STEEL, I200), m('CD', 'C', 'D', STEEL, I200, { roll: Math.PI / 2 })], [fixed('A'), fixed('C')],
      { nodeLoads: [{ node: 'B', force: [P, 0, 1.5 * P] }, { node: 'D', force: [P, 0, 1.5 * P] }] }),
    checks: [
      check('pushed along X: moves', P * L ** 3 / (3 * E * I200.Iz), u('B', 0)),
      check('pushed along Z: moves', 1.5 * P * L ** 3 / (3 * E * I200.Iy), u('B', 2)),
      check('turned column, along X', P * L ** 3 / (3 * E * I200.Iy), u('D', 0)),
      check('turned column, along Z', 1.5 * P * L ** 3 / (3 * E * I200.Iz), u('D', 2)),
      check('the column does not shorten', 0, u('B', 1), EXACT, P * L / (E * I200.A)),
    ] }); }

{ const Lh = 3.6, Lv = 2.1, g = 9.81, Lt = Math.hypot(Lh, Lv), W = TIMBER.density! * JOIST.A * g * Lt, sin = Lv / Lt;
  add({ id: 'B30', title: 'Sloping rafter under its own weight', source: 'each support carries half the weight, mid-span moment W × (horizontal span)/8, thrust along the rafter ∓(W/2)sinα at its ends',
    model: model([n('A', 0, 0), n('B', Lh, Lv)], [m('AB', 'A', 'B', TIMBER, JOIST)], [pin('A'), roller('B'), ...flat('A', 'B')], { gravity: [0, -g, 0] }),
    checks: [
      check('lower reaction', W / 2, R('A', 1)),
      check('upper reaction', W / 2, R('B', 1)),
      check('no sideways reaction', 0, R('A', 0), EXACT, W),
      check('mid-span moment', W * Lh / 8, at('AB', Lt / 2, (t) => t.Mz)),
      check('force along the rafter at its foot', -W / 2 * sin, at('AB', 0, (t) => t.N)),
      check('force along the rafter at its head', W / 2 * sin, at('AB', Lt, (t) => t.N)),
    ] }); }

// ---- the other direction: loads across the weak axis, on upright members, and about each axis

{ const L = 4.1, w = 2.6e3, P = 5e3, a = 1.5, b = L - a, EI = STEEL.E * I200.Iy;
  add({ id: 'B31', title: 'Beams built in at both ends, pushed sideways (bending about the weak axis)', source: 'the same formulas as B05 and B06 with the weak-axis I: wL⁴/384EI, wL²/12, Pa³b³/3EIL³, Pab²/L²',
    model: model([n('A', 0, 0), n('B', L, 0), n('C', 0, 0, 3), n('D', L, 0, 3)], [m('AB', 'A', 'B', STEEL, I200), m('CD', 'C', 'D', STEEL, I200)], ['A', 'B', 'C', 'D'].map(fixed),
      { lineLoads: [{ member: 'AB', w1: [0, 0, w] }], pointLoads: [{ member: 'CD', a, force: [0, 0, P] }] }),
    checks: [
      check('spread load: mid-span deflection', w * L ** 4 / (384 * EI), at('AB', L / 2, (t) => t.u[2])),
      check('spread load: end moment', -w * L * L / 12, at('AB', 0, (t) => t.My)),
      check('spread load: mid-span moment', w * L * L / 24, at('AB', L / 2, (t) => t.My)),
      check('spread load: reaction', -w * L / 2, R('A', 2)),
      check('spread load: reaction moment at the left', w * L * L / 12, R('A', 4)),
      check('spread load: reaction moment at the right', -w * L * L / 12, R('B', 4)),
      check('spread load: shear at the left', w * L / 2, at('AB', 0, (t) => t.Vz)),
      check('point load: deflection under it', P * a ** 3 * b ** 3 / (3 * EI * L ** 3), at('CD', a, (t) => t.u[2])),
      check('point load: moment at the left end', -P * a * b * b / (L * L), at('CD', 0, (t) => t.My)),
      check('point load: moment at the right end', -P * a * a * b / (L * L), at('CD', L, (t) => t.My)),
      check('point load: left reaction', -P * b * b * (3 * a + b) / L ** 3, R('C', 2)),
      check('nothing moves up or down', 0, at('AB', L / 2, (t) => t.u[1]), EXACT, w * L ** 4 / (384 * EI)),
    ] }); }

{ const L = 3.8, wx = 1.1e3, wz = 0.7e3, E = STEEL.E;
  add({ id: 'B32', title: 'Upright columns with wind along their height: one free at the top, one propped there', source: 'free: top moves wL⁴/8EI, foot moment wL²/2. Propped: prop carries 3wL/8, foot moment wL²/8. Each with the I for that direction',
    model: model([n('A', 0, 0, 0), n('B', 0, L, 0), n('C', 5, 0, 0), n('D', 5, L, 0)], [m('AB', 'A', 'B', STEEL, I200), m('CD', 'C', 'D', STEEL, I200)],
      [fixed('A'), fixed('C'), { node: 'D', fix: ['ux', 'uz'] }], { lineLoads: [{ member: 'AB', w1: [wx, 0, wz] }, { member: 'CD', w1: [wx, 0, wz] }] }),
    checks: [
      check('free: top moves along X', wx * L ** 4 / (8 * E * I200.Iz), u('B', 0)),
      check('free: top moves along Z', wz * L ** 4 / (8 * E * I200.Iy), u('B', 2)),
      check('free: foot moment from the X wind', -wx * L * L / 2, at('AB', 0, (t) => t.Mz)),
      check('free: foot moment from the Z wind', -wz * L * L / 2, at('AB', 0, (t) => t.My)),
      check('free: reaction moment about Z', wx * L * L / 2, R('A', 5)),
      check('free: reaction moment about X', -wz * L * L / 2, R('A', 3)),
      check('propped: prop reaction along X', -3 * wx * L / 8, R('D', 0)),
      check('propped: prop reaction along Z', -3 * wz * L / 8, R('D', 2)),
      check('propped: foot moment from the X wind', -wx * L * L / 8, at('CD', 0, (t) => t.Mz)),
      check('propped: foot moment from the Z wind', -wz * L * L / 8, at('CD', 0, (t) => t.My)),
      check('propped: reaction moment about Z', wx * L * L / 8, R('C', 5)),
      check('propped: reaction moment about X', -wz * L * L / 8, R('C', 3)),
      check('propped: mid-height moves along Z', wz * L ** 4 / (192 * E * I200.Iy), at('CD', L / 2, (t) => t.d[2])),
    ] }); }

{ const L = 4.6, M0 = 3e3, T = 800, Px = 40e3, a = 1.9, b = L - a, EIy = STEEL.E * I200.Iy;
  add({ id: 'B33', title: 'Loads partway along a member: a moment about the upright axis, a twisting moment, and a pull along it', source: 'moment: reactions M/L, quarter-point deflection ML²/128EI. Twist and pull between two fixings: shared as b/L and a/L, moving Tab/GJL and Pab/EAL',
    model: model([n('A', 0, 0), n('B', L, 0), n('C', 0, 0, 3), n('D', L, 0, 3)], [m('AB', 'A', 'B', STEEL, I200), m('CD', 'C', 'D', STEEL, I200)],
      [{ node: 'A', fix: ['ux', 'uy', 'uz', 'rx'] }, { node: 'B', fix: ['uy', 'uz'] }, fixed('C'), fixed('D')],
      { pointLoads: [{ member: 'AB', a: L / 2, moment: [0, M0, 0] }, { member: 'CD', a, force: [Px, 0, 0], moment: [T, 0, 0] }] }),
    checks: [
      check('moment: left reaction', -M0 / L, R('A', 2)),
      check('moment: right reaction', M0 / L, R('B', 2)),
      check('moment: deflection at the left quarter', M0 * L * L / (128 * EIy), at('AB', L / 4, (t) => t.u[2])),
      check('moment: turn at the left support', -M0 * L / (24 * EIy), u('A', 4)),
      check('moment: turn at the right support', -M0 * L / (24 * EIy), u('B', 4)),
      check('moment: bending just left of it', M0 / 2, at('AB', L / 2 - 1e-9, (t) => t.My), 1e-8),
      check('moment: bending just right of it', -M0 / 2, at('AB', L / 2 + 1e-9, (t) => t.My), 1e-8),
      check('twist: torque before it', T * b / L, at('CD', a / 2, (t) => t.T)),
      check('twist: torque after it', -T * a / L, at('CD', (a + L) / 2, (t) => t.T)),
      check('twist: reaction at the left', -T * b / L, R('C', 3)),
      check('pull: force before it', Px * b / L, at('CD', a / 2, (t) => t.N)),
      check('pull: force after it', -Px * a / L, at('CD', (a + L) / 2, (t) => t.N)),
      check('pull: movement where it acts', Px * a * b / (STEEL.E * I200.A * L), at('CD', a, (t) => t.u[0])),
    ] }); }

{ const L = 2.4, P = 1.5e3, be = 30 * Math.PI / 180, c = Math.cos(be), s = Math.sin(be), k = P * L ** 3 / (3 * STEEL.E), EIy = TIMBER.E * JOIST.Iy, GA = TIMBER.G * JOIST.Asz!;
  add({ id: 'B34', title: 'Cantilevers turned about their own length, and a joist loaded on its flat', source: 'turned by β under a load P down: down by (PL³/3E)(cos²β/Iz + sin²β/Iy), sideways by (PL³/3E)sinβcosβ(1/Iy − 1/Iz). On its flat, with shear: PL³/3EIy + PL/GAs',
    model: model([n('A', 0, 0), n('B', L, 0), n('C', 0, 0, 2), n('D', L, 0, 2), n('E', 0, 0, 4), n('F', L, 0, 4)],
      [m('AB', 'A', 'B', STEEL, I200, { roll: be }), m('CD', 'C', 'D', STEEL, I200, { roll: Math.PI / 2 }), m('EF', 'E', 'F', TIMBER, JOIST)], ['A', 'C', 'E'].map(fixed),
      { nodeLoads: [{ node: 'B', force: DOWN(P) }, { node: 'D', force: DOWN(P) }, { node: 'F', force: [0, 0, P] }] }),
    checks: [
      check('turned 30°: tip goes down', -k * (c * c / I200.Iz + s * s / I200.Iy), u('B', 1)),
      check('turned 30°: tip goes sideways', k * s * c * (1 / I200.Iy - 1 / I200.Iz), u('B', 2)),
      check('turned a quarter turn: tip goes down by the weak-axis amount', -k / I200.Iy, u('D', 1)),
      check('turned a quarter turn: tip does not go sideways', 0, u('D', 2), EXACT, k / I200.Iy),
      check('joist on its flat: tip deflection with shear', P * L ** 3 / (3 * EIy) + P * L / GA, u('F', 2)),
      check('joist on its flat: deflection at mid-length', P * (L / 2) ** 2 * (3 * L - L / 2) / (6 * EIy) + P * (L / 2) / GA, at('EF', L / 2, (t) => t.u[2])),
    ] }); }

{ const L = 5.4, w = 4.4e3, kr = 2.5e6, th = 0.004, EI = STEEL.E * I200.Iz, M = (w * L ** 3 / (24 * EI)) / (1 / kr + L / (3 * EI));
  add({ id: 'B35', title: 'A support that resists turning through a spring, and a support that is turned by a set angle', source: 'spring: end moment (wL³/24EI)/(1/k + L/3EI). Turned by θ: moments 4EIθ/L at that end and 2EIθ/L at the other',
    model: model([n('A', 0, 0), n('B', L, 0), n('C', 0, 0, 3), n('D', L, 0, 3)], [m('AB', 'A', 'B', STEEL, I200), m('CD', 'C', 'D', STEEL, I200)],
      [pin('A'), { node: 'A', spring: { rz: kr } }, roller('B'), { node: 'C', fix: 'fixed', settle: { rz: th } }, fixed('D'), ...flat('A', 'B')], { lineLoads: [{ member: 'AB', w1: DOWN(w) }] }),
    checks: [
      check('spring: moment at that end', -M, at('AB', 0, (t) => t.Mz)),
      check('spring: the end turns by moment / k', -M / kr, u('A', 5)),
      check('spring: what the spring gives back', M, R('A', 5)),
      check('spring: reaction at the other end', w * L / 2 - M / L, R('B', 1)),
      check('turned: moment at the turned end', -4 * EI * th / L, at('CD', 0, (t) => t.Mz)),
      check('turned: moment at the far end', 2 * EI * th / L, at('CD', L, (t) => t.Mz)),
      check('turned: reaction at the turned end', 6 * EI * th / (L * L), R('C', 1)),
      check('turned: reaction at the far end', -6 * EI * th / (L * L), R('D', 1)),
    ] }); }

{ const L = 6.0, g = 9.81, w = STEEL.density! * TUBE.A * g, EI = STEEL.E * TUBE.Iz, P = 90e3;
  add({ id: 'B36', title: 'A truss bar lying level, pulled along its length, under its own weight', source: 'as a bar: force P. Between its pins it also sags like a beam on two supports: wL²/8 and 5wL⁴/384EI',
    model: model([n('A', 0, 0), n('B', L, 0)], [m('AB', 'A', 'B', STEEL, TUBE, { kind: 'truss' })], [{ node: 'A', fix: 'pinned' }, { node: 'B', fix: ['uy', 'uz'] }], { gravity: [0, -g, 0], nodeLoads: [{ node: 'B', force: [P, 0, 0] }] }),
    checks: [
      check('force along the bar', P, at('AB', L / 2, (t) => t.N)),
      check('stretch', P * L / (STEEL.E * TUBE.A), u('B', 0)),
      check('each pin carries half the weight', w * L / 2, R('A', 1)),
      check('bending at mid-length from its own weight', w * L * L / 8, at('AB', L / 2, (t) => t.Mz)),
      check('sag at mid-length', -5 * w * L ** 4 / (384 * EI), at('AB', L / 2, (t) => t.u[1])),
      check('no bending at a pin', 0, at('AB', 0, (t) => t.Mz), EXACT, w * L * L / 8),
    ] }); }

{ const L = 3.7, D = 0.009, EI = STEEL.E * I200.Iz, F = 6 * EI * D / L ** 3;
  add({ id: 'B37', title: 'Beam over three supports, the middle one sinks', source: 'as a beam of span 2L pushed down by Δ at its middle: that takes 48EIΔ/(2L)³ = 6EIΔ/L³, the ends carry half each, moment over the middle 3EIΔ/L²',
    model: model([n('A', 0, 0), n('B', L, 0), n('C', 2 * L, 0)], [m('AB', 'A', 'B', STEEL, I200), m('BC', 'B', 'C', STEEL, I200)],
      [pin('A'), { node: 'B', fix: ['uy'], settle: { uy: -D } }, roller('C'), ...flat('A', 'B', 'C')], {}),
    checks: [
      check('the middle support pulls down', -F, R('B', 1)),
      check('each end pushes up', F / 2, R('A', 1)),
      check('moment over the middle support', F * L / 2, at('AB', L, (t) => t.Mz)),
      check('slope at the left end', -3 * D / (2 * L), u('A', 5)),
      check('deflection at the middle of a span', -11 * D / 16, at('AB', L / 2, (t) => t.u[1])),
    ] }); }

// ---- stiff arms: a member that ends short of its node (a beam that stops at the face of a column, a beam that sits on top of another)

{ const L = 3.3, e = 0.42, P = 7e3, EI = STEEL.E * I200.Iz, GJ = STEEL.G * I200.J;
  // the node is e to the side of the tip, on a stiff arm: the load there bends the cantilever and twists it as well
  add({ id: 'B38', title: 'Cantilever loaded on a stiff arm to one side of its tip', source: 'bending PL³/3EI, and the twist PeL/GJ carries the arm down by a further Pe²L/GJ',
    model: model([n('A', 0, 0), n('B', L, 0, e)], [m('AB', 'A', 'B', STEEL, I200, { offset: { to: [0, 0, -e] } })], [fixed('A')], { nodeLoads: [{ node: 'B', force: DOWN(P) }] }),
    checks: [
      check('the member is as long as the cantilever, not as far as the node', L, (s) => s.cases[C].members.AB.L),
      check('the loaded node comes down', -(P * L ** 3 / (3 * EI) + P * e * e * L / GJ), u('B', 1)),
      check('twist at the tip', P * e * L / GJ, u('B', 3)),
      check('slope at the tip', -P * L * L / (2 * EI), u('B', 5)),
      check('torque along the member', P * e, at('AB', L / 2, (t) => t.T)),
      check('moment at the wall', -P * L, at('AB', 0, (t) => t.Mz)),
      check('support: force', P, R('A', 1)),
      check('support: moment', P * L, R('A', 5)),
      check('support: torque', -P * e, R('A', 3)),
    ] }); }

{ const S = 6.4, a = 0.31, b = 0.17, L = S - a - b, w = 12e3, EI = STEEL.E * I200.Iz;
  // nodes at the column centre lines, the beam itself only between the column faces
  add({ id: 'B39', title: 'Fixed-ended beam between two stiff joint zones, uniform load', source: 'a fixed-ended beam of the clear length: wL⁴/384EI, end moments wL²/12; at the nodes the moment is larger by the end shear times the arm',
    model: model([n('A', 0, 0), n('B', S, 0)], [m('AB', 'A', 'B', STEEL, I200, { offset: { from: [a, 0, 0], to: [-b, 0, 0] } })], [fixed('A'), fixed('B')], { lineLoads: [{ member: 'AB', w1: DOWN(w) }] }),
    checks: [
      check('the member is as long as the clear span', L, (s) => s.cases[C].members.AB.L),
      check('deflection at the middle', -w * L ** 4 / (384 * EI), at('AB', L / 2, (t) => t.u[1])),
      check('moment at the face of the left column', -w * L * L / 12, at('AB', 0, (t) => t.Mz)),
      check('moment at the middle', w * L * L / 24, at('AB', L / 2, (t) => t.Mz)),
      check('left node: force', w * L / 2, R('A', 1)),
      check('left node: moment', w * L * L / 12 + w * L / 2 * a, R('A', 5)),
      check('right node: moment', -(w * L * L / 12 + w * L / 2 * b), R('B', 5)),
    ] }); }

{ const S = 5.2, b = 0.45, L = S - b, w = 9e3, EI = STEEL.E * I200.Iz;
  // the hinge is where the member ends, not at the node: beyond it a stiff arm runs on to the support
  add({ id: 'B40', title: 'Beam with a hinge at its end and a stiff arm beyond it, to a support that cannot turn', source: 'a propped cantilever of the member length: prop force 3wL/8, wall moment wL²/8; the far support also takes the prop force times the arm',
    model: model([n('A', 0, 0), n('B', S, 0)], [m('AB', 'A', 'B', STEEL, I200, { offset: { to: [-b, 0, 0] }, release: { to: ['rz'] } })], [fixed('A'), fixed('B')], { lineLoads: [{ member: 'AB', w1: DOWN(w) }] }),
    checks: [
      check('moment at the wall', -w * L * L / 8, at('AB', 0, (t) => t.Mz)),
      check('no moment at the hinge', 0, at('AB', L, (t) => t.Mz), EXACT, w * L * L),
      check('far support: force', 3 * w * L / 8, R('B', 1)),
      check('far support: moment, from the arm alone', -3 * w * L / 8 * b, R('B', 5)),
      check('the member end turns at the hinge', w * L ** 3 / (48 * EI), (s) => s.cases[C].members.AB.u.to[5]),
    ] });
  // the same, but the far support is a pin: the arm then swings about it and holds nothing up
  add({ id: 'B41', title: 'The same beam, the far support a pin: the arm swings and the beam is a cantilever', source: 'cantilever: tip deflection wL⁴/8EI; the arm turns by that over its length',
    model: model([n('A', 0, 0), n('B', S, 0)], [m('AB', 'A', 'B', STEEL, I200, { offset: { to: [-b, 0, 0] }, release: { to: ['rz'] } })], [fixed('A'), pin('B'), ...flat('B')], { lineLoads: [{ member: 'AB', w1: DOWN(w) }] }),
    checks: [
      check('tip of the member comes down', -w * L ** 4 / (8 * EI), at('AB', L, (t) => t.u[1])),
      check('the arm turns about the pin', w * L ** 4 / (8 * EI) / b, u('B', 5)),
      check('the pin holds nothing up', 0, R('B', 1), EXACT, w * L),
      check('moment at the wall', -w * L * L / 2, at('AB', 0, (t) => t.Mz)),
    ] }); }
