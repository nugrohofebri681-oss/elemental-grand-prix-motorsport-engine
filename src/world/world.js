'use strict';
/* World assembly: island config + seed -> terrain, circuit, structures, vegetation, occluder cells.
 * Deterministic for a given (config, seed). DOM-free. */
(function (EGP) {
  const { RNG, fbm, vnoise, smooth, clamp } = EGP.math;
  const P = EGP.proj;

  // canonical vegetation dimensions (world units) — shared by placement, sorting boxes and sprite painters
  const VEG = {
    palm: { R: 1.55, H: 3.3, foot: 0.2 },
    broadleaf: { R: 1.45, H: 3.2, foot: 0.32 },
    bush: { R: 0.55, H: 0.7, foot: 0.4 },
    rock: { R: 0.45, H: 0.45, foot: 0.4 },
  };

  class World {
    constructor(cfg, seed, opts) {
      opts = opts || {};
      const t0 = Date.now();
      this.cfg = cfg; this.seed = seed | 0; this.timings = {};
      const T = (k, t) => { this.timings[k] = Date.now() - t; return Date.now(); };
      let t = t0;
      const ter = this.terrain = new EGP.Terrain(cfg, this.seed); ter.generateBase(); t = T('terrainBase', t);
      const circ = this.circ = new EGP.Circuit(cfg, ter); t = T('circuit', t);
      ter.carveTrack(circ); t = T('carve', t);
      this.buildExclusion(); t = T('exclusion', t);
      // structures (anchored ones first, then free ones that test exclusion)
      const sc = this.sctx = new EGP.structures.StructureContext(this);
      let padN = 0, blkN = 0;
      const flush = () => {
        if (sc.pads.length > padN) { ter.applyPads(sc.pads.slice(padN)); padN = sc.pads.length; }
        for (; blkN < sc.blockers.length; blkN++) this.markPoly(sc.blockers[blkN].poly, sc.blockers[blkN].m, 2);
      };
      for (const s of cfg.structures) { const b = EGP.structures.builders[s.type]; if (b) { b(sc, s); flush(); } }
      EGP.structures.builders.barriers(sc); flush();
      t = T('structures', t);
      ter.computeMaterials(circ); t = T('materials', t);
      this.vegetation = this.placeVegetation(); t = T('vegetation', t);
      ter.applyVegetationDensity(this.vegetation);
      if (!opts.skipLighting) { ter.computeLighting(); t = T('lighting', t); }
      this.occluders = this.findOccluders(); t = T('occluders', t);
      this.statics = [];
      for (const p of sc.pieces) this.statics.push(p);
      for (const v of this.vegetation) this.statics.push(v);
      for (const o of this.occluders) this.statics.push(o);
      this.statics.forEach((e, i) => { e.sid = i; e.sb = screenBox(e); e.key = (e.box.x0 + e.box.x1 + e.box.y0 + e.box.y1) / 2 + P.K * e.box.z0 * 0.5; });
      this.buildStaticOrder(); t = T('staticOrder', t);
      this.timings.total = Date.now() - t0;
    }

    // ---------- exclusion grid (res = terrain res): 1 track corridor, 2 structure ----------
    buildExclusion() {
      const ter = this.terrain, NV = ter.NV, r = ter.res, circ = this.circ, ex = this.excl = new Uint8Array(NV * NV);
      const q = {};
      for (let gy = 0; gy < NV; gy++) for (let gx = 0; gx < NV; gx++) {
        const x = gx / r, y = gy / r;
        if (!circ.nearest(x, y, 9, undefined, q)) continue;
        const p = circ.paths[q.path];
        const lim = q.path === 0 ? p.halfW(q.s) + circ.runoff(q.s, q.d > 0 ? 1 : -1) + 0.6 : p.halfW(q.s) + 1.0;
        if (Math.abs(q.d) < lim) ex[gy * NV + gx] = 1;
      }
    }
    markPoly(poly, margin, val) {
      const ter = this.terrain, NV = ter.NV, r = ter.res;
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      for (let gy = Math.max(0, Math.floor((y0 - margin) * r)); gy <= Math.min(NV - 1, Math.ceil((y1 + margin) * r)); gy++)
        for (let gx = Math.max(0, Math.floor((x0 - margin) * r)); gx <= Math.min(NV - 1, Math.ceil((x1 + margin) * r)); gx++)
          if (EGP.geom.polyDist(gx / r, gy / r, poly) < margin) this.excl[gy * NV + gx] = Math.max(this.excl[gy * NV + gx], val);
    }
    blocked(x, y, rad) {
      const ter = this.terrain, NV = ter.NV, r = ter.res;
      for (let gy = Math.floor((y - rad) * r); gy <= Math.ceil((y + rad) * r); gy++)
        for (let gx = Math.floor((x - rad) * r); gx <= Math.ceil((x + rad) * r); gx++) {
          if (gx < 0 || gy < 0 || gx >= NV || gy >= NV) return true;
          if (this.excl[gy * NV + gx] && Math.hypot(gx / r - x, gy / r - y) <= rad) return true;
        }
      return false;
    }
    nearPit(s) {
      const p = this.circ.pit; if (!p) return false;
      const L = this.circ.L, t = ((s - p.sE) % L + L) % L; return t < p.Lz + 1;
    }

    // ---------- vegetation ----------
    placeVegetation() {
      const cfg = this.cfg, ter = this.terrain, circ = this.circ, rng = new RNG(this.seed * 131 + 17), out = [];
      const S = this.seed, Nn = cfg.N, cell = 2, GN = Math.ceil(Nn / cell) + 1, grid = new Array(GN * GN);
      const occupied = (x, y, d) => {
        const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
        for (let yy = gy - 2; yy <= gy + 2; yy++) for (let xx = gx - 2; xx <= gx + 2; xx++) {
          if (xx < 0 || yy < 0 || xx >= GN || yy >= GN) continue; const L = grid[yy * GN + xx]; if (!L) continue;
          for (const o of L) if (Math.hypot(o.x - x, o.y - y) < Math.max(d, o.sp)) return true;
        }
        return false;
      };
      const add = (kind, x, y, scale, sp, extra) => {
        const z = ter.heightAt(x, y), v = VEG[kind], f = v.foot * scale;
        const e = Object.assign({ kind, x, y, z, scale, variant: rng.int(8), seed: rng.int(1e9), sp,
          box: { x0: x - f, x1: x + f, y0: y - f, y1: y + f, z0: z, z1: z + v.H * scale } }, extra || {});
        out.push(e); const k = Math.floor(y / cell) * GN + Math.floor(x / cell); (grid[k] || (grid[k] = [])).push(e); return e;
      };
      const q = {};
      const trackDist = (x, y) => { const r = circ.nearest(x, y, 9, 0, q); return r ? Math.abs(r.d) - circ.main.halfW(r.s) : 99; };
      // broadcast-friendliness: a tall plant hides the ground up-screen of it, i.e. points (x-t, y-t) for t up to ~1.2*height.
      // Plants that would screen the racing surface are thinned hard (hero trees are placed separately and on purpose).
      // A plant at elevation z covers ground points (x-t, y-t) at elevation zt when t*2*HH lies in [(z-zt), (z-zt+H)]*ZS.
      const kT = P.ZS / (2 * P.HH);
      const screensTrack = (x, y, H) => {
        const z = ter.heightAt(x, y);
        for (let t = 0.4; t < 16; t += 0.5) {
          const r = circ.nearest(x - t, y - t, 4, 0, q); if (!r || Math.abs(r.d) - circ.main.halfW(r.s) > 0.9) continue;
          const dz = z - circ.main.zAt(r.s); if (t > kT * (dz - 0.3) && t < kT * (dz + H)) return true;
        }
        return false;
      };
      // hero foreground trees: on the viewer-facing side of the track, just beyond the barrier
      const m = circ.main;
      for (let s = 6, k = 0; s < m.L; s += 24 + rng.next() * 12, k++) {
        const f = m.frame(s, 0); let side = (f.nx + f.ny) > 0 ? 1 : -1;
        if (Math.abs(f.nx + f.ny) < 0.35 || circ.isBridge(s)) continue;
        if (circ.pit && side === circ.pit.side && this.nearPit(s)) continue;
        const off = f.hw + circ.runoff(s, side) + 1.5 + rng.next() * 1.6, p = m.frame(s, side * off);
        if (ter.heightAt(p.x, p.y) < 0.3 || this.blocked(p.x, p.y, 0.6) || occupied(p.x, p.y, 1.6)) continue;
        const kind = k % 3 === 2 ? 'palm' : 'broadleaf';
        add(kind, p.x, p.y, 0.9 + rng.next() * 0.25, kind === 'palm' ? 1.1 : 1.6, { hero: true, heroS: s });
      }
      const V = cfg.vegetation;
      const scatter = (kind, target, prob, minSp, scaleFn) => {
        let n = 0;
        for (let tries = 0; tries < target * 14 && n < target; tries++) {
          const x = 2 + rng.next() * (Nn - 4), y = 2 + rng.next() * (Nn - 4), z = ter.heightAt(x, y);
          const sc0 = 1.15; let p = prob(x, y, z); if (p > 0 && kind !== 'rock' && kind !== 'bush' && screensTrack(x, y, VEG[kind].H * sc0)) p *= 0.025; if (p <= 0 || rng.next() > p) continue;
          const sc = scaleFn ? scaleFn(x, y, z) : 0.85 + rng.next() * 0.35;
          if (this.blocked(x, y, VEG[kind].foot * sc + 0.35) || occupied(x, y, minSp * sc)) continue;
          add(kind, x, y, sc, minSp * sc); n++;
        }
        return n;
      };
      const slopeAt = (x, y) => ter.slopeAt(clamp(Math.round(x * ter.res), 0, ter.NV - 1), clamp(Math.round(y * ter.res), 0, ter.NV - 1));
      // palms: coast and verges, clustered
      scatter('palm', V.palms, (x, y, z) => {
        if (z < 0.12) return 0; const cl = smooth(0.32, 0.62, fbm(x * 0.06, y * 0.06, S + 41));
        const coast = smooth(0.1, 0.35, z) * smooth(2.2, 1.0, z), verge = smooth(1.5, 3, trackDist(x, y)) * smooth(9, 4, trackDist(x, y));
        return (0.9 * coast + 0.4 * verge + 0.05 * smooth(2.5, 1.2, z)) * (0.2 + 0.8 * cl) * smooth(1.2, 0.6, slopeAt(x, y));
      }, 1.25);
      // broadleaf rainforest on the hills, groves inland
      scatter('broadleaf', V.broadleaf, (x, y, z) => {
        if (z < 0.55) return 0; const n = fbm(x * 0.05, y * 0.05, S + 43);
        return (smooth(0.8, 3.0, z) * 0.75 + 0.25) * smooth(0.22, 0.55, n + smooth(2.5, 6, z) * 0.35) * smooth(1.6, 0.8, slopeAt(x, y));
      }, 1.75);
      scatter('bush', V.bushes, (x, y, z) => {
        if (z < 0.3) return 0; const n = fbm(x * 0.08, y * 0.08, S + 45);
        return (0.25 + 0.6 * smooth(0.45, 0.65, n)) * smooth(1.6, 0.9, slopeAt(x, y));
      }, 0.9, () => 0.7 + rng.next() * 0.6);
      scatter('rock', V.rocks, (x, y, z) => {
        const sl = slopeAt(x, y); return z > -0.2 ? (smooth(0.7, 1.3, sl) * 0.8 + smooth(0.35, 0.05, Math.abs(z - 0.15)) * 0.25) : 0;
      }, 0.9, () => 0.6 + rng.next() * 0.9);
      return out;
    }

    // ---------- terrain cells that hide parts of the track from the fixed isometric viewpoint ----------
    findOccluders() {
      const ter = this.terrain, m = this.circ.main, set = new Map(), N = this.cfg.N, rise = 2 * P.HH / P.ZS;
      const f = {};
      for (let i = 0; i < m.n; i += 2) {
        for (const d of [-m.hw[i] + 0.25, 0, m.hw[i] - 0.25]) {
          m.frame(i * m.ds, d, f); const z0 = f.z + 0.16;
          for (let t = 0.35; t < 30; t += 0.35) {
            const x = f.x + t, y = f.y + t, z = z0 + t * rise; if (x >= N || y >= N || z > ter.zMax) break;
            if (ter.heightAt(x, y) > z + 0.03) {
              const cx = Math.floor(x), cy = Math.floor(y);
              for (const [dx, dy] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) set.set((cy + dy) * 4096 + cx + dx, 1);
            }
          }
        }
      }
      const out = [];
      for (const k of set.keys()) {
        const cx = k % 4096, cy = (k / 4096) | 0;
        const hs = [ter.heightAt(cx, cy), ter.heightAt(cx + 1, cy), ter.heightAt(cx + 1, cy + 1), ter.heightAt(cx, cy + 1)];
        out.push({ kind: 'occ', cx, cy, hs, box: { x0: cx, x1: cx + 1, y0: cy, y1: cy + 1, z0: Math.min(...hs) - 0.3, z1: Math.max(...hs) } });
      }
      return out;
    }

    // ---------- precomputed static-static ordering edges ----------
    buildStaticOrder() {
      const S = this.statics, B = 48, map = new Map();
      for (const e of S) {
        if (e.kind === 'occ') continue; // occluders only order against dynamic objects
        const b = e.sb;
        for (let by = Math.floor(b[1] / B); by <= Math.floor(b[3] / B); by++) for (let bx = Math.floor(b[0] / B); bx <= Math.floor(b[2] / B); bx++) {
          const k = by * 10000 + bx; let L = map.get(k); if (!L) map.set(k, L = []); L.push(e.sid);
        }
      }
      const behind = this.staticBehind = S.map(() => []); const seen = new Set();
      for (const L of map.values()) for (let a = 0; a < L.length; a++) for (let b = a + 1; b < L.length; b++) {
        const i = L[a], j = L[b], key = i < j ? i * 100000 + j : j * 100000 + i; if (seen.has(key)) continue; seen.add(key);
        if (!overlap2(S[i].sb, S[j].sb)) continue;
        const o = EGP.depth.compare(S[i].box, S[j].box);
        if (o > 0) behind[i].push(j); else if (o < 0) behind[j].push(i);
      }
      this.staticEdges = seen.size;
    }
  }

  const overlap2 = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  // conservative screen bounding box in world-px [X0, Y0, X1, Y1]
  function screenBox(e) {
    if (e.kind === 'struct') {
      let X0 = 1e9, Y0 = 1e9, X1 = -1e9, Y1 = -1e9;
      for (const p of e.mesh.prims) for (const f of p.faces) for (const q of f.pts) {
        const X = P.X(q[0], q[1]), Y = P.Y(q[0], q[1], q[2]);
        if (X < X0) X0 = X; if (X > X1) X1 = X; if (Y < Y0) Y0 = Y; if (Y > Y1) Y1 = Y;
      }
      return [X0 - 1.5, Y0 - 1.5, X1 + 1.5, Y1 + 1.5];
    }
    if (e.kind === 'occ') {
      const xs = [P.X(e.cx, e.cy), P.X(e.cx + 1, e.cy), P.X(e.cx + 1, e.cy + 1), P.X(e.cx, e.cy + 1)];
      const ys = [P.Y(e.cx, e.cy, e.hs[0]), P.Y(e.cx + 1, e.cy, e.hs[1]), P.Y(e.cx + 1, e.cy + 1, e.hs[2]), P.Y(e.cx, e.cy + 1, e.hs[3])];
      return [Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1];
    }
    const v = VEG[e.kind], R = v.R * e.scale, X = P.X(e.x, e.y), Y = P.Y(e.x, e.y, e.z);
    const w = R * P.HW * 1.45 + 3;
    return [X - w, Y - (v.H * e.scale + R * 0.55) * P.ZS - 3, X + w, Y + R * P.HH * 0.9 + 2];
  }

  EGP.VEG = VEG;
  EGP.World = World;
  EGP.screenBox = screenBox;
  EGP.overlap2 = overlap2;
})(globalThis.EGP);
