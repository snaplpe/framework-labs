const { chromium } = require('/opt/npm-tools/node_modules/playwright'); (async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const p = await b.newPage({ viewport: { width: 960, height: 540 } });
  p.on('pageerror', (e) => console.log('PAGEERROR', (e.stack || e.message).slice(0, 900))); p.on('console', (m) => console.log(m.type(), m.text().slice(0, 700)));
  await p.goto('http://localhost:3111/create'); await p.waitForTimeout(+process.argv[2] || 15000); console.log('lab', await p.evaluate(() => typeof window.__lab)); await p.screenshot({ path: '/home/claude/shots/open.png' }); await b.close(); })();
