import sys, time; sys.path.insert(0, '/home/claude/framework-labs/tools/lab/kit'); sys.path.insert(0, '/home/claude/labtest')
import lib as L, numpy as np, m_cars as C, kit
name = sys.argv[1]; q = 0 if name.endswith('-') else 1; name = name.rstrip('-'); L.quality(q); t = time.time(); K = kit.Kit(name); kit.REG['car_' + name][0](K); print(name, 'triangles', sum(len(m.t) for p in K.pieces for m, _, _ in p.parts), f'{time.time() - t:.1f}s', {p.name: sum(len(m.t) for m, _, _ in p.parts) for p in K.pieces}); print('fins', sorted({f for p in K.pieces for _, f, _ in p.parts})); allp = np.vstack([m.p for p in K.pieces for m, _, _ in p.parts]); print('size', allp.min(0), allp.max(0))
import carview as V; V.setup(1300, 700, 32); by = {}
for p in K.pieces:
    for m, f, _ in p.parts: by.setdefault(f, []).append(m)
for f, ms in by.items(): V.add(L.merge(ms), f)
sc = float(sys.argv[3]) if len(sys.argv) > 3 and sys.argv[3].replace('.', '').isdigit() and '.' in sys.argv[3] else 1.0
for v in sys.argv[2].split(','): V.shoot(f'/home/claude/shots/cars/{v}.jpg', v, sc)
