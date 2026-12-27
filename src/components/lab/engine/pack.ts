// Pictures packed small on the graphics card. A picture there normally takes four bytes a pixel, and everything in Max together comes to more than many cards hold. Every card made for a
// computer since 2010 can also read pictures packed into one byte a pixel (BC7). The files are not in that form, so the card does the packing itself, as each picture comes in: a small
// program looks at every four by four pixels, finds the line through colour space they lie along, and writes down its two ends and how far along it each pixel sits. What comes out is
// within a shade or two of the picture (45 to 55 dB for colours), a quarter of the size, and quicker to read.
//
// Nothing else has to know. The packer stands between the renderer and the card: when room is asked for for a big picture with all its smaller versions, the picture goes to a
// table at the side instead, and once its smaller versions are made all of them are packed into the room that was asked for.
import type * as THREE_NS from 'three';

const VS = `#version 300 es
void main() { vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0; gl_Position = vec4(p, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; uniform sampler2D t; uniform int level; uniform bool srgb; out uvec4 o;
const float W[16] = float[16](0., 4., 9., 13., 17., 21., 26., 30., 34., 38., 43., 47., 51., 55., 60., 64.); vec4 x[16]; int idx[16], had[16];
vec4 px(ivec2 p, ivec2 most) { vec4 c = texelFetch(t, min(p, most), level); if (srgb) c.rgb = mix(c.rgb * 12.92, 1.055 * pow(max(c.rgb, vec3(1e-6)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c.rgb)); return floor(c * 255.0 + 0.5); }
// an end of the line: seven bits a channel and one that they share
ivec4 ends(vec4 v, out int p) { vec4 a = clamp(floor(v * 0.5 + 0.5), 0.0, 127.0), b = clamp(floor((v - 1.0) * 0.5 + 0.5), 0.0, 127.0), da = a * 2.0 - v, db = b * 2.0 + 1.0 - v; bool one = dot(db, db) < dot(da, da); p = one ? 1 : 0; return ivec4(one ? b : a); }
float fit(ivec4 q0, int p0, ivec4 q1, int p1) {
  vec4 a = vec4(q0 * 2 + p0), b = vec4(q1 * 2 + p1), d = b - a; float l = dot(d, d), k = l > 0.0 ? 15.0 / l : 0.0, e = 0.0;
  for (int i = 0; i < 16; i++) { int j = int(clamp(floor(dot(x[i] - a, d) * k + 0.5), 0.0, 15.0)); idx[i] = j; vec4 r = floor(((64.0 - W[j]) * a + W[j] * b + 32.0) / 64.0) - x[i]; e += dot(r, r); } return e;
}
// The other way of writing a block down: one channel by itself (how see-through it is, or red, which in relief maps goes its own way) and a line through the other three, four steps on each.
const float V[4] = float[4](0., 21., 43., 64.); int ic[16], ia[16]; float ch(int i, int r) { return r == 0 ? x[i].a : x[i].r; } vec3 three(int i, int r) { return r == 0 ? x[i].rgb : x[i].agb; }
float line5(int r, inout vec3 a, inout vec3 b, inout float c, inout float d, out ivec3 A, out ivec3 B, out int Cc, out int Dd, out int jc[16], out int ja[16]) {
  A = ivec3(clamp(floor(a * (127.0 / 255.0) + 0.5), 0.0, 127.0)); B = ivec3(clamp(floor(b * (127.0 / 255.0) + 0.5), 0.0, 127.0)); Cc = int(clamp(floor(c + 0.5), 0.0, 255.0)); Dd = int(clamp(floor(d + 0.5), 0.0, 255.0));
  vec3 p = vec3((A << 1) | (A >> 6)), q = vec3((B << 1) | (B >> 6)), at0 = vec3(0.0), bt = vec3(0.0); float e = 0.0, s0 = 0.0, s1 = 0.0, s2 = 0.0, t0 = 0.0, t1 = 0.0, t2 = 0.0, u0 = 0.0, u1 = 0.0;
  for (int i = 0; i < 16; i++) {
    vec3 y = three(i, r); float z = ch(i, r), n1 = 1e18, n2 = 1e18; int j1 = 0, j2 = 0; for (int k = 0; k < 4; k++) { vec3 f = floor(((64.0 - V[k]) * p + V[k] * q + 32.0) / 64.0) - y; float g = dot(f, f); if (g < n1) { n1 = g; j1 = k; } float h = floor(((64.0 - V[k]) * float(Cc) + V[k] * float(Dd) + 32.0) / 64.0) - z; if (h * h < n2) { n2 = h * h; j2 = k; } }
    jc[i] = j1; ja[i] = j2; e += n1 + n2; float w1 = V[j1] / 64.0, w0 = 1.0 - w1; s0 += w0 * w0; s1 += w0 * w1; s2 += w1 * w1; at0 += w0 * y; bt += w1 * y; w1 = V[j2] / 64.0; w0 = 1.0 - w1; t0 += w0 * w0; t1 += w0 * w1; t2 += w1 * w1; u0 += w0 * z; u1 += w1 * z;
  }
  float D = s0 * s2 - s1 * s1; if (abs(D) > 1e-4) { a = clamp((at0 * s2 - bt * s1) / D, 0.0, 255.0); b = clamp((bt * s0 - at0 * s1) / D, 0.0, 255.0); } D = t0 * t2 - t1 * t1; if (abs(D) > 1e-4) { c = clamp((u0 * t2 - u1 * t1) / D, 0.0, 255.0); d = clamp((u1 * t0 - u0 * t1) / D, 0.0, 255.0); } return e;
}
bool apart(int r, vec4 mean, float than) {
  vec3 m = r == 0 ? mean.rgb : mean.agb, v = vec3(0.0); mat3 C = mat3(0.0); float c = 1e9, d = -1e9; for (int i = 0; i < 16; i++) { vec3 y = three(i, r) - m; C += outerProduct(y, y); c = min(c, ch(i, r)); d = max(d, ch(i, r)); }
  v = C[0][0] > C[1][1] ? C[0] : C[1]; if (C[2][2] > max(C[0][0], C[1][1])) v = C[2]; for (int i = 0; i < 4; i++) { vec3 n = C * v; v = n / max(1e-9, max(abs(n.x), max(abs(n.y), abs(n.z)))); } v /= max(1e-9, length(v)); float lo = 1e9, hi = -1e9; for (int i = 0; i < 16; i++) { float s = dot(three(i, r) - m, v); lo = min(lo, s); hi = max(hi, s); }
  float in1 = (hi - lo) * 0.1, in2 = (d - c) * 0.1; vec3 a = m + v * (lo + in1), b = m + v * (hi - in1); c += in2; d -= in2; ivec3 A, B, A1, B1; int Cc, Dd, C1, D1, jc[16], ja[16]; float best = 1e18; for (int k = 0; k < 3; k++) { float e = line5(r, a, b, c, d, A, B, Cc, Dd, jc, ja); if (e < best) { best = e; A1 = A; B1 = B; C1 = Cc; D1 = Dd; ic = jc; ia = ja; } else break; }
  if (best >= than) return false; if (ic[0] > 1) { ivec3 t3 = A1; A1 = B1; B1 = t3; for (int i = 0; i < 16; i++) ic[i] = 3 - ic[i]; } if (ia[0] > 1) { int t4 = C1; C1 = D1; D1 = t4; for (int i = 0; i < 16; i++) ia[i] = 3 - ia[i]; }
  uvec3 p = uvec3(A1), q = uvec3(B1); uint u = uint(C1), w = uint(D1), w2 = w >> 6 | uint(ic[0]) << 2, w3 = uint(ic[15]) >> 1 | uint(ia[0]) << 1; for (int i = 1; i < 16; i++) { w2 |= uint(ic[i]) << (1 + 2 * i); w3 |= uint(ia[i]) << (2 * i); }
  o = uvec4(32u | uint(r) << 6 | p.r << 8 | q.r << 15 | p.g << 22 | q.g << 29, q.g >> 3 | p.b << 4 | q.b << 11 | u << 18 | w << 26, w2, w3); return true;
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy) * 4, most = textureSize(t, level) - 1; vec4 m = vec4(0.0); for (int i = 0; i < 16; i++) { x[i] = px(at + ivec2(i & 3, i >> 2), most); m += x[i] / 16.0; }
  // which way the sixteen are spread
  mat4 C = mat4(0.0); for (int i = 0; i < 16; i++) { vec4 d = x[i] - m; C += outerProduct(d, d); }
  vec4 v = C[0]; float g = C[0][0]; if (C[1][1] > g) { v = C[1]; g = C[1][1]; } if (C[2][2] > g) { v = C[2]; g = C[2][2]; } if (C[3][3] > g) { v = C[3]; g = C[3][3]; }
  for (int i = 0; i < 5; i++) { vec4 n = C * v; v = n / max(1e-9, max(max(abs(n.x), abs(n.y)), max(abs(n.z), abs(n.w)))); } v /= max(1e-9, length(v));
  float lo = 1e9, hi = -1e9; for (int i = 0; i < 16; i++) { float s = dot(x[i] - m, v); lo = min(lo, s); hi = max(hi, s); }
  int p0, p1, P0, P1; ivec4 q0 = ends(m + v * lo, p0), q1 = ends(m + v * hi, p1); float E = fit(q0, p0, q1, p1);
  // with every pixel given its place on the line: the line that fits those places best, twice over
  for (int r = 0; r < 2; r++) {
    float aa = 0.0, ab = 0.0, bb = 0.0; vec4 ax = vec4(0.0), bx = vec4(0.0); for (int i = 0; i < 16; i++) { had[i] = idx[i]; float w1 = W[idx[i]] / 64.0, w0 = 1.0 - w1; aa += w0 * w0; ab += w0 * w1; bb += w1 * w1; ax += w0 * x[i]; bx += w1 * x[i]; }
    float D = aa * bb - ab * ab; if (abs(D) < 1e-4) break; ivec4 Q0 = ends(clamp((ax * bb - bx * ab) / D, 0.0, 255.0), P0), Q1 = ends(clamp((bx * aa - ax * ab) / D, 0.0, 255.0), P1); float F2 = fit(Q0, P0, Q1, P1);
    if (F2 < E) { E = F2; q0 = Q0; q1 = Q1; p0 = P0; p1 = P1; } else { for (int i = 0; i < 16; i++) idx[i] = had[i]; break; }
  }
  if (E > 40.0 && apart(C[3][3] > 1.0 ? 0 : 1, m, E)) return;      // (a block that sits on one line as good as exactly is left at that)
  if (idx[0] > 7) { ivec4 q = q0; q0 = q1; q1 = q; int p = p0; p0 = p1; p1 = p; for (int i = 0; i < 16; i++) idx[i] = 15 - idx[i]; }
  uvec4 a = uvec4(q0), b = uvec4(q1); uint w2 = uint(p1) | uint(idx[0]) << 1, w3 = 0u; for (int i = 1; i < 8; i++) w2 |= uint(idx[i]) << (4 * i); for (int i = 0; i < 8; i++) w3 |= uint(idx[i + 8]) << (4 * i);
  o = uvec4(64u | a.r << 7 | b.r << 14 | a.g << 21 | b.g << 28, b.g >> 4 | a.b << 3 | b.b << 10 | a.a << 17 | b.a << 24 | uint(p0) << 31, w2, w3);
}`;

