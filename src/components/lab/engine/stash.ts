// What was written down of a disaster, made small enough to keep: the steps as one run of bytes, the numbers turned so that like bytes lie together (they squeeze far better that way),
// and back again. Nothing here knows about the page or about where it is kept.
type Arr = Float32Array | Float64Array | Int32Array | Int16Array | Uint8Array | Uint16Array | Uint32Array | Int8Array;
const KINDS: [string, { new(b: ArrayBuffer, o?: number, n?: number): Arr; new(n: number): Arr; BYTES_PER_ELEMENT: number }][] = [['f4', Float32Array], ['f8', Float64Array], ['i4', Int32Array], ['i2', Int16Array], ['u1', Uint8Array], ['u2', Uint16Array], ['u4', Uint32Array], ['i1', Int8Array]];
const kindOf = (a: ArrayBufferView) => KINDS.find(([, C]) => a instanceof C)?.[0];

/** One run of bytes from anything made of plain things and rows of numbers. */
export function freeze(v: unknown): Uint8Array {
  const rows: { k: string; a: Arr; at: number }[] = []; let size = 0;
  const text = JSON.stringify(v, (_k, x: unknown) => { if (ArrayBuffer.isView(x)) { const k = kindOf(x); if (!k) return null; const a = x as Arr; rows.push({ k, a, at: size }); size += a.byteLength; return { '~': rows.length - 1 }; } return x; });
  const head = new TextEncoder().encode(JSON.stringify({ rows: rows.map((r) => [r.k, r.a.length, r.at]), text })), out = new Uint8Array(8 + head.length + size); new DataView(out.buffer).setUint32(0, head.length, true); new DataView(out.buffer).setUint32(4, size, true); out.set(head, 8);
  for (const r of rows) { const w = r.a.BYTES_PER_ELEMENT, n = r.a.length, src = new Uint8Array(r.a.buffer, r.a.byteOffset, r.a.byteLength), to = 8 + head.length + r.at; if (w === 1) out.set(src, to); else for (let b = 0; b < w; b++) for (let i = 0, j = to + b * n; i < n; i++) out[j + i] = src[i * w + b]; }
  return out;
}
/** And what it was, from the bytes. */
export function thaw(bytes: Uint8Array): unknown {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), hl = dv.getUint32(0, true), head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + hl))) as { rows: [string, number, number][]; text: string }, base = 8 + hl;
  const made = head.rows.map(([k, n, at]) => { const C = KINDS.find((x) => x[0] === k)![1], a = new C(n), w = C.BYTES_PER_ELEMENT, dst = new Uint8Array(a.buffer), from = base + at; if (w === 1) dst.set(bytes.subarray(from, from + n)); else for (let b = 0; b < w; b++) for (let i = 0, j = from + b * n; i < n; i++) dst[i * w + b] = bytes[j + i]; return a; });
  return JSON.parse(head.text, (_k, x: unknown) => (x && typeof x === 'object' && '~' in (x as object) && typeof (x as { '~': unknown })['~'] === 'number' ? made[(x as { '~': number })['~']] : x));
}

