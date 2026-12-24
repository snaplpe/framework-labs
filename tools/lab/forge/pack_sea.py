"""Turn what sea makes into the two pictures the water is drawn with.  python3 pack_sea.py RAW DEST"""
import sys, numpy as np
from PIL import Image
R, D = sys.argv[1], sys.argv[2]
def rd(n):
    b = open(f'{R}/{n}.raw', 'rb').read(); w, h, c = np.frombuffer(b[:12], np.int32); return np.frombuffer(b[12:], np.float32).reshape(h, w, c)
u8 = lambda a: (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)
z = rd('ripples')[..., 0]; z = (z - z.mean()) / z.std(); N = z.shape[0]; gx = (np.roll(z, -1, 1) - np.roll(z, 1, 1)) * N / 2; gy = (np.roll(z, -1, 0) - np.roll(z, 1, 0)) * N / 2
k = 1 / (np.sqrt((gx ** 2 + gy ** 2).mean()) * 2.2); n = np.dstack([-gx * k, -gy * k, np.ones_like(z)]); n /= np.linalg.norm(n, axis=2, keepdims=True); f = rd('seafoam')
Image.fromarray(u8(np.dstack([n[..., 0] * .5 + .5, n[..., 1] * .5 + .5, f[..., 0]]))[::-1]).save(D + '/water_skin.webp', quality=90, method=6)       # red, green: which way the ripples lean; blue: where foam shows first
Image.fromarray(u8(rd('splash')[..., 0])[::-1]).convert('L').save(D + '/splash.webp', quality=85, method=6)
