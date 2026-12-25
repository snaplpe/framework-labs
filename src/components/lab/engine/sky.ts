// Light that knows about rooms. Out in the open a surface is lit by the whole sky; in a room only by what comes in through the windows and is thrown from wall to wall.
// How much of it there is where is worked out beside the page (skywork.ts), again and again while things move. It comes back as a block of points, and every material asks that
// block how much of the open sky's light it should show, and from which side it comes.
import type * as THREE_NS from 'three';
import type { Vec3 } from './math.ts';
import { createSolver, OPEN, type Lit, type Shades, type Solver, type Tubes } from './skywork.ts';

export { TUBE, type Shades, type Tubes } from './skywork.ts';
export interface SkyLight {
  give(sh: { uniforms: Record<string, unknown>; fragmentShader: string }): void;                                        // teaches a material to ask
  work(sign: number, list: () => Shades, sun: Vec3, now: number, fine: boolean, tubes?: () => Tubes): void;                                  // once a picture: `sign` changes when something has moved
  meter(from: Vec3, look: Vec3, up: Vec3, spread: number): [number, number];                                            // how bright what is looked at is beside the open air, 0..1, and how bright it is where one stands
  lamps: number;                                                                                                       // how bright the ceiling lamps burn (0: it is day)
  calm(): boolean; dispose(): void; on: boolean;
}

