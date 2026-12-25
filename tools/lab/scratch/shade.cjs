// are the shadows ever left behind? After each thing that can change them the picture is compared with one whose shadows are drawn afresh.
const { chromium } = require('/opt/npm-tools/node_modules/playwright'); const BASE = process.env.BASE || 'http://localhost:3113', detail = process.argv[2] || 'low';
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 900, height: 620 } }); page.setDefaultTimeout(280000); page.on('pageerror', (e) => console.log('ERROR', e.message)); await page.goto(BASE + '/create?detail=' + detail); await page.waitForFunction(() => !!window.__lab);
  await page.evaluate(async () => { const L = window.__lab; L.hold?.(true); const c = L.renderer.domElement, gl = L.renderer.getContext(); window.shot = () => { const w = c.width, h = c.height, b = new Uint8Array(4 * w * h); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
    window.compare = async (name, frames = 3) => { for (let i = 0; i < frames; i++) L.tick(1 / 60); L.tick(0); const a = window.shot(); let drew = 0; const r = L.renderer.shadowMap.render; L.renderer.shadowMap.needsUpdate = true; L.tick(0); L.renderer.shadowMap.needsUpdate = true; L.tick(0); const b = window.shot(); let n = 0, most = 0; for (let i = 0; i < a.length; i += 4) { const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); if (d > 20) n++; if (d > most) most = d; } return `${n < 40 ? 'ok  ' : 'FAIL'} ${name}: ${n} pixels differ, most ${most}`; };
    for (let k = 0; k < 60 && (k < 6 || L.loading()); k++) { L.tick(1 / 60); await new Promise((r) => setTimeout(r, 400)); } for (let i = 0; i < 30; i++) L.tick(1 / 60); });
  const say = async (name, act, frames) => console.log(await page.evaluate(async ([name, act, frames]) => { const L = window.__lab, sim = L.sim; await eval(`(async () => { ${act} })()`); return window.compare(name, frames); }, [name, act, frames ?? 3]));
  await say('at rest', '');
  // (does the check see a shadow that has been left behind? With the refresh blocked it has to complain.)
  console.log('control, has to fail:', await page.evaluate(async () => { const L = window.__lab, sm = L.renderer.shadowMap; const b = L.sim.addBlock([-3, 0.25, 3.4]); for (let i = 0; i < 4; i++) L.tick(1 / 60); Object.defineProperty(sm, 'needsUpdate', { configurable: true, get: () => false, set: () => {} }); b.body.setTranslation({ x: -4, y: 0.25, z: 3.4 }, true); for (let i = 0; i < 4; i++) L.tick(1 / 60); L.tick(0); const a = window.shot(); delete sm.needsUpdate; sm.needsUpdate = true; L.tick(0); sm.needsUpdate = true; L.tick(0); const c = window.shot(); let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - c[i]) > 20) n++; L.sim.remove(b); return n + ' pixels differ'; }));
  await say('a block is put down', 'window.b = sim.addBlock([-3, 1.2, 3.4]);', 60);
  await say('it is moved a little', 'window.b.body.setTranslation({ x: -2.6, y: 0.25, z: 3.4 }, true);', 8);
  await say('it is turned', 'window.b.body.setRotation({ x: 0, y: 0.4, z: 0, w: 0.9165 }, true);', 8);
  await say('it is taken away', 'sim.remove(window.b);', 2);
  await say('a load bends the plank', 'window.c = sim.addBlock([0.1, 1.4, 0.5], undefined, "block");', 90);
  await say('a wall is painted', '{ const o = sim.objects.find((o) => o.kind === "wall_render"); window.s0 = L.surfacesOf(o.kind)[0].id; } L.paintPart(sim.objects.find((o) => o.kind === "wall_render"), window.s0, { k: "paint", c: 0x336699, g: 0.3, w: 0 });', 6);
  await say('the house is carried', 'const d = sim.objects.find((o) => o.kind === "door"), t = [...d.wp]; sim.grab(d); for (let i = 0; i < 30; i++) { sim.moveHeld([t[0] - i * 0.03, t[1] + 0.22, t[2]], t[1]); L.tick(1 / 30); }', 4);
  await say('it is let down', 'sim.release();', 100);
  await say('on the hill', 'window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" })); for (const k of "pple") window.dispatchEvent(new KeyboardEvent("keydown", { key: k })); for (let i = 0; i < 6; i++) { L.tick(1 / 60); await new Promise((r) => setTimeout(r, 500)); }', 3);
  await say('back in the lab', 'for (const k of "apple") window.dispatchEvent(new KeyboardEvent("keydown", { key: k })); for (let i = 0; i < 6; i++) { L.tick(1 / 60); await new Promise((r) => setTimeout(r, 300)); }', 3);
  await say('in an earthquake', 'L.simulate("earthquake", 2); for (let i = 0; i < 240; i++) sim.step(1 / 60);', 3);
  await say('after it', 'L.stopSimulation(); for (let i = 0; i < 200; i++) sim.step(1 / 60);', 60);
  await browser.close();
})();
