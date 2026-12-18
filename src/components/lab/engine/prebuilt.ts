// Things built out of catalogue parts. Each is only a list of parts and where they go: once placed they are ordinary
// parts, held together by nothing but weight and friction, so any piece can be picked up, moved or taken away.

export interface Placed {
  kind: string;
  pos: [number, number, number];
  quat: { x: number; y: number; z: number; w: number };
  L?: number;                       // members: length, m
  scale?: [number, number, number]; // resize, as the gear button does it: [length (loads only), height, width]
}

// rotation that takes a part's own axes (length, up, width) to the given directions
function basis(ex: number[], ey: number[]): Placed['quat'] {
  const ez = [ex[1] * ey[2] - ex[2] * ey[1], ex[2] * ey[0] - ex[0] * ey[2], ex[0] * ey[1] - ex[1] * ey[0]];
  const m00 = ex[0], m11 = ey[1], m22 = ez[2], t = m00 + m11 + m22;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return { w: s / 4, x: (ey[2] - ez[1]) / s, y: (ez[0] - ex[2]) / s, z: (ex[1] - ey[0]) / s }; }
  if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; return { w: (ey[2] - ez[1]) / s, x: s / 4, y: (ey[0] + ex[1]) / s, z: (ez[0] + ex[2]) / s }; }
  if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; return { w: (ez[0] - ex[2]) / s, x: (ey[0] + ex[1]) / s, y: s / 4, z: (ez[1] + ey[2]) / s }; }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2; return { w: (ex[1] - ey[0]) / s, x: (ez[0] + ex[2]) / s, y: (ez[1] + ey[2]) / s, z: s / 4 };
}

