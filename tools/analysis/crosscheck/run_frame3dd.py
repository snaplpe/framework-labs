"""Runs the exported models in Frame3DD (https://hpgavin.github.io/frame3dd, GPL: run here as a separate program, only to
compare numbers) and writes its answers.
python3 run_frame3dd.py models.json out.json /path/to/frame3dd

Frame3DD has Z up and this project has Y up, so each model is turned a quarter turn about X on the way in, (x, y, z) -> (x, -z, y),
and its answers are turned back. Its local y and z axes are this project's -z and y, so Iy and Iz, and the shear areas, swap.
Its output is printed to six decimals (three for reactions): every case is run twice, the second time with the loads scaled so
that the largest movement prints with nine or ten figures. The analysis is linear, so scaling the loads scales the answers.
Left out: truss bars, releases, springs, moments applied partway along a member.
"""
import os, re, subprocess, sys, tempfile
from common import DOFS, load_models, fixity, member_loads, uses, write

turn = lambda v: [v[0], -v[2], v[1]]          # this project's axes -> Frame3DD's
back = lambda v: [v[0], v[2], -v[1]]
BIG = 1e8                                     # a shear area this many times the section: no shear deformation to speak of
num = lambda v: repr(float(v))


def write_input(path, entry, case, scale):
    model = entry['model']
    ids = {p['id']: i + 1 for i, p in enumerate(model['nodes'])}
    fix = fixity(model)
    shear = any(m['section'].get('Asy') or m['section'].get('Asz') for m in model['members'])
    L = [f"{entry['id']} {case['id']} (N, m, kg)", str(len(ids))]
    for p in model['nodes']:
        L.append(f"{ids[p['id']]} {' '.join(num(v) for v in turn(p['at']))} 0")
    L.append(str(len(fix)))
    for node, (held, _, _) in fix.items():
        h = [int(x) for x in held]
        L.append(f"{ids[node]} {h[0]} {h[2]} {h[1]} {h[3]} {h[5]} {h[4]}")           # held directions do not change sign, only places: x, -z, y
    L.append(str(len(model['members'])))
    for i, m in enumerate(model['members']):
        s, mat = m['section'], m['material']
        asy, asz = s.get('Asz') or s['A'] * BIG, s.get('Asy') or s['A'] * BIG
        L.append(f"{i + 1} {ids[m['from']]} {ids[m['to']]} {num(s['A'])} {num(asy)} {num(asz)} {num(s['J'])} {num(s['Iz'])} {num(s['Iy'])} {num(mat['E'])} {num(mat['G'])} {num((m.get('roll') or 0.0) * 180 / 3.141592653589793)} {num(mat.get('density') or 0.0)}")
    L += ['1' if shear else '0', '0', '1', '1', '-1', '1']
    g = turn(case.get('gravity') or [0, 0, 0])
    L.append(' '.join(num(v * scale) for v in g))
    nl = {}                                       # Frame3DD keeps only the last line given for a node: add them up first
    for l in case.get('nodeLoads') or []:
        t = nl.setdefault(l['node'], [0.0] * 6)
        for k in range(3):
            t[k] += (l.get('force') or [0, 0, 0])[k]; t[3 + k] += (l.get('moment') or [0, 0, 0])[k]
    L.append(str(len(nl)))
    for node, t in nl.items():
        L.append(f"{ids[node]} {' '.join(num(v * scale) for v in turn(t[:3]))} {' '.join(num(v * scale) for v in turn(t[3:]))}")
    loads, el = member_loads(model, case), {m['id']: i + 1 for i, m in enumerate(model['members'])}
    mine = lambda v: [v[0], -v[2], v[1]]         # a load in this project's local axes -> Frame3DD's local axes
    uni, trap, pts = [], [], []
    for m in model['members']:
        for q in loads[m['id']]:
            if q[0] == 'point':
                if any(q[3]): raise NotImplementedError('a moment applied partway along a member')
                # With shear deformation on, Frame3DD's answer for a point load inside a member differs from this engine's, PyNite's and
                # OpenSees's by up to 1%; with the member cut at the load (model X4c) all four agree. So that case is compared as X4c.
                if shear: raise NotImplementedError('a point load inside a member that deforms in shear: compared with the member cut at the load instead (X4c)')
                pts.append(f"{el[m['id']]} {' '.join(num(v * scale) for v in mine(q[2]))} {num(q[1])}")
            elif q[1] == 0 and abs(q[2] - m['axes']['L']) < 1e-12 and q[3] == q[4]:
                uni.append(f"{el[m['id']]} {' '.join(num(v * scale) for v in mine(q[3]))}")
            else:
                w1, w2 = mine(q[3]), mine(q[4])
                trap.append(f"{el[m['id']]} " + '\n   '.join(f"{num(q[1])} {num(q[2])} {num(w1[k] * scale)} {num(w2[k] * scale)}" if (w1[k] or w2[k]) else '0 0 0 0' for k in range(3)))
    L += [str(len(uni))] + uni + [str(len(trap))] + trap + [str(len(pts))] + pts + ['0']
    sunk = [(node, s) for node, (_, _, s) in fix.items() if any(s)]
    L.append(str(len(sunk)))
    for node, s in sunk:
        L.append(f"{ids[node]} {' '.join(num(v * scale) for v in turn(s[:3]))} {' '.join(num(v * scale) for v in turn(s[3:]))}")
    L.append('0')                                 # no modes of vibration
    with open(path, 'w') as f:
        f.write('\n'.join(L) + '\n')
    return ids


