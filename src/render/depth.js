'use strict';
/* Depth ordering for the isometric painter. Every drawable has a world-space box {x0,x1,y0,y1,z0,z1}
 * (x and y grow toward the viewer). Ordering is a topological sort over screen-overlapping pairs using a
 * box separation test — not a single centre-Y key — so bridges, long structures and tall trees order correctly.
 * DOM-free. */
(function (EGP) {
  const K = EGP.proj.K, E = 1e-3;

  // >0: A is in front of B (draw A later). <0: B in front. 0: no decision needed.
  function compare(A, B) {
    const aAbove = A.z0 >= B.z1 - E, bAbove = B.z0 >= A.z1 - E;
    if (aAbove && !bAbove) return 1;
    if (bAbove && !aAbove) return -1;
    const ax = A.x0 >= B.x1 - E, ay = A.y0 >= B.y1 - E, bx = B.x0 >= A.x1 - E, by = B.y0 >= A.y1 - E;
    const aF = ax || ay, bF = bx || by;
    if (aF && !bF) return 1;
    if (bF && !aF) return -1;
    const ka = A.x0 + A.x1 + A.y0 + A.y1 + K * (A.z0 + A.z1), kb = B.x0 + B.x1 + B.y0 + B.y1 + K * (B.z0 + B.z1);
    return ka > kb ? 1 : ka < kb ? -1 : 0;
  }

  // Sort visible items. items: array of {box, sb, key, sid?(static index), dyn?}
  // staticBehind: precomputed adjacency (sid -> [sid behind]).
  class DepthSorter {
    constructor() { this.stamp = 0; this.vis = null; this.state = null; this.pos = null; }
    sort(items, staticBehind, nStatic) {
      if (!this.vis || this.vis.length < nStatic) { this.vis = new Int32Array(nStatic); this.pos = new Int32Array(nStatic); }
      const st = ++this.stamp, n = items.length;
      for (let i = 0; i < n; i++) { const it = items[i]; if (it.sid !== undefined) { this.vis[it.sid] = st; this.pos[it.sid] = i; } }
      // dynamic edges
      const extra = new Array(n); let dynEdges = 0;
      for (let i = 0; i < n; i++) {
        const d = items[i]; if (!d.dyn) continue;
        for (let j = 0; j < n; j++) {
          if (j === i) continue; const o = items[j];
          if (o.dyn && j < i) continue;
          if (!(d.sb[0] < o.sb[2] && o.sb[0] < d.sb[2] && d.sb[1] < o.sb[3] && o.sb[1] < d.sb[3])) continue;
          const c = compare(d.box, o.box);
          if (c > 0) (extra[i] || (extra[i] = [])).push(j); else if (c < 0) (extra[j] || (extra[j] = [])).push(i);
          dynEdges++;
        }
      }
      // DFS topological sort in key order (iterative)
      const idx = new Array(n); for (let i = 0; i < n; i++) idx[i] = i;
      idx.sort((a, b) => items[a].key - items[b].key);
      const state = new Uint8Array(n), out = [], stack = [], iter = [];
      const behindOf = (i) => {
        const it = items[i], L = [];
        if (it.sid !== undefined && staticBehind) {
          const sb = staticBehind[it.sid];
          for (let k = 0; k < sb.length; k++) { const s = sb[k]; if (this.vis[s] === st) L.push(this.pos[s]); }
        }
        if (extra[i]) for (const j of extra[i]) L.push(j);
        return L;
      };
      for (const root of idx) {
        if (state[root]) continue;
        stack.push(root); iter.push(null); state[root] = 1;
        while (stack.length) {
          const top = stack.length - 1, node = stack[top];
          if (!iter[top]) iter[top] = { L: behindOf(node), k: 0 };
          const itr = iter[top];
          if (itr.k < itr.L.length) {
            const m = itr.L[itr.k++];
            if (!state[m]) { state[m] = 1; stack.push(m); iter.push(null); }
          } else { state[node] = 2; out.push(items[node]); stack.pop(); iter.pop(); }
        }
      }
      this.lastDynEdges = dynEdges;
      return out;
    }
  }

  EGP.depth = { compare, DepthSorter };
})(globalThis.EGP);
