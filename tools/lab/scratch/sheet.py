import cv2, sys, numpy as np
o=sys.argv[1]; c=int(sys.argv[2]); a=[cv2.imread(f'/home/claude/shots/{n}.jpg') for n in sys.argv[3:]]; w=1920//c; h=w*9//16
a=[cv2.resize(x,(w,h),interpolation=cv2.INTER_AREA) for x in a]
while len(a)%c: a.append(np.zeros_like(a[0]))
cv2.imwrite(f'/home/claude/shots/{o}.jpg',np.vstack([np.hstack(a[i:i+c]) for i in range(0,len(a),c)]),[1,90])
