// Everything that has been built, drawn in a few dozen strokes. A house is a hundred and fifty parts of three materials each: drawn one by one that is some four hundred orders to the graphics card for every
// picture, and as many again for the shadows, and it is the giving of the orders that takes the time, not the drawing. So the shapes of all parts are put into one long buffer, and whatever wears the same
// material is drawn from it with a single order that lists the stretches to draw and where each of them stands (WEBGL_multi_draw, as three.js's BatchedMesh does it); and the shadow of all of them with one more.
// The triangles, the materials and the picture are the same as before.
//
// A part takes its seat here when nothing sets it apart, a few milliseconds' worth of them in any one picture and only once the shaders for this are ready; until then, and whenever it is carried, burnt or shows
// its stresses, it is drawn by itself. Its panes always are: they have to be drawn after what is behind them.
import type * as THREE_NS from 'three';
import { alias } from './alias.ts';

type M = THREE_NS.Material; type Attr = THREE_NS.BufferAttribute;
/** What a part has to say for itself. now: where it is; reach: how far out from there it goes; sat: all of it is drawn from here. */
export interface Guest { mesh: THREE_NS.Mesh; caster?: THREE_NS.Mesh; off?: boolean; now?: ArrayLike<number>; reach: number; seat?: Seat | null; sat?: boolean; o: { id: number } }
interface Span { at: number; n: number; refs: number; key: object }
interface Draw { slot: number; start: number; count: number }
export interface Seat { slot: number; hall: Hall; hall2: Hall | null; geo: THREE_NS.BufferGeometry; geo2: THREE_NS.BufferGeometry | null; look: M | M[]; holed: M[] | null; look2: M | M[] | null; spans: [Hall, Span, boolean][]; draws: [Face, Draw][]; ver: number; turn: number; seen: boolean }

// a stretch of free places in a long buffer: the first that is wide enough
class Room {
  free: [number, number][]; constructor(public size: number) { this.free = [[0, size]]; }
  take(n: number): number { for (let i = 0; i < this.free.length; i++) { const f = this.free[i]; if (f[1] >= n) { const at = f[0]; f[0] += n; f[1] -= n; if (!f[1]) this.free.splice(i, 1); return at; } } return -1; }
  give(at: number, n: number) { const l = this.free; let i = 0; while (i < l.length && l[i][0] < at) i++; l.splice(i, 0, [at, n]); if (i + 1 < l.length && l[i][0] + l[i][1] === l[i + 1][0]) { l[i][1] += l[i + 1][1]; l.splice(i + 1, 1); } if (i > 0 && l[i - 1][0] + l[i - 1][1] === l[i][0]) { l[i - 1][1] += l[i][1]; l.splice(i, 1); } }
  grow(to: number) { this.give(this.size, to - this.size); this.size = to; }
}
interface Face { mesh: THREE_NS.Mesh & Many; list: Draw[]; cap: number; all: Int32Array; some: Int32Array; ids: Uint32Array; stale: boolean; ready: boolean; shade: boolean }
interface Many { isBatchedMesh: true; _multiDrawStarts: Int32Array; _multiDrawCounts: Int32Array; _multiDrawCount: number; _multiDrawInstances: null; _matricesTexture: THREE_NS.DataTexture; _indirectTexture: THREE_NS.DataTexture; _colorsTexture: null; colorTexture: null }
interface Hall { key: string; geo: THREE_NS.BufferGeometry; names: string[]; verts: Room; inds: Room; spans: Map<object, Span>; faces: Map<M | number, Face> }

