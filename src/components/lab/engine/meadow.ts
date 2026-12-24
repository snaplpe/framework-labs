// A hidden place to stand the house: a grassy hill at golden hour. The physics does not change (the hilltop is the same flat
// ground); this is only what is drawn round it. Every blade of grass is its own instance and leans with the wind.
import { SCREEN, UNPRINT } from './post.ts';
import type * as THREE_NS from 'three';

export interface Meadow { on: boolean; sparse: boolean; toggle(keepOff: [number, number, number, number][]): boolean; update(dt: number, ground: number[], camera: THREE_NS.Camera): void; dispose(): void }

export function createMeadow(THREE: typeof THREE_NS, o: { scene: THREE_NS.Scene; renderer: THREE_NS.WebGLRenderer; sun: THREE_NS.DirectionalLight; hemi: THREE_NS.HemisphereLight; floor: THREE_NS.Object3D; floorY: number; centre: [number, number] }): Meadow {
  const { scene, renderer, sun, hemi } = o, [CX, CZ] = o.centre, TOP = 36;            // the hilltop is flat out to TOP metres
  const group = new THREE.Group(); group.visible = false; scene.add(group);
  const smooth = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  const wave = (x: number, z: number) => Math.sin(x * 0.021 + 1.3) * Math.cos(z * 0.017 - 0.4) + 0.5 * Math.sin(x * 0.047 - z * 0.039 + 2.1) + 0.25 * Math.sin(x * 0.11 + z * 0.093);
  // height of the land at a spot, relative to the hilltop
  const land = (x: number, z: number) => { const r = Math.hypot(x - CX, z - CZ); return -16 * smooth((r - TOP) / 85) * (1 + 0.25 * wave(x, z)) + 2.2 * wave(x, z) * smooth((r - TOP) / 40) + 26 * smooth((r - 190) / 160) * (0.6 + 0.4 * wave(x * 0.6, z * 0.6)); };
  const SUN = new THREE.Vector3(-0.64, 0.36, 0.68).normalize();

  // ---- sky: a dome with the sun low in it
  const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { sunDir: { value: SUN }, ...SCREEN },
    vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `${UNPRINT} uniform vec3 sunDir; varying vec3 vDir;
      void main() { vec3 d = normalize(vDir); float h = max(d.y, 0.0), s = max(dot(d, sunDir), 0.0);
        vec3 zenith = vec3(0.20, 0.38, 0.72), mid = vec3(0.55, 0.70, 0.90), low = vec3(1.0, 0.80, 0.58);
        vec3 col = mix(low, mid, smoothstep(0.0, 0.22, h)); col = mix(col, zenith, smoothstep(0.15, 0.85, h));
        col += vec3(1.0, 0.62, 0.30) * pow(s, 6.0) * 0.45 * (1.0 - smoothstep(0.0, 0.5, h)) + vec3(1.0, 0.85, 0.6) * pow(s, 220.0) * 0.5 + vec3(1.0, 0.97, 0.9) * smoothstep(0.9995, 0.9998, s) * 4.0;
        // high thin cloud
        float c = sin(d.x * 9.0 / (h + 0.25) + 1.7) * sin(d.z * 7.0 / (h + 0.25)) + 0.5 * sin(d.x * 21.0 / (h + 0.25) + d.z * 17.0 / (h + 0.25));
        col = mix(col, vec3(1.0, 0.93, 0.85), smoothstep(0.55, 1.4, c) * 0.35 * smoothstep(0.03, 0.3, h));
        if (d.y < 0.0) col = mix(low, vec3(0.42, 0.5, 0.36), smoothstep(0.0, -0.12, d.y));
        gl_FragColor = vec4(unprint(col) + hdr * vec3(60.0, 52.0, 40.0) * smoothstep(0.9995, 0.9998, s), 1.0); }` });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), skyMat); sky.frustumCulled = false; sky.renderOrder = -10; group.add(sky);

  // ---- the hill
  const tex = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!; g.fillStyle = '#6f9a38'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) { const x = Math.random() * 256, y = Math.random() * 256, k = Math.random(); g.fillStyle = `rgba(${60 + k * 90 | 0},${110 + k * 90 | 0},${30 + k * 40 | 0},0.5)`; g.fillRect(x, y, 1 + Math.random() * 2, 1 + Math.random() * 3); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(160, 160); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; })();
  const hillGeo = new THREE.PlaneGeometry(900, 900, 200, 200).rotateX(-Math.PI / 2);
  { const p = hillGeo.attributes.position, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const x = p.getX(i) + CX, z = p.getZ(i) + CZ; p.setXYZ(i, x, land(x, z), z); const k = 0.74 + 0.2 * wave(x * 2.3, z * 2.3) + 0.1 * Math.sin(x * 0.9) * Math.sin(z * 0.8), dry = 0.5 + 0.5 * wave(x * 5.1 + 9, z * 4.3); col[i * 3] = (0.74 + 0.2 * dry) * k; col[i * 3 + 1] = 0.9 * k; col[i * 3 + 2] = 0.58 * k; }
    hillGeo.setAttribute('color', new THREE.BufferAttribute(col, 3)); hillGeo.computeVertexNormals(); }
  const hill = new THREE.Mesh(hillGeo, new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.95 })); hill.receiveShadow = true; hill.position.y = o.floorY - 0.012; group.add(hill);

  // ---- grass: one blade, drawn very many times
  const blade = (() => { const g = new THREE.BufferGeometry(), w = [1, 0.8, 0.5, 0], pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i < 4; i++) { const y = i / 3; if (i < 3) { pos.push(-w[i] / 2, y, 0, w[i] / 2, y, 0); uv.push(0, y, 1, y); } else { pos.push(0, 1, 0); uv.push(0.5, 1); } }
    idx.push(0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(7).fill([0, 0.94, 0.34]).flat(), 3)); g.setIndex(idx); return g; })();
  const uni = { uTime: { value: 0 }, uSunView: { value: new THREE.Vector3() } };
  const grassMat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.5, metalness: 0, envMapIntensity: 0.5 });
  grassMat.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying float vH; varying float vGust;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 root = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float gust = sin(dot(root.xz, vec2(0.105, 0.07)) - uTime * 1.25) * 0.5 + 0.5; gust = gust * gust * (0.6 + 0.4 * sin(dot(root.xz, vec2(-0.031, 0.043)) + uTime * 0.31));
        float flutter = sin(uTime * 5.3 + root.x * 3.1 + root.z * 2.7) * 0.12 + sin(uTime * 8.1 + root.x * 5.7 - root.z * 4.3) * 0.05;
        float bend = pow(uv.y, 1.7), lean = 0.12 + 0.55 * gust + flutter;
        vec3 push = vec3(0.83, 0.0, 0.56) * lean * bend; push.y = -0.45 * lean * lean * bend;
        transformed += inverse(mat3(instanceMatrix)) * push * length(instanceMatrix[1].xyz);
        vH = uv.y; vGust = gust;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSunView; varying float vH; varying float vGust;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(vec3(0.17, 0.31, 0.07), vec3(0.50, 0.72, 0.21), vH) * (0.85 + 0.4 * vGust * vH);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float back = pow(max(dot(normalize(vViewPosition), -uSunView), 0.0), 2.5);            // the low sun coming through the blades
        totalEmissiveRadiance += vec3(0.42, 0.50, 0.10) * back * vH * vH * 0.3 * vColor;`); };
  let grass: THREE_NS.InstancedMesh | null = null, sparse = false, kept: [number, number, number, number][] = [];
  function plant(keepOff: [number, number, number, number][]) {
    if (grass) { group.remove(grass); grass.dispose(); } kept = keepOff;
    const N = sparse ? 60000 : 190000, wide = sparse ? 1.7 : 1, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color(); let n = 0;
    grass = new THREE.InstancedMesh(blade, grassMat, N); grass.receiveShadow = true; grass.frustumCulled = false;
    let seed = 12345; const R = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < N * 3 && n < N; i++) {
      const r = 75 * Math.pow(R(), 0.7), a = R() * 6.2832, x = CX + r * Math.cos(a), z = CZ + r * Math.sin(a);
      if (keepOff.some((k) => x > k[0] && x < k[1] && z > k[2] && z < k[3])) continue;
      const clump = 0.6 + 0.4 * Math.sin(x * 1.7 + 0.3) * Math.sin(z * 1.3 + 1.1), h = (0.16 + 0.3 * R() * R() + 0.1 * clump) * (0.8 + 0.5 * R());
      e.set((R() - 0.5) * 0.5, R() * 6.2832, (R() - 0.5) * 0.5); q.setFromEuler(e); s.set((0.016 + 0.014 * R()) * wide, h, 1); p.set(x, o.floorY + land(x, z) - 0.01, z);
      grass.setMatrixAt(n, m.compose(p, q, s)); const k = 0.75 + 0.5 * R(); grass.setColorAt(n, c.setRGB(k * (0.95 + 0.25 * R()), k, k * (0.7 + 0.3 * R()))); n++;
    }
    grass.count = n; grass.instanceMatrix.needsUpdate = true; if (grass.instanceColor) grass.instanceColor.needsUpdate = true; group.add(grass);
  }

  // ---- light: what the sky gives, kept to put back
  const pm = new THREE.PMREMGenerator(renderer); let envTex: THREE_NS.Texture | null = null;
  const was = { env: null as THREE_NS.Texture | null, envI: 1, sunPos: new THREE.Vector3(), sunCol: new THREE.Color(), hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), exp: 1, cam: { left: 0, right: 0, top: 0, bottom: 0, far: 0 }, fogNear: 0, fogFar: 0, tgt: new THREE.Vector3() };
  const api: Meadow = {
    on: false,
    get sparse() { return sparse; }, set sparse(x: boolean) { if (x === sparse) return; sparse = x; if (api.on) plant(kept); },
    toggle(keepOff) {
      api.on = !api.on; group.visible = api.on; o.floor.visible = !api.on;
      const sc = sun.shadow.camera, fog = scene.fog as THREE_NS.Fog | null;
      if (api.on) {
        plant(keepOff);
        Object.assign(was, { env: scene.environment, envI: scene.environmentIntensity, exp: renderer.toneMappingExposure, cam: { left: sc.left, right: sc.right, top: sc.top, bottom: sc.bottom, far: sc.far }, fogNear: fog?.near ?? 0, fogFar: fog?.far ?? 0 });
        was.sunPos.copy(sun.position); was.sunCol.copy(sun.color); was.hemiSky.copy(hemi.color); was.hemiGround.copy(hemi.groundColor); was.tgt.copy(sun.target.position);
        if (!envTex) { const s2 = new THREE.Scene(); const dome = sky.clone(); s2.add(dome); envTex = pm.fromScene(s2, 0.02).texture; }
        scene.environment = envTex; scene.environmentIntensity = 1.0; renderer.toneMappingExposure = 1.0;
        sun.target.position.set(CX - 4, 0, CZ); scene.add(sun.target); sun.position.copy(sun.target.position).addScaledVector(SUN, 60); sun.color.set(0xffd2a0);
        hemi.color.set(0xbcd4ff); hemi.groundColor.set(0x6f8a3c);
        Object.assign(sc, { left: -26, right: 26, top: 26, bottom: -26, far: 140 }); sc.updateProjectionMatrix();
        if (fog) { fog.near = 140; fog.far = 620; }
      } else {
        scene.environment = was.env; scene.environmentIntensity = was.envI; renderer.toneMappingExposure = was.exp;
        sun.position.copy(was.sunPos); sun.color.copy(was.sunCol); sun.target.position.copy(was.tgt); hemi.color.copy(was.hemiSky); hemi.groundColor.copy(was.hemiGround);
        Object.assign(sc, was.cam); sc.updateProjectionMatrix(); if (fog) { fog.near = was.fogNear; fog.far = was.fogFar; }
      }
      return api.on;
    },
    update(dt, ground, camera) {
      if (!api.on) return;
      uni.uTime.value += dt; uni.uSunView.value.copy(SUN).transformDirection(camera.matrixWorldInverse);
      group.position.set(ground[0], ground[1], ground[2]);
      const far = (camera as THREE_NS.PerspectiveCamera).far ?? 1000; sky.position.copy(camera.position).sub(group.position); sky.scale.setScalar(far * 0.92);      // the sky stays as far away as can be drawn
      const fog = scene.fog as THREE_NS.Fog | null; if (fog) fog.color.lerp(new THREE.Color(0xd9c9b0), 0.6);
      sun.intensity *= 1.15; hemi.intensity *= 2.2;
    },
    dispose() { scene.remove(group); grass?.dispose(); blade.dispose(); hillGeo.dispose(); tex.dispose(); skyMat.dispose(); grassMat.dispose(); (hill.material as THREE_NS.Material).dispose(); sky.geometry.dispose(); envTex?.dispose(); pm.dispose(); },
  };
  return api;
}
