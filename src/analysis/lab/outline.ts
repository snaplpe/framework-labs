// Cutting a flat panel that is not a rectangle (a gable) into four-cornered plates.
//
// The outline has to be without dents. It is cut from its middle (its centre of area) to the middle of each side, which makes
// one four-cornered piece at every corner; each piece is then cut into m by m. A place on a side where the panel is joined to
// something gets a node of its own there, so that it meets its neighbour's node exactly.

export type P = [number, number];
/** at: the nodes. quads: the plates, four nodes each, anticlockwise. on: for each joint asked about, the node it is at. */
export interface Cut { at: P[]; quads: [number, number, number, number][]; on: number[] }

const turn = (a: P, b: P, c: P) => (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const between = (a: P, b: P, f: number): P => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];

/** The outline with repeated points and corners that lie in a straight line taken out, running anticlockwise. */
export function tidyOutline(points: readonly (readonly number[])[]): P[] {
  let out = points.map((p): P => [p[0], p[1]]), size = 0;
  for (const p of out) size = Math.max(size, Math.abs(p[0]), Math.abs(p[1]));
  for (let again = true; again && out.length >= 3;) {
    again = false;
    for (let k = 0; k < out.length; k++) {
      const a = out[(k + out.length - 1) % out.length], b = out[k], c = out[(k + 1) % out.length];
      if (Math.abs(turn(a, b, c)) <= 1e-9 * size * size) { out.splice(k, 1); again = true; break; }       // in a straight line with its neighbours, or the same point as one of them
    }
  }
  let twice = 0; out.forEach((a, k) => { const b = out[(k + 1) % out.length]; twice += a[0] * b[1] - b[0] * a[1]; });
  if (twice < 0) out = out.reverse();
  return out;
}

/** Whether an outline has three corners or more, runs anticlockwise and has no dent (every corner turns left). */
export function isConvex(outline: readonly P[]): boolean {
  if (outline.length < 3) return false;
  let size = 0; for (const p of outline) size = Math.max(size, Math.abs(p[0]), Math.abs(p[1]));
  return outline.every((b, k) => turn(outline[(k + outline.length - 1) % outline.length], b, outline[(k + 1) % outline.length]) > 1e-9 * size * size);
}

/**
 * The outline cut into plates no longer than `hmax` along a side.
 * `joined`: places where the panel is joined to something. One within `w` of a side is put on that side, at the nearest place on it:
 * at a corner or the middle of the side if that is within `w` along the side, otherwise at a node made for it (shared with any joint
 * within `w` further along). Any other goes to the nearest node there is.
 * `tight`: the joints from number `from` on are held to the smaller of `w` and this closer distance. They are nodes of an earlier
 * cutting that have since been joined to something: each is to stay where it is unless it is that close to another place.
 */