const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// A single-storey modern house, 7.2 m by 4.8 m, standing at `at` (the middle of its plan, at ground level). Every piece is a catalogue part:
//   ground     two concrete floor slabs
//   walls      140 mm wall panels 2.4 m tall, white render with a dark timber-clad corner, timber showing inside;
//              short panels laid across as sills under the windows and lintels over every opening
//   openings   a front door with a sidelight, a 2.4 m sliding glass door, three windows
//   roof       four flat roof panels oversailing the walls, a fascia round the edge, two downpipes
//   terrace    softwood deck boards on joists in front of the sliding door, and a paving-flag step at the front door
// Nothing is glued by this list: the lab fixes the pieces together with Attach, the way a user would.
export function house(at: [number, number, number]): Placed[] {
  const S = 0.2, T = 0.14, H = 2.4, W = 7.2, D = 4.8, R = 0.16, up = [0, 1, 0];
  const parts: Placed[] = [];
  const p = (x: number, y: number, z: number): [number, number, number] => [at[0] + x, at[1] + y, at[2] + z];
  type Wall = { n: number[]; at(s: number): [number, number] };      // outward normal, and where a distance s along the wall is on plan
  const front: Wall = { n: [0, 0, 1], at: (s) => [-W / 2 + s, D / 2 - T / 2] }, back: Wall = { n: [0, 0, -1], at: (s) => [-W / 2 + s, -D / 2 + T / 2] };
  const left: Wall = { n: [-1, 0, 0], at: (s) => [-W / 2 + T / 2, -D / 2 + T + s] }, right: Wall = { n: [1, 0, 0], at: (s) => [W / 2 - T / 2, -D / 2 + T + s] };
  // a panel stood on end, s0..s1 along the wall
  const panel = (w: Wall, kind: string, s0: number, s1: number) => { const [x, z] = w.at((s0 + s1) / 2); parts.push({ kind, L: H, scale: [1, 1, (s1 - s0) / 1.2], pos: p(x, S + H / 2, z), quat: basis(up, w.n) }); };
  // a panel laid across (a sill or a lintel), from height y0 to y1
  const across = (w: Wall, kind: string, s0: number, s1: number, y0: number, y1: number) => { const [x, z] = w.at((s0 + s1) / 2); parts.push({ kind, L: s1 - s0, scale: [1, 1, (y1 - y0) / 1.2], pos: p(x, S + (y0 + y1) / 2, z), quat: basis(cross(up, w.n), w.n) }); };
  const unit = (w: Wall, kind: string, s0: number, s1: number, y0: number, size: [number, number, number]) => { const [x, z] = w.at((s0 + s1) / 2); parts.push({ kind, scale: [(s1 - s0) / size[0], 1, 1], pos: p(x, S + y0 + size[1] / 2, z), quat: basis(cross(up, w.n), up) }); };
  const windowBay = (w: Wall, kind: string, s0: number) => { across(w, kind, s0, s0 + 1.2, 0, 0.9); unit(w, 'window', s0, s0 + 1.2, 0.9, [1.2, 1.2, 0.12]); across(w, kind, s0, s0 + 1.2, 2.1, H); };

  for (const x of [-2, 2]) parts.push({ kind: 'floor_slab', scale: [1, 1, 2], pos: p(x, S / 2, 0), quat: basis([1, 0, 0], up) });
  // front: clad corner, door, sliding door, render, window
  panel(front, 'wall_clad', 0, 1.2);
  unit(front, 'door', 1.2, 2.4, 0, [1.2, 2.1, 0.12]); across(front, 'wall_clad', 1.2, 2.4, 2.1, H);
  unit(front, 'slider', 2.4, 4.8, 0, [2.4, 2.1, 0.14]); across(front, 'wall_render', 2.4, 4.8, 2.1, H);
  panel(front, 'wall_render', 4.8, 6.0); windowBay(front, 'wall_render', 6.0);
  // back
  panel(back, 'wall_render', 0, 2.4); windowBay(back, 'wall_render', 2.4); panel(back, 'wall_render', 3.6, 6.0); panel(back, 'wall_render', 6.0, 7.2);
  // sides fit between the front and back walls
  const side = D - 2 * T;
  panel(left, 'wall_clad', 0, side / 2); panel(left, 'wall_clad', side / 2, side);
  panel(right, 'wall_render', 0, (side - 1.2) / 2); windowBay(right, 'wall_render', (side - 1.2) / 2); panel(right, 'wall_render', (side + 1.2) / 2, side);
  // roof: four panels spanning front to back, oversailing 0.5 m front and back and 0.3 m at the sides
  const rl = D + 1.0, rw = (W + 0.6) / 4, ry = S + H + R / 2;
  for (let i = 0; i < 4; i++) parts.push({ kind: 'roof_panel', L: rl, scale: [1, 1, rw / 1.2], pos: p(-W / 2 - 0.3 + rw * (i + 0.5), ry + 0.001, 0), quat: basis([0, 0, 1], up) });
  // fascia: hooked over the roof edge all round
  const fy = S + H + R - 0.11 + 0.004, edge: [number[], number, number, number][] = [[[0, 0, 1], 0, rl / 2, W + 0.6], [[0, 0, -1], 0, -rl / 2, W + 0.6], [[1, 0, 0], W / 2 + 0.3, 0, rl], [[-1, 0, 0], -W / 2 - 0.3, 0, rl]];
  for (const [n, x, z, len] of edge) parts.push({ kind: 'fascia', L: len, pos: p(x + n[0] * 0.003, fy, z + n[2] * 0.003), quat: basis(cross(up, n), up) });
  // downpipes at the two back corners
  for (const x of [-W / 2 + 0.3, W / 2 - 0.3]) parts.push({ kind: 'downpipe', L: H, pos: p(x, S + H / 2, -D / 2 - 0.036), quat: basis(up, [0, 0, -1]) });
  // terrace in front of the sliding door: four joists on edge, eleven deck boards across them
  const dx0 = -1.5, dx1 = 3.3, dz = D / 2 + 0.3;
  for (const x of [dx0 + 0.15, dx0 + 1.65, dx1 - 1.65, dx1 - 0.15]) parts.push({ kind: 'joist', L: 1.74, pos: p(x, 0.1, dz + 0.87), quat: basis([0, 0, 1], up) });
  for (let i = 0; i < 11; i++) parts.push({ kind: 'decking', L: dx1 - dx0, pos: p((dx0 + dx1) / 2, 0.2 + 0.0145, dz + 0.085 + i * 0.157), quat: basis([1, 0, 0], up) });
  // a step at the front door
  parts.push({ kind: 'flag', scale: [1, 2, 1], pos: p(-1.8, 0.05, D / 2 + 0.3 + 0.46), quat: basis([0, 0, 1], up) });
  return parts;
}
