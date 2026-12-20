// The baked fittings and furniture (tools/lab/kits_bake.py): fetched once in the background and turned into geometry.
// Until they arrive the lab draws each one from the simple solids in kits.ts.
import type * as THREE_NS from 'three';

export interface BakedKit { geo: THREE_NS.BufferGeometry; dims: [number, number, number] }
interface Entry { dims: [number, number, number]; nv: number; off: number; ioff: number; ni: number; wide: boolean; groups: [number, number, number][] }

export async function loadKits(THREE: typeof THREE_NS): Promise<Map<string, BakedKit>> {
  const [index, bin] = await Promise.all([fetch('/models/lab/kits.json').then((r) => r.json() as Promise<Record<string, Entry>>), fetch('/models/lab/kits.bin').then((r) => r.arrayBuffer())]);
  const out = new Map<string, BakedKit>(), view = new DataView(bin);
  for (const [name, e] of Object.entries(index)) {
    const pos = new Float32Array(e.nv * 3), nor = new Float32Array(e.nv * 3), col = new Float32Array(e.nv * 3);
    for (let i = 0; i < e.nv; i++) {
      const o = e.off + i * 10;
      for (let a = 0; a < 3; a++) { pos[i * 3 + a] = view.getInt16(o + a * 2, true) / 32767 * e.dims[a] / 2; nor[i * 3 + a] = view.getInt8(o + 6 + a) / 127; }
      const ao = 0.32 + 0.68 * Math.pow(view.getUint8(o + 9) / 255, 0.9); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = ao;     // how much of the sky that corner sees
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(e.wide ? new Uint32Array(bin, e.ioff, e.ni) : new Uint16Array(bin, e.ioff, e.ni), 1));
    for (const [finish, start, count] of e.groups) geo.addGroup(start, count, finish);
    out.set(name, { geo, dims: e.dims });
  }
  return out;
}
