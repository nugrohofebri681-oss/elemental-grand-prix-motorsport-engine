'use strict';
/* Circuit geometry: closed centripetal Catmull-Rom spline -> uniform arc-length samples, elevation profile
 * (smoothed terrain following + bridge decks), curvature, racing line, pit lane, sectors, grid, spatial index,
 * and geometric validation. DOM-free. */
(function (EGP) {
  const { clamp, smooth } = EGP.math;
  const DS = 0.25;

  class Path {
    constructor(xs, ys, closed, ds) {
      this.closed = closed;
      // resample to uniform arc length
      const cum = [0];
      for (let i = 1; i < xs.length; i++) cum.push(cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]));
      let total = cum[cum.length - 1];
      if (closed) total += Math.hypot(xs[0] - xs[xs.length - 1], ys[0] - ys[ys.length - 1]);
      const n = closed ? Math.max(8, Math.round(total / ds)) : Math.max(2, Math.round(total / ds) + 1);
      this.n = n; this.L = total; this.ds = closed ? total / n : total / (n - 1);
      this.x = new Float64Array(n); this.y = new Float64Array(n);
      let j = 0;
      const X = closed ? xs.concat([xs[0]]) : xs, Y = closed ? ys.concat([ys[0]]) : ys;
      const C = closed ? cum.concat([total]) : cum;
      for (let i = 0; i < n; i++) {
        const s = i * this.ds;
        while (j < C.length - 2 && C[j + 1] < s) j++;
        const t = (s - C[j]) / Math.max(1e-9, C[j + 1] - C[j]);
        this.x[i] = X[j] + (X[j + 1] - X[j]) * t; this.y[i] = Y[j] + (Y[j + 1] - Y[j]) * t;
      }
      this.computeFrames();
      this.z = new Float64Array(n); this.hw = new Float64Array(n).fill(1);
    }
    wrapI(i) { const n = this.n; return this.closed ? ((i % n) + n) % n : clamp(i, 0, n - 1); }
    wrapS(s) { return this.closed ? ((s % this.L) + this.L) % this.L : clamp(s, 0, this.L); }
    computeFrames() {
      const n = this.n; this.tx = new Float64Array(n); this.ty = new Float64Array(n);
      this.nx = new Float64Array(n); this.ny = new Float64Array(n); this.k = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const a = this.wrapI(i - 1), b = this.wrapI(i + 1);
        let tx = this.x[b] - this.x[a], ty = this.y[b] - this.y[a]; const l = Math.hypot(tx, ty) || 1;
        tx /= l; ty /= l; this.tx[i] = tx; this.ty[i] = ty; this.nx[i] = -ty; this.ny[i] = tx;
      }
      for (let i = 0; i < n; i++) {
        const a = this.wrapI(i - 2), b = this.wrapI(i + 2);
        const h1 = Math.atan2(this.ty[a], this.tx[a]), h2 = Math.atan2(this.ty[b], this.tx[b]);
        let dh = h2 - h1; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
        this.k[i] = (a === b) ? 0 : dh / (this.ds * ((this.closed ? 4 : Math.min(4, Math.abs(b - a)))));
      }
    }
    // linear sample of a per-sample array at arc length s
    at(arr, s) {
      s = this.wrapS(s); const f = s / this.ds; let i = Math.floor(f); const t = f - i;
      if (!this.closed && i >= this.n - 1) return arr[this.n - 1];
      const j = this.wrapI(i + 1); i = this.wrapI(i);
      return arr[i] + (arr[j] - arr[i]) * t;
    }
    zAt(s) { return this.at(this.z, s); }
    halfW(s) { return this.at(this.hw, s); }
    // full frame at s with lateral offset d (d > 0 = left of travel, along normal)
    frame(s, d, out) {
      out = out || {};
      s = this.wrapS(s); const f = s / this.ds; let i = Math.floor(f); const t = f - i;
      if (!this.closed && i >= this.n - 1) { i = this.n - 2; }
      const j = this.wrapI(i + 1); i = this.wrapI(i);
      const x = this.x[i] + (this.x[j] - this.x[i]) * t, y = this.y[i] + (this.y[j] - this.y[i]) * t;
      let tx = this.tx[i] + (this.tx[j] - this.tx[i]) * t, ty = this.ty[i] + (this.ty[j] - this.ty[i]) * t;
      const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      d = d || 0;
      out.x = x - ty * d; out.y = y + tx * d; out.z = this.z[i] + (this.z[j] - this.z[i]) * t;
      out.tx = tx; out.ty = ty; out.nx = -ty; out.ny = tx; out.k = this.k[i] + (this.k[j] - this.k[i]) * t;
      out.hw = this.hw[i] + (this.hw[j] - this.hw[i]) * t; out.s = s;
      return out;
    }
  }

  function catmullClosed(P, per) {
    const xs = [], ys = [], m = P.length;
    for (let i = 0; i < m; i++) {
      const p0 = P[(i - 1 + m) % m], p1 = P[i], p2 = P[(i + 1) % m], p3 = P[(i + 2) % m];
      const tj = (a, b) => Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]), 0.5) || 1e-4;
      const t0 = 0, t1 = t0 + tj(p0, p1), t2 = t1 + tj(p1, p2), t3 = t2 + tj(p2, p3);
      for (let k = 0; k < per; k++) {
        const t = t1 + (t2 - t1) * k / per;
        const A1 = lerp2(p0, p1, (t1 - t) / (t1 - t0), (t - t0) / (t1 - t0));
        const A2 = lerp2(p1, p2, (t2 - t) / (t2 - t1), (t - t1) / (t2 - t1));
        const A3 = lerp2(p2, p3, (t3 - t) / (t3 - t2), (t - t2) / (t3 - t2));
        const B1 = lerp2(A1, A2, (t2 - t) / (t2 - t0), (t - t0) / (t2 - t0));
        const B2 = lerp2(A2, A3, (t3 - t) / (t3 - t1), (t - t1) / (t3 - t1));
        const C = lerp2(B1, B2, (t2 - t) / (t2 - t1), (t - t1) / (t2 - t1));
        xs.push(C[0]); ys.push(C[1]);
      }
    }
    return [xs, ys];
  }
  const lerp2 = (a, b, wa, wb) => [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb];

  function periodicSmooth(arr, R, passes, closed, fixMask, fixVal) {
    const n = arr.length, tmp = new Float64Array(n);
    for (let p = 0; p < passes; p++) {
      for (let i = 0; i < n; i++) {
        let s = 0, c = 0;
        for (let k = -R; k <= R; k++) {
          let j = i + k; if (closed) j = ((j % n) + n) % n; else if (j < 0 || j >= n) continue;
          s += arr[j]; c++;
        }
        tmp[i] = s / c;
      }
      arr.set(tmp);
      if (fixMask) for (let i = 0; i < n; i++) if (fixMask[i]) arr[i] = fixVal[i];
    }
  }

  class Circuit {
    constructor(cfg, terrain) {
      this.cfg = cfg; const tc = cfg.track;
      const P = tc.points.map(([u, v]) => [(u + v) / 2, (v - u) / 2]);
      const [xs, ys] = catmullClosed(P, 48);
      const main = new Path(xs, ys, true, DS);
      main.hw.fill(tc.width / 2);
      this.main = main; this.L = main.L; this.n = main.n;
      // ---- elevation & bridge detection ----
      const raw = new Float64Array(main.n), bridge = new Uint8Array(main.n);
      for (let i = 0; i < main.n; i++) { raw[i] = terrain.baseHeightAt(main.x[i], main.y[i]); bridge[i] = raw[i] < -0.25 ? 1 : 0; }
      // clean bridge runs: drop tiny runs, extend abutments 1.5 units
      this.bridgeSpans = [];
      const runs = []; for (let i = 0; i < main.n; i++) if (bridge[i] && !bridge[main.wrapI(i - 1)]) { let j = i; while (bridge[main.wrapI(j + 1)] && j - i < main.n) j++; runs.push([i, j]); }
      bridge.fill(0);
      const ext = Math.round(1.6 / main.ds);
      for (const [a, b] of runs) {
        if ((b - a) * main.ds < 3) continue;
        for (let i = a - ext; i <= b + ext; i++) bridge[main.wrapI(i)] = 1;
        this.bridgeSpans.push({ s0: main.wrapS((a - ext) * main.ds), s1: main.wrapS((b + ext) * main.ds) });
      }
      this.bridge = bridge;
      const deck = tc.bridgeDeck || 1.3, target = new Float64Array(main.n), fixV = new Float64Array(main.n);
      for (let i = 0; i < main.n; i++) { target[i] = bridge[i] ? deck : Math.max(raw[i], 0.8); fixV[i] = deck; }
      periodicSmooth(target, Math.round(4 / main.ds), 5, true, bridge, fixV);
      // gradient limiter (max ~9%), bridges stay fixed
      const gmax = 0.09 * main.ds;
      for (let pass = 0; pass < 6; pass++) {
        for (let i = 1; i <= main.n; i++) { const a = main.wrapI(i - 1), b = main.wrapI(i); if (!bridge[b]) target[b] = Math.min(Math.max(target[b], target[a] - gmax), target[a] + gmax); }
        for (let i = main.n - 1; i >= 0; i--) { const a = main.wrapI(i + 1), b = main.wrapI(i); if (!bridge[b]) target[b] = Math.min(Math.max(target[b], target[a] - gmax), target[a] + gmax); }
        periodicSmooth(target, 2, 1, true, bridge, fixV);
      }
      main.z.set(target);
      // ---- start line, sectors, grid ----
      this.sStart = main.wrapS(tc.startFrac * main.L);
      this.sectors = [this.sStart, main.wrapS(this.sStart + main.L / 3), main.wrapS(this.sStart + 2 * main.L / 3)];
      this.grid = [];
      for (let k = 0; k < 10; k++) this.grid.push({ s: main.wrapS(this.sStart - 1.3 - k * 1.25), d: (k % 2 ? -0.42 : 0.42) });
      // ---- racing line ----
      this.racing = this.computeRacingLine();
      this.computeRunoff();
      // ---- pit lane (open path offset from the main track) ----
      const pc = tc.pit; this.pit = null;
      if (pc) {
        const sE = main.wrapS(pc.entry * main.L), sX = main.wrapS(pc.exit * main.L), Lz = ((sX - sE) % main.L + main.L) % main.L;
        const ramp = 13, px = [], py = [], ps = [];
        const f = {};
        for (let t = 0; t <= Lz + 1e-6; t += DS) {
          const o = pc.side * pc.offset * smooth(0, ramp, t) * smooth(Lz, Lz - ramp, t);
          main.frame(sE + t, o, f); px.push(f.x); py.push(f.y); ps.push(sE + t);
        }
        const pit = new Path(px, py, false, DS);
        for (let i = 0; i < pit.n; i++) { const ms = ps[Math.min(ps.length - 1, Math.round(i * pit.ds / DS))]; pit.z[i] = main.zAt(ms); }
        pit.hw.fill(pc.width / 2);
        pit.sE = sE; pit.sX = sX; pit.Lz = Lz; pit.side = pc.side; pit.offset = pc.offset; pit.width = pc.width; pit.ramp = ramp;
        pit.mainS = (ps2) => main.wrapS(sE + ps2 * Lz / pit.L);
        this.pit = pit;
      }
      this.paths = this.pit ? [main, this.pit] : [main];
      this.buildIndex(10);
      this.validation = this.validate(terrain);
    }

    isBridge(s) { return this.bridge[this.main.wrapI(Math.round(this.main.wrapS(s) / this.main.ds))] === 1; }

    computeRacingLine() {
      const m = this.main, n = m.n, r = new Float64Array(n), lim = m.hw[0] - 0.32, K = 10;
      const px = new Float64Array(n), py = new Float64Array(n);
      for (let it = 0; it < 500; it++) {
        for (let i = 0; i < n; i++) { px[i] = m.x[i] + m.nx[i] * r[i]; py[i] = m.y[i] + m.ny[i] * r[i]; }
        for (let i = 0; i < n; i++) {
          const a = m.wrapI(i - K), b = m.wrapI(i + K);
          const mx = (px[a] + px[b]) / 2, my = (py[a] + py[b]) / 2;
          const dd = (mx - px[i]) * m.nx[i] + (my - py[i]) * m.ny[i];
          r[i] = clamp(r[i] + dd * 0.6, -lim, lim);
        }
      }
      periodicSmooth(r, 6, 3, true);
      // curvature of the racing line itself
      const k = new Float64Array(n);
      for (let i = 0; i < n; i++) { px[i] = m.x[i] + m.nx[i] * r[i]; py[i] = m.y[i] + m.ny[i] * r[i]; }
      for (let i = 0; i < n; i++) {
        const a = m.wrapI(i - 6), b = m.wrapI(i + 6);
        const ax = px[i] - px[a], ay = py[i] - py[a], bx = px[b] - px[i], by = py[b] - py[i];
        const cr = ax * by - ay * bx, la = Math.hypot(ax, ay), lb = Math.hypot(bx, by), lc = Math.hypot(px[b] - px[a], py[b] - py[a]);
        k[i] = 2 * cr / Math.max(1e-6, la * lb * lc);
      }
      periodicSmooth(k, 3, 2, true);
      return { off: r, k };
    }

    // run-off width per side (distance from track edge to barrier), gravel flag, kerb strength
    computeRunoff() {
      const m = this.main, n = m.n;
      const roL = new Float64Array(n), roR = new Float64Array(n), kerb = new Float64Array(n), gravL = new Float64Array(n), gravR = new Float64Array(n);
      const ks = new Float64Array(m.k); periodicSmooth(ks, 8, 2, true);
      for (let i = 0; i < n; i++) {
        const a = Math.abs(ks[i]), c = smooth(0.02, 0.085, a), outsideL = ks[i] < 0 ? 1 : 0;
        roL[i] = 1.35 + (outsideL ? 3.2 * c : 0.5 * c); roR[i] = 1.35 + (outsideL ? 0.5 * c : 3.2 * c);
        gravL[i] = outsideL ? c : 0; gravR[i] = outsideL ? 0 : c;
        kerb[i] = smooth(0.018, 0.04, a);
      }
      const R = Math.round(7 / m.ds);
      periodicSmooth(roL, R, 3, true); periodicSmooth(roR, R, 3, true); periodicSmooth(gravL, R, 3, true); periodicSmooth(gravR, R, 3, true);
      periodicSmooth(kerb, Math.round(1.5 / m.ds), 2, true);
      this.runoffL = roL; this.runoffR = roR; this.gravelL = gravL; this.gravelR = gravR; this.kerb = kerb;
    }
    runoff(s, side) { return this.main.at(side > 0 ? this.runoffL : this.runoffR, s); }

    // Spatial index for nearest(): 1-unit cells. Each cell keeps, per path, only the segments that can be the nearest
    // one for SOME point in the cell (centre distance <= min centre distance + cell diagonal), capped at radius R.
    // This keeps bins tiny (~10-30 segments) so per-pixel lookups in the terrain rasteriser stay cheap.
    buildIndex(R) {
      this.cell = 1; const C = this.cell, GN = Math.ceil(this.cfg.N / C) + 1, diag = C * Math.SQRT2; this.GN = GN;
      const raw = new Array(GN * GN);
      this.paths.forEach((p, pi) => {
        const segs = p.closed ? p.n : p.n - 1, Rr = R + diag / 2;
        for (let i = 0; i < segs; i++) {
          const j = p.wrapI(i + 1);
          const x0 = Math.min(p.x[i], p.x[j]) - Rr, x1 = Math.max(p.x[i], p.x[j]) + Rr, y0 = Math.min(p.y[i], p.y[j]) - Rr, y1 = Math.max(p.y[i], p.y[j]) + Rr;
          for (let gy = Math.max(0, Math.floor(y0 / C)); gy <= Math.min(GN - 1, Math.floor(y1 / C)); gy++)
            for (let gx = Math.max(0, Math.floor(x0 / C)); gx <= Math.min(GN - 1, Math.floor(x1 / C)); gx++) {
              const b = gy * GN + gx; (raw[b] || (raw[b] = [])).push(pi * 65536 + i);
            }
        }
      });
      // flattened segment table: global id -> path, start index, origin, direction, 1/|v|^2, 1/|v|
      const base = [], nseg = this.paths.reduce((a, p) => (base.push(a), a + p.n), 0);
      const SP = this.segP = new Int32Array(nseg), SI = this.segI = new Int32Array(nseg), SA = this.segA = new Float64Array(nseg * 6);
      this.paths.forEach((p, pi) => { for (let i = 0; i < p.n; i++) {
        const g = base[pi] + i, j = p.wrapI(i + 1), vx = p.x[j] - p.x[i], vy = p.y[j] - p.y[i], l2 = vx * vx + vy * vy || 1e-12;
        SP[g] = pi; SI[g] = i; SA[g * 6] = p.x[i]; SA[g * 6 + 1] = p.y[i]; SA[g * 6 + 2] = vx; SA[g * 6 + 3] = vy; SA[g * 6 + 4] = 1 / l2; SA[g * 6 + 5] = 1 / Math.sqrt(l2);
      } });
      const segId = (k) => base[(k / 65536) | 0] + (k & 65535);
      this.bins = new Array(GN * GN); this.cellDist = new Float32Array(GN * GN).fill(1e9);
      const np = this.paths.length, dmin = new Float64Array(np);
      for (let b = 0; b < raw.length; b++) {
        const L = raw[b]; if (!L) continue;
        const cx = (b % GN + 0.5) * C, cy = (((b / GN) | 0) + 0.5) * C, ds = new Float64Array(L.length);
        dmin.fill(1e9);
        for (let q = 0; q < L.length; q++) {
          const pi = (L[q] / 65536) | 0, i = L[q] & 65535, p = this.paths[pi], j = p.wrapI(i + 1);
          const ax = p.x[i], ay = p.y[i], vx = p.x[j] - ax, vy = p.y[j] - ay;
          let t = ((cx - ax) * vx + (cy - ay) * vy) / (vx * vx + vy * vy); t = t < 0 ? 0 : t > 1 ? 1 : t;
          const d = Math.hypot(cx - ax - vx * t, cy - ay - vy * t); ds[q] = d; if (d < dmin[pi]) dmin[pi] = d;
        }
        let dm = 1e9; for (let k = 0; k < np; k++) dm = Math.min(dm, dmin[k]); this.cellDist[b] = dm;
        const keep = [];
        for (let q = 0; q < L.length; q++) { const pi = (L[q] / 65536) | 0; if (ds[q] <= Math.min(R + diag / 2, dmin[pi] + diag)) keep.push(L[q]); }
        if (keep.length) this.bins[b] = Int32Array.from(keep.map(k => segId(k)));
      }
      this.indexR = R;
    }

    // nearest point on any path within R (default index radius). Returns {path, s, d, dist} or null.
    nearest(x, y, R, onlyPath, out) {
      const C = this.cell, gx = Math.floor(x / C), gy = Math.floor(y / C);
      if (gx < 0 || gy < 0 || gx >= this.GN || gy >= this.GN) return null;
      const bin = this.bins[gy * this.GN + gx]; if (!bin) return null;
      const SA = this.segA, SP = this.segP;
      let best = R * R, bg = -1, bt = 0, bex = 0, bey = 0;
      for (let q = 0; q < bin.length; q++) {
        const g = bin[q]; if (onlyPath !== undefined && onlyPath !== SP[g]) continue;
        const o = g * 6, dx = x - SA[o], dy = y - SA[o + 1], vx = SA[o + 2], vy = SA[o + 3];
        let t = (dx * vx + dy * vy) * SA[o + 4]; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = dx - vx * t, ey = dy - vy * t, d2 = ex * ex + ey * ey;
        if (d2 < best) { best = d2; bg = g; bt = t; bex = ex; bey = ey; }
      }
      if (bg < 0) return null;
      out = out || {};
      const o = bg * 6, bp = SP[bg], bi = this.segI[bg], p = this.paths[bp];
      out.path = bp; out.s = (bi + bt) * p.ds; out.d = (bex * -SA[o + 3] + bey * SA[o + 2]) * SA[o + 5]; out.dist = Math.sqrt(best); out.i = bi;
      return out;
    }

    validate(terrain) {
      const m = this.main, issues = [];
      const closeGap = Math.hypot(m.x[0] - m.x[m.n - 1], m.y[0] - m.y[m.n - 1]);
      let minR = 1e9, minRs = 0;
      for (let i = 0; i < m.n; i++) { const r = 1 / Math.max(1e-6, Math.abs(m.k[i])); if (r < minR) { minR = r; minRs = i * m.ds; } }
      // self clearance: min distance between samples more than 25 units apart along the track
      let minClear = 1e9, sep = Math.round(25 / m.ds);
      for (let i = 0; i < m.n; i += 2) for (let j = i + sep; j < m.n; j += 2) {
        if (m.n - (j - i) < sep) continue;
        const d = Math.hypot(m.x[i] - m.x[j], m.y[i] - m.y[j]); if (d < minClear) minClear = d;
      }
      let onLand = 0, maxGrade = 0;
      for (let i = 0; i < m.n; i++) {
        if (this.bridge[i] || terrain.baseHeightAt(m.x[i], m.y[i]) > -0.25) onLand++;
        const g = Math.abs(m.z[m.wrapI(i + 1)] - m.z[i]) / m.ds; if (g > maxGrade) maxGrade = g;
      }
      const inGrid = Array.from(m.x).every((v, i) => v > 2 && v < this.cfg.N - 2 && m.y[i] > 2 && m.y[i] < this.cfg.N - 2);
      if (closeGap > m.ds * 1.5) issues.push('track not closed (gap ' + closeGap.toFixed(2) + ')');
      if (minR < 3.2) issues.push('corner radius too tight: ' + minR.toFixed(2) + ' at s=' + minRs.toFixed(1));
      if (minClear < 2 * m.hw[0] + 3) issues.push('track sections too close: ' + minClear.toFixed(2));
      if (!inGrid) issues.push('track leaves island grid');
      if (maxGrade > 0.16) issues.push('gradient too steep: ' + (maxGrade * 100).toFixed(1) + '%');
      return {
        ok: issues.length === 0, issues, length: m.L, lengthMetres: Math.round(m.L * 8), samples: m.n,
        closeGap, minRadius: minR, minClearance: minClear, onLandFraction: onLand / m.n, maxGrade,
        bridges: this.bridgeSpans.length, pitLane: !!this.pit,
      };
    }
  }

  EGP.Path = Path; EGP.Circuit = Circuit;
})(globalThis.EGP);
