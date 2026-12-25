// Fallen leaves and petals: they lie where they have come down, on the ground and on the water. The pointer whirls them up, a gust takes a few along, and they come down again somewhere else.
import type * as THREE_NS from 'three';
import { LIT, NOISE, OUT } from './glsl';
import type { Air, Uniforms } from './air';
import type { Land } from './land';

type T3 = typeof THREE_NS;
export interface LitterOptions {
  land: Land; count: number; map: THREE_NS.Texture; rects: number[][]; thru: number;      // the picture they are cut from: u, v, width, height of each (v from the top)
  size: [number, number]; at(r: () => number): [number, number] | null;                   // where one lies (null: ask again)
  lift?: number;                                                                           // they lie in grass, up to this high over the ground
  curl?: number; tints?: [number, number, number][]; level?: number;                       // level: how high the water stands
  drop?(x: number, z: number): void;                                                       // one has come down on the water
}
export interface Litter { mesh: THREE_NS.Mesh; poke(p: [number, number, number], v: [number, number]): void; puff(x: number, z: number, r: number, k: number): void; update(dt: number): void; dispose(): void }
export function createLitter(THREE: T3, air: Air, o: LitterOptions): Litter {
  let sd = 6151; const R = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; }; const n = o.count, X = new Float32Array(n * 4), Q = new Float32Array(n * 4), C = new Float32Array(n * 4), tints = o.tints ?? [[1, 1, 1]], live = new Map<number, { v: [number, number, number]; w: [number, number, number]; t: number }>(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e = new THREE.Euler();
  const lie = (i: number, a: number) => { const x = X[4 * i], z = X[4 * i + 2], h = o.land.height(x, z), wet = o.level !== undefined && h < o.level; X[4 * i + 1] = wet ? o.level! + 0.004 : h + 0.006 + (0.010 + (o.lift ?? 0)) * C[4 * i + 3]; const dx = o.land.height(x + 0.1, z) - o.land.height(x - 0.1, z), dz = o.land.height(x, z + 0.1) - o.land.height(x, z - 0.1), k = wet ? 0.03 : 0.30; q.setFromEuler(e.set(-Math.atan2(dz, 0.2) * (wet ? 0 : -1) + (R() - 0.5) * k, a, Math.atan2(dx, 0.2) * (wet ? 0 : 1) + (R() - 0.5) * k, 'XZY')); Q.set([q.x, q.y, q.z, q.w], 4 * i); };
  for (let i = 0; i < n; i++) { let p: [number, number] | null = null; for (let k = 0; k < 40 && !p; k++) p = o.at(R); p ??= [0, -999]; X.set([p[0], 0, p[1], o.size[0] + (o.size[1] - o.size[0]) * R()], 4 * i); const t = tints[Math.floor(R() * tints.length)], g = 0.8 + 0.4 * R(); C.set([Math.floor(R() * o.rects.length), t[0] * g, t[1] * g, R()], 4 * i); lie(i, R() * 6.2832); }
  const m = 3, P: number[] = [], I: number[] = []; for (let b = 0; b <= m; b++) for (let a = 0; a <= m; a++) P.push(a / m - 0.5, 0, b / m - 0.5); for (let b = 0; b < m; b++) for (let a = 0; a < m; a++) { const c = b * (m + 1) + a; I.push(c, c + m + 1, c + 1, c + 1, c + m + 1, c + m + 2); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setIndex(I); const A = new THREE.InstancedBufferAttribute(X, 4).setUsage(THREE.DynamicDrawUsage), B = new THREE.InstancedBufferAttribute(Q, 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('pos', A); g.setAttribute('rot', B); g.setAttribute('kind', new THREE.InstancedBufferAttribute(C, 4)); g.instanceCount = n;
  const u: Uniforms = { ...air.uniforms, tSheet: { value: o.map }, uRects: { value: o.rects.map((r) => new THREE.Vector4(...(r as [number, number, number, number]))) }, uCurl: { value: o.curl ?? 0.25 }, uBlue: { value: 1 } };
  const vs = `#include <packing>\n${NOISE} ${LIT} attribute vec4 pos, rot, kind; uniform vec4 uRects[${o.rects.length}]; uniform float uCurl; varying vec2 vUv; varying vec3 vP, vN, vC; vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
      void main() { vec4 r = uRects[int(kind.x + 0.5)]; vUv = vec2(r.x + (position.x + 0.5) * r.z, 1.0 - (r.y + (position.z + 0.5) * r.w)); vec3 p = position; p.x *= r.z / r.w; float c = uCurl * (0.3 + 1.4 * fract(kind.w * 7.3)), s = kind.w > 0.5 ? 1.0 : -0.6; p.y = c * s * (p.x * p.x * 1.3 + p.z * p.z * 0.8) + 0.12 * c * sin(p.x * 9.0 + kind.w * 40.0); vec3 n = normalize(vec3(-c * s * 2.6 * p.x, 1.0, -c * s * 1.6 * p.z)); vP = pos.xyz + turn(rot, p) * pos.w; vN = turn(rot, n); vC = vec3(kind.y, kind.z, 0.5 * (kind.y + kind.z)); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`;
  const mat = new THREE.ShaderMaterial({ uniforms: u as never, side: THREE.DoubleSide, alphaToCoverage: true, vertexShader: vs, fragmentShader: `#include <packing>\n${NOISE} ${LIT} uniform sampler2D tSheet; varying vec2 vUv; varying vec3 vP, vN, vC; void main() { vec4 t = texture2D(tSheet, vUv); float a = clamp((t.a - 0.42) / max(fwidth(t.a), 1e-3) + 0.5, 0.0, 1.0); if (a < 0.05) discard; vec3 V = normalize(uEye - vP), N = normalize(vN); if (dot(N, V) < 0.0) N = -N; float nl = dot(N, uSun), sh = sunShade(vP, vec3(0.0, 1.0, 0.0)); vec3 c = t.rgb * vC, L = c * (uSunCol * sh * (max(nl, 0.0) + ${o.thru.toFixed(2)} * max(-nl, 0.0)) + skyIrr(N) * 0.92 + lampIrr(vP, N)); vec3 H = normalize(V + uSun); L += uSunCol * sh * 0.05 * pow(max(dot(N, H), 0.0), 24.0); gl_FragColor = vec4(L, a); ${OUT} }` });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.castShadow = false; let gust = 2;
  const wake = (i: number, vx: number, vy: number, vz: number) => { const s = live.get(i); if (s) { s.v[0] += vx; s.v[1] = Math.max(s.v[1], vy); s.v[2] += vz; s.t = 0; } else live.set(i, { v: [vx, vy, vz], w: [(R() - 0.5) * 12, (R() - 0.5) * 9, (R() - 0.5) * 12], t: 0 }); };
  return {
    mesh,
    poke(p, v) { const sp = Math.hypot(v[0], v[1]); if (sp < 0.9) return; const k = Math.min(1, sp / 7), r = 0.35 + 0.65 * k; for (let i = 0; i < n; i++) { const dx = X[4 * i] - p[0], dz = X[4 * i + 2] - p[2], d = dx * dx + dz * dz; if (d > r * r || Math.abs(X[4 * i + 1] - p[1]) > 0.6 || R() > 0.55) continue; const l = Math.sqrt(d) + 0.05; wake(i, v[0] * 0.22 + dx / l * k * 0.9 + (R() - 0.5) * 0.8, (0.7 + 1.9 * R()) * k, v[1] * 0.22 + dz / l * k * 0.9 + (R() - 0.5) * 0.8); } },
    puff(x, z, r, k) { for (let i = 0; i < n; i++) { const dx = X[4 * i] - x, dz = X[4 * i + 2] - z, d = Math.hypot(dx, dz); if (d < r && R() < 0.8) wake(i, dx / (d + 0.1) * k * R() * 1.6, k * (0.8 + 1.8 * R()), dz / (d + 0.1) * k * R() * 1.6); } },
    update(dt) {
      dt = Math.min(dt, 0.05); const w = air.state.wind, l = Math.hypot(w[0], w[1]) || 1, wx = w[0] / l * w[2], wz = w[1] / l * w[2]; gust -= dt; if (gust < 0) { gust = 0.25 + R() * 1.2; const k = Math.max(0, w[2] - 1.5) * 0.10; for (let j = 0; j < 3; j++) if (R() < k) { const i = Math.floor(R() * n); wake(i, wx * 0.5, 0.5 + R() * 0.9 * Math.min(2, w[2] * 0.3), wz * 0.5); } }
      if (!live.size) return; Array.from(live.entries()).forEach(([i, s]) => {
        s.t += dt; const T = s.t * 5 + i, fx = Math.sin(T * 0.9) * 0.9, fz = Math.cos(T * 1.13) * 0.9; s.v[0] += ((wx * 0.55 + fx) - s.v[0]) * 1.6 * dt; s.v[2] += ((wz * 0.55 + fz) - s.v[2]) * 1.6 * dt; s.v[1] += (-9.8 - (s.v[1] < 0 ? s.v[1] * 9.0 : s.v[1] * 1.6)) * dt; X[4 * i] += s.v[0] * dt; X[4 * i + 1] += s.v[1] * dt; X[4 * i + 2] += s.v[2] * dt; const f = Math.exp(-s.t * 0.25); q.set(Q[4 * i], Q[4 * i + 1], Q[4 * i + 2], Q[4 * i + 3]); q2.setFromEuler(e.set(s.w[0] * dt * f, s.w[1] * dt, s.w[2] * dt * f)); q.premultiply(q2).normalize(); Q.set([q.x, q.y, q.z, q.w], 4 * i);
        const h = o.land.height(X[4 * i], X[4 * i + 2]), wet = o.level !== undefined && h < o.level, y = wet ? o.level! : h; if (X[4 * i + 1] <= y + 0.01 && s.v[1] < 0) { live.delete(i); lie(i, R() * 6.2832); if (wet) o.drop?.(X[4 * i], X[4 * i + 2]); } else if (s.t > 25) { live.delete(i); lie(i, 0); }
      }); A.needsUpdate = B.needsUpdate = true;
    },
    dispose() { g.dispose(); mat.dispose(); },
  };
}
