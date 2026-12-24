#!/bin/bash
# mix.sh "name view scale" ... : one picture of each, tiled
cd /home/claude/framework-labs/tools/lab/kit; n=0; L=""
for a in "$@"; do set -- $a; python3 /tmp/car.py $1 $2 $3 2>&1 | grep -i "error\|Trace\|line \|no " | head -5; cp /home/claude/shots/cars/$2.jpg /home/claude/shots/cars/mix$n.jpg; L="$L mix$n"; n=$((n+1)); done
python3 - $L <<'PY'
import cv2, sys, numpy as np
a = [cv2.imread(f'/home/claude/shots/cars/{x}.jpg') for x in sys.argv[1:]]; c = 1 if len(a) == 1 else 2
while len(a) % c: a.append(np.zeros_like(a[0]))
cv2.imwrite('/home/claude/shots/cars/sheet.jpg', np.vstack([np.hstack(a[i:i + c]) for i in range(0, len(a), c)]), [cv2.IMWRITE_JPEG_QUALITY, 90])
PY