// ---------- the steps of a disaster ----------
// From one step to the next most numbers hardly change, or not at all. So before a run of steps is squeezed, every row of numbers is set against the row the same part had last: what is left is
// mostly noughts, and those cost next to nothing. The first row of a part in a run stands as it is, so that every run can be opened by itself.
import type { Take } from './record.ts';
type Rows = { id: Int32Array; v: Float32Array | Uint32Array };
const bits = (a: Float32Array | Uint32Array) => new Uint32Array(a.buffer, a.byteOffset, a.length);
function turn(r: Rows | undefined, last: Map<number, Uint32Array>, back: boolean): void {
  if (!r || !r.id.length) return; const w = r.v.length / r.id.length, src = bits(r.v), out = new Uint32Array(src.length);
  for (let k = 0, j = 0; k < r.id.length; k++, j += w) { let was = last.get(r.id[k]); if (!was || was.length !== w) last.set(r.id[k], (was = new Uint32Array(w))); for (let i = 0; i < w; i++) { const x = src[j + i] ^ was[i]; out[j + i] = x; was[i] = back ? x : src[j + i]; } }
  r.v = back ? new Float32Array(out.buffer) : out;
}
function step16(a: Int16Array | Uint8Array, was: (Int16Array | Uint8Array) | undefined, back: boolean): Int16Array | Uint8Array {
  if (!was || was.length !== a.length) return a; const out = a.slice(); if (back) for (let i = 0; i < a.length; i++) out[i] = a[i] + was[i]; else for (let i = 0; i < a.length; i++) out[i] = a[i] - was[i]; return out;
}
/** Sets steps against the ones before them, one after another (or, with `back`, makes them what they were again). The steps given are left as they are. */
export function createFold(back = false): (T: Take) => Take {
  const pose = new Map<number, Uint32Array>(), nums = new Map<number, Uint32Array>(), fire = new Map<number, Uint32Array>(), use = new Map<number, Uint32Array>(), scale = new Map<number, Uint32Array>(), bent = new Map<number, { q: Int16Array; k: Float32Array }>(), dent = new Map<number, { u: Int16Array; uk: number; h: Int16Array; hk: number }>();
  let flow: NonNullable<Take['flow']> | null = null, wind: Int16Array | null = null;
  return (T0) => {
    const T = { ...T0 } as Take & { windQ?: Int16Array };
    for (const [k, m] of [['pose', pose], ['nums', nums], ['fire', fire], ['use', use]] as const) if (T[k]) { const r = { id: T[k]!.id, v: T[k]!.v } as Rows; turn(r, m, back); (T as unknown as Record<string, Rows>)[k] = r; }
    if (T.bend) {
      // a member's bend: nine rows of sixteen-bit steps, each with the size of its step; a row whose step is the size it was last time is set against what it was then
      // (kept, a bend need not be finer than it can be seen: a four-thousandth of the most there is for the shape, a two-hundred-and-fiftieth for how hard it works)
      let B = T.bend; if (!back) { const q0 = B.q, k0 = B.k, n0 = B.id.length, per0 = q0.length / Math.max(1, n0) / 9, q1 = new Int16Array(q0.length), k1 = new Float32Array(k0.length); for (let r = 0; r < n0; r++) for (let a = 0; a < 9; a++) { const sh = a < 5 ? 16 : 256, o = (r * 9 + a) * per0; k1[r * 9 + a] = k0[r * 9 + a] * sh; for (let i = 0; i < per0; i++) q1[o + i] = Math.round(q0[o + i] / sh); } B = { id: B.id, q: q1, k: k1 }; }
      const n = B.id.length, w = B.q.length / Math.max(1, n), per = w / 9, q = new Int16Array(B.q.length), ks = { id: B.id, v: B.k.slice() as Float32Array | Uint32Array }; turn(ks, scale, back); const real = back ? (ks.v as Float32Array) : B.k;
      for (let k = 0, j = 0; k < n; k++, j += w) {
        let was = bent.get(B.id[k]); if (!was || was.q.length !== w) bent.set(B.id[k], (was = { q: new Int16Array(w), k: new Float32Array(9).fill(NaN) }));
        for (let a = 0; a < 9; a++) { const same = was.k[a] === real[9 * k + a], o = j + a * per; for (let i = 0; i < per; i++) { const x = same ? (back ? B.q[o + i] + was.q[a * per + i] : B.q[o + i] - was.q[a * per + i]) : B.q[o + i]; q[o + i] = x; was.q[a * per + i] = back ? q[o + i] : B.q[o + i]; } was.k[a] = real[9 * k + a]; }
      }
      T.bend = { id: B.id, q, k: ks.v as Float32Array };
    }
    if (T.cars) T.cars = T.cars.map((c) => {
      if (!c.u || !c.hurt) return c; let was = dent.get(c.id); const uk = c.uk ?? 1, hk = c.hk ?? 1; if (!was || was.u.length !== c.u.length) dent.set(c.id, (was = { u: new Int16Array(c.u.length), uk: NaN, h: new Int16Array(c.hurt.length), hk: NaN }));
      const u = was.uk === uk ? step16(c.u, was.u, back) as Int16Array : c.u, h = was.hk === hk ? step16(c.hurt, was.h, back) as Int16Array : c.hurt; was.u = back ? u : c.u; was.h = back ? h : c.hurt; was.uk = uk; was.hk = hk; return { ...c, u, hurt: h };
    });
    if (T.flow) { const f = T.flow, now = { ...f, eta: step16(f.eta, flow?.eta, back) as Int16Array, U: step16(f.U, flow?.U, back) as Int16Array, V: step16(f.V, flow?.V, back) as Int16Array, foam: step16(f.foam, flow?.foam, back) as Uint8Array }; flow = back ? now : f; T.flow = now; }
    // the wind is only ever looked at (dust, rain, flying bits): to the nearest two centimetres a second is plenty
    if (!back && T.wind) { const v = T.wind.v, q = new Int16Array(v.length); for (let i = 0; i < v.length; i++) q[i] = Math.max(-32767, Math.min(32767, Math.round(v[i] * 50))); T.windQ = step16(q, wind ?? undefined, false) as Int16Array; wind = q; T.wind = { at: T.wind.at, v: new Float32Array(0) }; }
    else if (back && T.windQ && T.wind) { const q = step16(T.windQ, wind ?? undefined, true) as Int16Array, v = new Float32Array(q.length); for (let i = 0; i < q.length; i++) v[i] = q[i] / 50; wind = q; T.wind = { at: T.wind.at, v }; delete T.windQ; }
    return T;
  };
}
export const fold = (takes: Take[], back = false): Take[] => takes.map(createFold(back));
