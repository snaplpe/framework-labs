// Shared capture helpers for the trailer: drives the real lab page with its clock stopped, one frame at a time.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path');
const W = 1280, H = 720, FPS = 30;
const OUT = '/home/claude/trailer/frames';

// ---- runs in the page: the bigger house, out of catalogue parts, in the same form as the site's own prebuilt list ----
function pageLib() {
  const L = window.__lab, T3 = L.THREE;
  const basis = (ex, ey) => { const m = new T3.Matrix4().makeBasis(new T3.Vector3(...ex), new T3.Vector3(...ey), new T3.Vector3(...ex).cross(new T3.Vector3(...ey))); const q = new T3.Quaternion().setFromRotationMatrix(m); return { x: q.x, y: q.y, z: q.z, w: q.w }; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // A long single-storey villa, 12 m by 6 m, with a steel carport on its right end and a wide deck. Returns parts in build order, each tagged with a stage.
  window.villa = (at) => {
    const S = 0.2, T = 0.14, Hh = 2.4, Wd = 12, D = 6, R = 0.16, up = [0, 1, 0], parts = []; let stage = 'slab';
    const add = (o) => { o.stage = stage; parts.push(o); };
    const p = (x, y, z) => [at[0] + x, at[1] + y, at[2] + z];
    const front = { n: [0, 0, 1], at: (s) => [-Wd / 2 + s, D / 2 - T / 2] }, back = { n: [0, 0, -1], at: (s) => [-Wd / 2 + s, -D / 2 + T / 2] };
    const left = { n: [-1, 0, 0], at: (s) => [-Wd / 2 + T / 2, -D / 2 + T + s] }, right = { n: [1, 0, 0], at: (s) => [Wd / 2 - T / 2, -D / 2 + T + s] };
    const panel = (w, kind, s0, s1) => { const [x, z] = w.at((s0 + s1) / 2); add({ kind, L: Hh, scale: [1, 1, (s1 - s0) / 1.2], pos: p(x, S + Hh / 2, z), quat: basis(up, w.n) }); };
    const across = (w, kind, s0, s1, y0, y1) => { const [x, z] = w.at((s0 + s1) / 2); add({ kind, L: s1 - s0, scale: [1, 1, (y1 - y0) / 1.2], pos: p(x, S + (y0 + y1) / 2, z), quat: basis(cross(up, w.n), w.n) }); };
    const unit = (w, kind, s0, s1, y0, size) => { const [x, z] = w.at((s0 + s1) / 2); add({ kind, scale: [(s1 - s0) / size[0], 1, 1], pos: p(x, S + y0 + size[1] / 2, z), quat: basis(cross(up, w.n), up) }); };
    const windowBay = (w, kind, s0) => { across(w, kind, s0, s0 + 1.2, 0, 0.9); unit(w, 'window', s0, s0 + 1.2, 0.9, [1.2, 1.2, 0.12]); across(w, kind, s0, s0 + 1.2, 2.1, Hh); };
    for (const x of [-4, 0, 4]) add({ founded: true, kind: 'floor_slab', scale: [1, 1, D / 2.7], pos: p(x, S / 2, 0), quat: basis([1, 0, 0], up) });
    stage = 'walls';
    // front: brick corner, door, long glass run, render, windows
    panel(front, 'wall_brick', 0, 1.2); unit(front, 'door', 1.2, 2.4, 0, [1.2, 2.1, 0.12]); across(front, 'wall_brick', 1.2, 2.4, 2.1, Hh);
    unit(front, 'slider', 2.4, 4.8, 0, [2.4, 2.1, 0.14]); across(front, 'wall_render', 2.4, 4.8, 2.1, Hh);
    panel(front, 'wall_clad', 4.8, 6.0);
    unit(front, 'slider', 6.0, 8.4, 0, [2.4, 2.1, 0.14]); across(front, 'wall_render', 6.0, 8.4, 2.1, Hh);
    panel(front, 'wall_render', 8.4, 9.6); windowBay(front, 'wall_render', 9.6); panel(front, 'wall_render', 10.8, 12);
    panel(back, 'wall_render', 0, 2.4); windowBay(back, 'wall_render', 2.4); panel(back, 'wall_render', 3.6, 6.0); windowBay(back, 'wall_render', 6.0); panel(back, 'wall_render', 7.2, 9.6); windowBay(back, 'wall_render', 9.6); panel(back, 'wall_render', 10.8, 12);
    const side = D - 2 * T;
    panel(left, 'wall_brick', 0, side / 2); panel(left, 'wall_brick', side / 2, side);
    panel(right, 'wall_clad', 0, (side - 1.2) / 2); windowBay(right, 'wall_clad', (side - 1.2) / 2); panel(right, 'wall_clad', (side + 1.2) / 2, side);
    stage = 'roof';
    const pitch = 26 * Math.PI / 180, c = Math.cos(pitch), sn = Math.sin(pitch), rise = D / 2 * Math.tan(pitch), over = 0.45, len = (D / 2 + over) / c, top = S + Hh;
    for (const x of [-Wd / 2 + T / 2, Wd / 2 - T / 2]) add({ kind: 'gable', scale: [1, rise / 1.2, D / 4.8], pos: p(x, top + rise / 3, 0), quat: basis([1, 0, 0], up) });
    const n4 = 6, rw = (Wd + 0.5) / n4;
    for (const sg of [1, -1]) {
      const n = [0, c, sg * sn], down = [0, -sn, sg * c], mid = (D / 2 + over) / 2;
      const centre = (off) => [0, top + rise - mid * Math.tan(pitch) + n[1] * off, sg * mid + n[2] * off];
      for (let i = 0; i < n4; i++) { const q = centre(R / 2 + 0.002); add({ kind: 'roof_tiles', L: len, scale: [1, 1, rw / 1.2], pos: p(-Wd / 2 - 0.25 + rw * (i + 0.5), q[1], q[2]), quat: basis(down, n) }); }
    }
    for (const x of [-(Wd + 0.5) / 4, (Wd + 0.5) / 4]) add({ kind: 'ridge', L: (Wd + 0.5) / 2, pos: p(x, top + rise + R / c - 0.045, 0), quat: basis([1, 0, 0], up) });
    stage = 'trim';
    for (const sg of [1, -1]) for (const x of [-(Wd + 0.5) / 4, (Wd + 0.5) / 4]) add({ kind: 'gutter', L: (Wd + 0.5) / 2, pos: p(x, top - over * Math.tan(pitch) - 0.02, sg * (D / 2 + over + 0.05)), quat: basis([1, 0, 0], up) });
    { const n = [0, c, sn], mid = (D / 2 + over) / 2, q = [0, top + rise - mid * Math.tan(pitch) + n[1] * (R + 0.035 / 2 + 0.006), mid + n[2] * (R + 0.035 / 2 + 0.006)];
      for (const x of [-4.6, -2.8, 1.0, 2.8, 4.6]) add({ kind: 'solar', pos: p(x, q[1] + 0.12 * sn, q[2] - 0.12 * c), quat: basis([1, 0, 0], n) }); }
    for (const x of [-Wd / 2 + 0.3, Wd / 2 - 0.3]) add({ kind: 'downpipe', L: Hh, pos: p(x, S + Hh / 2, -D / 2 - 0.036), quat: basis(up, [0, 0, -1]) });
    stage = 'deck';
    const dx0 = -3.8, dx1 = 2.6, dz = D / 2 + 0.3 + 0.02, nj = 12;
    for (let i = 0; i < nj; i++) add({ founded: true, kind: 'joist', L: 2.36, pos: p(dx0 + 0.075 + (dx1 - dx0 - 0.15) * i / (nj - 1), 0.1, dz + 1.18), quat: basis([0, 0, 1], up) });
    for (let i = 0; i < 15; i++) add({ kind: 'decking', L: (dx1 - dx0) / 2, pos: p(dx0 + (dx1 - dx0) / 4, 0.2 + 0.0145, dz + 0.085 + i * 0.157), quat: basis([1, 0, 0], up) });
    for (let i = 0; i < 15; i++) add({ kind: 'decking', L: (dx1 - dx0) / 2, pos: p(dx1 - (dx1 - dx0) / 4, 0.2 + 0.0145, dz + 0.085 + i * 0.157), quat: basis([1, 0, 0], up) });
    add({ kind: 'flag', scale: [1, 2, 1], pos: p(-4.2, 0.05, D / 2 + 0.3 + 0.46), quat: basis([0, 0, 1], up) });
    stage = 'carport';
    // steel carport on the right end: four columns, two beams, a flat roof, and a car under it
    const cx0 = Wd / 2 + 0.5, cx1 = Wd / 2 + 3.9, cz = 2.3, ch = 2.5;
    for (const x of [cx0, cx1]) for (const z of [-cz, cz]) add({ founded: true, kind: 'heb200', L: ch, pos: p(x, ch / 2, z), quat: basis(up, [1, 0, 0]) });
    for (const z of [-cz, cz]) add({ kind: 'ipe200', L: cx1 - cx0 + 0.5, pos: p((cx0 + cx1) / 2, ch + 0.1, z), quat: basis([1, 0, 0], up) });
    for (let i = 0; i < 3; i++) add({ kind: 'roof_panel', L: 2 * cz + 0.7, pos: p(cx0 - 0.25 + (cx1 - cx0 + 0.5) / 3 * (i + 0.5), ch + 0.2 + 0.08, 0), quat: basis([0, 0, 1], up), scale: [1, 1, (cx1 - cx0 + 0.5) / 3 / 1.2] });
    return parts;
  };
  // A glass tower: concrete columns and floor slabs, a full-height pane of toughened glass on every face of every storey, a concrete core.
  window.tower = (at, floors = 10, COL = 1.6) => {
    const up = [0, 1, 0], parts = [], Wd = 8, Hs = 3.0, t = 0.2, p = (x, y, z) => [at[0] + x, at[1] + y, at[2] + z];
    const add = (o, stage) => { o.stage = stage; parts.push(o); };
    add({ founded: true, kind: 'floor_slab', scale: [Wd / 4.0 + 0.1, 1, Wd / 2.7 + 0.1], pos: p(0, t / 2, 0), quat: basis([1, 0, 0], up) }, 0);
    for (let f = 0; f < floors; f++) {
      const y0 = t + f * Hs, hc = Hs - t;
      for (const x of [-1, 1]) for (const z of [-1, 1]) add({ founded: f === 0, kind: 'rc_column', L: hc, scale: [1, COL, COL], pos: p(x * (Wd / 2 - 0.45), y0 + hc / 2, z * (Wd / 2 - 0.45)), quat: basis(up, [1, 0, 0]) }, f);
      add({ founded: f === 0, kind: 'rc_column', L: hc, scale: [1, COL * 1.5, COL * 1.5], pos: p(0, y0 + hc / 2, 0), quat: basis(up, [1, 0, 0]) }, f);
      for (const [n, ax] of [[[0, 0, 1], [1, 0, 0]], [[0, 0, -1], [1, 0, 0]], [[1, 0, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1]]])
        add({ kind: 'glass', L: hc - 0.02, scale: [1, 1, (Wd - 1.4) / 1.0], pos: p(n[0] * (Wd / 2 - 0.1), y0 + hc / 2, n[2] * (Wd / 2 - 0.1)), quat: basis(up, n) }, f + 0.5);
      add({ kind: 'floor_slab', scale: [Wd / 4.0, 1, Wd / 2.7], pos: p(0, y0 + hc + t / 2, 0), quat: basis([1, 0, 0], up) }, f + 0.8);
    }
    return parts;
  };
  // put it up, fixed together the way the site's own prebuilt house is
  window.raise = (at, withCar = true) => {
    const parts = window.villa(at), made = L.build(parts);
    if (withCar) L.sim.addBlock([at[0] + 12 / 2 + 2.2, at[1] + 0.9, at[2]], basis([0, 0, 1], [0, 1, 0]), 'car_sedan');
    return { parts, made };
  };
  // cinema light: sharper, longer shadows, more reflection from the surroundings, a polished floor
  window.cinema = (o = {}) => {
    const { sun, hemi, renderer, scene } = L;
    sun.shadow.mapSize.set(4096, 4096); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    sun.shadow.radius = 3; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    if (o.sun) sun.position.set(...o.sun); if (o.sunI != null) sun.intensity = o.sunI; if (o.hemi != null) hemi.intensity = o.hemi;
    scene.environmentIntensity = o.env ?? 0.85; renderer.toneMappingExposure = o.exp ?? 0.86;
    if (o.mirror !== false && !window.__mirror) window.__mirror = L.mirror(o.keep ?? 0.72, o.tint ?? 0x8f959c);
  };
  // aim the sun (and its shadow) at a spot, from a direction
  window.sunAt = (c, dir, reach = 17) => { const { sun, scene } = L, d = new T3.Vector3(...dir).normalize().multiplyScalar(40); sun.target.position.set(...c); scene.add(sun.target); sun.position.set(c[0] + d.x, c[1] + d.y, c[2] + d.z);
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 100 }); sun.shadow.camera.updateProjectionMatrix(); };
  // per-frame look, applied after the lab has set its own weather: background, light levels, exposure
  window.look = (o) => L.setPost(() => { const { sun, hemi, scene, renderer } = L; if (o.bg != null) { scene.background.set(o.bg); if (scene.fog) scene.fog.color.set(o.bg); } if (o.fog && scene.fog) { scene.fog.near = o.fog[0]; scene.fog.far = o.fog[1]; }
    if (o.sun != null) sun.intensity *= o.sun; if (o.hemi != null) hemi.intensity *= o.hemi; if (o.exp != null) renderer.toneMappingExposure = o.exp; if (o.env != null) scene.environmentIntensity = o.env; if (o.sunCol != null) sun.color.set(o.sunCol);
    L.studs.visible = !!o.studs; L.frameBox.visible = false; if (window.__fly) window.__fly(); });
  // run the lab forward without drawing (to get a disaster to the moment worth filming)
  window.pre = (secs, fps = 30) => { const r = L.renderer.render; L.renderer.render = () => {}; for (let i = 0; i < secs * fps; i++) L.tick(1 / fps); L.renderer.render = r; };
  window.shake = (t, a) => [a * (Math.sin(t * 7.1) + 0.5 * Math.sin(t * 13.7 + 1)), a * (Math.sin(t * 8.3 + 2) + 0.5 * Math.sin(t * 17.1)), a * Math.sin(t * 6.3 + 4)];
  window.stage = (at = [-16, -0.3, 0]) => { L.clear(); const r = window.raise(at); for (let i = 0; i < 120; i++) L.sim.step(1 / 60); window.cinema({}); window.sunAt([at[0] + 1.5, 0, at[2]], [0.55, 0.8, 0.6]); return r; };
  // the site's own opening scene (the house beside the platform), a car on the drive, cinema light
  window.home = () => { L.sim.addBlock([-13.4, 0.42, 5.4], undefined, 'car_sedan'); for (let i = 0; i < 90; i++) L.sim.step(1 / 60); window.cinema({}); window.sunAt([-10.6, 0, -0.6], [0.55, 0.8, 0.6]); };
  window.cam = (pos, tgt, fov) => { const { camera, controls } = L; controls.minDistance = 0.2; controls.maxDistance = 400; controls.maxPolarAngle = Math.PI; camera.position.set(...pos); controls.target.set(...tgt); if (fov && camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); } controls.update(); };
  window.ease = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  window.lerp3 = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  window.grab = () => document.querySelector('canvas').toDataURL('image/jpeg', 0.92);
}

async function open(opts = {}) {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 400)));
  await page.goto('http://localhost:3111/create'); await page.waitForFunction(() => !!window.__lab, null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  await page.evaluate(pageLib);
  await page.evaluate(() => window.__lab.hold(true));
  if (opts.clean) { await page.addStyleTag({ content: `.lab-dock,.lab-split,.lab-top,.lab-side,.lab-toasts,.lab-title,.lab-partbar,.lab-loading,.lab-home${opts.pins ? '' : ',.lab-pins'}{display:none!important} *{cursor:none!important}` }); await page.waitForTimeout(600); }
  return { browser, page };
}

// run one frame's worth of page code (it must tick the lab itself) and write the canvas out, all in one go so the drawing is still there
async function snap(page, dir, i, fn, arg) {
  const url = await page.evaluate(`(async (a) => { await (${fn.toString()})(a); return window.grab(); })(${JSON.stringify(arg ?? null)})`);
  fs.writeFileSync(path.join(dir, String(i).padStart(5, '0') + '.jpg'), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
}
function dirFor(name) { const d = path.join(OUT, name); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); return d; }

module.exports = { open, snap, dirFor, pageLib, W, H, FPS, OUT };
