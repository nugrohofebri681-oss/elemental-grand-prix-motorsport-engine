'use strict';
/* Terrain: heightfield on a vertex grid (res samples per world unit), carved to the circuit,
 * with per-vertex material albedo and baked lighting (sun, terrain self-shadow, ambient occlusion). DOM-free. */
(function (EGP) {
  const { fbm, vnoise, hash2, clamp, lerp, smooth } = EGP.math;
  const P = EGP.proj;

  class Terrain {
    constructor(cfg, seed) {
      this.cfg = cfg; this.seed = seed | 0; this.N = cfg.N; this.res = cfg.res; this.sea = cfg.sea;
      this.NV = this.N * this.res + 1;
      const A = this.NV * this.NV;
      this.h = new Float32Array(A);     // current (carved) height
      this.h0 = new Float32Array(A);    // original natural height (before carving)
      this.mat = new Uint8Array(A);     // 0 water,1 sand,2 grass,3 forest,4 rock,5 concrete,6 earth bank
      this.alb = new Float32Array(A * 3);
      this.lit = new Float32Array(A * 3);
      this.veg = new Float32Array(A);   // vegetation density (forest-floor darkening)
      this.zMax = 0; this.zMin = 0;
    }
    idx(gx, gy) { return gy * this.NV + gx; }

    // ---------- natural island ----------
    generateBase() {
      const c = this.cfg.terrain, s = this.seed, NV = this.NV, r = this.res, h = this.h;
      for (let gy = 0; gy < NV; gy++) for (let gx = 0; gx < NV; gx++) {
        const x = gx / r, y = gy / r;
        let u = x - y, v = x + y;
        u += (fbm(x * 0.03, y * 0.03, s + 11) - 0.5) * 2 * c.warp;
        v += (fbm(x * 0.03 + 50, y * 0.03, s + 12) - 0.5) * 2 * c.warp;
        let p = -9;
        for (const b of c.blobs) { const d = Math.hypot((u - b.u) / b.ru, (v - b.v) / b.rv); p = Math.max(p, 1 - d); }
        const coastNoise = (fbm(x * 0.11, y * 0.11, s + 3) - 0.5) * 0.09;
        p += coastNoise;
        let e = c.seaFloor + (1.15 - c.seaFloor) * smooth(-0.16, 0.24, p);
        const inland = smooth(0.18, 0.6, p);
        e += inland * (fbm(x * 0.045, y * 0.045, s + 5) - 0.35) * 2.0 * c.noiseAmp;
        const uu = x - y, vv = x + y;
        for (const hl of c.hills) {
          const d = Math.hypot(uu - hl.u, vv - hl.v) / Math.SQRT2 / (hl.r / Math.SQRT2);
          if (d < 1.6) {
            let f = Math.exp(-d * d * 2.2 * (hl.sharp || 1));
            f *= 0.82 + 0.36 * fbm(x * 0.09, y * 0.09, s + 7);
            e += hl.h * f * smooth(0.0, 0.25, p);
          }
        }
        for (const il of c.inlets || []) {
          const d = segDist(uu, vv, il.u0, il.v0, il.u1, il.v1) / Math.SQRT2;
          const w = smooth(il.w, il.w * 0.35, d + (vnoise(x * 0.3, y * 0.3, s + 9) - 0.5) * 2.2);
          e = lerp(e, Math.min(e, il.depth), w);
        }
        for (const b of c.bays || []) {
          const d = Math.hypot((uu - b.u) / b.ru, (vv - b.v) / b.rv);
          e = lerp(e, Math.min(e, b.depth), smooth(1.0, 0.55, d));
        }
        // tiny rocky detail on land
        e += smooth(0.3, 0.8, p) * (vnoise(x * 0.6, y * 0.6, s + 21) - 0.5) * 0.18;
        h[this.idx(gx, gy)] = e;
      }
      this.h0.set(h); this.updateRange();
    }
    updateRange() { let a = 1e9, b = -1e9; for (const v of this.h) { if (v < a) a = v; if (v > b) b = v; } this.zMin = a; this.zMax = b; }

    heightAt(x, y, arr) {
      arr = arr || this.h; const r = this.res, NV = this.NV;
      let fx = x * r, fy = y * r;
      if (fx < 0) fx = 0; if (fy < 0) fy = 0; if (fx > NV - 1.001) fx = NV - 1.001; if (fy > NV - 1.001) fy = NV - 1.001;
      const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, i = iy * NV + ix;
      const a = arr[i], b = arr[i + 1], c = arr[i + NV], d = arr[i + NV + 1];
      return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
    }
    baseHeightAt(x, y) { return this.heightAt(x, y, this.h0); }

    // ---------- carve the circuit (and pit lane) into the terrain ----------
    carveTrack(circ) {
      const NV = this.NV, r = this.res, h = this.h;
      for (let gy = 0; gy < NV; gy++) for (let gx = 0; gx < NV; gx++) {
        const x = gx / r, y = gy / r;
        const q = circ.nearest(x, y, 9);
        if (!q) continue;
        const i = this.idx(gx, gy);
        const path = circ.paths[q.path];
        const e = path.zAt(q.s);
        if (q.path === 0 && circ.isBridge(q.s) && this.h0[i] < 0.05) continue;   // water under the deck stays water
        const core = path.halfW(q.s) + (q.path === 0 ? circ.runoff(q.s, q.d > 0 ? 1 : -1) + 0.9 : 1.2);
        const blend = 5.5;
        const ad = Math.abs(q.d);
        if (ad > core + blend) continue;
        const w = ad <= core ? 1 : smooth(core + blend, core, ad);
        // embankment / cutting
        h[i] = lerp(h[i], e - 0.02, w);
      }
      this.updateRange();
    }

    // flat pads for paddock / grandstands / buildings: polygon in world xy, target height, blend distance
    applyPads(pads) {
      const NV = this.NV, r = this.res, h = this.h;
      for (const pd of pads) {
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const [px, py] of pd.poly) { x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py); }
        const B = pd.blend || 2.5;
        const gx0 = Math.max(0, Math.floor((x0 - B) * r)), gx1 = Math.min(NV - 1, Math.ceil((x1 + B) * r));
        const gy0 = Math.max(0, Math.floor((y0 - B) * r)), gy1 = Math.min(NV - 1, Math.ceil((y1 + B) * r));
        for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
          const x = gx / r, y = gy / r, d = polyDist(x, y, pd.poly);
          if (d > B) continue;
          const i = this.idx(gx, gy), w = d <= 0 ? 1 : smooth(B, 0, d);
          h[i] = lerp(h[i], pd.z, w);
          if (d <= 0 && pd.mat) this.mat[i] = pd.mat;
        }
      }
      this.updateRange();
    }

    slopeAt(gx, gy) {
      const NV = this.NV, h = this.h, r = this.res;
      const l = h[this.idx(Math.max(0, gx - 1), gy)], rr = h[this.idx(Math.min(NV - 1, gx + 1), gy)];
      const u = h[this.idx(gx, Math.max(0, gy - 1))], d = h[this.idx(gx, Math.min(NV - 1, gy + 1))];
      return Math.hypot((rr - l) * r / 2, (d - u) * r / 2);
    }

    // ---------- materials / albedo ----------
    computeMaterials(circ) {
      const NV = this.NV, r = this.res, h = this.h, pal = this.cfg.palette, s = this.seed;
      for (let gy = 0; gy < NV; gy++) for (let gx = 0; gx < NV; gx++) {
        const i = this.idx(gx, gy), x = gx / r, y = gy / r, z = h[i];
        const n1 = fbm(x * 0.08, y * 0.08, s + 31), n2 = vnoise(x * 0.35, y * 0.35, s + 32);
        let c, m;
        if (this.mat[i] === 5) { c = pal.concrete; m = 5; }
        else if (z < this.sea) {
          m = 0; const sg = smooth(0.55, 0.7, n1) * smooth(-0.3, -1.2, z);   // seagrass patches in the lagoon
          c = mix3(pal.seabed, [96, 130, 92], sg * 0.7);
          c = mix3(c, [150, 140, 120], smooth(-1, -3, z) * 0.6);
        } else {
          const slope = this.slopeAt(gx, gy);
          const beachTop = 0.42 + n1 * 0.35;
          if (z < beachTop) { m = 1; c = mix3(pal.wetSand, pal.sand, smooth(0.0, 0.18, z)); c = mix3(c, [236, 220, 178], n2 * 0.25); }
          else {
            m = 2;
            c = mix3(pal.grass, pal.lush, smooth(0.35, 0.65, n1));
            c = mix3(c, pal.dry, smooth(0.62, 0.8, n2) * 0.45);
            const fz = smooth(2.6, 5.5, z);
            if (fz > 0) { c = mix3(c, pal.forest, fz * 0.75); if (fz > 0.5) m = 3; }
            const sandBlend = smooth(beachTop + 0.25, beachTop, z);
            c = mix3(c, pal.sand, sandBlend * 0.8);
            if (slope > 0.75) { const k = smooth(0.75, 1.5, slope); c = mix3(c, mix3(pal.soil, pal.rock, n2), k); if (k > 0.5) m = 4; }
          }
          // track corridor: mown verges
          const q = circ.nearest(x, y, 7);
          if (q && Math.abs(q.d) < circ.paths[q.path].halfW(q.s) + 6.5 && m >= 2 && m !== 5) {
            const ad = Math.abs(q.d) - circ.paths[q.path].halfW(q.s);
            const k = smooth(6.5, 3.5, ad);
            c = mix3(c, [112, 166, 74], k * 0.85); if (k > 0.5 && m !== 4) m = 2;
          }
        }
        this.mat[i] = m;
        this.alb[i * 3] = c[0]; this.alb[i * 3 + 1] = c[1]; this.alb[i * 3 + 2] = c[2];
      }
    }

    // forest floor darkening under vegetation clusters
    applyVegetationDensity(list) {
      const NV = this.NV, r = this.res, v = this.veg;
      for (const e of list) {
        if (e.kind !== 'broadleaf' && e.kind !== 'palm' && e.kind !== 'bush') continue;
        const R = (e.kind === 'broadleaf' ? 2.2 : e.kind === 'palm' ? 1.4 : 0.9) * e.scale, gx = e.x * r, gy = e.y * r, Rg = R * r;
        for (let yy = Math.max(0, Math.floor(gy - Rg)); yy <= Math.min(NV - 1, Math.ceil(gy + Rg)); yy++)
          for (let xx = Math.max(0, Math.floor(gx - Rg)); xx <= Math.min(NV - 1, Math.ceil(gx + Rg)); xx++) {
            const d = Math.hypot(xx - gx, yy - gy) / Rg; if (d < 1) v[this.idx(xx, yy)] += (1 - d) * 0.5;
          }
      }
      for (let i = 0; i < v.length; i++) {
        const k = Math.min(1, v[i]) * 0.38; if (k <= 0 || this.mat[i] === 0 || this.mat[i] === 5) continue;
        this.alb[i * 3] *= 1 - k * 0.55; this.alb[i * 3 + 1] *= 1 - k * 0.32; this.alb[i * 3 + 2] *= 1 - k * 0.5;
      }
    }

    // ---------- baked lighting ----------
    computeLighting() {
      const NV = this.NV, r = this.res, h = this.h, L = P.LIGHT, A = NV * NV;
      const lxy = Math.hypot(L[0], L[1]), dx = L[0] / lxy, dy = L[1] / lxy, rise = L[2] / lxy;
      const shadow = new Float32Array(A), avg = new Float32Array(A);
      // terrain self-shadow (sun ray march), soft via 3 jittered rays
      for (let gy = 0; gy < NV; gy++) for (let gx = 0; gx < NV; gx++) {
        const i = gy * NV + gx, x = gx / r, y = gy / r, z0 = Math.max(h[i], this.sea);
        let lit = 0;
        for (let k = 0; k < 3; k++) {
          const off = (k - 1) * 0.12; let blocked = 0;
          for (let t = 0.6; t < 34; t += 0.6) {
            const hz = this.heightAt(x + dx * t - dy * off, y + dy * t + dx * off);
            const rz = z0 + rise * t;
            if (hz > rz + 0.04) { blocked = 1; break; }
            if (rz > this.zMax) break;
          }
          lit += 1 - blocked;
        }
        shadow[i] = lit / 3;
      }
      // ambient occlusion from local height average (radius ~3 units)
      const tmp = new Float32Array(A), R = 3 * r;
      boxBlur(h, tmp, NV, R); boxBlur(tmp, avg, NV, R);
      const sh2 = new Float32Array(A); boxBlur(shadow, sh2, NV, 1);
      const amb = [0.47, 0.53, 0.64], sun = [0.70, 0.62, 0.50];
      for (let gy = 0; gy < NV; gy++) for (let gx = 0; gx < NV; gx++) {
        const i = gy * NV + gx;
        const l = h[Math.max(0, gx - 1) + gy * NV], rr = h[Math.min(NV - 1, gx + 1) + gy * NV];
        const u = h[gx + Math.max(0, gy - 1) * NV], d = h[gx + Math.min(NV - 1, gy + 1) * NV];
        let nx = -(rr - l) * r / 2, ny = -(d - u) * r / 2, nz = 1;
        if (h[i] < this.sea) { nx = 0; ny = 0; }
        const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
        const diff = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
        const ao = clamp(1 - (avg[i] - h[i]) * 0.22, 0.62, 1.06);
        const sky = 0.75 + 0.25 * nz;
        const s = sh2[i] * diff;
        for (let c = 0; c < 3; c++) this.lit[i * 3 + c] = amb[c] * ao * sky + sun[c] * s * 1.05;
      }
    }
  }

  function boxBlur(src, dst, NV, R) {
    R = Math.max(1, R | 0); const tmp = new Float32Array(src.length);
    for (let y = 0; y < NV; y++) {
      let acc = 0, n = 0; const row = y * NV;
      for (let x = -R; x < NV; x++) {
        if (x + R < NV) { acc += src[row + x + R]; n++; }
        if (x - R - 1 >= 0) { acc -= src[row + x - R - 1]; n--; }
        if (x >= 0) tmp[row + x] = acc / n;
      }
    }
    for (let x = 0; x < NV; x++) {
      let acc = 0, n = 0;
      for (let y = -R; y < NV; y++) {
        if (y + R < NV) { acc += tmp[(y + R) * NV + x]; n++; }
        if (y - R - 1 >= 0) { acc -= tmp[(y - R - 1) * NV + x]; n--; }
        if (y >= 0) dst[y * NV + x] = acc / n;
      }
    }
  }
  function segDist(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay, t = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1);
    return Math.hypot(px - ax - vx * t, py - ay - vy * t);
  }
  // signed distance to convex/concave polygon (negative inside)
  function polyDist(x, y, poly) {
    let d = 1e9, inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[j], [bx, by] = poly[i];
      d = Math.min(d, segDist(x, y, ax, ay, bx, by));
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
    }
    return inside ? -d : d;
  }
  const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  EGP.Terrain = Terrain;
  EGP.geom = { segDist, polyDist, mix3, boxBlur };
})(globalThis.EGP);
