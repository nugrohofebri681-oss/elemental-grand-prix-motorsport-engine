'use strict';
/* Terrain rasteriser + LOD tile cache.
 * Each tile is rendered per pixel with an orthographic front-to-back column scan of the heightfield
 * (correct hill-over-hill occlusion, smooth shading, no visible grid). Tiles exist at power-of-two levels
 * (device px per world-px) and are kept in an LRU cache; missing tiles fall back to coarser cached levels. */
(function (EGP) {
  const { HW, HH, ZS } = EGP.proj;
  const { vnoise, hash2, smooth } = EGP.math;
  const LEVELS = [0.25, 0.5, 1, 2, 4, 8, 16, 32];
  const ZBASE = -4.6;

  class TerrainRenderer {
    constructor(world, opts) {
      opts = opts || {};
      this.w = world; this.ter = world.terrain; this.circ = world.circ;
      { // widest painted band (track half-width + runoff + margin, pit lane) + half a cell diagonal
        const c = world.circ, m = c.main; let w = 0;
        for (let s = 0; s < m.L; s += 0.5) w = Math.max(w, m.halfW(s) + Math.max(c.runoff(s, 1), c.runoff(s, -1)) + 0.6);
        if (c.pit) w = Math.max(w, c.pit.width / 2 + 0.2);
        this.paintR = w + c.cell * 0.75;
        this.gridSpan = Math.max(...c.grid.map(g => ((c.sStart - g.s) % c.L + c.L) % c.L)) + 1;
      }
      this.S = 256; this.maxTiles = opts.maxTiles || 110; this.maxLevel = opts.maxLevel || 16;
      this.tiles = new Map(); this.queue = new Map(); this.frame = 0; this.rendered = 0;
      const P = this.S + 2;
      this.img = new ImageData(P, P); this.buf = new Uint32Array(this.img.data.buffer);
      this.pal = world.cfg.palette;
      this.shadowMask = null; this.SR = 4;
      const N = world.cfg.N;
      this.bounds = { X0: -N * HW - 4, X1: N * HW + 4, Y0: -(this.ter.zMax + 1) * ZS - 4, Y1: 2 * N * HH - ZBASE * ZS + 4 };
      this.pitAnchor = world.sctx.anchors.pit;
    }
    // ---------- object shadow mask (stamped once with canvas 2D, top-down) ----------
    buildShadowMask(statics) {
      const N = this.w.cfg.N, SR = this.SR, W = N * SR + 1;
      const c = document.createElement('canvas'); c.width = W; c.height = W;
      const g = c.getContext('2d'); g.fillStyle = '#000'; g.strokeStyle = '#000';
      g.setTransform(SR, 0, 0, SR, 0, 0);
      const so = EGP.proj.shadowOff(1);
      for (const e of statics) {
        if (e.kind === 'struct') {
          const zg = e.box.z0;
          for (const p of e.mesh.prims) for (const f of p.faces) {
            if (f.alpha) continue;
            g.beginPath();
            f.pts.forEach((q, i) => { const dz = Math.max(0, q[2] - zg); const x = q[0] + so[0] * dz, y = q[1] + so[1] * dz; i ? g.lineTo(x, y) : g.moveTo(x, y); });
            if (f.line) { g.lineWidth = Math.max(0.05, f.w); g.stroke(); } else { g.closePath(); g.fill(); }
          }
        } else if (e.kind === 'palm' || e.kind === 'broadleaf' || e.kind === 'bush' || e.kind === 'rock') {
          EGP.vegetation.stampShadow(g, e, so);
        }
      }
      // blur (soft penumbra) then read alpha
      let data;
      const c2 = document.createElement('canvas'); c2.width = W; c2.height = W; const g2 = c2.getContext('2d');
      if ('filter' in g2) { g2.filter = 'blur(0.9px)'; g2.drawImage(c, 0, 0); data = g2.getImageData(0, 0, W, W).data; }
      else data = g.getImageData(0, 0, W, W).data;
      const m = this.shadowMask = new Uint8Array(W * W);
      for (let i = 0; i < W * W; i++) m[i] = data[i * 4 + 3];
      this.SW = W;
    }
    shadowAt(x, y) {
      const m = this.shadowMask; if (!m) return 0;
      const SR = this.SR, W = this.SW; let fx = x * SR, fy = y * SR;
      if (fx < 0 || fy < 0 || fx >= W - 1 || fy >= W - 1) return 0;
      const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, i = iy * W + ix;
      const a = m[i], b = m[i + 1], c = m[i + W], d = m[i + W + 1];
      return (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty) / 255;
    }

    levelFor(scale) { for (const L of LEVELS) if (L >= scale * 0.92 && L <= this.maxLevel) return L; return this.maxLevel; }
    key(L, tx, ty) { return L + ':' + tx + ':' + ty; }

    // draw visible terrain for view {X0,Y0,X1,Y1 (world px), scale}
    draw(ctx, view) {
      this.frame++;
      const L = this.levelFor(view.scale), TS = this.S / L;
      const tx0 = Math.floor(Math.max(view.X0, this.bounds.X0) / TS), tx1 = Math.floor(Math.min(view.X1, this.bounds.X1) / TS);
      const ty0 = Math.floor(Math.max(view.Y0, this.bounds.Y0) / TS), ty1 = Math.floor(Math.min(view.Y1, this.bounds.Y1) / TS);
      const cx = (view.X0 + view.X1) / 2, cy = (view.Y0 + view.Y1) / 2;
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
        const k = this.key(L, tx, ty), t = this.tiles.get(k);
        if (t) { t.used = this.frame; this.blit(ctx, t); continue; }
        this.queue.set(k, { L, tx, ty, pri: Math.hypot((tx + 0.5) * TS - cx, (ty + 0.5) * TS - cy) });
        this.drawFallback(ctx, L, tx, ty);
      }
      this.lastLevel = L;
    }
    blit(ctx, t) { const inv = 1 / t.L, P = this.S + 2; ctx.drawImage(t.canvas, t.tx * this.S * inv - inv, t.ty * this.S * inv - inv, P * inv, P * inv); }
    drawFallback(ctx, L, tx, ty) {
      const TS = this.S / L, X0 = tx * TS, Y0 = ty * TS;
      for (let i = LEVELS.indexOf(L) - 1; i >= 0; i--) {
        const L2 = LEVELS[i], TS2 = this.S / L2, tx2 = Math.floor(X0 / TS2), ty2 = Math.floor(Y0 / TS2), t = this.tiles.get(this.key(L2, tx2, ty2));
        if (!t) continue;
        t.used = this.frame;
        const sx = (X0 - (tx2 * TS2 - 1 / L2)) * L2, sy = (Y0 - (ty2 * TS2 - 1 / L2)) * L2, sw = TS * L2;
        ctx.drawImage(t.canvas, sx, sy, sw, sw, X0, Y0, TS + 0.5 / L, TS + 0.5 / L);
        return;
      }
    }
    // draw terrain restricted to a clip path built by fn(ctx) — used for terrain occluder cells
    drawClipped(ctx, bbox, pathFn) {
      ctx.save(); ctx.beginPath(); pathFn(ctx); ctx.clip();
      const L = this.lastLevel || 1, TS = this.S / L;
      for (let ty = Math.floor(bbox[1] / TS); ty <= Math.floor(bbox[3] / TS); ty++) for (let tx = Math.floor(bbox[0] / TS); tx <= Math.floor(bbox[2] / TS); tx++) {
        const t = this.tiles.get(this.key(L, tx, ty)); if (t) this.blit(ctx, t); else this.drawFallback(ctx, L, tx, ty);
      }
      ctx.restore();
    }
    // render queued tiles, nearest to view centre first, within a time budget (ms)
    process(budget) {
      if (!this.queue.size) return 0;
      const t0 = performance.now(); let n = 0;
      const items = [...this.queue.values()].sort((a, b) => a.pri - b.pri);
      // finish an in-progress tile first if it is still wanted
      if (this.partial) { const pi = items.findIndex(it => this.key(it.L, it.tx, it.ty) === this.partial.key); if (pi > 0) items.unshift(items.splice(pi, 1)[0]); }
      for (const it of items) {
        const done = this.renderTile(it.L, it.tx, it.ty, t0 + budget); if (!done) break;
        this.queue.delete(this.key(it.L, it.tx, it.ty)); n++;
        if (performance.now() - t0 > budget) break;
      }
      this.queue.clear(); // re-requested next frame if still visible
      this.evict();
      return n;
    }
    evict() {
      if (this.tiles.size <= this.maxTiles) return;
      const arr = [...this.tiles.entries()].filter(([, t]) => t.L > LEVELS[0]).sort((a, b) => a[1].used - b[1].used);
      for (let i = 0; i < arr.length && this.tiles.size > this.maxTiles; i++) this.tiles.delete(arr[i][0]);
    }
    renderAllAt(L) {
      const TS = this.S / L, b = this.bounds;
      for (let ty = Math.floor(b.Y0 / TS); ty <= Math.floor(b.Y1 / TS); ty++) for (let tx = Math.floor(b.X0 / TS); tx <= Math.floor(b.X1 / TS); tx++) this.renderTile(L, tx, ty);
    }
    clear() { this.tiles.clear(); this.queue.clear(); }

    // ---------- the column-scan rasteriser ----------
    // Resumable: with a deadline (performance.now() value) it may stop between columns and return null; the next call
    // for the same tile continues where it stopped. Without a deadline it always completes.
    renderTile(L, tx, ty, deadline) {
      const S = this.S, P = S + 2, inv = 1 / L, buf = this.buf, key = this.key(L, tx, ty);
      const X0 = tx * S * inv - inv, Y0 = ty * S * inv - inv;
      const ter = this.ter, N = this.w.cfg.N, h = ter.h, NV = ter.NV, r = ter.res, sea = ter.sea, zMax = ter.zMax;
      let i0 = 0;
      if (this.partial && this.partial.key === key) i0 = this.partial.i; else { buf.fill(0); this.partial = null; }
      const dv0 = inv / HH, out = this._px || (this._px = new Float32Array(3));
      for (let i = i0; i < P; i++) {
        if (deadline !== undefined && (i & 7) === 0 && i > i0 && performance.now() > deadline) { this.partial = { key, i }; return null; }
        const X = X0 + (i + 0.5) * inv, u = X / HW, au = Math.abs(u);
        if (au >= N) continue;
        const vmin = au, vmax = 2 * N - au, Ybot = Y0 + P * inv;
        let v = Math.min(vmax, (Ybot + (zMax + 0.5) * ZS) / HH);
        let ymin = P;
        const hAt = (x, y) => {
          let fx = x * r, fy = y * r; if (fx < 0) fx = 0; if (fy < 0) fy = 0; if (fx > NV - 1.001) fx = NV - 1.001; if (fy > NV - 1.001) fy = NV - 1.001;
          const ix = fx | 0, iy = fy | 0, ttx = fx - ix, tty = fy - iy, k = iy * NV + ix;
          const a = h[k], b = h[k + 1], c = h[k + NV], d = h[k + NV + 1];
          return a + (b - a) * ttx + (c - a) * tty + (a - b - c + d) * ttx * tty;
        };
        // diorama cross-section wall at the front edge of the slab
        if (v >= vmax - 1e-6) {
          const x = (u + vmax) / 2, y = (vmax - u) / 2, zt = hAt(x, y), zs = Math.max(zt, sea);
          const rTop = Math.floor((vmax * HH - zs * ZS - Y0) * L), rBot = Math.floor((vmax * HH - ZBASE * ZS - Y0) * L);
          const shadeF = u > 0 ? 0.62 : 0.8;
          for (let row = Math.max(0, rTop); row < Math.min(P, rBot + 1); row++) {
            const z = (vmax * HH - (Y0 + (row + 0.5) * inv)) / ZS;
            let R, G, B;
            if (z > zt) { const d = (sea - z); R = 40 - d * 4; G = 132 - d * 14; B = 168 - d * 10; const f = shadeF + 0.25; R *= f; G *= f; B *= f; }
            else {
              const dd = zt - z, band = vnoise(x * 0.8 + dd * 0.3, dd * 3.2, 5);
              if (dd < 0.12 && zt > sea) { R = 92; G = 132; B = 66; }
              else { R = 128 - dd * 6 + band * 22; G = 98 - dd * 5 + band * 16; B = 70 - dd * 3 + band * 10; if (zt < sea && dd < 0.6) { R = 196; G = 178; B = 140; } }
              R *= shadeF; G *= shadeF; B *= shadeF;
            }
            buf[row * P + i] = pack(R, G, B);
          }
          if (rTop < ymin) ymin = Math.max(0, rTop);
        }
        let prevV = v;
        for (; v >= vmin && ymin > 0; v -= dv0) {
          let x = (u + v) / 2, y = (v - u) / 2, z = hAt(x, y), zs = z > sea ? z : sea;
          let row = Math.floor((v * HH - zs * ZS - Y0) * L);
          if (row < ymin - 2 && prevV > v) {
            // steep face: refine between prevV and v so every row gets its own sample
            const k = Math.min(48, Math.ceil((ymin - row) / 1.2));
            for (let q = 1; q <= k; q++) {
              const vv = prevV - (prevV - v) * q / k, xx = (u + vv) / 2, yy = (vv - u) / 2, zz = hAt(xx, yy), zzs = zz > sea ? zz : sea;
              const rr = Math.floor((vv * HH - zzs * ZS - Y0) * L);
              if (rr < ymin) {
                const col = this.shade(xx, yy, zz, L, out);
                for (let row2 = Math.max(rr, 0); row2 < ymin && row2 < P; row2++) buf[row2 * P + i] = col;
                ymin = Math.max(0, rr); if (ymin <= 0) break;
              }
            }
          } else if (row < ymin) {
            const col = this.shade(x, y, z, L, out);
            for (let row2 = Math.max(row, 0); row2 < ymin && row2 < P; row2++) buf[row2 * P + i] = col;
            ymin = Math.max(0, row);
          }
          prevV = v;
        }
      }
      this.partial = null;
      let t = this.tiles.get(this.key(L, tx, ty));
      if (!t) { const c = document.createElement('canvas'); c.width = P; c.height = P; t = { canvas: c, L, tx, ty, used: this.frame }; this.tiles.set(this.key(L, tx, ty), t); }
      t.canvas.getContext('2d').putImageData(this.img, 0, 0);
      this.rendered++;
      return t;
    }

    // per-pixel surface colour -> packed RGBA
    shade(x, y, z, L, out) {
      const ter = this.ter, NV = ter.NV, r = ter.res, pal = this.pal;
      let fx = x * r, fy = y * r; if (fx < 0) fx = 0; if (fy < 0) fy = 0; if (fx > NV - 1.001) fx = NV - 1.001; if (fy > NV - 1.001) fy = NV - 1.001;
      const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, k = iy * NV + ix;
      const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
      const A = ter.alb, Li = ter.lit, k0 = k * 3, k1 = (k + 1) * 3, k2 = (k + NV) * 3, k3 = (k + NV + 1) * 3;
      let R = A[k0] * w00 + A[k1] * w10 + A[k2] * w01 + A[k3] * w11;
      let G = A[k0 + 1] * w00 + A[k1 + 1] * w10 + A[k2 + 1] * w01 + A[k3 + 1] * w11;
      let B = A[k0 + 2] * w00 + A[k1 + 2] * w10 + A[k2 + 2] * w01 + A[k3 + 2] * w11;
      let lr = Li[k0] * w00 + Li[k1] * w10 + Li[k2] * w01 + Li[k3] * w11;
      let lg = Li[k0 + 1] * w00 + Li[k1 + 1] * w10 + Li[k2 + 1] * w01 + Li[k3 + 1] * w11;
      let lb = Li[k0 + 2] * w00 + Li[k1 + 2] * w10 + Li[k2 + 2] * w01 + Li[k3 + 2] * w11;
      const mat = ter.mat[(tx < 0.5 ? ix : ix + 1) + (ty < 0.5 ? iy : iy + 1) * NV];
      const pw = 0.9 / (L * HW); // pixel footprint in world units (for anti-aliasing)
      const sh = this.shadowAt(x, y);
      if (z < ter.sea) {
        // ---- water: seabed seen through turquoise water ----
        const depth = ter.sea - z;
        const t1 = 1 - Math.exp(-depth * 1.25), t2 = smooth(0.9, 3.3, depth);
        let cr = R * 0.92, cg = G * 0.95, cb = B * 0.95;
        cr += (pal.shallow[0] - cr) * t1 * 0.88; cg += (pal.shallow[1] - cg) * t1 * 0.88; cb += (pal.shallow[2] - cb) * t1 * 0.88;
        const m2 = smooth(0.4, 1.6, depth) * (1 - t2);
        cr += (pal.mid[0] - cr) * m2 * 0.6; cg += (pal.mid[1] - cg) * m2 * 0.6; cb += (pal.mid[2] - cb) * m2 * 0.6;
        cr += (pal.deep[0] - cr) * t2; cg += (pal.deep[1] - cg) * t2; cb += (pal.deep[2] - cb) * t2;
        if (depth < 1.8) { const n = 1 - Math.abs(2 * vnoise(x * 1.7, y * 1.7, 401) - 1), c = n * n * n * n * (1 - depth / 1.8) * 40; cr += c; cg += c; cb += c * 0.9; }
        const wv = (vnoise(x * 0.9 + y * 0.3, y * 2.2, 402) - 0.5) * 10; cr += wv; cg += wv; cb += wv;
        const fs = 1 - sh * 0.3;
        return pack(cr * fs, cg * fs, cb * fs);
      }
      // ---- land detail ----
      let det = 1;
      if (mat === 1) { det = 0.95 + 0.07 * vnoise(x * 5, y * 5, 411) + 0.05 * (hash2((x * 40) | 0, (y * 40) | 0, 7) - 0.5); }
      else if (mat === 2 || mat === 3) {
        const n1 = vnoise(x * 3.2, y * 3.2, 412), n2 = L >= 2 ? vnoise(x * 14, y * 9, 413) : 0.5, n3 = L >= 4 ? hash2((x * 60) | 0, (y * 60) | 0, 9) : 0.5;
        det = 0.9 + 0.16 * n1 + 0.1 * (n2 - 0.5) + 0.07 * (n3 - 0.5);
        if (n1 > 0.72) { R += 10; G += 6; }
      }
      else if (mat === 4) { det = 0.82 + 0.3 * vnoise(x * 4, y * 4, 414) + 0.08 * (hash2((x * 30) | 0, (y * 30) | 0, 3) - 0.5); }
      else if (mat === 5) {
        det = 0.96 + 0.05 * vnoise(x * 2, y * 2, 415) + 0.03 * (hash2((x * 50) | 0, (y * 50) | 0, 4) - 0.5);
        const jx = Math.abs(x / 2 - Math.round(x / 2)), jy = Math.abs(y / 2 - Math.round(y / 2));
        if (Math.min(jx, jy) * 2 < pw * 1.2) det *= 0.9;
      }
      // ---- circuit surface ----
      // cheap gate: skip the segment search when this 1-unit cell's centre is clearly beyond any painted surface
      const circ = this.circ, cg = circ.cellDist[((y / circ.cell) | 0) * circ.GN + ((x / circ.cell) | 0)];
      const q = cg < this.paintR ? circ.nearest(x, y, 8, undefined, this._q || (this._q = {})) : null;
      if (q) {
        const c = this.trackColor(q, x, y, R, G, B, pw, mat);
        if (c) { R = c[0]; G = c[1]; B = c[2]; det = c[3]; }
      }
      if (this.pitAnchor && mat === 5) { const c = this.pitBoxColor(x, y, R, G, B); if (c) { R = c[0]; G = c[1]; B = c[2]; } }
      const so = 1 - sh * 0.5;
      const f = det / 255;
      return pack(R * lr * f * so * 255, G * lg * f * so * 255, B * lb * f * (1 - sh * 0.38) * 255);
    }

    trackColor(q, x, y, R, G, B, pw, mat) {
      const circ = this.circ, pal = this.pal, path = circ.paths[q.path], s = q.s, d = q.d, ad = Math.abs(d), hw = path.halfW(s);
      const tc = this._tc || (this._tc = [0, 0, 0, 1]);
      if (q.path === 0) {
        const side = d > 0 ? 1 : -1, ro = circ.runoff(s, side), kerb = circ.main.at(circ.kerb, s);
        if (ad < hw + pw) {
          // asphalt
          let cr = pal.asphalt[0], cg = pal.asphalt[1], cb = pal.asphalt[2];
          const grain = (hash2((x * 70) | 0, (y * 70) | 0, 11) - 0.5) * 0.07 + (vnoise(x * 1.3, y * 1.3, 12) - 0.5) * 0.08;
          const rl = circ.main.at(circ.racing.off, s), dl = Math.abs(d - rl), rub = Math.exp(-(dl * dl) / 0.09) * 0.16;
          let f = 1 + grain - rub;
          cr *= f; cg *= f; cb *= f;
          // white edge lines
          const e = smooth(hw - 0.1 - pw, hw - 0.1 + pw, ad) * (1 - smooth(hw - 0.035 - pw, hw - 0.035 + pw, ad));
          cr += (236 - cr) * e; cg += (236 - cg) * e; cb += (230 - cb) * e;
          // start line + grid boxes
          const ds0 = Math.abs(((s - circ.sStart) % circ.L + circ.L * 1.5) % circ.L - circ.L / 2);
          if (ds0 < 0.07 + pw) { const k = 1 - smooth(0.07 - pw, 0.07 + pw, ds0); cr += (240 - cr) * k; cg += (240 - cg) * k; cb += (236 - cb) * k; }
          if (ds0 > 0.07 && ds0 < 0.32 && ((s - circ.sStart) % circ.L + circ.L) % circ.L < 1) { const chk = ((Math.floor(d / 0.12) + Math.floor(s / 0.12)) & 1); if (chk) { cr = 230; cg = 230; cb = 226; } else { cr = 34; cg = 34; cb = 38; } }
          if (((circ.sStart - s) % circ.L + circ.L) % circ.L < this.gridSpan) for (const g of circ.grid) {
            const gs = ((s - g.s) % circ.L + circ.L * 1.5) % circ.L - circ.L / 2;
            if (gs > -0.04 && gs < 0.04 + pw && Math.abs(d - g.d) < 0.26) { cr = 232; cg = 232; cb = 228; }
            if (gs > -0.45 && gs < 0.04 && Math.abs(Math.abs(d - g.d) - 0.26) < 0.025 + pw) { cr = 232; cg = 232; cb = 228; }
          }
          const t = 1 - smooth(hw - pw, hw + pw, ad);
          if (t < 1) { const kr = this.verge(s, ad, hw, ro, kerb, side, R, G, B, x, y, pw); cr = kr[0] + (cr - kr[0]) * t; cg = kr[1] + (cg - kr[1]) * t; cb = kr[2] + (cb - kr[2]) * t; }
          tc[0] = cr; tc[1] = cg; tc[2] = cb; tc[3] = 1; return tc;
        }
        if (ad < hw + ro + 0.6) { const v = this.verge(s, ad, hw, ro, kerb, side, R, G, B, x, y, pw); tc[0] = v[0]; tc[1] = v[1]; tc[2] = v[2]; tc[3] = v[3]; return tc; }
        return null;
      }
      // pit lane
      if (ad < hw + 0.12 + pw) {
        let cr = pal.pitAsphalt[0], cg = pal.pitAsphalt[1], cb = pal.pitAsphalt[2];
        const f = 1 + (hash2((x * 70) | 0, (y * 70) | 0, 13) - 0.5) * 0.06; cr *= f; cg *= f; cb *= f;
        const e = smooth(hw - 0.08 - pw, hw - 0.08 + pw, ad) * (1 - smooth(hw - 0.02 - pw, hw - 0.02 + pw, ad));
        cr += (236 - cr) * e; cg += (236 - cg) * e; cb += (230 - cb) * e;
        const t = 1 - smooth(hw + 0.12 - pw, hw + 0.12 + pw, ad);
        tc[0] = R + (cr - R) * t; tc[1] = G + (cg - G) * t; tc[2] = B + (cb - B) * t; tc[3] = 1; return tc;
      }
      return null;
    }
    verge(s, ad, hw, ro, kerb, side, R, G, B, x, y, pw) {
      const pal = this.pal, circ = this.circ, o = this._vg || (this._vg = [0, 0, 0, 1]);
      const e = ad - hw;
      if (kerb > 0.25 && e < 0.34) {
        const stripe = Math.floor(s / 0.42) & 1, c = stripe ? pal.kerbA : pal.kerbB, bev = 1 - 0.18 * smooth(0.2, 0.34, e);
        o[0] = c[0] * bev; o[1] = c[1] * bev; o[2] = c[2] * bev; o[3] = 1; return o;
      }
      const grav = circ.main.at(side > 0 ? circ.gravelL : circ.gravelR, s);
      if (grav > 0.35 && e > 0.55 && e < ro - 0.15) {
        const n = 0.92 + 0.12 * vnoise(x * 6, y * 6, 21) + 0.08 * (hash2((x * 45) | 0, (y * 45) | 0, 22) - 0.5);
        o[0] = pal.gravel[0]; o[1] = pal.gravel[1]; o[2] = pal.gravel[2]; o[3] = n; return o;
      }
      if (e < 0.55 && kerb > 0.25) { o[0] = pal.asphalt[0] * 1.08; o[1] = pal.asphalt[1] * 1.08; o[2] = pal.asphalt[2] * 1.08; o[3] = 1; return o; }
      // mown verge stripes
      const st = (Math.floor(s / 2.2) & 1) ? 1.05 : 0.96, n = 0.94 + 0.1 * vnoise(x * 4, y * 4, 23);
      o[0] = R; o[1] = G; o[2] = B; o[3] = st * n; return o;
    }
    pitBoxColor(x, y, R, G, B) {
      const A = this.pitAnchor, F = A.F, dx = x - F.ox, dy = y - F.oy;
      const lx = dx * F.ax + dy * F.ay, ly = dx * F.bx + dy * F.by;
      if (ly > -0.05 || ly < -1.25) return null;
      const nb = EGP.teams.length, bw = (A.len - 2) / nb, k = Math.floor((lx + A.len / 2 - 1) / bw);
      if (k < 0 || k >= nb) return null;
      const a = -A.len / 2 + 1 + k * bw, ex = Math.min(lx - a, a + bw - lx), ey = Math.min(ly + 1.25, -0.05 - ly);
      const t = EGP.teams[k].rgb1;
      if (ex < 0.06 || ey < 0.05) return [t[0] * 0.9 + 20, t[1] * 0.9 + 20, t[2] * 0.9 + 20];
      if (ex > 0.25 && ey > 0.2) return [R * 0.9, G * 0.9, B * 0.9];
      return null;
    }
  }
  function pack(r, g, b) {
    r = r < 0 ? 0 : r > 255 ? 255 : r | 0; g = g < 0 ? 0 : g > 255 ? 255 : g | 0; b = b < 0 ? 0 : b > 255 ? 255 : b | 0;
    return (255 << 24 | b << 16 | g << 8 | r) >>> 0;
  }
  EGP.TerrainRenderer = TerrainRenderer;
  EGP.TerrainRenderer.LEVELS = LEVELS;
})(globalThis.EGP);
