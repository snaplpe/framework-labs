"""python3 build.py [names ...]   makes the raw files of these models (all of them without names)"""
import glob, importlib, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import kit
for f in sorted(glob.glob(os.path.dirname(os.path.abspath(__file__)) + '/m_*.py')): importlib.import_module(os.path.basename(f)[:-3])
want = sys.argv[1:] or list(kit.REG)
for n in want:
    t = time.time(); a = kit.make(n, 1); b = kit.make(n, 0); print(f'{n:16s} {a[1]:7d} triangles / {b[1]:6d} light   {len(a[2])} finishes   {" x ".join(f"{x:.3f}" for x in a[3])} m   {time.time() - t:.1f} s', flush=True)
