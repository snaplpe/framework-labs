"""Bricks for the model maker. Each is a block whose sides are faces off the brick map (tools/lab/brickworks.py: every one different) and whose surface follows them:
rubbed arrises, lost corners, hollows. The fine grit is left to the maps, so the points carry the plain direction of the side they are on."""
import os
import numpy as np, cv2
import lib as L
from lib import Mesh, merge, V
_z = None
def relief(x, y):
    """The height of the brick map at a place on it, m."""
    global _z
    if _z is None: _z = cv2.GaussianBlur(np.load(os.path.dirname(os.path.abspath(__file__)) + '/bricks.npz')['z'].astype(np.float32), (0, 0), 1.3)
    n = _z.shape[0]; return cv2.remap(_z, (np.asarray(x, np.float32).reshape(1, -1) / 0.9 * n - .5), (np.asarray(y, np.float32).reshape(1, -1) / 0.9 * n - .5), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).reshape(np.shape(x))
LONG = [(i * 0.225 + 0.005, j * 0.075 + 0.005, 0.215, 0.065) for j in range(7) for i in range(4)]; END = [(i * 0.1125 + 0.005, 0.525 + j * 0.075 + 0.005, 0.1025, 0.065) for j in range(2) for i in range(8)]; BED = [(i * 0.225 + 0.005, 0.675 + j * 0.1125 + 0.005, 0.215, 0.1025) for j in range(2) for i in range(4)]
SIDES = [((0, 0, 1), (1, 0, 0), (0, 1, 0)), ((0, 0, -1), (-1, 0, 0), (0, 1, 0)), ((1, 0, 0), (0, 0, -1), (0, 1, 0)), ((-1, 0, 0), (0, 0, 1), (0, 1, 0)), ((0, 1, 0), (1, 0, 0), (0, 0, -1)), ((0, -1, 0), (1, 0, 0), (0, 0, 1))]          # the way each side looks, along it, up it
NEAR = {0: [0], 1: [0, .005], 2: [0, .0022, .0075], 3: [0, .0012, .0030, .0065, .012]}
def stops(l, fine, gap):
    a = [x for x in NEAR[fine] if x < l * 0.45]; m = l - 2 * a[-1]; n = max(1, int(round(m / gap))) if fine else 1; return np.array(a + [a[-1] + m * i / n for i in range(1, n)] + [l - x for x in a[::-1]]) - l / 2
def brick(size, seed, fine=2, skip=(), frog=None, gap=0.05):
    """size: length, height, depth. fine: how closely the surface follows its picture (one number, or one for each side: front, back, right, left, top, bottom). frog(x, z): the hollow in its bed."""
    s = V(*size); r = np.random.default_rng(seed); fine = [fine] * 6 if np.isscalar(fine) else list(fine); fine = fine if L.Q else [0] * 6; cells = []; out = []
    for k, (n, a, b) in enumerate(SIDES):
        la, lb = abs(np.dot(s, a)), abs(np.dot(s, b)); pool = BED if k > 3 else LONG if la > 0.15 else END; cells.append((pool[r.integers(len(pool))], r.random() < 0.5, r.random() < 0.5, la, lb))
    def place(k, p):                                                             # where a point on side k is on the map
        c, fu, fv, la, lb = cells[k]; n, a, b = SIDES[k]; u, v = p @ V(*a) / la + .5, p @ V(*b) / lb + .5; u, v = (1 - u if fu else u), (1 - v if fv else v); w = min(1.0, la / c[2]) if la < c[2] * 0.8 else 1.0; return c[0] + u * c[2] * w, c[1] + v * c[3]
    for k, (n, a, b) in enumerate(SIDES):
        if k in skip: continue
        _, _, _, la, lb = cells[k]; A, B = np.meshgrid(stops(la, fine[k], gap), stops(lb, fine[k], gap)); p0 = A[..., None] * V(*a) + B[..., None] * V(*b) + V(*n) * abs(np.dot(s, n)) / 2; d = np.zeros_like(p0)
        if L.Q and fine[k]:
            for q, (m, _, _) in enumerate(SIDES):
                far = abs(np.dot(s, m)) / 2 - p0 @ V(*m); w = np.clip(1 - far / 0.007, 0, 1); w = w * w * (3 - 2 * w)
                if w.max() > 0: d += (w * np.minimum(relief(*place(q, p0)), 0.0012))[..., None] * V(*m)
        nn = np.broadcast_to(V(*n), p0.shape).copy()
        if frog and k == 4:
            e = 5e-4; f = frog(p0[..., 0], p0[..., 2]); gx = (frog(p0[..., 0] + e, p0[..., 2]) - frog(p0[..., 0] - e, p0[..., 2])) / (2 * e); gz = (frog(p0[..., 0], p0[..., 2] + e) - frog(p0[..., 0], p0[..., 2] - e)) / (2 * e); d[..., 1] += f; nn = np.stack([-gx, np.ones_like(gx), -gz], -1); nn /= np.linalg.norm(nn, axis=2, keepdims=True)
        u, v = place(k, p0); R, C = A.shape; i = np.arange((R - 1) * C).reshape(R - 1, C)[:, :-1].ravel(); t = np.concatenate([np.stack([i, i + 1, i + C + 1], 1), np.stack([i, i + C + 1, i + C], 1)]); out.append(Mesh((p0 + d).reshape(-1, 3), nn.reshape(-1, 3), np.stack([u, v], -1).reshape(-1, 2), t))
    return merge(*out)
def stamped(text, wide=0.142, deep=0.0125):
    """A frog with the maker's name standing in it."""
    im = np.zeros((220, 1420), np.uint8); (w, h), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_DUPLEX, 5.6, 24); cv2.putText(im, text, ((1420 - w) // 2, (220 + h) // 2), cv2.FONT_HERSHEY_DUPLEX, 5.6, 255, 24, cv2.LINE_AA); im = cv2.GaussianBlur(im.astype(np.float32) / 255, (0, 0), 2.2)
    def f(x, z):
        q = np.maximum(np.abs(x) / 0.080, np.abs(z) / 0.033); e = np.minimum(0.080 - np.abs(x), 0.033 - np.abs(z)); t = np.clip(e / 0.014, 0, 1); d = -deep * t * t * (3 - 2 * t); u, v = x / wide + .5, z / 0.022 + .5
        return d + np.where(q < 1, 0.0026 * cv2.remap(im, (u * 1420).astype(np.float32), (v * 220).astype(np.float32), cv2.INTER_LINEAR, borderValue=0), 0)
    return f
