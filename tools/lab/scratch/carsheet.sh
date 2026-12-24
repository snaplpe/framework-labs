#!/bin/bash
# carsheet.sh script name view,view,view,view : renders and tiles
cd /home/claude/framework-labs/tools/lab/kit && python3 $1 $2 $3 2>&1 | grep -v "^Fra\|Saved\|Time:\|^$\|WARN\|overflow\|for c in range" | tail -${4:-14}
python3 - $3 <<'PY'
import cv2, sys, numpy as np
v = sys.argv[1].split(','); a = [cv2.imread(f'/home/claude/shots/cars/{x}.jpg') for x in v]; c = 1 if len(a) == 1 else 2; 
while len(a) % c: a.append(np.zeros_like(a[0]))
cv2.imwrite('/home/claude/shots/cars/sheet.jpg', np.vstack([np.hstack(a[i:i + c]) for i in range(0, len(a), c)]), [cv2.IMWRITE_JPEG_QUALITY, 90])
PY
