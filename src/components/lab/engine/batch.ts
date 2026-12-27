// Hundreds of broken pieces, drawn in a handful of calls: every piece that wears the same material goes into one big mesh, with a place of
// its own in it and a matrix of its own (three.js BatchedMesh). It grows when it is full and closes its gaps when pieces have gone.
import * as THREE from 'three';
import type { Patchwork } from './shards';
import { alias, shaded } from './alias.ts';

export interface Slot { pool: Pool; geo: number; at: number }
export class Pool {
  mesh: THREE.BatchedMesh; readonly skin: THREE.Material; private count = 512; private verts = 24000; private inds = 72000; private used = 0; private usedI = 0; private live = 0; private dead = 0;
  constructor(private scene: THREE.Scene, public material: THREE.Material, shadow = true) {
    this.skin = alias(material, 'batch'); this.mesh = new THREE.BatchedMesh(this.count, this.verts, this.inds, this.skin); shaded(THREE, this.mesh, 'batch');
    Object.defineProperty(this.mesh, 'colorTexture', { get() { return (this as { _colorsTexture: unknown })._colorsTexture; } });      // (three.js 0.170 asks for it by this name, does not find it, and looks the shader up anew every time)
    this.mesh.frustumCulled = false; this.mesh.sortObjects = material.transparent; this.mesh.castShadow = shadow; this.mesh.receiveShadow = true; scene.add(this.mesh);
  }
  add(p: Patchwork): Slot {
    const nv = p.pos.length / 3, ni = p.idx.length, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2)); g.setIndex(new THREE.Uint32BufferAttribute(p.idx, 1)); g.computeBoundingSphere(); g.computeBoundingBox();
    if (this.used + nv > this.verts || this.usedI + ni > this.inds) {
      if (this.dead > 0.25 * this.used) this.pack();
      if (this.used + nv > this.verts || this.usedI + ni > this.inds) { while (this.used + nv > this.verts) this.verts *= 2; while (this.usedI + ni > this.inds) this.inds *= 2; this.mesh.setGeometrySize(this.verts, this.inds); }
    }
    if (this.live + 1 > this.count) { this.count *= 2; this.mesh.setInstanceCount(this.count); }
    const geo = this.mesh.addGeometry(g), at = this.mesh.addInstance(geo); this.used += nv; this.usedI += ni; this.live++; g.dispose(); return { pool: this, geo, at };
  }
  remove(s: Slot) { const r = this.mesh.getGeometryRangeAt(s.geo) as unknown as { vertexCount: number } | null; this.dead += r?.vertexCount ?? 0; this.mesh.deleteGeometry(s.geo); this.live--; if (!this.live) this.pack(); }
  private pack() {
    this.mesh.optimize(); const m = this.mesh as unknown as { _nextVertexStart: number; _nextIndexStart: number }; if (!this.live) { m._nextVertexStart = 0; m._nextIndexStart = 0; } this.used = m._nextVertexStart; this.usedI = m._nextIndexStart; this.dead = 0;
    const g = this.mesh.geometry; for (const k of Object.keys(g.attributes)) { (g.attributes[k] as THREE.BufferAttribute).clearUpdateRanges(); g.attributes[k].needsUpdate = true; } if (g.index) { g.index.clearUpdateRanges(); g.index.needsUpdate = true; }
  }
  dispose() { this.scene.remove(this.mesh); this.mesh.dispose(); }
}