export function createSkyLight(THREE: typeof THREE_NS): SkyLight {
  const texture = (d: Uint16Array, n: Vec3, two = 1) => { const t = new THREE.Data3DTexture(d, n[0], n[1], n[2] * two); t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
  const blank = () => texture(new Uint16Array([0x3c00, 0, 0, 0]), [1, 1, 1]), v3 = () => new THREE.Vector3(1, 1, 1);
  const U = { skyA: { value: blank() }, skyB: { value: blank() }, skyMix: { value: 1 }, skyLoA: { value: v3() }, skyLoB: { value: v3() }, skyCell: { value: new THREE.Vector2(1, 1) }, skyOn: { value: 0 }, skyFine: { value: new THREE.Vector2(0, 0) }, skyTwo: { value: new THREE.Vector2(1, 1) }, skyLamp: { value: new THREE.Vector3(0, 0, 0) } };
  const HEAD = `uniform highp sampler3D skyA, skyB; uniform float skyMix, skyOn; uniform vec3 skyLoA, skyLoB; uniform vec2 skyCell, skyFine, skyTwo; uniform vec3 skyLamp;
    // the four numbers for a place on a surface facing n. Close to, the eight cells round it are asked one by one, and those inside a wall or behind the surface keep quiet.
    // (two: the light of the lamps lies behind that of the sky in the same block; which: 0 the sky's, 1 theirs)
    vec4 skyAsk( sampler3D t, vec3 p, vec3 n, vec3 lo, float cell, float fine, float two, float which ) {
      vec4 open = which > 0.5 ? vec4( 0.0 ) : vec4( ${OPEN[0].toFixed(4)}, 0.0, ${OPEN[1].toFixed(4)}, 0.0 ); vec3 N = vec3( textureSize( t, 0 ) ) / vec3( 1.0, 1.0, two ), g = ( p - lo ) / cell, q = g / N; float k = smoothstep( 0.0, 0.05, min( min( q.x, 1.0 - q.x ), min( min( q.z, 1.0 - q.z ), 1.0 - q.y ) ) ); if ( k <= 0.0 ) return open;
      if ( fine < 0.5 ) { vec3 e = g + n * 1.35; e.z = clamp( e.z, 0.5, N.z - 0.5 ) + which * N.z; return mix( open, textureLod( t, e / vec3( N.xy, N.z * two ), 0.0 ), k ); }
      vec3 h = g + n * 1.05 - 0.5, b = floor( h ), f = h - b; vec4 s = vec4( 0.0 ), u = vec4( 0.0 ); float w = 0.0; g -= 0.5;
      for ( int i = 0; i < 8; i ++ ) { vec3 o = vec3( i & 1, ( i >> 1 ) & 1, i >> 2 ), c = b + o, m = mix( 1.0 - f, f, o ); vec4 v = texelFetch( t, clamp( ivec3( c ), ivec3( 0 ), ivec3( N ) - 1 ) + ivec3( 0, 0, int( which * N.z + 0.5 ) ), 0 ); if ( v.x < 0.0 ) { float a = 0.03 * m.x * m.y * m.z; u += vec4( - v.x, v.yzw ) * a; w += a; continue; } float a = m.x * m.y * m.z * smoothstep( - 0.3, 0.35, dot( c - g, n ) ) + 1e-6; ivec3 e = ivec3( floor( mix( g + n * 0.45, c, 0.5 ) + 0.5 ) ); if ( e != ivec3( c ) && texelFetch( t, clamp( e, ivec3( 0 ), ivec3( N ) - 1 ), 0 ).x < 0.0 ) a *= 0.015; s += v * a; w += a; }
      return mix( open, ( s + u ) / w, k );
    }\n`;
  const BODY = `
    if ( skyOn > 0.5 ) {
      mat3 toW = transpose( mat3( viewMatrix ) ); vec3 wn = toW * geometryNormal, wf = toW * nonPerturbedNormal, wp = cameraPosition - toW * vViewPosition, wr = toW * reflect( - geometryViewDir, geometryNormal );
      vec4 sk = skyAsk( skyB, wp, wf, skyLoB, skyCell.y, skyFine.y, skyTwo.y, 0.0 ); if ( skyMix < 1.0 ) sk = mix( skyAsk( skyA, wp, wf, skyLoA, skyCell.x, skyFine.x, skyTwo.x, 0.0 ), sk, skyMix );
      float skyD = clamp( max( sk.x + dot( sk.yzw, wn ), sk.x * 0.12 ) / ( ${OPEN[0].toFixed(4)} + ${OPEN[1].toFixed(4)} * wn.y ), 0.02, 1.6 ), skyS = clamp( max( sk.x + 1.25 * dot( sk.yzw, wr ), sk.x * 0.1 ) / ( ${OPEN[0].toFixed(4)} + ${OPEN[1].toFixed(4)} * wr.y ), 0.02, 1.6 );
      reflectedLight.indirectDiffuse *= skyD; reflectedLight.indirectSpecular *= mix( skyS, skyD, 0.25 );
      #ifdef USE_CLEARCOAT
        clearcoatSpecularIndirect *= skyS;
      #endif
      if ( skyLamp.x > 0.0 ) {
        vec4 lk = skyTwo.y > 1.5 ? skyAsk( skyB, wp, wf, skyLoB, skyCell.y, skyFine.y, 2.0, 1.0 ) : vec4( 0.0 ); if ( skyMix < 1.0 ) lk = mix( skyTwo.x > 1.5 ? skyAsk( skyA, wp, wf, skyLoA, skyCell.x, skyFine.x, 2.0, 1.0 ) : vec4( 0.0 ), lk, skyMix );
        reflectedLight.indirectDiffuse += skyLamp * max( lk.x + dot( lk.yzw, wn ), lk.x * 0.12 ) * BRDF_Lambert( material.diffuseColor );
        reflectedLight.indirectSpecular += skyLamp * max( lk.x * 0.5 + 1.4 * dot( lk.yzw, wr ), 0.0 ) * material.specularColor * RECIPROCAL_PI * ( 1.0 - 0.6 * material.roughness );
      }
    }`;

  // ---------- the work ----------
  let hand: Worker | null = null, solver: Solver | null = null, solverFine = false, asked = 0, busy = false, seen = NaN, wasFine = false, last = 0, shown: Lit | null = null, settled = true;
  try { hand = new Worker(new URL('./sky.worker.ts', import.meta.url)); hand.onmessage = (e: MessageEvent) => { busy = false; show(e.data as Lit); }; hand.onerror = (e) => { console.warn('3D Lab: light is worked out on the page', e.message); hand?.terminate(); hand = null; busy = false; seen = NaN; }; } catch { hand = null; }
  function show(l: Lit) {
    settled = l.calm; const old = U.skyA.value; U.skyA.value = U.skyB.value; U.skyLoA.value.copy(U.skyLoB.value); U.skyCell.value.x = U.skyCell.value.y; U.skyFine.value.x = U.skyFine.value.y; U.skyTwo.value.x = U.skyTwo.value.y; U.skyTwo.value.y = l.lamps ? 2 : 1; U.skyB.value = texture(l.data, l.n, l.lamps ? 2 : 1); old.dispose();
    U.skyLoB.value.set(l.lo[0], l.lo[1], l.lo[2]); U.skyCell.value.y = l.cell; U.skyFine.value.y = wasFine ? 1 : 0; U.skyMix.value = U.skyOn.value ? 0 : 1; U.skyOn.value = 1; shown = l;
  }
  const back = (h: number) => { const e = (h >> 10) & 31; return e ? (h & 0x8000 ? -1 : 1) * Math.pow(2, e - 15) * (1 + (h & 1023) / 1024) : 0; };
  return {
    on: true, get lamps() { return U.skyLamp.value.x; }, set lamps(v) { U.skyLamp.value.set(v, 0.80 * v, 0.56 * v); },
    give(sh) {
      if (!sh.fragmentShader.includes('#include <aomap_fragment>') || !sh.fragmentShader.includes('#include <lights_physical_fragment>')) return; Object.assign(sh.uniforms, U);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD).replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + BODY);
    },
    work(sign, list, sun, now, fine, tubes) {
      if (!this.on) { U.skyOn.value = 0; return; } if (U.skyMix.value < 1) U.skyMix.value = Math.min(1, U.skyMix.value + Math.max(0, now - last) / 0.3); last = now;
      if (sign !== seen || fine !== wasFine) {
        if (hand ? !busy || now - asked > 3 : now - asked > 0.5) { seen = sign; asked = now; settled = false; wasFine = fine; const l = list(), q = tubes?.() ?? new Float32Array(0); if (hand) { busy = true; hand.postMessage({ list: l, sun, fine, tubes: q }, [l.buffer as ArrayBuffer]); } else { if (!solver || solverFine) { solver = createSolver(false); solverFine = false; } wasFine = false; solver.set(l, sun, q); } }
      }
      if (!hand && solver) { const t0 = performance.now(); while (!solver.calm && performance.now() - t0 < 1.6) { const l = solver.step(); if (l) { show(l); break; } } }
    },
    meter(from, look, up, spread) {
      if (!shown || !U.skyOn.value) return [1, 1]; const { n, lo, cell, data } = shown, side = [look[1] * up[2] - look[2] * up[1], look[2] * up[0] - look[0] * up[2], look[0] * up[1] - look[1] * up[0]]; let sum = 0, all = 0;
      for (let i = 0; i < 17; i++) {
        const r = Math.sqrt((i + 0.3) / 17) * spread, a = i * 2.39996, d = [0, 1, 2].map((k) => look[k] + r * (Math.cos(a) * side[k] + Math.sin(a) * up[k])), m = Math.hypot(d[0], d[1], d[2]), w = 1.3 - r / spread; let lit = -1, was = 1;
        for (let s = 0; s < 130; s++) { const x = Math.floor((from[0] + d[0] / m * s * cell - lo[0]) / cell), y = Math.floor((from[1] + d[1] / m * s * cell - lo[1]) / cell), z = Math.floor((from[2] + d[2] / m * s * cell - lo[2]) / cell); if (x < 0 || y < 0 || z < 0 || x >= n[0] || y >= n[1] || z >= n[2]) { if (s && (y < 0 || d[1] > 0.02 || s > 40)) { lit = y < 0 ? was : 1; break; } continue; } const v = back(data[4 * (x + n[0] * (y + n[1] * z))]); if (v < 0 || y === 0) { lit = was; break; } was = v / OPEN[0]; }
        sum += w * Math.log(Math.max(0.03, lit < 0 ? 1 : lit)); all += w;
      }
      const i = [0, 1, 2].map((k) => Math.floor((from[k] - lo[k]) / cell)), here = i.every((x, k) => x >= 0 && x < n[k]) ? back(data[4 * (i[0] + n[0] * (i[1] + n[1] * i[2]))]) / OPEN[0] : 1; return [Math.min(1, Math.exp(sum / all)), Math.min(1, Math.max(0, here))];
    },
    calm: () => settled && U.skyMix.value >= 1,
    dispose() { U.skyA.value.dispose(); U.skyB.value.dispose(); hand?.terminate(); hand = null; solver = null; },
  };
}