def read_output(path, ids):
    text = open(path).read()
    rows = lambda head, stop: re.search(head + r'[^\n]*\n[^\n]*\n(.*?)' + stop, text, re.S).group(1).strip().split('\n')
    table = {}
    for name, head, stop in (('u', r'N O D E   D I S P L A C E M E N T S', r'F R A M E   E L E M E N T'), ('r', r'R E A C T I O N S', r'R M S')):
        t = {}
        for row in rows(head, stop):
            c = row.split()
            if len(c) == 7: t[int(c[0])] = [float(v) for v in c[1:]]
        table[name] = t
    err = float(re.search(r'E Q U I L I B R I U M    E R R O R:\s*(\S+)', text).group(1))
    return table['u'], table['r'], err


def run_case(exe, entry, case, work):
    model = entry['model']
    scale, res = 1.0, None
    for attempt in range(2):
        inp, out = os.path.join(work, 'm.3dd'), os.path.join(work, 'm.out')
        ids = write_input(inp, entry, case, scale)
        if os.path.exists(out): os.remove(out)
        p = subprocess.run([exe, '-i', inp, '-o', out, '-q'], capture_output=True, text=True, timeout=120)
        if not os.path.exists(out): raise RuntimeError((p.stdout + p.stderr).strip()[-200:] or 'Frame3DD wrote nothing')
        u, r, err = read_output(out, ids)
        if attempt == 0:
            top = max([abs(v) for row in u.values() for v in row] + [abs(v) * 1e-3 for row in r.values() for v in row] or [0.0])
            if top == 0.0: break
            scale = 10 ** round(3 - __import__('math').log10(top))       # aim for a largest printed value near a thousand
    un = lambda row: [v / scale for v in (back(row[:3]) + back(row[3:]))]
    uo = {p['id']: un(u.get(ids[p['id']], [0.0] * 6)) for p in model['nodes']}
    ro = {node: un(r.get(ids[node], [0.0] * 6)) for node in fixity(model)}
    return {'u': uo, 'reactions': ro}, [1e-6 / scale, 1e-6 / scale, 1e-3 / scale, 1e-3 / scale]


def run(exe, entry, work):
    need = uses(entry['model'])
    for f, why in (('truss', 'truss bars'), ('release', 'releases'), ('spring', 'springs'), ('arm', 'stiff arms at member ends'), ('plate', 'plates')):
        if f in need: return {'skipped': why}, {}
    cases, left, res = {}, [], {}
    for c in entry['model']['cases']:
        try:
            cases[c['id']], res[c['id']] = run_case(exe, entry, c, work)
        except NotImplementedError as e:
            left.append(f"{c['id']}: {e}")
    return ({'cases': cases, 'left': left} if cases else {'skipped': '; '.join(left)}), res


if __name__ == '__main__':
    exe, results, resolution = sys.argv[3], {}, {}
    said = subprocess.run([exe, '-a'], capture_output=True, text=True)
    version = re.search(r'version:\s*(\S+)', said.stdout + said.stderr)
    source = f' (source {sys.argv[4]})' if len(sys.argv) > 4 else ''
    with tempfile.TemporaryDirectory() as work:
        for entry in load_models(sys.argv[1]):
            try:
                results[entry['id']], resolution[entry['id']] = run(exe, entry, work)
            except Exception as e:
                results[entry['id']] = {'skipped': f'{type(e).__name__}: {e}'[:200]}
    import json
    write(sys.argv[2], 'Frame3DD', (version.group(1) if version else 'unknown') + source, 'Run with loads scaled up so that its six-decimal output carries nine or ten figures. Left out: truss bars, releases, springs, moments applied partway along a member, and point loads inside members that deform in shear (see X4c).', results)
    d = json.load(open(sys.argv[2])); d['resolution'] = {k: v for k, v in resolution.items() if v}
    json.dump(d, open(sys.argv[2], 'w'), separators=(',', ':'))
