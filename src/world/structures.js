'use strict';
/* Structure builders. Each builder turns a config entry into one or more depth-sortable mesh PIECES.
 * Large structures are deliberately split into chunks so painter ordering against moving cars stays correct.
 * DOM-free: textures are referenced by name and resolved by the renderer. */
(function (EGP) {
  const MB = EGP.MeshBuilder;
  const { RNG, smooth } = EGP.math;
  const COL = {
    white: [238, 236, 230], offwhite: [226, 222, 212], concrete: [196, 192, 184], darkConcrete: [150, 148, 142],
    steel: [70, 76, 86], dark: [36, 38, 44], glass: [70, 104, 128], roof: [214, 216, 214], asphalt: [74, 76, 82],
    armco: [182, 188, 194], tyre: [32, 32, 34], wood: [150, 110, 74], thatch: [164, 124, 70], stone: [168, 152, 128],
    terracotta: [190, 96, 64], orange: [236, 122, 40], red: [200, 40, 36], yellow: [242, 196, 40], teal: [40, 150, 170],
    hull: [244, 244, 240], navy: [28, 44, 84], pool: [70, 200, 220],
  };

  function trackFrame(circ, s, d, side, z) {
    const f = circ.main.frame(s, d);
    return { ox: f.x, oy: f.y, oz: z === undefined ? f.z : z, ax: f.tx, ay: f.ty, bx: f.nx * side, by: f.ny * side, s: f.s, tz: f.z };
  }
  function worldFrame(x, y, z, rot) { const c = Math.cos(rot), s = Math.sin(rot); return { ox: x, oy: y, oz: z, ax: c, ay: s, bx: -s, by: c }; }
  function segFrame(ax, ay, bx, by, z, outSide) {
    let tx = bx - ax, ty = by - ay; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    return { f: { ox: ax, oy: ay, oz: z, ax: tx, ay: ty, bx: -ty * outSide, by: tx * outSide }, len: l };
  }
  const uv2xy = (u, v) => [(u + v) / 2, (v - u) / 2];
  const frac = (circ, f) => circ.main.wrapS(f * circ.main.L);
  const localPoly = (F, pts) => pts.map(([lx, ly]) => [F.ox + F.ax * lx + F.bx * ly, F.oy + F.ay * lx + F.by * ly]);

  class StructureContext {
    constructor(world) { this.w = world; this.pieces = []; this.pads = []; this.blockers = []; this.anchors = {}; this.rng = new RNG(world.seed * 7 + 3); }
    piece(mb, extra) {
      const mesh = mb.build(); if (!mesh.prims.length) return null;
      const p = Object.assign({ kind: 'struct', mesh, box: EGP.mesh.meshBox(mesh), id: this.pieces.length }, extra || {});
      this.pieces.push(p); return p;
    }
    pad(F, x0, y0, x1, y1, z, mat, blend) { this.pads.push({ poly: localPoly(F, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]), z, mat, blend }); }
    block(F, x0, y0, x1, y1, margin) { this.blockers.push({ poly: localPoly(F, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]), m: margin || 0.6 }); }
  }

  const B = {};

  B.pitBuilding = (ctx, o) => {
    const { circ } = ctx.w, pit = circ.pit; if (!pit) return;
    const side = pit.side, front = pit.offset + pit.width / 2 + 1.35, sC = frac(circ, o.s), z = circ.main.zAt(sC) + 0.02;
    const F = trackFrame(circ, sC, side * front, side, z), len = o.len, D = 3.2, nb = EGP.teams.length, bw = (len - 2) / nb;
    ctx.anchors.pit = { s: sC, side, front, len, F };
    for (let i = -1; i <= nb; i++) {
      const a = i < 0 ? -len / 2 : -len / 2 + 1 + i * bw, b = i < 0 ? -len / 2 + 1 : i === nb ? len / 2 : a + bw;
      const t = EGP.teams[i], mb = new MB(F);
      mb.box(a, 0, 0, b, D, 1.0, COL.white, { top: COL.roof });
      if (t) {
        mb.plate([a + 0.18, -0.012, 0.02], [b - 0.18, -0.012, 0.02], [b - 0.18, -0.012, 0.76], [a + 0.18, -0.012, 0.76], COL.dark);
        mb.plate([a + 0.18, -0.02, 0.02], [b - 0.18, -0.02, 0.02], [b - 0.18, -0.02, 0.06], [a + 0.18, -0.02, 0.06], t.rgb1);
        mb.plate([a, -0.016, 0.8], [b, -0.016, 0.8], [b, -0.016, 0.97], [a, -0.016, 0.97], t.rgb1);
        mb.plate([(a + b) / 2 - 0.14, -0.022, 0.83], [(a + b) / 2 + 0.14, -0.022, 0.83], [(a + b) / 2 + 0.14, -0.022, 0.94], [(a + b) / 2 - 0.14, -0.022, 0.94], t.rgb2);
      }
      mb.box(a, 0.35, 1.0, b, D - 0.1, 1.62, COL.glass, { top: COL.roof, spec: 0.6 });
      mb.line([a, 0.33, 1.0], [a, 0.33, 1.62], 0.05, COL.white);
      mb.box(a, -0.3, 1.62, b, D + 0.05, 1.72, COL.offwhite, { top: [232, 234, 236] });
      if (t) mb.plate([a + 0.25, 0.4, 1.725], [b - 0.25, 0.4, 1.725], [b - 0.25, 1.4, 1.725], [a + 0.25, 1.4, 1.725], t.rgb1);
      ctx.piece(mb, { tag: 'pit' });
      if (t) { // team transporter in the paddock
        const cx = (a + b) / 2, tb = new MB(F);
        tb.box(cx - 0.32, D + 1.1, 0.12, cx + 0.32, D + 3.0, 0.56, t.rgb1, { top: [228, 230, 232] });
        tb.plate([cx - 0.322, D + 1.25, 0.28], [cx - 0.322, D + 2.85, 0.28], [cx - 0.322, D + 2.85, 0.36], [cx - 0.322, D + 1.25, 0.36], t.rgb2);
        tb.plate([cx + 0.322, D + 1.25, 0.28], [cx + 0.322, D + 2.85, 0.28], [cx + 0.322, D + 2.85, 0.36], [cx + 0.322, D + 1.25, 0.36], t.rgb2);
        tb.box(cx - 0.3, D + 3.04, 0.1, cx + 0.3, D + 3.56, 0.5, t.rgb2, { top: t.rgb1 });
        tb.plate([cx - 0.26, D + 3.57, 0.3], [cx + 0.26, D + 3.57, 0.3], [cx + 0.26, D + 3.57, 0.45], [cx - 0.26, D + 3.57, 0.45], COL.glass);
        tb.box(cx - 0.33, D + 1.25, 0.0, cx + 0.33, D + 1.65, 0.12, COL.tyre); tb.box(cx - 0.33, D + 3.15, 0.0, cx + 0.33, D + 3.45, 0.12, COL.tyre);
        ctx.piece(tb, { tag: 'truck', team: t.id });
      }
    }
    ctx.pad(F, -len / 2 - 3, -1.2, len / 2 + 3, D + 6.5, z - 0.02, 5, 2.5);
    ctx.block(F, -len / 2 - 3, -1.5, len / 2 + 3, D + 6.8, 0.8);
  };

  B.pitWall = (ctx, o) => {
    const { circ } = ctx.w, pit = circ.pit; if (!pit) return;
    const s0 = frac(circ, o.s0), s1 = frac(circ, o.s1), Ls = ((s1 - s0) % circ.L + circ.L) % circ.L, side = pit.side;
    for (let t = 0; t < Ls; t += 2) {
      const a = circ.main.frame(s0 + t, side * o.off), b = circ.main.frame(s0 + Math.min(Ls, t + 2), side * o.off);
      const { f, len } = segFrame(a.x, a.y, b.x, b.y, a.z, side), mb = new MB(f);
      mb.box(0, -0.07, 0, len, 0.07, 0.2, COL.concrete, { top: COL.white });
      for (let p = 0; p < len; p += 1) mb.line([p, 0, 0.2], [p, 0, 0.62], 0.025, COL.steel);
      mb.line([0, 0, 0.62], [len, 0, 0.62], 0.025, COL.steel);
      ctx.piece(mb, { tag: 'pitwall' });
    }
  };

  B.grandstand = (ctx, o) => {
    const { circ } = ctx.w, sC = frac(circ, o.s), side = o.side, hw = circ.main.halfW(sC);
    const off = hw + circ.runoff(sC, side) + 0.9, z = circ.main.zAt(sC);
    const F = trackFrame(circ, sC, side * off, side, z), rows = o.rows || 6, sd = 0.38, rz = 0.27, back = rows * sd, top = 0.3 + (rows - 1) * rz;
    const n = Math.max(1, Math.round(o.len / 3)), w = o.len / n;
    for (let j = 0; j < n; j++) {
      const a = -o.len / 2 + j * w, b = a + w, mb = new MB(F);
      for (let k = 0; k < rows; k++) mb.box(a, k * sd, 0, b, (k + 1) * sd, 0.3 + k * rz, COL.concrete, { texTop: { name: 'crowd', ppu: 40 }, texY0: { name: 'crowd', ppu: 40 } });
      mb.box(a, back, 0, b, back + 0.14, top + 0.6, [60, 72, 92], { texY1: { name: 'banner', idx: j, fit: true }, top: COL.steel });
      for (const cx of [a + 0.08, b - 0.08]) mb.box(cx - 0.05, back + 0.02, top + 0.6, cx + 0.05, back + 0.12, top + 1.42, COL.steel);
      mb.face([mb.T(a, -0.15, top + 1.12), mb.T(b, -0.15, top + 1.12), mb.T(b, back + 0.3, top + 1.45), mb.T(a, back + 0.3, top + 1.45)], [236, 238, 240], { two: true });
      ctx.piece(mb, { tag: 'grandstand' });
    }
    ctx.pad(F, -o.len / 2 - 0.5, -0.4, o.len / 2 + 0.5, back + 0.6, z, 5, 2);
    ctx.block(F, -o.len / 2 - 0.5, -0.8, o.len / 2 + 0.5, back + 0.8, 0.6);
  };

  B.startGantry = (ctx) => {
    const { circ } = ctx.w, s = circ.sStart, hw = circ.main.halfW(s), F = trackFrame(circ, s, 0, 1), y = hw + 0.95;
    for (const sg of [-1, 1]) { const mb = new MB(F); mb.box(-0.14, sg > 0 ? y - 0.2 : -y, 0, 0.14, sg > 0 ? y : -y + 0.2, 1.6, [214, 216, 222], { top: [240, 240, 242] }); ctx.piece(mb, { tag: 'gantry' }); }
    const mb = new MB(F);
    mb.box(-0.12, -y, 1.26, 0.12, y, 1.5, [226, 228, 232], { top: [244, 244, 246], texX0: { name: 'gantry', fit: true }, texX1: { name: 'gantry', fit: true } });
    for (let i = 0; i < 5; i++) {
      const cy = -0.8 + i * 0.4;
      mb.box(-0.26, cy - 0.12, 1.27, -0.14, cy + 0.12, 1.49, COL.dark);
      mb.plate([-0.262, cy - 0.07, 1.32], [-0.262, cy + 0.07, 1.32], [-0.262, cy + 0.07, 1.44], [-0.262, cy - 0.07, 1.44], [90, 16, 16], { emit: 'startLight' + i });
    }
    ctx.piece(mb, { tag: 'gantry-beam' });
  };

  B.controlTower = (ctx, o) => {
    const { circ } = ctx.w, sC = frac(circ, o.s), side = o.side || (circ.pit ? circ.pit.side : 1), z = circ.main.zAt(sC), F = trackFrame(circ, sC, side * o.off, side, z);
    const mb = new MB(F);
    mb.box(-0.9, 0, 0, 0.9, 1.6, 0.25, COL.concrete);
    mb.box(-0.42, 0.4, 0.25, 0.42, 1.2, 3.0, COL.white, { texY0: { name: 'windows', ppu: 32 } });
    mb.box(-0.85, 0.1, 3.0, 0.85, 1.5, 3.62, COL.glass, { top: COL.roof, spec: 0.7 });
    mb.box(-0.95, 0.0, 3.62, 0.95, 1.6, 3.74, COL.offwhite);
    mb.plate([-0.86, -0.0, 3.3], [0.86, -0.0, 3.3], [0.86, 0.0, 3.6], [-0.86, 0.0, 3.6], [24, 30, 40], { tex: { name: 'tower', fit: true } });
    mb.line([0.5, 0.8, 3.74], [0.5, 0.8, 4.5], 0.03, COL.steel);
    ctx.piece(mb, { tag: 'tower' });
    ctx.pad(F, -1.2, -0.3, 1.2, 1.9, z, 5, 1.5); ctx.block(F, -1.2, -0.3, 1.2, 1.9, 0.6);
  };

  B.footbridge = (ctx, o) => {
    const { circ } = ctx.w, sC = frac(circ, o.s), hw = circ.main.halfW(sC), F = trackFrame(circ, sC, 0, 1);
    const pit = circ.pit, ps = pit ? pit.side : 1, ya = pit ? ps * (pit.offset + pit.width / 2 + 0.8) : hw + 2, yb = -ps * (hw + circ.runoff(sC, -ps) + 0.7), y0 = Math.min(ya, yb), y1 = Math.max(ya, yb);
    for (const [ya, yb] of [[y0 - 1.1, y0], [y1, y1 + 1.1]]) {
      const mb = new MB(F); mb.box(-0.6, ya, 0, 0.6, yb, 2.15, COL.white, { top: COL.roof, texX0: { name: 'windows', ppu: 32 } }); ctx.piece(mb, { tag: 'footbridge' });
    }
    const n = Math.ceil((y1 - y0) / 2), w = (y1 - y0) / n;
    for (let j = 0; j < n; j++) {
      const a = y0 + j * w, b = a + w, mb = new MB(F);
      mb.box(-0.5, a, 1.66, 0.5, b, 1.8, [222, 224, 226], { top: [180, 184, 188] });
      mb.plate([-0.5, a, 1.8], [-0.5, b, 1.8], [-0.5, b, 2.12], [-0.5, a, 2.12], COL.teal, { tex: { name: 'banner', idx: 5 + j, fit: true } });
      mb.plate([0.5, a, 1.8], [0.5, b, 1.8], [0.5, b, 2.12], [0.5, a, 2.12], COL.teal, { tex: { name: 'banner', idx: 9 + j, fit: true } });
      ctx.piece(mb, { tag: 'footbridge-deck' });
    }
  };

  B.trackBridge = (ctx) => {
    const { circ, terrain } = ctx.w;
    for (const sp of circ.bridgeSpans) {
      const Ls = ((sp.s1 - sp.s0) % circ.L + circ.L) % circ.L, step = 1.25, n = Math.ceil(Ls / step), st = Ls / n;
      for (let k = 0; k < n; k++) {
        const s = sp.s0 + (k + 0.5) * st, f = circ.main.frame(s, 0), hw = f.hw;
        const F = { ox: f.x, oy: f.y, oz: f.z, ax: f.tx, ay: f.ty, bx: f.nx, by: f.ny }, h = st / 2 + 0.01;
        const deck = new MB(F);
        deck.box(-h, -(hw + 0.5), -0.42, h, hw + 0.5, 0, COL.asphalt, { side: [200, 196, 186], spec: 0.1 });
        deck.plate([-h, hw - 0.1, 0.004], [h, hw - 0.1, 0.004], [h, hw - 0.04, 0.004], [-h, hw - 0.04, 0.004], COL.white);
        deck.plate([-h, -hw + 0.04, 0.004], [h, -hw + 0.04, 0.004], [h, -hw + 0.1, 0.004], [-h, -hw + 0.1, 0.004], COL.white);
        ctx.piece(deck, { tag: 'bridge-deck' });
        for (const sg of [-1, 1]) {
          const p = new MB(F), y0 = sg > 0 ? hw + 0.32 : -(hw + 0.5), y1 = sg > 0 ? hw + 0.5 : -(hw + 0.32);
          p.box(-h, y0, 0, h, y1, 0.3, [226, 224, 218], { top: [240, 240, 236] });
          p.plate([-h, sg > 0 ? y0 - 0.002 : y1 + 0.002, 0.12], [h, sg > 0 ? y0 - 0.002 : y1 + 0.002, 0.12], [h, sg > 0 ? y0 - 0.002 : y1 + 0.002, 0.2], [-h, sg > 0 ? y0 - 0.002 : y1 + 0.002, 0.2], [40, 120, 190]);
          ctx.piece(p, { tag: 'bridge-parapet' });
        }
        if (k % 3 === 1) {
          const bed = Math.min(terrain.heightAt(f.x, f.y), -0.2) - 0.2, p = new MB(F);
          p.box(-0.28, -(hw - 0.2), bed - f.z, 0.28, hw - 0.2, -0.42, [184, 180, 170]);
          ctx.piece(p, { tag: 'bridge-pillar' });
        }
      }
    }
  };

  B.hotel = (ctx, o) => {
    const { terrain } = ctx.w; let [x, y] = uv2xy(o.u, o.v);
    const floors = o.floors || 4, fh = 0.44, len = 7, D = 2.6, top = 0.14 + floors * fh;
    // search outward for dry, unobstructed ground for the whole footprint
    const ok = (cx, cy) => { const F0 = worldFrame(cx, cy, 0, o.rot || 0); for (const [lx, ly] of [[-len / 2, -0.5], [len / 2, -0.5], [len / 2, D + 0.5], [-len / 2, D + 0.5], [0, D / 2]]) { const q = localPoly(F0, [[lx, ly]])[0]; if (terrain.heightAt(q[0], q[1]) < 0.35 || ctx.w.blocked(q[0], q[1], 1.0)) return false; } return true; };
    found: for (let r = 0; r < 14; r += 0.5) for (let a = 0; a < 6.283; a += 0.5) { const cx = x + Math.cos(a) * r, cy = y + Math.sin(a) * r; if (ok(cx, cy)) { x = cx; y = cy; break found; } if (r === 0) break; }
    const z = Math.max(terrain.heightAt(x, y), 0.4) + 0.02, F = worldFrame(x, y, z, o.rot || 0);
    for (const [a, b] of [[-len / 2, 0], [0, len / 2]]) {
      const mb = new MB(F);
      mb.box(a, -0.2, -0.6, b, D + 0.2, 0.14, COL.stone);
      for (let k = 0; k < floors; k++) {
        const z0 = 0.14 + k * fh;
        mb.box(a, 0.25, z0, b, D - 0.25, z0 + fh, COL.white, { texY0: { name: 'windows', ppu: 28 }, texY1: { name: 'windows', ppu: 28 }, top: COL.white });
        if (k > 0) for (const [ya, yb] of [[-0.15, 0.25], [D - 0.25, D + 0.15]]) {
          mb.box(a, ya, z0 - 0.03, b, yb, z0 + 0.02, COL.offwhite);
          const ry = ya < 0 ? ya : yb;
          mb.plate([a, ry, z0 + 0.02], [b, ry, z0 + 0.02], [b, ry, z0 + 0.15], [a, ry, z0 + 0.15], [150, 200, 210], { alpha: 0.75 });
        }
      }
      mb.box(a, 0.1, top, b, D - 0.1, top + 0.08, [224, 218, 204]);
      if (a < 0) mb.plate([a + 0.6, 0.6, top + 0.085], [a + 2.8, 0.6, top + 0.085], [a + 2.8, 1.8, top + 0.085], [a + 0.6, 1.8, top + 0.085], COL.pool);
      else for (let q = 0; q < 3; q++) { const cx = a + 0.8 + q * 0.9; mb.line([cx, 1.2, top + 0.08], [cx, 1.2, top + 0.4], 0.025, COL.steel); mb.cone(cx, 1.2, top + 0.34, top + 0.48, 0.3, 8, [236, 120, 60]); }
      ctx.piece(mb, { tag: 'hotel' });
    }
    ctx.pad(F, -len / 2 - 0.6, -0.8, len / 2 + 0.6, D + 0.8, z - 0.02, 5, 2); ctx.block(F, -len / 2 - 0.8, -1, len / 2 + 0.8, D + 1, 0.6);
  };

  B.village = (ctx, o) => {
    const { terrain } = ctx.w, [cx, cy] = uv2xy(o.u, o.v), rng = ctx.rng.fork(Math.round(o.u * 31 + o.v));
    let placed = 0;
    for (let tries = 0; tries < 300 && placed < o.n; tries++) {
      const a = rng.next() * Math.PI * 2, r = 1 + rng.next() * 7, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      const z = terrain.heightAt(x, y);
      if (z < 0.6 || ctx.w.blocked(x, y, 1.4)) continue;
      if (ctx.pieces.some(p => p.tag === 'house' && Math.hypot(p.cx - x, p.cy - y) < 2.4)) continue;
      const rot = (rng.next() - 0.5) * 0.5 + (rng.next() < 0.5 ? 0 : Math.PI / 2), F = worldFrame(x, y, z, rot), mb = new MB(F);
      const open = rng.next() < 0.35, s = 0.85 + rng.next() * 0.3;
      mb.box(-0.62 * s, -0.62 * s, -0.5, 0.62 * s, 0.62 * s, 0.14, COL.stone, { top: [186, 170, 146] });
      if (open) { for (const [px, py] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) mb.box(px * 0.45 * s - 0.04, py * 0.45 * s - 0.04, 0.14, px * 0.45 * s + 0.04, py * 0.45 * s + 0.04, 0.62, COL.wood); }
      else {
        mb.box(-0.46 * s, -0.46 * s, 0.14, 0.46 * s, 0.46 * s, 0.64, [232, 214, 178], { top: [210, 190, 150] });
        mb.plate([-0.12, -0.462 * s, 0.14], [0.12, -0.462 * s, 0.14], [0.12, -0.462 * s, 0.5], [-0.12, -0.462 * s, 0.5], [92, 60, 40]);
        mb.plate([-0.462 * s, -0.15, 0.32], [-0.462 * s, 0.15, 0.32], [-0.462 * s, 0.15, 0.5], [-0.462 * s, -0.15, 0.5], [70, 56, 44]);
      }
      mb.hipRoof(-0.78 * s, -0.78 * s, 0.78 * s, 0.78 * s, 0.6, 1.25 + 0.2 * s, rng.next() < 0.7 ? COL.thatch : COL.terracotta, 0.2);
      ctx.piece(mb, { tag: 'house', cx: x, cy: y });
      ctx.pads.push({ poly: localPoly(F, [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]]), z, blend: 1.2 });
      ctx.block(F, -0.9, -0.9, 0.9, 0.9, 0.5);
      placed++;
    }
  };

  B.marina = (ctx, o) => {
    const { terrain } = ctx.w, [bx, by] = uv2xy(o.u, o.v), rng = ctx.rng.fork(77);
    // walk inland from the bay centre to find the shore
    const dx = -Math.SQRT1_2, dy = -Math.SQRT1_2; let sx = bx, sy = by;
    for (let t = 0; t < 40; t += 0.25) { sx = bx + dx * t; sy = by + dy * t; if (terrain.heightAt(sx, sy) > 0.15) break; }
    const shoreZ = Math.max(0.3, terrain.heightAt(sx, sy));
    for (const [lat, ang, L] of [[-4.5, -0.12, 9], [3.5, 0.1, 8]]) {
      const ox = sx + (-dy) * lat - dx * 0.5, oy = sy + dx * lat - dy * 0.5, a = Math.atan2(-dy, -dx) + ang, F = worldFrame(ox, oy, 0, a);
      for (let t = 0; t < L; t += 2) {
        const mb = new MB(F), b = Math.min(L, t + 2);
        mb.box(t, -0.42, 0.26, b, 0.42, 0.36, COL.wood, { top: [176, 136, 96] });
        for (const py of [-0.38, 0.38]) mb.box(t + 0.05, py - 0.05, -0.9, t + 0.15, py + 0.05, 0.26, [110, 84, 60]);
        ctx.piece(mb, { tag: 'pier' });
      }
      for (let k = 0; k < 4; k++) {
        const t = 1.6 + k * 1.8, sideY = (k % 2 ? 1 : -1) * 1.05, boatF = worldFrame(F.ox + F.ax * t + F.bx * sideY, F.oy + F.ay * t + F.by * sideY, 0, a + (rng.next() - 0.5) * 0.1);
        boat(ctx, boatF, rng);
      }
    }
    // harbour office + container yard on shore
    const hF = worldFrame(sx - dx * 3 + dy * 1, sy - dy * 3 - dx * 1, shoreZ, Math.atan2(-dy, -dx) + Math.PI / 2);
    const mb = new MB(hF); mb.box(-1.4, -0.9, -0.4, 1.4, 0.9, 0.85, [236, 230, 214], { texY0: { name: 'windows', ppu: 30 }, texY1: { name: 'windows', ppu: 30 } });
    mb.gableRoof(-1.55, -1.05, 1.55, 1.05, 0.85, 1.4, COL.terracotta, [226, 220, 204]); ctx.piece(mb, { tag: 'harbour' });
    ctx.pads.push({ poly: localPoly(hF, [[-1.6, -1.1], [1.6, -1.1], [1.6, 1.1], [-1.6, 1.1]]), z: shoreZ, mat: 5, blend: 1.5 });
    ctx.block(hF, -1.8, -1.3, 1.8, 1.3, 0.5);
    const cF = worldFrame(sx - dx * 3 - dy * 6, sy - dy * 3 + dx * 6, shoreZ, Math.atan2(-dy, -dx));
    const cols = [[200, 70, 50], [40, 110, 170], [230, 170, 40], [60, 140, 90], [180, 180, 186]];
    for (let i = 0; i < 4; i++) for (let k = 0; k < 2; k++) {
      if (i === 3 && k === 1) continue;
      const cb = new MB(cF), x0 = -1.2 + (k * 1.3), y0 = -1 + i * 0.52;
      cb.box(x0, y0, 0, x0 + 1.2, y0 + 0.48, 0.5, cols[(i * 2 + k) % 5], { texY0: { name: 'ribs', ppu: 24 }, texY1: { name: 'ribs', ppu: 24 } });
      if ((i + k) % 2 === 0) cb.box(x0, y0, 0.5, x0 + 1.2, y0 + 0.48, 1.0, cols[(i * 2 + k + 3) % 5], { texY0: { name: 'ribs', ppu: 24 }, texY1: { name: 'ribs', ppu: 24 } });
      ctx.piece(cb, { tag: 'container' });
    }
    ctx.pads.push({ poly: localPoly(cF, [[-1.6, -1.4], [1.6, -1.4], [1.6, 1.4], [-1.6, 1.4]]), z: shoreZ, mat: 5, blend: 1.5 });
    ctx.block(cF, -1.7, -1.5, 1.7, 1.5, 0.5);
  };
  function boat(ctx, F, rng) {
    const mb = new MB(F), L = 0.8 + rng.next() * 0.5, W = 0.26 + rng.next() * 0.08, sail = rng.next() < 0.55;
    const hull = [[-L, -W], [L * 0.45, -W], [L, 0], [L * 0.45, W], [-L, W]], hullB = hull.map(([x, y]) => [x * 0.9, y * 0.6]);
    mb.loft(hullB, -0.06, hull, 0.24, COL.hull, { top: [196, 160, 118] });
    mb.box(-L * 0.6, -W * 0.55, 0.24, L * 0.15, W * 0.55, 0.38, COL.hull, { texY0: { name: 'portholes', ppu: 40 }, texY1: { name: 'portholes', ppu: 40 } });
    if (sail) { mb.line([L * 0.1, 0, 0.38], [L * 0.1, 0, 2.0], 0.03, [240, 240, 240]); mb.line([L * 0.1, 0, 0.55], [-L * 0.8, 0, 0.55], 0.03, [200, 200, 200]); }
    ctx.piece(mb, { tag: 'boat' });
  }

  B.lighthouse = (ctx, o) => {
    const { terrain } = ctx.w, [x, y] = uv2xy(o.u, o.v), z = Math.max(0.3, terrain.heightAt(x, y)), F = worldFrame(x, y, z, 0.3), mb = new MB(F);
    mb.cyl(0, 0, -0.5, 0.2, 0.8, 12, COL.stone);
    const bands = 5, H = 3.3;
    for (let i = 0; i < bands; i++) mb.frustum(0, 0, 0.2 + i * H / bands, 0.2 + (i + 1) * H / bands, 0.52 - 0.15 * i / bands, 0.52 - 0.15 * (i + 1) / bands, 12, i % 2 ? COL.red : COL.white);
    mb.cyl(0, 0, H + 0.2, H + 0.3, 0.5, 12, COL.dark);
    mb.cyl(0, 0, H + 0.3, H + 0.68, 0.28, 10, [250, 230, 150], { spec: 0.4 });
    mb.cone(0, 0, H + 0.68, H + 1.05, 0.38, 10, COL.red);
    ctx.piece(mb, { tag: 'lighthouse' });
    const h = new MB(worldFrame(x + 1.4, y - 0.2, z, 0.3)); h.box(-0.7, -0.5, -0.4, 0.7, 0.5, 0.6, COL.white); h.gableRoof(-0.8, -0.6, 0.8, 0.6, 0.6, 1.0, COL.red, COL.white); ctx.piece(h, { tag: 'house' });
    ctx.pads.push({ poly: [[x - 1, y - 1], [x + 2.3, y - 1], [x + 2.3, y + 1], [x - 1, y + 1]], z, blend: 1.5 });
    ctx.blockers.push({ poly: [[x - 1, y - 1.2], [x + 2.4, y - 1.2], [x + 2.4, y + 1], [x - 1, y + 1]], m: 0.5 });
  };

  B.marshal = (ctx, o) => {
    const { circ } = ctx.w; let k = 0;
    for (let f = 0.03; f < 1; f += o.every, k++) {
      const s = frac(circ, f), side = k % 2 ? 1 : -1;
      if (circ.isBridge(s)) continue;
      if (circ.pit && side === circ.pit.side && ctx.w.nearPit(s)) continue;
      const off = circ.main.halfW(s) + circ.runoff(s, side) + 0.75, F = trackFrame(circ, s, side * off, side), mb = new MB(F);
      if (ctx.w.blocked(F.ox, F.oy, 0.3)) continue;
      mb.box(-0.26, 0, 0, 0.26, 0.48, 0.42, COL.orange, { top: COL.white });
      mb.plate([-0.2, -0.002, 0.22], [0.2, -0.002, 0.22], [0.2, -0.002, 0.36], [-0.2, -0.002, 0.36], COL.glass);
      mb.line([0.2, 0.1, 0.42], [0.2, 0.1, 0.95], 0.02, COL.steel);
      ctx.piece(mb, { tag: 'marshal' });
      ctx.block(F, -0.4, -0.2, 0.4, 0.7, 0.3);
    }
  };

  B.boards = (ctx, o) => {
    const { circ } = ctx.w, s0 = frac(circ, o.s0), s1 = frac(circ, o.s1), Ls = ((s1 - s0) % circ.L + circ.L) % circ.L, side = o.side;
    let j = 0;
    for (let t = 0; t < Ls; t += 3.2, j++) {
      const s = s0 + t, off = circ.main.halfW(s) + circ.runoff(s, side) + 0.28;
      const a = circ.main.frame(s, side * off), b = circ.main.frame(s + 3, side * (circ.main.halfW(s + 3) + circ.runoff(s + 3, side) + 0.28));
      const { f, len } = segFrame(a.x, a.y, b.x, b.y, a.z, side), mb = new MB(f);
      mb.box(0, 0, 0.0, len, 0.06, 0.16, COL.dark);
      mb.plate([0, -0.002, 0.16], [len, -0.002, 0.16], [len, -0.002, 0.5], [0, -0.002, 0.5], [30, 30, 40], { tex: { name: 'banner', idx: j, fit: true } });
      mb.plate([0, 0.062, 0.16], [len, 0.062, 0.16], [len, 0.062, 0.5], [0, 0.062, 0.5], [30, 30, 40], { tex: { name: 'banner', idx: j + 3, fit: true } });
      ctx.piece(mb, { tag: 'board' });
    }
  };

  // barriers along both edges (armco on straights, tyre walls on the outside of fast corners)
  B.barriers = (ctx) => {
    const { circ, terrain } = ctx.w, m = circ.main, step = 1.5;
    for (const side of [-1, 1]) {
      for (let s = 0; s < m.L; s += step) {
        const s2 = Math.min(m.L, s + step), sm = (s + s2) / 2;
        if (circ.isBridge(s) || circ.isBridge(s2)) continue;
        if (circ.pit && side === circ.pit.side && ctx.w.nearPit(sm)) continue;
        const oa = m.halfW(s) + circ.runoff(s, side), ob = m.halfW(s2) + circ.runoff(s2, side);
        const a = m.frame(s, side * oa), b = m.frame(s2, side * ob);
        // skip where the barrier would sit on another part of the track
        const q = circ.nearest((a.x + b.x) / 2, (a.y + b.y) / 2, 6, 0);
        if (q && Math.abs(q.d) < m.halfW(q.s) + 0.9 && Math.abs(((q.s - sm + m.L * 1.5) % m.L) - m.L / 2) < m.L / 2 - 12) continue;
        const z = terrain.heightAt(a.x, a.y);
        const { f, len } = segFrame(a.x, a.y, b.x, b.y, z, side), mb = new MB(f);
        const grav = m.at(side > 0 ? circ.gravelL : circ.gravelR, sm);
        if (grav > 0.45) {
          mb.box(0, 0, -0.05, len + 0.02, 0.36, 0.2, COL.tyre, { top: [58, 58, 60] });
          mb.plate([0, -0.003, 0.08], [len, -0.003, 0.08], [len, -0.003, 0.17], [0, -0.003, 0.17], ((s / step) | 0) % 2 ? COL.red : COL.white);
        } else {
          mb.box(0, 0, -0.05, len + 0.02, 0.1, 0.17, COL.armco, { top: [160, 166, 172], spec: 0.4 });
          mb.plate([0, -0.003, 0.07], [len, -0.003, 0.07], [len, -0.003, 0.13], [0, -0.003, 0.13], [214, 218, 222]);
        }
        ctx.piece(mb, { tag: 'barrier' });
      }
    }
  };

  EGP.structures = { builders: B, StructureContext, trackFrame, worldFrame, uv2xy, COL, localPoly };
})(globalThis.EGP);
