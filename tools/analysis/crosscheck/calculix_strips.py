"""Strips of cross-laminated timber as solids in CalculiX (http://www.calculix.de), for the one thing no plate program can check for another: how a
layered plate shears through its thickness.

Each strip is modelled layer by layer in twenty-node bricks (four deep in every layer), with the boards' own stiffnesses along
and across their grain, resting on its two ends under its own weight. No plate theory is in it. Its sag at mid-span is written
out for the engine's own strip of layered plates to be held against (src/analysis/tests/laminate.test.ts).

node tools/analysis/crosscheck/calculix_layups.ts layups.json      (the lab's standard panels, as the converter lays them up)
python3 calculix_strips.py layups.json ../../../src/analysis/crosscheck/reference/calculix_strips.json
"""
import json, subprocess, sys, os
lam = json.load(open(sys.argv[1]))
TINY, E3 = 1e-6, 370e6            # across its grain in the plane a board carries nothing (a millionth, so the solver has something); through the thickness it has its real stiffness

def sag(t, layers, L, across_span, per_layer=4, nx=48, tmp='.'):
    """Mid-span sag of a strip t thick spanning L. across_span: the panel turned so that its outer boards lie across the span."""
    b, rho, g = 0.2, 470.0, 9.81
    zs = [0.0]
    for l in layers:
        for k in range(per_layer): zs.append(zs[-1] + l['thickness'] / per_layer)
    nz = len(zs) - 1; ids = {}
    nid = lambda i, j, k: ids.setdefault((i, j, k), len(ids) + 1)
    out = ['*NODE']
    for i in range(2 * nx + 1):
        for j in range(3):
            for k in range(2 * nz + 1):
                if (i % 2) + (j % 2) + (k % 2) > 1: continue
                z = zs[k // 2] if k % 2 == 0 else (zs[k // 2] + zs[k // 2 + 1]) / 2
                out.append('%d, %.10g, %.10g, %.10g' % (nid(i, j, k), L * i / (2 * nx), b * j / 2, z))
    sets = {}
    e = 0
    for li, l in enumerate(layers):
        name = 'L%d' % li; sets[name] = []
        for kk in range(per_layer):
            K = 2 * (li * per_layer + kk)
            for i in range(nx):
                I = 2 * i; e += 1; sets[name].append(e)
                c = [(I, 0, K), (I + 2, 0, K), (I + 2, 2, K), (I, 2, K), (I, 0, K + 2), (I + 2, 0, K + 2), (I + 2, 2, K + 2), (I, 2, K + 2),
                     (I + 1, 0, K), (I + 2, 1, K), (I + 1, 2, K), (I, 1, K), (I + 1, 0, K + 2), (I + 2, 1, K + 2), (I + 1, 2, K + 2), (I, 1, K + 2),
                     (I, 0, K + 1), (I + 2, 0, K + 1), (I + 2, 2, K + 1), (I, 2, K + 1)]
                sets.setdefault('_el', []).append('%d, %s' % (e, ', '.join(str(nid(*p)) for p in c[:10])) + ',\n' + ', '.join(str(nid(*p)) for p in c[10:]))
    out.append('*ELEMENT, TYPE=C3D20R, ELSET=ALL'); out += sets.pop('_el')
    for name, els in sets.items():
        out.append('*ELSET, ELSET=%s' % name); out += [', '.join(map(str, els[q:q + 12])) for q in range(0, len(els), 12)]
    for li, l in enumerate(layers):
        along = bool(l.get('across')) == across_span          # this layer's grain runs along the span
        E0, G12, G13, G23 = l['E1'], l['G12'], l['G13'], l['G23']
        ex, ey = (E0, TINY * E0) if along else (TINY * E0, E0)
        gxz, gyz = (G13, G23) if along else (G23, G13)
        out += ['*MATERIAL, NAME=M%d' % li, '*ELASTIC, TYPE=ENGINEERING CONSTANTS', '%g, %g, %g, 0, 0, 0, %g, %g,' % (ex, ey, E3, G12, gxz), '%g' % gyz, '*DENSITY', '%g' % rho, '*SOLID SECTION, ELSET=L%d, MATERIAL=M%d' % (li, li)]
    ends = [nid(i, j, k) for (i, j, k) in ids if i in (0, 2 * nx)]
    mid = [nid(nx, j, k) for (i, j, k) in ids if i == nx]; centre = nid(nx, 1, nz) if (nx, 1, nz) in ids else nid(nx, 0, nz)
    out += ['*NSET, NSET=ENDS'] + [', '.join(map(str, ends[q:q + 12])) for q in range(0, len(ends), 12)]
    out += ['*NSET, NSET=MIDSPAN'] + [', '.join(map(str, mid[q:q + 12])) for q in range(0, len(mid), 12)]
    out += ['*NSET, NSET=EVERY, GENERATE', '1, %d' % len(ids)]
    # the two end faces cannot move up or down, which leaves them free to turn; nothing moves sideways; one node stops it sliding along
    out += ['*BOUNDARY', 'ENDS, 3, 3', 'EVERY, 2, 2', '%d, 1, 1' % nid(0, 0, nz)]
    out += ['*STEP', '*STATIC', '*DLOAD', 'ALL, GRAV, %g, 0, 0, -1' % g, '*NODE PRINT, NSET=MIDSPAN', 'U', '*END STEP']
    job = os.path.join(tmp, 'strip'); open(job + '.inp', 'w').write('\n'.join(out) + '\n')
    subprocess.run(['ccx', 'strip'], cwd=tmp, capture_output=True, check=True)
    rows = [r.split() for r in open(job + '.dat') if len(r.split()) == 4 and r.split()[0].isdigit()]
    return -sum(float(r[3]) for r in rows) / len(rows), rho * g * t        # the mean over the depth at mid-span, and the load per square metre

if __name__ == '__main__':
    import tempfile
    rows = []
    with tempfile.TemporaryDirectory() as tmp:
        for t, d in lam.items():
            t = float(t)
            for across in (False, True):
                for ratio in (10, 20, 30):
                    L = ratio * t; w, q = sag(t, d['layers'], L, across, tmp=tmp)
                    rows.append({'thickness': t, 'across': across, 'span': L, 'load': q, 'sag': w})
                    print('%3.0f mm %s span %4.1f m: %.5e m' % (t * 1000, 'across' if across else 'along ', L, w), flush=True)
    version = subprocess.run(['ccx', '-v'], capture_output=True, text=True).stdout.strip().split('\n')[-1].strip()
    json.dump({'tool': 'CalculiX', 'version': version, 'notes': 'Solid strips, every layer in four rows of twenty-node bricks (C3D20R), 48 along the span, resting on both ends under their own weight (470 kg/m3). sag: the mean over the depth at mid-span, m. load: N/m2. across: the panel turned so that its outer boards lie across the span. Boards: a millionth of their stiffness across the grain in the plane, 370 N/mm2 through the thickness.', 'strips': rows}, open(sys.argv[2], 'w'), indent=1)
