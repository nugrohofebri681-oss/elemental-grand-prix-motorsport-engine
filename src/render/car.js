'use strict';
/* Master formula car — procedural 3D polygon model projected per frame (true heading, any zoom).
 * Local frame: +x forward, +y left, +z up; units = world units (car length 0.80 ≈ 6.4 m, slightly heroic scale). */
(function (EGP) {
  const { HW, HH, ZS, K, LIGHT, VIEW, HALF } = EGP.proj;
  const CARBON = [34, 35, 40], DARK = [22, 22, 26], TYRE = [30, 30, 33];
  const COMPOUND = { soft: [226, 46, 46], medium: [246, 204, 40], hard: [238, 238, 238], inter: [60, 180, 80], wet: [40, 110, 220] };

  function section(x, w, z0, z1) { // rounded cross-section (y,z) around the centreline
    const h = z1 - z0;
    return [[-w * 0.72, z0], [w * 0.72, z0], [w, z0 + h * 0.3], [w * 0.88, z0 + h * 0.78], [w * 0.42, z1], [-w * 0.42, z1], [-w * 0.88, z0 + h * 0.78], [-w, z0 + h * 0.3]].map(([y, z]) => [x, y, z]);
  }
  function loftFaces(secs, colFn, out, opts) {
    for (let s = 0; s < secs.length - 1; s++) {
      const A = secs[s], B = secs[s + 1];
      for (let i = 0; i < A.length; i++) { const j = (i + 1) % A.length; out.push({ pts: [A[i], A[j], B[j], B[i]], col: colFn(s, i), spec: opts.spec }); }
    }
    if (opts.capStart) out.push({ pts: secs[0].slice().reverse(), col: opts.capStart, spec: 0 });
    if (opts.capEnd) out.push({ pts: secs[secs.length - 1].slice(), col: opts.capEnd, spec: 0 });
  }
  function orient(part) { // outward normals relative to part centroid
    const all = []; for (const f of part.faces) for (const p of f.pts) all.push(p);
    const c = EGP.mesh.centroid(all); part.c = c;
    for (const f of part.faces) {
      if (f.line) continue;
      f.c = EGP.mesh.centroid(f.pts); let n = EGP.mesh.newell(f.pts);
      if (!f.two) { const o = [f.c[0] - c[0], f.c[1] - c[1], f.c[2] - c[2]]; if (n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0) n = [-n[0], -n[1], -n[2]]; }
      f.n = n;
    }
    return part;
  }
  const plate = (pts, col, spec) => ({ pts, col, spec: spec || 0, two: true });

  function buildModel(team, lod) {
    const c1 = team.rgb1, c2 = team.rgb2, c3 = team.rgb3, parts = [];
    // ---- monocoque, nose & engine cover ----
    const S = [
      [0.395, 0.016, 0.032, 0.05], [0.33, 0.028, 0.03, 0.064], [0.24, 0.04, 0.027, 0.082], [0.16, 0.05, 0.024, 0.097],
      [0.10, 0.056, 0.02, 0.102], [0.03, 0.06, 0.02, 0.106], [-0.04, 0.062, 0.02, 0.124], [-0.11, 0.056, 0.02, 0.124],
      [-0.2, 0.046, 0.02, 0.1], [-0.28, 0.036, 0.022, 0.074], [-0.335, 0.028, 0.026, 0.056],
    ].map(a => section(...a));
    const body = { faces: [] };
    loftFaces(S, (s, i) => (i === 4 && s >= 1 && s <= 8) ? c2 : (s === 0 ? c2 : c1), body.faces, { spec: 0.55, capStart: c2, capEnd: CARBON });
    // cockpit opening + engine-cover fin
    body.faces.push(plate([[0.1, -0.032, 0.1035], [0.1, 0.032, 0.1035], [-0.035, 0.036, 0.11], [-0.035, -0.036, 0.11]].map(p => [p[0], p[1], p[2] + 0.0015]), DARK));
    parts.push(orient(body));
    // airbox / roll hoop
    const ab = { faces: [] };
    loftFaces([section(-0.02, 0.018, 0.1, 0.13), section(-0.05, 0.026, 0.1, 0.158), section(-0.1, 0.022, 0.1, 0.148), section(-0.2, 0.008, 0.09, 0.11)], () => c1, ab.faces, { spec: 0.5, capStart: DARK });
    parts.push(orient(ab));
    const fin = { faces: [plate([[-0.1, 0, 0.145], [-0.3, 0, 0.12], [-0.3, 0, 0.07], [-0.2, 0, 0.1]], c2, 0.3)] };
    parts.push(orient(fin));
    // ---- sidepods ----
    for (const sg of [-1, 1]) {
      const sp = { faces: [] }, sec = (x, yi, yo, z0, z1) => [[x, yi * sg, z0], [x, yo * 0.94 * sg, z0], [x, yo * sg, z0 + (z1 - z0) * 0.55], [x, yo * 0.86 * sg, z1], [x, yi * sg, z1]];
      const secs = [sec(0.085, 0.052, 0.112, 0.026, 0.078), sec(0.03, 0.05, 0.128, 0.022, 0.086), sec(-0.07, 0.05, 0.122, 0.02, 0.078), sec(-0.17, 0.045, 0.09, 0.02, 0.056), sec(-0.24, 0.04, 0.058, 0.022, 0.04)];
      loftFaces(secs, (s, i) => i === 2 ? c2 : c1, sp.faces, { spec: 0.5, capStart: DARK });
      parts.push(orient(sp));
    }
    // ---- floor ----
    parts.push(orient({ floor: true, faces: [plate([[0.16, -0.06, 0.013], [0.16, 0.06, 0.013], [0.06, 0.135, 0.012], [-0.25, 0.128, 0.012], [-0.31, 0.07, 0.014], [-0.31, -0.07, 0.014], [-0.25, -0.128, 0.012], [0.06, -0.135, 0.012]], CARBON, 0.2)] }));
    // ---- front wing ----
    const fw = { faces: [] };
    fw.faces.push(plate([[0.425, -0.148, 0.018], [0.425, 0.148, 0.018], [0.37, 0.148, 0.028], [0.37, -0.148, 0.028]], CARBON, 0.3));
    fw.faces.push(plate([[0.372, -0.145, 0.034], [0.372, 0.145, 0.034], [0.34, 0.145, 0.05], [0.34, -0.145, 0.05]], c1, 0.4));
    fw.faces.push(plate([[0.35, -0.14, 0.054], [0.35, 0.14, 0.054], [0.33, 0.14, 0.064], [0.33, -0.14, 0.064]], c2, 0.4));
    for (const sg of [-1, 1]) fw.faces.push(plate([[0.43, 0.15 * sg, 0.012], [0.325, 0.15 * sg, 0.012], [0.325, 0.15 * sg, 0.07], [0.41, 0.15 * sg, 0.05]], c1, 0.3));
    parts.push(orient(fw));
    // ---- rear wing ----
    const rw = { faces: [] };
    rw.faces.push(plate([[-0.405, -0.108, 0.128], [-0.405, 0.108, 0.128], [-0.36, 0.108, 0.136], [-0.36, -0.108, 0.136]], CARBON, 0.3));
    rw.faces.push(plate([[-0.365, -0.106, 0.142], [-0.365, 0.106, 0.142], [-0.335, 0.106, 0.162], [-0.335, -0.106, 0.162]], c1, 0.5));
    for (const sg of [-1, 1]) rw.faces.push(plate([[-0.415, 0.11 * sg, 0.05], [-0.33, 0.11 * sg, 0.05], [-0.33, 0.11 * sg, 0.17], [-0.415, 0.11 * sg, 0.17]], c2, 0.3));
    rw.faces.push(plate([[-0.37, 0, 0.06], [-0.34, 0, 0.06], [-0.34, 0, 0.135], [-0.37, 0, 0.135]], CARBON));
    rw.faces.push({ pts: [[-0.4, -0.012, 0.04], [-0.4, 0.012, 0.04], [-0.4, 0.012, 0.058], [-0.4, -0.012, 0.058]], col: [120, 20, 20], two: true, emit: 'rain' });
    parts.push(orient(rw));
    // ---- wheels (built around their own centre; spun/steered per frame) ----
    const seg = lod ? 8 : 14;
    for (const [cx, cy, r, w, front] of [[0.245, 0.118, 0.052, 0.042, 1], [0.245, -0.118, 0.052, 0.042, 1], [-0.235, 0.112, 0.057, 0.058, 0], [-0.235, -0.112, 0.057, 0.058, 0]]) {
      const yo = cy > 0 ? w / 2 : -w / 2, yi = -yo, ring = (rr, y) => { const a = []; for (let i = 0; i < seg; i++) { const t = i / seg * Math.PI * 2; a.push([Math.cos(t) * rr, y, Math.sin(t) * rr]); } return a; };
      const O = ring(r, yo), I = ring(r, yi), wheel = { wheel: { cx, cy, cz: r, r, front, outer: Math.sign(cy) }, faces: [] };
      for (let i = 0; i < seg; i++) { const j = (i + 1) % seg; wheel.faces.push({ pts: [O[i], O[j], I[j], I[i]], col: TYRE, spec: 0.08, tread: i }); }
      wheel.faces.push({ pts: I.slice(), col: TYRE, spec: 0.05 });
      wheel.faces.push({ pts: O.slice(), col: TYRE, spec: 0.08, side: 1 });
      orient(wheel);
      // decorations on the outer sidewall (coplanar, drawn after it when visible)
      const yo2 = yo + Math.sign(yo) * 0.0008;
      wheel.deco = [{ pts: ring(r * 0.86, yo2), col: 'compound' }, { pts: ring(r * 0.76, yo2 + Math.sign(yo) * 0.0004), col: TYRE }, { pts: ring(r * 0.6, yo2 + Math.sign(yo) * 0.0008), col: [150, 152, 158], spec: 0.8 }];
      wheel.spokes = lod ? 0 : 5;
      parts.push(wheel);
    }
    // ---- suspension wishbones, halo, helmet ----
    const lines = [];
    if (!lod) {
      for (const [wx, wy, ax] of [[0.245, 0.1, 0.2], [0.245, -0.1, 0.2], [-0.235, 0.09, -0.19], [-0.235, -0.09, -0.19]]) {
        const sg = Math.sign(wy);
        lines.push({ a: [ax + 0.05, 0.04 * sg, 0.05], b: [wx, wy, 0.06], w: 0.007, col: CARBON }, { a: [ax - 0.04, 0.04 * sg, 0.045], b: [wx, wy, 0.055], w: 0.007, col: CARBON }, { a: [ax + 0.03, 0.035 * sg, 0.075], b: [wx, wy, 0.072], w: 0.007, col: CARBON });
      }
      const hc = c3;
      lines.push({ a: [0.125, 0, 0.1], b: [0.1, 0, 0.134], w: 0.011, col: hc, halo: 1 });
      for (const sg of [-1, 1]) lines.push({ a: [0.1, 0, 0.134], b: [0.06, 0.04 * sg, 0.14], w: 0.011, col: hc, halo: 1 }, { a: [0.06, 0.04 * sg, 0.14], b: [-0.02, 0.048 * sg, 0.134], w: 0.011, col: hc, halo: 1 }, { a: [-0.02, 0.048 * sg, 0.134], b: [-0.035, 0.05 * sg, 0.108], w: 0.011, col: hc, halo: 1 });
    }
    const helmet = { c: [0.035, 0, 0.118], r: 0.026, col: c2, stripe: c1, visor: [20, 24, 30] };
    return { parts, lines, helmet, team };
  }

  // ---------- per-frame drawing ----------
  const tmpV = [0, 0, 0];
  class CarRenderer {
    constructor() { this.models = new Map(); }
    model(team, lod) { const k = team.id + (lod ? ':lo' : ':hi'); let m = this.models.get(k); if (!m) { m = buildModel(team, lod); this.models.set(k, m); } return m; }
    // st: {x,y,z, heading, pitch, roll, steer, spin, compound, light(0..1 scene light), shade(0..1 in shadow), brake, rain}
    draw(ctx, team, st, zoom) {
      const lod = zoom < 2.2, m = this.model(team, lod);
      const ch = Math.cos(st.heading), sh = Math.sin(st.heading), cp = Math.cos(st.pitch || 0), sp = Math.sin(st.pitch || 0), cr = Math.cos(st.roll || 0), sr = Math.sin(st.roll || 0);
      // R = Yaw * Pitch(about y) * Roll(about x)
      const R = [
        ch * cp, ch * sp * sr - sh * cr, ch * sp * cr + sh * sr,
        sh * cp, sh * sp * sr + ch * cr, sh * sp * cr - ch * sr,
        -sp, cp * sr, cp * cr];
      const rot = (p, o) => { o[0] = R[0] * p[0] + R[1] * p[1] + R[2] * p[2]; o[1] = R[3] * p[0] + R[4] * p[1] + R[5] * p[2]; o[2] = R[6] * p[0] + R[7] * p[1] + R[8] * p[2]; return o; };
      const W = (p) => { rot(p, tmpV); return [st.x + tmpV[0], st.y + tmpV[1], st.z + tmpV[2]]; };
      const S = (q) => [(q[0] - q[1]) * HW, (q[0] + q[1]) * HH - q[2] * ZS];
      const amb = 0.5 * (st.light || 1), sun = 0.62 * (st.light || 1) * (1 - 0.65 * (st.shade || 0));
      const shadeCol = (col, n, spec) => {
        const d = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
        const sky = 0.75 + 0.25 * n[2];
        let k = amb * sky + sun * d * 1.1;
        let sp2 = 0; if (spec) { const hd = Math.max(0, n[0] * HALF[0] + n[1] * HALF[1] + n[2] * HALF[2]); sp2 = Math.pow(hd, 28) * spec * 230 * (1 - 0.7 * (st.shade || 0)); }
        return `rgb(${Math.min(255, col[0] * k + sp2) | 0},${Math.min(255, col[1] * k + sp2) | 0},${Math.min(255, col[2] * k + sp2) | 0})`;
      };
      // ground shadow (soft)
      const so = EGP.proj.shadowOff(0.09);
      ctx.save();
      const fp = [[0.43, 0.15], [0.43, -0.15], [0.2, -0.17], [-0.3, -0.15], [-0.42, -0.12], [-0.42, 0.12], [-0.3, 0.15], [0.2, 0.17]];
      for (let k = 0; k < 2; k++) {
        ctx.fillStyle = `rgba(10,18,14,${k ? 0.22 : 0.16})`; ctx.beginPath();
        fp.forEach(([x, y], i) => { const g = 1 + (k ? 0 : 0.18); const wx = st.x + ch * x * g - sh * y * g + so[0], wy = st.y + sh * x * g + ch * y * g + so[1]; const q = S([wx, wy, st.zg !== undefined ? st.zg : st.z]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      // assemble parts with world-space geometry
      const items = [];
      for (const part of m.parts) {
        let toW = W, nRot = (n) => rot(n, [0, 0, 0]);
        if (part.wheel) {
          const wh = part.wheel, steer = wh.front ? (st.steer || 0) : 0, cs = Math.cos(steer), ss = Math.sin(steer);
          const local = (p) => [wh.cx + cs * p[0] - ss * p[1], wh.cy + ss * p[0] + cs * p[1], wh.cz + p[2]];
          toW = (p) => W(local(p)); nRot = (n) => rot([cs * n[0] - ss * n[1], ss * n[0] + cs * n[1], n[2]], [0, 0, 0]);
        }
        const wc = toW(part.c);
        items.push({ part, toW, nRot, depth: part.floor ? -1e9 : wc[0] + wc[1] + K * wc[2] });
      }
      items.sort((a, b) => a.depth - b.depth);
      const lineItems = m.lines.map(l => { const a = W(l.a), b = W(l.b); return { l, a, b, depth: (a[0] + b[0] + a[1] + b[1]) / 2 + K * (a[2] + b[2]) / 2 }; });
      const drawLines = (maxDepth, minDepth) => {
        for (const it of lineItems) {
          if (it.done || it.depth > maxDepth || it.depth <= minDepth) continue; it.done = true;
          const A = S(it.a), B = S(it.b);
          ctx.strokeStyle = it.l.halo ? shadeCol(it.l.col, [0, 0, 1], 0.4) : `rgb(${it.l.col.join(',')})`;
          ctx.lineWidth = it.l.w * HW * 1.1; ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
        }
      };
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      const helmW = W(m.helmet.c), helmDepth = helmW[0] + helmW[1] + K * helmW[2];
      let helmetDone = false, prevDepth = -1e10;
      for (const it of items) {
        if (!helmetDone && helmDepth < it.depth && !it.part.floor) { drawLines(helmDepth, prevDepth); this.drawHelmet(ctx, m.helmet, helmW, st, S, shadeCol); helmetDone = true; }
        drawLines(it.depth, -1e10);
        prevDepth = it.depth;
        const part = it.part, faces = [];
        for (const f of part.faces) {
          const n = it.nRot(f.n); let vis = n[0] * VIEW[0] + n[1] * VIEW[1] + n[2] * VIEW[2];
          if (!f.two && vis < 0) continue;
          let nn = n; if (f.two && vis < 0) nn = [-n[0], -n[1], -n[2]];
          const pts = f.pts.map(p => S(it.toW(p)));
          const wc = it.toW(f.c);
          faces.push({ f, pts, n: nn, depth: wc[0] + wc[1] + K * wc[2] });
        }
        if (!part.wheel) faces.sort((a, b) => a.depth - b.depth);
        for (const F of faces) {
          let col = F.f.col;
          if (F.f.emit === 'rain' && st.rain) col = [255, 40, 40];
          if (F.f.tread !== undefined) { const ph = Math.floor((st.spin || 0) / (Math.PI * 2 / 14) + F.f.tread) & 1; col = ph ? [38, 38, 42] : TYRE; }
          ctx.fillStyle = shadeCol(col, F.n, F.f.spec);
          ctx.beginPath(); F.pts.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.closePath(); ctx.fill();
          if (!lod) { ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 0.12; ctx.stroke(); }
          if (F.f.side && part.deco) {
            for (const d of part.deco) {
              const col2 = d.col === 'compound' ? COMPOUND[st.compound || 'medium'] : d.col;
              ctx.fillStyle = shadeCol(col2, F.n, d.spec || 0.1); ctx.beginPath();
              d.pts.forEach((p, i) => { const q = S(it.toW(p)); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath(); ctx.fill();
            }
            if (part.spokes) {
              const wh = part.wheel, y = (wh.outer > 0 ? 1 : -1) * 0.03, c0 = S(it.toW([0, y, 0]));
              ctx.strokeStyle = 'rgba(40,42,48,0.9)'; ctx.lineWidth = wh.r * HW * 0.12;
              for (let k = 0; k < part.spokes; k++) {
                const a = (st.spin || 0) + k / part.spokes * Math.PI * 2, e = S(it.toW([Math.cos(a) * wh.r * 0.55, y, Math.sin(a) * wh.r * 0.55]));
                ctx.beginPath(); ctx.moveTo(c0[0], c0[1]); ctx.lineTo(e[0], e[1]); ctx.stroke();
              }
            }
          }
        }
      }
      drawLines(1e10, -1e10);
      if (!helmetDone) this.drawHelmet(ctx, m.helmet, helmW, st, S, shadeCol);
      // car number on the engine cover (affine-mapped text on the local top plane)
      if (zoom >= 4.5) this.drawNumber(ctx, team, st, W, S);
    }
    drawHelmet(ctx, h, wc, st, S, shadeCol) {
      const c = S(wc), r = h.r * (HW + ZS) * 0.55;
      const g = ctx.createRadialGradient(c[0] - r * 0.35, c[1] - r * 0.45, r * 0.1, c[0], c[1], r * 1.05);
      g.addColorStop(0, shadeCol(h.col, [-0.4, 0.5, 0.8], 0.6)); g.addColorStop(0.6, shadeCol(h.col, [0, 0, 1], 0)); g.addColorStop(1, shadeCol(h.col, [0.6, 0.2, 0.2], 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, 6.283); ctx.fill();
      // visor facing the heading
      const vx = Math.cos(st.heading), vy = Math.sin(st.heading), vd = [(vx - vy) * HW, (vx + vy) * HH];
      const l = Math.hypot(vd[0], vd[1]) || 1, ox = vd[0] / l * r * 0.5, oy = vd[1] / l * r * 0.5;
      ctx.fillStyle = 'rgba(18,22,30,0.9)'; ctx.beginPath(); ctx.ellipse(c[0] + ox, c[1] + oy - r * 0.15, r * 0.6, r * 0.32, Math.atan2(vd[1], vd[0]), 0, 6.283); ctx.fill();
      ctx.strokeStyle = `rgb(${h.stripe.join(',')})`; ctx.lineWidth = r * 0.25; ctx.beginPath(); ctx.arc(c[0], c[1], r * 0.82, Math.PI * 1.1, Math.PI * 1.75); ctx.stroke();
    }
    drawNumber(ctx, team, st, W, S) {
      const o = S(W([-0.17, 0, 0.112])), ax = S(W([-0.16, 0, 0.112])), ay = S(W([-0.17, 0.01, 0.112]));
      // 1 text unit = 0.01 world units; text x runs along the car's right (-y), text y toward the rear (-x)
      const a = ax[0] - o[0], b = ax[1] - o[1], c = ay[0] - o[0], d = ay[1] - o[1];
      // pre-rasterised once per team: fillText under a per-frame skew re-rasterises glyphs (300 ms spikes in Chromium)
      let img = this.numImg && this.numImg[team.id];
      if (!img) {
        const R = 8; img = document.createElement('canvas'); img.width = 16 * R; img.height = 8 * R;
        const g = img.getContext('2d'); g.scale(R, R); g.fillStyle = `rgb(${team.rgb3.join(',')})`; g.font = 'bold 6px system-ui, sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(team.num), 8, 4.2);
        (this.numImg || (this.numImg = {}))[team.id] = img;
      }
      ctx.save(); ctx.transform(-c, -d, -a, -b, o[0], o[1]); ctx.drawImage(img, -8, -4, 16, 8); ctx.restore();
    }
  }
  EGP.CarRenderer = CarRenderer; EGP.COMPOUND = COMPOUND;
})(globalThis.EGP);
