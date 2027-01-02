#!/bin/sh
# Why this engine's plate and OpenSees's ASDShellQ4 differ on plates that are not parallelograms: the experiment that showed it.
# Not a test: run by hand.   sh tools/analysis/crosscheck/experiments/odd_shapes.sh     (needs python3 with openseespy and numpy)
#
# It makes a scratch copy of src/analysis/plate.ts with three switches, works out the 24 x 24 stiffness of one odd-shaped and
# one trapezium-shaped plate, and sets it beside OpenSees's for the same plate, part by part. See ../README.md for what it showed.
set -e
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../../../.." && pwd); tmp=$(mktemp -d)
python3 "$here/make_scratch_plate.py" "$root/src/analysis" "$tmp/plate_scratch.ts"
sed "s#PLATE#$tmp/plate_scratch.ts#; s#OUT#$tmp/engine.json#" "$here/odd_shapes_engine.template" > "$tmp/engine.ts"
for switches in "" "SHEAR_AT_CENTRE=1" "SHEAR_AT_CENTRE=1 NO_EXTRA_SHAPES=1" "SHEAR_AT_CENTRE=1 NO_EXTRA_SHAPES=1 STALE_MIDDLE=1"; do
  echo "--- this engine: ${switches:-as it is}"
  env $switches node "$tmp/engine.ts" 2>/dev/null
  python3 "$here/odd_shapes_opensees.py" "$tmp/engine.json" 2>&1 | grep -v "ASDShellQ4 - Dev\|Terminating"
done
rm -rf "$tmp"
