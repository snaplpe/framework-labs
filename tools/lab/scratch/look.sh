#!/bin/bash
# look.sh [-n] names…   each model by itself, from the front and from the back, on one sheet (shots/sheet.jpg). -n: no new build
cd /home/claude/framework-labs; if [ "$1" = -n ]; then shift; else node tools/lab/kit/pack.mjs && bash /home/claude/labtest/serve.sh 2>&1 | tail -1; cd /home/claude/labtest && bash live.sh start; fi
cd /home/claude/labtest; L=""; for n in "$@"; do L="$L'$n',"; done
cat > /tmp/look.js <<EOJ
const out = []; for (const k of [$L]) { sim.clear(); const o = sim.addBlock([0, 0, 0], undefined, k); o.body.setTranslation({ x: 0, y: o.half[1] + 0.002, z: 0 }, true); go(0.05); for (let i = 0; i < 80; i++) { const g = L.kits.geometry(k, o.dims, 'max'); if (g && g.q === 'max') break; await new Promise((r) => setTimeout(r, 100)); } go(0.6); await new Promise((r) => setTimeout(r, 900));
 const R = Math.hypot(...o.half) * 2.3 + 0.12, y = o.half[1]; L.camera.near = 0.02; await snap(k + '_a', [R * 0.62, y + R * 0.42, R * 0.86], [0, y * 0.98, 0], 36, 3); await snap(k + '_b', [-R * 0.86, y + R * 0.30, -R * 0.62], [0, y * 0.98, 0], 36, 2); const g = L.kits.geometry(k, o.dims); out.push(k + ' ' + g.geo.index.count / 3 + ' in ' + g.mats.length + ' calls, ' + sim.objects.length + ' objects ' + sim.events.length); } res = out.join('; ');
EOJ
bash live.sh run /tmp/look.js; S=""; for n in "$@"; do S="$S ${n}_a ${n}_b"; done; python3 sheet.py sheet ${COLS:-4} $S
