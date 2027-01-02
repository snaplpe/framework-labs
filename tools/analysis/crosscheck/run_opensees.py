"""Runs the exported models in OpenSees (https://opensees.berkeley.edu, through OpenSeesPy) and writes its answers.
python3 run_opensees.py models.json out.json

OpenSees takes loads on a member only as a uniform load over its whole length or a point force, so here each member is
cut wherever a load starts, stops or sits: a load over part of a member becomes a uniform load on one of the pieces, and a
point force or moment becomes a load on the joint between two pieces. Left out: loads that vary along a member, loads on
truss bars, springs, and releases other than a hinge (rz or ry).

Stiff arms are OpenSees's joint offsets. Its Timoshenko element (used where shear deformation is counted) ignores those, so
such a member gets a node of its own at the end of each arm, tied rigidly to the joint.

Plates are OpenSees's ASDShellQ4 with an elastic section, or for a plate built in layers its LayeredShell section (see
layered_section below for what that does and does not check). Left out: plates of one material whose shear stiffness does
not follow from E and Poisson's ratio, and cored plates. For a model with thousands of nodes the answers at about three hundred
of them, evenly spread, are kept.
"""
import sys, importlib.metadata
import openseespy.opensees as ops
from common import DOFS, load_models, fixity, member_loads, plate_loads, self_weight, uses, write


# Plates: OpenSees's ASDShellQ4. Like this engine's plate it bends by the MITC4 rule and has extra ways of deforming in its own plane,
# so a wall bent in its plane comes out right (the plainer ShellMITC4 is a fifth too stiff there).
SHELL = 'ASDShellQ4'


