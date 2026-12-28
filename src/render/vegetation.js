'use strict';
/* Procedural vegetation painters. Shapes are generated in 3D (world units) and projected with the same
 * isometric projection as everything else, so lighting and proportions stay consistent. Rendered once per
 * (kind, variant, LOD level) into a sprite cache; shadows are stamped from the same 3D geometry. */
(function (EGP) {
  const { HW, HH, ZS, K, LIGHT } = EGP.proj;
  const { RNG } = EGP.math;
  const VEG = EGP.VEG;
  const PX = (x, y) => (x - y) * HW, PY = (x, y, z) => (x + y) * HH - z * ZS;
  const lightAz = Math.atan2(LIGHT[1], LIGHT[0]);
  const rgb = (c, f) => `rgb(${Math.max(0, Math.min(255, c[0] * f)) | 0},${Math.max(0, Math.min(255, c[1] * f)) | 0},${Math.max(0, Math.min(255, c[2] * f)) | 0})`;

  const cache = new Map();
  function paramsPalm(v) {
    const r = new RNG(9001 + v * 97);
    const H = VEG.palm.H * (0.72 + r.next() * 0.42), la = r.next() * Math.PI * 2, lean = 0.1 + r.next() * 0.7;
    const n = 9 + r.int(4), fr = [];
    for (let j = 0; j < n; j++) fr.push({ a: j / n * Math.PI * 2 + (r.next() - 0.5) * 0.5, L: 1.3 + r.next() * 0.45, up: 0.3 + r.next() * 0.55, dead: r.next() < 0.1 });
    return { H, lx: Math.cos(la) * lean, ly: Math.sin(la) * lean, fr, nuts: 3 + r.int(3), hue: r.next() };
  }
  function paramsBroad(v) {
    const r = new RNG(7001 + v * 131), type = v % 4; // 0 rain tree, 1 frangipani, 2 flame tree, 3 dark forest tree
    const R = VEG.broadleaf.R * (0.85 + r.next() * 0.3), zc = 2.05 + r.next() * 0.45, puffs = [];
    const n = 20 + r.int(10);
    for (let i = 0; i < n; i++) {
      const a = r.next() * Math.PI * 2, d = Math.sqrt(r.next()) * R * 0.78, zz = zc + (r.next() - 0.35) * 1.1 * (1 - d / R * 0.5);
      puffs.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, z: zz, r: 0.42 + r.next() * 0.32 });
    }
    const base = [[58, 112, 48], [92, 142, 66], [62, 116, 52], [42, 92, 44]][type];
    const flower = [null, [252, 246, 232], [236, 82, 40], null][type];
    const br = []; for (let i = 0; i < 3; i++) br.push({ a: r.next() * Math.PI * 2, l: 0.4 + r.next() * 0.4 });
    return { R, zc, puffs, base, flower, br, type };
  }
  function paramsBush(v) {
    const r = new RNG(5001 + v * 71), type = v % 4, puffs = [];
    const n = 6 + r.int(5);
    for (let i = 0; i < n; i++) { const a = r.next() * 6.283, d = r.next() * 0.38; puffs.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, z: 0.25 + r.next() * 0.3, r: 0.18 + r.next() * 0.14 }); }
    const base = [[70, 126, 54], [60, 112, 50], [84, 134, 60], [96, 120, 52]][type];
    const flower = [[226, 40, 48], [214, 60, 160], null, [250, 200, 60]][type];
    return { puffs, base, flower, type };
  }

  // ---------- painters (draw in world-px with origin at ground anchor) ----------
  function paintPalm(g, v) {
    const p = paramsPalm(v), top = [p.lx, p.ly, p.H];
    const tX = PX(p.lx, p.ly), tY = PY(p.lx, p.ly, p.H);
    // ---- trunk: curved, tapered, ringed ----
    const steps = 18, cX = tX * 0.15, cY = tY * 0.6;
    const pts = []; for (let i = 0; i <= steps; i++) { const t = i / steps, b = 2 * (1 - t) * t, c = t * t; pts.push([b * cX + c * tX, b * cY + c * tY, t]); }
    const wAt = t => (0.13 - 0.045 * t) * HW;
    const edge = (k) => { g.beginPath(); pts.forEach(([x, y, t], i) => i ? g.lineTo(x + wAt(t) * k, y) : g.moveTo(x + wAt(t) * k, y)); };
    g.beginPath();
    pts.forEach(([x, y, t], i) => i ? g.lineTo(x - wAt(t), y) : g.moveTo(x - wAt(t), y));
    for (let i = pts.length - 1; i >= 0; i--) g.lineTo(pts[i][0] + wAt(pts[i][2]), pts[i][1]);
    g.closePath(); g.fillStyle = '#9a8468'; g.fill();
    edge(-0.45); g.lineWidth = 0.55; g.strokeStyle = 'rgba(232,214,178,0.8)'; g.stroke();
    edge(0.55); g.lineWidth = 0.7; g.strokeStyle = 'rgba(70,54,40,0.55)'; g.stroke();
    g.strokeStyle = 'rgba(78,60,44,0.45)'; g.lineWidth = 0.28;
    for (let i = 1; i < pts.length - 1; i++) { const [x, y, t] = pts[i]; g.beginPath(); g.moveTo(x - wAt(t), y - 0.25); g.lineTo(x + wAt(t), y + 0.25); g.stroke(); }
    // ---- fronds (3D, V-section leaf blades with leaflets), back to front ----
    const fr = p.fr.map(f => {
      const ca = Math.cos(f.a), sa = Math.sin(f.a), P3 = [];
      const droop = f.dead ? 1.6 : 0.95 + f.up * 0.4;
      for (let i = 0; i <= 12; i++) { const t = i / 12, d = f.L * t; P3.push([top[0] + ca * d, top[1] + sa * d, top[2] + f.L * (f.up * 0.9 * t - droop * t * t)]); }
      const tip = P3[12]; return { f, ca, sa, P3, depth: tip[0] + tip[1] + K * tip[2] };
    }).sort((a, b) => a.depth - b.depth);
    for (const F of fr) {
      const f = F.f, px = -F.sa, py = F.ca;                 // horizontal perpendicular to the frond
      const lit = Math.cos(f.a - lightAz), base = f.dead ? [156, 124, 72] : [70 + p.hue * 26, 128 + p.hue * 22, 50 + p.hue * 8];
      const sideLit = (s) => (s * (px * LIGHT[0] + py * LIGHT[1]) > 0 ? 1.16 : 0.84) * (0.86 + 0.2 * lit);
      for (const s of [-1, 1]) {
        // one half-blade: rachis -> serrated drooping edge
        const L = [], R = [];
        for (let i = 0; i <= 12; i++) {
          const t = i / 12, q = F.P3[i], w = 0.36 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05)), 0.8) * f.L / 1.5;
          const ex = q[0] + px * s * w + F.ca * w * 0.25, ey = q[1] + py * s * w + F.sa * w * 0.25, ez = q[2] - w * 0.55;
          R.push([PX(q[0], q[1]), PY(q[0], q[1], q[2])]); L.push([PX(ex, ey), PY(ex, ey, ez)]);
        }
        g.fillStyle = rgb(base, sideLit(s));
        g.beginPath(); R.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
        for (let i = L.length - 1; i >= 0; i--) { const [x, y] = L[i]; g.lineTo(x, y); if (i > 0 && i < L.length - 1) { const m = R[i]; g.lineTo(x + (m[0] - x) * 0.35, y + (m[1] - y) * 0.35); } }
        g.closePath(); g.fill();
        // leaflet separations
        g.strokeStyle = rgb(base, sideLit(s) * 0.68); g.lineWidth = 0.28;
        g.beginPath(); for (let i = 1; i < 12; i++) { g.moveTo(R[i][0], R[i][1]); g.lineTo(L[i][0], L[i][1]); } g.stroke();
      }
      g.strokeStyle = rgb(base, 1.25); g.lineWidth = 0.4;
      g.beginPath(); F.P3.forEach((q, i) => { const x = PX(q[0], q[1]), y = PY(q[0], q[1], q[2]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
    }
    for (let i = 0; i < p.nuts; i++) { const a = i / p.nuts * 6.283; g.fillStyle = i % 2 ? '#7a6630' : '#8a8a3a'; g.beginPath(); g.arc(tX + Math.cos(a) * 1.0, tY + 1.4 + Math.sin(a) * 0.5, 0.75, 0, 6.283); g.fill(); }
  }
  function puffShade(g, x, y, rr, col, k) {
    const lx = x - rr * 0.38, ly = y - rr * 0.42;
    const gr = g.createRadialGradient(lx, ly, rr * 0.1, x, y, rr * 1.05);
    gr.addColorStop(0, rgb(col, 1.32 * k)); gr.addColorStop(0.55, rgb(col, 1.0 * k)); gr.addColorStop(1, rgb(col, 0.62 * k));
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, 6.283); g.fill();
  }
  function paintBroad(g, v) {
    const p = paramsBroad(v), r = new RNG(v * 13 + 5);
    // trunk & branches
    g.strokeStyle = '#6b5440'; g.lineCap = 'round'; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0.3, PY(0, 0, p.zc - 0.6)); g.stroke();
    g.lineWidth = 1.1;
    for (const b of p.br) { const ex = Math.cos(b.a) * b.l, ey = Math.sin(b.a) * b.l; g.beginPath(); g.moveTo(0.3, PY(0, 0, p.zc - 0.9)); g.lineTo(PX(ex, ey), PY(ex, ey, p.zc - 0.2)); g.stroke(); }
    const pf = p.puffs.slice().sort((a, b) => (a.x + a.y + K * a.z) - (b.x + b.y + K * b.z));
    for (const q of pf) {
      const X = PX(q.x, q.y), Y = PY(q.x, q.y, q.z), rr = q.r * HW * 1.05;
      const k = 0.78 + 0.32 * ((q.x * LIGHT[0] + q.y * LIGHT[1]) / p.R + (q.z - p.zc) * 0.5 + 0.6);
      puffShade(g, X, Y, rr, p.base, Math.min(1.12, k));
      // leafy fringe
      for (let i = 0; i < 7; i++) {
        const a = r.next() * 6.283, d = rr * (0.7 + r.next() * 0.35), lit = Math.cos(a - Math.PI * 1.25) > 0;
        g.fillStyle = rgb(p.base, lit ? 1.35 * k : 0.8 * k);
        g.beginPath(); g.ellipse(X + Math.cos(a) * d, Y + Math.sin(a) * d * 0.9, 1.0, 0.7, a, 0, 6.283); g.fill();
      }
      if (p.flower) for (let i = 0; i < 4; i++) {
        const a = r.next() * 6.283, d = rr * r.next() * 0.9;
        if (Math.sin(a) > 0.4) continue;
        g.fillStyle = rgb(p.flower, 0.9 + r.next() * 0.2); g.beginPath(); g.arc(X + Math.cos(a) * d, Y + Math.sin(a) * d, 0.75, 0, 6.283); g.fill();
      }
    }
  }
  function paintBush(g, v) {
    const p = paramsBush(v), r = new RNG(v * 17 + 3);
    if (p.type === 2) { // fern / spiky plant
      for (let i = 0; i < 16; i++) {
        const a = i / 16 * 6.283 + r.next() * 0.3, L = 0.45 + r.next() * 0.25, ex = Math.cos(a) * L, ey = Math.sin(a) * L;
        g.strokeStyle = rgb(p.base, Math.cos(a - lightAz) > 0 ? 1.25 : 0.85); g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(0, PY(0, 0, 0.1)); g.quadraticCurveTo(PX(ex * 0.5, ey * 0.5), PY(ex * 0.5, ey * 0.5, 0.75), PX(ex, ey), PY(ex, ey, 0.3)); g.stroke();
      }
      return;
    }
    const pf = p.puffs.slice().sort((a, b) => (a.x + a.y + K * a.z) - (b.x + b.y + K * b.z));
    for (const q of pf) {
      const X = PX(q.x, q.y), Y = PY(q.x, q.y, q.z), rr = q.r * HW * 1.1;
      puffShade(g, X, Y, rr, p.base, 0.95 + 0.1 * (q.z - 0.3));
      if (p.flower) for (let i = 0; i < 3; i++) { const a = r.next() * 6.283; if (Math.sin(a) > 0.3) continue; g.fillStyle = rgb(p.flower, 1); g.beginPath(); g.arc(X + Math.cos(a) * rr * 0.6, Y + Math.sin(a) * rr * 0.6, 0.65, 0, 6.283); g.fill(); }
    }
  }
  function paintRock(g, v) {
    const r = new RNG(v * 23 + 1), n = 7, pts = [];
    for (let i = 0; i < n; i++) { const a = i / n * 6.283, d = 0.32 + r.next() * 0.14; pts.push([Math.cos(a) * d, Math.sin(a) * d]); }
    const H = 0.28 + r.next() * 0.16, base = [128 + r.next() * 20, 120 + r.next() * 16, 108 + r.next() * 12];
    // simple faceted boulder: top polygon + side skirt
    g.fillStyle = rgb(base, 0.7);
    g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(PX(x, y), PY(x, y, 0)) : g.moveTo(PX(x, y), PY(x, y, 0))); g.closePath(); g.fill();
    for (let i = 0; i < n; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % n], nx = (ay + by) / 2, ny = -(ax + bx) / 2;
      const f = 0.65 + 0.45 * Math.max(0, (-(ay - by) * LIGHT[1] - (bx - ax) * 0) + 0.5 * (((ax + bx) / 2) * LIGHT[0] + ((ay + by) / 2) * LIGHT[1]) / 0.35);
      g.fillStyle = rgb(base, Math.min(1.25, f));
      g.beginPath(); g.moveTo(PX(ax, ay), PY(ax, ay, 0)); g.lineTo(PX(bx, by), PY(bx, by, 0)); g.lineTo(PX(bx * 0.6, by * 0.6), PY(bx * 0.6, by * 0.6, H)); g.lineTo(PX(ax * 0.6, ay * 0.6), PY(ax * 0.6, ay * 0.6, H)); g.closePath(); g.fill();
    }
    g.fillStyle = rgb(base, 1.25); g.beginPath(); pts.forEach(([x, y], i) => { x *= 0.6; y *= 0.6; i ? g.lineTo(PX(x, y), PY(x, y, H)) : g.moveTo(PX(x, y), PY(x, y, H)); }); g.closePath(); g.fill();
  }
  const PAINT = { palm: paintPalm, broadleaf: paintBroad, bush: paintBush, rock: paintRock };

  function extent(kind) { const v = VEG[kind], R = v.R, w = R * HW * 1.45 + 3; return { w, top: (v.H + R * 0.55) * ZS + 3, bot: R * HH * 0.9 + 2 }; }
  function sprite(kind, variant, level) {
    const key = kind + ':' + variant + ':' + level; let s = cache.get(key); if (s) return s;
    const ex = extent(kind), c = document.createElement('canvas');
    c.width = Math.ceil(ex.w * 2 * level); c.height = Math.ceil((ex.top + ex.bot) * level);
    const g = c.getContext('2d'); g.scale(level, level); g.translate(ex.w, ex.top); g.lineCap = 'round';
    PAINT[kind](g, variant);
    s = { c, ex }; cache.set(key, s); return s;
  }
  // draw one vegetation entity (ctx is in world-px space). sway: shear amount (world px per world px height)
  function draw(ctx, e, level, sway) {
    const s = sprite(e.kind, e.variant, level), ex = s.ex, sc = e.scale;
    const X = PX(e.x, e.y), Y = PY(e.x, e.y, e.z);
    if (sway) { ctx.save(); ctx.transform(1, 0, -sway, 1, sway * Y, 0); }
    ctx.drawImage(s.c, X - ex.w * sc, Y - ex.top * sc, ex.w * 2 * sc, (ex.top + ex.bot) * sc);
    if (sway) ctx.restore();
  }
  // stamp a soft top-down shadow (world units) on the shadow-mask canvas
  function stampShadow(g, e, so) {
    const sc = e.scale, x = e.x, y = e.y;
    g.save(); g.translate(x, y); g.scale(sc, sc);
    if (e.kind === 'palm') {
      const p = paramsPalm(e.variant), cx = p.lx + so[0] * p.H, cy = p.ly + so[1] * p.H;
      g.lineCap = 'round'; g.lineWidth = 0.22; g.beginPath(); g.moveTo(0, 0); g.lineTo(cx, cy); g.stroke();
      g.lineWidth = 0.32;
      for (const f of p.fr) { const ex = cx + Math.cos(f.a) * f.L * 0.95 + so[0] * (-0.5), ey = cy + Math.sin(f.a) * f.L * 0.95 + so[1] * (-0.5); g.beginPath(); g.moveTo(cx, cy); g.lineTo(ex, ey); g.stroke(); }
    } else if (e.kind === 'broadleaf') {
      const p = paramsBroad(e.variant);
      g.lineWidth = 0.3; g.beginPath(); g.moveTo(0, 0); g.lineTo(so[0] * p.zc, so[1] * p.zc); g.stroke();
      for (const q of p.puffs) { g.beginPath(); g.arc(q.x + so[0] * q.z, q.y + so[1] * q.z, q.r * 0.95, 0, 6.283); g.fill(); }
    } else if (e.kind === 'bush') {
      g.beginPath(); g.ellipse(so[0] * 0.3, so[1] * 0.3, 0.55, 0.5, 0, 0, 6.283); g.fill();
    } else { g.beginPath(); g.ellipse(so[0] * 0.15, so[1] * 0.15, 0.4, 0.36, 0, 0, 6.283); g.fill(); }
    g.restore();
  }
  EGP.vegetation = { draw, sprite, stampShadow, cache, paramsPalm, paramsBroad };
})(globalThis.EGP);
