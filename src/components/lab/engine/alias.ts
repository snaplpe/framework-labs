// The same material under a second name. A shader is made for one way of drawing: single things, copies of one (InstancedMesh), or many shapes in one buffer (BatchedMesh). A material that is used
// in two of these ways in the same picture has the renderer look its shader up anew at every change from one to the other, which came to a tenth of the time a picture took. So copies and batches get
// the material under a name of their own: everything about it is read from the original, whatever that becomes, and only the renderer keeps a separate card for it.
import type * as THREE_NS from 'three';

type M = THREE_NS.Material; const kin = new WeakMap<M, Map<string, M>>(); let next = 1 << 28;
function second(m: M, way: string): M {
  let l = kin.get(m); if (!l) kin.set(m, (l = new Map())); let c = l.get(way); if (c) return c; let more = 0;
  c = Object.create(m, {
    id: { value: next++ }, uuid: { value: `${m.uuid}~${way}`, writable: true }, _listeners: { value: undefined, writable: true, configurable: true },
    version: { get: () => m.version + more, set: (v: number) => { more = v - m.version; }, configurable: true },      // (the renderer marks it now and then; and whatever is changed on the original counts here too)
  }) as M;
  m.addEventListener('dispose', () => { c!.dispatchEvent({ type: 'dispose' } as never); }); l.set(way, c); return c;
}
export function alias<T extends M | M[]>(m: T, way: 'copies' | 'batch'): T { return (Array.isArray(m) ? m.map((x) => second(x, way)) : second(m as M, way)) as T; }

// The same goes for what is drawn into the shadows, where all of them share one material. (What has holes cut into it, like leaves, keeps the way that knows of them.)
const deep = new Map<string, THREE_NS.MeshDepthMaterial>();
export function shaded(THREE: typeof THREE_NS, mesh: THREE_NS.Mesh, way: 'copies' | 'batch') {
  const l = Array.isArray(mesh.material) ? mesh.material : [mesh.material]; if (l.some((m) => m.alphaTest > 0 || (m as THREE_NS.MeshStandardMaterial).alphaMap || (m as THREE_NS.MeshStandardMaterial).displacementMap)) return;
  let d = deep.get(way); if (!d) deep.set(way, (d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }))); mesh.customDepthMaterial = d;
}