export function meshOutline(outline: readonly P[], hmax: number, joined: readonly P[], w: number, tight: { from: number; w: number } = { from: Infinity, w }): Cut {
  if (!isConvex(outline)) throw new RangeError('the outline has a dent, or does not run anticlockwise');
  if (!(hmax > 0)) throw new RangeError('the mesh size has to be above nought');
  const n = outline.length, corner = (i: number) => outline[((i % n) + n) % n], mid = (i: number) => between(corner(i), corner(i + 1), 0.5);
  let twice = 0, cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { const a = corner(i), b = corner(i + 1), k = a[0] * b[1] - b[0] * a[1]; twice += k; cx += (a[0] + b[0]) * k; cy += (a[1] + b[1]) * k; }
  const centre: P = [cx / (3 * twice), cy / (3 * twice)];

  // ---- where each joint goes: a corner, the middle of a side, a place along half a side, or nowhere in particular (-1)
  // half sides are numbered 2i (corner i to the middle of side i) and 2i + 1 (that middle to corner i + 1)
  const fixed = new Array<number>(joined.length).fill(-1), along: { half: number; s: number; joint: number }[] = [];
  const reach = (j: number) => (j < tight.from ? w : Math.min(w, tight.w));
  joined.forEach((p, j) => {
    let best = -1, near = Infinity, where = 0;
    const w = reach(j);
    for (let i = 0; i < n; i++) {
      const a = corner(i), b = corner(i + 1), L = dist(a, b), s = Math.min(L, Math.max(0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L)), d = dist(p, between(a, b, s / L));
      if (d < near - 1e-12) { near = d; best = i; where = s; }
    }
    if (near > w) return;
    const L = dist(corner(best), corner(best + 1));
    if (where <= w) fixed[j] = best; else if (where >= L - w) fixed[j] = (best + 1) % n; else if (Math.abs(where - L / 2) <= w) fixed[j] = n + best;
    else along.push(where < L / 2 ? { half: 2 * best, s: where, joint: j } : { half: 2 * best + 1, s: where - L / 2, joint: j });
  });
  // on each half side: the places kept, in order, and the place each joint is at. First the joints of fixings, each sharing the place
  // before it if that is within w. Then the tight ones, each at a place already kept if one is within its own reach, either side:
  // a node joined afterwards never takes a fixing's joint off its place
  const kept: number[][] = [], share = new Map<number, [number, number]>();
  for (let h = 0; h < 2 * n; h++) {
    kept.push([]);
    const mine = along.filter((x) => x.half === h).sort((a, b) => a.s - b.s || a.joint - b.joint);
    for (const e of mine.filter((x) => x.joint < tight.from)) {
      if (!kept[h].length || e.s - kept[h][kept[h].length - 1] > w) kept[h].push(e.s);
      share.set(e.joint, [h, kept[h][kept[h].length - 1]]);
    }
    for (const e of mine.filter((x) => x.joint >= tight.from)) {
      const there = kept[h].find((q) => Math.abs(q - e.s) <= reach(e.joint));
      if (there === undefined) { kept[h].push(e.s); kept[h].sort((a, b) => a - b); }
      share.set(e.joint, [h, there ?? e.s]);
    }
  }
  const halfLength = (h: number) => dist(corner(h >> 1), corner((h >> 1) + 1)) / 2;
  /** Half side h cut in m: the places along it. Its joints' places first; the rest go one at a time to the gap whose pieces are longest, which is then cut evenly. */
  const cutHalf = (h: number, m: number): number[] => {
    const ends = [0, ...kept[h], halfLength(h)], pieces = ends.slice(1).map(() => 1);
    for (let extra = m - pieces.length; extra > 0; extra--) {
      let g = 0;
      for (let k = 1; k < pieces.length; k++) if ((ends[k + 1] - ends[k]) / pieces[k] > (ends[g + 1] - ends[g]) / pieces[g] * (1 + 1e-12)) g = k;
      pieces[g]++;
    }
    const out = [0];
    pieces.forEach((count, k) => { for (let q = 1; q <= count; q++) out.push(q === count ? ends[k + 1] : ends[k] + (ends[k + 1] - ends[k]) * q / count); });
    return out;
  };

  let m = Math.max(1, ...kept.map((k) => k.length + 1));
  for (;; m++) {
    const at: P[] = [], quads: Cut['quads'] = [], add = (p: P) => { at.push(p); return at.length - 1; };
    for (let i = 0; i < n; i++) add(corner(i));
    for (let i = 0; i < n; i++) add(mid(i));
    const middle = add(centre), nodeOfKept = new Map<string, number>();
    // the nodes along each half side and along each line from the middle of a side to the centre, ends included
    const half: number[][] = [], spoke: number[][] = [];
    for (let h = 0; h < 2 * n; h++) {
      const i = h >> 1, from = h % 2 ? n + i : i, to = h % 2 ? (i + 1) % n : n + i, places = cutHalf(h, m), len = halfLength(h), row = [from];
      for (let k = 1; k < m; k++) { row.push(add(between(at[from], at[to], places[k] / len))); if (kept[h].includes(places[k])) nodeOfKept.set(`${h} ${places[k]}`, row[k]); }
      half.push([...row, to]);
    }
    for (let i = 0; i < n; i++) { const row = [n + i]; for (let k = 1; k < m; k++) row.push(add(between(at[n + i], centre, k / m))); spoke.push([...row, middle]); }
    // the piece at each corner: along side i to its middle (A), back along side i - 1 to its middle (D), and the two lines from those middles to the centre (B, C)
    for (let i = 0; i < n; i++) {
      const before = (i + n - 1) % n, A = half[2 * i], D = [...half[2 * before + 1]].reverse(), B = spoke[i], C = spoke[before], grid: number[][] = [];
      const p00 = at[A[0]], p10 = at[A[m]], p01 = at[D[m]], p11 = at[middle];
      for (let a = 0; a <= m; a++) {
        grid.push([]);
        for (let b = 0; b <= m; b++) {
          if (b === 0) grid[a].push(A[a]); else if (a === 0) grid[a].push(D[b]); else if (a === m) grid[a].push(B[b]); else if (b === m) grid[a].push(C[a]);
          else {
            // between its four sides: each pair of opposite sides blended across, less the four corners blended both ways (counted twice otherwise)
            const x = a / m, y = b / m, pa = at[A[a]], pc = at[C[a]], pd = at[D[b]], pb = at[B[b]];
            grid[a].push(add([0, 1].map((c) => (1 - y) * pa[c] + y * pc[c] + (1 - x) * pd[c] + x * pb[c] - ((1 - x) * (1 - y) * p00[c] + x * (1 - y) * p10[c] + (1 - x) * y * p01[c] + x * y * p11[c])) as P));
          }
        }
      }
      for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) quads.push([grid[a][b], grid[a + 1][b], grid[a + 1][b + 1], grid[a][b + 1]]);
    }
    if (quads.some((q) => q.some((a, k) => dist(at[a], at[q[(k + 1) % 4]]) > hmax * (1 + 1e-9)))) continue;      // a side too long: cut everything once more
    const on = joined.map((p, j) => {
      if (fixed[j] >= 0) return fixed[j];
      const s = share.get(j);
      if (s) return nodeOfKept.get(`${s[0]} ${s[1]}`)!;
      let best = 0; for (let k = 1; k < at.length; k++) if (dist(at[k], p) < dist(at[best], p) - 1e-12) best = k;
      return best;
    });
    return { at, quads, on };
  }
}