/** A picture on its way: P is the table it is laid out on, T where it goes when it is packed. */
export interface Job { P: WebGLTexture; T: WebGLTexture; w: number; h: number; levels: number; srgb: boolean }
export interface Packer {
  /** Takes the picture that room has just been asked for out of the renderer's hands: whoever does lays it out on its table bit by bit, every size of it, and says when it may be packed. */
  take(): Job | null; finish(j: Job): void; leave(j: Job): void;
  format(srgb: boolean): number; layer(image: TexImageSource, size: number, levels: number, srgb: boolean, into: WebGLTexture, k: number): void }
const packers = new WeakMap<object, Packer>();
export const packerOf = (renderer: THREE_NS.WebGLRenderer): Packer | undefined => packers.get(renderer.getContext());
/** How much the pictures take up as they are, and what they would have taken, bytes. */
export const packed = { is: 0, was: 0, count: 0 };

export function createPacker(renderer: THREE_NS.WebGLRenderer): void {
  const gl = renderer.getContext() as WebGL2RenderingContext; if (typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext) || packers.has(gl)) return; const B = gl.getExtension('EXT_texture_compression_bptc'); if (!B) return;
  const make = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; }, prog = gl.createProgram()!, v = make(gl.VERTEX_SHADER, VS), f = make(gl.FRAGMENT_SHADER, FS); gl.attachShader(prog, v); gl.attachShader(prog, f); gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('3D Lab: pictures stay unpacked:', gl.getShaderInfoLog(f) || gl.getProgramInfoLog(prog)); return; }
  const U = { t: gl.getUniformLocation(prog, 't'), level: gl.getUniformLocation(prog, 'level'), srgb: gl.getUniformLocation(prog, 'srgb') }, vao = gl.createVertexArray(), fbo = gl.createFramebuffer(), SRGB = B.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT, PLAIN = B.COMPRESSED_RGBA_BPTC_UNORM_EXT;
  let page: { tex: WebGLTexture; w: number; h: number } | null = null, pbo: WebGLBuffer | null = null, room = 0, idle = 0;
  const raw = { storage: gl.texStorage2D, sub: gl.texSubImage2D, mips: gl.generateMipmap }, FLAGS = [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST, gl.DITHER, gl.POLYGON_OFFSET_FILL, gl.SAMPLE_ALPHA_TO_COVERAGE, gl.RASTERIZER_DISCARD];
  // (nothing for a while: the workbench is put away)
  const tidy = () => { clearTimeout(idle); idle = window.setTimeout(() => { if (page) gl.deleteTexture(page.tex); if (pbo) gl.deleteBuffer(pbo); page = null; pbo = null; room = 0; }, 8000); };
  // pack every size of the picture on table `P` into `T` (or one layer of it), and leave everything as it was found
  function pack(P: WebGLTexture, T: WebGLTexture, w: number, h: number, levels: number, srgb: boolean, k = -1) {
    const was = { prog: gl.getParameter(gl.CURRENT_PROGRAM), vao: gl.getParameter(gl.VERTEX_ARRAY_BINDING), draw: gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), read: gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), view: gl.getParameter(gl.VIEWPORT) as Int32Array, mask: gl.getParameter(gl.COLOR_WRITEMASK) as boolean[], out: gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING), into: gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING), align: gl.getParameter(gl.PACK_ALIGNMENT), flip: gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL), pre: gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL), flat: gl.getParameter(gl.TEXTURE_BINDING_2D), many: gl.getParameter(gl.TEXTURE_BINDING_2D_ARRAY), on: FLAGS.map((x) => gl.isEnabled(x)) };
    const bw = w >> 2, bh = h >> 2; FLAGS.forEach((x) => gl.disable(x)); gl.colorMask(true, true, true, true); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.PACK_ALIGNMENT, 4);
    if (!page || page.w < bw || page.h < bh) { if (page) gl.deleteTexture(page.tex); const W = Math.max(bw, page?.w ?? 0), H = Math.max(bh, page?.h ?? 0), tex = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, tex); raw.storage.call(gl, gl.TEXTURE_2D, 1, gl.RGBA32UI, W, H); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); page = { tex, w: W, h: H }; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, page.tex, 0); gl.useProgram(prog); gl.bindVertexArray(vao); const unit = gl.getParameter(gl.ACTIVE_TEXTURE) - gl.TEXTURE0; gl.uniform1i(U.t, unit); gl.uniform1i(U.srgb, srgb ? 1 : 0); const fmt = srgb ? SRGB : PLAIN, target = k < 0 ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY; if (k >= 0) gl.bindTexture(target, T);
    // every size is packed and set down in one long row first, and only then taken over: the card is waited for once and not a dozen times
    const rows: [number, number, number, number, number][] = []; let end = 0; for (let l = 0; l < levels; l++) { const lw = Math.max(1, w >> l), lh = Math.max(1, h >> l), a = Math.ceil(lw / 4), b = Math.ceil(lh / 4); rows.push([lw, lh, a, b, end]); end += 16 * a * b; packed.was += 4 * lw * lh; } packed.is += end;
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null); if (!pbo || room < end) { if (pbo) gl.deleteBuffer(pbo); pbo = gl.createBuffer()!; room = end; gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, room, gl.DYNAMIC_COPY); } gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.bindTexture(gl.TEXTURE_2D, P);
    rows.forEach(([, , a, b, at], l) => { gl.uniform1i(U.level, l); gl.viewport(0, 0, a, b); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, a, b, gl.RGBA_INTEGER, gl.UNSIGNED_INT, at); }); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, pbo); if (k < 0) gl.bindTexture(gl.TEXTURE_2D, T);
    rows.forEach(([lw, lh, a, b, at], l) => { if (k < 0) gl.compressedTexSubImage2D(gl.TEXTURE_2D, l, 0, 0, lw, lh, fmt, 16 * a * b, at); else gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, k, lw, lh, 1, fmt, 16 * a * b, at); });
    packed.count++; gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, was.out); gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, was.into); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, was.draw); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, was.read); gl.useProgram(was.prog); gl.bindVertexArray(was.vao); gl.viewport(was.view[0], was.view[1], was.view[2], was.view[3]); gl.colorMask(was.mask[0], was.mask[1], was.mask[2], was.mask[3]);
    gl.pixelStorei(gl.PACK_ALIGNMENT, was.align); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, was.flip); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, was.pre); gl.bindTexture(gl.TEXTURE_2D, gl.isTexture(was.flat) ? was.flat : null); if (k >= 0) gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.isTexture(was.many) ? was.many : null); FLAGS.forEach((x, i) => (was.on[i] ? gl.enable(x) : gl.disable(x))); tidy();
  }
  const table = (w: number, h: number, levels: number, srgb: boolean) => { const P = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, P); raw.storage.call(gl, gl.TEXTURE_2D, levels, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, w, h); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); return P; };
  // Does this card do it right? Sixteen by sixteen pixels go in and are read back before anything is trusted to it.
  function proven(): boolean {
    const n = 16, d = new Uint8Array(4 * n * n); for (let i = 0; i < n * n; i++) { const x = i % n, y = i >> 4; d[4 * i] = 20 + 13 * x; d[4 * i + 1] = 200 - 9 * y; d[4 * i + 2] = 60 + 5 * (x + y); d[4 * i + 3] = 255; } const flat = gl.getParameter(gl.TEXTURE_BINDING_2D), was = gl.getParameter(gl.FRAMEBUFFER_BINDING), pr = gl.getParameter(gl.CURRENT_PROGRAM), vw = gl.getParameter(gl.VIEWPORT) as Int32Array, va = gl.getParameter(gl.VERTEX_ARRAY_BINDING), un = gl.getParameter(gl.ACTIVE_TEXTURE) - gl.TEXTURE0;
    const P = table(n, n, 5, false); (raw.sub as (...x: unknown[]) => void).call(gl, gl.TEXTURE_2D, 0, 0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, d); raw.mips.call(gl, gl.TEXTURE_2D); const T = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, T); raw.storage.call(gl, gl.TEXTURE_2D, 5, PLAIN, n, n); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); pack(P, T, n, n, 5, false);
    const look = gl.createProgram()!, a = make(gl.VERTEX_SHADER, VS), b = make(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float; uniform sampler2D t; out vec4 o; void main() { o = texelFetch(t, ivec2(gl_FragCoord.xy), 0); }'); gl.attachShader(look, a); gl.attachShader(look, b); gl.linkProgram(look); const R = gl.createTexture()!, F = gl.createFramebuffer(), got = new Uint8Array(4 * n * n); gl.bindTexture(gl.TEXTURE_2D, R); raw.storage.call(gl, gl.TEXTURE_2D, 1, gl.RGBA8, n, n); gl.bindFramebuffer(gl.FRAMEBUFFER, F); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, R, 0);
    gl.bindTexture(gl.TEXTURE_2D, T); gl.useProgram(look); gl.uniform1i(gl.getUniformLocation(look, 't'), un); gl.bindVertexArray(vao); gl.viewport(0, 0, n, n); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, got); let far = 0; for (let i = 0; i < d.length; i++) far = Math.max(far, Math.abs(d[i] - got[i]));
    gl.bindFramebuffer(gl.FRAMEBUFFER, was); gl.useProgram(pr); gl.bindVertexArray(va); gl.viewport(vw[0], vw[1], vw[2], vw[3]); gl.bindTexture(gl.TEXTURE_2D, flat); [P, T, R].forEach((x) => gl.deleteTexture(x)); gl.deleteFramebuffer(F); gl.deleteProgram(look); gl.deleteShader(a); gl.deleteShader(b); packed.is = packed.was = packed.count = 0; return far < 16 && gl.getError() === gl.NO_ERROR;
  }
  // ---------- what the renderer asks for ----------
  try { if (!proven()) { console.warn('3D Lab: pictures stay unpacked on this graphics card'); return; } } catch { return; }
  let job: Job | null = null; const done = new WeakMap<WebGLTexture, Omit<Job, 'P' | 'T'>>(), G = gl as unknown as Record<string, unknown>;
  G.texStorage2D = function (target: number, levels: number, format: number, w: number, h: number) {
    const srgb = format === gl.SRGB8_ALPHA8, all = Math.floor(Math.log2(Math.max(w, h))) + 1; levels = Math.floor(levels);
    if (target !== gl.TEXTURE_2D || !(srgb || format === gl.RGBA8) || w * h < 262144 || w % 4 || h % 4 || levels < all) return raw.storage.call(gl, target, levels, format, w, h);
    const T = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture; raw.storage.call(gl, target, all, srgb ? SRGB : PLAIN, w, h); done.set(T, { w, h, levels: all, srgb }); job = { T, w, h, levels: all, srgb, P: table(w, h, all, srgb) };       // (what comes next goes onto the table)
  };
  G.texSubImage2D = function (...a: unknown[]) {
    if (!job && a[0] === gl.TEXTURE_2D && a[1] === 0) { const T = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null, d = T && done.get(T); if (T && d) job = { T, ...d, P: table(d.w, d.h, d.levels, d.srgb) }; }      // (a new picture in the same room)
    return (raw.sub as (...x: unknown[]) => void).apply(gl, a);
  };
  G.generateMipmap = function (target: number) {
    raw.mips.call(gl, target); if (!job || target !== gl.TEXTURE_2D) return; const j = job; job = null; gl.bindTexture(gl.TEXTURE_2D, j.T); pack(j.P, j.T, j.w, j.h, j.levels, j.srgb); gl.deleteTexture(j.P); gl.bindTexture(gl.TEXTURE_2D, j.T);
  };
  packers.set(gl, {
    take() { const j = job; job = null; return j; }, finish(j) { gl.bindTexture(gl.TEXTURE_2D, j.T); pack(j.P, j.T, j.w, j.h, j.levels, j.srgb); gl.deleteTexture(j.P); }, leave(j) { gl.deleteTexture(j.P); },
    format: (srgb) => (srgb ? SRGB : PLAIN), layer(image, size, levels, srgb, into, k) {
    const was = gl.getParameter(gl.TEXTURE_BINDING_2D), P = table(size, size, levels, srgb); (raw.sub as (...x: unknown[]) => void).call(gl, gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image); raw.mips.call(gl, gl.TEXTURE_2D); pack(P, into, size, size, levels, srgb, k); gl.deleteTexture(P); gl.bindTexture(gl.TEXTURE_2D, was);
  } });
}
