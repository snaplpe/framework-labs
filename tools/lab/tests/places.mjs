// The heights of a place, for tests without a page: landOf('canyon') gives (x, z) => m, as src/components/lab/places/kit/land.ts reads them
import { readFileSync } from 'node:fs'; import { gunzipSync } from 'node:zlib'; import { fileURLToPath } from 'node:url';
const P = fileURLToPath(new URL('../../../public/places/', import.meta.url));
function heights(file, i) { const b = gunzipSync(readFileSync(file)), n = i.n, N = n * n, o = new Float32Array(N), k = (i.hi - i.lo) / 65535; let first = 0; for (let y = 0, q = 0; y < n; y++) { let v = 0; for (let x = 0; x < n; x++, q++) { const d = b[q] | (b[q + N] << 8); if (x === 0) { first = (first + d) & 0xffff; v = first; } else v = (v + d) & 0xffff; o[q] = i.lo + v * k; } } return o; }
export function landOf(id) {
  const info = JSON.parse(readFileSync(`${P}${id}/place.json`, 'utf8')), h0 = heights(`${P}${id}/near.bin.gz`, info.near), h1 = heights(`${P}${id}/mid.bin.gz`, info.mid);
  const at = (h, i, x, z) => { const u = Math.max(0, Math.min(i.n - 1.001, (x / i.size + 0.5) * i.n - 0.5)), v = Math.max(0, Math.min(i.n - 1.001, (z / i.size + 0.5) * i.n - 0.5)), a = Math.floor(u), b = Math.floor(v), f = u - a, g = v - b, q = b * i.n + a; return (h[q] * (1 - f) + h[q + 1] * f) * (1 - g) + (h[q + i.n] * (1 - f) + h[q + i.n + 1] * f) * g; };
  return (x, z) => { const e = Math.max(Math.abs(x), Math.abs(z)) / info.near.size * 2, t = Math.max(0, Math.min(1, (e - 0.90) / 0.08)), k = 1 - t * t * (3 - 2 * t); return k >= 1 ? at(h0, info.near, x, z) : k <= 0 ? at(h1, info.mid, x, z) : at(h1, info.mid, x, z) * (1 - k) + at(h0, info.near, x, z) * k; };
}
