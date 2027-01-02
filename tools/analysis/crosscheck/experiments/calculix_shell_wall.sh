#!/bin/sh
# Why CalculiX's shells are not used as a referee for whole buildings: the experiment that showed it.
# Not a test: run by hand.   sh tools/analysis/crosscheck/experiments/calculix_shell_wall.sh     (needs ccx and python3)
#
# A wall panel held along its foot has textbook answers: 1.06717 mm at its top under a sideways pull of its own weight
# (qL^4/8D + qL^2/2S) and 0.001207 mm of shortening under its own weight (rho g L^2/2E). This engine gives both at every mesh
# size. CalculiX's eight-node shell, blown up into a solid, is 30%, 15% and 7% over on the first and 15%, 7% and 4% over on the
# second as its mesh is halved and halved again: an error that goes with the size of its elements. See ../README.md.
set -e
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../../../.." && pwd); tmp=$(mktemp -d)
sed "s#ROOT#$root#g; s#OUT#$tmp#g" "$here/calculix_shell_wall.template" > "$tmp/wall.ts"
node "$tmp/wall.ts" 2>/dev/null
(cd "$here/.." && python3 run_calculix.py "$tmp/wall.json" "$tmp/calculix.json" > /dev/null && rm -rf __pycache__)
python3 - "$tmp" <<'PY'
import json, sys
tmp = sys.argv[1]; mine = json.load(open(tmp + '/engine.json')); ccx = json.load(open(tmp + '/calculix.json'))['models']
q, E, t, L = 470 * 9.81 * 0.14, 11e9, 0.14, 2.4
print('closed form: sideways %.5f mm, own weight %.6f mm' % ((q * L ** 4 / (8 * E * t ** 3 / 12) + q * L ** 2 / (2 * 5 / 6 * E / 2 * t)) * 1e3, 470 * 9.81 * L ** 2 / (2 * E) * 1e3))
size = lambda u: sum(v * v for v in u[:3]) ** 0.5
for mid in ccx:
    for cid in ('sideways', 'weight'):
        m = mine[mid][cid]; top = max(m, key=lambda n: size(m[n])); c = ccx[mid]['cases'][cid]['u'][top]
        print('%-13s %-8s this engine %.6f mm, CalculiX %.6f mm (%+.2f%%)' % (mid, cid, size(m[top]) * 1e3, size(c) * 1e3, (size(c) / size(m[top]) - 1) * 100))
PY
rm -rf "$tmp"
