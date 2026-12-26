// What touches the ground leaves its mark. Everything in the lab is looked at from below, through the ground, and how low it reaches at every spot is written down: grass bends away from it,
// snow and sand keep its shape, and where a house stands nothing grows or lies. The pointer and whoever walks about leave marks of their own.
import type * as THREE_NS from 'three';
import type { Uniforms } from './air';
import type { Cast } from './cast';

type T3 = typeof THREE_NS;
export const TRACE = 48;                                     // metres of ground that are watched, round the middle of the slab
/** For shaders. marksAt(p): x how high things clear the ground there (m; 9: nothing above), y 1 in the open and 0 where something stands on the ground, z how high soft ground still stands (m, up to `deep`), w how much open sky there is overhead. */
export const MARKS = `
  uniform sampler2D tMarks; uniform vec4 uMarks; uniform vec2 uMarksAt;      // uMarks: 1 / metres, how deep the soft ground is, one texel, 0; uMarksAt: the middle of what is watched
  vec4 marksAt(vec2 p) { vec2 u = (p - uMarksAt) * uMarks.x + 0.5, e = min(u, 1.0 - u); if (min(e.x, e.y) <= 0.0) return vec4(9.0, 1.0, uMarks.y, 1.0); return mix(vec4(9.0, 1.0, uMarks.y, 1.0), textureLod(tMarks, u, 0.0), smoothstep(0.0, 0.02, min(e.x, e.y))); }
  vec2 marksLean(vec2 p) { vec2 u = (p - uMarksAt) * uMarks.x + 0.5, d = vec2(uMarks.z * 3.0, 0.0); vec2 g = vec2(min(textureLod(tMarks, u + d.xy, 0.0).x, 1.0) - min(textureLod(tMarks, u - d.xy, 0.0).x, 1.0), min(textureLod(tMarks, u + d.yx, 0.0).x, 1.0) - min(textureLod(tMarks, u - d.yx, 0.0).x, 1.0)); return clamp(g, -1.0, 1.0); }
  // how the soft ground slopes where it has been pressed (metres per metre)
  vec2 marksSlope(vec2 p) { vec2 u = (p - uMarksAt) * uMarks.x + 0.5, d = vec2(uMarks.z, 0.0), e = min(u, 1.0 - u); if (min(e.x, e.y) <= 0.01) return vec2(0.0); return vec2(textureLod(tMarks, u + d.xy, 0.0).z - textureLod(tMarks, u - d.xy, 0.0).z, textureLod(tMarks, u + d.yx, 0.0).z - textureLod(tMarks, u - d.yx, 0.0).z) / (2.0 * uMarks.z) * uMarks.x; }
`;
export interface Stamp { x: number; z: number; r: number; deep: number; dir?: number; long?: number; to?: [number, number] }      // a round dent, a longish one (a foot), or a groove to a point
export interface Trace { uniforms: Uniforms; wash(glsl: string, u: Uniforms): void;      // wash: `float washed(vec2 p)`, how fast something (the sea) smooths the ground out there, m/s
  stamp(s: Stamp): void; stir(): void; update(dt: number): void; heal: number; deep: number; spring: number; clear(): void; under: THREE_NS.Texture | null; dispose(): void }