def layered_section(sec_tag, pl, fibre):
    """A plate built in layers, as OpenSees's LayeredShell section.

    That section takes each layer as a single sheet at its middle, which loses the layer's own stiffness in bending. Here each
    layer goes in as three sheets of a third of its thickness, the outer two 9/8 as stiff and the middle one 3/4 as stiff:
    together they stretch and bend exactly as the one layer does (2/3 x 9/8 + 1/3 x 3/4 = 1 and 2/3 x 9/8 x (1/3)^2 = 1/12).
    For shear through the thickness the section knows only the plain sum of the layers' G x thickness (no 5/6, and not how a
    layered plate shears); so every sheet is given the one shear modulus that makes that sum this engine's own figure. OpenSees
    therefore checks how a layered plate stretches, bends and is assembled and solved, not the rule for its shear stiffness.
    (Found by trial on P13 and P14, the same floor with its grain turned a quarter turn: with 5/6 in, or with the two shears the
    other way round, the two programs differ by 1.4% and 6.3%; as written they agree to the last figures.)
    """
    t = pl['thickness']; S1, S2 = pl['shear']; parts = []
    for l in pl['layers']:
        # OpenSees's material divides by the stiffness across the grain, so it cannot be nought: boards that carry nothing
        # across their grain are given a billionth of their stiffness along it there
        E2 = l['E2'] if l['E2'] > 0 else 1e-9 * l['E1']
        nu = l.get('nu12') or 0.0
        Ex, Ey, nxy = (E2, l['E1'], nu * E2 / l['E1']) if l.get('across') else (l['E1'], E2, nu)
        for f in (9 / 8, 3 / 4, 9 / 8):
            key = (f * Ex, f * Ey, nxy, f * l['G12'], f * S2 / t, f * S1 / t)      # the last two: Gyz and Gzx
            if key not in fibre:
                n = 900000 + 2 * len(fibre)
                ops.nDMaterial('ElasticOrthotropic', n, key[0], key[1], key[0], nxy, 0.0, 0.0, key[3], key[4], key[5])
                ops.nDMaterial('PlateFiber', n + 1, n)
                fibre[key] = n + 1
            parts += [fibre[key], l['thickness'] / 3]
    ops.section('LayeredShell', sec_tag, len(parts) // 2, *parts)


def run_case(entry, case):
    model = entry['model']
    ops.wipe()
    ops.model('basic', '-ndm', 3, '-ndf', 6)
    tag = {p['id']: i + 1 for i, p in enumerate(model['nodes'])}
    for p in model['nodes']:
        ops.node(tag[p['id']], *p['at'])
    fix = fixity(model)
    for d in entry['inactive']:
        fix.setdefault(d['node'], ([False] * 6, [0.0] * 6, [0.0] * 6))[0][DOFS.index(d['dof'])] = True
    for node, (held, spring, settle) in fix.items():
        if any(spring): raise NotImplementedError('spring')
        ops.fix(tag[node], *[int(h) for h in held])
    loads = member_loads(model, case)
    next_node, next_el = len(tag) + 1, 1
    uniform, point, at_node = [], [], []       # (element, local w), (element, local f, fraction), (node tag, global force, global moment)
    for i, m in enumerate(model['members']):
        ax, L, sec, mat = m['axes'], m['axes']['L'], m['section'], m['material']
        mine = list(loads[m['id']])
        w = self_weight(m, case.get('gravity'))
        if w: mine.append(('line', 0.0, L, w, w))
        off = m.get('offset') or {}
        arm_i, arm_j = off.get('from') or [0.0, 0.0, 0.0], off.get('to') or [0.0, 0.0, 0.0]      # stiff arms: OpenSees calls them joint offsets
        if m.get('kind') == 'truss':
            if mine: raise NotImplementedError('a load on a truss bar')
            if any(arm_i) or any(arm_j): raise NotImplementedError('a truss bar on a stiff arm')
            ops.uniaxialMaterial('Elastic', 1000 + i, mat['E'])
            ops.element('Truss', next_el, tag[m['from']], tag[m['to']], sec['A'], 1000 + i); next_el += 1
            continue
        rel = m.get('release') or {}
        for d in (rel.get('from') or []) + (rel.get('to') or []):
            if d not in ('ry', 'rz'): raise NotImplementedError('a release other than a hinge')
        cuts = {0.0, L / 2, L}          # a cut at the middle too: OpenSees stops if a model has no joint free to move
        for q in mine:
            if q[0] == 'point': cuts.add(min(max(q[1], 0.0), L))
            else:
                if q[3] != q[4]: raise NotImplementedError('a load that varies along a member')
                cuts.update((q[1], q[2]))
        cuts = sorted(cuts)
        cuts = [c for k, c in enumerate(cuts) if k == 0 or c - cuts[k - 1] > 1e-9 * L]
        ids = [tag[m['from']]]
        timo = bool(sec.get('Asy') or sec.get('Asz'))
        if timo and any(arm_i):             # OpenSees's Timoshenko element takes no notice of joint offsets: give it a node of its own at the end of the arm, tied rigidly to the joint
            ops.node(next_node, *[model['nodes'][tag[m['from']] - 1]['at'][k] + arm_i[k] for k in range(3)]); ops.rigidLink('beam', tag[m['from']], next_node); ids = [next_node]; next_node += 1
        for c in cuts[1:-1]:
            ops.node(next_node, *[model['nodes'][tag[m['from']] - 1]['at'][k] + arm_i[k] + ax['x'][k] * c for k in range(3)]); ids.append(next_node); next_node += 1
        if timo and any(arm_j):
            ops.node(next_node, *[model['nodes'][tag[m['to']] - 1]['at'][k] + arm_j[k] for k in range(3)]); ops.rigidLink('beam', tag[m['to']], next_node); ids.append(next_node); next_node += 1
        else: ids.append(tag[m['to']])
        ops.geomTransf('Linear', i + 1, *ax['z'])
        first, last = i + 1, i + 1                  # the first and the last piece carry the arm at their outer end
        if timo: arm_i = arm_j = [0.0, 0.0, 0.0]
        if any(arm_i): first = 10000 + 2 * i; ops.geomTransf('Linear', first, *ax['z'], '-jntOffset', *arm_i, 0.0, 0.0, 0.0)
        if any(arm_j): last = 10001 + 2 * i; ops.geomTransf('Linear', last, *ax['z'], '-jntOffset', 0.0, 0.0, 0.0, *arm_j)
        for k in range(len(cuts) - 1):
            extra = []
            transf = first if k == 0 else last if k == len(cuts) - 2 else i + 1
            code = lambda d: (1 if k == 0 and d in (rel.get('from') or []) else 0) + (2 if k == len(cuts) - 2 and d in (rel.get('to') or []) else 0)
            if code('rz'): extra += ['-releasez', code('rz')]
            if code('ry'): extra += ['-releasey', code('ry')]
            if timo:
                if extra: raise NotImplementedError('a hinge on a member with shear deformation')
                ops.element('ElasticTimoshenkoBeam', next_el, ids[k], ids[k + 1], mat['E'], mat['G'], sec['A'], sec['J'], sec['Iy'], sec['Iz'], sec['Asy'], sec['Asz'], transf)
            else:
                ops.element('elasticBeamColumn', next_el, ids[k], ids[k + 1], sec['A'], mat['E'], mat['G'], sec['J'], sec['Iy'], sec['Iz'], transf, *extra)
            for q in mine:
                if q[0] == 'line' and q[1] <= cuts[k] + 1e-12 and q[2] >= cuts[k + 1] - 1e-12: uniform.append((next_el, q[3]))
            next_el += 1
        glob = lambda v: [ax['x'][k] * v[0] + ax['y'][k] * v[1] + ax['z'][k] * v[2] for k in range(3)]
        for q in mine:
            if q[0] == 'point':
                j = min(range(len(cuts)), key=lambda k: abs(cuts[k] - q[1]))
                at_node.append((ids[j], glob(q[2]), glob(q[3])))
    fibre = {}                                                 # the materials of layered plates, made once each
    for i, pl in enumerate(model.get('plates') or []):        # plates: an OpenSees four-node shell (see SHELL above)
        if pl.get('layers'):
            layered_section(5000 + i, pl, fibre)
            ops.element(SHELL, next_el, *[tag[n] for n in pl['nodes']], 5000 + i, '-local', *pl['grain']); next_el += 1
            continue
        mat = pl['material']; nu = mat['nu'] if mat.get('nu') is not None else mat['E'] / (2 * mat['G']) - 1
        if abs(mat['E'] / (2 * (1 + nu)) - mat['G']) > 1e-6 * mat['G']: raise NotImplementedError('a plate material whose shear stiffness is its own (timber)')
        # OpenSees can make a plate bend as a thicker one, but it stiffens the plate in shear by the same factor; this engine leaves the shear as it is
        if pl.get('bendingThickness'): raise NotImplementedError('a cored plate, which bends as a thicker one')
        ops.section('ElasticMembranePlateSection', 5000 + i, mat['E'], nu, pl['thickness'], 0.0)
        ops.element(SHELL, next_el, *[tag[n] for n in pl['nodes']], 5000 + i); next_el += 1
    # OpenSees stops dead, taking this script with it, when every direction of every node is held and there is nothing to solve
    # (nodes made above, where a member is cut at a load, are free: they count)
    if sum(sum(1 for h in held if h) for held, _, _ in fix.values()) == 6 * (next_node - 1): raise NotImplementedError('every node held in every direction: nothing for OpenSees to solve')
    ops.timeSeries('Linear', 1)
    ops.pattern('Plain', 1, 1)
    for node, f in plate_loads(model, case).items():
        ops.load(tag[node], *f, 0.0, 0.0, 0.0)
    for l in case.get('nodeLoads') or []:
        ops.load(tag[l['node']], *(l.get('force') or [0, 0, 0]), *(l.get('moment') or [0, 0, 0]))
    for node, f, mo in at_node:
        ops.load(node, *f, *mo)
    for el, w in uniform:
        ops.eleLoad('-ele', el, '-type', '-beamUniform', w[1], w[2], w[0])
    for node, (held, spring, settle) in fix.items():
        for k in range(6):
            if settle[k]: ops.sp(tag[node], k + 1, settle[k])
    if next_node > 300: ops.system('UmfPack'); ops.numberer('RCM')            # a whole building: a sparse solver
    else: ops.system('FullGeneral'); ops.numberer('Plain')
    ops.constraints('Transformation')
    ops.integrator('LoadControl', 1.0); ops.algorithm('Linear'); ops.analysis('Static')
    if ops.analyze(1) != 0: raise RuntimeError('the analysis did not finish')
    ops.reactions()
    # a whole building has thousands of nodes: every one is solved, and the answers at an even spread of about three hundred are kept
    step = max(1, len(model['nodes']) // 300)
    u = {p['id']: [float(v) for v in ops.nodeDisp(tag[p['id']])] for i, p in enumerate(model['nodes']) if i % step == 0}
    r = {node: [float(v) for v in ops.nodeReaction(tag[node])] for node in fixity(model)}
    return {'u': u, 'reactions': r}


def run(entry):
    cases, left = {}, []
    for c in entry['model']['cases']:
        try:
            cases[c['id']] = run_case(entry, c)
        except NotImplementedError as e:
            left.append(f"{c['id']}: {e}")
    return {'cases': cases, 'left': left} if cases else {'skipped': '; '.join(left)}


if __name__ == '__main__':
    results = {}
    for entry in load_models(sys.argv[1]):
        try:
            results[entry['id']] = run(entry)
        except Exception as e:
            results[entry['id']] = {'skipped': f'{type(e).__name__}: {e}'[:200]}
    ops.wipe()
    write(sys.argv[2], 'OpenSees', ops.version(), 'Members are cut where loads start, stop or sit. Plates are ASDShellQ4, layered ones with a LayeredShell section. Left out: loads that vary along a member, loads on truss bars, springs, releases other than hinges, cored plates, plates of one material whose shear stiffness does not follow from E and Poisson\'s ratio.', results)
