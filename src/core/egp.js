'use strict';
/* ELEMENTAL GRAND PRIX — core namespace, deterministic math, projection.
 * Everything in src/core, src/world and src/sim must stay DOM-free so it can run in Node tests
 * and (later) inside a Web Worker. */
(function (G) {
  const EGP = G.EGP = G.EGP || {};
  EGP.VERSION = '0.1.0-phaseA';
  EGP.islands = EGP.islands || {};

  // ---------- deterministic RNG (mulberry32, same family as Tiny World) ----------
  class RNG {
    constructor(seed) { this.s = (seed >>> 0) || 1; }
    next() {
      this.s = (this.s + 0x6D2B79F5) >>> 0; let t = this.s;
      t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    range(a, b) { return a + (b - a) * this.next(); }
    int(n) { return (this.next() * n) | 0; }
    pick(a) { return a[(this.next() * a.length) | 0]; }
    fork(k) { return new RNG(Math.imul(this.s ^ Math.imul(k + 1, 0x9E3779B1), 0x85EBCA6B) >>> 0); }
  }

  // ---------- hashing & noise ----------
  function hash2(x, y, s) {
    let n = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1274126177)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  function vnoise(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, s, oct) {
    oct = oct || 4; let t = 0, a = 0.5, f = 1, n = 0;
    for (let o = 0; o < oct; o++) { t += a * vnoise(x * f, y * f, s + o * 17); n += a; a *= 0.5; f *= 2; }
    return t / n;
  }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  const fract = v => v - Math.floor(v);

  // FNV-1a over numbers (quantised) — used for determinism checks
  function hashNumbers(arr) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < arr.length; i++) {
      const q = Math.round(arr[i] * 1e6) | 0;
      h = Math.imul(h ^ (q & 0xffff), 16777619); h = Math.imul(h ^ (q >>> 16), 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  EGP.math = { RNG, hash2, vnoise, fbm, clamp, lerp, smooth, fract, hashNumbers };

  // ---------- world space & projection ----------
  // World: x,y on the ground plane (1 unit ≈ 8 m), z up. Screen ("world-px" at zoom 1):
  //   X = (x - y) * HW ,  Y = (x + y) * HH - z * ZS
  // Depth toward the viewer along the view ray: D = x + y + K*z  (K = 2*HH/ZS)
  const HW = 8, HH = 4, ZS = 9.8, K = 2 * HH / ZS;
  const norm = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  const LIGHT = norm(-0.42, 0.55, 0.78);          // direction TOWARD the sun (upper-left on screen)
  const VIEW = norm(1, 1, K);                       // direction TOWARD the viewer
  const HALF = norm(LIGHT[0] + VIEW[0], LIGHT[1] + VIEW[1], LIGHT[2] + VIEW[2]);
  EGP.proj = {
    HW, HH, ZS, K, LIGHT, VIEW, HALF, norm,
    X: (x, y) => (x - y) * HW,
    Y: (x, y, z) => (x + y) * HH - z * ZS,
    depth: (x, y, z) => x + y + K * z,
    // shadow of a point at height z above ground level g, projected along the sun direction
    shadowOff: (dz) => [-LIGHT[0] / LIGHT[2] * dz, -LIGHT[1] / LIGHT[2] * dz],
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
