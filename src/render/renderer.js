'use strict';
/* Frame composition. Layers: backdrop -> terrain tiles -> animated water -> depth-sorted world objects
 * (vegetation, structure pieces, terrain occluder cells, cars) -> atmosphere -> optional debug/presentation.
 * Simulation state is read-only here; nothing in this file can influence race results. */
(function (EGP) {
  const { HW, HH, ZS, K, LIGHT, VIEW, HALF } = EGP.proj;
  const { RNG, fract, vnoise, smooth } = EGP.math;
  const PX = (x, y) => (x - y) * HW, PY = (x, y, z) => (x + y) * HH - z * ZS;

  // ---------------- textures ----------------
  const SPONSORS = [['ELEMENTAL GRAND PRIX', '#0e2a47', '#ffd25a'], ['NIMBUS AIR', '#f4f4f0', '#1d4e89'], ['HELIX FUEL', '#c8102e', '#ffffff'], ['CORALINE', '#16a3a3', '#ffffff'],
    ['SOLARA', '#ffcc33', '#222222'], ['KAIRO TEL', '#3b1f6b', '#f2e9ff'], ['TERRA TYRES', '#1b1b1b', '#f5c400'], ['ORBITA', '#ffffff', '#e2552b'], ['AQUAVIVA', '#0b3d91', '#7ff0e8'], ['VOLTIQ', '#111111', '#a6e22e'], ['MERIDIAN', '#d9d4c7', '#2b2b2b'], ['ISLAND BREW', '#6b4226', '#ffe9c2']];
  class Textures {
    constructor() { this.c = new Map(); }
    get(t) {
      const key = t.name + (t.idx !== undefined ? ':' + (t.idx % SPONSORS.length) : '');
      let c = this.c.get(key); if (c) return c;
      c = this.make(t.name, t.idx || 0); this.c.set(key, c); return c;
    }
    make(name, idx) {
      const c = document.createElement('canvas'), g = c.getContext('2d'), r = new RNG(name.length * 31 + idx * 7 + 1);
      if (name === 'crowd') {
        c.width = 64; c.height = 64; g.fillStyle = '#5a6270'; g.fillRect(0, 0, 64, 64);
        const shirts = ['#e04848', '#f2f2f2', '#2f6fd1', '#f6c540', '#43b06a', '#ff8a3d', '#8a4fd8', '#1b1b1b', '#35d0ff', '#c8102e'];
        for (let y = 2; y < 64; y += 6) for (let x = 1; x < 64; x += 3) {
          if (r.next() < 0.12) continue;
          g.fillStyle = shirts[r.int(shirts.length)]; g.fillRect(x + (r.next() - 0.5), y + 1.5, 2.2, 2.6);
          g.fillStyle = ['#f1c9a5', '#c99a6e', '#8d5a3b', '#5c3a26'][r.int(4)]; g.fillRect(x + 0.3, y, 1.6, 1.6);
        }
      } else if (name === 'windows') {
        c.width = 32; c.height = 32; g.fillStyle = '#efece4'; g.fillRect(0, 0, 32, 32);
        g.fillStyle = '#3f6d8a'; g.fillRect(5, 6, 9, 13); g.fillRect(18, 6, 9, 13);
        g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(5, 6, 3, 13); g.fillRect(18, 6, 3, 13);
        g.fillStyle = '#d8d2c4'; g.fillRect(4, 19, 11, 2); g.fillRect(17, 19, 11, 2);
      } else if (name === 'banner' || name === 'gantry' || name === 'tower') {
        const sp = name === 'gantry' ? ['ELEMENTAL GP', '#15181e', '#ffffff'] : name === 'tower' ? ['RACE CONTROL', '#1a2430', '#9fe0ff'] : SPONSORS[idx % SPONSORS.length];
        c.width = 320; c.height = 48; g.fillStyle = sp[1]; g.fillRect(0, 0, 320, 48);
        g.fillStyle = sp[2]; g.font = 'bold 30px system-ui, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(sp[0], 160, 25, 300);
        if (name === 'gantry') for (let i = 0; i < 6; i++) { g.fillStyle = i % 2 ? '#fff' : '#000'; g.fillRect(i * 6, 0, 6, 6); g.fillRect(314 - i * 6, 42, 6, 6); }
      } else if (name === 'ribs') {
        c.width = 16; c.height = 16; g.fillStyle = 'rgba(255,255,255,0.0)'; g.fillRect(0, 0, 16, 16);
        for (let x = 0; x < 16; x += 4) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, 0, 1.5, 16); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + 2, 0, 1, 16); }
      } else if (name === 'portholes') {
        c.width = 16; c.height = 16; g.fillStyle = 'rgba(0,0,0,0)'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#26384a'; g.fillRect(2, 5, 8, 5);
      }
      return c;
    }
  }

  // ---------------- structure piece drawing ----------------
  function faceColor(col, n, spec, light) {
    const d = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]), sky = 0.78 + 0.22 * n[2];
    const k = (0.52 * sky + 0.6 * d) * light;
    let s = 0; if (spec) s = Math.pow(Math.max(0, n[0] * HALF[0] + n[1] * HALF[1] + n[2] * HALF[2]), 24) * spec * 200;
    return `rgb(${Math.min(255, col[0] * k + s) | 0},${Math.min(255, col[1] * k + s) | 0},${Math.min(255, col[2] * k + s) | 0})`;
  }
  function drawMesh(g, mesh, tex, emit) {
    const prims = mesh.prims.slice().sort((a, b) => (a.c[0] + a.c[1] + K * a.c[2]) - (b.c[0] + b.c[1] + K * b.c[2]));
    for (const p of prims) {
      for (const f of p.faces) {
        if (f.line) {
          const a = f.pts[0], b = f.pts[1]; g.strokeStyle = faceColor(f.col, [0, 0.3, 0.95], 0, 1); g.lineWidth = Math.max(0.35, f.w * HW);
          g.beginPath(); g.moveTo(PX(a[0], a[1]), PY(a[0], a[1], a[2])); g.lineTo(PX(b[0], b[1]), PY(b[0], b[1], b[2])); g.stroke(); continue;
        }
        let n = f.n, vis = n[0] * VIEW[0] + n[1] * VIEW[1] + n[2] * VIEW[2];
        if (vis < 0) { if (!f.two) continue; n = [-n[0], -n[1], -n[2]]; }
        let col = f.col; if (f.emit && emit && emit[f.emit]) col = emit[f.emit];
        const pts = f.pts.map(q => [PX(q[0], q[1]), PY(q[0], q[1], q[2])]);
        g.globalAlpha = f.alpha || 1;
        g.fillStyle = faceColor(col, n, p.spec || f.spec, 1);
        g.beginPath(); pts.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.closePath(); g.fill();
        g.strokeStyle = g.fillStyle; g.lineWidth = 0.25; g.stroke();
        if (f.tex && tex) applyTex(g, f, pts, tex, n);
        g.globalAlpha = 1;
      }
    }
  }
  function applyTex(g, f, pts, tex, n) {
    const t = f.tex, img = tex.get(t); if (!img) return;
    let o = pts[3] || pts[0], pu = pts[2], pv = pts[0], wu = f.pts[2], wo = f.pts[3] || f.pts[0], wv = f.pts[0];
    if (pts.length === 4 && pu[0] < o[0] - 0.01 && t.fit) { o = pts[2]; pu = pts[3]; pv = pts[1]; wo = f.pts[2]; wu = f.pts[3]; wv = f.pts[1]; }
    const ux = pu[0] - o[0], uy = pu[1] - o[1], vx = pv[0] - o[0], vy = pv[1] - o[1];
    let a, b, c, d;
    if (t.fit) { a = ux / img.width; b = uy / img.width; c = vx / img.height; d = vy / img.height; }
    else {
      const lu = Math.hypot(wu[0] - wo[0], wu[1] - wo[1], wu[2] - wo[2]) * t.ppu, lv = Math.hypot(wv[0] - wo[0], wv[1] - wo[1], wv[2] - wo[2]) * t.ppu;
      a = ux / lu; b = uy / lu; c = vx / lv; d = vy / lv;
    }
    const pat = g.createPattern(img, t.fit ? 'no-repeat' : 'repeat'); if (!pat) return;
    pat.setTransform(new DOMMatrix([a, b, c, d, o[0], o[1]]));
    const sh = Math.max(0.55, Math.min(1.1, 0.52 * (0.78 + 0.22 * n[2]) + 0.6 * Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2])));
    g.save(); g.globalAlpha = 0.95; g.fillStyle = pat;
    g.beginPath(); pts.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.closePath(); g.fill();
    if (sh < 1) { g.globalAlpha = (1 - sh) * 0.9; g.fillStyle = '#0c1420'; g.fill(); }
    g.restore();
  }

  class Renderer {
    constructor(world, canvas, opts) {
      opts = opts || {};
      this.w = world; this.cv = canvas; this.ctx = canvas.getContext('2d');
      this.ter = new EGP.TerrainRenderer(world, { maxLevel: opts.maxLevel || 16, maxTiles: opts.maxTiles });
      this.carR = new EGP.CarRenderer(); this.sorter = new EGP.depth.DepthSorter(); this.tex = new Textures();
      this.spriteCache = new Map(); this.frameN = 0; this.debug = { boxes: false, xray: false, track: false, tiles: false };
      this.stats = {};
    }
    init() {
      const t0 = performance.now();
      this.ter.buildShadowMask(this.w.statics);
      this.ter.renderAllAt(0.25);
      this.buildWater();
      this.initTime = performance.now() - t0;
    }
    // ---------------- water overlay precompute ----------------
    buildWater() {
      const ter = this.w.terrain, NV = ter.NV, r = ter.res, h = ter.h, levels = [0.04, 0.16, 0.32, 0.52, 0.78];
      const visible = (x, y) => { const rise = 2 * HH / ZS; for (let t = 0.4; t < 30; t += 0.4) { const z = t * rise; if (z > ter.zMax) return true; if (ter.heightAt(x + t, y + t) > z + 0.05) return false; } return true; };
      this.waves = levels.map(lv => {
        const segs = [];
        for (let gy = 0; gy < NV - 1; gy++) for (let gx = 0; gx < NV - 1; gx++) {
          const i = gy * NV + gx, a = -h[i] - lv, b = -h[i + 1] - lv, c = -h[i + NV + 1] - lv, d = -h[i + NV] - lv;
          const cs = (a > 0) | ((b > 0) << 1) | ((c > 0) << 2) | ((d > 0) << 3); if (cs === 0 || cs === 15) continue;
          const e = [];
          const ip = (p, q, ax, ay, bx, by) => { const t = p / (p - q); return [(ax + (bx - ax) * t) / r, (ay + (by - ay) * t) / r]; };
          if ((a > 0) !== (b > 0)) e.push(ip(a, b, gx, gy, gx + 1, gy));
          if ((b > 0) !== (c > 0)) e.push(ip(b, c, gx + 1, gy, gx + 1, gy + 1));
          if ((c > 0) !== (d > 0)) e.push(ip(c, d, gx + 1, gy + 1, gx, gy + 1));
          if ((d > 0) !== (a > 0)) e.push(ip(d, a, gx, gy + 1, gx, gy));
          for (let k = 0; k + 1 < e.length; k += 2) {
            const mx = (e[k][0] + e[k + 1][0]) / 2, my = (e[k][1] + e[k + 1][1]) / 2;
            if (!visible(mx, my)) continue;
            segs.push(PX(e[k][0], e[k][1]), PY(e[k][0], e[k][1], 0), PX(e[k + 1][0], e[k + 1][1]), PY(e[k + 1][0], e[k + 1][1], 0), mx, my);
          }
        }
        return { lv, segs: new Float32Array(segs) };
      });
      const rng = new RNG(this.w.seed + 991); this.sparkles = [];
      for (let k = 0; k < 4000 && this.sparkles.length < 900; k++) {
        const x = rng.next() * this.w.cfg.N, y = rng.next() * this.w.cfg.N; if (ter.heightAt(x, y) > -0.3 || !visible(x, y)) continue;
        this.sparkles.push([PX(x, y), PY(x, y, 0), rng.next() * 6.28, rng.next()]);
      }
    }
    drawWater(g, view, t) {
      const inView = (X, Y) => X > view.X0 - 4 && X < view.X1 + 4 && Y > view.Y0 - 4 && Y < view.Y1 + 4;
      g.lineCap = 'round';
      for (const W of this.waves) {
        const ph = fract(t * 0.16 - W.lv * 1.1), a = W.lv < 0.05 ? 0.55 + 0.2 * Math.sin(t * 1.3) : Math.pow(Math.sin(ph * Math.PI), 6) * 0.42 * (1 - W.lv * 0.6);
        if (a < 0.02) continue;
        g.strokeStyle = `rgba(250,253,250,${a.toFixed(3)})`; g.lineWidth = W.lv < 0.05 ? 1.5 : 1.0 + 0.6 * (1 - W.lv);
        g.beginPath(); const s = W.segs;
        for (let i = 0; i < s.length; i += 6) {
          if (!inView(s[i], s[i + 1])) continue;
          const wob = W.lv < 0.05 ? Math.sin(t * 2 + s[i + 4] * 1.7 + s[i + 5]) * 0.6 : 0;
          g.moveTo(s[i], s[i + 1] + wob); g.lineTo(s[i + 2], s[i + 3] + wob);
        }
        g.stroke();
      }
      g.fillStyle = '#ffffff';
      for (const sp of this.sparkles) {
        if (!inView(sp[0], sp[1])) continue;
        const a = Math.max(0, Math.sin(t * (1.2 + sp[3]) + sp[2])); if (a < 0.6) continue;
        g.globalAlpha = (a - 0.6) * 1.6; g.fillRect(sp[0] - 1.6, sp[1], 3.2, 0.6);
      }
      g.globalAlpha = 1;
    }

    // ---------------- structure sprite cache ----------------
    pieceSprite(e, level) {
      const sb = e.sb; let L = level; while (L > 0.25 && (sb[2] - sb[0]) * L > 2048) L /= 2;
      const key = e.sid + ':' + L; let s = this.spriteCache.get(key);
      if (s) { s.used = this.frameN; return s; }
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil((sb[2] - sb[0]) * L)); c.height = Math.max(1, Math.ceil((sb[3] - sb[1]) * L));
      const g = c.getContext('2d'); g.setTransform(L, 0, 0, L, -sb[0] * L, -sb[1] * L); g.lineJoin = 'round';
      drawMesh(g, e.mesh, this.tex, null);
      s = { c, used: this.frameN }; this.spriteCache.set(key, s);
      if (this.spriteCache.size > 900) { const arr = [...this.spriteCache.entries()].sort((a, b) => a[1].used - b[1].used); for (let i = 0; i < 200; i++) this.spriteCache.delete(arr[i][0]); }
      return s;
    }

    // ---------------- main frame ----------------
    // cam: {x,y,zoom}; cars: [{team, pose, sb, box}] already posed; opts: {time, hideCar, onlyCar, overlay, budget}
    render(cam, cars, opts) {
      opts = opts || {}; this.frameN++;
      const g = this.ctx, W = this.cv.width, H = this.cv.height, k = W / 1280, s = k * cam.zoom, t = opts.time || 0;
      const view = { X0: cam.x - W / 2 / s, X1: cam.x + W / 2 / s, Y0: cam.y - H / 2 / s, Y1: cam.y + H / 2 / s, scale: s };
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (opts.onlyCar !== undefined) { g.clearRect(0, 0, W, H); }
      else {
        const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#8fc3cf'); bg.addColorStop(1, '#3d7f95');
        g.fillStyle = bg; g.fillRect(0, 0, W, H);
      }
      g.setTransform(s, 0, 0, s, W / 2 - cam.x * s, H / 2 - cam.y * s);
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      const tT = performance.now();
      if (opts.onlyCar === undefined) {
        this.ter.draw(g, view);
        this.drawWater(g, view, t);
      }
      const tW = performance.now();
      // ---- gather drawables ----
      const items = [];
      const level = this.ter.levelFor(s), vegLevel = Math.min(8, Math.max(0.5, level));
      const carsIn = cars.filter((c, i) => opts.hideCar !== i && (opts.onlyCar === undefined || opts.onlyCar === i));
      const carBoxes = carsIn.map(c => c.sb);
      if (opts.onlyCar === undefined) {
        const minVeg = cam.zoom < 0.5;
        for (const e of this.w.statics) {
          const b = e.sb;
          if (b[2] < view.X0 || b[0] > view.X1 || b[3] < view.Y0 || b[1] > view.Y1) continue;
          if (e.kind === 'occ') { if (!carBoxes.some(cb => cb[0] < b[2] && b[0] < cb[2] && cb[1] < b[3] && b[1] < cb[3])) continue; }
          else if (minVeg && (e.kind === 'bush' || e.kind === 'rock')) continue;
          items.push(e);
        }
      }
      for (const c of carsIn) items.push(c);
      const sorted = this.sorter.sort(items, this.w.staticBehind, this.w.statics.length);
      const tS = performance.now();
      // ---- draw ----
      const swayBase = cam.zoom > 1.2 ? 1 : 0;
      for (const e of sorted) {
        if (e.dyn) { this.carR.draw(g, e.team, e.pose, cam.zoom * k); continue; }
        if (e.kind === 'struct') { const sp = this.pieceSprite(e, Math.min(16, level)); g.drawImage(sp.c, e.sb[0], e.sb[1], e.sb[2] - e.sb[0], e.sb[3] - e.sb[1]); continue; }
        if (e.kind === 'occ') { this.ter.drawClipped(g, e.sb, (c) => { c.moveTo(PX(e.cx, e.cy), PY(e.cx, e.cy, e.hs[0])); c.lineTo(PX(e.cx + 1, e.cy), PY(e.cx + 1, e.cy, e.hs[1])); c.lineTo(PX(e.cx + 1, e.cy + 1), PY(e.cx + 1, e.cy + 1, e.hs[2])); c.lineTo(PX(e.cx, e.cy + 1), PY(e.cx, e.cy + 1, e.hs[3])); c.closePath(); }); continue; }
        const sway = swayBase && (e.kind === 'palm' || e.kind === 'broadleaf') ? (Math.sin(t * 1.3 + e.x * 0.7 + e.y * 0.4) * 0.012 + Math.sin(t * 2.9 + e.x) * 0.004) * (e.kind === 'palm' ? 1.4 : 0.8) : 0;
        EGP.vegetation.draw(g, e, vegLevel, sway);
      }
      const tD = performance.now();
      if (opts.onlyCar !== undefined) return;
      this.atmosphere(g, view, t, W, H, s, cam);
      if (this.debug.boxes || this.debug.xray || this.debug.track || this.debug.tiles) this.drawDebug(g, sorted, cars, view, s, cam);
      g.setTransform(1, 0, 0, 1, 0, 0);
      this.vignette(g, W, H);
      if (opts.budget !== 0) this.ter.process(opts.budget === undefined ? 10 : opts.budget);
      this.stats = { terrain: (tW - tT).toFixed(1), sort: (tS - tW).toFixed(1), draw: (tD - tS).toFixed(1), items: sorted.length, level, tiles: this.ter.tiles.size, queue: this.ter.queue.size, dynEdges: this.sorter.lastDynEdges, sprites: this.spriteCache.size };
      this.lastSorted = sorted;
    }
    atmosphere(g, view, t, W, H, s, cam) {
      // drifting cloud shadows (world space)
      const N = this.w.cfg.N, span = N * HW * 2.4;
      for (let i = 0; i < 5; i++) {
        const X = ((i * 0.37 + t * 0.006) % 1.4 - 0.7) * span, Y = (i * 0.29 % 1) * N * HH * 2 - 120 + Math.sin(t * 0.05 + i) * 40, R = 260 + i * 60;
        if (X + R < view.X0 || X - R > view.X1 || Y + R < view.Y0 || Y - R > view.Y1) continue;
        const gr = g.createRadialGradient(X, Y, R * 0.2, X, Y, R); gr.addColorStop(0, 'rgba(14,26,40,0.13)'); gr.addColorStop(1, 'rgba(14,26,40,0)');
        g.fillStyle = gr; g.fillRect(X - R, Y - R, R * 2, R * 2);
      }
    }
    vignette(g, W, H) {
      const v = g.createRadialGradient(W / 2, H / 2, H * 0.5, W / 2, H / 2, H * 1.0);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,10,20,0.22)'); g.fillStyle = v; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'soft-light'; g.fillStyle = 'rgba(255,214,160,0.10)'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
    }
    drawDebug(g, sorted, cars, view, s, cam) {
      const wire = (b, col) => {
        const P = (x, y, z) => [PX(x, y), PY(x, y, z)], c = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
        g.strokeStyle = col; g.lineWidth = 1 / s * 1.2; g.beginPath();
        for (const z of [b.z0, b.z1]) c.forEach(([x, y], i) => { const p = P(x, y, z); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }), g.closePath();
        for (const [x, y] of c) { const a = P(x, y, b.z0), q = P(x, y, b.z1); g.moveTo(a[0], a[1]); g.lineTo(q[0], q[1]); }
        g.stroke();
      };
      if (this.debug.boxes) {
        sorted.forEach((e, i) => wire(e.box, e.dyn ? '#ff3df2' : e.kind === 'struct' ? 'rgba(255,160,40,0.8)' : e.kind === 'occ' ? 'rgba(40,240,255,0.9)' : 'rgba(80,255,120,0.55)'));
        if (cam.zoom > 2.5) { g.fillStyle = '#fff'; g.font = `${10 / s}px monospace`; sorted.forEach((e, i) => { if (e.dyn || e.kind === 'occ') g.fillText(String(i), PX((e.box.x0 + e.box.x1) / 2, (e.box.y0 + e.box.y1) / 2), PY((e.box.x0 + e.box.x1) / 2, (e.box.y0 + e.box.y1) / 2, e.box.z1) - 2 / s); }); }
      }
      if (this.debug.xray) { g.save(); g.globalAlpha = 0.38; for (const c of cars) { if (!c.sb || c.sb[2] < view.X0 || c.sb[0] > view.X1) continue; this.carR.draw(g, c.team, c.pose, cam.zoom); g.strokeStyle = '#ff3df2'; g.lineWidth = 1.5 / s; g.strokeRect(c.sb[0], c.sb[1], c.sb[2] - c.sb[0], c.sb[3] - c.sb[1]); } g.restore(); }
      if (this.debug.track) {
        const m = this.w.circ.main, rl = this.w.circ.racing.off;
        g.lineWidth = 1.2 / s; g.strokeStyle = 'rgba(255,255,255,0.7)'; g.beginPath();
        for (let i = 0; i <= m.n; i++) { const j = i % m.n; const X = PX(m.x[j], m.y[j]), Y = PY(m.x[j], m.y[j], m.z[j]); i ? g.lineTo(X, Y) : g.moveTo(X, Y); } g.stroke();
        g.strokeStyle = 'rgba(255,220,40,0.9)'; g.beginPath();
        for (let i = 0; i <= m.n; i++) { const j = i % m.n, x = m.x[j] + m.nx[j] * rl[j], y = m.y[j] + m.ny[j] * rl[j]; const X = PX(x, y), Y = PY(x, y, m.z[j]); i ? g.lineTo(X, Y) : g.moveTo(X, Y); } g.stroke();
        const sec = this.w.circ.sectors; g.fillStyle = '#ff4060';
        sec.forEach((ss, i) => { const f = m.frame(ss, 0); g.beginPath(); g.arc(PX(f.x, f.y), PY(f.x, f.y, f.z), 4 / s, 0, 6.283); g.fill(); g.font = `${12 / s}px monospace`; g.fillText('S' + (i + 1), PX(f.x, f.y) + 6 / s, PY(f.x, f.y, f.z)); });
      }
      if (this.debug.tiles) {
        const L = this.ter.lastLevel, TS = this.ter.S / L; g.strokeStyle = 'rgba(255,0,0,0.5)'; g.lineWidth = 1 / s;
        for (let X = Math.floor(view.X0 / TS) * TS; X < view.X1; X += TS) { g.beginPath(); g.moveTo(X, view.Y0); g.lineTo(X, view.Y1); g.stroke(); }
        for (let Y = Math.floor(view.Y0 / TS) * TS; Y < view.Y1; Y += TS) { g.beginPath(); g.moveTo(view.X0, Y); g.lineTo(view.X1, Y); g.stroke(); }
      }
    }
  }
  EGP.Renderer = Renderer; EGP.Textures = Textures; EGP.drawMesh = drawMesh;
})(globalThis.EGP);
