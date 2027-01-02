"""The same plates in OpenSees (ASDShellQ4, as it comes and with -noeas), set beside the engine's, part by part. Run by odd_shapes.sh."""
import json, sys, numpy as np
import openseespy.opensees as ops
mine = json.load(open(sys.argv[1]))
def K_ops(at, t, extra=()):
    ops.wipe(); ops.model('basic', '-ndm', 3, '-ndf', 6)
    for i, p in enumerate(at): ops.node(i + 1, *p)
    ops.section('ElasticMembranePlateSection', 1, 200e9, 0.3, t, 0.0)
    ops.element('ASDShellQ4', 1, 1, 2, 3, 4, 1, *extra)
    ops.system('FullGeneral'); ops.numberer('Plain'); ops.constraints('Plain'); ops.algorithm('Linear'); ops.integrator('GimmeMCK', 0.0, 0.0, 1.0); ops.analysis('Transient'); ops.analyze(1, 0.0)
    return np.array(ops.printA('-ret')).reshape(24, 24)
bend = [6 * n + d for n in range(4) for d in (2, 3, 4)]; memb = [6 * n + d for n in range(4) for d in (0, 1)]
split = lambda K1, K2, t: ((K2 - 2 * K1) / (6 * t ** 3), (K1 - t ** 3 * (K2 - 2 * K1) / (6 * t ** 3)) / t)
for name, m in mine.items():
    a1, a2 = (np.array(m[k]).reshape(24, 24)[np.ix_(bend, bend)] for k in ('K1', 'K2'))
    for label, extra in (('as it comes', ()), ('with -noeas', ('-noeas',))):
        B1, B2 = K_ops(m['at'], 0.05, extra), K_ops(m['at'], 0.1, extra)
        b1, b2 = B1[np.ix_(bend, bend)], B2[np.ix_(bend, bend)]
        (Am, Sm), (Ao, So) = split(a1, a2, 0.05), split(b1, b2, 0.05)
        mm = np.array(m['K1']).reshape(24, 24)[np.ix_(memb, memb)]; mo = B1[np.ix_(memb, memb)]; whole = np.abs(np.array(m['K1']).reshape(24, 24) - B1).max() / np.abs(B1).max()
        print('%-5s OpenSees %-12s: bending part differs by %.1e, shear part by %.1e, in-plane by %.1e, the whole matrix by %.1e' % (name, label, np.abs(Am - Ao).max() / np.abs(Ao).max(), np.abs(Sm - So).max() / np.abs(So).max(), np.abs(mm - mo).max() / np.abs(mo).max(), whole))
