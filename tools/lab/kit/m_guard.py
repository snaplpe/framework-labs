"""What is put in the way of trouble: crash bollards."""
import math
import numpy as np
import lib as L
from lib import *
from parts import *
from kit import kit

@kit('bollard', (0.50, 1.06, 0.50), carry=60000, label='Crash bollard', made='Steel tube filled with concrete, in a deep footing')
def bollard(K):
    # the head of the footing: a square of concrete, its edges struck off, a joint of black mastic round the tube
    f = K.p('footing', 'concrete', 62); n = 4 if L.Q else 1; f.add(box((0.50, 0.05, 0.50), 0.012, n).move(0, 0.025, 0), 'concrete')
    # the tube, in a brushed sleeve: 219 mm across, a shadow gap over the ground, a low dome on top
    r = 0.1095; dome = [(r - 0.010 + 0.010 * math.sin(a), 1.028 + 0.010 * (math.cos(a) - 1) - 0.004) for a in np.linspace(0, math.pi / 2, 7 if L.Q else 3)]
    cap = [(q, 1.024 + 0.036 * (1 - (q / (r - 0.010)) ** 2)) for q in np.linspace(r - 0.012, 0, 12 if L.Q else 4)]
    p = K.p('tube', 'steel', 138); seg_ = 72 if L.Q else 20
    p.add(lathe([(r, 0.062), (r, 0.400)], seg_, 60), 'brushed', cyl(r, 1.01, n=16, bevel=0).move(0, 0.05 + 0.505, 0)); p.add(lathe([(r, 0.400), (r, 0.792)], seg_, 60), 'brushed', False); p.add(lathe([(r - 0.006, 0.048), (r - 0.006, 0.064), (r, 0.062)][:2], seg_, 60), 'rubber', False); p.add(lathe([(r - 0.007, 0.0625), (r, 0.0625)], seg_, 60), 'brushed', False)
    # the band that lights up in headlamps: a groove, black tape with a white one in it, a groove
    for a, b, q, fin in ((0.792, 0.797, r - 0.003, 'steel_dark'), (0.797, 0.829, r - 0.0004, 'rubber'), (0.829, 0.885, r - 0.0002, 'plastic_white'), (0.885, 0.917, r - 0.0004, 'rubber'), (0.917, 0.922, r - 0.003, 'steel_dark')): p.add(lathe([(q, a), (q, b)], seg_, 60), fin, False)
    p.add(lathe([(r, 0.922), (r, 1.016)] + dome[::-1][:0], seg_, 60), 'brushed', False); p.add(lathe([(r, 1.016), (r - 0.0015, 1.0215), (r - 0.006, 1.026), (r - 0.012, 1.0285)] + [(q, y + 0.0045) for q, y in cap[1:]], seg_, 30), 'brushed', False)
    if L.Q: p.add(merge(*[cyl(0.0042, 0.003, n=14, bevel=0.0006).move((r - 0.030) * math.cos(a), 1.0420, (r - 0.030) * math.sin(a)) for a in (0.6, 0.6 + math.tau / 3, 0.6 + 2 * math.tau / 3)]), 'steel_dark', False)
    K.join(f, p, 5000000, 5000000, at=(0, 0.05, 0), n=(0, 1, 0), size=(0.219, 0.219))
