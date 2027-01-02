"""Runs models made only of plates in CalculiX's shells (http://www.calculix.de) and writes the movements it gives.
python3 run_calculix.py models.json out.json [model id ...]

NOT one of the references the tests hold the engine to: a second look, with known limits (see README.md, "CalculiX").
CalculiX has no plate of its own. Its eight-node shell (S8R) is blown up into one twenty-node solid through the thickness, with
the layers inside it. For cross-laminated timber that shell is too stiff in shear through the thickness: against CalculiX's own
solid model of the same strip it sags 12 to 45% too little where this engine's layered plate is within 3%. What CalculiX is
used as a referee for is its solids: calculix_strips.py.

How a model is put to it: each four-node plate gets a node half way along each side; layers go in as a composite section with
each layer's own directions; boards that carry nothing across their grain are given a millionth of their stiffness there and
370 N/mm2 (as a share of 11 000) through the thickness. A side of a four-node plate stays straight between its ends, so a side
held at both ends is held at its middle node too: without that the shell's edge bulges between supports and a wall held along
its foot comes out 30% too soft.
Left out: every model with members, stiff links included, springs, settlements, plates that bend as thicker than they are.
(Stiff links were tried as rigid bodies of two shell nodes. The linked panel came out loose, moving 10^11 mm, and a whole
house came out up to four times too soft. Why was not run down; until it is, such models are refused and not guessed at.)
"""
import json, math, os, subprocess, sys, tempfile
from common import load_models, fixity, write

TINY, THROUGH = 1e-6, 370e6 / 11e9

def cross(a, b): return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
def unit(a): L = math.sqrt(sum(v * v for v in a)); return [v / L for v in a]

