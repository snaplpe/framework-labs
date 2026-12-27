// The smaller and smaller copies of a picture that a graphics card reads from when it is seen from far off, each half the size of the last: every point the mean of four.

/** How large each of them is, from the picture itself down to a single point. */
export function sizes(w: number, h: number): { width: number; height: number }[] { const out = [{ width: w, height: h }]; while (w > 1 || h > 1) { w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); out.push({ width: w, height: h }); } return out; }

const MORE = 4095; let into: Float32Array | null = null, back: Uint8Array | null = null;
function tables() {      // colours are kept as the eye counts them, and mixed as light adds up
  into = new Float32Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; into[i] = (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)) * MORE; }
  back = new Uint8Array(MORE * 4 + 2); for (let i = 0; i < back.length; i++) { const c = i / (MORE * 4); back[i] = Math.min(255, Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055) * 255)); }
}
/** The picture (four bytes a point) and all its smaller copies, one behind the other. light: it holds colours. */
export function shrink(from: Uint8ClampedArray, w: number, h: number, light: boolean): Uint8Array {
  const all = sizes(w, h); let n = 0; for (const s of all) n += 4 * s.width * s.height; const out = new Uint8Array(n); out.set(from); if (light && !into) tables(); const L = into!, B = back!;
  let a = 0, at = 4 * w * h; for (let k = 1; k < all.length; k++) {
    const W = all[k - 1].width, H = all[k - 1].height, x1 = all[k].width, y1 = all[k].height, right = W > 1 ? 4 : 0, down = H > 1 ? 4 * W : 0; let o = at;
    for (let y = 0; y < y1; y++) { let i = a + 2 * y * 4 * W; if (H === 1) i = a; for (let x = 0; x < x1; x++, i += 8, o += 4) {
      const j = i + right, p = i + down, q = p + right; if (light) { out[o] = B[(L[out[i]] + L[out[j]] + L[out[p]] + L[out[q]] + 0.5) | 0]; out[o + 1] = B[(L[out[i + 1]] + L[out[j + 1]] + L[out[p + 1]] + L[out[q + 1]] + 0.5) | 0]; out[o + 2] = B[(L[out[i + 2]] + L[out[j + 2]] + L[out[p + 2]] + L[out[q + 2]] + 0.5) | 0]; }
      else { out[o] = (out[i] + out[j] + out[p] + out[q] + 2) >> 2; out[o + 1] = (out[i + 1] + out[j + 1] + out[p + 1] + out[q + 1] + 2) >> 2; out[o + 2] = (out[i + 2] + out[j + 2] + out[p + 2] + out[q + 2] + 2) >> 2; } out[o + 3] = 255;
    } } a = at; at = o;
  } return out;
}