export function createTrace(THREE: T3, renderer: THREE_NS.WebGLRenderer, o: { scene: THREE_NS.Scene; cast: Cast; max: boolean; deep: number; heal: number; spring?: number; centre?: [number, number] }): Trace {
  const n = o.max ? 2048 : 1024, HIGH = 12, LOW = -0.35, light = new THREE.DirectionalLight(0xffffff, 0); const [cx, cz] = o.centre ?? [0, 0]; light.position.set(cx, LOW - 0.1, cz); light.target.position.set(cx, 1, cz); light.castShadow = true;
  const c = light.shadow.camera; Object.assign(c, { left: TRACE / 2, right: -TRACE / 2, top: TRACE / 2, bottom: -TRACE / 2, near: 0.1, far: 0.1 + HIGH - LOW }); light.shadow.mapSize.set(n, n); light.up.set(0, 0, 1); const eyes = new THREE.Camera(); eyes.layers.set(0);       // (what belongs to the place is on another layer: only the lab's own things count)
  const target = () => new THREE.WebGLRenderTarget(n, n, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false }); let a = target(), b = target(); const uniforms: Uniforms = { tMarks: { value: a.texture }, uMarks: { value: new THREE.Vector4(1 / TRACE, o.deep, 1 / n, 0) }, uMarksAt: { value: new THREE.Vector2(cx, cz) } };
  const stage = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), stamps: THREE_NS.Vector4[] = Array.from({ length: 12 }, () => new THREE.Vector4());
  const mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tWas: { value: null }, tUnder: { value: null }, uM: { value: new THREE.Matrix4() }, uP: { value: new THREE.Vector4(LOW, HIGH - LOW, 0, 0) }, uQ: { value: new THREE.Vector4() }, uS: { value: stamps }, uN: { value: 0 }, uFresh: { value: 1 }, uMarksAt: uniforms.uMarksAt } as Uniforms as never,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `#include <packing>
      varying vec2 vUv; uniform sampler2D tWas, tUnder; uniform mat4 uM; uniform vec4 uP, uQ, uS[12]; uniform int uN; uniform float uFresh; uniform vec2 uMarksAt; float washed(vec2 p) { return 0.0; }      // uQ: how much springs back this time, how much heals, how deep the ground is soft
      float under(vec2 p) { vec4 q = uM * vec4(p.x, 0.0, p.y, 1.0); float d = unpackRGBAToDepth(texture2D(tUnder, q.xy)); return d >= 0.9999 ? 20.0 : uP.x + d * uP.y; }
      // how much of the sky is left over p: what hangs high up takes less of it than what is close overhead, and its edge is a soft one
      float hides(float h, float d) { return h > 15.0 ? 0.0 : (1.0 - 0.9 * smoothstep(0.6, 11.0, h)) * clamp(1.7 * h / d, 0.0, 1.0); }
      float skyOver(vec2 p, float u) {
        float s = u > 15.0 ? 0.0 : 1.0 - 0.9 * smoothstep(0.6, 11.0, u); if (u < 0.3) return 1.0 - s; float sum = 2.0 * s;
        for (int k = 0; k < 12; k++) { float r = k < 4 ? 0.5 : k < 8 ? 1.5 : 3.2, t = float(k) * 1.5708 + (k < 4 ? 0.0 : k < 8 ? 0.5236 : 1.0472); sum += hides(under(p + r * vec2(cos(t), sin(t))), r); }
        return 1.0 - sum / 14.0; }
      void main() {
        vec2 p = (vUv - 0.5) * ${TRACE.toFixed(1)} + uMarksAt; vec4 w = uFresh > 0.5 ? vec4(9.0, 1.0, uQ.z, 1.0) : texture2D(tWas, vUv); float u = under(p), low = u; for (int k = 0; k < 4; k++) { vec2 d = vec2(k < 2 ? 1.0 : -1.0, k % 2 == 0 ? 1.0 : -1.0) * ${(TRACE * 0.75).toFixed(2)} / float(textureSize(tWas, 0).x); low = min(low, under(p + d)); }
        float open = skyOver(p, u), x = min(w.x + uQ.x, min(low, 9.0)), fill = uQ.y + washed(p) * uQ.w, z = w.z < uQ.z ? min(w.z + fill, uQ.z) : max(w.z - fill - uQ.y * 2.0, uQ.z); if (u < uQ.z + 0.02) z = min(z, max(0.0, u));
        for (int i = 0; i < uN; i++) { vec4 s = uS[2 * i], e = uS[2 * i + 1]; vec2 d = p - s.xy; float k; if (e.w > 0.5) { vec2 t = e.xy - s.xy; float l = dot(t, t); d -= t * clamp(dot(d, t) / max(l, 1e-6), 0.0, 1.0); k = length(d) / s.z; } else { vec2 r = vec2(d.x * e.x + d.y * e.y, -d.x * e.y + d.y * e.x); r.y /= max(e.z, 1.0); float waist = 1.0 + 0.22 * sin(clamp(r.y / s.z, -1.0, 1.0) * 2.6 + 0.6) * step(1.5, e.z); k = length(vec2(r.x * waist, r.y)) / s.z; } float dent = s.w * (1.0 - smoothstep(0.62, 1.0, k)), rim = s.w * 0.36 * smoothstep(0.94, 1.12, k) * (1.0 - smoothstep(1.15, 1.75, k)); if (rim > 0.0 && u > 1.0) z = max(z, min(z + rim * 0.5, uQ.z + rim)); if (dent > 0.0) { z = min(z, max(0.0, uQ.z - dent)); x = min(x, max(0.0, 0.10 + 0.5 * k)); } }
        gl_FragColor = vec4(x, u < 0.05 ? 0.0 : min(1.0, w.y + 0.2), z, mix(w.w, open, 0.35)); }` });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false; stage.add(quad); let stirred = true, live = 1.5, waiting: Stamp[] = [], fresh = true, dead = false, washing = false;
  return {
    uniforms, heal: o.heal, deep: o.deep, spring: o.spring ?? 0.35, get under() { return light.shadow.map?.texture ?? null; },
    wash(glsl, u) { mat.fragmentShader = mat.fragmentShader.replace('float washed(vec2 p) { return 0.0; }', glsl); Object.assign(mat.uniforms, u); mat.needsUpdate = true; washing = true; },
    stamp(s) { waiting.push(s); live = Math.max(live, 1); }, stir() { stirred = true; live = 3; }, clear() { fresh = true; stirred = true; live = 2; },
    update(dt) {
      if (dead || (live <= 0 && !waiting.length && !washing)) return; live -= dt; const u = mat.uniforms;
      if (stirred || !light.shadow.map) { stirred = false; o.cast(light, o.scene, eyes); }
      if (!light.shadow.map) return; u.tWas.value = a.texture; u.tUnder.value = light.shadow.map.texture; u.uM.value.copy(light.shadow.matrix); u.uQ.value.set(this.spring * dt, this.heal * dt, this.deep, dt); u.uFresh.value = fresh ? 1 : 0; (uniforms.uMarks.value as THREE_NS.Vector4).y = this.deep; fresh = false; let k = 0;
      for (const s of waiting.splice(0, 6)) { stamps[2 * k].set(s.x, s.z, s.r, s.deep); if (s.to) stamps[2 * k + 1].set(s.to[0], s.to[1], 1, 1); else { const d = s.dir ?? 0; stamps[2 * k + 1].set(Math.cos(d), Math.sin(d), (s.long ?? 1), 0); } k++; } u.uN.value = k;
      const old = renderer.getRenderTarget(); renderer.setRenderTarget(b); renderer.render(stage, cam); renderer.setRenderTarget(old); [a, b] = [b, a]; uniforms.tMarks.value = a.texture;
    },
    dispose() { dead = true; a.dispose(); b.dispose(); light.shadow.map?.dispose(); light.dispose(); mat.dispose(); quad.geometry.dispose(); },
  };
}