def run_case(entry, case, tmp):
    model = entry['model']
    if model['members']: raise NotImplementedError('members, stiff links between panels included')
    tag = {p['id']: i + 1 for i, p in enumerate(model['nodes'])}; at = {p['id']: p['at'] for p in model['nodes']}
    out = ['*NODE'] + ['%d, %.12g, %.12g, %.12g' % (tag[p['id']], *p['at']) for p in model['nodes']]
    nxt = len(tag) + 1; mids = {}; elements = []; sections = {}; materials = {}; orients = {}
    def mid(a, b):
        nonlocal nxt
        key = (min(a, b), max(a, b))
        if key not in mids:
            mids[key] = nxt; out.append('%d, %.12g, %.12g, %.12g' % (nxt, *[(x + y) / 2 for x, y in zip(at[a], at[b])])); nxt += 1
        return mids[key]
    def named(table, key, prefix):
        if key not in table: table[key] = '%s%d' % (prefix, len(table) + 1)
        return table[key]
    for k, pl in enumerate(model.get('plates') or []):
        if pl.get('bendingThickness'): raise NotImplementedError('a plate that bends as a thicker one')
        n = pl['nodes']; c = [at[x] for x in n]
        nrm = unit(cross([c[2][i] - c[0][i] for i in range(3)], [c[3][i] - c[1][i] for i in range(3)]))
        rho = pl['material'].get('density') or 0.0
        if pl.get('layers'):
            g = pl['grain']; g = unit([g[i] - nrm[i] * sum(g[q] * nrm[q] for q in range(3)) for i in range(3)]); side = cross(nrm, g)
            rows = []
            for l in pl['layers']:
                # across its grain: what the layer has; or, for boards that have nothing there, a millionth in the plane and softwood's own through the thickness
                E2, E3 = (l['E2'], l['E2']) if l['E2'] > 0 else (TINY * l['E1'], THROUGH * l['E1'])
                m = named(materials, ('layer', l['E1'], E2, E3, l.get('nu12') or 0.0, l['G12'], l['G13'], l['G23'], rho), 'M')
                a, b = (side, [-v for v in g]) if l.get('across') else (g, side)
                o = named(orients, tuple(round(v, 9) for v in a + b), 'O')
                rows.append('%.12g, , %s, %s' % (l['thickness'], m, o))
            sec = named(sections, ('composite', tuple(rows)), 'S')
        else:
            mat = pl['material']; nu = mat['nu'] if mat.get('nu') is not None else mat['E'] / (2 * mat['G']) - 1
            if abs(mat['E'] / (2 * (1 + nu)) - mat['G']) > 1e-6 * mat['G']: raise NotImplementedError('a plate of one material whose shear stiffness is its own')
            m = named(materials, ('plain', mat['E'], nu, rho), 'M'); sec = named(sections, ('plain', m, pl['thickness']), 'S')
        elements.append((sec, '%d, %s' % (k + 1, ', '.join(str(v) for v in [tag[n[0]], tag[n[1]], tag[n[2]], tag[n[3]], mid(n[0], n[1]), mid(n[1], n[2]), mid(n[2], n[3]), mid(n[3], n[0])]))))
    for sec in sections.values():
        out.append('*ELEMENT, TYPE=S8R, ELSET=%s' % sec); out += [row for s, row in elements if s == sec]
    out.append('*ELSET, ELSET=EVERY'); out += [s + ',' for s in sections.values()]
    for key, name in materials.items():
        out.append('*MATERIAL, NAME=%s' % name)
        if key[0] == 'layer': _, E1, E2, E3, nu, G12, G13, G23, rho = key; out += ['*ELASTIC, TYPE=ENGINEERING CONSTANTS', '%.12g, %.12g, %.12g, %.12g, 0, 0, %.12g, %.12g,' % (E1, E2, E3, nu, G12, G13), '%.12g' % G23]
        else: _, E, nu, rho = key; out += ['*ELASTIC', '%.12g, %.12g' % (E, nu)]
        out += ['*DENSITY', '%.12g' % rho]
    for key, name in orients.items(): out += ['*ORIENTATION, NAME=%s, SYSTEM=RECTANGULAR' % name, ', '.join('%.9g' % v for v in key)]
    for key, name in sections.items():
        if key[0] == 'composite': out += ['*SHELL SECTION, COMPOSITE, ELSET=%s' % name] + list(key[1])
        else: out += ['*SHELL SECTION, ELSET=%s, MATERIAL=%s' % (name, key[1]), '%.12g' % key[2]]
    eff = {}                                   # node -> the six directions it is held in
    for node, (h, spring, settle) in fixity(model).items():
        if any(spring) or any(settle): raise NotImplementedError('springs and settlements')
        eff[node] = list(h)
    held = []
    for node, h in eff.items(): held += ['%d, %d, %d' % (tag[node], k + 1, k + 1) for k in range(6) if h[k]]
    # A side of a four-node plate stays straight between its two ends. The eight-node shell has a node in the middle of each side,
    # which is free to bulge unless it is told otherwise: a side held at both ends is held in the middle too, in whatever way both ends are
    for (a, b), m in mids.items():
        if a in eff and b in eff: held += ['%d, %d, %d' % (m, k + 1, k + 1) for k in range(6) if eff[a][k] and eff[b][k]]
    out += ['*BOUNDARY'] + held
    corners = sorted(tag.values())
    out += ['*NSET, NSET=CORNERS'] + [', '.join(map(str, corners[q:q + 12])) for q in range(0, len(corners), 12)]
    out += ['*STEP', '*STATIC']
    if case.get('gravity'):
        g = case['gravity']; size = math.sqrt(sum(v * v for v in g))
        out += ['*DLOAD', 'EVERY, GRAV, %.12g, %.12g, %.12g, %.12g' % (size, *[v / size for v in g])]
    loads = []
    for l in case.get('nodeLoads') or []:
        loads += ['%d, %d, %.12g' % (tag[l['node']], k + 1, v) for k, v in enumerate((l.get('force') or [0, 0, 0]) + (l.get('moment') or [0, 0, 0])) if v]
    if case.get('areaLoads') or case.get('lineLoads') or case.get('pointLoads'): raise NotImplementedError('loads spread over plates or put on members')
    if loads: out += ['*CLOAD'] + loads
    out += ['*NODE PRINT, NSET=CORNERS', 'U', '*END STEP']
    open(os.path.join(tmp, 'job.inp'), 'w').write('\n'.join(out) + '\n')
    done = subprocess.run(['ccx', 'job'], cwd=tmp, capture_output=True, text=True)
    if done.returncode != 0 or not os.path.exists(os.path.join(tmp, 'job.dat')): raise RuntimeError('CalculiX did not finish: ' + (done.stdout + done.stderr)[-300:])
    back = {v: k for k, v in tag.items()}; u = {}
    for row in open(os.path.join(tmp, 'job.dat')):
        parts = row.split()
        if len(parts) == 4 and parts[0].isdigit() and int(parts[0]) in back: u[back[int(parts[0])]] = [float(v) for v in parts[1:]] + [0.0, 0.0, 0.0]
    if len(u) != len(tag): raise RuntimeError('CalculiX gave movements for %d of %d nodes' % (len(u), len(tag)))
    return {'u': u, 'reactions': {}}

if __name__ == '__main__':
    want = sys.argv[3:]; results = {}
    version = subprocess.run(['ccx', '-v'], capture_output=True, text=True).stdout.strip().split('\n')[-1].strip() or 'unknown'
    for entry in load_models(sys.argv[1]):
        if want and entry['id'] not in want: continue
        cases, left = {}, []
        for c in entry['model']['cases']:
            with tempfile.TemporaryDirectory() as tmp:
                try: cases[c['id']] = run_case(entry, c, tmp)
                except NotImplementedError as e: left.append('%s: %s' % (c['id'], e))
                except Exception as e: left.append('%s: %s: %s' % (c['id'], type(e).__name__, str(e)[:300]))
        results[entry['id']] = {'cases': cases, 'left': left} if cases else {'skipped': '; '.join(left)}
        print(entry['id'], 'done' if cases else results[entry['id']]['skipped'][:300], flush=True)
    write(sys.argv[2], 'CalculiX', version, 'Eight-node shells blown up into solids, layers inside. Only movements of the plates\' corner nodes are kept. Left out: models with members or stiff links, springs, settlements, cored plates. Not a reference: see the script.', results)
