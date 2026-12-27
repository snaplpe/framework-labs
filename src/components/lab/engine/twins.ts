// Things that look exactly alike, drawn together. A glass front has a hundred and thirty units of seven surfaces each: drawn one by one that is a thousand calls to the graphics card for
// every picture, and as many again for their shadows; drawn as copies of one it is seven. A part leaves its twins and is drawn by itself the moment anything sets it apart: a dent, a burn, being
// carried, showing its stresses. The first time it takes a moment to get the shaders ready for this, and until then every one of them goes on being drawn by itself.
import type * as THREE_NS from 'three';
import { alias, shaded } from './alias.ts';

export interface Lone { mesh: THREE_NS.Mesh; caster?: THREE_NS.Mesh; twin?: boolean; paired?: boolean; off?: boolean; key?: string; keyG?: unknown; keyM?: unknown }
interface Set2 { main: THREE_NS.InstancedMesh; cast: THREE_NS.InstancedMesh | null; ready: boolean; cap: number; at: Lone[]; seen: number; gone?: boolean }
export interface Twins {
  sort(list: Lone[]): void;                // who is drawn with whom: once whenever something may have changed (only what may have twins is in the list)
  move(): void;                            // where they are now: once a picture, before it is drawn
  drop(): void; dispose(): void; readonly count: number;
}

export function createTwins(THREE: typeof THREE_NS, scene: THREE_NS.Scene, warm: (list: THREE_NS.Object3D[]) => Promise<void>): Twins {
  const sets = new Map<string, Set2>(), LEAST = 4, M = new THREE.Matrix4(), hidden = new THREE.Matrix4().makeScale(0, 0, 0); let turn = 0, count = 0;
  const keyOf = (v: Lone) => { const g = v.mesh.geometry, m = v.mesh.material; if (v.keyG === g && v.keyM === m && v.key) return v.key; v.keyG = g; v.keyM = m; return (v.key = `${g.id}|${Array.isArray(m) ? m.map((x) => x.id).join() : m.id}|${v.caster ? v.caster.geometry.id : v.mesh.castShadow ? 1 : 0}`); };
  const away = (s: Set2) => { s.gone = true; for (const m of [s.main, s.cast]) if (m) { scene.remove(m); m.dispose(); } };
  function make(v: Lone, n: number): Set2 {
    const cap = Math.max(8, Math.ceil(n * 1.25)), copy = (of: THREE_NS.Mesh) => { const m = new THREE.InstancedMesh(of.geometry, alias(of.material as THREE_NS.Material, 'copies'), cap); shaded(THREE, m, 'copies'); m.count = 0; m.frustumCulled = false; m.renderOrder = of.renderOrder; m.receiveShadow = of.receiveShadow; m.castShadow = of.castShadow; m.onBeforeShadow = of.onBeforeShadow; m.onAfterShadow = of.onAfterShadow; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); return m; };
    const s: Set2 = { main: copy(v.mesh), cast: v.caster ? copy(v.caster) : null, ready: false, cap, at: [], seen: turn };
    // (the shaders for copies are not those for a single one)
    const both = [s.main, s.cast].filter(Boolean) as THREE_NS.InstancedMesh[]; both.forEach((m) => { m.count = 1; m.setMatrixAt(0, hidden); });
    void warm(both).then(() => { if (s.gone) return; both.forEach((m) => { m.count = 0; m.visible = false; scene.add(m); }); s.ready = true; }); return s;
  }
  return {
    get count() { return count; },
    sort(list) {
      turn++; const by = new Map<string, Lone[]>(); for (const v of list) { const k = keyOf(v), l = by.get(k); if (l) l.push(v); else by.set(k, [v]); } count = 0;
      by.forEach((l, k) => {
        if (l.length < LEAST) { for (const v of l) v.twin = v.paired = false; return; } let s = sets.get(k); if (!s || s.cap < l.length) { const old = s; sets.set(k, (s = make(l[0], l.length))); if (old) { old.seen = turn; sets.set(`${k}|old`, old); } }
        s.seen = turn; s.at = l; const by2 = s.ready; for (const v of l) { v.twin = by2; v.paired = true; } if (by2) count += l.length;
      });
      sets.forEach((s, k) => { if (s.seen === turn && !k.endsWith('|old')) return; for (const m of [s.main, s.cast]) if (m) { m.count = 0; m.visible = false; } if (turn - s.seen > 600 || k.endsWith('|old')) { away(s); sets.delete(k); } });
    },
    move() {
      sets.forEach((s) => {
        if (!s.ready || s.seen !== turn) return; let n = 0, changed = false; const a = s.main.instanceMatrix.array as Float32Array;
        for (const v of s.at) { if (!v.twin || v.off) continue; M.compose(v.mesh.position, v.mesh.quaternion, v.mesh.scale); const e = M.elements; for (let i = 0, o = 16 * n; i < 16; i++) if (a[o + i] !== Math.fround(e[i])) { changed = true; a[o + i] = e[i]; } n++; }
        if (s.main.count !== n) changed = true; s.main.count = n; s.main.visible = n > 0; if (changed) s.main.instanceMatrix.needsUpdate = true;
        if (s.cast) { s.cast.count = n; s.cast.visible = n > 0; if (changed) { (s.cast.instanceMatrix.array as Float32Array).set(a.subarray(0, 16 * n)); s.cast.instanceMatrix.needsUpdate = true; } }
      });
    },
    drop() { sets.forEach(away); sets.clear(); count = 0; },
    dispose() { this.drop(); },
  };
}
