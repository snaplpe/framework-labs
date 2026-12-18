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

// A small lean-to cabin, 2.6 m wide and 2.0 m deep, standing at `at` (the middle of its floor area, at ground level).
//   walls      cross-laminated timber panels stood on edge, 150 mm thick: a back wall, two side walls, and two front panels with a doorway between
//   top plate  a timber post laid across the front panels, bridging the doorway
//   roof       three sheets of thick OSB sloping from the top plate down to the back wall, each with a corrugated sheet laid on it
//   step       a paving flag at the door
export function cabin(at: [number, number, number]): Placed[] {
  const T = 0.15, back = 1.5, front = 1.8, W = 2.6, D = 2.0, plate = 0.1;
  const wall = (h: number): [number, number, number] => [1, T / 0.1, h / 1.2];          // the CLT panel is 100 thick and 1200 wide as catalogued
  const alongX = basis([1, 0, 0], [0, 0, 1]), alongZ = basis([0, 0, 1], [1, 0, 0]);     // a panel on edge: its face normal lies flat, its width stands up
  const p = (x: number, y: number, z: number): [number, number, number] => [at[0] + x, at[1] + y, at[2] + z];
  const zf = D / 2 - T / 2, rise = front + plate - back, run = D - T, th = Math.atan2(rise, run), c = Math.cos(th), s = Math.sin(th);
  const slope = basis([0, s, c], [0, c, -s]), midY = (front + plate + back) / 2;
  const parts: Placed[] = [
    { kind: 'clt', L: W, scale: wall(back), pos: p(0, back / 2, -zf), quat: alongX },
    { kind: 'clt', L: D - 2 * T, scale: wall(back), pos: p(-(W - T) / 2, back / 2, 0), quat: alongZ },
    { kind: 'clt', L: D - 2 * T, scale: wall(back), pos: p((W - T) / 2, back / 2, 0), quat: alongZ },
    { kind: 'clt', L: 0.9, scale: wall(front), pos: p(-(W - 0.9) / 2, front / 2, zf), quat: alongX },
    { kind: 'clt', L: 0.9, scale: wall(front), pos: p((W - 0.9) / 2, front / 2, zf), quat: alongX },
    { kind: 'post', L: W, scale: [1, 1, T / 0.1], pos: p(0, front + plate / 2, zf), quat: basis([1, 0, 0], [0, 1, 0]) },
    { kind: 'flag', pos: p(0, 0.025, D / 2 + 0.38), quat: basis([1, 0, 0], [0, 1, 0]) },
  ];
  for (const x of [-1, 0, 1]) {
    parts.push({ kind: 'osb22', L: 2.4, scale: [1, 1, 0.995 / 1.2], pos: p(x, midY + 0.011 / c + 0.003, 0), quat: slope });
    parts.push({ kind: 'corrugated', L: 2.5, pos: p(x, midY + (0.022 + 0.0093) / c + 0.006, 0), quat: slope });
  }
  return parts;
}
