// What each kind of lab part is to the Analysis engine:
//   frame     a bar: beam, column, post, tube, purlin, stud. Analysed.
//   panel     a floor, wall or roof panel, a slab, a sheet. Needs plate elements, which the engine does not have yet:
//             until then it counts as weight, and what stands on it is tied straight through it.
//   carried   cladding, finishes and fittings: weight only.
// Every solid lump in the lab (blocks, windows, furniture) is carried. For the bar-shaped parts the role follows the group the
// part is in, in the lab's own parts list, with a few parts decided one by one.

export type Role = 'frame' | 'panel' | 'carried';

/** The part of a lab section the converter reads. */
export interface LabSection { A: number; Izz: number; Iyy: number; Iyz: number; Avy: number; Avz: number; box: number[]; outer: number[][]; holes: number[][][] }
/** The part of the lab's catalogue the converter reads. */
export interface LabCatalogue {
  MEMBERS: Record<string, { material: string; L: number; section: LabSection }>;
  SOLIDS: Record<string, { shape: string; dims: number[]; density: number }>;
  MATERIALS: Record<string, { name: string; E: number; density: number }>;
  CATALOGUE: { tab: string; groups: { name: string; kinds: string[] }[] }[];
  scaleSection(section: LabSection, sy: number, sz: number): LabSection;
}

const BY_GROUP: Record<string, Role> = {
  'Walls': 'panel', 'Roof': 'carried', 'Tall buildings': 'panel',
  'Starter set': 'frame', 'Beams and girders': 'frame', 'Columns and posts': 'frame', 'Tubes and pipes': 'frame', 'Bars, angles and extrusions': 'frame',
  'Light-gauge steel and sheeting': 'frame', 'Timber framing': 'frame', 'Rail, piling and kerbs': 'frame',
  'Slabs and structural panels': 'panel',
  'Plywood and strand board': 'panel', 'Fibre and particle boards': 'panel', 'Plasterboard and cement board': 'panel', 'Plastics and insulation': 'panel', 'Metal sheet': 'panel',
};
const BY_KIND: Record<string, Role> = {
  roof_panel: 'panel',                                            // in "Roof" with the tiles and gutters, but it is the structure of the roof
  roof_deck: 'panel', corrugated: 'panel', tread_plate: 'panel',  // sheeting, in with the purlins
  sheet_pile: 'panel',
};

/** `decided`: false if the part's group has no rule (it is then carried). */
export function roleOf(kind: string, cat: LabCatalogue): { role: Role; decided: boolean; group?: string } {
  if (!(kind in cat.MEMBERS)) return { role: 'carried', decided: kind in cat.SOLIDS };
  let group: string | undefined;
  for (const tab of cat.CATALOGUE) for (const g of tab.groups) if (g.kinds.includes(kind)) group = g.name;
  if (kind in BY_KIND) return { role: BY_KIND[kind], decided: true, group };
  if (group !== undefined && group in BY_GROUP) return { role: BY_GROUP[group], decided: true, group };
  return { role: 'carried', decided: false, group };
}
