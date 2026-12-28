'use strict';
/* Autonomous race simulation — fixed timestep, independent of rendering and camera.
 * Simplified but physical: power-limited acceleration with drag, downforce-dependent grip and braking,
 * per-driver speed profiles on the racing line, car following, slipstream, side-by-side passing and a hard
 * non-overlap constraint. DOM-free and deterministic for a given (world, seed). */
(function (EGP) {
  const { RNG, clamp, smooth, hashNumbers } = EGP.math;
  const CAR_LEN = 0.8, CAR_W = 0.3, GAP_MIN = 0.86, LAT_MIN = 0.34;

  // vehicle model (world units: 1 u = 8 m). Top speed ~10.8 u/s ≈ 310 km/h
  function makeVehicle(t, rngv) {
    const a = t.a, jit = () => 1 + (rngv.next() - 0.5) * 0.006;
    return {
      power: 7.0 * (0.985 + 0.03 * (a.pace - 0.84) / 0.06) * jit(),
      drag: 0.00556,
      grip0: 3.2 * (0.99 + 0.02 * (a.corner - 0.84) / 0.08) * jit(),
      gripV: 0.16,
      brake0: 3.4 * (0.99 + 0.02 * (a.brake - 0.84) / 0.08), brakeV: 0.2,
      launch: 1.75 * (0.98 + 0.04 * (a.pace - 0.84) / 0.06),
    };
  }
  const accelAt = (V, v) => Math.min(V.launch, V.power / Math.max(0.5, v)) - V.drag * v * v;
  const brakeAt = (V, v) => V.brake0 + V.brakeV * v;
  const gripAt = (V, v) => V.grip0 + V.gripV * v;

  class RaceSim {
    constructor(world, opts) {
      opts = opts || {};
      this.world = world; this.circ = world.circ; this.m = this.circ.main; this.L = this.m.L;
      this.seed = (opts.seed === undefined ? 1 : opts.seed) | 0; this.dt = opts.dt || 1 / 60;
      this.rng = new RNG(this.seed * 2654435761 >>> 0 || 1);
      this.t = 0; this.stepN = 0; this.startAt = opts.startAt === undefined ? 2.0 : opts.startAt;
      this.laps = opts.laps || 9999; this.stats = { overlaps: 0, maxStep: 0, contacts: 0, overtakes: 0 };
      this.events = [];
      const teams = (opts.teams || EGP.teams).slice();
      // grid order: deterministic shuffle by seed (qualifying arrives in Phase B)
      const order = teams.map((t, i) => [this.rng.next() - 0.04 * t.a.quali, i]).sort((a, b) => a[0] - b[0]).map(p => p[1]);
      this.cars = order.map((ti, k) => {
        const team = teams[ti], slot = this.circ.grid[k], rv = this.rng.fork(ti + 1);
        const c = {
          idx: k, team, V: makeVehicle(team, rv), rng: this.rng.fork(100 + ti),
          s: this.circ.sStart - (((this.circ.sStart - slot.s) % this.L) + this.L) % this.L, d: slot.d, v: 0, dT: slot.d,
          pass: 0, passSide: 0, passT: 0, lapNoise: 1, laps: -1, lapStart: 0, lastLap: 0, bestLap: 0, pos: k + 1,
          x: 0, y: 0, z: 0, heading: 0, px: 0, py: 0, pz: 0, ph: 0, steer: 0, spin: 0, pitch: 0, roll: 0, aLong: 0, aLat: 0,
          compound: 'medium', finished: false,
        };
        c.profile = this.speedProfile(c.V);
        return c;
      });
      this.fr = {};
      for (const c of this.cars) { this.place(c); c.heading = Math.atan2(this.fr.ty, this.fr.tx); c.px = c.x; c.py = c.y; c.pz = c.z; c.ph = c.heading; }
    }

    // max speed along the racing line for this vehicle (periodic forward/backward passes)
    speedProfile(V) {
      const m = this.m, n = m.n, k = this.circ.racing.k, v = new Float64Array(n), ds = m.ds;
      for (let i = 0; i < n; i++) {
        const kk = Math.max(1e-4, Math.abs(k[i]));
        v[i] = Math.min(10.9, (V.gripV + Math.sqrt(V.gripV * V.gripV + 4 * kk * V.grip0)) / (2 * kk));
      }
      for (let pass = 0; pass < 3; pass++) {
        for (let j = 2 * n; j > 0; j--) { const i = j % n, nx = (i + 1) % n; v[i] = Math.min(v[i], Math.sqrt(v[nx] * v[nx] + 2 * brakeAt(V, v[nx]) * ds)); }
        for (let j = 0; j < 2 * n; j++) { const i = j % n, nx = (i + 1) % n; v[nx] = Math.min(v[nx], Math.sqrt(v[i] * v[i] + 2 * Math.max(0.05, accelAt(V, v[i])) * ds)); }
      }
      return v;
    }
    profileAt(c, s) { return this.m.at(c.profile, s); }

    place(c) { const f = this.m.frame(c.s, c.d, this.fr); c.x = f.x; c.y = f.y; c.z = f.z; c.k = f.k; return f; }

    step() {
      const dt = this.dt, cars = this.cars, L = this.L, m = this.m, circ = this.circ;
      this.t += dt; this.stepN++;
      const started = this.t >= this.startAt;
      for (const c of cars) { c.px = c.x; c.py = c.y; c.pz = c.z; c.ph = c.heading; }
      for (const c of cars) {
        if (!started) { c.v = 0; continue; }
        const a = c.team.a, s = c.s, hw = m.halfW(s), lim = hw - CAR_W / 2 - 0.04;
        const rl = m.at(circ.racing.off, s + Math.max(1.5, c.v * 0.35));
        // ---- traffic awareness ----
        let ahead = null, gapA = 1e9; const beside = [];
        for (const o of cars) {
          if (o === c) continue;
          let g = o.s - c.s; g = ((g % L) + L * 1.5) % L - L / 2;
          if (g > 0 && g < gapA) { gapA = g; ahead = o; }
          if (Math.abs(g) < CAR_LEN + 0.35) beside.push([o, g]);
        }
        // ---- lateral target ----
        let dT = rl;
        if (c.pass && c.passT > 0) {
          c.passT -= dt;
          const tgt = ahead ? ahead.d + c.passSide * 0.5 : rl;
          dT = clamp(tgt, -lim, lim);
          if (!ahead || gapA > 6 || (gapA < -0.2)) c.pass = 0;
        } else c.pass = 0;
        const myV = this.profileAt(c, s) * c.lapNoise;
        if (!c.pass && ahead && gapA < 4.2 && Math.abs(ahead.d - c.d) < LAT_MIN + 0.12) {
          const closing = c.v - ahead.v, better = myV > this.profileAt(ahead, ahead.s) * ahead.lapNoise * 0.998;
          if ((closing > 0.05 || better) && c.rng.next() < 0.02 + 0.08 * a.overtake * a.aggression) {
            const left = clamp(ahead.d + 0.5, -lim, lim), right = clamp(ahead.d - 0.5, -lim, lim);
            const room = (y) => beside.every(([o]) => o === ahead || Math.abs(o.d - y) > LAT_MIN + 0.05);
            const canL = Math.abs(left - ahead.d) > LAT_MIN && room(left), canR = Math.abs(ahead.d - right) > LAT_MIN && room(right);
            if (canL || canR) {
              c.passSide = canL && canR ? (Math.abs(left - rl) < Math.abs(right - rl) ? 1 : -1) : canL ? 1 : -1;
              c.pass = 1; c.passT = 2.5 + 2 * a.overtake; this.stats.overtakes++;
              this.events.push({ t: this.t, type: 'attempt', car: c.team.id, on: ahead.team.id, s: c.s });
            }
          }
        }
        c.dT = dT;
        // ---- longitudinal target ----
        const offLine = Math.abs(c.d - rl), kHere = Math.abs(m.at(circ.racing.k, s));
        let vt = myV * (1 - 0.06 * smooth(0.1, 0.7, offLine) * smooth(0.02, 0.08, kHere));
        if (ahead && Math.abs(ahead.d - c.d) < LAT_MIN + 0.04) {
          const want = GAP_MIN + 0.12 + c.v * 0.1;
          if (gapA < want + 2) vt = Math.min(vt, ahead.v + (gapA - want) * 1.6);
        }
        let slip = 0; if (ahead && gapA < 5 && Math.abs(ahead.d - c.d) < 0.5 && kHere < 0.02) slip = 0.06 * (1 - gapA / 5);
        const V = c.V, dv = vt - c.v;
        let acc = dv > 0 ? Math.min(accelAt(V, c.v) * (1 + slip), dv / dt) : Math.max(-brakeAt(V, c.v), dv / dt);
        if (c.v + acc * dt > 10.9 * (1 + slip * 0.6)) acc = (10.9 * (1 + slip * 0.6) - c.v) / dt;
        c.aLong = acc;
        c.v = Math.max(0, c.v + acc * dt);
        // ---- lateral motion with side-by-side protection ----
        let ddot = clamp((c.dT - c.d) * 2.2, -0.9, 0.9) * Math.min(1, c.v / 2);
        const nd = c.d + ddot * dt;
        for (const [o, g] of beside) {
          if (Math.abs(g) < CAR_LEN + 0.1 && Math.abs(o.d - nd) < LAT_MIN && Math.abs(o.d - nd) < Math.abs(o.d - c.d)) { ddot = 0; break; }
        }
        c.d = clamp(c.d + ddot * dt, -lim, lim);
        // ---- advance along the centre line (inside of a corner is shorter) ----
        const k = m.at(m.k, s);
        c.s += c.v * dt / clamp(1 - k * c.d, 0.6, 1.4);
        c.aLat = c.v * c.v * k;
      }
      // ---- hard non-overlap constraint (cars never pass through each other) ----
      for (let it = 0; it < 2; it++) for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
        const A = cars[i], B = cars[j];
        let g = B.s - A.s; g = ((g % L) + L * 1.5) % L - L / 2;
        if (Math.abs(g) < GAP_MIN && Math.abs(A.d - B.d) < LAT_MIN) {
          const [front, back] = g > 0 ? [B, A] : [A, B];
          back.s -= GAP_MIN - Math.abs(g) + 1e-4; back.v = Math.min(back.v, front.v * 0.995);
          if (it === 0) this.stats.contacts++;
        }
      }
      // ---- derived state: world pose, heading from motion, laps, animation channels ----
      for (const c of cars) {
        const f = this.place(c), mx = c.x - c.px, my = c.y - c.py, dist = Math.hypot(mx, my);
        if (dist > 1e-5) c.heading = Math.atan2(my, mx);
        if (dist > this.stats.maxStep) this.stats.maxStep = dist;
        const wb = 0.48; c.steer = clamp(Math.atan(wb * (c.k + (c.dT - c.d) * 0.0)), -0.35, 0.35);
        c.spin += c.v * dt / 0.054;
        c.pitch += ((-c.aLong * 0.0045) - c.pitch) * 0.2; c.roll += ((c.aLat * 0.0035) - c.roll) * 0.2;
        const laps = Math.floor((c.s - circ.sStart) / L);
        if (laps > c.laps) {
          if (c.laps >= 0) { c.lastLap = this.t - c.lapStart; if (!c.bestLap || c.lastLap < c.bestLap) c.bestLap = c.lastLap; }
          c.lapStart = this.t; c.laps = laps;
          c.lapNoise = 1 + (c.rng.next() - 0.5) * 0.012 * (1.4 - c.team.a.consistency);
        }
      }
      const ord = cars.slice().sort((a, b) => b.s - a.s); ord.forEach((c, i) => c.pos = i + 1);
      // overlap audit (should stay 0 after the constraint)
      for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
        const A = cars[i], B = cars[j]; let g = B.s - A.s; g = ((g % L) + L * 1.5) % L - L / 2;
        if (Math.abs(g) < CAR_LEN * 0.98 && Math.abs(A.d - B.d) < CAR_W * 0.98) this.stats.overlaps++;
      }
    }
    run(seconds) { const n = Math.round(seconds / this.dt); for (let i = 0; i < n; i++) this.step(); }
    // interpolated pose for rendering (alpha in [0,1] between previous and current step)
    pose(c, alpha, out) {
      out = out || {};
      out.x = c.px + (c.x - c.px) * alpha; out.y = c.py + (c.y - c.py) * alpha; out.z = c.pz + (c.z - c.pz) * alpha;
      let dh = c.heading - c.ph; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
      out.heading = c.ph + dh * alpha; out.steer = c.steer; out.spin = c.spin; out.pitch = c.pitch; out.roll = c.roll; out.compound = c.compound;
      return out;
    }
    hash() { const a = []; for (const c of this.cars) a.push(c.s, c.d, c.v, c.laps); return hashNumbers(a); }
    standings() { return this.cars.slice().sort((a, b) => a.pos - b.pos).map(c => ({ pos: c.pos, id: c.team.id, num: c.team.num, driver: c.team.driver, laps: Math.max(0, c.laps), best: c.bestLap, v: c.v })); }
  }
  EGP.RaceSim = RaceSim;
  EGP.RaceSim.CAR = { CAR_LEN, CAR_W };
})(globalThis.EGP);
