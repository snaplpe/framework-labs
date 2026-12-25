// Shader code that everything out of doors shares: where the light comes from, what shades it, noise, and the way colours leave a shader.
//
// Light has three parts here: the sun (or the moon) as one direction, the sky as nine numbers (spherical harmonics, order 2, of everything round about except the sun), and the
// lamps of the house. Shadows come from three pictures: the near one that three.js makes for the lab, sharp and always up to date; a wide one for trees and rocks further off,
// made afresh when the sun moves; and for hills and clouds a look-up of their own.

export const NOISE = `
  float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
  float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  vec2 hash22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
  vec3 hash32(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
  vec4 hash42(vec2 p) { vec4 q = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw) * q.zywx); }
  float vnoise(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + 1.0), f.x), f.y); }
  float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.7; a *= 0.5; } return s; }
`;

/** What a shader needs to be lit like everything else. `LIT` declares it; the uniforms are `air.uniforms` (shared objects: they are the same in every material). */
export const LIT = `
  uniform vec3 uSun, uSunCol, uSh[9], uEye; uniform float uTime; uniform vec4 uWind, uTwist;
  uniform highp sampler2D uNear; uniform mat4 uNearM; uniform vec4 uNearP;
  uniform highp sampler2DShadow uMid; uniform mat4 uMidM; uniform vec4 uMidP;
  uniform float uLamp; uniform vec4 uBulb[14], uGloom, uBlaze;
  uniform sampler2D uCloud, uHills; uniform vec4 uCloudP, uHillsP; uniform samplerCube uRound;
  vec3 skyIrr(vec3 n) {
    return max(vec3(0.0), uSh[0] + uSh[1] * n.y + uSh[2] * n.z + uSh[3] * n.x + uSh[4] * (n.x * n.y) + uSh[5] * (n.y * n.z) + uSh[6] * (3.0 * n.z * n.z - 1.0) + uSh[7] * (n.x * n.z) + uSh[8] * (n.x * n.x - n.y * n.y));
  }
  // the lamps of the place: warm light that reaches a dozen metres, after dark
  // (and a house on fire, which lights up everything for sixty metres round: uBlaze is where, and how bright)
  vec3 lampIrr(vec3 p, vec3 n) { vec3 blaze = vec3(0.0); if (uBlaze.w > 0.0) { vec3 d = uBlaze.xyz - p; float q = dot(d, d), f = max(0.0, 1.0 - q * q / 1.7e7); blaze = vec3(1.0, 0.20, 0.023) * (0.8 * max(dot(n, d) / sqrt(q), 0.0) + 0.2) * uBlaze.w * f * f / pow(q + 3.0, 0.8); }
    float s = 0.0; if (uLamp <= 0.0) return blaze; for (int i = 0; i < 14; i++) { vec4 b = uBulb[i]; if (b.w <= 0.0) continue; vec3 d = b.xyz - p; float q = dot(d, d), f = 1.0 - q / 324.0; if (f <= 0.0) continue; s += (0.86 * max(dot(n, d) / sqrt(q), 0.0) + 0.14) * b.w * f * f / (q + 0.10); } return blaze + vec3(1.0, 0.56, 0.25) * s * uLamp; }
  // everything round about as a shiny thing mirrors it, the blurrier the rougher the thing is (the sun is left out)
  vec3 mirrored(vec3 r, float rough) { vec3 c = textureLod(uRound, r, rough * 7.0).rgb; return uGloom.a > 0.0 ? mix(c, uGloom.rgb * (0.62 + 0.38 * smoothstep(0.0, 0.6, r.y)), uGloom.a) : c; }      // (uGloom: a sky that has closed over, and how far)
  float fres(float c) { c = clamp(1.0 - c, 0.0, 1.0); float d = c * c; return d * d * c; }      // how much more a surface mirrors the flatter one looks along it
  float unRGBA(vec4 v) { return dot(v, vec4(255.0 / 256.0, 255.0 / 65536.0, 255.0 / 16777216.0, 1.0 / 16777216.0)); }
  // the near picture: nine looks, each between four points
  float nearShade(vec3 p, out float inside) {
    vec4 q = uNearM * vec4(p, 1.0); vec3 c = q.xyz / q.w; vec2 e = min(c.xy, 1.0 - c.xy); inside = uNearP.w * smoothstep(0.0, 0.03, min(e.x, e.y)) * step(c.z, 1.0) * step(0.0, c.z); if (inside <= 0.0) return 1.0;
    c.z -= uNearP.z; vec2 px = uNearP.xy, u = c.xy / px - 0.5, f = fract(u); u = (floor(u) + 0.5) * px; float s = 0.0;
    #ifdef SOFT
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 b = u + vec2(float(i), float(j)) * px * 1.5; vec4 z = vec4(unRGBA(texture(uNear, b)), unRGBA(texture(uNear, b + vec2(px.x, 0.0))), unRGBA(texture(uNear, b + vec2(0.0, px.y))), unRGBA(texture(uNear, b + px))); z = step(vec4(c.z), z); s += mix(mix(z.x, z.y, f.x), mix(z.z, z.w, f.x), f.y); }
      return s / 9.0;
    #else
      vec4 z = vec4(unRGBA(texture(uNear, u)), unRGBA(texture(uNear, u + vec2(px.x, 0.0))), unRGBA(texture(uNear, u + vec2(0.0, px.y))), unRGBA(texture(uNear, u + px))); z = step(vec4(c.z), z); return mix(mix(z.x, z.y, f.x), mix(z.z, z.w, f.x), f.y);
    #endif
  }
  float midShade(vec3 p) {
    if (uMidP.w < 0.5) return 1.0; vec4 q = uMidM * vec4(p, 1.0); vec3 c = q.xyz; vec2 e = min(c.xy, 1.0 - c.xy); float in1 = smoothstep(0.0, 0.05, min(e.x, e.y)); if (in1 <= 0.0 || c.z > 1.0) return 1.0; c.z -= uMidP.z; float s = 0.0;
    #ifdef SOFT
      for (int i = 0; i < 6; i++) { float a = float(i) * 2.39996 + 0.4, r = sqrt((float(i) + 0.5) / 6.0) * 1.7; s += texture(uMid, vec3(c.xy + vec2(cos(a), sin(a)) * r * uMidP.xy, c.z)); } s /= 6.0;
    #else
      s = texture(uMid, c);
    #endif
    return mix(1.0, s, in1);
  }
  float cloudShade(vec3 p) { return mix(1.0, texture(uCloud, (p.xz - uSun.xz / max(uSun.y, 0.12) * p.y) * uCloudP.x + uCloudP.yz).r, uCloudP.w); }
  float hillShade(vec3 p) { return texture(uHills, p.xz * uHillsP.x + 0.5).r; }
  // how much of the sun gets to p; n is the surface there (its shadow is looked up a little off it)
  float sunShade(vec3 p, vec3 n) { float k = max(dot(n, uSun), 0.0), off = 0.02 + 0.05 * (1.0 - k), in1; float s = mix(1.0, nearShade(p + n * off, in1), in1); if (s > 0.0) s = min(s, midShade(p + n * off * 5.0)); return s * cloudShade(p) * hillShade(p); }
  // the wind at a place: a steady part and gusts that travel over the land; round a tornado it goes in circles
  vec3 windAt(vec2 p) {
    float g = 0.5 + 0.5 * sin(dot(p, uWind.xy) * 0.09 - uTime * (0.5 + 0.10 * uWind.z) + 1.7 * sin(p.x * 0.031 + 0.4) + 1.3 * sin(p.y * 0.043)); g *= 0.65 + 0.35 * sin(dot(p, vec2(-uWind.y, uWind.x)) * 0.17 + uTime * 0.7 + p.x * 0.05);
    vec2 w = uWind.xy * uWind.z * (1.0 + uWind.w * (g * 1.6 - 0.6)); if (uTwist.w > 0.0) { vec2 d = p - uTwist.xy; float r = length(d) + 0.01, v = uTwist.w * (r < uTwist.z ? r / uTwist.z : uTwist.z / r); w += v * (vec2(-d.y, d.x) * 0.9 - d * 0.35) / r; } return vec3(w, g);
  }
`;

// (a colour that is not a number, from a sliver of a triangle at the horizon, would glare over half the picture: such a one is caught here)
export const OUT = `
  if (!(gl_FragColor.r >= 0.0 && gl_FragColor.g >= 0.0 && gl_FragColor.b >= 0.0 && gl_FragColor.r + gl_FragColor.g + gl_FragColor.b < 3000.0)) gl_FragColor.rgb = vec3(0.06, 0.08, 0.10);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;
