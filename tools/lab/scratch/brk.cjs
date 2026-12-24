// look at broken things close up: node brk.cjs name "code" secs "cam" "tgt" fov
const { open } = require('/home/claude/trailer/lib.cjs'); const fs = require('fs'), path = require('path');
const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
(async () => {
  const { browser, page } = await open({ clean: true }); const out = '/home/claude/shots'; page.on('console', (m) => { if (/rror|arn/.test(m.type())) console.log('CONSOLE', m.text().slice(0, 300)); });
  for (const j of jobs) {
    await page.evaluate((w) => { const L = window.__lab, sim = L.sim; if (L.hazard) L.stopSimulation(); if (!/^KEEP/.test(w)) L.clear(); eval(w.replace(/^KEEP/, '')); }, j.code ?? 'KEEP');
    if (j.hazard) await page.evaluate(([k, l, s]) => window.__lab.simulate(k, l, s), [...j.hazard, j.secs ?? 20]);
    const shots = j.shots ?? [j]; let t = 0;
    for (const [i, s] of shots.entries()) {
      const r = await page.evaluate(async ([n, c, g, f, after]) => { const L = window.__lab, sim = L.sim, t0 = performance.now(); if (after) eval(after); { const r = L.renderer.render; L.renderer.render = () => {}; for (let i = 0; i < n; i++) L.tick(1 / 60); L.renderer.render = r; } const ms = (performance.now() - t0) / Math.max(1, n); window.cam(c, g, f); L.tick(1 / 60); await new Promise((r) => setTimeout(r, 1200)); const t1 = performance.now(); L.tick(0.0001); return { url: window.grab(), ms, draw: performance.now() - t1, n: sim.objects.length, bits: L.debris.count, calls: L.renderer.info.render.calls, tris: L.renderer.info.render.triangles, what: Object.entries(sim.objects.reduce((a, o) => { const k = o.label + (o.cells ? '*' : ''); a[k] = (a[k] ?? 0) + 1; return a; }, {})).map(([k, n]) => `${n} ${k}`).join(', ') }; }, [Math.round((s.t - t) * 60), s.cam, s.tgt, s.fov ?? 40, s.after ?? '']); t = s.t;
      fs.writeFileSync(path.join(out, `${j.name}${shots.length > 1 ? '_' + (i + 1) : ''}.jpg`), Buffer.from(r.url.slice(r.url.indexOf(',') + 1), 'base64')); console.log(j.name, s.t + 's', 'step', r.ms.toFixed(1), 'draw', r.draw.toFixed(0), 'ms', r.n, 'parts', r.bits, 'bits', r.calls, 'calls', r.tris, 'tris |', r.what);
    }
  }
  await browser.close();
})();
