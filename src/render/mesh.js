'use strict';
/* Mesh: lightweight polygon geometry for structures (pure data, DOM-free).
 * A mesh is a list of primitives; each primitive is a convex-ish group of faces with a centroid used for
 * painter ordering inside a piece. Faces carry outward normals (oriented with the primitive centroid). */
(function (EGP) {
  class MeshBuilder {
    constructor(frame) {
      // frame: {ox,oy,oz, ax,ay (local x axis), bx,by (local y axis)}
      this.f = frame || { ox: 0, oy: 0, oz: 0, ax: 1, ay: 0, bx: 0, by: 1 };
      this.prims = [];
    }
    T(lx, ly, lz) { const f = this.f; return [f.ox + f.ax * lx + f.bx * ly, f.oy + f.ay * lx + f.by * ly, f.oz + lz]; }
    begin(opts) { this.cur = { faces: [], spec: (opts && opts.spec) || 0, tag: opts && opts.tag }; return this; }
    end() { const p = this.cur; if (!p || !p.faces.length) return this; finishPrim(p); this.prims.push(p); this.cur = null; return this; }
    face(pts, col, opts) {
      const auto = !this.cur; if (auto) this.begin(opts);
      const f = { pts, col, two: !!(opts && opts.two), tex: opts && opts.tex, emit: opts && opts.emit, alpha: opts && opts.alpha, flat: opts && opts.flat };
      this.cur.faces.push(f); if (auto) this.end(); return this;
    }
    quadL(a, b, c, d, col, opts) { return this.face([this.T(...a), this.T(...b), this.T(...c), this.T(...d)], col, opts); }
    // axis-aligned box in local coords
    box(x0, y0, z0, x1, y1, z1, col, opts) {
      opts = opts || {}; const top = opts.top || col, side = opts.side || col;
      this.begin(opts);
      const p = (x, y, z) => this.T(x, y, z);
      const A = p(x0, y0, z0), B = p(x1, y0, z0), C = p(x1, y1, z0), D = p(x0, y1, z0);
      const E = p(x0, y0, z1), F = p(x1, y0, z1), G = p(x1, y1, z1), H = p(x0, y1, z1);
      this.cur.faces.push({ pts: [E, F, G, H], col: top, tex: opts.texTop });
      this.cur.faces.push({ pts: [A, B, F, E], col: side, tex: opts.texY0 });
      this.cur.faces.push({ pts: [B, C, G, F], col: side, tex: opts.texX1 });
      this.cur.faces.push({ pts: [C, D, H, G], col: side, tex: opts.texY1 });
      this.cur.faces.push({ pts: [D, A, E, H], col: side, tex: opts.texX0 });
      if (opts.bottom) this.cur.faces.push({ pts: [A, D, C, B], col: side });
      return this.end();
    }
    // extruded polygon (local 2D points) from z0 to z1
    prism(poly, z0, z1, col, opts) {
      opts = opts || {}; this.begin(opts);
      const bot = poly.map(([x, y]) => this.T(x, y, z0)), top = poly.map(([x, y]) => this.T(x, y, z1));
      this.cur.faces.push({ pts: top, col: opts.top || col });
      for (let i = 0; i < poly.length; i++) { const j = (i + 1) % poly.length; this.cur.faces.push({ pts: [bot[i], bot[j], top[j], top[i]], col: opts.side || col }); }
      return this.end();
    }
    // tapered prism: polygon at z0 scaled to polygon2 at z1
    loft(polyA, zA, polyB, zB, col, opts) {
      opts = opts || {}; this.begin(opts);
      const a = polyA.map(([x, y]) => this.T(x, y, zA)), b = polyB.map(([x, y]) => this.T(x, y, zB));
      if (!opts.openTop) this.cur.faces.push({ pts: b, col: opts.top || col });
      for (let i = 0; i < a.length; i++) { const j = (i + 1) % a.length; this.cur.faces.push({ pts: [a[i], a[j], b[j], b[i]], col }); }
      return this.end();
    }
    hipRoof(x0, y0, x1, y1, z0, z1, col, ridge) {
      // ridge: fraction of length along x kept as ridge line (0 = pyramid)
      ridge = ridge || 0; const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rl = (x1 - x0) * ridge / 2;
      const r1 = this.T(cx - rl, cy, z1), r2 = this.T(cx + rl, cy, z1);
      const A = this.T(x0, y0, z0), B = this.T(x1, y0, z0), C = this.T(x1, y1, z0), D = this.T(x0, y1, z0);
      this.begin({});
      this.cur.faces.push({ pts: ridge ? [A, B, r2, r1] : [A, B, r1], col });
      this.cur.faces.push({ pts: [B, C, r2], col });
      this.cur.faces.push({ pts: ridge ? [C, D, r1, r2] : [C, D, r1], col });
      this.cur.faces.push({ pts: [D, A, r1], col });
      return this.end();
    }
    gableRoof(x0, y0, x1, y1, z0, z1, col, gableCol) {
      const cy = (y0 + y1) / 2;
      const A = this.T(x0, y0, z0), B = this.T(x1, y0, z0), C = this.T(x1, y1, z0), D = this.T(x0, y1, z0);
      const R1 = this.T(x0, cy, z1), R2 = this.T(x1, cy, z1);
      this.begin({});
      this.cur.faces.push({ pts: [A, B, R2, R1], col }); this.cur.faces.push({ pts: [C, D, R1, R2], col });
      this.cur.faces.push({ pts: [B, C, R2], col: gableCol || col }); this.cur.faces.push({ pts: [D, A, R1], col: gableCol || col });
      return this.end();
    }
    cyl(cx, cy, z0, z1, r, seg, col, opts) {
      const poly = []; for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2; poly.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
      return this.prism(poly, z0, z1, col, opts);
    }
    frustum(cx, cy, z0, z1, r0, r1, seg, col, opts) {
      const A = [], B = []; for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); A.push([cx + c * r0, cy + s * r0]); B.push([cx + c * r1, cy + s * r1]); }
      return this.loft(A, z0, B, z1, col, opts);
    }
    cone(cx, cy, z0, z1, r, seg, col) {
      const tip = this.T(cx, cy, z1); this.begin({});
      for (let i = 0; i < seg; i++) {
        const a = i / seg * Math.PI * 2, b = (i + 1) / seg * Math.PI * 2;
        this.cur.faces.push({ pts: [this.T(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z0), this.T(cx + Math.cos(b) * r, cy + Math.sin(b) * r, z0), tip], col });
      }
      return this.end();
    }
    // flat two-sided plate (banner, sign, glass)
    plate(a, b, c, d, col, opts) { opts = Object.assign({ two: true }, opts || {}); return this.quadL(a, b, c, d, col, opts); }
    // stroke primitive (rendered as a line of given world width)
    line(a, b, w, col) {
      this.begin({}); this.cur.faces.push({ line: true, pts: [this.T(...a), this.T(...b)], w, col }); return this.end();
    }
    build() { if (this.cur) this.end(); return { prims: this.prims }; }
  }

  function newell(pts) {
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const l = Math.hypot(nx, ny, nz) || 1; return [nx / l, ny / l, nz / l];
  }
  function centroid(pts) { let x = 0, y = 0, z = 0; for (const p of pts) { x += p[0]; y += p[1]; z += p[2]; } const n = pts.length; return [x / n, y / n, z / n]; }
  function finishPrim(p) {
    const all = []; for (const f of p.faces) for (const q of f.pts) all.push(q);
    p.c = centroid(all);
    for (const f of p.faces) {
      f.c = centroid(f.pts);
      if (f.line) continue;
      let n = newell(f.pts);
      const o = [f.c[0] - p.c[0], f.c[1] - p.c[1], f.c[2] - p.c[2]];
      if (n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0) n = [-n[0], -n[1], -n[2]];
      f.n = n;
    }
  }
  function meshBox(mesh) {
    let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
    for (const p of mesh.prims) for (const f of p.faces) for (const q of f.pts) {
      if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; if (q[2] < z0) z0 = q[2]; if (q[2] > z1) z1 = q[2];
    }
    return { x0, y0, z0, x1, y1, z1 };
  }

  EGP.MeshBuilder = MeshBuilder;
  EGP.mesh = { newell, centroid, finishPrim, meshBox };
})(globalThis.EGP);