export type Crowd = ReturnType<typeof createCrowd>;
export function createCrowd(THREE: typeof THREE_NS, scene: THREE_NS.Scene, warm: (list: THREE_NS.Object3D[]) => Promise<void>, eye: THREE_NS.Camera) {
  const halls = new Map<string, Hall>(), seated = new Set<Guest>(), hidden = new THREE.MeshBasicMaterial({ visible: false }), holes = new WeakMap<M[], M[]>(), BYTES = 4;
  let turn = 0, room = 1024, freeSlots: number[] = [], places = 0, look = new Uint8Array(0), mats = new Float32Array(0), tex!: THREE_NS.DataTexture, moved = false; const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), ball = new THREE.Sphere();
  function plan(n: number) {      // room for so many matrices, and which of them are in the picture
    let s = Math.ceil(Math.sqrt(n * 4) / 4) * 4; s = Math.max(s, 4); const m = new Float32Array(16 * (s * s / 4)), l = new Uint8Array(s * s / 4); m.set(mats); l.set(look); tex?.dispose(); mats = m; look = l; room = s * s / 4; tex = new THREE.DataTexture(m, s, s, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true; halls.forEach((h) => h.faces.forEach((f) => { f.mesh._matricesTexture = tex; }));
  } plan(room);
  const plainM = (m: M) => m.visible && !m.transparent && !(m.alphaTest > 0) && !(m as THREE_NS.MeshStandardMaterial).displacementMap, sideOf = (m: M) => m.shadowSide ?? (m.side === THREE.FrontSide ? THREE.BackSide : m.side === THREE.BackSide ? THREE.FrontSide : THREE.DoubleSide);

  // ---------- the long buffers ----------
  const SKIP = 'color';      // (only the stresses are shown with it, and what shows those is not here)
  function hallOf(g: THREE_NS.BufferGeometry): Hall {
    const names = Object.keys(g.attributes).filter((n) => n !== SKIP).sort(), key = names.map((n) => { const a = g.attributes[n] as Attr; return `${n}:${a.array.constructor.name}${a.itemSize}${a.normalized ? 'n' : ''}`; }).join(); let h = halls.get(key); if (h) return h;
    const V = 131072, I = 524288, geo = new THREE.BufferGeometry(); for (const n of names) { const a = g.attributes[n] as Attr; geo.setAttribute(n, new THREE.BufferAttribute(new (a.array.constructor as Float32ArrayConstructor)(V * a.itemSize), a.itemSize, a.normalized)); } geo.setIndex(new THREE.BufferAttribute(new Uint32Array(I), 1)); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    halls.set(key, (h = { key, geo, names, verts: new Room(V), inds: new Room(I), spans: new Map(), faces: new Map() })); return h;
  }
  function widen(h: Hall, V: number, I: number) {
    const g = h.geo, had = h.names.map((n) => g.attributes[n] as Attr), ix = g.index!; g.dispose(); h.names.forEach((n, i) => { const a = had[i], b = new (a.array.constructor as Float32ArrayConstructor)(V * a.itemSize); b.set(a.array as Float32Array); g.setAttribute(n, new THREE.BufferAttribute(b, a.itemSize, a.normalized)); });
    const b = new Uint32Array(I); b.set(ix.array as Uint32Array); g.setIndex(new THREE.BufferAttribute(b, 1)); if (V > h.verts.size) h.verts.grow(V); if (I > h.inds.size) h.inds.grow(I);
  }
  // the shape of a part goes in once, however many parts have it
  function lay(h: Hall, g: THREE_NS.BufferGeometry, seat: Seat): [Span, Span] {
    const P = g.attributes.position as Attr, key2 = (g.index ?? P) as object, tag = g.index ? key2 : P; let v = h.spans.get(P), i = h.spans.get(tag === P ? g : key2);
    if (!v) { const n = P.count; let at = h.verts.take(n); if (at < 0) { widen(h, Math.max(h.verts.size + n, Math.ceil(h.verts.size * 1.7)), h.inds.size); at = h.verts.take(n); } v = { at, n, refs: 0, key: P }; h.spans.set(P, v); for (const a of h.names) fill(h, a, g.attributes[a] as Attr, v); }
    if (!i) { const n = g.index ? g.index.count : P.count; let at = h.inds.take(n); if (at < 0) { widen(h, h.verts.size, Math.max(h.inds.size + n, Math.ceil(h.inds.size * 1.7))); at = h.inds.take(n); } const to = h.geo.index!, a = to.array as Uint32Array, base = v.at; if (g.index) { const s = g.index.array; for (let k = 0; k < n; k++) a[at + k] = s[k] + base; } else for (let k = 0; k < n; k++) a[at + k] = base + k; to.addUpdateRange(at, n); to.needsUpdate = true; const key = tag === P ? g : key2; i = { at, n, refs: 0, key }; h.spans.set(key, i); }
    v.refs++; i.refs++; seat.spans.push([h, v, true], [h, i, false]); return [v, i];
  }
  function fill(h: Hall, name: string, from: Attr, v: Span) { const to = h.geo.attributes[name] as Attr, k = to.itemSize; (to.array as Float32Array).set(from.array as Float32Array, v.at * k); to.addUpdateRange(v.at * k, v.n * k); to.needsUpdate = true; }

  // ---------- one stroke: all that wears one material, or all that throws a shadow ----------
  function faceOf(h: Hall, m: M | number): Face {
    let f = h.faces.get(m); if (f) return f; const shade = typeof m === 'number', cap = 64, mat = shade ? new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: m as THREE_NS.Side }) : alias(m as M, 'batch'), mesh = new THREE.Mesh(h.geo, mat) as unknown as THREE_NS.Mesh & Many;
    const ids = new Uint32Array(cap), it = new THREE.DataTexture(ids, 8, 8, THREE.RedIntegerFormat, THREE.UnsignedIntType); Object.assign(mesh, { isBatchedMesh: true, _multiDrawStarts: new Int32Array(cap), _multiDrawCounts: new Int32Array(cap), _multiDrawCount: 0, _multiDrawInstances: null, _matricesTexture: tex, _indirectTexture: it, _colorsTexture: null, colorTexture: null });
    mesh.frustumCulled = false; mesh.castShadow = shade; mesh.receiveShadow = !shade; mesh.raycast = () => {}; mesh.matrixAutoUpdate = false; const face: Face = { mesh, list: [], cap, all: new Int32Array(cap), some: new Int32Array(cap), ids, stale: false, ready: false, shade };
    // (out of the corner of a mirror, or from the sun, other parts are seen than from here)
    mesh.onBeforeRender = (_r, _s, c) => { mesh._multiDrawCounts = c === eye ? face.some : face.all; mesh._multiDrawCount = shade ? 0 : face.list.length; }; mesh.onBeforeShadow = () => { mesh._multiDrawCounts = face.all; mesh._multiDrawCount = face.list.length; };
    if (shade) { let d = depths.get(m as number); if (!d) depths.set(m as number, (d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }))); mesh.customDepthMaterial = d; }
    h.faces.set(m, face); mesh._multiDrawCount = 0; const like = shade ? Object.assign(new THREE.Mesh(h.geo, mesh.customDepthMaterial), { isBatchedMesh: true, _multiDrawInstances: null, _colorsTexture: null, colorTexture: null }) : mesh;
    void warm([like as unknown as THREE_NS.Object3D]).then(() => { if (h.faces.get(m) !== face) return; scene.add(mesh); face.ready = true; }); return face;
  }
  const depths = new Map<number, THREE_NS.MeshDepthMaterial>();
  function table(f: Face) {      // the list anew: who is in it has changed
    f.stale = false; const n = f.list.length, m = f.mesh; if (n > f.cap) { let s = 8; while (s * s < n) s *= 2; f.cap = s * s; f.ids = new Uint32Array(f.cap); m._indirectTexture.dispose(); m._indirectTexture = new THREE.DataTexture(f.ids, s, s, THREE.RedIntegerFormat, THREE.UnsignedIntType); m._multiDrawStarts = new Int32Array(f.cap); f.all = new Int32Array(f.cap); f.some = new Int32Array(f.cap); }
    for (let i = 0; i < n; i++) { const d = f.list[i]; m._multiDrawStarts[i] = d.start * BYTES; f.all[i] = Math.max(0, d.count); f.some[i] = look[d.slot] ? f.all[i] : 0; f.ids[i] = d.slot; } m._indirectTexture.needsUpdate = true;
  }

  // ---------- who sits here ----------
  function leave(v: Guest) {
    const s = v.seat; if (!s) return; v.seat = null; v.sat = false; seated.delete(v); if (s.holed && v.mesh.material === s.holed) v.mesh.material = s.look; if (v.caster) v.caster.visible = true;
    for (const [f, d] of s.draws) { const i = f.list.indexOf(d); if (i >= 0) { f.list[i] = f.list[f.list.length - 1]; f.list.pop(); f.stale = true; } } for (const [h, p, isV] of s.spans) if (--p.refs <= 0) { h.spans.delete(p.key); (isV ? h.verts : h.inds).give(p.at, p.n); }
    freeSlots.push(s.slot); look[s.slot] = 0;
  }
  function sit(v: Guest): boolean {
    const g = v.mesh.geometry, M0 = v.mesh.material, L = Array.isArray(M0) ? M0 : [M0], groups = Array.isArray(M0) ? g.groups : null, c = v.caster, plain = L.map(plainM); if (!plain.some(Boolean) || !g.attributes.position || g.morphAttributes.position) return false;
    if (!c && L.some((m) => m.alphaTest > 0)) return false; if (L.some((m) => m.transparent) && !c && v.mesh.onBeforeShadow === THREE.Object3D.prototype.onBeforeShadow) return false;
    const h = hallOf(g), h2 = c ? hallOf(c.geometry) : h; let ready = true; const need = (q: Hall, m: M | number) => { if (!faceOf(q, m).ready) ready = false; };
    if (groups) { for (const x of groups) if (plain[x.materialIndex!] && x.count) need(h, L[x.materialIndex!]); } else need(h, L[0]);
    const C = c ? (Array.isArray(c.material) ? c.material : [c.material]) : L, throws = (m: M | undefined) => !!m && m.visible && !(m.transparent && !c); C.forEach((m) => { if (throws(m)) need(h2, sideOf(m)); }); if (!ready) return false;
    if (!freeSlots.length && places >= room) plan(room * 2); const slot = freeSlots.pop() ?? places++, seat: Seat = { slot, hall: h, hall2: c ? h2 : null, geo: g, geo2: c?.geometry ?? null, look: M0, look2: c?.material ?? null, holed: null, spans: [], draws: [], ver: (g.attributes.position as Attr).version, turn, seen: true }; mats[16 * slot + 15] = 0;
    const put = (q: Hall, m: M | number, start: number, count: number) => { if (!count) return; const f = faceOf(q, m), d = { slot, start, count }; f.list.push(d); f.stale = true; seat.draws.push([f, d]); };
    const [, i] = lay(h, g, seat); if (groups) { for (const x of groups) if (plain[x.materialIndex!]) put(h, L[x.materialIndex!], i.at + x.start, Math.min(x.count, i.n - x.start)); } else put(h, L[0], i.at, i.n);
    // the shadow: of the light model where there is one, and in one go where nothing in it lets the sun through
    const g2 = c ? c.geometry : g, j = c ? lay(h2, g2, seat)[1] : i, many = c ? Array.isArray(c.material) : !!groups; if (many) { let from = -1, end = -1, side = -1; const flush = () => { if (from >= 0) put(h2, side, j.at + from, end - from); from = -1; }; for (const x of [...g2.groups].sort((a, b) => a.start - b.start)) { const m = C[x.materialIndex!]; if (!throws(m)) continue; const s = sideOf(m), n = Math.min(x.count, j.n - x.start); if (from >= 0 && (x.start !== end || s !== side)) flush(); if (from < 0) { from = x.start; side = s; } end = x.start + n; } flush(); } else put(h2, sideOf(C[0]), j.at, j.n);
    if (plain.every(Boolean)) v.sat = true; else { const L0 = M0 as M[]; let q = holes.get(L0); if (!q) holes.set(L0, (q = L0.map((m, k) => (plain[k] ? hidden : m)))); seat.holed = q; }
    v.seat = seat; seated.add(v); return true;
  }
  return {
    get count() { return seated.size; }, get strokes() { let n = 0; halls.forEach((h) => h.faces.forEach((f) => { if (f.list.length) n++; })); return n; }, leave,
    /** Who may sit here now: once whenever something may have changed. ms: how long it may take over showing new ones to their seats. */
    sort(list: Guest[], ms: number) {
      turn++; const t0 = performance.now(); let full = false;
      for (const v of list) {
        const s = v.seat; if (s) { const L = v.mesh.material === s.holed ? s.look : v.mesh.material; if (s.geo === v.mesh.geometry && s.look === L && s.geo2 === (v.caster?.geometry ?? null) && s.look2 === (v.caster?.material ?? null)) { s.turn = turn; } else { v.mesh.material = L; leave(v); } }
        if (!v.seat && !full) { if (sit(v)) v.seat!.turn = turn; if (performance.now() - t0 > ms) full = true; }
        const n = v.seat; if (n) { if (n.holed) { if (v.mesh.material !== n.holed) v.mesh.material = n.holed; v.mesh.castShadow = false; if (v.caster) v.caster.visible = false; } }
      }
      seated.forEach((v) => { if (v.seat!.turn !== turn) leave(v); });
    },
    /** Where they are now: once a picture, before it is drawn. */
    move() {
      if (!seated.size) { halls.forEach((h) => h.faces.forEach((f) => { if (f.stale) table(f); })); return; } eye.updateMatrixWorld(); pv.multiplyMatrices((eye as THREE_NS.PerspectiveCamera).projectionMatrix, eye.matrixWorldInverse); frustum.setFromProjectionMatrix(pv); let news = false;
      seated.forEach((v) => {
        const s = v.seat!, o = 16 * s.slot, p = v.mesh.position, q = v.mesh.quaternion, A = mats, g = s.geo.attributes.position as Attr;
        if (g.version !== s.ver) { s.ver = g.version; for (const [h, sp, isV] of s.spans) if (isV && sp.key === g) { fill(h, 'position', g, sp); if (s.geo.attributes.normal) fill(h, 'normal', s.geo.attributes.normal as Attr, sp); } }
        const x2 = q.x + q.x, y2 = q.y + q.y, z2 = q.z + q.z, xx = q.x * x2, xy = q.x * y2, xz = q.x * z2, yy = q.y * y2, yz = q.y * z2, zz = q.z * z2, wx = q.w * x2, wy = q.w * y2, wz = q.w * z2, k0 = Math.fround(1 - (yy + zz)), k1 = Math.fround(xy + wz), k2 = Math.fround(xz - wy), k4 = Math.fround(xy - wz), k5 = Math.fround(1 - (xx + zz)), px = Math.fround(p.x), py = Math.fround(p.y), pz = Math.fround(p.z);
        if (A[o + 12] !== px || A[o + 13] !== py || A[o + 14] !== pz || A[o] !== k0 || A[o + 1] !== k1 || A[o + 2] !== k2 || A[o + 4] !== k4 || A[o + 5] !== k5 || A[o + 15] !== 1) { A[o] = k0; A[o + 1] = k1; A[o + 2] = k2; A[o + 3] = 0; A[o + 4] = k4; A[o + 5] = k5; A[o + 6] = yz + wx; A[o + 7] = 0; A[o + 8] = xz + wy; A[o + 9] = yz - wx; A[o + 10] = 1 - (xx + yy); A[o + 11] = 0; A[o + 12] = px; A[o + 13] = py; A[o + 14] = pz; A[o + 15] = 1; moved = true; }
        const n = v.now, c = ball.center; if (n) c.set(n[0], n[1], n[2]); else c.copy(p); ball.radius = v.reach; const see = !v.off && frustum.intersectsSphere(ball) ? 1 : 0; if (look[s.slot] !== see) { look[s.slot] = see; news = true; }
        const there = !v.off; if (s.seen !== there) { s.seen = there; for (const [f, d] of s.draws) { d.count = there ? Math.abs(d.count) : -Math.abs(d.count); f.stale = true; } }
      });
      if (moved) { tex.needsUpdate = true; moved = false; }
      halls.forEach((h) => h.faces.forEach((f) => { if (f.stale) table(f); else if (news && !f.shade) for (let i = 0; i < f.list.length; i++) { f.some[i] = look[f.list[i].slot] ? f.all[i] : 0; } if (f.mesh.visible !== f.list.length > 0) f.mesh.visible = f.list.length > 0; }));
    },
    /** Materials that nobody here wears any more. */
    trim() { halls.forEach((h) => h.faces.forEach((f, m) => { if (f.list.length || f.shade || !f.ready) return; scene.remove(f.mesh); f.mesh._indirectTexture.dispose(); h.faces.delete(m); })); },
    drop() { Array.from(seated).forEach(leave); halls.forEach((h) => { h.faces.forEach((f) => { scene.remove(f.mesh); f.mesh._indirectTexture.dispose(); if (f.shade) (f.mesh.material as M).dispose(); }); h.geo.dispose(); }); halls.clear(); freeSlots = []; places = 0; },
    dispose() { this.drop(); tex.dispose(); hidden.dispose(); depths.forEach((d) => d.dispose()); },
  };
}
