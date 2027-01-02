// Cross-laminated timber, as the lab's panels are taken: which of the lab's materials it is, how a panel of a given thickness
// is laid up, and what its boards are taken to do.
//
// Layups: those the makers publish for their standard panels (Stora Enso CLT, "L3s" and "L5s"; other makers' are the same or
// within a board's thickness). A panel of another thickness takes the layup of the nearest of these, scaled to its own
// thickness. The outer boards run along the panel's length.
//
// Boards: strength class C24, which is what the lab's 11 GPa is (EN 338: E along the grain 11 000 N/mm², G 690).
//   * across their grain they are taken to carry nothing. The boards of a layer are not glued edge to edge and are often
//     grooved, so the makers' stiffness tables count only the layers that run the way in question. So does this.
//   * in the plane of the panel a layer shears with 0.7 of the boards' G, for the same reason (the makers' tables: 0.65 to 0.75).
//   * a layer lying across is sheared through the thickness along its soft side, "rolling shear": 50 N/mm² for softwood
//     (EN 16351), which is E/220 here.
// These are design figures for the product in general, not tests of a panel.

import type { Layer } from '../laminate.ts';

export const CROSS_LAMINATED: ReadonlySet<string> = new Set(['clt', 'clt_render', 'clt_clad', 'clt_brick', 'clt_tiles']);

/** Standard panels: thickness in m, and the layers in mm from one face to the other (along, across, along ...). */
export const LAYUPS: readonly (readonly [number, readonly number[]])[] = [[0.1, [30, 40, 30]], [0.12, [40, 40, 40]], [0.14, [40, 20, 20, 20, 40]], [0.16, [40, 20, 40, 20, 40]], [0.2, [40, 40, 40, 40, 40]]];

/** The layers of a cross-laminated panel t thick, of boards whose stiffness along the grain is E and whose shear stiffness is G. */
export function crossLaminated(t: number, E: number, G: number): Layer[] {
  const nearest = Math.min(...LAYUPS.map(([thick]) => Math.abs(thick - t)));
  const [thick, mm] = LAYUPS.find(([th]) => Math.abs(th - t) <= nearest + 1e-9)!;       // half way between two: the thinner
  return mm.map((h, k) => ({ thickness: h / 1000 * t / thick, E1: E, E2: 0, nu12: 0, G12: 0.7 * G, G13: G, G23: E / 220, across: k % 2 === 1 }));
}
