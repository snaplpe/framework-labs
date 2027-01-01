"""Shared by the scripts that run this project's models in other solvers, to compare answers.

Each script reads the JSON written by export.mjs and writes, for every model and load case it can represent,
the movement of every node and the reaction at every support, in this project's axes and units (CONVENTIONS.md).
Nothing of those solvers' code is used here beyond calling them.
"""
import json, math, sys

DOFS = ['ux', 'uy', 'uz', 'rx', 'ry', 'rz']


def load_models(path):
    with open(path) as f:
        return json.load(f)


def fixity(model):
    """node id -> six booleans (held), six spring stiffnesses, six settlements."""
    out = {}
    for s in model['supports']:
        held, spring, settle = out.setdefault(s['node'], ([False] * 6, [0.0] * 6, [0.0] * 6))
        fix = s.get('fix') or []
        fix = DOFS if fix == 'fixed' else DOFS[:3] if fix == 'pinned' else fix
        for d in fix:
            held[DOFS.index(d)] = True
        for d, k in (s.get('spring') or {}).items():
            spring[DOFS.index(d)] += k
        for d, v in (s.get('settle') or {}).items():
            settle[DOFS.index(d)] = v
    return out


def to_local(axes, v):
    return [sum(axes[a][k] * v[k] for k in range(3)) for a in ('x', 'y', 'z')]


def member_loads(model, case):
    """member id -> list of loads in the member's local axes: ('point', a, f, m) or ('line', a, b, w1, w2). Self-weight is included as a line load."""
    by = {m['id']: m for m in model['members']}
    out = {m['id']: [] for m in model['members']}
    loc = lambda m, v, axes: list(v) if axes == 'local' else to_local(m['axes'], v)
    for l in case.get('pointLoads') or []:
        m = by[l['member']]
        out[m['id']].append(('point', l['a'], loc(m, l.get('force') or [0, 0, 0], l.get('axes')), loc(m, l.get('moment') or [0, 0, 0], l.get('axes'))))
    for l in case.get('lineLoads') or []:
        m = by[l['member']]
        a, b = l.get('a') or 0.0, l.get('b') if l.get('b') is not None else m['axes']['L']
        out[m['id']].append(('line', a, b, loc(m, l['w1'], l.get('axes')), loc(m, l.get('w2') or l['w1'], l.get('axes'))))
    return out


def self_weight(m, gravity):
    """The member's own weight per metre, in its local axes (or None)."""
    rho = m['material'].get('density')
    if not gravity or rho is None:
        return None
    w = to_local(m['axes'], [rho * m['section']['A'] * g for g in gravity])
    return w if any(w) else None


def uses(model):
    """Which features a model needs, so a script can say what it leaves out."""
    f = set()
    for m in model['members']:
        if m.get('kind') == 'truss': f.add('truss')
        if m.get('release') and (m['release'].get('from') or m['release'].get('to')): f.add('release')
        if m['section'].get('Asy') or m['section'].get('Asz'): f.add('shear')
        if m.get('roll'): f.add('roll')
        if m.get('offset') and (m['offset'].get('from') or m['offset'].get('to')): f.add('arm')
    for s in model['supports']:
        if s.get('spring'): f.add('spring')
        if s.get('settle'): f.add('settle')
    for c in model['cases']:
        if c.get('gravity'): f.add('gravity')
        for l in c.get('pointLoads') or []:
            f.add('point')
            if l.get('moment') and any(l['moment']): f.add('point-moment')
        for l in c.get('lineLoads') or []:
            full = not (l.get('a') or 0) and l.get('b') is None
            f.add('line' if full and (l.get('w2') is None or l['w2'] == l['w1']) else 'line-varying' if full else 'line-partial')
    return f


def write(path, tool, version, notes, models):
    with open(path, 'w') as f:
        json.dump({'tool': tool, 'version': version, 'notes': notes, 'models': models}, f, separators=(',', ':'))
    done = sum(1 for m in models.values() if 'cases' in m)
    print(f'{tool} {version}: {done} models run, {len(models) - done} left out -> {path}')
