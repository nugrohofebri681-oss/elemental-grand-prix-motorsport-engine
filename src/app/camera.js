'use strict';
/* Camera: smooth damped pan/zoom in world-px space, plus a Phase-A automatic director.
 * The director only READS simulation state; it never writes to it. */
(function (EGP) {
  const { HW, HH, ZS } = EGP.proj;
  const { clamp } = EGP.math;
  const PX = (x, y) => (x - y) * HW, PY = (x, y, z) => (x + y) * HH - z * ZS;

  class Camera {
    constructor() { this.x = 0; this.y = 760; this.zoom = 0.42; this.tx = this.x; this.ty = this.y; this.tz = this.zoom; this.mode = 'free'; this.stiff = 3.2; }
    set(x, y, z, snap) { this.tx = x; this.ty = y; this.tz = z; if (snap) { this.x = x; this.y = y; this.zoom = z; } }
    update(dt) {
      const e = 1 - Math.exp(-dt * this.stiff), ez = 1 - Math.exp(-dt * this.stiff * 0.8);
      this.x += (this.tx - this.x) * e; this.y += (this.ty - this.y) * e;
      this.zoom = Math.exp(Math.log(this.zoom) + (Math.log(this.tz) - Math.log(this.zoom)) * ez);
    }
  }

  // Phase-A director: cycles readable shot types, anticipating cars at fixed-camera spots.
  class Director {
    constructor(world, sim) {
      this.w = world; this.sim = sim; this.shot = null; this.t = 0; this.idx = 0; this.log = [];
      const m = world.circ.main, spots = [];
      for (const v of world.vegetation) if (v.hero) spots.push({ type: 'tree', s: v.heroS, x: v.x, y: v.y, z: v.z + 0.6, zoom: 4.4 });
      for (const b of world.circ.bridgeSpans) { const s = b.s0 + (((b.s1 - b.s0) % m.L + m.L) % m.L) / 2, f = m.frame(s, 0); spots.push({ type: 'bridge', s, x: f.x, y: f.y, z: f.z, zoom: 3.4 }); }
      { const f = m.frame(world.circ.sStart, 0); spots.push({ type: 'start', s: world.circ.sStart, x: f.x, y: f.y, z: f.z, zoom: 3.0 }); }
      // the ridge section (track hidden behind terrain)
      if (world.occluders.length) {
        let best = null; for (let i = 0; i < m.n; i += 8) { const f = m.frame(i * m.ds, 0); const hidden = world.occluders.some(o => Math.abs(o.cx + 0.5 - f.x - 3) < 3 && Math.abs(o.cy + 0.5 - f.y - 3) < 3); if (hidden) { best = { type: 'ridge', s: i * m.ds, x: f.x, y: f.y, z: f.z + 2, zoom: 2.6 }; break; } }
        if (best) spots.push(best);
      }
      this.spots = spots;
      this.plan = ['establish', 'leader', 'spot:tree', 'battle', 'spot:bridge', 'leader', 'spot:start', 'spot:tree', 'battle', 'spot:ridge'];
    }
    carPos(c) { return { X: PX(c.x, c.y), Y: PY(c.x, c.y, c.z + 0.1) }; }
    pickSpot(type) {
      const m = this.w.circ.main, L = m.L, cars = this.sim.cars;
      let best = null, bs = 1e9;
      for (const sp of this.spots) {
        if (sp.type !== type) continue;
        for (const c of cars) {
          const gap = ((sp.s - c.s) % L + L) % L, eta = gap / Math.max(2, c.v);
          const sc = Math.abs(eta - 2.6); if (sc < bs) { bs = sc; best = sp; }
        }
      }
      return best;
    }
    next() {
      const kind = this.plan[this.idx++ % this.plan.length];
      let shot = { kind, dur: 7 };
      if (kind === 'establish') { shot.dur = 8; }
      else if (kind === 'leader') { shot.car = this.sim.cars.slice().sort((a, b) => a.pos - b.pos)[0]; shot.zoom = 3.0; }
      else if (kind === 'battle') {
        const cs = this.sim.cars.slice().sort((a, b) => a.pos - b.pos); let bi = 0, bg = 1e9;
        for (let i = 0; i + 1 < cs.length; i++) { const g = cs[i].s - cs[i + 1].s; if (g < bg) { bg = g; bi = i; } }
        shot.cars = [cs[bi], cs[bi + 1]]; shot.zoom = 3.6;
      } else if (kind.startsWith('spot:')) { const sp = this.pickSpot(kind.slice(5)); if (!sp) return this.next(); shot.spot = sp; shot.dur = 6; }
      this.shot = shot; this.t = 0; this.log.push({ kind, at: this.sim.t.toFixed(1) });
      return shot;
    }
    update(cam, dt, alpha) {
      if (!this.shot || this.t > this.shot.dur) this.next();
      this.t += dt; const sh = this.shot;
      if (sh.kind === 'establish') { const p = this.t / sh.dur; cam.set(-20 + p * 60, 760 - p * 30, 0.44 + p * 0.12); }
      else if (sh.car) { const c = sh.car, p = this.carPos(c), lead = 0.35; cam.set(p.X + Math.cos(c.heading) * 0, p.Y, sh.zoom); cam.tx += (PX(Math.cos(c.heading), Math.sin(c.heading))) * c.v * lead; cam.ty += (Math.cos(c.heading) + Math.sin(c.heading)) * HH * c.v * lead; }
      else if (sh.cars) { const a = this.carPos(sh.cars[0]), b = this.carPos(sh.cars[1]); cam.set((a.X + b.X) / 2, (a.Y + b.Y) / 2, clamp(sh.zoom * 120 / Math.max(120, Math.hypot(a.X - b.X, a.Y - b.Y)), 1.6, 4)); }
      else if (sh.spot) { const sp = sh.spot; cam.set(PX(sp.x, sp.y), PY(sp.x, sp.y, sp.z), sp.zoom); }
    }
  }
  EGP.Camera = Camera; EGP.Director = Director;
})(globalThis.EGP);
