"""Runs the exported models in PyNite (https://github.com/JWock82/Pynite, MIT licence) and writes its answers.
python3 run_pynite.py models.json out.json
PyNite has no shear deformation, so models that give shear areas are left out.
"""
import sys, math, importlib.metadata
from Pynite import FEModel3D
from common import DOFS, load_models, fixity, uses, write

D = ['DX', 'DY', 'DZ', 'RX', 'RY', 'RZ']
GF, GM, LF, LM = ['FX', 'FY', 'FZ'], ['MX', 'MY', 'MZ'], ['Fx', 'Fy', 'Fz'], ['Mx', 'My', 'Mz']


def run(entry):
    model, need = entry['model'], uses(entry['model'])
    if 'shear' in need:
        return {'skipped': 'shear deformation'}
    if 'arm' in need:
        return {'skipped': 'stiff arms at member ends'}
    if 'plate' in need:
        return {'skipped': 'plates'}
    fe = FEModel3D()
    for p in model['nodes']:
        fe.add_node(p['id'], *p['at'])
    for i, m in enumerate(model['members']):
        mat, sec = m['material'], m['section']
        fe.add_material(f'mat{i}', mat['E'], mat['G'], 0.3, mat.get('density') or 0.0)
        fe.add_section(f'sec{i}', sec['A'], sec['Iy'], sec['Iz'], sec['J'] or 1e-12)
        fe.add_member(m['id'], m['from'], m['to'], f'mat{i}', f'sec{i}', rotation=math.degrees(m.get('roll') or 0.0))
        rel = [False] * 12
        for end, o in (('from', 0), ('to', 6)):
            for d in (m.get('release') or {}).get(end) or []:
                rel[o + DOFS.index(d)] = True
        if m.get('kind') == 'truss':
            for k in (4, 5, 10, 11): rel[k] = True
        if any(rel):
            fe.def_releases(m['id'], *rel)
    fix = fixity(model)
    for d in entry['inactive']:                      # a direction nothing is stiff in has to be held by hand here
        fix.setdefault(d['node'], ([False] * 6, [0.0] * 6, [0.0] * 6))[0][DOFS.index(d['dof'])] = True
    for node, (held, spring, settle) in fix.items():
        fe.def_support(node, *held)
        for k in range(6):
            if spring[k]: fe.def_support_spring(node, D[k], spring[k])
            if settle[k]: fe.def_node_disp(node, D[k], settle[k])
    for c in model['cases']:
        cid = c['id']
        for l in c.get('nodeLoads') or []:
            for k in range(3):
                if (l.get('force') or [0, 0, 0])[k]: fe.add_node_load(l['node'], GF[k], l['force'][k], case=cid)
                if (l.get('moment') or [0, 0, 0])[k]: fe.add_node_load(l['node'], GM[k], l['moment'][k], case=cid)
        for l in c.get('pointLoads') or []:
            F, M = (LF, LM) if l.get('axes') == 'local' else (GF, GM)
            for k in range(3):
                if (l.get('force') or [0, 0, 0])[k]: fe.add_member_pt_load(l['member'], F[k], l['force'][k], l['a'], case=cid)
                if (l.get('moment') or [0, 0, 0])[k]: fe.add_member_pt_load(l['member'], M[k], l['moment'][k], l['a'], case=cid)
        for l in c.get('lineLoads') or []:
            F, w2 = LF if l.get('axes') == 'local' else GF, l.get('w2') or l['w1']
            for k in range(3):
                if l['w1'][k] or w2[k]: fe.add_member_dist_load(l['member'], F[k], l['w1'][k], w2[k], l.get('a'), l.get('b'), case=cid)
        for k in range(3):
            if c.get('gravity') and c['gravity'][k]: fe.add_member_self_weight(GF[k], c['gravity'][k], case=cid)      # the material's density times this: N per m3
        fe.add_load_combo(cid, {cid: 1.0})
    fe.analyze_linear(check_stability=False)
    out = {}
    for c in model['cases']:
        cid = c['id']
        u = {p['id']: [float(getattr(fe.nodes[p['id']], d)[cid]) for d in D] for p in model['nodes']}
        r = {node: [float(getattr(fe.nodes[node], 'Rxn' + d)[cid]) for d in ['FX', 'FY', 'FZ', 'MX', 'MY', 'MZ']] for node in fixity(model)}
        out[cid] = {'u': u, 'reactions': r}
    return {'cases': out}


if __name__ == '__main__':
    results = {}
    for entry in load_models(sys.argv[1]):
        try:
            results[entry['id']] = run(entry)
        except Exception as e:      # say which model the other solver could not take, and carry on
            results[entry['id']] = {'skipped': f'{type(e).__name__}: {e}'[:200]}
    write(sys.argv[2], 'PyNite', importlib.metadata.version('PyNiteFEA'), 'Euler-Bernoulli members only: models with shear areas are left out.', results)
